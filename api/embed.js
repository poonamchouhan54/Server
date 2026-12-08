const fetch = require('node-fetch');

const USER_AGENTS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2.1 Safari/605.1.15",
    "Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0"
];

const SITE_ORIGIN = "https://prmovies.style";

function getRandomUserAgent() {
    return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

async function fetchWithTimeout(url, options = {}, ms = 6000) {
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
        .trim();
}

function isSpeedoEmbedUrl(url = '') {
    return /^https?:\/\/(?:[a-z0-9-]+\.)*speedostream[a-z0-9-]*\.[a-z]+\/embed-[a-zA-Z0-9]+\.html/i.test(url.trim());
}

function extractEmbedUrl(detailHtml) {
    // 1. Pehle #content-embed / .movieplay ke andar ka Speedo iframe nikalna
    const playerBlockMatch = detailHtml.match(/id=["']content-embed["'][\s\S]*?class=["'][^"']*movieplay[^"']*["'][\s\S]*?<iframe[^>]+(?:src|SRC)=["']([^"']+)["']/i);
    if (playerBlockMatch && playerBlockMatch[1]) {
        const src = decodeHtmlEntities(playerBlockMatch[1]);
        if (isSpeedoEmbedUrl(src)) return src;
    }

    // 2. Fallback: saare iframes mein se sirf Speedo embed URL uthana
    const iframeRegex = /<iframe[^>]+(?:src|SRC)=["']([^"']+)["']/gi;
    let match;
    while ((match = iframeRegex.exec(detailHtml)) !== null) {
        const src = decodeHtmlEntities(match[1]);
        if (isSpeedoEmbedUrl(src)) {
            return src;
        }
    }

    return '';
}

function extractPosterFromPost(post, detailHtml = '') {
    // Agar post object mein poster field ho ya content mein <img> ho
    const contentImg = (post.content && post.content.rendered)
        ? post.content.rendered.match(/<img[^>]+src=["']([^"']+)["']/i)
        : null;
    if (contentImg && contentImg[1]) {
        return decodeHtmlEntities(contentImg[1]);
    }

    // Detail HTML se og:image ya mvic-thumb poster
    if (detailHtml) {
        const ogImg = detailHtml.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
        if (ogImg && ogImg[1]) return decodeHtmlEntities(ogImg[1]);

        const thumbImg = detailHtml.match(/class=["'][^"']*mvic-thumb[^"']*["'][^>]*style=["'][^"']*url\(['"]?([^'")]+)['"]?\)/i);
        if (thumbImg && thumbImg[1]) return decodeHtmlEntities(thumbImg[1]);
    }

    return '';
}

module.exports = async (req, res) => {
    try {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

        if (req.method === 'OPTIONS') {
            return res.status(200).end();
        }

        let play = req.query && req.query.play ? req.query.play : null;
        let searchQuery = req.query && req.query.q ? req.query.q.trim() : '';

        if (!play) {
            let urlPath = req.url || '';
            const matchId = urlPath.match(/\/([a-zA-Z0-9]+)\.m3u8/);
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
        const apiUrl = searchQuery
            ? `${SITE_ORIGIN}/wp-json/wp/v2/posts?search=${encodeURIComponent(searchQuery)}&per_page=20`
            : `${SITE_ORIGIN}/wp-json/wp/v2/posts?per_page=20`;

        const apiRes = await fetchWithTimeout(apiUrl, {
            headers: {
                "User-Agent": getRandomUserAgent(),
                "Accept": "application/json,text/plain,*/*",
                "Referer": `${SITE_ORIGIN}/`
            }
        }, 7000);

        if (!apiRes.ok) {
            throw new Error(`WP JSON API returned status ${apiRes.status}`);
        }

        const rawText = await apiRes.text();
        let posts;
        try {
            posts = JSON.parse(rawText);
        } catch (e) {
            throw new Error("API did not return valid JSON (possibly Cloudflare challenge)");
        }

        if (!Array.isArray(posts)) {
            throw new Error("Unexpected JSON response format");
        }

        const entries = await Promise.all(
            posts.map(async (post) => {
                const title = decodeHtmlEntities((post.title && post.title.rendered) ? post.title.rendered : '');
                const movieHref = post.link || '';
                if (!title || !movieHref) return '';

                let detailHtml = '';
                let embedUrl = '';

                try {
                    const detailRes = await fetchWithTimeout(movieHref, {
                        headers: {
                            "User-Agent": getRandomUserAgent(),
                            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                            "Referer": `${SITE_ORIGIN}/`
                        }
                    }, 6000);

                    if (detailRes.ok) {
                        detailHtml = await detailRes.text();
                        embedUrl = extractEmbedUrl(detailHtml);
                    }
                } catch (err) {
                    embedUrl = '';
                }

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
