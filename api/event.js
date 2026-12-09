const JSON_URL = "https://lingering-surf-17b2.prtstream.workers.dev/";
const PLAYLIST_URL = "https://mainplaylist.poonamchouhan076.workers.dev/";
const SONY_PLAYLIST_URL =
  "https://raw.githubusercontent.com/sportlive18/Sonyliv-Playlist-Autoupdate/refs/heads/main/sony.m3u";
const JIO_PLAYLIST_URL =
  "https://raw.githubusercontent.com/Prtstream820894/Jio-tv-playlist/refs/heads/main/playlist.m3u";

function parsePlaylistBlocks(playlistText) {
  if (!playlistText) return [];
  const rawBlocks = playlistText.split(/(?=#EXTINF:)/g);
  return rawBlocks.filter((b) => b.trim().startsWith("#EXTINF:"));
}

async function fetchOptionalText(url, label) {
  try {
    const r = await fetch(url);
    if (!r.ok) {
      console.warn(`${label} fetch failed: ${r.status}`);
      return "";
    }
    return await r.text();
  } catch (err) {
    console.warn(`${label} fetch error:`, err.message);
    return "";
  }
}

export default async function handler(req, res) {
  try {
    // 1. JSON aur teeno playlists parallel fetch karo
    const [jsonRes, primaryText, sonyText, jioText] = await Promise.all([
      fetch(JSON_URL).then((r) => {
        if (!r.ok) throw new Error("JSON fetch failed: " + r.status);
        return r.json();
      }),
      fetchOptionalText(PLAYLIST_URL, "Primary playlist"),
      fetchOptionalText(SONY_PLAYLIST_URL, "Sony playlist"),
      fetchOptionalText(JIO_PLAYLIST_URL, "Jio playlist"),
    ]);

    const channelsData = jsonRes;
    const primaryBlocks = parsePlaylistBlocks(primaryText);
    const sonyBlocks = parsePlaylistBlocks(sonyText);
    const jioBlocks = parsePlaylistBlocks(jioText);

    let finalLivePlaylist = "#EXTM3U\n";

    // 2. Diye gaye blocks mein channel dhoondhne ka function
    function findInBlocks(blocks, searchKey, excludeDigital = false) {
      const key = searchKey.toLowerCase().trim();

      return blocks.find((block) => {
        const lowerBlock = block.toLowerCase();

        // Channel ke naam wala hissa hi check karo
        const firstLine = lowerBlock.split(/\r?\n/)[0];
        const commaIndex = firstLine.indexOf(",");

        const channelName = (
          commaIndex !== -1 ? firstLine.substring(commaIndex + 1) : firstLine
        ).trim();

        // Digital channel ko pehli search mein skip karo
        if (excludeDigital && channelName.includes("digital")) {
          return false;
        }

        // Special channel name matching
        if (
          key.includes("star sports 1 hindi hd") &&
          channelName.includes("star sports 1 hindi")
        ) {
          return true;
        }

        if (
          key.includes("star sports 1 hd") &&
          channelName.includes("star sports 1")
        ) {
          return true;
        }

        if (
          key.includes("star sports 2 hindi hd") &&
          channelName.includes("star sports hindi 2")
        ) {
          return true;
        }

        if (
          key.includes("star sports 2 hd") &&
          channelName.includes("star sports 2")
        ) {
          return true;
        }

        if (
          key.includes("star sports 3") &&
          channelName.includes("star sports 3")
        ) {
          return true;
        }

        if (
          key.includes("select 1") &&
          channelName.includes("star sports select 1")
        ) {
          return true;
        }

        if (
          key.includes("select 2") &&
          channelName.includes("star sports select 2")
        ) {
          return true;
        }

        // General matching: HD hata kar naam match karo
        const normalizedKey = key
          .replace(/\bhd\b/g, "")
          .replace(/\s+/g, " ")
          .trim();

        return channelName.includes(normalizedKey);
      });
    }

    // 3. Order: Primary -> Sony -> Jio
    function findChannel(searchKey, excludeDigital = false) {
      return (
        findInBlocks(primaryBlocks, searchKey, excludeDigital) ||
        findInBlocks(sonyBlocks, searchKey, excludeDigital) ||
        findInBlocks(jioBlocks, searchKey, excludeDigital)
      );
    }

    // 4. Sirf live channels process karo
    for (const [key, info] of Object.entries(channelsData)) {
      if (info.status !== "live" || !info.title || !info.channel_name) {
        continue;
      }

      const searchKey = info.channel_name.toLowerCase();

      // Pehle bina Digital wala channel dhoondho (Primary -> Sony -> Jio)
      let matchedBlock = findChannel(searchKey, true);

      // Bina Digital wala na mile, tabhi Digital wala dhoondho (Primary -> Sony -> Jio)
      if (!matchedBlock) {
        matchedBlock = findChannel(searchKey, false);
      }

      if (!matchedBlock) {
        continue;
      }

      let modifiedBlock = matchedBlock.trim();

      // 5. Group title replace karo
      if (/group-title="[^"]*"/i.test(modifiedBlock)) {
        modifiedBlock = modifiedBlock.replace(
          /group-title="[^"]*"/i,
          'group-title="✨✦ʟɪᴠᴇ ᴇᴠᴇɴᴛꜱ✦✨"'
        );
      }

      // 6. Clean title jo JSON se aa raha hai
      const cleanTitle = info.title;

      // 7. M3U entry mein title replace karo (Robust parsing)
      const firstLineEnd = modifiedBlock.indexOf("\n");

      const metaLine =
        firstLineEnd !== -1
          ? modifiedBlock.substring(0, firstLineEnd)
          : modifiedBlock;

      const commaIndex = metaLine.lastIndexOf(",");

      if (commaIndex !== -1 && commaIndex > metaLine.indexOf("tvg-logo")) {
        const prefix = metaLine.substring(0, commaIndex + 1);

        modifiedBlock =
          prefix + cleanTitle + modifiedBlock.substring(metaLine.length);
      } else {
        const tagMatchIndex = metaLine.indexOf("#KODIPROP");

        if (tagMatchIndex !== -1) {
          const prefix = metaLine.substring(0, tagMatchIndex);
          const tags = metaLine.substring(tagMatchIndex);

          const newMetaLine = prefix + "," + cleanTitle + tags;
          modifiedBlock = newMetaLine + modifiedBlock.substring(metaLine.length);
        } else {
          modifiedBlock =
            metaLine + "," + cleanTitle + modifiedBlock.substring(metaLine.length);
        }
      }

      // 8. Final playlist mein add karo
      finalLivePlaylist += modifiedBlock + "\n\n";
    }

    // 9. Final M3U playlist return karo
    res.setHeader("Content-Type", "audio/x-mpegurl; charset=utf-8");

    return res.status(200).send(finalLivePlaylist);
  } catch (err) {
    res.setHeader("Content-Type", "text/plain; charset=utf-8");

    return res.status(500).send("Error generating playlist: " + err.message);
  }
}
