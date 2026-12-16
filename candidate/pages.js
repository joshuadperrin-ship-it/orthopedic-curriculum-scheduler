const stage = window.WSU_STAGE;
const sandbox = !!stage && !stage.url && !stage.key;
const remote = !!stage && !sandbox;
const authKey = "wsu-stage:" + stage?.url;
function stageCheck() {
  if (
    !/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(stage.url) ||
    stage.url.includes("puyoxeussrrjccklmqjm") ||
    !/^sb_publishable_[\w-]+$/.test(stage.key)
  )
    throw Error("Choose a separate staging project and its publishable key.");
}
async function supabaseRequest(path, body) {
  stageCheck();
  const token = sessionStorage.getItem(authKey);
  async function post(route, value, access) {
    let r = await fetch(stage.url + route, {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      headers: {
        apikey: stage.key,
        "Content-Type": "application/json",
        ...(access ? { Authorization: "Bearer " + access } : {}),
      },
      body: JSON.stringify(value),
    });
    let result = await r.json().catch(() => null);
    if (!r.ok) {
      if (r.status === 401 && access) sessionStorage.removeItem(authKey);
      throw Error(
        result?.message ||
          result?.msg ||
          result?.error_description ||
          "Session expired. Back up unsaved work and sign in again.",
      );
    }
    return result;
  }
  const rpc = (op, payload = {}, access = token) =>
    post("/rest/v1/rpc/wsu_stage_request", { op, payload }, access);
  if (path === "login") {
    let v = await post("/auth/v1/token?grant_type=password", body);
    if (!v?.access_token) throw Error("Sign in failed");
    await rpc("state", {}, v.access_token);
    sessionStorage.setItem(authKey, v.access_token);
    return {};
  }
  if (path === "logout") {
    sessionStorage.removeItem(authKey);
    if (token)
      await post("/auth/v1/logout?scope=local", {}, token).catch(() => {});
    return {};
  }
  if (!token && path === "state") return { role: "guest" };
  if (!token) throw Error("Sign in to staging");
  if (path.startsWith("history/"))
    return rpc("restore", { rev: Number(path.slice(8)) });
  if (path === "users" && body)
    return rpc("member", { email: body.email, role: body.role });
  if (path === "publish") {
    const saved = await rpc("state");
    if (saved.rev !== body.rev) throw Error("Refresh before publishing");
    validate(saved.state, true);
    return rpc("publish", {
      rev: saved.rev,
      ics: makeICS(saved.state, saved.rev),
    });
  }
  if (path === "feed") {
    const v = await rpc(path);
    return {
      url:
        stage.url +
        "/functions/v1/wsu-calendar?token=" +
        encodeURIComponent(v.key),
    };
  }
  return rpc(path, body);
}
