/** Kleines Prüfgerüst für Karten-Tests: Partie mit frei wählbaren Karten (nur für Tests). */
import { applyAction, createGame, _internals } from "./gameLogic.js";

const FOREST = { name: "Forest", type: "Basic Land — Forest", count: 30 };

/** Karte: { name, type, cost, text, power, toughness, keywords, count, mv } oder mehrseitig { layout, faces: [Seite, Seite] } */
export function newGame(cards, { players = 2, format = "standard" } = {}) {
  const facts = new Map();
  const deckFor = prefix => ({
    deckId: prefix,
    name: prefix,
    commanders: [],
    sideboard: [],
    main: [FOREST, ...cards.map(card => (card.faces ? { ...card, name: card.faces.map(face => face.name).join(" // "), type: card.faces.map(face => face.type).join(" // "), cost: card.faces.map(face => face.cost ?? "").join(" // "), text: card.faces.map(face => face.text ?? "").join("\n//\n") } : card))].map((card, index) => {
      const id = `${prefix}-${index}`;
      facts.set(id, card.faces ? { layout: card.layout, keywords: card.keywords ?? [], faces: card.faces.map(face => ({ name: face.name, typeLine: face.type, manaCost: face.cost ?? "", oracleText: face.text ?? "", power: face.power?.toString(), toughness: face.toughness?.toString(), loyalty: face.loyalty, defense: face.defense, colors: face.colors, imageUri: `https://cards.scryfall.io/${face.name}.jpg` })) } : card.power !== undefined ? { power: String(card.power), toughness: String(card.toughness), keywords: card.keywords ?? [] } : { keywords: card.keywords ?? [] });
      return { id, name: card.name, count: card.count ?? 4, typeLine: card.type, manaCost: card.cost ?? "", manaValue: card.mv ?? (/\bLand\b/.test(card.type) ? 0 : 2), imageUri: null, oracleText: card.text ?? "" };
    })
  });
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const room = { format, players: {} };
  for (let i = 0; i < players; i += 1) room.players[`u${i}`] = { name: `Spieler${i}`, seat: i, deck: deckFor(`d${i}`) };
  const game = createGame({ room, random, now: 1000, facts });
  for (const player of Object.values(game.players)) player.autoStart = true;
  for (const id of game.seats) applyAction(game, id, { type: "keep" }, { random });
  game.turn.active = "u0";
  game.priority = "u0";
  game.players.u0.turnStartSeq = game.seq;
  for (const player of Object.values(game.players)) player.library.push(...player.hand.splice(0)); // leere Hände: nur, was der Test hinlegt

  const kit = {
    game,
    random,
    me: game.players.u0,
    foe: game.players.u1,
    card: id => game.cards[id],
    def: id => _internals.defOf(game, game.cards[id]),
    power: id => _internals.powerOf(game, game.cards[id]),
    put(uid, name, zone = "battlefield", { sick = false } = {}) {
      const player = game.players[uid];
      const index = player.library.findIndex(id => _internals.defOf(game, game.cards[id]).name === name);
      if (index === -1) throw new Error(`Karte ${name} nicht in der Bibliothek von ${uid}`);
      const [id] = player.library.splice(index, 1);
      player[zone].push(id);
      game.cards[id].sinceSeq = sick ? game.seq + 1 : 0;
      return id;
    },
    lands: (uid, n) => Array.from({ length: n }, () => kit.put(uid, "Forest")),
    act: (uid, action) => applyAction(game, uid, action, { random }),
    /** Passt/antwortet, bis der Stapel leer ist; `answers` beantwortet Auswahlen der Reihe nach (Funktion oder Liste). */
    settle(answers = []) {
      const queue = [...answers];
      for (let i = 0; i < 80 && (game.stack.length > 0 || game.choice); i += 1) {
        if (game.choice) {
          const next = queue.shift();
          const ids = typeof next === "function" ? next(game.choice) : next ?? (game.choice.options.includes("yes") ? ["yes"] : game.choice.options.slice(0, Math.max(game.choice.min, Math.min(1, game.choice.max))));
          const result = kit.act(game.choice.userId, { type: "choose", ids });
          if (!result.ok) throw new Error(`Auswahl abgelehnt: ${result.error}`);
        } else kit.act(game.priority, { type: "pass" });
      }
    },
    cast(id, extra = {}, answers = []) {
      const result = kit.act("u0", { type: "cast", id, targets: [], ...extra });
      if (!result.ok) throw new Error(`Wirken abgelehnt: ${result.error}`);
      kit.settle(answers);
    },
    /** Weiterpassen, bis eine Bedingung erfüllt ist. */
    until(check, answers = []) {
      const queue = [...answers];
      for (let i = 0; i < 200 && !check(game); i += 1) {
        if (game.choice || game.stack.length > 0) kit.settle(queue.splice(0));
        else if (game.combat?.phaseWaiting) kit.act(game.seats.find(id => id !== game.turn.active && !game.combat.done.includes(id)), { type: "declareBlockers", blocks: [] });
        else if (game.pendingDiscard) kit.act(game.pendingDiscard.userId, { type: "discard", ids: game.players[game.pendingDiscard.userId].hand.slice(0, game.pendingDiscard.count) });
        else kit.act(game.priority, { type: "pass" });
      }
      if (!check(game)) throw new Error(`Zustand nicht erreicht (Phase ${game.turn.phase}, Zug ${game.turn.number})`);
    },
    attack(ids, target = "u1") {
      kit.until(g => g.turn.phase === "attackers");
      const result = kit.act("u0", { type: "declareAttackers", attackers: ids.map(id => ({ id, target })) });
      if (!result.ok) throw new Error(`Angriff abgelehnt: ${result.error}`);
    }
  };
  return kit;
}
