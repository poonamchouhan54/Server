const fetch = require('node-fetch');

const USER_AGENTS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Linux; Android 13; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15"
];

const SITE_CANDIDATES = [
    "https://prmovies.institute/",
    "https://prmovies.press/"
];
const WORKER_BASE = "https://bold-darkness-d959.poonamchouhan076.workers.dev";

function getRandomUserAgent() {
    return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

async function fetchWithTimeout(url, options = {}, ms = 8000) {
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

function isCloudflareChallengeHtml(text = '') {
    return /cf-browser-verification|challenge-platform|just a moment\.\.\.|attention required! \| cloudflare/i.test(text);
}

function isSpeedoEmbedUrl(url = '') {
    return /^https?:\/\/(?:[a-z0-9-]+\.)*speedostream[a-z0-9-]*\.[a-z]+\/[^\s"'<>]+/i.test(url.trim());
}

function extractEmbedUrl(detailHtml) {
    if (!detailHtml || isCloudflareChallengeHtml(detailHtml)) return '';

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

    if (detailHtml && !isCloudflareChallengeHtml(detailHtml)) {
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

async function fetchJsonBothModes(wpApiUrl, siteOrigin) {
    const reasons = [];

    // 1. Direct
    try {
        const directRes = await fetchWithTimeout(wpApiUrl, {
            headers: {
                "User-Agent": getRandomUserAgent(),
                "Accept": "application/json,text/plain,*/*",
                "Referer": `${siteOrigin}/`
            }
        }, 7000);

        const directText = await directRes.text();
        if (isCloudflareChallengeHtml(directText)) {
            reasons.push(`Direct: Challenge (${directRes.status})`);
        } else if (!directRes.ok) {
            reasons.push(`Direct: Status ${directRes.status}`);
        } else {
            const parsed = JSON.parse(directText);
            if (Array.isArray(parsed)) return { posts: parsed, mode: 'direct' };
            reasons.push("Direct: Invalid JSON array");
        }
    } catch (err) {
        reasons.push(`Direct: ${err.message}`);
    }

    // 2. Worker
    try {
        const workerRes = await fetchWithTimeout(buildWorkerSiteUrl(wpApiUrl), {
            headers: {
                "User-Agent": getRandomUserAgent(),
                "Accept": "application/json,text/plain,*/*",
                "Referer": `${siteOrigin}/`
            }
        }, 8500);

        const workerText = await workerRes.text();
        if (isCloudflareChallengeHtml(workerText)) {
            reasons.push(`Worker: Challenge (${workerRes.status})`);
        } else if (!workerRes.ok) {
            reasons.push(`Worker: Status ${workerRes.status}`);
        } else {
            const parsed = JSON.parse(workerText);
            if (Array.isArray(parsed)) return { posts: parsed, mode: 'worker' };
            reasons.push("Worker: Invalid JSON array");
        }
    } catch (err) {
        reasons.push(`Worker: ${err.message}`);
    }

    throw new Error(`[SEARCH_API] Failed in both modes (${wpApiUrl}) -> ${reasons.join(' | ')}`);
}

async function fetchDetailHtmlBothModes(movieHref, siteOrigin) {
    // 1. Direct
    try {
        const directRes = await fetchWithTimeout(movieHref, {
            headers: {
                "User-Agent": getRandomUserAgent(),
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Referer": `${siteOrigin}/`
            }
        }, 6500);

        const directHtml = await directRes.text();
        if (directRes.ok && directHtml && !isCloudflareChallengeHtml(directHtml)) {
            return { html: directHtml, mode: 'direct', status: directRes.status };
        }
    } catch (e) {}

    // 2. Worker
    try {
        const workerRes = await fetchWithTimeout(buildWorkerSiteUrl(movieHref), {
            headers: {
                "User-Agent": getRandomUserAgent(),
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Referer": `${siteOrigin}/`
            }
        }, 8000);

        const workerHtml = await workerRes.text();
        if (workerRes.ok && workerHtml && !isCloudflareChallengeHtml(workerHtml)) {
            return { html: workerHtml, mode: 'worker', status: workerRes.status };
        }
        return { html: '', mode: 'worker', status: workerRes.status };
    } catch (e) {
        return { html: '', mode: 'worker', status: 0 };
    }
}

async function mapInBatches(items, batchSize, fn) {
    const results = [];
    for (let i = 0; i < items.length; i += batchSize) {
        const chunk = items.slice(i, i + batchSize);
        const chunkResults = await Promise.all(chunk.map(fn));
        results.push(...chunkResults);
    }
    return results;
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
        const isDebug = ((req.query && req.query.debug) || parsedUrl.searchParams.get('debug') || '') === '1';

        if (!play) {
            const matchId = parsedUrl.pathname.match(/\/([a-zA-Z0-9]+)\.m3u8/);
            if (matchId && matchId[1]) {
                play = matchId[1];
            }
        }

        const liveSiteWithSlash = await getLiveDomain(SITE_CANDIDATES);
        const siteOrigin = liveSiteWithSlash.replace(/\/$/, "");

        // --- PLAY MODE ---
        if (play) {
            play = play.split('|')[0].split('?')[0].replace('.m3u8', '').replace('.html', '').replace(/^\/+/, '').trim();

            const officialSite = `${siteOrigin}/`;
            const streamBase = await getLiveDomain(["https://speedostream1.com/", "https://speedostream.com/"]);
            const embedUrl = `${streamBase.replace(/\/$/, "")}/embed-${play}.html`;

            const streamRes = await fetchWithTimeout(embedUrl, {
                headers: {
                    "Host": new URL(streamBase).host,
                    "Connection": "keep-alive",
                    "Cache-Control": "max-age=0",
                    "User-Agent": getRandomUserAgent(),
                    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
                    "Referer": officialSite,
                    "Origin": siteOrigin,
                    "Sec-Fetch-Dest": "iframe",
                    "Sec-Fetch-Mode": "navigate",
                    "Sec-Fetch-Site": "cross-site",
                    "Accept-Language": "en-US,en;q=0.9"
                }
            }, 8000);

            if (!streamRes.ok) {
                return res.status(streamRes.status === 403 ? 403 : streamRes.status).send(
                    `Blocked or Forbidden! Server status: ${streamRes.status} | URL: ${embedUrl}`
                );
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
            ? `${siteOrigin}/wp-json/wp/v2/posts?search=${encodeURIComponent(searchQuery)}&per_page=15`
            : `${siteOrigin}/wp-json/wp/v2/posts?per_page=15`;

        const { posts, mode: searchMode } = await fetchJsonBothModes(wpApiUrl, siteOrigin);

        let speedoFoundCount = 0;
        let detailEmptyCount = 0;

        const entries = await mapInBatches(posts, 4, async (post) => {
            const title = decodeHtmlEntities((post.title && post.title.rendered) ? post.title.rendered : '');
            const movieHref = post.link || '';
            if (!title || !movieHref) return '';

            const detailResult = await fetchDetailHtmlBothModes(movieHref, siteOrigin);
            const embedUrl = extractEmbedUrl(detailResult.html);

            if (!embedUrl) {
                detailEmptyCount++;
                return '';
            }

            speedoFoundCount++;
            const imgUrl = extractPosterFromPost(post, detailResult.html);
            return `#EXTINF:-1 tvg-logo="${imgUrl}" group-title="✨Mymovies",${title}\n${embedUrl}\n`;
        });

        if (isDebug) {
            const debugReport = [
                "#EXTM3U",
                `#DEBUG siteOrigin=${siteOrigin}`,
                `#DEBUG searchMode=${searchMode}`,
                `#DEBUG postsCount=${posts.length}`,
                `#DEBUG speedoFoundCount=${speedoFoundCount}`,
                `#DEBUG detailEmptyCount=${detailEmptyCount}`,
                ...entries.filter(Boolean)
            ].join('\n');

            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            return res.status(200).send(debugReport);
        }

        const playlist = "#EXTM3U\n" + entries.join('');

        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        return res.status(200).send(playlist);

    } catch (err) {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        return res.status(200).send("#EXTM3U\n#ERROR: " + err.message);
    }
};
