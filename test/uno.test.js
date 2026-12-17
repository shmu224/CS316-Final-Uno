const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const game = require("../game");

const card = (id, color, face) => ({ id, color, face });
const fixture = (hands, pile = []) => ({
   hands, pile, discard: [card(99, "red", "5")], color: "red", turn: 0,
   drawn: null, uno: null, winner: null, version: 0, events: []
});
test("a fresh table has two seven-card hands and 108 distinct cards", () => {
   const g = game.start();
   assert.deepEqual(g.hands.map(hand => hand.length), [7, 7]);
   assert.equal(new Set([...g.hands.flat(), ...g.pile, game.top(g)].map(c => c.id)).size, 108);
   assert.match(game.top(g).face, /^\d$/);
});
test("color and symbol matching, turn enforcement, Skip and Reverse", () => {
   const g = fixture([[card(1, "red", "Reverse"), card(2, "blue", "Reverse"), card(3, "yellow", "8")], [card(4, "blue", "4")]]);
   assert.deepEqual(game.choices(g, 0).cards, [1]);
   assert.throws(() => game.move(g, 1, { type: "play", card: 4 }));
   assert.throws(() => game.move(g, 0, { type: "draw" }));
   game.move(g, 0, { type: "play", card: 1 });
   assert.equal(g.turn, 0);
   assert.deepEqual(game.choices(g, 0).cards, [2]);
   game.move(g, 0, { type: "play", card: 2 });
   assert.equal(g.turn, 0);
   const skip = fixture([[card(1, "red", "Skip"), card(2, "red", "1")], [card(3, "blue", "4")]]);
   game.move(skip, 0, { type: "play", card: 1 });
   assert.equal(skip.turn, 0);
});
test("draw, pass, and reshuffle preserve the top discard", () => {
   const g = fixture([[card(1, "blue", "4")], [card(2, "green", "6")]]);
   g.discard.unshift(card(3, "red", "8"));
   game.move(g, 0, { type: "draw" });
   assert.equal(game.top(g).id, 99);
   assert.deepEqual(game.choices(g, 0).cards, [3]);
   assert.equal(game.choices(g, 0).pass, true);
   game.move(g, 0, { type: "pass" });
   assert.equal(g.turn, 1);
});
test("Wild, Draw Two, Wild Draw Four, declaring and catching Uno", () => {
   const g = fixture([[card(1, "wild", "+4"), card(2, "red", "+2")], [card(3, "green", "3")]],
      Array.from({ length: 8 }, (_, i) => card(20 + i, "green", "4")));
   assert.deepEqual(game.choices(g, 0).cards, [2]);
   game.move(g, 0, { type: "play", card: 2 });
   assert.equal(g.hands[1].length, 3);
   assert.equal(g.turn, 0);
   game.move(g, 1, { type: "catch" });
   assert.equal(g.hands[0].length, 3);
   assert.equal(g.uno, null);
   assert.throws(() => game.move(g, 0, { type: "play", card: 1 }));
   game.move(g, 0, { type: "play", card: 1, color: "blue" });
   assert.equal(g.color, "blue");
   assert.equal(g.hands[1].length, 7);
   const h = fixture([[card(1, "wild", "Wild"), card(2, "blue", "1")], [card(3, "green", "3")]]);
   game.move(h, 0, { type: "play", card: 1, color: "blue" });
   assert.equal(h.turn, 1);
   game.move(h, 0, { type: "uno" });
   assert.equal(game.choices(h, 1).catch, false);
   const win = fixture([[card(1, "red", "8")], [card(2, "green", "3")]]);
   game.move(win, 0, { type: "play", card: 1 });
   assert.equal(win.winner, 0);
   assert.throws(() => game.move(win, 0, { type: "draw" }));
});
test("computer can use the shared engine through a complete round", () => {
   const g = game.start();
   for (let i = 0; g.winner === null && i < 1000; i++) {
      if (g.turn === 1) game.move(g, 1, game.computer(g));
      else {
         const choice = game.choices(g, 0);
         const action = choice.cards.length ? { type: "play", card: choice.cards[0], color: "red", sayUno: true } :
            { type: choice.draw ? "draw" : "pass" };
         game.move(g, 0, action);
      }
   }
   assert.ok([0, 1].includes(g.winner));
});

