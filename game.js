const { randomInt } = require("node:crypto");

const colors = ["red", "yellow", "green", "blue"];
function shuffle(cards) {
   for (let i = cards.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [cards[i], cards[j]] = [cards[j], cards[i]];
   }
   return cards;
}
function deck() {
   const cards = [];
   const add = (color, face, count) => {
      for (let i = 0; i < count; i++) cards.push({ id: cards.length, color, face });
   };
   for (const color of colors) {
      for (let i = 0; i < 10; i++) add(color, String(i), i ? 2 : 1);
      for (const face of ["Skip", "Reverse", "+2"]) add(color, face, 2);
   }
   add("wild", "Wild", 4);
   add("wild", "+4", 4);
   return shuffle(cards);
}
function start() {
   const pile = deck();
   const hands = [[], []];
   for (let i = 0; i < 7; i++) for (const hand of hands) hand.push(pile.pop());
   // Choose a number to open play; action cards apply only after a player plays one.
   const first = pile.splice(pile.findIndex(card => /^\d$/.test(card.face)), 1)[0];
   return {
      pile, hands, discard: [first], color: first.color, turn: 0,
      drawn: null, uno: null, winner: null, version: 0, events: []
   };
}
function top(g) { return g.discard[g.discard.length - 1]; }
function playable(g, seat, card) {
   if (card.face === "+4") return !g.hands[seat].some(other => other.color === g.color);
   return card.color === "wild" || card.color === g.color || card.face === top(g).face;
}
function emit(g, event) {
   g.events.push({ ...event, seq: g.version });
   if (g.events.length > 30) g.events.shift();
}
function take(g, seat, amount) {
   let total = 0;
   while (total < amount) {
      if (!g.pile.length && g.discard.length > 1) {
         const last = g.discard.pop();
         g.pile = shuffle(g.discard);
         g.discard = [last];
         emit(g, { type: "shuffle" });
      }
      if (!g.pile.length) break;
      g.hands[seat].push(g.pile.pop());
      total++;
   }
   if (total) emit(g, { type: "draw", seat, total });
   return total;
}
function choices(g, seat) {
   const live = g.winner === null;
   const hand = g.hands[seat];
   const turn = live && g.turn === seat;
   const cards = turn ? hand.filter(card => (g.drawn === null || g.drawn === card.id) && playable(g, seat, card)) : [];
   return {
      cards: cards.map(card => card.id),
      draw: turn && g.drawn === null && cards.length === 0,
      pass: turn && g.drawn !== null,
      uno: live && g.uno === seat,
      catch: live && g.uno === 1 - seat
   };
}
function move(g, seat, action) {
   const allowed = choices(g, seat);
   const hand = g.hands[seat];
   const opponent = 1 - seat;
   if (action.type === "uno" && allowed.uno) {
      g.version++;
      g.uno = null;
      emit(g, { type: "uno", seat });
      return;
   }
   if (action.type === "catch" && allowed.catch) {
      g.version++;
      g.uno = null;
      take(g, opponent, 2);
      emit(g, { type: "catch", seat });
      return;
   }
   if (action.type === "play" && allowed.cards.includes(action.card)) {
      const card = hand.find(card => card.id === action.card);
      if (card.color === "wild" && !colors.includes(action.color)) throw Error("Choose a color for your Wild card.");
      g.version++;
      g.uno = null;
      hand.splice(hand.indexOf(card), 1);
      g.discard.push(card);
      g.color = card.color === "wild" ? action.color : card.color;
      g.drawn = null;
      emit(g, { type: "play", seat, card, color: g.color });
      if (card.face === "+2" || card.face === "+4") take(g, opponent, Number(card.face.slice(1)));
      if (!hand.length) g.winner = seat;
      else if (hand.length === 1) {
         if (action.sayUno === true) emit(g, { type: "uno", seat });
         else g.uno = seat;
      }
      if (!["Skip", "Reverse", "+2", "+4"].includes(card.face)) g.turn = opponent;
      return;
   }
   if (action.type === "draw" && allowed.draw) {
      g.version++;
      g.uno = null;
      if (take(g, seat, 1) && playable(g, seat, hand.at(-1))) g.drawn = hand.at(-1).id;
      else g.turn = opponent;
      return;
   }
   if (action.type === "pass" && allowed.pass) {
      g.version++;
      g.uno = null;
      g.drawn = null;
      g.turn = opponent;
      emit(g, { type: "pass", seat });
      return;
   }
   throw Error("That move is unavailable. Check the highlighted controls.");
}
function computer(g) {
   const available = choices(g, 1);
   if (available.catch) return { type: "catch" };
   if (available.cards.length) {
      const hand = g.hands[1];
      const card = hand.find(c => available.cards.includes(c.id) && c.color !== "wild") ||
         hand.find(c => available.cards.includes(c.id));
      const count = color => hand.filter(c => c.color === color).length;
      const color = [...colors].sort((a, b) => count(b) - count(a))[0];
      return { type: "play", card: card.id, color, sayUno: true };
   }
   if (available.draw) return { type: "draw" };
   if (available.pass) return { type: "pass" };
   return null;
}
module.exports = { colors, start, top, choices, move, computer };
