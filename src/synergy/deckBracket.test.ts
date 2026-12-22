import { describe, expect, it } from "vitest";
import { commanderBracketProgressionSection, type PurchaseCandidate } from "../ai";
import type { CardRecord, DeckRecord } from "../types";
import { BUNDLED_GAME_CHANGERS } from "./bracket";
import { deckBracket } from "./deckBracket";

const record = (name: string, oracleText = "", typeLine = "Sorcery"): CardRecord => ({
  id: name, name, set: "x", collectorNumber: "1", lang: "en", foil: false, count: 1, addedAt: 0, updatedAt: 0,
  manaValue: 3, colors: [], colorIdentity: [], typeLine, oracleText
});
const deckOf = (cards: CardRecord[], extra: Partial<DeckRecord> = {}): DeckRecord => ({
  id: "d", name: "Test", format: "commander", commanderIds: [], sideboard: [], colors: [], createdAt: 0, updatedAt: 0,
  cards: cards.map(card => ({ id: card.id, name: card.name, count: 1, manaValue: 3, role: "", reason: "", available: 1 })), ...extra
});
const bracketOf = (cards: CardRecord[], extra: Partial<DeckRecord> = {}) => deckBracket(deckOf(cards, extra), cards, BUNDLED_GAME_CHANGERS);
const tutor = (i: number) => record(`Tutor ${i}`, "Search your library for a card, put it into your hand, then shuffle.");
const candidate = (name: string, oracleText = ""): PurchaseCandidate => ({
  id: name, name, gameChanger: false, category: "x", roleName: "x", manaValue: 2, typeLine: "Artifact", oracleText,
  currentRoleCount: 0, targetRoleCount: 1, deficit: 1
});

describe("gemeinsame Bracket-Berechnung", () => {
  it("stuft nach den Regeln vom Dezember 2026 ein", () => {
    expect(bracketOf(Array.from({ length: 8 }, (_, i) => tutor(i)))?.bracket).toBe(2); // Tutoren zählen nicht mehr
    expect(bracketOf([record("Rhystic Study")])?.label).toBe("Bracket 3 – Clash");
    expect(bracketOf([record("Mana Vault")])?.bracket).toBe(4);
    expect(bracketOf([record("Armageddon", "Destroy all lands.")])?.bracket).toBe(5);
    expect(bracketOf([record("Sanguine Bond"), record("Exquisite Blood")])?.bracket).toBe(4);
    expect(bracketOf([tutor(1)], { cedh: true })?.bracket).toBe(5);
  });

  it("gibt für Standard-Decks kein Bracket aus", () => {
    expect(bracketOf([tutor(1)], { format: "standard" })).toBeNull();
  });

  it("begründet den nächsten Schritt in der KI-Analyse mit denselben Regeln", () => {
    const section = (cards: CardRecord[], candidates: PurchaseCandidate[]) =>
      commanderBracketProgressionSection(bracketOf(cards)!, BUNDLED_GAME_CHANGERS, candidates);
    const low = section([tutor(1)], [candidate("Rhystic Study"), candidate("Mana Vault"), candidate("Sol Ring")]);
    expect(low).toContain("Bracket 3 – Clash");
    expect(low).toContain("**Rhystic Study**");
    expect(low).not.toContain("**Mana Vault**"); // Fast Mana führt direkt in Bracket 4
    expect(low).not.toContain("**Sol Ring**");
    const high = section([record("Mana Vault")], [candidate("Armageddon", "Destroy all lands.")]);
    expect(high).toContain("Bracket 5 – Unlimited");
    expect(high).toContain("**Armageddon** – massenhafte Landverwehrung");
    expect(section([record("Armageddon", "Destroy all lands.")], [])).toContain("höchste Stufe");
  });
});
