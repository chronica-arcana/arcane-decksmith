import { describe, expect, it } from "vitest";
import { artCrop, colorShares, sortDecks, timeAgo } from "./deckOverview";
import type { CardRecord, DeckRecord } from "./types";

const deck = (name: string, extra: Partial<DeckRecord> = {}) => ({ id: name, name, format: "commander", commanderIds: [], cards: [], sideboard: [], colors: [], createdAt: 0, updatedAt: 0, ...extra }) as DeckRecord;

describe("Deckübersicht", () => {
  it("sortiert alphabetisch ohne Rücksicht auf Groß-/Kleinschreibung und mit Zahlen nach Wert", () => {
    expect(sortDecks([deck("Zombies"), deck("deck 10"), deck("Deck 2"), deck("Äther"), deck("artefakte")]).map(item => item.name)).toEqual(["artefakte", "Äther", "Deck 2", "deck 10", "Zombies"]);
  });
  it("nimmt von Scryfall-Bildern nur die Illustration", () => {
    expect(artCrop("https://cards.scryfall.io/normal/front/a/b/ab.jpg?1")).toBe("https://cards.scryfall.io/art_crop/front/a/b/ab.jpg?1");
    expect(artCrop("https://cards.scryfall.io/png/front/a/b/ab.png")).toBe("https://cards.scryfall.io/art_crop/front/a/b/ab.jpg");
    expect(artCrop("https://example.org/normal/x.jpg")).toBe("https://example.org/normal/x.jpg");
  });
  it("zählt Farbanteile ohne Länder und fällt ohne Kartendaten auf die Deckfarben zurück", () => {
    const pool = new Map([["a", ["R", "W"], "Instant"], ["b", ["R"], "Creature"], ["l", ["G"], "Land"]].map(([id, colors, typeLine]) => [id as string, { id, colors, typeLine } as unknown as CardRecord]));
    const cards = [{ id: "a", count: 1 }, { id: "b", count: 3 }, { id: "l", count: 30 }] as DeckRecord["cards"];
    expect(colorShares(deck("x", { cards }), id => pool.get(id))).toEqual([{ color: "W", count: 1 }, { color: "R", count: 4 }]);
    expect(colorShares(deck("x", { colors: ["G", "U"] }), () => undefined).map(share => share.color)).toEqual(["U", "G"]);
    expect(colorShares(deck("x"), () => undefined)).toEqual([{ color: "C", count: 1 }]);
  });
  it("nennt das Alter in Worten", () => {
    const now = 1_000_000_000;
    expect(timeAgo(now - 5_000, now)).toBe("gerade eben");
    expect(timeAgo(now - 3 * 3_600_000, now)).toBe("vor 3 Stunden");
    expect(timeAgo(now - 86_400_000, now)).toBe("gestern");
  });
});
