const fetch = require("node-fetch");
const cheerio = require("cheerio");

const SOURCE_JSON_URL = "https://wwe-json.prtstream.workers.dev/";
const BROWSER_RENDER_API = process.env.BROWSER_RENDER_API || ""; // Optional: real browser endpoint URL
const CONCURRENCY = 5;
const REQUEST_TIMEOUT_MS = 10000;

async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Step 1: Page ko real browser jaise open karna (ya external browser renderer se HTML lena)
async function openInBrowser(pageUrl) {
  // Agar koi real headless browser service/worker set hai toh pehle usse render karwao
  if (BROWSER_RENDER_API) {
    const sep = BROWSER_RENDER_API.includes("?") ? "&" : "?";
    const r = await fetchWithTimeout(`${BROWSER_RENDER_API}${sep}url=${encodeURIComponent(pageUrl)}`);
    if (r.ok) {
      const html = await r.text();
      if (html && html.length > 200) return html;
    }
  }

  // Real mobile Chrome headers ke saath page fetch
  const res = await fetchWithTimeout(pageUrl, {
    redirect: "follow",
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
      Accept:
        "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
      "Sec-Fetch-Dest": "document",
      "Sec-Fetch-Mode": "navigate",
      "Sec-Fetch-Site": "none",
      "Sec-Fetch-User": "?1",
      "Upgrade-Insecure-Requests": "1"
    }
  });

  return await res.text();
}

// Step 2: Page load ke baad textarea -> #displayContent injection simulate karke SIRF Livestream links nikalna
function extractOnlyLivestreamFromRenderedDom(rawHtml) {
  const livestreamLinks = [];
  const seen = new Set();

  const addLink = (href) => {
    const clean = (href || "").trim();
    if (!clean.startsWith("http")) return;
    if (!seen.has(clean)) {
      seen.add(clean);
      livestreamLinks.push(clean);
    }
  };

  // Escaped characters normalize karo jaise jQuery string mein aate hain
  const normalizedHtml = rawHtml
    .replace(/\\'/g, "'")
    .replace(/\\"/g, '"')
    .replace(/\\\//g, "/")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

  const $ = cheerio.load(normalizedHtml);

  // Simulated DOM container (#displayContent) jisme textarea ka HTML inject hota hai
  const $virtualDom = cheerio.load('<div id="displayContent"></div>');

  // 1) Sabhi <textarea> ka content #displayContent mein daalo (jaise window.load karta hai)
  $("textarea").each((_, ta) => {
    const content = $(ta).val() || $(ta).text() || "";
    if (content.includes("<")) {
      $virtualDom("#displayContent").append(content);
    }
  });

  // 2) Agar textarea nahi mila toh directly page ke .episodeRepeater blocks uthao
  if ($virtualDom("#displayContent").children().length === 0) {
    $(".episodeRepeater").each((_, block) => {
      $virtualDom("#displayContent").append($(block).toString());
    });
  }

  // 3) Sirf Livestream wale <a> tags uthao, baaki sab skip
  const scanContainer = ($root) => {
    $root.find("a").each((_, a) => {
      const $a = $root.find ? $root.find(a) : cheerio.load(a)("a");
      const href = ($a.attr("href") || "").trim();
      const label = ($a.text() || "").replace(/\s+/g, " ").trim().toLowerCase();
      const cls = ($a.attr("class") || "").toLowerCase();

      const isLivestream =
        label.startsWith("livestream") ||
        label.includes("livestream") ||
        label.includes("live stream") ||
        cls.includes("sawlive");

      if (isLivestream) {
        addLink(href);
      }
    });
  };

  // Pehle #displayContent ke andar scan karo
  const displayHtml = $virtualDom("#displayContent").html() || "";
  if (displayHtml) {
    const $d = cheerio.load(displayHtml);
    $d("a").each((_, el) => {
      const $a = $d(el);
      const href = ($a.attr("href") || "").trim();
      const label = ($a.text() || "").replace(/\s+/g, " ").trim().toLowerCase();
      const cls = ($a.attr("class") || "").toLowerCase();

      if (
        label.startsWith("livestream") ||
        label.includes("livestream") ||
        label.includes("live stream") ||
        cls.includes("sawlive")
      ) {
        addLink(href);
      }
    });
  }

  // Agar abhi bhi khali hai toh whole page se sirf livestream button/link skip-other mode mein check karo
  if (livestreamLinks.length === 0) {
    $("a").each((_, el) => {
      const $a = $(el);
      const href = ($a.attr("href") || "").trim();
      const label = ($a.text() || "").replace(/\s+/g, " ").trim().toLowerCase();
      const cls = ($a.attr("class") || "").toLowerCase();

      if (
        label.startsWith("livestream") ||
        label.includes("livestream") ||
        label.includes("live stream") ||
        cls.includes("sawlive")
      ) {
        addLink(href);
      }
    });
  }

  return livestreamLinks;
}

async function processItem(item) {
  if (!item || typeof item !== "object") return item;
  const url = typeof item.href === "string" && item.href.startsWith("http") ? item.href : null;
  if (!url) return { ...item, embed: [] };

  try {
    const html = await openInBrowser(url);
    const embeds = extractOnlyLivestreamFromRenderedDom(html);
    return {
      ...item,
      embed: embeds
    };
  } catch (_) {
    return { ...item, embed: [] };
  }
}

async function runPool(items, workerFn, limit) {
  const results = new Array(items.length);
  let idx = 0;

  async function next() {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await workerFn(items[current]);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, next);
  await Promise.all(workers);
  return results;
}

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Access-Control-Allow-Origin", "*");

  try {
    const response = await fetchWithTimeout(SOURCE_JSON_URL);
    if (!response.ok) {
      return res.status(502).json({
        error: "Failed to fetch worker JSON",
        status: response.status
      });
    }

    const data = await response.json();
    const list = Array.isArray(data) ? data : Array.isArray(data.items) ? data.items : [];
    const updated = await runPool(list, processItem, CONCURRENCY);

    return res.status(200).json(updated);
  } catch (err) {
    return res.status(500).json({
      error: "Scraper failed",
      message: err.message
    });
  }
};