test("HTTP: accounts, hidden opponent cards, rewards, storage, and disruption", { timeout: 15000 }, async t => {
   const temp = fs.mkdtempSync(path.join(os.tmpdir(), "uno-test-"));
   let child;
   async function run() {
      child = spawn(process.execPath, ["server.js"], {
         cwd: path.resolve(__dirname, ".."), env: { ...process.env, RENDER: "", PORT: "0",
            DATA_DIR: temp, MATCH_TIMEOUT_MS: "650" }
      });
      const [out] = await once(child.stdout, "data");
      return "http://127.0.0.1:" + /\d+/.exec(out.toString())[0];
   }
   async function stop() {
      if (child?.exitCode === null && child.signalCode === null) {
         const ended = once(child, "exit");
         child.kill();
         await ended;
      }
   }
   t.after(async () => { await stop(); fs.rmSync(temp, { recursive: true, force: true }); });
   let base = await run();
   function browser() {
      let session = "";
      return async (endpoint, data) => {
         const headers = { Cookie: session };
         if (data !== undefined) headers["Content-Type"] = "application/json";
         const r = await fetch(base + "/api/" + endpoint, { headers,
            ...(data !== undefined ? { method: "POST", body: JSON.stringify(data) } : {}) });
         const set = r.headers.get("set-cookie");
         if (set) session = set.split(";")[0];
         return { status: r.status, ...(await r.json()) };
      };
   }
   const a = browser(), b = browser();
   const alice = { username: "Alice", password: "alice-test-password", back: "tide" };
   const bob = { username: "Bob", password: "bob-test-password", back: "orchid" };
   assert.match(await (await fetch(base)).text(), /Uno After Hours/);
   assert.equal((await a("leaderboards")).status, 401);
   assert.equal((await a("create", { ...alice, back: "" })).status, 400);
   assert.equal((await a("create", alice)).status, 201);
   assert.equal((await b("create", bob)).status, 201);
   assert.equal((await a("buy", { item: "sunburst" })).status, 400);
   assert.equal((await a("equip", { item: "sunburst", group: "back" })).status, 400);
   async function join() {
      const hosted = await a("room", {});
      assert.equal(hosted.status, 200);
      assert.equal((await a("cpu", {})).status, 409);
      const joined = await b("join", { code: hosted.match.code });
      assert.equal(joined.match.state.hand.length, 7);
      assert.equal(joined.match.state.otherCount, 7);
      assert.equal(Object.hasOwn(joined.match.state, "hands"), false);
      assert.equal((await a("sync")).match.state.hand.length, 7);
      return joined.match.id;
   }
   for (let i = 0; i < 2; i++) {
      const id = await join();
      assert.equal((await b("leave", { match: id })).account.losses, i + 1);
      const winner = await a("sync");
      assert.equal(winner.match.result.reason, "forfeit");
      assert.equal(winner.account.coins, 15 * (i + 1));
      assert.equal((await a("sync")).account.wins, i + 1);
   }
   const purchase = await a("buy", { item: "sunburst" });
   assert.equal(purchase.account.coins, 0);
   assert.ok(purchase.account.owned.includes("sunburst"));
   assert.equal((await a("equip", { item: "sunburst", group: "back" })).account.back, "sunburst");
   assert.deepEqual((await a("leaderboards")).ranks.map(r => [r.username, r.wins]), [["Alice", 2], ["Bob", 0]]);
   await join();
   for (let i = 0; i < 5; i++) {
      await new Promise(resolve => setTimeout(resolve, 180));
      await a("sync");
   }
   const interrupted = await a("sync");
   assert.deepEqual(interrupted.match.result, { winner: null, reason: "disconnected" });
   assert.equal(interrupted.account.wins, 2);
   assert.equal((await b("sync")).account.losses, 2);
   assert.equal((await a("logout", {})).ok, true);
   await stop();
   base = await run();
   const anotherDevice = browser();
   assert.equal((await anotherDevice("login", { ...alice, password: "wrong" })).status, 401);
   const restored = await anotherDevice("login", alice);
   assert.equal(restored.account.back, "sunburst");
   assert.equal(restored.account.starter, "tide");
   assert.equal(restored.account.wins, 2);
   assert.equal(restored.account.coins, 0);
   assert.equal((await fetch(base + "/data/alice.json")).status, 404);
   assert.ok(!fs.readFileSync(path.join(temp, "alice.json"), "utf8").includes(alice.password));
});
