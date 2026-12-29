// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardRecord } from "../types";

const getSets = vi.fn();
const getSetCards = vi.fn();
vi.mock("../scryfall", () => ({ getSets: () => getSets(), getSetCards: (...args: unknown[]) => getSetCards(...args) }));

import BinderView from "./BinderView";

const own = (set: string, collectorNumber: string, name: string) =>
  ({ id: `${set}-${collectorNumber}`, name, set, setName: set, collectorNumber, count: 1 }) as CardRecord;
const cards = [own("neu", "2", "Neue Karte"), own("alt", "1", "Alte Karte")];

beforeEach(() => {
  getSets.mockReset().mockResolvedValue([
    { id: "1", code: "neu", name: "Neues Set", released_at: "2024-01-01", card_count: 3 },
    { id: "2", code: "alt", name: "Altes Set", released_at: "1999-01-01", card_count: 2 }
  ]);
  getSetCards.mockReset().mockImplementation((code: string) =>
    Promise.resolve([1, 2, 3].slice(0, code === "neu" ? 3 : 2).map(n => ({ id: `${code}${n}`, name: `${code} ${n}`, collector_number: String(n) })))
  );
});
afterEach(() => cleanup());

const status = () => screen.getByRole("status").textContent;

describe("BinderView", () => {
  it("beginnt mit dem Deckel und blättert mit Klick und Pfeiltasten", async () => {
    render(<BinderView cards={cards} onOpenCard={vi.fn()} />);
    const logo = await screen.findByAltText("Arcane Decksmith");
    expect(status()).toBe("Deckel");
    fireEvent.click(logo);
    expect(status()).toBe("Innenseite");
    fireEvent.click(screen.getByRole("button", { name: "Weiterblättern" }));
    expect(status()).toContain("Altes Set · Seite 2 von 2");
    fireEvent.keyDown(screen.getByRole("region", { name: "Sammelordner" }), { key: "ArrowLeft" });
    expect(status()).toBe("Innenseite");
  });

  it("springt per Lesezeichen zum Set, zeigt freie Plätze und öffnet Karten", async () => {
    const onOpenCard = vi.fn();
    render(<BinderView cards={cards} onOpenCard={onOpenCard} />);
    const tabs = await screen.findAllByRole("button", { name: /^Zu .* blättern$/ });
    expect(tabs.map(tab => tab.title)).toEqual(["Altes Set (1999)", "Neues Set (2024)"]);

    fireEvent.click(tabs[1]);
    expect(status()).toContain("Neues Set · Seite 1");
    expect(tabs[1].getAttribute("aria-current")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Weiterblättern" }));
    fireEvent.click(await screen.findByRole("button", { name: /Neue Karte, Nummer 2/ }, { timeout: 3000 }));
    expect(onOpenCard).toHaveBeenCalledWith("neu-2");
    expect(screen.getByRole("img", { name: "neu 1, Nummer 1, fehlt" })).toBeTruthy();
  });

  it("zeigt bei einem Ladefehler die eigenen Karten und lädt erneut", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    getSetCards.mockRejectedValue(new Error("weg"));
    render(<BinderView cards={[cards[1]]} onOpenCard={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Zu Altes Set blättern" }));
    await screen.findByRole("alert", {}, { timeout: 3000 });
    fireEvent.click(screen.getByRole("button", { name: "Weiterblättern" }));
    expect(await screen.findByRole("button", { name: /Alte Karte/ }, { timeout: 3000 })).toBeTruthy();

    getSetCards.mockImplementation(() => Promise.resolve([{ id: "a1", name: "alt 1", collector_number: "1" }, { id: "a2", name: "alt 2", collector_number: "2" }]));
    fireEvent.click(screen.getByRole("button", { name: "Erneut versuchen" }));
    expect(await screen.findByRole("img", { name: "alt 2, Nummer 2, fehlt" }, { timeout: 3000 })).toBeTruthy();
  });

  it("weist auf eine leere Sammlung hin", () => {
    render(<BinderView cards={[]} onOpenCard={vi.fn()} />);
    expect(screen.getByText("Dein Ordner ist noch leer.")).toBeTruthy();
  });
});
