export default async function handler(req, res) {
  if (!("prtstream" in req.query)) {
    return res
      .status(403)
      .send(
        "❌ Access Denied ! Yah Link Sirf Prtstream App Me Chalenga Copy Karo Link Ko Or PrtStream Me jake Paste Karo"
      );
  }

  try {
    const url1 = "https://mainplaylist.poonamchouhan076.workers.dev/";
    const url3 = "https://raw.githubusercontent.com/Prtstream820894/Api/refs/heads/main/jtv_my.txt";
    const url4 = "https://upcominge-dawn-7c6bve.poonamchouhan076.workers.dev/";

const url5 = "https://sony-live-new2026.poonamchouhan076.workers.dev/";
const url6 = "https://billowing-fancode-1fec.poonamchouhan076.workers.dev/";


    const url7 = "https://primcricl-mud-e2d1.poonamchouhan076.workers.dev/";
    const url8 = "https://sport-events.poonamchouhan076.workers.dev/";
const url9 = "https://server-iota-nine-71.vercel.app/api/event";
    const url10 = "https://2nd.sm-monirul.top/@sm_iptv_bd/exp.php?tapmad=getPlaylist&sm=.m3u";

const url11 = "https://prtstream.vercel.app/api/webhigh";
const url12 = "https://raw.githubusercontent.com/poonamchouhan54/Livesx/refs/heads/main/combined_events.m3u";
const url13 = "https://raw.githubusercontent.com/srhady/sonyliv_X_prime/refs/heads/main/live.m3u";

    const fetchWithTimeout = async (url, ms = 5000) => {
      if (!url) return "";

      const controller = new AbortController();
      const id = setTimeout(() => controller.abort(), ms);

      try {
        const isUrl3 = url === url3;

        const cacheBuster = isUrl3
          ? `?nocache=${Date.now()}&r=${Math.random()}`
          : `?t=${Date.now()}`;

        const response = await fetch(url + cacheBuster, {
          signal: controller.signal,
          headers: {
            "Cache-Control": "no-cache, no-store, max-age=0",
            Pragma: "no-cache",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
          },
          ...(isUrl3 && {
            cf: {
              cacheTtl: 0,
              cacheEverything: false,
            },
          }),
        });

        return await response.text();
      } catch (err) {
        console.error(`Fetch failed for ${url}:`, err.message);
        return "";
      } finally {
        clearTimeout(id);
      }
    };

    const responses = await Promise.all([
      fetchWithTimeout(url1, 60000),
      fetchWithTimeout(url3, 100000),
      fetchWithTimeout(url4, 60000),
      fetchWithTimeout(url5, 60000),
      fetchWithTimeout(url6, 60000),
fetchWithTimeout(url7, 30000),
fetchWithTimeout(url8, 30000),
      fetchWithTimeout(url9, 30000),
fetchWithTimeout(url10, 30000),
fetchWithTimeout(url11, 60000),
fetchWithTimeout(url12, 60000);
fetchWithTimeout(url13, 60000);

    ]);

    if (!responses[0]) {
      return res.status(500).send("Main playlist failed");
    }

    let finalPlaylist = responses[0].trim();

    for (let i = 1; i < responses.length; i++) {
      const rawData = responses[i];

      if (rawData) {
        const cleaned = rawData
          .replace("#EXTM3U", "")
          .replace(/\r/g, "")
          .trim();

        if (cleaned) {
          finalPlaylist += "\n" + cleaned;
        }
      }
    }

    res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
    res.setHeader(
      "Cache-Control",
      "no-store, no-cache, must-revalidate, proxy-revalidate"
    );
    res.setHeader("Cloudflare-CDN-Cache-Control", "no-store");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");

    res.status(200).send(finalPlaylist.trim());
  } catch (error) {
    console.error(error);
    res.status(500).send("Server Error");
  }
}
