import { describe, expect, it } from "vitest";
import { HERO, MAX_ROUNDS, seeded, simulateGame, slotsOf } from "./simulate.js";

const facts = new Map([["hawk", { power: "3", toughness: "2", keywords: ["Flying"] }], ["bear", { power: "2", toughness: "2" }], ["giant", { power: "5", toughness: "5" }], ["chef", { power: "3", toughness: "3" }], ["wurm", { power: "9", toughness: "9", keywords: ["Trample"] }]]);
const card = (id, name, typeLine, manaCost, manaValue, count, oracleText = "") => ({ id, oracleId: id, name, count, typeLine, manaCost, manaValue, oracleText, imageUri: null });
const deck = (deckId, extra = []) => ({
  deckId, name: deckId, sideboard: [],
  commanders: [card("chef", "Chef", "Legendary Creature — Elf", "{1}{G}{G}", 3, 1)],
  main: [card("forest", "Forest", "Basic Land — Forest", "", 0, 38), card("bear", "Bär", "Creature — Bear", "{1}{G}", 2, 20), card("hawk", "Falke", "Creature — Bird", "{2}{G}", 3, 10), card("giant", "Riese", "Creature — Giant", "{3}{G}{G}", 5, 31 - extra.length), ...extra]
});
const opponents = ["a", "b", "c", "d"].map(id => deck(id));
const play = (seed, options = {}) => simulateGame({ deck: deck("ich"), opponents, facts, seed, ...options });

describe("Bot-Partien ohne Server", () => {
  it("spielt eine Partie zu viert bis zum Ende und wertet sie aus", () => {
    const result = play(1);
    expect(result.error).toBeUndefined();
    expect(result.rounds).toBeGreaterThan(3);
    expect(result.rounds).toBeLessThanOrEqual(MAX_ROUNDS);
    expect(result.place).toBeGreaterThanOrEqual(1);
    expect(result.place).toBeLessThanOrEqual(4);
    expect(result.won).toBe(result.place === 1);
    expect(result.seen).toContain("Forest");
    expect(result.lands[0]).toBeGreaterThan(0);
    expect(result.table).toHaveLength(3);
    expect(result.misses).toEqual([]);
  });

  it("hängt nur von der Startzahl ab und lässt den Zufall des Rechners unberührt", () => {
    const original = Math.random;
    expect(play(5)).toEqual(play(5));
    expect(play(5)).not.toEqual(play(6));
    expect(Math.random).toBe(original);
    expect(seeded(3)()).toBe(seeded(3)());
  }, 20000);

  it("legt gemeinsame Karten zweier Versionen an dieselben Stellen", () => {
    const version = deck("ich", [card("wurm", "Wurm", "Creature — Wurm", "{7}{G}", 8, 1)]);
    const slots = slotsOf(deck("ich"));
    expect(slots).toHaveLength(99);
    expect(play(3, { slots })).toEqual(play(3)); // die Vorlage selbst ändert nichts
    const same = Array.from({ length: 3 }, (_, seed) => [play(seed + 1, { slots }), simulateGame({ deck: version, opponents, facts, seed: seed + 1, slots })]);
    // Die eine getauschte Karte kommt selten vor: Ohne sie verläuft die Partie Zug für Zug gleich
    const unaffected = same.filter(([, b]) => !b.seen.includes("Wurm"));
    expect(unaffected.length).toBeGreaterThan(0);
    for (const [a, b] of unaffected) expect(b.lands.slice(0, 3)).toEqual(a.lands.slice(0, 3));
    for (const [a, b] of same) expect(b.table).toEqual(a.table);
  }, 20000);

  it("nennt Regelfehler, statt den Test abzubrechen", () => {
    const result = play(2, { bots: { [HERO]: () => { throw new Error("Testfehler"); } } });
    expect(result.error).toBe("Testfehler");
    expect(result.won).toBe(false);
  });
});
