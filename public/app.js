const screen = document.querySelector("#screen");
const connection = document.querySelector("#connection");
const colors = ["red", "yellow", "green", "blue"];
const names = { ember: "Ember", tide: "Tide", orchid: "Orchid", classic: "Classic felt" };
const symbols = { Skip: "⊘", Reverse: "↺", Wild: "Wild" };
const safe = value => String(value ?? "").replace(/[&<>"']/g, ch =>
   ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
let data = { account: null, match: null, shop: [] };
let page = "login", busy = false, polling = false, epoch = 0, ranks = [];
let unoArmed = false, offlineMatch = null, networkFailed = false, afterLeave = "";
let dismissedMatch = null;

async function request(path, payload, ms = 5000) {
   const ctrl = new AbortController();
   const timer = setTimeout(() => ctrl.abort(), ms);
   try {
      const response = await fetch("/api/" + path, {
         signal: ctrl.signal,
         ...(payload === undefined ? {} : {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
         })
      });
      const value = await response.json();
      if (!response.ok) throw Object.assign(Error(value.error || "Could not finish the request."), { status: response.status });
      return value;
   } catch (error) {
      if (error.status) throw error;
      throw Object.assign(Error("Could not reach the server. Check your connection and try again."), { network: true });
   } finally { clearTimeout(timer); }
}
function notice(message) {
   connection.hidden = !message;
   connection.textContent = message || "";
}
function pref(key, value) {
   try {
      if (value === undefined) return localStorage.getItem(key);
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
   } catch {}
}
function apply(next) {
   data = next;
   document.querySelector("#account-bar").hidden = !data.account;
   document.querySelector("#coin-badge").textContent = data.account ? data.account.coins + " coins" : "";
}
function auth(create = false) {
   apply({ account: null, match: null, shop: [] });
   page = create ? "create" : "login";
   screen.replaceChildren(document.querySelector("#auth-template").content.cloneNode(true));
   const get = id => document.getElementById(id);
   const form = get("auth-form"), user = get("username"), pass = get("password");
   const remember = get("remember"), submit = get("auth-submit");
   get("auth-kicker").textContent = create ? "NEW PLAYER" : "PLAYER LOGIN";
   get("auth-heading").textContent = create ? "Create your account" : "Take a seat";
   get("auth-description").textContent = create ? "Your card back and results follow your account." : "Log in to play, earn coins, and customize your cards.";
   submit.textContent = create ? "Create account" : "Log in";
   get("auth-switch").textContent = create ? "Back to login" : "Create account";
   get("auth-switch").onclick = () => auth(!create);
   get("starter-row").hidden = !create;
   get("remember-row").hidden = create;
   pass.autocomplete = create ? "new-password" : "current-password";
   pass.value = "";
   remember.checked = !create && pref("uno:remember") === "on";
   user.value = remember.checked ? pref("uno:username") || "" : "";
   const savePreference = () => {
      pref("uno:remember", remember.checked ? "on" : "off");
      pref("uno:username", remember.checked ? user.value.trim() : null);
   };
   if (!create) {
      remember.onchange = savePreference;
      user.oninput = () => { if (remember.checked) savePreference(); };
   }
   form.onsubmit = async event => {
      event.preventDefault();
      if (busy) return;
      const choice = new FormData(form).get("back");
      if (!user.value.trim() || !pass.value.trim() || (create && !choice)) {
         alert(create ? "Enter a username and password, and choose a starter card back." : "Enter your username and password.");
         return;
      }
      if (!create) savePreference();
      busy = true;
      submit.disabled = true;
      try {
         apply(await request(create ? "create" : "login", { username: user.value, password: pass.value, back: choice }));
         pass.value = "";
         notice("");
         dismissedMatch = null;
         render("menu");
      } catch (error) { alert(error.message); }
      finally { busy = false; submit.disabled = false; }
   };
}
function intro(tag, title, description = "") {
   return `<section class="intro"><p class="kicker">${tag}</p><h1>${title}</h1>${description ? `<p class="muted">${description}</p>` : ""}</section>`;
}
function label(id) { return names[id] || data.shop.find(item => item.id === id)?.name || id; }
function render(to, previous = null) {
   page = to;
   const a = data.account;
   if (to === "menu") {
      const active = data.match && !data.match.result && data.match.id !== dismissedMatch;
      screen.innerHTML = intro("MAIN MENU", `Welcome, ${safe(a.username)}.`, "Choose a table or check your collection.") +
         (afterLeave ? `<p class="result" role="status">${safe(afterLeave)}</p>` : "") +
         (active ? '<p><button class="primary" data-go="match">Return to your current match</button></p>' : "") +
         '<div class="menu-grid">' + [
            ["cpu", "Computer Battle", "Play a round against the computer."],
            ["live", "Live Battle", "Host a room or join a friend."],
            ["leaderboards", "Leaderboards", "See who has the most wins."],
            ["account", "Account Details", "Check your record, rank, and balance."],
            ["inventory", "Inventory", "Equip your card backs and table themes."],
            ["store", "Store", "Spend your coins on new looks."]
         ].map(([id, title, desc], i) => `<button class="tile ${i < 2 ? "tile-feature" : ""}" data-go="${id}"><b>${title}</b><span>${desc}</span></button>`).join("") + "</div>";
      afterLeave = "";
   } else if (to === "live") {
      screen.innerHTML = intro("ONLINE PLAY", "Live Battle", "Share a room code and play from two separate accounts.") +
         '<div class="match-lobby"><section class="panel"><h2>Host a table</h2><p>Start a private room and give the six-digit code to your opponent.</p><button class="primary" data-go="room">Create room</button></section>' +
         '<section class="panel"><h2>Join a table</h2><form class="room-form" id="join-form" novalidate><label for="room-code">Room code</label><input id="room-code" autocomplete="off" inputmode="numeric" maxlength="6"><button class="primary">Join room</button></form></section></div>';
      document.querySelector("#join-form").onsubmit = e => {
         e.preventDefault();
         const code = document.querySelector("#room-code").value.trim();
         if (!/^\d{6}$/.test(code)) return alert("Enter the six-digit room code.");
         mutate("join", { code }, "match");
      };
   } else if (to === "account") {
      const fields = { Username: a.username, Wins: a.wins, Losses: a.losses, "Leaderboard rank": "#" + a.rank, Coins: a.coins, "Starter back": label(a.starter), "Equipped back": label(a.back), Table: label(a.table) };
      screen.innerHTML = intro("PLAYER PROFILE", "Account Details") +
         `<dl class="account-grid panel">${Object.entries(fields).map(([k, v]) => `<div><dt>${k}</dt><dd>${safe(v)}</dd></div>`).join("")}</dl>`;
   } else if (to === "leaderboards") {
      screen.innerHTML = intro("WIN RANKINGS", "Leaderboards", "Combined wins from computer and live matches.") +
         '<section class="panel"><table><thead><tr><th scope="col">Rank</th><th scope="col">Player</th><th scope="col">Wins</th></tr></thead><tbody>' +
         ranks.map(row => `<tr><td>#${row.rank}</td><th scope="row">${safe(row.username)}</th><td>${row.wins}</td></tr>`).join("") + "</tbody></table></section>";
   } else if (to === "inventory" || to === "store") {
      const store = to === "store";
      const items = store ? data.shop : [
         { id: a.starter, name: label(a.starter), group: "back", blurb: "Your original card back." },
         { id: "classic", name: "Classic felt", group: "table", blurb: "Your original table color." },
         ...data.shop.filter(item => a.owned.includes(item.id))
      ];
      screen.innerHTML = intro(store ? "THE COLLECTION" : "YOUR COLLECTION", store ? "Store" : "Inventory",
         store ? `Balance: <strong>${a.coins} coins</strong>. Earn 15 coins each time you win.` : "Equip a design for your next game, or switch back to your original look.") +
         `<div class="items">${items.map(item => {
            const owned = a.owned.includes(item.id);
            const equipped = a[item.group] === item.id;
            const base = item.group === "back" ? a.starter : "classic";
            const action = store
               ? `<button class="primary" data-buy="${item.id}" ${owned ? "disabled" : ""}>${owned ? "Owned" : "Buy · " + item.price + " coins"}</button>`
               : `<button data-equip="${equipped ? base : item.id}" data-group="${item.group}" aria-pressed="${equipped}" ${equipped && item.id === base ? "disabled" : ""}>${equipped ? (item.id === base ? "Equipped" : "Turn off") : "Equip"}</button>`;
            return `<section class="panel"><div class="item-sample ${item.id}" aria-hidden="true"></div><h2>${item.name}</h2><p>${item.blurb}</p>${store ? `<p><strong>${item.price} coins</strong></p>` : equipped ? "<p>Equipped</p>" : ""}${action}</section>`;
         }).join("")}</div>`;
   } else if (to === "match") {
      renderMatch(previous);
   }
}
function cardMarkup(c, play = false, enabled = false) {
   const title = (c.color === "wild" ? "" : c.color + " ") + (c.face === "+4" ? "Wild Draw Four" : c.face === "+2" ? "Draw Two" : c.face);
   const name = symbols[c.face] || c.face;
   if (play) return `<button class="card ${c.color}" data-card="${c.id}" aria-label="Play ${title}" ${enabled ? "" : "disabled"}><b>${name}</b></button>`;
   return `<span class="card ${c.color}" aria-label="${title}" role="img"><b aria-hidden="true">${name}</b></span>`;
}
function eventText(event, m) {
   const who = event.seat === m.seat ? "You" : m.names[event.seat];
   if (event.type === "play") return who + " played " + (event.card.color === "wild" ? event.card.face + " and chose " + event.color : event.card.color + " " + event.card.face) + ".";
   if (event.type === "draw") return who + " drew " + event.total + (event.total === 1 ? " card." : " cards.");
   if (event.type === "pass") return who + " passed.";
   if (event.type === "catch") return who + " caught a missed Uno. Two-card penalty.";
   if (event.type === "uno") return who + " called Uno.";
   return "The discard pile was shuffled into the deck.";
}
function renderMatch(previous) {
   const m = data.match, a = data.account;
   if (!m) return render("menu");
   if (!m.state) {
      screen.innerHTML = intro("PRIVATE ROOM", m.result ? "Room closed" : "Waiting for a player") +
         (m.result ? '<p class="panel">Open Live Battle to start another room.</p>' :
            `<section class="panel"><p>Give this code to your opponent:</p><p class="room-code">${m.code}</p><p>Have them sign in, choose Live Battle, then enter the code under Join a table.</p><button class="quiet" data-go="menu">Cancel room</button></section>`);
      return;
   }
   const g = m.state, legal = g.choices, done = m.result;
   const last = g.events.at(-1);
   const result = done ? (done.winner === null ? (done.reason === "disconnected" ? "Connection lost. No win, loss, or coins were recorded." : "Match ended. No result recorded.") :
      (done.winner === m.seat ? "You won! +15 coins." : "You lost.") + (done.reason === "forfeit" ? " The match ended by forfeit." : "")) : "";
   const oldMatch = previous?.id === m.id ? previous : null;
   const startAnimation = !oldMatch?.state;
   const events = oldMatch?.state ? g.events.filter(e => e.seq > oldMatch.state.version) : [];
   const rect = selector => screen.querySelector(selector)?.getBoundingClientRect();
   const sourceRects = events.map(event => event.type === "draw" ? rect("#draw") :
      rect(event.seat === m.seat ? `[data-card="${event.card?.id}"]` : "#opponent .card") || rect("#hand"));
   const activeElement = document.activeElement;
   const oldCard = activeElement?.dataset?.card;
   screen.innerHTML = `<header class="match-header"><h1>${m.mode === "cpu" ? "Computer Battle" : "Live Battle"}</h1>${!done ? '<button class="danger" data-go="forfeit">Forfeit</button>' : ""}</header>
      <section class="felt ${a.table}" aria-label="Uno game table">
         <div><strong>${safe(m.names[1 - m.seat])}</strong> · ${g.otherCount} cards</div>
         <div class="hand opponent" id="opponent" aria-hidden="true">${Array.from({ length: Math.min(g.otherCount, 12) }, () => `<span class="card ${a.back}"><b>UNO</b></span>`).join("")}</div>
         <div class="center-table">
            <div class="pile-group"><button id="draw" class="card ${a.back}" data-action="draw" aria-label="Draw one card" ${legal.draw ? "" : "disabled"}><b>UNO</b></button><span class="caption">Draw · ${g.pile}</span></div>
            <div class="pile-group"><div id="discard">${cardMarkup(g.top)}</div><span class="caption">Color: ${g.color}</span></div>
         </div>
         <div class="${done ? "result" : "turn"}" role="status">${safe(result || (g.turn === m.seat ? "Your turn" : m.names[g.turn] + "’s turn"))}</div>
         <div class="hand" id="hand" aria-label="Your cards">${g.hand.map(c => cardMarkup(c, true, legal.cards.includes(c.id))).join("")}</div>
         <span class="caption">Your hand · ${g.hand.length} cards</span>
         <div class="controls">
            ${!done && (legal.uno || (g.hand.length === 2 && g.turn === m.seat)) ? `<button class="primary" data-action="uno" aria-pressed="${unoArmed}">${unoArmed ? "Uno ready" : "Call Uno"}</button>` : ""}
            ${legal.catch ? '<button class="primary" data-action="catch">Catch missed Uno</button>' : ""}
            ${legal.pass ? '<button data-action="pass">Pass</button>' : ""}
            ${done ? '<button class="primary" data-go="menu">Return to Main Menu</button>' : ""}
         </div>
         <p class="event">${last ? safe(eventText(last, m)) : "Seven cards dealt to each player."}</p>
      </section>
      <details class="rule-box"><summary>How to play</summary><p>Play a highlighted card that matches the active color or the discard’s number or symbol. If none match, draw once. You can play a matching draw or pass. Choose any color after playing a Wild; Wild Draw Four is available when you have no card of the active color. Skip and Reverse both skip the opponent in this two-player game. Draw Two and Wild Draw Four also skip the opponent. Press Call Uno before playing your second-to-last card, or as soon as you have one left. The opponent can catch a missed call before the next play or draw.</p></details>`;
   if (oldCard && screen.querySelector(`[data-card="${oldCard}"]:enabled`)) screen.querySelector(`[data-card="${oldCard}"]`).focus({ preventScroll: true });
   animateTable(startAnimation, events, sourceRects, oldMatch, m);
}
function fly(from, target, duration, delay = 0) {
   if (!from || !target) return;
   const to = target.getBoundingClientRect();
   target.animate([
      { transform: `translate(${from.left - to.left}px,${from.top - to.top}px) rotate(-9deg)`, opacity: .55 },
      { transform: "translate(0,0) rotate(0deg)", opacity: 1 }
   ], { duration, delay, fill: "backwards", easing: "cubic-bezier(.19,.72,.31,1)" });
}
function animateTable(startAnimation, events, rects, old, m) {
   if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
   const draw = screen.querySelector("#draw"), discard = screen.querySelector("#discard .card");
   if (startAnimation) {
      for (const [i, card] of [...screen.querySelectorAll("#hand .card, #opponent .card")].entries()) {
         fly(draw.getBoundingClientRect(), card, 320, i * 33);
      }
      return;
   }
   const finalPlay = events.findLastIndex(event => event.type === "play");
   if (finalPlay >= 0) fly(rects[finalPlay], discard, 380);
   for (const seat of [m.seat, 1 - m.seat]) {
      if (!events.some(event => event.type === "draw" && event.seat === seat)) continue;
      const previousIds = new Set(old.state.hand.map(card => card.id));
      const newCards = seat === m.seat
         ? m.state.hand.filter(card => !previousIds.has(card.id)).map(card => screen.querySelector(`[data-card="${card.id}"]`))
         : [...screen.querySelectorAll("#opponent .card")].slice(-Math.max(1, m.state.otherCount - old.state.otherCount));
      newCards.forEach((card, index) => fly(draw.getBoundingClientRect(), card, 345, index * 52));
   }
   if (events.some(event => event.type === "shuffle")) {
      draw.animate([{ transform: "rotate(0)" }, { transform: "rotate(17deg)" },
         { transform: "rotate(-17deg)" }, { transform: "rotate(0)" }], { duration: 450 });
   }
}
async function mutate(path, payload = {}, to = page) {
   if (busy) return;
   busy = true;
   epoch++;
   const previous = page === "match" ? data.match : null;
   try {
      const response = await request(path, payload);
      if (path === "logout") {
         offlineMatch = null;
         dismissedMatch = null;
         afterLeave = "";
         return auth();
      }
      if (path === "leave" && data.match?.state && !data.match.result && data.match.mode === "live") {
         afterLeave = "You forfeited the live match. It counts as a loss.";
      }
      apply(response);
      if (["cpu", "room", "join", "leave"].includes(path)) {
         unoArmed = false;
         dismissedMatch = null;
      }
      notice("");
      render(to, previous);
   } catch (error) {
      if (error.network) handleNetworkFailure();
      alert(path === "logout" ? "You were not logged out. " + error.message : error.message);
   } finally { busy = false; }
}
function exitToMenu(forfeit = false) {
   if (!data.account || busy) return;
   const m = data.match;
   if ((page !== "match" && !forfeit) || !m) return render("menu");
   if (networkFailed && m.mode === "live" && m.state && !m.result) {
      offlineMatch = m.id;
      dismissedMatch = m.id;
      afterLeave = "You left the disconnected table. No result is recorded for an interrupted match.";
      return render("menu");
   }
   if (m.mode === "live" && m.state && !m.result && !confirm("Leave this live match and take a loss?")) return;
   mutate("leave", { match: m.id }, "menu");
}
document.querySelector("#menu-button").onclick = () => exitToMenu();
document.querySelector("#logout-button").onclick = () => {
   if (!data.account || busy) return;
   if (data.match?.mode === "live" && data.match.state && !data.match.result && !networkFailed &&
      !confirm("Log out and forfeit this live match?")) return;
   mutate("logout");
};
function handleNetworkFailure() {
   networkFailed = true;
   if (!navigator.onLine && data.match?.mode === "live" && data.match.state && !data.match.result) offlineMatch = data.match.id;
   notice("Connection lost. Trying again…");
}
window.addEventListener("offline", handleNetworkFailure);
async function poll() {
   if (!data.account || busy || polling) return;
   if (page !== "match" && !offlineMatch && !(data.match && !data.match.result)) return;
   polling = true;
   const stamp = epoch;
   try {
      const previous = data.match;
      const next = offlineMatch
         ? await request("disconnected", { match: offlineMatch })
         : await request("sync");
      if (stamp !== epoch || !data.account) return;
      offlineMatch = null;
      networkFailed = false;
      notice("");
      apply(next);
      if (page === "match" && (previous?.id !== next.match?.id ||
         previous?.result?.reason !== next.match?.result?.reason ||
         previous?.state?.version !== next.match?.state?.version)) {
         if (next.match?.state?.hand.length !== 2) unoArmed = false;
         render("match", previous);
      }
   } catch (error) {
      if (stamp !== epoch) return;
      if (error.status === 401) { notice(""); auth(); }
      else if (error.network) handleNetworkFailure();
      else notice(error.message);
   } finally { polling = false; }
}
window.addEventListener("online", poll);
setInterval(poll, 900);
function playCard(card, match) {
   const play = color => {
      const sayUno = unoArmed;
      unoArmed = false;
      return mutate("move", { type: "play", card: card.id, color, sayUno, match: match.id, version: match.state.version });
   };
   if (card.color !== "wild") return play();
   const dialog = document.createElement("dialog");
   dialog.setAttribute("aria-label", "Choose the next color");
   dialog.innerHTML = '<h2>Choose the next color</h2><div class="controls">' +
      colors.map(color => `<button class="color-choice ${color}" data-color="${color}">${color[0].toUpperCase() + color.slice(1)}</button>`).join("") +
      '<button data-cancel>Cancel</button></div>';
   screen.append(dialog);
   dialog.addEventListener("close", () => dialog.remove(), { once: true });
   dialog.onclick = event => {
      const button = event.target.closest("button");
      if (!button) return;
      dialog.close();
      if (button.dataset.color) play(button.dataset.color);
   };
   dialog.showModal();
}
screen.addEventListener("click", async event => {
   const button = event.target.closest("button");
   if (!data.account || !button || button.disabled || busy) return;
   const { go, card, action, buy, equip, group } = button.dataset;
   if (go === "cpu" || go === "room") return mutate(go, {}, "match");
   if (go === "menu" || go === "forfeit") return exitToMenu(go === "forfeit");
   if (go === "leaderboards" || ["account", "inventory", "store"].includes(go)) {
      busy = true;
      epoch++;
      try {
         if (go === "leaderboards") ranks = (await request("leaderboards")).ranks;
         else apply(await request("bootstrap"));
         render(go);
      } catch (error) { alert(error.message); }
      finally { busy = false; }
      return;
   }
   if (go) return render(go);
   if (buy) return mutate("buy", { item: buy });
   if (equip) return mutate("equip", { item: equip, group });
   const m = data.match;
   if (!m?.state || m.result) return;
   if (card !== undefined) {
      const selected = m.state.hand.find(item => item.id === Number(card));
      if (selected) playCard(selected, m);
   } else if (action) {
      if (action === "uno" && !m.state.choices.uno) {
         unoArmed = !unoArmed;
         return render("match", m);
      }
      mutate("move", { type: action, match: m.id, version: m.state.version });
   }
});
auth();
