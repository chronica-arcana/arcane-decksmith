import { describe, expect, it } from "vitest";
import { applyAction, createGame } from "./gameLogic.js";
import { botDelay, isBotId, nextBotAction, rankOpponents, waitingPlayer } from "./bot.js";

const seeded = (seed = 1) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

const LIB = [
  ["forest", "Forest", "Basic Land — Forest", "", 16, {}],
  ["mountain", "Mountain", "Basic Land — Mountain", "", 8, {}],
  ["bear", "Bär", "Creature — Bear", "{1}{G}", 4, { power: "2", toughness: "2" }],
  ["giant", "Riese", "Creature — Giant", "{3}{G}{G}", 2, { power: "5", toughness: "5", keywords: ["Trample"] }],
  ["hawk", "Falke", "Creature — Bird", "{G}", 2, { power: "1", toughness: "1", keywords: ["Flying"] }],
  ["ogre", "Oger", "Creature — Ogre", "{G}", 2, { power: "3", toughness: "3", keywords: ["Menace", "Haste"] }],
  ["bolt", "Blitz", "Instant", "{R}", 3, {}, "Blitz deals 3 damage to any target."],
  ["heal", "Heilung", "Instant", "{G}", 2, {}, "You gain 4 life."],
  ["study", "Studium", "Sorcery", "{G}", 2, {}, "Draw two cards."],
  ["kill", "Zerstörer", "Instant", "{R}", 2, {}, "Destroy target creature."],
  ["counter", "Gegenzauber", "Instant", "{R}", 2, {}, "Counter target spell."],
  ["growth", "Wachstum", "Sorcery", "{G}", 2, {}, "Search your library for a basic land card, put that card onto the battlefield tapped, then shuffle."],
  ["mage", "Magier", "Creature — Wizard", "{G}", 2, { power: "1", toughness: "1" }, "{T}: Magier deals 1 damage to any target."],
  ["alarm", "Alarm", "Instant", "{G}", 2, {}, "Create two 1/1 white Soldier creature tokens."],
  ["scrier", "Seherin", "Sorcery", "{G}", 2, {}, "Scry 2."],
  ["pain", "Qual", "Sorcery", "{G}", 2, {}, "Each opponent discards a card."],
  ["anthem", "Hymne", "Enchantment", "{G}", 2, {}, "Creatures you control get +1/+1."],
  ["shock", "Schock", "Land — Forest Mountain", "", 2, {}, "As Schock enters the battlefield, you may pay 2 life. If you don't, it enters the battlefield tapped."],
  ["modal", "Wahlzauber", "Instant", "{G}", 2, {}, "Choose one —\n• Wahlzauber deals 2 damage to any target.\n• You gain 5 life."],
  ["scythe", "Sense", "Artifact — Equipment", "{2}", 2, {}, "When this Equipment enters, you may attach it to target creature you control.\nEquipped creature gets +2/+1.\nEquip {2}"],
  ["halo", "Heiligenschein", "Enchantment — Aura", "{G}", 2, {}, "Enchant creature\nEnchanted creature gets +1/+1 and has flying."],
  ["revive", "Wiederkehr", "Sorcery", "{1}{G}", 2, {}, "Return target creature card from your graveyard to the battlefield with two additional +1/+1 counters on it."],
  ["edict", "Opferzwang", "Sorcery", "{G}", 2, {}, "Target opponent sacrifices a creature."],
  ["threaten", "Bedrohung", "Sorcery", "{G}", 2, {}, "Gain control of target creature until end of turn. Untap that creature. It gains haste until end of turn."],
  ["fog", "Nebel", "Instant", "{G}", 2, {}, "Prevent all combat damage that would be dealt this turn."],
  ["pact", "Pakt", "Sorcery", "{G}", 2, {}, "You may draw a card. If you do, you lose 1 life."],
  ["horde", "Horde", "Sorcery", "{G}", 2, {}, "Draw a card for each creature you control."],
  ["twin", "Zwilling", "Creature — Elf", "{G}", 2, { power: "1", toughness: "1" }, "When ~ enters, ~ deals 1 damage to target creature and 1 damage to target player."],
  ["pro", "Schutzgeist", "Creature — Spirit", "{G}", 2, { power: "2", toughness: "2" }, "Protection from red"],
  ["wardy", "Wächter", "Creature — Knight", "{G}", 2, { power: "2", toughness: "2" }, "Ward {2}"],
  ["fearful", "Schreck", "Creature — Horror", "{G}", 2, { power: "2", toughness: "2", keywords: ["Fear"] }],
  ["inf", "Seuchenträger", "Creature — Horror", "{G}", 2, { power: "2", toughness: "2", keywords: ["Infect"] }],
  ["king", "König", "Legendary Creature — Elf", "{G}", 2, { power: "2", toughness: "2" }],
  ["cycler", "Wechsler", "Creature — Elf", "{3}{G}{G}", 2, { power: "2", toughness: "2" }, "Cycling {1}"]
];

