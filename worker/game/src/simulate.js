/**
 * Bots spielen ganze Partien ohne Zuschauer (Deck-Test im Browser, Vergleich zweier Deckversionen, Messungen).
 * Jede Partie hängt nur von ihrer Startzahl ab: gleiche Startzahl = gleicher Tisch, gleiche Plätze und dieselbe Mischung.
 */
import { applyAction, createGame, _internals } from "./gameLogic.js";
import { actAsBot, nextBotAction, waitingPlayer } from "./bot.js";

const { defOf } = _internals;
export const HERO = "bot-held";
/** So viele Runden (jeder Spieler einmal am Zug) dauert eine Partie höchstens; danach ist sie unentschieden. */
export const MAX_ROUNDS = 40;
const MAX_STEPS = 12000;
/** Bis zu dieser Runde zählt eine Karte als „gesehen“. */
export const SEEN_ROUND = 6;

/** Zufallsfolge aus einer Startzahl (mulberry32). */
export function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Die Plätze einer Deckliste (ein Kartenname je Platz) als Vorlage für den Vergleich mit einer zweiten Version. */
export const slotsOf = deck => deck.main.flatMap(card => Array.from({ length: card.count }, () => card.name));

/** Karten einer Deckliste in fester Reihenfolge: Beide Versionen eines Decks mischen gemeinsame Karten an dieselben Stellen. */
function slotted(deck, slots) {
  if (!slots) return deck;
  const left = new Map();
  const byName = new Map(deck.main.map(card => [card.name, card])); // über den Namen: andere Druckversionen sind dieselbe Karte
  for (const card of deck.main) left.set(card.name, (left.get(card.name) ?? 0) + card.count);
  const main = [];
  const free = [];
  for (const name of slots) {
    if ((left.get(name) ?? 0) > 0) {
      left.set(name, left.get(name) - 1);
      main.push({ ...byName.get(name), count: 1 });
    } else {
      free.push(main.length);
      main.push(null);
    }
  }
  const added = [...left].flatMap(([name, count]) => Array.from({ length: count }, () => ({ ...byName.get(name), count: 1 })));
  for (const index of free) main[index] = added.shift() ?? null;
  return { ...deck, main: [...main.filter(Boolean), ...added] };
}

/**
 * Spielt eine Partie: `deck` gegen `opponents` (Liste von Decks, daraus werden `table` Gegner gelost).
 * @returns {{ won: boolean, draw: boolean, rounds: number, place: number, reason: string, seen: string[], cast: string[], lands: number[], first: boolean, table: string[], error?: string }}
 */
export function simulateGame({ deck, opponents, facts, seed, table = 3, format = "commander", defCache = null, slots = null, bots = {}, onError = null }) {
  const random = seeded(seed * 7919 + 13);
  const pool = opponents.filter(other => other.deckId !== deck.deckId || opponents.length <= table);
  const drawn = [];
  for (let i = 0; i < table; i += 1) drawn.push(pool.length > 0 ? pool.splice(Math.floor(random() * pool.length), 1)[0] : opponents[i % opponents.length]);
  const seat = Math.floor(random() * (table + 1));
  const order = [...drawn];
  order.splice(seat, 0, null);
  const players = {};
  order.forEach((other, index) => {
    players[other ? `bot-${index}` : HERO] = { name: other ? other.name : "Dein Deck", seat: index, deck: other ?? slotted(deck, slots) };
  });
  const game = createGame({ room: { format, players }, random, now: 1, facts, defCache });
  const hero = game.players[HERO];
  const seen = new Set();
  const cast = new Set();
  const lands = [];
  const nameOf = id => defOf(game, game.cards[id]).name;
  const round = () => Math.ceil(game.turn.number / game.seats.length);
  const out = [];
  let lastRound = 0;
  let error;
  const misses = [];
  const original = Math.random;
  Math.random = random; // einzelne Karten würfeln selbst
  try {
    for (let step = 0; step < MAX_STEPS && game.phase !== "ended" && round() <= MAX_ROUNDS; step += 1) {
      const who = waitingPlayer(game);
      if (!who) {
        error = `niemand am Zug (${game.turn.phase})`;
        break;
      }
      let refused = "";
      const action = actAsBot(() => game, who, move => {
        const result = applyAction(game, who, move, { random, now: 2 });
        if (!result.ok) refused ||= `${move.type}: ${result.error}${move.id ? ` [${nameOf(String(move.id).split("#")[0])}]` : ""}`;
        return result.ok;
      }, (bots[who] ?? nextBotAction)(game, who) ?? { type: "pass" });
      if (!action) {
        error = refused;
        break;
      }
      if (refused) misses.push(refused);
      if (who === HERO && (action.type === "cast" || action.type === "playLand")) cast.add(nameOf(String(action.id).split("#")[0]));
      for (const id of game.seats) if (game.players[id].eliminated && !out.includes(id)) out.push(id);
      if (hero.eliminated) break;
      const now = round();
      if (now <= SEEN_ROUND) for (const id of hero.hand) seen.add(id);
      if (now !== lastRound) {
        lastRound = now;
        if (now > 1 && now <= 9) lands.push(hero.battlefield.filter(id => defOf(game, game.cards[id]).types.land).length);
      }
    }
  } catch (cause) {
    error = String(cause?.message ?? cause);
    if (onError) onError(cause, game);
  } finally {
    Math.random = original;
  }
  const won = game.winner === HERO;
  const wonBy = won ? game.players[out.at(-1)]?.eliminated ?? "" : hero.eliminated ?? "";
  return {
    won,
    draw: !won && !hero.eliminated,
    rounds: round(),
    place: won ? 1 : game.seats.length - (out.includes(HERO) ? out.indexOf(HERO) : out.length),
    reason: wonBy,
    seen: [...new Set([...seen].filter(id => game.cards[id]).map(nameOf))],
    cast: [...cast],
    lands,
    first: game.turn.first === HERO,
    table: drawn.map(other => other.name),
    misses,
    ...(error ? { error } : {})
  };
}
