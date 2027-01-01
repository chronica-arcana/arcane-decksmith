// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SimCard, SimDeck, SimResult } from "../../worker/game/src/simulate.js";
import type { ScryfallCard } from "../scryfall";
import type { DeckRecord } from "../types";

const scry = (id: string, name: string, extra: Partial<ScryfallCard> = {}): ScryfallCard => ({ id, name, set: "tst", collector_number: "1", type_line: "Creature — Bear", oracle_text: "", mana_cost: "{1}{G}", cmc: 2, power: "2", toughness: "2", ...extra } as ScryfallCard);
const CARDS = [scry("c", "Chefin", { type_line: "Legendary Creature — Elf" }), scry("b", "Bär"), scry("f", "Forest", { type_line: "Basic Land — Forest", mana_cost: "", cmc: 0 }), scry("r", "Riese"), scry("w", "Rätsel", { type_line: "Sorcery", oracle_text: "Jumble the frobnicator." })];

vi.mock("../scryfall", async original => ({
  ...(await original<typeof import("../scryfall")>()),
  getScryfallCardsByIds: (ids: string[]) => Promise.resolve({ cards: CARDS.filter(card => ids.includes(card.id)), notFound: [] }),
  getCardsByNames: (names: string[]) => Promise.resolve(CARDS.filter(card => names.some(name => name.toLowerCase() === card.name.toLowerCase())).map(card => ({ id: card.id, name: card.name })))
}));
const precons = Array.from({ length: 4 }, (_, i) => ({ fileName: `P${i}`, name: `Precon ${i}`, code: "T", type: "Commander Deck", releaseDate: "2024-01-01" }));
vi.mock("../precons", () => ({
  loadPreconDeckList: () => Promise.resolve(precons),
  loadPreconDeck: (summary: { name: string }) => Promise.resolve({ ...summary, rows: [
    { name: "Chefin", count: 1, foil: false, section: "commander", scryfallId: "c" },
    { name: "Forest", count: 99, foil: false, section: "main", scryfallId: "f" }
  ] })
}));

import DeckTestDialog from "./DeckTestDialog";
import { applySwaps, prepareTest, spread } from "./prepare";
import { runTest, threadCount } from "./runner";
import { MIN_SIDE, cardImpact, compare, rate, summarize } from "./stats";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const result = (extra: Partial<SimResult> = {}): SimResult => ({ won: false, draw: false, rounds: 9, place: 4, reason: "0 Lebenspunkte", seen: [], cast: [], lands: [2, 3], first: false, table: [], misses: [], ...extra });
const deck = (extra: Partial<DeckRecord> = {}): DeckRecord => ({
  id: "d1", name: "Bären", format: "commander", commanderIds: ["c"], sideboard: [], colors: ["G"], createdAt: 0, updatedAt: 0,
  cards: [{ id: "b", name: "Bär", count: 2 }, { id: "w", name: "Rätsel", count: 1 }, { id: "f", name: "Forest", count: 96 }] as DeckRecord["cards"], ...extra
});

describe("Deck-Test: Auswertung", () => {
  it("nennt zur Siegquote einen Schwankungsbereich, der mit mehr Partien schmaler wird", () => {
    const small = rate(10, 40);
    const large = rate(125, 500);
    expect(small.value).toBe(0.25);
    expect(large.low).toBeCloseTo(0.214, 2);
    expect(large.high).toBeCloseTo(0.29, 2);
    expect(small.high - small.low).toBeGreaterThan(large.high - large.low);
    expect(rate(0, 0)).toEqual({ value: 0, low: 0, high: 1 });
  });

  it("fasst Siege, Siegrunde, Gründe und Länder zusammen und lässt Regelfehler weg", () => {
    const report = summarize([
      ...Array.from({ length: 4 }, () => result({ won: true, rounds: 8 })),
      ...Array.from({ length: 2 }, () => result({ won: true, rounds: 11, reason: "21 Kommandantenschaden" })),
      ...Array.from({ length: 3 }, () => result({ reason: "Ana gewinnt durch Testkarte." })),
      result({ draw: true, reason: "" }),
      result({ error: "kaputt" })
    ]);
    expect(report).toMatchObject({ games: 10, wins: 6, draws: 1, failed: 1, winRound: 9, lands: [2, 3] });
    expect(report.reasons).toEqual([{ label: "Lebenspunkte auf 0", count: 4 }, { label: "Kommandantenschaden", count: 2 }]);
    expect(report.losses).toEqual([{ label: "Siegtext einer Karte", count: 3 }]);
  });

  it("misst den Einfluss einer Karte nur in langen Partien und erst ab genug Partien auf beiden Seiten", () => {
    const many = (n: number, extra: Partial<SimResult>) => Array.from({ length: n }, () => result(extra));
    const results = [...many(40, { won: true, seen: ["Gut"] }), ...many(10, { seen: ["Gut"] }), ...many(20, { won: true }), ...many(80, {}), ...many(50, { won: true, rounds: 4 }), ...many(MIN_SIDE - 1, { seen: ["Selten"] })];
    const [good, ...rest] = cardImpact(results, ["Gut", "Selten", "Gut"]);
    expect(rest).toEqual([]);
    expect(good).toMatchObject({ name: "Gut", seen: 50, unseen: 100 + MIN_SIDE - 1 });
    expect(good.delta).toBeCloseTo(0.8 - 20 / (100 + MIN_SIDE - 1), 5);
    expect(good.margin).toBeLessThan(good.delta);
  });

  it("vergleicht zwei Versionen Partie für Partie", () => {
    const first = new Map(Array.from({ length: 100 }, (_, i) => [i, result({ won: i < 20 })]));
    const better = new Map(Array.from({ length: 100 }, (_, i) => [i, result({ won: i < 35 })]));
    const duel = compare(first, better);
    expect(duel).toMatchObject({ games: 100, onlyA: 0, onlyB: 15, clear: true });
    expect(duel.delta).toBeCloseTo(0.15, 5);
    expect(compare(first, first)).toMatchObject({ delta: 0, clear: false });
    expect(compare(first, new Map([[0, result({ error: "x" })]])).games).toBe(0);
  });
});

