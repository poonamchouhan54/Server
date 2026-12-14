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

let localSession = {
    cookie: '',
    userAgent: USER_AGENTS[1],
    domain: '',
    updatedAt: null
};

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

function extractSetCookies(res) {
    if (!res || !res.headers) return '';
    if (typeof res.headers.raw === 'function') {
        const rawHeaders = res.headers.raw()['set-cookie'] || [];
        return rawHeaders
            .map(line => line.split(';')[0].trim())
            .filter(Boolean)
            .join('; ');
    }
    const single = res.headers.get('set-cookie');
    return single ? single.split(';')[0].trim() : '';
}

async function saveSessionToWorker(sessionObj) {
    localSession = { ...localSession, ...sessionObj, updatedAt: new Date().toISOString() };
    try {
        await fetchWithTimeout(`${WORKER_BASE}/save-session`, {
            method: 'POST',
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(localSession)
        }, 5000);
    } catch (e) {}
}

async function loadSessionFromWorker() {
    try {
        const res = await fetchWithTimeout(`${WORKER_BASE}/get-session`, {
            headers: { "Accept": "application/json" }
        }, 5000);
        if (res.ok) {
            const data = await res.json();
            if (data && (data.cookie || data.domain || data.userAgent)) {
                localSession = { ...localSession, ...data };
            }
        }
    } catch (e) {}
    return localSession;
}

