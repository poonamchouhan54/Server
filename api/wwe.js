const fetch = require("node-fetch");
const cheerio = require("cheerio");

const SOURCE_JSON_URL = "https://wwe-json.prtstream.workers.dev/";
const CONCURRENCY = 6;
const REQUEST_TIMEOUT_MS = 8000;

async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// HTML ke andar se sirf Livestream button ke href links nikalna
function extractLivestreamLinks(html) {
  const links = new Set();
  const $ = cheerio.load(html);

  const fragments = [html];
  $("textarea").each((_, el) => {
    const inner = $(el).val() || $(el).text();
    if (inner && inner.includes("<")) {
      fragments.push(inner);
    }
  });

  for (const frag of fragments) {
    const $frag = cheerio.load(frag);
    $frag(".episodeRepeater a, a").each((_, aEl) => {
      const $a = $frag(aEl);
      const href = ($a.attr("href") || "").trim();
      const text = ($a.text() || "").trim().toLowerCase();
      const cls = ($a.attr("class") || "").toLowerCase();

      if (!href || !href.startsWith("http")) return;

      const isLivestreamBtn =
        text.includes("livestream") ||
        text.includes("live stream") ||
        cls.includes("sawlive");

      if (isLivestreamBtn) {
        links.add(href);
      }
    });
  }

  return Array.from(links);
}

// Har { title, href, img } object ko process karke "embed" list add/replace karna
async function processItem(item) {
  if (!item || typeof item !== "object") return item;

  const pageUrl = typeof item.href === "string" && item.href.startsWith("http") ? item.href : null;
  if (!pageUrl) {
    return { ...item, embed: item.embed || [] };
  }

  try {
    const res = await fetchWithTimeout(pageUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
        Referer: pageUrl
      }
    });

    if (!res.ok) {
      return { ...item, embed: item.embed || [] };
    }

    const html = await res.text();
    const livestreamLinks = extractLivestreamLinks(html);

    return {
      ...item,
      embed: livestreamLinks.length > 0 ? livestreamLinks : (item.embed || [])
    };
  } catch (_) {
    return { ...item, embed: item.embed || [] };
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
        error: "Failed to fetch source JSON",
        status: response.status
      });
    }

    const data = await response.json();
    const list = Array.isArray(data) ? data : (Array.isArray(data.items) ? data.items : []);
    const updatedList = await runPool(list, processItem, CONCURRENCY);

    return res.status(200).json(updatedList);
  } catch (err) {
    return res.status(500).json({
      error: "Internal scraper error",
      message: err.message
    });
  }
};
