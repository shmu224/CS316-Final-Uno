const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { randomBytes, randomInt, scryptSync, timingSafeEqual } = require("node:crypto");
const game = require("./game");

const dir = process.env.DATA_DIR || path.join(__dirname, "data");
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const pending = path.join(dir, "_transaction.json");
const file = id => path.join(dir, id + ".json");
const read = name => JSON.parse(fs.readFileSync(name, "utf8"));
function write(name, data) {
   fs.writeFileSync(name + ".tmp", JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
   fs.renameSync(name + ".tmp", name);
}
function recover() {
   if (!fs.existsSync(pending)) return;
   for (const account of read(pending)) write(file(account.id), account);
   fs.unlinkSync(pending);
}
function commit(accounts) {
   write(pending, accounts);
   recover();
}
const load = id => fs.existsSync(file(id)) ? read(file(id)) : null;
const starter = ["ember", "tide", "orchid"];
const shop = [
   { id: "sunburst", name: "Sunburst", group: "back", price: 30, blurb: "A gold card back with bold stripes." },
   { id: "frost", name: "Frost", group: "back", price: 45, blurb: "A pale blue card back cut with diagonal lines." },
   { id: "ultraviolet", name: "Ultraviolet", group: "table", price: 30, blurb: "A deep violet table with a soft pink glow." },
   { id: "canyon", name: "Canyon", group: "table", price: 45, blurb: "A terracotta table warmed by amber light." }
];
const reward = 15;
const sessions = new Map();
const rooms = new Map();
const matches = new Map();
const active = new Map();
const authLimits = new Map();
const timeout = Number(process.env.MATCH_TIMEOUT_MS) || 10000;
const weekHours = 24 * 60 * 60;

function rankings() {
   return fs.readdirSync(dir).filter(name => /^[a-z0-9_]{3,24}\.json$/.test(name) && name !== "_transaction.json")
      .map(name => read(path.join(dir, name)))
      .sort((a, b) => b.wins - a.wins || a.username.localeCompare(b.username))
      .map((a, i) => ({ rank: i + 1, username: a.username, wins: a.wins }));
}
function publicAccount(a) {
   const row = rankings().find(row => row.username === a.username);
   return {
      username: a.username, rank: row?.rank, coins: a.coins, wins: a.wins,
      losses: a.losses, starter: a.starter, owned: a.owned, back: a.back, table: a.table
   };
}
function cookie(token, age, req) {
   const secure = process.env.RENDER === "true" || req.socket.encrypted;
   return "uno_session=" + token + "; HttpOnly; SameSite=Lax; Path=/; Max-Age=" + age + (secure ? "; Secure" : "");
}
function tokenFor(req) { return /(?:^|;\s*)uno_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || "")?.[1]; }
function logIn(req, res, id) {
   const token = randomBytes(32).toString("hex");
   sessions.delete(tokenFor(req));
   sessions.set(token, { id, until: Date.now() + weekHours * 1000 });
   res.setHeader("Set-Cookie", cookie(token, weekHours, req));
}
function credentials(username, password) {
   if (typeof username !== "string" || typeof password !== "string" || !username.trim() || !password.trim()) {
      fail("Enter a username and password.", 400);
   }
   if (!/^[a-zA-Z0-9_]{3,24}$/.test(username.trim()) || username.trim().toLowerCase() === "_transaction" || password.length > 128) {
      fail("Use 3–24 letters, numbers, or underscores for your username and a password of at most 128 characters.");
   }
   return username.trim().toLowerCase();
}
function finish(m, winner, reason) {
   if (m.result) return;
   if (winner !== null) {
      const updates = m.players.map((player, seat) => {
         if (!player.id) return null;
         const a = load(player.id);
         if (!a.results.includes(m.id)) {
            if (winner === seat) { a.wins++; a.coins += reward; }
            else a.losses++;
            a.results.push(m.id);
         }
         return a;
      }).filter(Boolean);
      commit(updates);
   }
   m.result = { winner, reason };
   m.ended = Date.now();
}
function settle(m) {
   if (m.state?.winner !== null && m.state?.winner !== undefined) finish(m, m.state.winner, "completed");
}
function sweep(now) {
   for (const [token, session] of sessions) if (session.until < now) sessions.delete(token);
   for (const [key, entry] of authLimits) if (entry.until < now) authLimits.delete(key);
   for (const m of matches.values()) {
      if (!m.result) settle(m);
      if (m.result) {
         if (now - m.ended > 30 * 60 * 1000) {
            matches.delete(m.id);
            for (const player of m.players) if (active.get(player.id) === m) active.delete(player.id);
         }
         continue;
      }
      if (!m.state && now - m.players[0].seen > timeout) {
         rooms.delete(m.code);
         finish(m, null, "room-closed");
      } else if (m.mode === "live" && m.state && m.players.some(p => now - p.seen > timeout)) {
         finish(m, null, "disconnected");
      }
   }
}
function botLater(m) {
   if (!m.state || m.mode !== "cpu" || m.result || m.bot || !game.computer(m.state)) return;
   const pausingForUno = m.state.uno === 0;
   m.bot = setTimeout(() => {
      m.bot = null;
      if (m.result || m.state.winner !== null) return;
      try {
         recover();
         const action = game.computer(m.state);
         if (!action) return;
         game.move(m.state, 1, action);
         settle(m);
         botLater(m);
      } catch (error) { console.error(error); }
   }, pausingForUno ? 2700 : 850);
   m.bot.unref();
}
function addMatch(account, mode) {
   const m = {
      id: randomBytes(12).toString("hex"), mode, players: [player(account)],
      state: mode === "cpu" ? game.start() : null, result: null
   };
   if (mode === "live") {
      do { m.code = randomInt(100000, 1000000).toString(); } while (rooms.has(m.code));
      rooms.set(m.code, m);
   } else m.players.push({ username: "Computer", id: null });
   matches.set(m.id, m);
   active.set(account.id, m);
   return m;
}
function player(a) { return { id: a.id, username: a.username, seen: Date.now() }; }
function view(m, id) {
   if (!m) return null;
   const seat = m.players.findIndex(p => id === p.id);
   const g = m.state;
   return {
      id: m.id, mode: m.mode, code: m.code, seat, result: m.result,
      names: m.players.map(p => p.username),
      state: g ? {
         turn: g.turn, version: g.version, events: g.events, top: game.top(g),
         pile: g.pile.length, color: g.color, hand: g.hands[seat],
         otherCount: g.hands[1 - seat].length,
         choices: m.result ? { cards: [] } : game.choices(g, seat)
      } : null
   };
}
function leave(id) {
   const m = active.get(id);
   if (!m) return;
   if (!m.result && m.state && m.mode === "live") finish(m, 1 - m.players.findIndex(p => p.id === id), "forfeit");
   else if (!m.result) finish(m, null, m.mode === "cpu" ? "abandoned" : "room-closed");
   if (m.code) rooms.delete(m.code);
   active.delete(id);
}
function fail(message, status = 400) { throw Object.assign(Error(message), { status }); }
function json(res, code, value) {
   res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
   res.end(JSON.stringify(value));
}
async function body(req) {
   if (req.headers["content-type"]?.split(";")[0] !== "application/json") fail("Expected JSON.", 415);
   const chunks = [];
   let size = 0;
   for await (const bytes of req) {
      size += bytes.length;
      if (size > 4096) fail("Request too large.", 413);
      chunks.push(bytes);
   }
   try {
      const parsed = JSON.parse(Buffer.concat(chunks));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
   } catch {}
   fail("Invalid request.");
}
function authBudget(req) {
   const key = (process.env.RENDER === "true" && req.headers["x-forwarded-for"]?.split(",").at(-1)?.trim()) || req.socket.remoteAddress;
   const entry = authLimits.get(key) || { count: 0, until: Date.now() + 60000 };
   if (entry.count >= 30) fail("Too many attempts. Try again in a minute.", 429);
   entry.count++;
   authLimits.set(key, entry);
}
const assets = {
   "/": ["index.html", "text/html"],
   "/style.css": ["style.css", "text/css"],
   "/app.js": ["app.js", "text/javascript"]
};
const server = http.createServer(async (req, res) => {
   res.setHeader("Cache-Control", "no-store");
   res.setHeader("X-Content-Type-Options", "nosniff");
   res.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
   const route = req.url.split("?")[0];
   const post = req.method === "POST";
   try {
      if (["GET", "HEAD"].includes(req.method) && Object.hasOwn(assets, route)) {
         const [name, type] = assets[route];
         res.writeHead(200, { "Content-Type": type + "; charset=utf-8" });
         return res.end(req.method === "HEAD" ? undefined : fs.readFileSync(path.join(__dirname, "public", name)));
      }
      if (!route.startsWith("/api/")) return json(res, 404, { error: "Not found." });
      const input = post ? await body(req) : {};
      // Storage and gameplay updates are synchronous after the request body is received.
      recover();
      sweep(Date.now());
      const token = tokenFor(req);
      const session = sessions.get(token);
      if (post && (route === "/api/create" || route === "/api/login")) {
         authBudget(req);
         const id = credentials(input.username, input.password);
         if (route === "/api/create") {
            if (!starter.includes(input.back)) fail("Choose your starter card back.");
            if (load(id)) fail("That username is already taken.", 409);
            const salt = randomBytes(16).toString("hex");
            const password = scryptSync(input.password, salt, 64).toString("hex");
            const a = { id, username: input.username.trim(), salt, password, wins: 0, losses: 0,
               coins: 0, starter: input.back, owned: [input.back], back: input.back,
               table: "classic", results: [] };
            write(file(id), a);
            logIn(req, res, id);
            return json(res, 201, { account: publicAccount(a), match: null, shop });
         }
         const a = load(id);
         const key = scryptSync(input.password, a?.salt || "missing-user-fixed-salt", 64);
         if (!a || !timingSafeEqual(key, Buffer.from(a.password, "hex"))) fail("Incorrect username or password.", 401);
         logIn(req, res, id);
         const m = active.get(id);
         if (m && !m.result) m.players.find(p => p.id === id).seen = Date.now();
         return json(res, 200, { account: publicAccount(a), match: view(m, id), shop });
      }
      if (!session) {
         if (route === "/api/bootstrap" && req.method === "GET") return json(res, 200, { account: null });
         fail("Please log in first.", 401);
      }
      const id = session.id;
      let a = load(id);
      if (!a) fail("Please create an account again.", 401);
      let m = active.get(id);
      if (post && route === "/api/logout") {
         if (m?.state && m.mode === "live" && !m.result) leave(id);
         else { write(file(id), a); leave(id); }
         sessions.delete(token);
         res.setHeader("Set-Cookie", cookie("", 0, req));
         return json(res, 200, { ok: true });
      }
      if (post && route === "/api/leave") {
         if (m && input.match !== m.id) fail("That match has already changed.", 409);
         leave(id);
      } else if (post && ["/api/cpu", "/api/room", "/api/join"].includes(route)) {
         if (m && !m.result) fail("Finish or leave your current match first.", 409);
         if (route === "/api/join") {
            const room = rooms.get(String(input.code || "").trim());
            if (!room || room.state || room.result || room.players[0].id === id) fail("That room is unavailable.", 404);
            room.players.push(player(a));
            room.state = game.start();
            rooms.delete(room.code);
            active.set(id, room);
         } else addMatch(a, route === "/api/cpu" ? "cpu" : "live");
      } else if (post && route === "/api/move") {
         if (!m || !m.state || m.result || input.match !== m.id) fail("This match is no longer active.", 409);
         if (input.version !== m.state.version) fail("The table changed. Try again.", 409);
         const seat = m.players.findIndex(p => p.id === id);
         try { game.move(m.state, seat, input); } catch (error) { fail(error.message); }
         m.players[seat].seen = Date.now();
         settle(m);
         botLater(m);
      } else if (post && route === "/api/disconnected") {
         if (m && input.match === m.id && m.mode === "live" && m.state && !m.result) finish(m, null, "disconnected");
      } else if (post && route === "/api/buy") {
         const item = shop.find(item => item.id === input.item);
         if (!item || a.owned.includes(item.id)) fail("This item is unavailable.");
         if (a.coins < item.price) fail("You do not have enough coins for " + item.name + ".");
         a.coins -= item.price;
         a.owned.push(item.id);
         write(file(id), a);
      } else if (post && route === "/api/equip") {
         const group = input.group;
         if (!["back", "table"].includes(group)) fail("Choose a valid item.");
         const item = shop.find(item => item.id === input.item && item.group === group);
         const baseline = group === "back" ? a.starter : "classic";
         if (input.item !== baseline && !(item && a.owned.includes(item.id))) fail("You do not own that item.");
         a[group] = input.item;
         write(file(id), a);
      } else if (req.method === "GET" && route === "/api/leaderboards") {
         return json(res, 200, { ranks: rankings() });
      } else if (!(req.method === "GET" && ["/api/bootstrap", "/api/sync"].includes(route))) {
         return json(res, 404, { error: "Not found." });
      }
      m = active.get(id);
      if (m && !m.result) m.players.find(p => p.id === id).seen = Date.now();
      a = load(id);
      return json(res, 200, { account: publicAccount(a), match: view(m, id), shop });
   } catch (error) {
      if (!error.status) console.error(error);
      if (!res.headersSent) json(res, error.status || 500,
         { error: error.status ? error.message : "The server could not save or load your data. Please try again." });
      else res.end();
   }
});
setInterval(() => {
   try { recover(); sweep(Date.now()); } catch (error) { console.error(error); }
}, 1000).unref();
server.listen(Number(process.env.PORT) || 3000, "0.0.0.0", () => console.log("Listening on port " + server.address().port));
