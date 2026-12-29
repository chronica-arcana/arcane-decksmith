import { describe, expect, it } from "vitest";
import { binderPage, binderPageCount, binderSections, indexOfSpot, openPages, spotAt, turnTarget, type SetLoad } from "./binder";
import type { ScryfallCard, ScryfallSet } from "./scryfall";
import type { CardRecord } from "./types";

const own = (set: string, collectorNumber: string, extra: Partial<CardRecord> = {}) =>
  ({ id: `${set}${collectorNumber}${extra.lang ?? ""}`, name: `Karte ${collectorNumber}`, set, collectorNumber, count: 1, ...extra }) as CardRecord;
const info = (code: string, released_at: string, card_count: number) => ({ id: code, code, name: `Set ${code}`, released_at, card_count }) as ScryfallSet;
const list = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `s${i + 1}`, name: `Karte ${i + 1}`, collector_number: String(i + 1) }) as ScryfallCard);
const loads = (entries: Record<string, SetLoad>) => new Map(Object.entries(entries));

const catalog = [info("new", "2024-01-01", 20), info("old", "1999-05-01", 10)];
const cards = [own("NEW", "3"), own("old", "2"), own("old", "10"), own("old", "2", { lang: "de", count: 2 }), own("weg", "1", { count: 0 })];

describe("Sammelordner", () => {
  it("sortiert Sets nach Erscheinen und lässt für fehlende Karten Plätze frei", () => {
    const sections = binderSections(cards, catalog, loads({ old: { status: "ready", cards: list(10) } }));
    expect(sections.map(s => [s.code, s.year, s.owned, s.pages, s.start])).toEqual([["old", "1999", 2, 3, 2], ["new", "2024", 1, 4, 5]]);
    expect(binderPageCount(sections)).toBe(9);

    expect(binderPage(sections, 0).kind).toBe("cover");
    expect(binderPage(sections, 1).kind).toBe("inside");
    expect(binderPage(sections, 2)).toMatchObject({ kind: "divider", section: { code: "old" } });
    const first = binderPage(sections, 3);
    if (first.kind !== "cards") throw new Error("Kartenseite erwartet");
    expect(first.pockets).toHaveLength(9);
    expect(first.pockets[0]).toMatchObject({ kind: "missing", number: "1", name: "Karte 1" });
    expect(first.pockets[1]).toMatchObject({ kind: "owned", number: "2", count: 3 });
    const last = binderPage(sections, 4);
    if (last.kind !== "cards") throw new Error("Kartenseite erwartet");
    expect(last.pockets.map(p => p.kind)).toEqual(["owned", ...Array(8).fill("unused")]);
    expect(binderPage(sections, 9).kind).toBe("blank");
  });

  it("hält beim Laden die Seitenzahl und verliert keine eigenen Karten", () => {
    const partial = binderSections(cards, catalog, loads({ old: { status: "loading", cards: list(4) } }))[0];
    expect(partial.pages).toBe(3);
    expect(partial.slots.map(s => s.kind)).toEqual(["missing", "owned", "missing", "missing", ...Array(6).fill("loading")]);

    const failed = binderSections(cards, catalog, loads({ old: { status: "error", cards: [] } }))[0];
    expect(failed.slots.map(s => s.kind === "owned" && s.number)).toEqual(["2", "10"]);

    const unknown = binderSections([own("old", "2"), own("old", "99z")], catalog, loads({ old: { status: "ready", cards: list(3) } }))[0];
    expect(unknown.slots.map(s => s.kind)).toEqual(["missing", "owned", "missing", "owned"]);
  });

  it("findet eine Stelle wieder, wenn sich davor Seitenzahlen ändern", () => {
    const before = binderSections(cards, catalog, loads({}));
    const after = binderSections(cards, catalog, loads({ old: { status: "ready", cards: list(30) } }));
    const spot = spotAt(before, before[1].start + 2);
    expect(spot).toEqual({ code: "new", page: 2 });
    expect(indexOfSpot(after, spot)).toBe(after[1].start + 2);
    expect(indexOfSpot(after, { code: "verkauft", page: 3 })).toBe(0);
  });

  it("blättert Doppelseiten und einzelne Seiten bis zum Anfang und Ende", () => {
    const walk = (single: boolean, step: 1 | -1, start: number) => {
      const seen = [start];
      for (let at = turnTarget(start, step, 8, single); at !== null; at = turnTarget(at, step, 8, single)) seen.push(at);
      return seen;
    };
    expect(openPages(0, false)).toEqual({ left: null, right: 0 });
    expect(openPages(4, false)).toEqual({ left: 3, right: 4 });
    expect(walk(false, 1, 0)).toEqual([0, 1, 3, 5, 7]);
    expect(walk(false, -1, 7)).toEqual([7, 5, 3, 1, 0]);
    expect(walk(true, 1, 0)).toEqual([0, 2, 3, 4, 5, 6, 7]);
    expect(walk(true, -1, 7)).toEqual([7, 6, 5, 4, 3, 2, 0]);
  });
});
