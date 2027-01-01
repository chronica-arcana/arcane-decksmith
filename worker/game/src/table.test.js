import { describe, expect, it } from "vitest";
import { applyAction, gameView } from "./gameLogic.js";
import { newGame } from "./testkit.js";
import { addReport, describeSituation, isOwner, reportedCard, REPORTS_PER_DAY } from "./reportLogic.js";
import { fetchPrecon, preconFile, preconSnapshot } from "./preconDeck.js";
import { parseClientMessage } from "./protocol.js";

const CARDS = [
  { name: "Blitz", type: "Instant", cost: "{G}", text: "Blitz deals 3 damage to any target." },
  { name: "Studium", type: "Sorcery", cost: "{G}", text: "Draw two cards." },
  { name: "Bär", type: "Creature — Bear", cost: "{G}", power: 2, toughness: 2 }
];

/** u0 ist am Zug; u1 hat einen Blitz und könnte auf alles antworten. */
function table() {
  const kit = newGame(CARDS);
  kit.lands("u0", 4);
  kit.lands("u1", 4);
  kit.blitz = kit.put("u1", "Blitz", "hand");
  kit.bear = kit.put("u1", "Bär");
  return kit;
}

describe("Bis zu meinem Zug", () => {
  it("fragt ohne den Knopf nach und danach bis zum eigenen Zug nicht mehr", () => {
    const kit = table();
    kit.act("u0", { type: "cast", id: kit.put("u0", "Studium", "hand"), targets: [] });
    expect(kit.game.priority).toBe("u1");
    expect(kit.act("u1", { type: "skipToTurn", value: true }).ok).toBe(true);
    expect(kit.game.stack).toHaveLength(0); // passt sofort
    expect(gameView(kit.game, "u1").players.find(p => p.userId === "u1").skipToTurn).toBe(true);
    expect(gameView(kit.game, "u0").players.find(p => p.userId === "u1").skipToTurn).toBeUndefined();

    kit.act("u0", { type: "cast", id: kit.put("u0", "Studium", "hand"), targets: [] });
    expect(kit.game.stack).toHaveLength(0);
    for (let i = 0; i < 10 && kit.game.turn.active === "u0"; i += 1) expect(kit.act("u0", { type: "pass" }).ok).toBe(true); // u1 wird nie gefragt
    expect(kit.game.turn.active).toBe("u1");
    expect(kit.game.players.u1.skipToTurn).toBe(false);
  });

  it("hält an, wenn etwas den Spieler oder seine Karte als Ziel wählt", () => {
    for (const target of ["u1", "bear"]) {
      const kit = table();
      kit.game.players.u1.skipToTurn = true;
      kit.act("u0", { type: "cast", id: kit.put("u0", "Blitz", "hand"), targets: [target === "bear" ? kit.bear : target] });
      expect(kit.game.priority).toBe("u1");
      expect(kit.game.players.u1.skipToTurn).toBe(false);
    }
  });

  it("fragt weiter nach Blockern und lässt sich im eigenen Zug nicht einschalten", () => {
    const kit = table();
    const attacker = kit.put("u0", "Bär");
    expect(kit.act("u0", { type: "skipToTurn", value: true }).ok).toBe(false);
    kit.game.players.u1.skipToTurn = true;
    kit.until(game => game.turn.phase === "attackers");
    kit.act("u0", { type: "declareAttackers", attackers: [{ id: attacker, target: "u1" }] });
    expect(kit.game.combat.phaseWaiting).toBe(true);
    expect(kit.act("u1", { type: "declareBlockers", blocks: [{ blocker: kit.bear, attacker }] }).ok).toBe(true);
  });
});

describe("Ziele auf dem Stapel", () => {
  it("nennt allen die gewählten Ziele", () => {
    const kit = table();
    kit.act("u0", { type: "cast", id: kit.put("u0", "Blitz", "hand"), targets: [kit.bear] });
    for (const viewer of ["u0", "u1"]) expect(gameView(kit.game, viewer).stack[0].targets).toEqual([kit.bear]);
    kit.put("u0", "Blitz", "hand"); // sonst löst sich die Antwort sofort auf, weil niemand mehr antworten kann
    kit.act("u1", { type: "cast", id: kit.blitz, targets: ["u0"] });
    expect(gameView(kit.game, "u0").stack.at(-1).targets).toEqual(["u0"]);
  });
});

