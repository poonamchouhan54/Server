let memorySession = {
  domain: "",
  cookie: "",
  userAgent: "Mozilla/5.0 (Linux; Android 13; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
  updatedAt: null
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 200, headers: corsHeaders });
    }

    // 1. Save session from ?captcha / ?captch
    if (url.pathname === "/save-session" && request.method === "POST") {
      try {
        const body = await request.json();
        memorySession = {
          domain: (body.domain || memorySession.domain || "").trim(),
          cookie: (body.cookie || "").trim(),
          userAgent: (body.userAgent || memorySession.userAgent).trim(),
          updatedAt: new Date().toISOString()
        };

        if (env.SESSION_KV) {
          await env.SESSION_KV.put("pr_session", JSON.stringify(memorySession));
        }

        return new Response(JSON.stringify({ ok: true, session: memorySession }), {
          status: 200,
          headers: { "Content-Type": "application/json", ...corsHeaders }
        });
      } catch (e) {
        return new Response(JSON.stringify({ ok: false, error: e.message }), {
          status: 400,
          headers: { "Content-Type": "application/json", ...corsHeaders }
        });
      }
    }

    // 2. Load saved session for ?q=... search
    if (url.pathname === "/get-session") {
      let current = memorySession;
      if (env.SESSION_KV) {
        const kvVal = await env.SESSION_KV.get("pr_session", "json");
        if (kvVal) current = kvVal;
      }
      return new Response(JSON.stringify(current), {
        status: 200,
        headers: { "Content-Type": "application/json", ...corsHeaders }
      });
    }

    // 3. Proxy ?site=... with saved session if available
    const targetSite = url.searchParams.get("site");
    if (!targetSite) {
      return new Response("Missing ?site= parameter", { status: 400, headers: corsHeaders });
    }

    let activeSession = memorySession;
    if (env.SESSION_KV) {
      const kvVal = await env.SESSION_KV.get("pr_session", "json");
      if (kvVal) activeSession = kvVal;
    }

    const headers = {
      "User-Agent": activeSession.userAgent || "Mozilla/5.0 (Linux; Android 13; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
      "Accept": request.headers.get("Accept") || "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
      "Referer": new URL(targetSite).origin + "/"
    };

    if (activeSession.cookie) {
      headers["Cookie"] = activeSession.cookie;
    }

    const upstream = await fetch(targetSite, { headers, redirect: "follow" });
    const text = await upstream.text();

    return new Response(text, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("Content-Type") || "text/html; charset=utf-8",
        ...corsHeaders
      }
    });
  }
};
