export async function calendar(request, url, key, send = fetch) {
  const secret = new URL(request.url).searchParams.get("token");
  const headers = {
    "Cache-Control": "private, no-store",
    "Content-Type": "text/calendar; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  };
  if (
    !["GET", "HEAD"].includes(request.method) ||
    !/^[a-f0-9-]{36}$/.test(secret || "")
  )
    return new Response(null, { status: 404, headers });
  try {
    const r = await send(url + "/rest/v1/rpc/wsu_stage_feed", {
      method: "POST",
      headers: { apikey: key, "Content-Type": "application/json" },
      body: JSON.stringify({ secret }),
    });
    if (!r.ok) throw Error();
    const body = await r.json();
    if (!body) return new Response(null, { status: 404, headers });
    return new Response(request.method === "HEAD" ? null : body, { headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