function setup(format, count, seed) {
  const facts = new Map();
  const players = {};
  for (let i = 0; i < count; i += 1) {
    const prefix = `d${i}`;
    const main = LIB.map(([key, name, typeLine, manaCost, n, extra, oracleText]) => {
      facts.set(`${prefix}-${key}`, extra);
      return { id: `${prefix}-${key}`, name, count: n, typeLine, manaCost, manaValue: 2, imageUri: null, oracleText: oracleText ?? "" };
    });
    const commanders = format === "commander" ? [{ id: `${prefix}-cmd`, name: `Boss ${prefix}`, count: 1, typeLine: "Legendary Creature — Dragon", manaCost: "{1}{G}", manaValue: 2, imageUri: null }] : [];
    facts.set(`${prefix}-cmd`, { power: "4", toughness: "4" });
    players[`bot-${i}`] = { name: `Bot${i}`, seat: i, deck: { deckId: prefix, name: prefix, commanders, main, sideboard: [] } };
  }
  const random = seeded(seed);
  return { game: createGame({ room: { format, players }, random, now: 1, facts }), random };
}

/** Lässt Bots gegeneinander spielen, bis das Spiel endet. Liefert Fehler und die Zahl der Schritte. */
function simulate(format, count, seed, maxSteps = 6000) {
  const { game, random } = setup(format, count, seed);
  const errors = [];
  let steps = 0;
  while (game.phase !== "ended" && steps < maxSteps) {
    steps += 1;
    const who = waitingPlayer(game);
    if (!who) {
      errors.push(`niemand am Zug in Phase ${game.phase}/${game.turn.phase}`);
      break;
    }
    const action = nextBotAction(game, who);
    if (!action) {
      errors.push(`${who} hat keine Aktion (Phase ${game.phase}/${game.turn.phase})`);
      break;
    }
    const result = applyAction(game, who, action, { random, now: 2 });
    if (!result.ok) {
      errors.push(`${action.type}: ${result.error}`);
      break;
    }
  }
  return { game, errors, steps };
}

