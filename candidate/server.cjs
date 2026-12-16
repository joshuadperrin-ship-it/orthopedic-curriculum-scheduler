const { DatabaseSync } = require("node:sqlite"),
  fs = require("node:fs"),
  crypto = require("node:crypto"),
  http = require("node:http");
process.chdir(__dirname);
const { validate, makeICS, check, fixed } = require("./shared.cjs");
const db = new DatabaseSync(process.env.DB || "staging.sqlite");
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY, role TEXT, salt TEXT, hash TEXT);
CREATE TABLE IF NOT EXISTS history(rev INTEGER PRIMARY KEY, name TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP, state TEXT);
CREATE TABLE IF NOT EXISTS feed(id INTEGER PRIMARY KEY, key TEXT, body TEXT);
PRAGMA user_version=1;`);
const sql = (q) => db.prepare(q),
  random = () => crypto.randomBytes(32).toString("hex");
sql("INSERT OR IGNORE INTO feed VALUES(1,?,NULL)").run(random());
const sessions = new Map(),
  tries = new Map();
function upsert(name, role, password) {
  check(
    typeof name === "string" &&
      /^\S+@\S+$/.test(name) &&
      ["admin", "editor", "viewer", "disabled"].includes(role),
    "Invalid user",
  );
  let old = sql("SELECT * FROM users WHERE name=?").get(name);
  check(old || password, "New user requires password");
  check(!password || password.length >= 14, "Use at least 14 characters");
  let salt = password ? random() : old.salt,
    hash = password
      ? crypto.scryptSync(password, salt, 64).toString("hex")
      : old.hash;
  sql("INSERT OR REPLACE INTO users VALUES(?,?,?,?)").run(
    name,
    role,
    salt,
    hash,
  );
  for (let [k, v] of sessions) if (v.name === name) sessions.delete(k);
}
if (!sql("SELECT 1 FROM users WHERE role='admin'").get()) {
  check(
    process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD,
    "Set ADMIN_EMAIL and ADMIN_PASSWORD for first launch",
  );
  upsert(
    process.env.ADMIN_EMAIL.toLowerCase(),
    "admin",
    process.env.ADMIN_PASSWORD,
  );
}
const port = Number(process.env.PORT || 8787),
  origin = process.env.ORIGIN || "http://127.0.0.1:" + port;
const assets = [
  "index.html",
  "app.js",
  "pages.js",
  "app.css",
  "rules.js",
  "engine.js",
  "seed.js",
];
http
  .createServer(async (req, res) => {
    let path = req.url.slice(1) || "index.html",
      post = req.method === "POST";
    function send(val, code = 200, type = "application/json") {
      res.writeHead(code, {
        "Content-Type": type + "; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy":
          "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
      });
      res.end(type === "application/json" ? JSON.stringify(val) : val);
    }
    try {
      if (path === "staging-config.js")
        return send("window.WSU_STAGE=null", 200, "text/javascript");
      if (assets.includes(path))
        return send(
          fs.readFileSync(path),
          200,
          path.endsWith("js")
            ? "text/javascript"
            : path.endsWith("css")
              ? "text/css"
              : "text/html",
        );
      let feed = sql("SELECT * FROM feed").get();
      if (path === "calendar/" + feed.key + ".ics" && feed.body)
        return send(feed.body, 200, "text/calendar");
      if (!path.startsWith("api/"))
        return send({ error: "Unknown resource" }, 404);
      path = path.slice(4);
      let b = {};
      if (post) {
        check(
          req.headers.origin === origin &&
            req.headers["content-type"] === "application/json",
          "Invalid request origin",
        );
        let parts = [],
          size = 0;
        for await (let part of req) {
          size += part.length;
          check(size < 12000000, "Too large");
          parts.push(part);
        }
        b = JSON.parse(Buffer.concat(parts).toString());
      }
      let sid = req.headers.cookie?.match(/(?:^|; )wsu=([a-f0-9]+)/)?.[1],
        session = sessions.get(sid);
      const cookie = (value) =>
        res.setHeader(
          "Set-Cookie",
          "wsu=" +
            value +
            "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" +
            (value ? 28800 : 0) +
            (origin.startsWith("https:") ? "; Secure" : ""),
        );
      if (post && path === "login") {
        let name = b.email.toLowerCase(),
          u = sql("SELECT * FROM users WHERE name=?").get(name);
        let recent = (tries.get(name) || []).filter(
          (t) => Date.now() - t < 60000,
        );
        check(recent.length < 6, "Retry in one minute");
        tries.set(name, [...recent, Date.now()]);
        let hash = crypto.scryptSync(b.password, u?.salt || "none", 64);
        check(
          u &&
            u.role !== "disabled" &&
            crypto.timingSafeEqual(Buffer.from(u.hash, "hex"), hash),
          "Invalid credentials",
        );
        let key = random();
        sessions.set(key, {
          name,
          role: u.role,
          expires: Date.now() + 28800000,
        });
        cookie(key);
        return send({});
      }
      if (post && path === "logout") {
        sessions.delete(sid);
        cookie("");
        return send({});
      }
      if (!session || session.expires < Date.now())
        return path === "state"
          ? send({ role: "guest" })
          : send({ error: "Sign in first" }, 401);
      let { name, role } = session,
        admin = role === "admin";
      let last = sql(
          "SELECT rev,state FROM history ORDER BY rev DESC LIMIT 1",
        ).get(),
        rev = last?.rev || 0,
        state = last && JSON.parse(last.state);
      if (path === "state") return send({ name, role, rev, state });
      if (role === "viewer") return send({ error: "Read only" }, 403);
      if (path === "history")
        return send(
          sql("SELECT rev,name,at FROM history ORDER BY rev DESC").all(),
        );
      if (/^history\/\d+$/.test(path))
        return send(
          JSON.parse(
            sql("SELECT state FROM history WHERE rev=?").get(+path.slice(8))
              .state,
          ),
        );
      if (post && path === "save") {
        if (b.rev !== rev)
          return send(
            {
              error:
                "Newer draft saved. Back up your changes before refreshing.",
            },
            409,
          );
        validate(b.state);
        if (!admin && state) {
          check(state.start === b.state.start, "Admin required for rollover");
          for (let x of state.events.filter(fixed)) {
            let e = b.state.events.find(
              (e) => e.date === x.date && e.id === x.id,
            );
            check(
              e &&
                e.locked === x.locked &&
                e.status === x.status &&
                e.presenter === x.presenter,
              "Admin required to change protected dates",
            );
          }
        }
        b.state.revision = rev + 1;
        sql("INSERT INTO history(rev,name,state) VALUES(?,?,?)").run(
          rev + 1,
          name,
          JSON.stringify(b.state),
        );
        return send({ rev: rev + 1 });
      }
      if (!admin) return send({ error: "Admin required" }, 403);
      if (path === "users") {
        if (post) {
          let email = b.email.toLowerCase();
          check(email !== name, "A second admin must change your access");
          upsert(email, b.role, b.password);
        }
        return send(sql("SELECT name,role FROM users ORDER BY name").all());
      }
      if (post && path === "publish") {
        check(state && b.rev === rev, "Refresh first");
        validate(state, true);
        sql("UPDATE feed SET body=?").run(makeICS(state, rev));
        return send({ rev });
      }
      if (path === "feed") return send({ key: feed.key });
      if (post && path === "rotate") {
        sql("UPDATE feed SET key=?").run(random());
        return send({});
      }
      send({ error: "Unknown request" }, 404);
    } catch (e) {
      send({ error: e.message }, 400);
    }
  })
  .listen(port, "127.0.0.1", () => console.log("Staging " + origin));
