// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CardRecord, DeckRecord } from "../types";

vi.mock("../scryfall", () => ({
  getSets: () => Promise.resolve([]),
  getPrintings: () => Promise.resolve([]),
  getScryfallCard: () => Promise.resolve(null),
  imageFor: () => undefined,
  scryfallUrl: () => "#",
  displayOracleText: (text: string) => text,
  displayTypeLine: (text: string) => text
}));

import CollectionPage from "./CollectionPage";

const card = (id: string, name: string): CardRecord =>
  ({ id, name, set: "trc", setName: "Star Trek", collectorNumber: id, lang: "en", foil: false, count: 1, addedAt: 0, updatedAt: 0, manaValue: 2, colors: [], colorIdentity: [], typeLine: "Artifact" }) as CardRecord;
const decks = [
  { id: "d1", name: "Federation Fleet", format: "commander", commanderIds: [], cards: [{ id: "sol", name: "Sol Ring", count: 1, manaValue: 1, role: "", reason: "", available: 1 }], sideboard: [], colors: [], createdAt: 0, updatedAt: 0 },
  { id: "d2", name: "Klingon Fury", format: "commander", commanderIds: [], cards: [{ id: "sol", name: "Sol Ring", count: 1, manaValue: 1, role: "", reason: "", available: 1 }], sideboard: [], colors: [], createdAt: 0, updatedAt: 0 }
] as DeckRecord[];

afterEach(() => cleanup());

const setup = () =>
  render(<CollectionPage cards={[card("sol", "Sol Ring"), card("free", "Freie Karte")]} decks={decks} onChange={vi.fn()} onDelete={vi.fn()} onImportCards={vi.fn()} />);

describe("CollectionPage: Deck-Nutzung", () => {
  it("zeigt an der Karte, in welchen Decks sie steckt, und filtert nach Nutzung", () => {
    setup();
    const sol = screen.getByRole("button", { name: "Sol Ring anzeigen" });
    expect(within(sol).getByText(/In 2 Decks:/)).toBeTruthy();
    expect(within(sol).getByText(/Federation Fleet, Klingon Fury/)).toBeTruthy();
    expect(within(screen.getByRole("button", { name: "Freie Karte anzeigen" })).queryByText(/In .*Deck/)).toBeNull();

    fireEvent.change(screen.getByLabelText("Deck-Nutzung"), { target: { value: "unused" } });
    expect(screen.queryByRole("button", { name: "Sol Ring anzeigen" })).toBeNull();
    expect(screen.getByRole("button", { name: "Freie Karte anzeigen" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Deck-Nutzung"), { target: { value: "used" } });
    expect(screen.getByRole("button", { name: "Sol Ring anzeigen" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Freie Karte anzeigen" })).toBeNull();
  });

  it("Detailansicht listet die Decks mit Anzahl", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Sol Ring anzeigen" }));
    const section = screen.getByRole("heading", { name: "In Decks" }).closest("section")!;
    expect(within(section).getByText("Federation Fleet (1×)")).toBeTruthy();
    expect(within(section).getByText("Klingon Fury (1×)")).toBeTruthy();
  });
});