describe("Bot", () => {
  it("erkennt Bot-Kennungen", () => {
    expect(isBotId("bot-abc")).toBe(true);
    expect(isBotId("user-1")).toBe(false);
  });

  it("spielt Standard-Partien ohne Fehler und ohne festzuhängen", () => {
    let ended = 0;
    for (let seed = 1; seed <= 25; seed += 1) {
      const { game, errors, steps } = simulate("standard", 2, seed);
      expect(errors, `Seed ${seed}`).toEqual([]);
      if (game.phase === "ended") ended += 1;
      else expect(steps, `Seed ${seed} sollte nicht an Schritten scheitern`).toBeLessThan(6000);
    }
    expect(ended).toBeGreaterThan(15);
  }, 30000);

  it("spielt Commander zu dritt ohne Fehler", () => {
    for (let seed = 1; seed <= 8; seed += 1) {
      const { errors } = simulate("commander", 3, seed, 9000);
      expect(errors, `Seed ${seed}`).toEqual([]);
    }
  }, 30000);

  it("spielt zu viert in beiden Formaten ohne Fehler", () => {
    for (let seed = 1; seed <= 4; seed += 1) {
      for (const format of ["standard", "commander"]) expect(simulate(format, 4, seed, 6000).errors, `${format}, Seed ${seed}`).toEqual([]);
    }
  }, 30000);

  it("mehrere Bots gehen nicht alle auf denselben Spieler los", () => {
    const { game } = setup("commander", 4, 2);
    const [a, b, c] = game.seats;
    expect(game.seats.map(id => rankOpponents(game, id)[0])).toEqual([1, 2, 3, 0].map(i => game.seats[i]));
    game.raids = [{ by: c, target: b, turn: game.turn.number }]; // gerade erst angegriffen: kommt zuletzt
    expect(rankOpponents(game, a).at(-1)).toBe(b);
    game.players[c].eliminated = "Leben";
    expect(rankOpponents(game, a)).not.toContain(c);
  });

  it.each([["zurückhaltender", 2], ["wehrloser", 1]])("verteilt die Angriffe auch gegen einen Spieler, der %s spielt", (_, every) => {
    const hits = {};
    for (let seed = 1; seed <= 10; seed += 1) {
      const { game, random } = setup("commander", 4, seed * 17);
      const [weak] = game.seats;
      for (let i = 0; i < 1500 && game.seats.every(id => !game.players[id].eliminated); i += 1) {
        const who = waitingPlayer(game);
        let action = nextBotAction(game, who);
        // der Schwächere wirkt in seinem Zug nur jede zweite Runde oder gar nichts
        if (who === weak && game.turn.active === weak && action.type === "cast" && (every === 1 || game.turn.number % 8 < 4)) action = { type: "pass" };
        if (who !== weak && action.type === "declareAttackers") for (const id of new Set(action.attackers.map(entry => entry.target))) hits[id] = (hits[id] ?? 0) + 1;
        expect(applyAction(game, who, action, { random, now: 2 }).ok).toBe(true);
      }
    }
    const total = Object.values(hits).reduce((sum, n) => sum + n, 0);
    expect(total).toBeGreaterThan(40);
    expect(hits["bot-0"] / total, JSON.stringify(hits)).toBeLessThan(0.42); // ein Drittel wäre genau gleich verteilt
    expect(hits["bot-0"] / total, JSON.stringify(hits)).toBeGreaterThan(0.2);
  }, 30000);

  it("nimmt den tödlichen Angriff trotzdem", () => {
    const { game } = setup("commander", 4, 2);
    const [me, , , last] = game.seats;
    const bear = game.players[me].library.find(id => game.defs[game.cards[id].def]?.name === "Bär");
    game.players[me].library = game.players[me].library.filter(id => id !== bear);
    game.players[me].battlefield.push(bear);
    for (const id of game.seats) game.players[id].kept = true;
    Object.assign(game, { phase: "playing", priority: me, choice: null });
    Object.assign(game.turn, { active: me, phase: "attackers", number: 9 });
    game.players[me].turnStartSeq = game.seq + 1;
    game.raids = [7, 8].map(turn => ({ by: me, target: last, turn }));
    expect(nextBotAction(game, me).attackers[0].target).not.toBe(last);
    game.players[last].life = 2;
    expect(nextBotAction(game, me)).toEqual({ type: "declareAttackers", attackers: [{ id: bear, target: last }] });
  });

  it("Pausen: geteilt beim Passen, kurz ohne Menschen", () => {
    const { game } = setup("commander", 4, 2);
    expect(botDelay(game, { type: "cast" })).toBeLessThan(500);
    const [first] = game.seats;
    game.players.mensch = game.players[first];
    game.seats[0] = "mensch";
    expect([botDelay(game, { type: "pass" }), botDelay(game, { type: "cast" })]).toEqual([400, 2600]);
    game.players[game.seats[1]].eliminated = game.players[game.seats[2]].eliminated = "Leben";
    expect(botDelay(game, { type: "pass" })).toBe(1200);
  });

  it("legt ein Land und wirkt Zauber, wenn er am Zug ist", () => {
    const { game, random } = setup("standard", 2, 3);
    for (let i = 0; i < 200 && game.turn.number < 6 && game.phase !== "ended"; i += 1) {
      const who = waitingPlayer(game);
      applyAction(game, who, nextBotAction(game, who), { random, now: 2 });
    }
    const played = game.seats.reduce((sum, id) => sum + game.players[id].battlefield.length, 0);
    expect(played).toBeGreaterThan(4);
  });

  it("antwortet nicht, wenn er nicht dran ist", () => {
    const { game } = setup("standard", 2, 5);
    const waiting = waitingPlayer(game);
    const other = game.seats.find(id => id !== waiting);
    expect(nextBotAction(game, other)).toBeNull();
  });
});

describe("Bot im Raum", () => {
  it("beim Mulligan handelt der Bot, auch wenn der Mensch noch überlegt", async () => {
    const { game } = setup("standard", 2, 9);
    game.seats[0] = "human";
    game.players.human = game.players["bot-0"];
    delete game.players["bot-0"];
    const { botToAct } = await import("./bot.js");
    expect(botToAct(game)).toBe("bot-1");
  });
});
