export default async function handler(req, res) {
  if (!("prtstream" in req.query)) {
    return res
      .status(403)
      .send(
        "❌ Access Denied ! Yah Link Sirf Prtstream App Me Chalenga Copy Karo Link Ko Or PrtStream Me jake Paste Karo"
      );
  }

  try {
    const urls = [
      { url: "https://mainplaylist.poonamchouhan076.workers.dev/", timeout: 12000, isUrl3: false },
      { url: "https://eliteyashm3u.mehengipadegi.workers.dev/", timeout: 12000, isUrl3: true },
      { url: "https://upcominge-dawn-7c6bve.poonamchouhan076.workers.dev/", timeout: 8000, isUrl3: false },
      { url: "https://sony-live-new2026.poonamchouhan076.workers.dev/", timeout: 8000, isUrl3: false },
      { url: "https://raw.githubusercontent.com/PRTSTREAM/Cricket-/refs/heads/main/cricket_live.m3u", timeout: 8000, isUrl3: false },
      { url: "https://primcricl-mud-e2d1.poonamchouhan076.workers.dev/", timeout: 8000, isUrl3: false },
      { url: "https://raw.githubusercontent.com/PRTSTREAM/Tntevent/refs/heads/main/live_events.m3u", timeout: 8000, isUrl3: false },
      { url: "https://epg-events.prtstream.workers.dev/", timeout: 8000, isUrl3: false },
      { url: "https://tapmad-feather-790e.prtstream.workers.dev/", timeout: 12000, isUrl3: false },
      { url: "https://billowing-fancode-1fec.poonamchouhan076.workers.dev/", timeout: 8000, isUrl3: false },
      { url: "https://raw.githubusercontent.com/srhady/sonyliv_X_prime/refs/heads/main/live.m3u", timeout: 8000, isUrl3: false },
      { url: "https://raw.githubusercontent.com/poonamchouhan54/Livesx/main/output/live_streams.m3u", timeout: 8000, isUrl3: false },
      { url: "https://prtstream.vercel.app/api/webhigh?prtstream=1", timeout: 8000, isUrl3: false },
      { url: "https://raw.githubusercontent.com/poonamchouhan54/Livesx/refs/main/combined_events_clean.m3u", timeout: 8000, isUrl3: false },
      { url: "https://raw.githubusercontent.com/poonamchouhan54/Being-event/refs/heads/main/bein_live.m3u", timeout: 8000, isUrl3: false },
    ];

    const fetchWithTimeout = async ({ url, timeout, isUrl3 }) => {
      const controller = new AbortController();
      const id = setTimeout(() => controller.abort(), timeout);

      try {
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

    const settled = await Promise.allSettled(urls.map(fetchWithTimeout));
    const contents = settled.map((r) => (r.status === "fulfilled" ? r.value : ""));

    const parts = [];
    let hasHeader = false;

    for (const raw of contents) {
      if (!raw) continue;
      const normalized = raw.replace(/\r/g, "").trim();
      if (!normalized) continue;

      if (!hasHeader && /^#EXTM3U/i.test(normalized)) {
        hasHeader = true;
        parts.push(normalized);
      } else {
        parts.push(normalized.replace(/^#EXTM3U\s*/i, "").trim());
      }
    }

    if (parts.length === 0) {
      return res.status(502).send("All upstream playlists failed");
    }

    const finalPlaylist = (hasHeader ? "" : "#EXTM3U\n") + parts.join("\n");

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