async function getLiveDomain(testUrls) {
    if (localSession.domain) {
        return localSession.domain.endsWith('/') ? localSession.domain : `${localSession.domain}/`;
    }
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
    return /cf-browser-verification|challenge-platform|just a moment\.\.\.|attention required! \| cloudflare|performing security verification/i.test(text);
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
    if (post && post.poster) {
        return decodeHtmlEntities(post.poster);
    }

    const contentImg = (post && post.content && post.content.rendered)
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

function extractPostsFromSearchHtml(html = '') {
    if (!html || isCloudflareChallengeHtml(html)) return [];

    const items = [];
    const seenLinks = new Set();

    const anchorRegex = /<a[^>]+href=["'](https?:\/\/[^"']+(?:-Watch-online-full-movie|\/[^"'#?]+))["'][^>]*>([\s\S]*?)<\/a>/gi;
    let match;
    while ((match = anchorRegex.exec(html)) !== null) {
        const href = decodeHtmlEntities(match[1]);
        if (!href || seenLinks.has(href)) continue;
        if (/\/category\/|\/tag\/|\/page\/|\/director\/|\/stars\/|\/country\/|\/release-year\/|\/quality\//i.test(href)) continue;

        const innerHtml = match[2] || '';
        const imgMatch = innerHtml.match(/<img[^>]+(?:data-src|src)=["']([^"']+)["'][^>]*>/i);
        const altMatch = innerHtml.match(/<img[^>]+alt=["']([^"']+)["'][^>]*>/i);

        let title = decodeHtmlEntities(innerHtml);
        if (!title && altMatch && altMatch[1]) {
            title = decodeHtmlEntities(altMatch[1]);
        }
        if (!title) {
            try {
                const slug = new URL(href).pathname.split('/').filter(Boolean).pop() || '';
                title = decodeHtmlEntities(slug.replace(/-Watch-online-full-movie.*/i, '').replace(/-/g, ' '));
            } catch (e) {}
        }

        if (title && title.length >= 2) {
            seenLinks.add(href);
            items.push({
                title: { rendered: title },
                link: href,
                poster: imgMatch && imgMatch[1] ? imgMatch[1] : ''
            });
        }
    }

    return items.slice(0, 15);
}

function buildTargetHeaders(siteOrigin, acceptHeader, session) {
    const headers = {
        "User-Agent": (session && session.userAgent) || getRandomUserAgent(),
        "Accept": acceptHeader,
        "Accept-Language": "en-US,en;q=0.9",
        "Referer": `${siteOrigin}/`
    };
    if (session && session.cookie) {
        headers["Cookie"] = session.cookie;
    }
    return headers;
}

async function fetchWithSession(targetUrl, siteOrigin, acceptHeader, session) {
    const reasons = [];

    // 1. Direct with saved session cookie
    try {
        const directRes = await fetchWithTimeout(targetUrl, {
            headers: buildTargetHeaders(siteOrigin, acceptHeader, session)
        }, 7500);

        const cookiesFound = extractSetCookies(directRes);
        if (cookiesFound) {
            await saveSessionToWorker({
                domain: siteOrigin,
                cookie: session && session.cookie ? `${session.cookie}; ${cookiesFound}` : cookiesFound,
                userAgent: (session && session.userAgent) || USER_AGENTS[1]
            });
        }

        const directText = await directRes.text();
        if (isCloudflareChallengeHtml(directText)) {
            reasons.push(`Direct: Challenge (${directRes.status})`);
        } else if (!directRes.ok) {
            reasons.push(`Direct: Status ${directRes.status}`);
        } else if (directText) {
            return { text: directText, mode: 'direct-session', status: directRes.status };
        }
    } catch (err) {
        reasons.push(`Direct: ${err.message}`);
    }

    // 2. Worker fallback with saved session
    try {
        const workerUrl = `${WORKER_BASE}/?site=${encodeURIComponent(targetUrl)}`;
        const workerRes = await fetchWithTimeout(workerUrl, {
            headers: buildTargetHeaders(siteOrigin, acceptHeader, session)
        }, 8500);

        const workerText = await workerRes.text();
        if (isCloudflareChallengeHtml(workerText)) {
            reasons.push(`Worker: Challenge (${workerRes.status})`);
        } else if (!workerRes.ok) {
            reasons.push(`Worker: Status ${workerRes.status}`);
        } else if (workerText) {
            return { text: workerText, mode: 'worker-session', status: workerRes.status };
        }
    } catch (err) {
        reasons.push(`Worker: ${err.message}`);
    }

    return { text: '', mode: 'none', status: 0, reasons };
}

async function fetchPostsWithSession(searchQuery, siteOrigin, session) {
    const wpApiUrl = searchQuery
        ? `${siteOrigin}/wp-json/wp/v2/posts?search=${encodeURIComponent(searchQuery)}&per_page=15`
        : `${siteOrigin}/wp-json/wp/v2/posts?per_page=15`;

    const apiResult = await fetchWithSession(
        wpApiUrl,
        siteOrigin,
        "application/json,text/plain,*/*",
        session
    );

    if (apiResult.text) {
        try {
            const parsed = JSON.parse(apiResult.text);
            if (Array.isArray(parsed) && parsed.length > 0) {
                return { posts: parsed, mode: apiResult.mode, source: 'wp-json' };
            }
        } catch (e) {}
    }

    const htmlSearchUrl = searchQuery
        ? `${siteOrigin}/?s=${encodeURIComponent(searchQuery)}`
        : `${siteOrigin}/`;

    const htmlResult = await fetchWithSession(
        htmlSearchUrl,
        siteOrigin,
        "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        session
    );

    if (htmlResult.text) {
        const htmlPosts = extractPostsFromSearchHtml(htmlResult.text);
        if (htmlPosts.length > 0) {
            return { posts: htmlPosts, mode: htmlResult.mode, source: 'html-search' };
        }
    }

    const allReasons = [
        ...(apiResult.reasons || []),
        ...(htmlResult.reasons || ['No posts found'])
    ];
    throw new Error(`[SEARCH_API] Failed -> ${allReasons.join(' | ')}`);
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

async function parseRequestBody(req) {
    if (req.body && typeof req.body === 'object') {
        return req.body;
    }
    return new Promise((resolve) => {
        let raw = '';
        req.on('data', chunk => { raw += chunk.toString(); });
        req.on('end', () => {
            try {
                resolve(JSON.parse(raw));
            } catch (e) {
                const params = new URLSearchParams(raw);
                resolve(Object.fromEntries(params.entries()));
            }
        });
    });
}

function renderCaptchaBridge(targetUrl, challengeHtml, extractedCookies, statusMessage = '') {
    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Captcha / Session Bridge</title>
<style>
body{background:#111;color:#fff;font-family:sans-serif;padding:14px;margin:0}
.box{background:#1b1b1b;border:1px solid #333;border-radius:8px;padding:12px;margin-bottom:14px}
input,textarea,button{width:100%;padding:9px;margin:6px 0;border-radius:6px;border:1px solid #333;background:#111;color:#fff;box-sizing:border-box}
button{background:#e50914;border:none;font-weight:bold;cursor:pointer}
.ok{background:#19351f;border:1px solid #2e7d32;padding:10px;border-radius:6px;margin-bottom:10px}
iframe{width:100%;height:340px;border:1px solid #444;border-radius:8px;background:#fff}
small{color:#aaa;display:block;line-height:1.4}
</style>
</head>
<body>
<div class="box">
  <h3>Challenge / Session Capture</h3>
  ${statusMessage ? `<div class="ok">${statusMessage}</div>` : ''}
  <form method="POST" action="/api/embed?captcha=1">
    <label>Target Domain</label>
    <input type="text" name="domain" value="${targetUrl}" />
    <label>User-Agent</label>
    <input type="text" name="userAgent" value="${localSession.userAgent || USER_AGENTS[1]}" />
    <label>Session Cookie (auto-detected if returned, or paste here)</label>
    <textarea name="cookie" rows="3" placeholder="cf_clearance=...; PHPSESSID=...">${extractedCookies || localSession.cookie || ''}</textarea>
    <button type="submit">Save Session to Worker & All Users</button>
  </form>
  <small>Target response from: <b>${targetUrl}</b>. If Cloudflare shows a JS/Turnstile challenge below, note that cross-origin browser challenges may block iframe interaction and require opening the target site directly in your browser to copy cookies.</small>
</div>
<div class="box">
  <h4>Target Page / Challenge Preview</h4>
  <iframe srcdoc="${(challengeHtml || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></iframe>
</div>
</body>
</html>`;
}

module.exports = async (req, res) => {
    try {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');

        if (req.method === 'OPTIONS') {
            return res.status(200).end();
        }

        const parsedUrl = new URL(req.url || '/', `https://${(req.headers && req.headers.host) || 'localhost'}`);
        const isCaptchaRoute =
            parsedUrl.searchParams.has('captcha') ||
            parsedUrl.searchParams.has('captch') ||
            (req.query && ('captcha' in req.query || 'captch' in req.query));

        await loadSessionFromWorker();

        // --- CAPTCHA / CHALLENGE SESSION ROUTE ---
        if (isCaptchaRoute) {
            if (req.method === 'POST') {
                const body = await parseRequestBody(req);
                const newDomain = (body.domain || '').trim();
                const newCookie = (body.cookie || '').trim();
                const newUA = (body.userAgent || '').trim() || localSession.userAgent || USER_AGENTS[1];

                await saveSessionToWorker({
                    domain: newDomain,
                    cookie: newCookie,
                    userAgent: newUA
                });

                res.setHeader('Content-Type', 'text/html; charset=utf-8');
                return res.status(200).send(
                    renderCaptchaBridge(newDomain || SITE_CANDIDATES[0], '', newCookie, 'Saved session for users.')
                );
            }

            const targetSite = await getLiveDomain(SITE_CANDIDATES);
            const ua = localSession.userAgent || USER_AGENTS[1];
            const probeRes = await fetchWithTimeout(targetSite, {
                headers: {
                    "User-Agent": ua,
                    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                    "Accept-Language": "en-US,en;q=0.9"
                }
            }, 8000);

            const foundCookies = extractSetCookies(probeRes);
            const htmlBody = await probeRes.text();

            if (foundCookies) {
                await saveSessionToWorker({
                    domain: targetSite,
                    cookie: foundCookies,
                    userAgent: ua
                });
            }

            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            return res.status(200).send(
                renderCaptchaBridge(
                    targetSite,
                    htmlBody,
                    foundCookies,
                    foundCookies ? `Captured cookie automatically: ${foundCookies}` : ''
                )
            );
        }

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
                    ...buildTargetHeaders(officialSite, "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8", localSession),
                    "Host": new URL(streamBase).host,
                    "Connection": "keep-alive",
                    "Cache-Control": "max-age=0",
                    "Origin": siteOrigin,
                    "Sec-Fetch-Dest": "iframe",
                    "Sec-Fetch-Mode": "navigate",
                    "Sec-Fetch-Site": "cross-site"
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

        // --- LIST / SEARCH MODE (?q=...) ---
        const { posts, mode: searchMode, source: searchSource } = await fetchPostsWithSession(
            searchQuery,
            siteOrigin,
            localSession
        );

        let speedoFoundCount = 0;
        let detailEmptyCount = 0;

        const entries = await mapInBatches(posts, 4, async (post) => {
            const title = decodeHtmlEntities((post.title && post.title.rendered) ? post.title.rendered : '');
            const movieHref = post.link || '';
            if (!title || !movieHref) return '';

            const detailRes = await fetchWithSession(
                movieHref,
                siteOrigin,
                "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                localSession
            );
            const embedUrl = extractEmbedUrl(detailRes.text);

            if (!embedUrl) {
                detailEmptyCount++;
                return '';
            }

            speedoFoundCount++;
            const imgUrl = extractPosterFromPost(post, detailRes.text);
            return `#EXTINF:-1 tvg-logo="${imgUrl}" group-title="✨Mymovies",${title}\n${embedUrl}\n`;
        });

        if (isDebug) {
            const debugReport = [
                "#EXTM3U",
                `#DEBUG siteOrigin=${siteOrigin}`,
                `#DEBUG searchSource=${searchSource}`,
                `#DEBUG searchMode=${searchMode}`,
                `#DEBUG cookieSet=${Boolean(localSession.cookie)}`,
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
