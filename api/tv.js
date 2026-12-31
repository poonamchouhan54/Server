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
    const url3 = "https://eliteyashm3u.mehengipadegi.workers.dev/";
    const url4 = "https://upcominge-dawn-7c6bve.poonamchouhan076.workers.dev/";
    const url5 = "https://sony-live-new2026.poonamchouhan076.workers.dev/";
    const url6 = "https://raw.githubusercontent.com/PRTSTREAM/Cricket-/refs/heads/main/cricket_live.m3u";
    const url7 = "https://primcricl-mud-e2d1.poonamchouhan076.workers.dev/";
    const url8 = "https://raw.githubusercontent.com/PRTSTREAM/Tntevent/refs/heads/main/live_events.m3u";
    const url9 = "https://raw.githubusercontent.com/poonamchouhan54/Star-epg/refs/heads/main/output/live_events.m3u";
    const url10 = "https://raw.githubusercontent.com/poonamchouhan54/Epgworld/refs/heads/main/docs/live-sports-epg.m3u";
    const url11 = "https://billowing-fancode-1fec.poonamchouhan076.workers.dev/";
    const url12 = "https://raw.githubusercontent.com/srhady/sonyliv_X_prime/refs/heads/main/live.m3u";
    const url13 = "https://raw.githubusercontent.com/poonamchouhan54/Livesx/main/output/live_streams.m3u";
    const url14 = "https://prtstream.vercel.app/api/webhigh";
    const url15 = "https://raw.githubusercontent.com/poonamchouhan54/Livesx/refs/heads/main/combined_events_clean.m3u";
    const url16 = "https://raw.githubusercontent.com/poonamchouhan54/Being-event/refs/heads/main/bein_live.m3u";

    const fetchWithTimeout = async (url, ms = 10000) => {
      if (!url) return "";

      const controller = new AbortController();
      const id = setTimeout(() => controller.abort(), ms);

      try {
        const isUrl3 = url === url3;
        const separator = url.includes("?") ? "&" : "?";
        const cacheBuster = isUrl3
          ? `${separator}nocache=${Date.now()}&r=${Math.random()}`
          : `${separator}t=${Date.now()}`;

        const response = await fetch(url + cacheBuster, {
          signal: controller.signal,
          headers: {
            "Cache-Control": "no-cache, no-store, max-age=0",
            Pragma: "no-cache",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
          },
        });

        if (!response.ok) {
          console.error(`HTTP ${response.status} for ${url}`);
          return "";
        }

        return await response.text();
      } catch (err) {
        console.error(`Fetch failed for ${url}:`, err.message);
        return "";
      } finally {
        clearTimeout(id);
      }
    };

    const responses = await Promise.all([
      fetchWithTimeout(url1, 15000),
      fetchWithTimeout(url3, 15000),
      fetchWithTimeout(url4, 10000),
      fetchWithTimeout(url5, 10000),
      fetchWithTimeout(url6, 10000),
      fetchWithTimeout(url7, 10000),
      fetchWithTimeout(url8, 10000),
      fetchWithTimeout(url9, 10000),
      fetchWithTimeout(url10, 30000),
      fetchWithTimeout(url11, 10000),
      fetchWithTimeout(url12, 10000),
      fetchWithTimeout(url13, 10000),
      fetchWithTimeout(url14, 10000),
      fetchWithTimeout(url15, 10000),
      fetchWithTimeout(url16, 10000),
    ]);

    if (!responses[0]) {
      return res.status(502).send("Main playlist failed");
    }

    let finalPlaylist = responses[0].trim();

    for (let i = 1; i < responses.length; i++) {
      const rawData = responses[i];
      if (rawData) {
        const cleaned = rawData
          .replace(/^#EXTM3U\s*/i, "")
          .replace(/\r/g, "")
          .trim();

        if (cleaned) {
          finalPlaylist += "\n" + cleaned;
        }
      }
    }

    res.setHeader("Content-Type", "application/vnd.apple.mpegurl; charset=utf-8");
    res.setHeader(
      "Cache-Control",
      "no-store, no-cache, must-revalidate, proxy-revalidate"
    );
    res.setHeader("Cloudflare-CDN-Cache-Control", "no-store");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");

    return res.status(200).send(finalPlaylist.trim());
  } catch (error) {
    console.error("Handler error:", error);
    return res.status(500).send("Server Error");
  }
}
