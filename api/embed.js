const fetch = require('node-fetch');

const USER_AGENTS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Linux; Android 13; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15"
];

const SITE_ORIGIN = "https://prmovies.press";
const WORKER_BASE = "https://bold-darkness-d959.poonamchouhan076.workers.dev";

function getRandomUserAgent() {
    return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

async function fetchWithTimeout(url, options = {}, ms = 7000) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), ms);
    try {
        return await fetch(url, { ...options, signal: controller.signal });
    } finally {
        clearTimeout(timeoutId);
    }
}

async function getLiveDomain(testUrls) {
    for (let url of testUrls) {
        try {
            const res = await fetchWithTimeout(url, {
                method: 'HEAD',
                headers: { "User-Agent": getRandomUserAgent() }
            }, 4000);
            if (res.ok) return new URL(res.url).origin + "/";
        } catch (e) {}
    }
    return testUrls[0];
}

function decodeHtmlEntities(str = '') {
    return str
        .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
        .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
        .replace(/&quot;/g, '"')
        .replace(/&#039;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/<[^>]+>/g, '')
        .trim();
}

function isCaptchaOrChallenge(text = '') {
    return /cf-browser-verification|challenge-platform|just a moment\.\.\.|enable javascript and cookies|attention required! \| cloudflare/i.test(text);
}

function isSpeedoEmbedUrl(url = '') {
    return /^https?:\/\/(?:[a-z0-9-]+\.)*speedostream[a-z0-9-]*\.[a-z]+\/[^\s"'<>]+/i.test(url.trim());
}

function extractEmbedUrl(detailHtml) {
    if (!detailHtml || isCaptchaOrChallenge(detailHtml)) return '';

    const iframeRegex = /<iframe[^>]+(?:src|SRC|data-src|DATA-SRC)=["']([^"']+)["']/gi;
    let match;
    while ((match = iframeRegex.exec(detailHtml)) !== null) {
        const src = decodeHtmlEntities(match[1]);
        if (isSpeedoEmbedUrl(src)) {
            return src;
        }
    }

    const directSpeedoMatch = detailHtml.match(/https?:\/\/(?:[a-z0-9-]+\.)*speedostream[a-z0-9-]*\.[a-z]+\/[^\s"'<>)]+/i);
    if (directSpeedoMatch && directSpeedoMatch[0]) {
        const cleanUrl = decodeHtmlEntities(directSpeedoMatch[0].replace(/["'<>]+$/, ''));
        if (isSpeedoEmbedUrl(cleanUrl)) {
            return cleanUrl;
        }
    }

    return '';
}

function extractPosterFromPost(post, detailHtml = '') {
    const contentImg = (post.content && post.content.rendered)
        ? post.content.rendered.match(/<img[^>]+src=["']([^"']+)["']/i)
        : null;
    if (contentImg && contentImg[1]) {
        return decodeHtmlEntities(contentImg[1]);
    }

    if (detailHtml && !isCaptchaOrChallenge(detailHtml)) {
        const ogImg = detailHtml.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
        if (ogImg && ogImg[1]) return decodeHtmlEntities(ogImg[1]);

        const thumbImg = detailHtml.match(/class=["'][^"']*mvic-thumb[^"']*["'][^>]*style=["'][^"']*url\(['"]?([^'")]+)['"]?\)/i);
        if (thumbImg && thumbImg[1]) return decodeHtmlEntities(thumbImg[1]);
    }

    return '';
}

function buildWorkerSiteUrl(targetUrl) {
    return `${WORKER_BASE}/?site=${encodeURIComponent(targetUrl)}`;
}

async function fetchJsonWithFallback(apiUrl) {
    // 1. Pehle direct fetch try karo
    try {
        const directRes = await fetchWithTimeout(apiUrl, {
            headers: {
                "User-Agent": getRandomUserAgent(),
                "Accept": "application/json,text/plain,*/*",
                "Referer": `${SITE_ORIGIN}/`
            }
        }, 6500);

        const directText = await directRes.text();
        if (directRes.ok && !isCaptchaOrChallenge(directText)) {
            const parsed = JSON.parse(directText);
            if (Array.isArray(parsed)) return parsed;
        }
    } catch (e) {
        // Direct fail/block ho toh worker fallback chalega
    }

    // 2. Fallback: Cloudflare Worker (?site=...)
    const workerRes = await fetchWithTimeout(buildWorkerSiteUrl(apiUrl), {
        headers: {
            "User-Agent": getRandomUserAgent(),
            "Accept": "application/json,text/plain,*/*",
            "Referer": `${SITE_ORIGIN}/`
        }
    }, 7500);

    const workerText = await workerRes.text();
    if (isCaptchaOrChallenge(workerText)) {
        throw new Error("Captcha / bot challenge detected on target site");
    }
    if (!workerRes.ok) {
        throw new Error(`API returned status ${workerRes.status}`);
    }

    const parsed = JSON.parse(workerText);
    if (!Array.isArray(parsed)) {
        throw new Error("Unexpected JSON structure");
    }
    return parsed;
}

async function fetchHtmlWithFallback(targetUrl) {
    try {
        const directRes = await fetchWithTimeout(targetUrl, {
            headers: {
                "User-Agent": getRandomUserAgent(),
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Referer": `${SITE_ORIGIN}/`
            }
        }, 6000);

        if (directRes.ok) {
            const html = await directRes.text();
            if (html && !isCaptchaOrChallenge(html)) return html;
        }
    } catch (e) {}

    try {
        const workerRes = await fetchWithTimeout(buildWorkerSiteUrl(targetUrl), {
            headers: {
                "User-Agent": getRandomUserAgent(),
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Referer": `${SITE_ORIGIN}/`
            }
        }, 7000);

        if (workerRes.ok) {
            const html = await workerRes.text();
            if (html && !isCaptchaOrChallenge(html)) return html;
        }
    } catch (e) {}

    return '';
}

module.exports = async (req, res) => {
    try {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

        if (req.method === 'OPTIONS') {
            return res.status(200).end();
        }

        const parsedUrl = new URL(req.url || '/', `https://${(req.headers && req.headers.host) || 'localhost'}`);
        let play = (req.query && req.query.play) || parsedUrl.searchParams.get('play') || null;
        let searchQuery = ((req.query && req.query.q) || parsedUrl.searchParams.get('q') || '').trim();

        if (!play) {
            const matchId = parsedUrl.pathname.match(/\/([a-zA-Z0-9]+)\.m3u8/);
            if (matchId && matchId[1]) {
                play = matchId[1];
            }
        }

        // --- PLAY MODE ---
        if (play) {
            play = play.split('|')[0].split('?')[0].replace('.m3u8', '').replace('.html', '').replace(/^\/+/, '').trim();

            const officialSite = `${SITE_ORIGIN}/`;
            const streamBase = await getLiveDomain(["https://speedostream1.com/", "https://speedostream.com/"]);
            const embedUrl = `${streamBase.replace(/\/$/, "")}/embed-${play}.html`;
            const cleanOrigin = officialSite.replace(/\/$/, "");

            const streamRes = await fetchWithTimeout(embedUrl, {
                headers: {
                    "Host": new URL(streamBase).host,
                    "Connection": "keep-alive",
                    "Cache-Control": "max-age=0",
                    "User-Agent": getRandomUserAgent(),
                    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
                    "Referer": officialSite,
                    "Origin": cleanOrigin,
                    "Sec-Fetch-Dest": "iframe",
                    "Sec-Fetch-Mode": "navigate",
                    "Sec-Fetch-Site": "cross-site",
                    "Accept-Language": "en-US,en;q=0.9"
                }
            }, 8000);

            if (!streamRes.ok) {
                return res.status(403).send(`Blocked or Forbidden! Server status: ${streamRes.status} | URL: ${embedUrl}`);
            }

            const source = await streamRes.text();
            const m3u8Match = source.match(/file:\s*["']([^"']+\.m3u8[^"']*)["']/i);

            if (m3u8Match && m3u8Match[1]) {
                return res.redirect(302, m3u8Match[1]);
            }

            return res.status(404).send("Video stream link (.m3u8) not found in the source!");
        }

        // --- LIST / SEARCH MODE ---
        const wpApiUrl = searchQuery
            ? `${SITE_ORIGIN}/wp-json/wp/v2/posts?search=${encodeURIComponent(searchQuery)}&per_page=20`
            : `${SITE_ORIGIN}/wp-json/wp/v2/posts?per_page=20`;

        const posts = await fetchJsonWithFallback(wpApiUrl);

        const entries = await Promise.all(
            posts.map(async (post) => {
                const title = decodeHtmlEntities((post.title && post.title.rendered) ? post.title.rendered : '');
                const movieHref = post.link || '';
                if (!title || !movieHref) return '';

                const detailHtml = await fetchHtmlWithFallback(movieHref);
                const embedUrl = extractEmbedUrl(detailHtml);

                if (!embedUrl) return '';

                const imgUrl = extractPosterFromPost(post, detailHtml);
                return `#EXTINF:-1 tvg-logo="${imgUrl}" group-title="✨Mymovies",${title}\n${embedUrl}\n`;
            })
        );

        const playlist = "#EXTM3U\n" + entries.join('');

        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        return res.status(200).send(playlist);

    } catch (err) {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        return res.status(200).send("#EXTM3U\n#ERROR: " + err.message);
    }
};