describe("Deck-Test: Vorbereitung und Ablauf", () => {
  it("lädt Deck, Gegner und Austauschkarte", async () => {
    const setup = await prepareTest(deck(), { swaps: [{ out: "Bär", in: "riese" }] });
    expect(setup.opponents).toHaveLength(4);
    expect(setup.deck.main.find(card => card.name === "Bär")?.count).toBe(2);
    expect(setup.other?.main.map(card => `${card.count} ${card.name}`)).toEqual(["1 Bär", "1 Rätsel", "96 Forest", "1 Riese"]);
    expect(setup.facts.get("b")).toMatchObject({ power: "2", toughness: "2" });
    await expect(prepareTest(deck(), { swaps: [{ out: "Bär", in: "Gibtsnicht" }] })).rejects.toThrow(/nicht gefunden/);
    await expect(prepareTest(deck({ commanderIds: ["fehlt"] }))).rejects.toThrow(/1 Karte von „Bären“ konnte nicht/);
  });

  it("tauscht höchstens so viele Kopien, wie im Deck sind", () => {
    const simple = { deckId: "x", name: "x", commanders: [], sideboard: [], main: [{ id: "b", name: "Bär", count: 1 }] } as unknown as SimDeck;
    const cards = new Map([["Riese", { id: "r", name: "Riese", count: 1 } as SimCard]]);
    expect(() => applySwaps(simple, [{ out: "Bär", in: "Riese" }, { out: "Bär", in: "Riese" }], cards)).toThrow(/nicht \(mehr\)/);
    expect(spread([1, 2, 3, 4, 5, 6], 3)).toEqual([2, 4, 6]);
  });

  it("verteilt die Partien auf Threads, spielt beide Versionen mit gleicher Startzahl und räumt auf", async () => {
    const setup = await prepareTest(deck(), { swaps: [{ out: "Bär", in: "Riese" }] });
    const played: string[] = [];
    let ended = 0;
    const create = () => {
      const fake = {
        onmessage: null as ((event: MessageEvent) => void) | null, onerror: null, terminate: () => { ended += 1; },
        postMessage(message: { type: string; seed: number; version: string }) {
          if (message.type !== "play") return;
          played.push(`${message.seed}${message.version}`);
          queueMicrotask(() => fake.onmessage?.({ data: { seed: message.seed, version: message.version, result: result() } } as MessageEvent));
        }
      };
      return fake as never;
    };
    const progress = vi.fn();
    await new Promise<void>((done, fail) => runTest(setup, 5, { onProgress: progress, onDone: done, onError: fail, threads: 3, create }));
    expect([...played].sort()).toEqual(["1a", "1b", "2a", "2b", "3a", "3b", "4a", "4b", "5a", "5b"]);
    expect(progress).toHaveBeenCalledTimes(10);
    expect(ended).toBe(3);
    expect([threadCount(undefined), threadCount(1), threadCount(4), threadCount(32)]).toEqual([1, 1, 3, 6]);
  });

  it("zeigt das Ergebnis mit Hinweis auf unvollständig umgesetzte Karten", async () => {
    vi.stubGlobal("Worker", class {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror = null;
      terminate() {}
      postMessage(message: { type: string; seed: number; version: string }) {
        if (message.type !== "play") return;
        const won = message.seed % 4 === 0 || (message.version === "b" && message.seed % 4 === 1);
        setTimeout(() => this.onmessage?.({ data: { seed: message.seed, version: message.version, result: result({ won, seen: message.seed % 2 ? ["Bär"] : [] }) } } as MessageEvent), 0);
      }
    });
    render(<DeckTestDialog deck={deck()} decks={[deck(), deck({ id: "d2", name: "Bären neu" })]} onClose={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Anderes Deck" }));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Test starten" }).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Vergleichsdeck"), { target: { value: "d2" } });
    fireEvent.click(screen.getByRole("button", { name: "200" }));
    fireEvent.click(screen.getByRole("button", { name: "Test starten" }));
    await waitFor(() => expect(screen.getByText("„Bären neu“ ist stärker")).toBeTruthy(), { timeout: 8000 });
    await waitFor(() => expect(screen.getByRole("button", { name: "Neu testen" })).toBeTruthy(), { timeout: 8000 });
    expect(screen.getByText("25 %", { selector: "strong" })).toBeTruthy();
    expect(screen.getByText("50 %", { selector: "strong" })).toBeTruthy();
    expect(screen.getByText("1 Karte spielt der Bot nur teilweise oder gar nicht")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Schwächste Karte tauschen und vergleichen" }));
    expect(screen.getByLabelText<HTMLSelectElement>("Tausch 1: Karte raus").value).toBe("Bär");
  }, 20000);
});
