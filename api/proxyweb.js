const fetch = require("node-fetch");

module.exports = async (req, res) => {
  const targetUrl = req.query.site;

  if (!targetUrl) {
    return res
      .status(400)
      .send("Error: Please provide ?site=https://example.com");
  }

  let parsedTarget;
  try {
    parsedTarget = new URL(targetUrl);
    if (!["http:", "https:"].includes(parsedTarget.protocol)) {
      return res.status(400).send("Error: Invalid protocol");
    }
  } catch (e) {
    return res.status(400).send("Error: Invalid site URL");
  }

  const headers = {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Referer": parsedTarget.origin + "/",
    "Origin": parsedTarget.origin,
    "Accept":
      "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
  };

  if (req.headers["x-client-cookie"]) {
    headers["Cookie"] = req.headers["x-client-cookie"];
  }

  try {
    const response = await fetch(parsedTarget.href, {
      method: "GET",
      headers,
      redirect: "follow",
    });

    const body = await response.text();

    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader(
      "Content-Type",
      response.headers.get("content-type") || "text/html; charset=utf-8"
    );
    return res.status(response.status).send(body);
  } catch (err) {
    return res.status(500).send("Proxy Error: " + err.message);
  }
};
