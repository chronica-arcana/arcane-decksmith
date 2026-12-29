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

const openBinder = vi.fn();
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
afterEach(() => cleanup());

const setup = () =>
  render(<CollectionPage cards={[card("sol", "Sol Ring"), card("free", "Freie Karte")]} decks={decks} onChange={vi.fn()} onDelete={vi.fn()} onImportCards={vi.fn()} onOpenBinder={openBinder} />);

describe("CollectionPage: Deck-Nutzung", () => {
  it("zeigt an der Karte, in welchen Decks sie steckt, und filtert nach Nutzung", () => {
    setup();
    const sol = screen.getByRole("button", { name: "Sol Ring anzeigen" });
    expect(within(sol).getByText(/In 2 Decks:/)).toBeTruthy();
    expect(within(sol).getByText(/Federation Fleet, Klingon Fury/)).toBeTruthy();
    expect(within(screen.getByRole("button", { name: "Freie Karte anzeigen" })).queryByText(/In .*Deck/)).toBeNull();

    click("Suche und Filter");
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

describe("CollectionPage: Symbolleiste", () => {
  it("zeigt Filter, Set-Fortschritt und Statistiken erst auf Wunsch als Fenster", () => {
    setup();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("Ø Exemplare")).toBeNull();
    for (const [button, title] of [["Suche und Filter", "Filter"], ["Set-Fortschritt", "Set-Fortschritt"], ["Statistiken", "Statistiken"]]) {
      click(button);
      const dialog = screen.getByRole("dialog", { name: title });
      fireEvent.click(within(dialog).getByRole("button", { name: "Schließen" }));
      expect(screen.queryByRole("dialog")).toBeNull();
    }
  });
  it("sucht und filtert sofort, zählt aktive Filter und setzt sie zurück", () => {
    setup();
    click("Suche und Filter");
    fireEvent.change(screen.getByLabelText("Suche"), { target: { value: "sol" } });
    click("Artefakt");
    click("Fertig");
    expect(screen.getByRole("button", { name: "Suche und Filter (2 aktiv)" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Freie Karte anzeigen" })).toBeNull();
    click("Filter zurücksetzen");
    expect(screen.getByRole("button", { name: "Freie Karte anzeigen" })).toBeTruthy();
  });
  it("öffnet den Ordner in einem eigenen Fenster statt als Ansicht", () => {
    setup();
    click(/Sammelordner/);
    expect(openBinder).toHaveBeenCalledOnce();
    expect(screen.queryByRole("group", { name: "Ansicht" })).toBeNull();
  });
});
