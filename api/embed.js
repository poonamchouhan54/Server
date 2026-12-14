const fetch = require('node-fetch');

const WORKER = "https://calm-fog-6b07.poonamchouhan076.workers.dev";
const SITE = "https://prmovies.institute";
const UA = "Mozilla/5.0 (Linux; Android 13; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";

const viaWorker = (url) => `${WORKER}/?site=${encodeURIComponent(url)}`;

const cleanText = (s = "") =>
  s.replace(/<[^>]+>/g, " ")
   .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
   .replace(/&amp;/g, "&")
   .replace(/&quot;/g, '"')
   .replace(/&#039;/g, "'")
   .replace(/\s+/g, " ")
   .trim();

function extractEmbed(html = "") {
  const m =
    html.match(/<iframe[^>]+(?:src|data-src)=["']([^"']*speedostream[^"']*)["']/i) ||
    html.match(/https?:\/\/(?:[a-z0-9-]+\.)*speedostream[a-z0-9-]*\.[a-z]+\/[^\s"'<>)]+/i);
  return m ? (m[1] || m[0]).trim() : "";
}

function extractPoster(post, html = "") {
  const img =
    (post.content && post.content.rendered && post.content.rendered.match(/<img[^>]+src=["']([^"']+)["']/i)) ||
    html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
  return img ? img[1].trim() : "";
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", "text/plain; charset=utf-8");

  try {
    const q = ((req.query && req.query.q) || "").trim();
    const apiUrl = `${SITE}/wp-json/wp/v2/posts?search=${encodeURIComponent(q)}&per_page=15`;

    const apiRes = await fetch(viaWorker(apiUrl), {
      headers: { "User-Agent": UA, "Accept": "application/json,text/plain,*/*" }
    });
    const posts = await apiRes.json();

    if (!Array.isArray(posts) || posts.length === 0) {
      return res.status(200).send("#EXTM3U\n#ERROR: No posts from API");
    }

    const items = await Promise.all(
      posts.map(async (post) => {
        const title = cleanText((post.title && post.title.rendered) || "");
        const href = post.link || "";
        if (!title || !href) return "";

        const pageRes = await fetch(viaWorker(href), {
          headers: { "User-Agent": UA, "Accept": "text/html,*/*" }
        });
        const html = await pageRes.text();
        const embed = extractEmbed(html);
        if (!embed) return "";

        const poster = extractPoster(post, html);
        return `#EXTINF:-1 tvg-logo="${poster}" group-title="✨Mymovies",${title}\n${embed}\n`;
      })
    );

    return res.status(200).send("#EXTM3U\n" + items.join(""));
  } catch (err) {
    return res.status(200).send("#EXTM3U\n#ERROR: " + err.message);
  }
};