describe("Karte spielt falsch", () => {
  it("beschreibt die Situation ohne Namen und ohne fremde Handkarten", () => {
    const kit = table();
    const mine = kit.put("u0", "Blitz", "hand");
    kit.act("u0", { type: "cast", id: mine, targets: [kit.bear] });
    const view = gameView(kit.game, "u0");
    const text = describeSituation(view);
    expect(text).toContain("Stapel: Blitz von Ich → Bär");
    expect(text).toContain("Gegner 1: 20 Leben, 1 Handkarten");
    expect(text).toContain("Bär (2/2)");
    expect(text).not.toContain("Spieler0");
    expect(text).not.toContain("Spieler1");
    expect(describeSituation(view, id => id === "u1")).toContain("Bot 1: 20 Leben");
    expect(reportedCard(view, mine)).toBe("Blitz");
    expect(reportedCard(view, kit.blitz)).toBeNull(); // liegt auf der fremden Hand
  });

  it("begrenzt die Meldungen je Konto und Tag", () => {
    let reports = [];
    for (let i = 0; i < REPORTS_PER_DAY; i += 1) reports = addReport(reports, { id: `${i}`, by: "a", at: 1000 + i }).reports;
    expect(reports[0].id).toBe(`${REPORTS_PER_DAY - 1}`);
    expect(addReport(reports, { id: "x", by: "a", at: 5000 }).ok).toBe(false);
    expect(addReport(reports, { id: "x", by: "b", at: 5000 }).ok).toBe(true);
    expect(addReport(reports, { id: "x", by: "a", at: 5000 + 25 * 3600_000 }).ok).toBe(true);
  });

  it("zeigt nur eingetragenen Betreibern alles und prüft die Nachricht", () => {
    expect(isOwner({ OWNER_USER_IDS: "a, b" }, "b")).toBe(true);
    expect(isOwner({ OWNER_USER_IDS: "a" }, "b")).toBe(false);
    expect(isOwner({}, "")).toBe(false);
    expect(parseClientMessage(JSON.stringify({ type: "report", cardId: "c1", note: ` ${"x".repeat(900)}` })).message.note).toHaveLength(500);
    expect(parseClientMessage(JSON.stringify({ type: "report" })).ok).toBe(false);
  });
});

describe("Fertige Decks für Bots", () => {
  const id = n => `${String(n).padStart(8, "0")}-0000-0000-0000-000000000000`;
  const entry = (n, name, count = 1) => ({ name, count, type: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, text: "", identifiers: { scryfallId: id(n), scryfallOracleId: `o${n}` } });
  const deck = (extra = {}) => ({ data: { name: "Testdeck", type: "Commander Deck", commander: [entry(1, "Chef")], mainBoard: [entry(2, "Forest", 40), entry(2, "Forest", 9), entry(3, "Bär", 50)], ...extra } });

  it("nimmt nur harmlose Dateinamen", () => {
    expect(preconFile("precon:Eldrazi'sWrath_M3C")).toBe("Eldrazi'sWrath_M3C");
    for (const bad of ["Testdeck", "precon:", "precon:../AtomicCards", "precon:a/b", "precon:a?b", null]) expect(preconFile(bad)).toBeNull();
  });

  it("baut einen Schnappschuss aus genau 100 Karten", () => {
    const snapshot = preconSnapshot(deck(), "Testdeck");
    expect(snapshot).toMatchObject({ deckId: "precon:Testdeck", name: "Testdeck", format: "commander", mainCount: 99, totalCards: 100 });
    expect(snapshot.main.find(card => card.name === "Forest").count).toBe(49);
    expect(snapshot.commanders[0]).toMatchObject({ id: id(1), count: 1, manaCost: "{1}{G}" });
    expect(preconSnapshot(deck({ type: "Theme Deck" }), "x")).toBeNull();
    expect(preconSnapshot(deck({ commander: [] }), "x")).toBeNull();
    expect(preconSnapshot(deck({ mainBoard: [entry(3, "Bär", 50)] }), "x")).toBeNull();
  });

  it("meldet Fehler verständlich, statt den Raum scheitern zu lassen", async () => {
    const ok = await fetchPrecon("Testdeck", { fetchImpl: async url => (url.endsWith("/decks/Testdeck.json") ? Response.json(deck()) : new Response("", { status: 404 })) });
    expect(ok.snapshot.name).toBe("Testdeck");
    expect((await fetchPrecon("Fehlt", { fetchImpl: async () => new Response("", { status: 404 }) })).error).toMatch(/nicht gefunden/);
    expect((await fetchPrecon("Fehlt", { fetchImpl: async () => { throw new Error("aus"); } })).error).toMatch(/nicht erreichbar/);
  });
});
