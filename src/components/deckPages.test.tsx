// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CardRecord, DeckRecord } from "../types";
import DeckLibrary from "./DeckLibrary";
import ManualCardPicker from "./ManualCardPicker";

vi.mock("../scryfall", () => ({ getCards: () => Promise.resolve([]), searchCards: () => Promise.reject(new Error("offline")) }));

const card = (id: string, name: string, extra: Partial<CardRecord> = {}): CardRecord =>
  ({ id, name, set: "tst", setName: "Testset", collectorNumber: id, lang: "en", foil: false, count: 2, addedAt: 0, updatedAt: 0, manaValue: 2, colors: ["R"], colorIdentity: ["R"], typeLine: "Creature — Goblin", oracleText: "Haste", ...extra }) as CardRecord;
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

afterEach(() => cleanup());

describe("DeckLibrary", () => {
  const boss = card("boss", "Krenko");
  const goblin = card("goblin", "Goblin");
  const deck = (id: string, name: string) =>
    ({ id, name, format: "commander", commanderIds: ["boss"], cards: [{ id: "goblin", name: "Goblin", count: 1, manaValue: 2, typeLine: goblin.typeLine, role: "", reason: "", available: 1 }], sideboard: [], colors: ["R"], createdAt: 0, updatedAt: Date.now() }) as DeckRecord;

  it("zeigt die Decks alphabetisch mit Format, Bracket, Commander und Farben", async () => {
    const onOpenDeck = vi.fn();
    render(<DeckLibrary decks={[deck("z", "Zorn"), deck("a", "Angriff")]} pool={[boss, goblin]} onOpenDeck={onOpenDeck} onAddOwnDeck={vi.fn()} onAddPrecon={vi.fn()} />);
    const tiles = screen.getAllByRole("button", { name: /öffnen$/ });
    expect(tiles.map(tile => tile.getAttribute("aria-label"))).toEqual(["Angriff öffnen", "Zorn öffnen"]);
    expect(tiles[0].textContent).toContain("2 Karten • gerade eben");
    expect(await within(tiles[0]).findByText(/Commander – Bracket 2/)).toBeTruthy();
    expect(tiles[0].textContent).toContain("Krenko");
    expect(within(tiles[0]).getByRole("img", { name: "Farben: Rot" })).toBeTruthy();
    fireEvent.click(tiles[1]);
    expect(onOpenDeck).toHaveBeenCalledWith("z");
  });
  it("nennt kein Bracket, solange Kartentexte fehlen", async () => {
    render(<DeckLibrary decks={[deck("a", "Angriff")]} pool={[]} onOpenDeck={vi.fn()} onAddOwnDeck={vi.fn()} onAddPrecon={vi.fn()} />);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(screen.getByRole("button", { name: "Angriff öffnen" }).textContent).not.toContain("Bracket");
  });
  it("bietet eigenes Deck und Precon-Deck zum Hinzufügen an", () => {
    const own = vi.fn();
    const precon = vi.fn();
    render(<DeckLibrary decks={[]} pool={[]} onOpenDeck={vi.fn()} onAddOwnDeck={own} onAddPrecon={precon} />);
    click("Eigenes Deck hinzufügen");
    click("Precon-Deck hinzufügen");
    expect([own, precon].map(mock => mock.mock.calls.length)).toEqual([1, 1]);
  });
});

describe("ManualCardPicker", () => {
  const cards = [card("b", "Blitz", { typeLine: "Instant" }), card("a", "Affe")];
  const setup = () => {
    const spies = { onAdd: vi.fn(), onRemove: vi.fn(), onOpenCard: vi.fn() };
    render(<ManualCardPicker cards={cards} allowance={item => ({ inDeck: item.id === "a" ? 1 : 0, byName: item.id === "a" ? 1 : 0, limit: 1, canAdd: item.id !== "a" })} deckLabel="1/99" deckCards={[cards[1], card("x", "Zauberer", { count: 0, set: "" })]} noteFor={item => (item.id === "x" ? "Nicht erlaubt" : undefined)} {...spies} />);
    return spies;
  };
  const names = () => screen.getAllByRole("heading", { level: 3 }).map(item => item.textContent);

  it("zeigt Karten alphabetisch als Bilder und beachtet Limits", () => {
    const { onAdd, onRemove, onOpenCard } = setup();
    expect(names()).toEqual(["Affe", "Blitz"]);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Affe zum Deck hinzufügen" }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Blitz aus dem Deck nehmen" }).disabled).toBe(true);
    click("Blitz zum Deck hinzufügen");
    click("Affe aus dem Deck nehmen");
    click("Blitz anzeigen");
    expect([onAdd.mock.calls[0][0].id, onRemove.mock.calls[0][0].id, onOpenCard.mock.calls[0][0].id]).toEqual(["b", "a", "b"]);
  });
  it("blendet das Suchfeld ein und aus; die Suche bleibt erkennbar aktiv", () => {
    setup();
    expect(screen.queryByRole("search")).toBeNull();
    click("Suche");
    fireEvent.change(screen.getByLabelText("Kartenname suchen"), { target: { value: "bli" } });
    expect(names()).toEqual(["Blitz"]);
    click("Suchfeld ausblenden");
    expect(screen.queryByRole("search")).toBeNull();
    expect(screen.getByRole("button", { name: "Suche (1 aktiv)" })).toBeTruthy();
    click("Zurücksetzen");
    expect(names()).toEqual(["Affe", "Blitz"]);
  });
  it("filtert im Fenster und wechselt zum Deck", () => {
    setup();
    click("Filter");
    click("Kreatur");
    click("Fertig");
    expect(names()).toEqual(["Affe"]);
    fireEvent.click(screen.getByRole("tab", { name: "Deck (1/99)" }));
    expect(names()).toEqual(["Affe", "Zauberer"]);
    expect(screen.getByText("2 von 2 Karten im Deck")).toBeTruthy();
    expect(screen.getByText("⚠ Nicht erlaubt")).toBeTruthy();
    expect(screen.getByText("MV 2 · nicht im Besitz")).toBeTruthy();
  });
});
