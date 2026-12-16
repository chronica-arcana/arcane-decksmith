import { describe, expect, it } from "vitest";
import { deckUsageIndex, describeUsage } from "./deckUsage";
import type { CardRecord, DeckCard, DeckRecord } from "./types";

const card = (id: string, name: string): CardRecord =>
  ({ id, name, set: "trc", collectorNumber: "1", lang: "en", foil: false, count: 1, addedAt: 0, updatedAt: 0, manaValue: 2, colors: [], colorIdentity: [] }) as CardRecord;
const entry = (id: string, name: string, count = 1): DeckCard => ({ id, name, count, manaValue: 2, role: "", reason: "", available: 1 });
const deck = (id: string, name: string, cards: DeckCard[], extra: Partial<DeckRecord> = {}): DeckRecord =>
  ({ id, name, format: "commander", commanderIds: [], cards, sideboard: [], colors: [], createdAt: 0, updatedAt: 0, ...extra }) as DeckRecord;

describe("deckUsageIndex", () => {
  const sol = card("sol-1", "Sol Ring");
  const solAlt = card("sol-2", "Sol Ring");
  const kirk = card("kirk", "James T. Kirk");
  const unused = card("x", "Unbenutzt");

  it("findet dieselbe Druckversion, Kommandanten und Sideboard und zählt je Deck", () => {
    const index = deckUsageIndex([sol, kirk, unused], [
      deck("d1", "Federation Fleet", [entry("sol-1", "Sol Ring")], { commanderIds: ["kirk"] }),
      deck("d2", "Klingon Fury", [], { sideboard: [entry("sol-1", "Sol Ring", 2)] })
    ]);
    expect(index.get("sol-1")).toEqual([
      { deckId: "d1", deckName: "Federation Fleet", count: 1, commander: false, sideboard: false, otherPrinting: false },
      { deckId: "d2", deckName: "Klingon Fury", count: 2, commander: false, sideboard: true, otherPrinting: false }
    ]);
    expect(index.get("kirk")?.[0]).toMatchObject({ deckName: "Federation Fleet", commander: true });
    expect(index.has("x")).toBe(false);
  });

  it("andere Druckversion: zählt über den Namen, aber nur wenn die Deck-ID nicht in der Sammlung liegt", () => {
    const index = deckUsageIndex([sol, solAlt], [deck("d1", "Präkon", [entry("precon-sol", "Sol Ring")])]);
    expect(index.get("sol-1")?.[0]).toMatchObject({ otherPrinting: true, count: 1 });
    expect(index.get("sol-2")?.[0]).toMatchObject({ otherPrinting: true });
    const exact = deckUsageIndex([sol, solAlt], [deck("d1", "Eigenes", [entry("sol-2", "Sol Ring")])]);
    expect(exact.has("sol-1")).toBe(false); // genaue Druckversion vorhanden → nur diese
    expect(exact.get("sol-2")?.[0].otherPrinting).toBe(false);
  });

  it("Doppelseitige Karten über die Vorderseite; Beschreibung", () => {
    const dfc = card("dfc", "Hildibrand Manderville // Gentleman's Rise");
    const index = deckUsageIndex([dfc], [deck("d1", "Revival Trance", [entry("other", "Hildibrand Manderville")])]);
    expect(describeUsage(index.get("dfc")![0])).toBe("Revival Trance (1×, andere Druckversion)");
  });
});
