// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardRecord, DeckRecord } from "../types";
import type { SceneCallbacks } from "./ui/graphScene";
import { pickCard, TouchGestures, type CardArea } from "./ui/touch";

let scene: SceneCallbacks;
vi.mock("./ui/GraphCanvas", () => ({
  default: (props: SceneCallbacks) => {
    scene = props;
    return null;
  }
}));
vi.mock("./useDeckBracket", () => ({ useCompletePool: (_deck: unknown, pool: unknown) => ({ pool, incomplete: false }), useGameChangers: () => new Set(), usePowerValues: (_deck: unknown, pool: unknown) => pool }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("pickCard", () => {
  const area = (id: string, x: number, extra: Partial<CardArea> = {}): CardArea => ({ id, x, y: 100, halfWidth: 10, halfHeight: 14, depth: 100, dimmed: false, ...extra });
  it("nimmt die vorderste getroffene Karte", () => {
    expect(pickCard([area("hinten", 100, { depth: 300 }), area("vorn", 104, { depth: 90 })], 101, 100)).toBe("vorn");
  });
  it("trifft kleine Karten auch knapp daneben, aber nicht beliebig weit", () => {
    expect(pickCard([area("a", 100)], 122, 100)).toBe("a");
    expect(pickCard([area("a", 100)], 160, 100)).toBeNull();
  });
  it("bevorzugt sichtbare vor abgedunkelten Karten und ignoriert solche hinter der Kamera", () => {
    expect(pickCard([area("dunkel", 100, { dimmed: true }), area("hell", 118)], 100, 100)).toBe("hell");
    expect(pickCard([area("a", 100, { depth: -5 })], 100, 100)).toBeNull();
  });
});

describe("TouchGestures", () => {
  const on = { tap: vi.fn(), hold: vi.fn(), mode: vi.fn() };
  let element: HTMLElement;
  let gestures: TouchGestures;
  const send = (type: string, x: number, y: number, id = 1, pointerType = "touch") => {
    const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
    Object.assign(event, { pointerId: id, pointerType, isPrimary: id === 1 });
    element.dispatchEvent(event);
  };
  beforeEach(() => {
    vi.useFakeTimers();
    Object.values(on).forEach(mock => mock.mockClear());
    element = document.body.appendChild(document.createElement("div"));
    gestures = new TouchGestures(element, on);
  });
  afterEach(() => {
    gestures.destroy();
    element.remove();
  });
  it("meldet Antippen trotz leichtem Zittern", () => {
    send("pointerdown", 50, 50);
    send("pointermove", 54, 47);
    send("pointerup", 54, 47);
    expect(on.tap).toHaveBeenCalledWith(50, 50);
    vi.advanceTimersByTime(1000);
    expect(on.hold).not.toHaveBeenCalled();
  });
  it("meldet langes Drücken genau einmal und danach kein Antippen", () => {
    send("pointerdown", 50, 50);
    vi.advanceTimersByTime(600);
    send("pointerup", 50, 50);
    expect(on.hold).toHaveBeenCalledTimes(1);
    expect(on.tap).not.toHaveBeenCalled();
  });
  it("Wischen und Zoomen lösen nichts aus", () => {
    send("pointerdown", 50, 50);
    send("pointermove", 90, 50);
    vi.advanceTimersByTime(600);
    send("pointerup", 90, 50);
    send("pointerdown", 50, 50);
    send("pointerdown", 150, 50, 2);
    vi.advanceTimersByTime(600);
    send("pointerup", 150, 50, 2);
    send("pointerup", 50, 50);
    expect(on.tap).not.toHaveBeenCalled();
    expect(on.hold).not.toHaveBeenCalled();
  });
  it("wechselt zwischen Finger und Maus", () => {
    send("pointerdown", 50, 50);
    send("pointerup", 50, 50);
    send("pointermove", 60, 50, 9, "mouse");
    expect(on.mode.mock.calls).toEqual([[true], [false]]);
    send("pointerdown", 60, 50, 9, "mouse");
    send("pointerup", 60, 50, 9, "mouse");
    expect(on.tap).toHaveBeenCalledTimes(1);
  });
});

describe("Bedienung am Handy", () => {
  const record = (name: string) => ({ id: name, name, count: 1, typeLine: "Creature — Vampire", oracleText: "Flying", manaValue: 2, colors: ["B"], colorIdentity: ["B"] }) as unknown as CardRecord;
  const collection = [record("Alpha"), record("Beta")];
  const deck = { id: "d", name: "Testdeck", format: "commander", commanderIds: [], cards: collection.map(card => ({ ...card, available: 1, role: "", reason: "" })) } as unknown as DeckRecord;
  const open = async (touch: boolean) => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: touch && query.includes("coarse"), addEventListener: () => undefined, removeEventListener: () => undefined }));
    const { SynergyView } = await import("./ui/SynergyWindow");
    render(<SynergyView uid="u" deck={deck} collection={collection} />);
  };
  const button = (name: string | RegExp) => screen.getByRole("button", { name });
  const click = (name: string | RegExp) => fireEvent.click(button(name));

  it("entfernt in der Simulation eine angetippte Karte und nimmt es zurück", async () => {
    await open(true);
    click("Simulationsmodus");
    act(() => scene.onSelect("alpha"));
    expect(screen.getByRole("region", { name: "Ausgewählt: Alpha" })).toBeTruthy();
    click("Karte entfernen");
    expect(screen.queryByRole("region", { name: /Ausgewählt/ })).toBeNull();
    expect(screen.getByText("+0 / −1 Karten")).toBeTruthy();
    click("Rückgängig");
    expect(screen.queryByText("+0 / −1 Karten")).toBeNull();
  });
  it("öffnet das Menü ohne Rechtsklick; das Loslassen nach langem Drücken schließt es nicht", async () => {
    await open(true);
    act(() => scene.onMenu("beta", 10, 10));
    const backdrop = document.querySelector(".synergy-sheet-backdrop")!;
    fireEvent.click(backdrop, { detail: 1 });
    expect(screen.getByRole("menu", { name: "Beta" })).toBeTruthy();
    fireEvent.pointerDown(backdrop);
    fireEvent.click(backdrop, { detail: 1 });
    expect(screen.queryByRole("menu")).toBeNull();
    click("Menü");
    expect(screen.getAllByRole("menuitem").map(item => item.textContent)).toEqual(["Gespeicherte Stände", "Deckliste importieren", "Ansichtsoptionen"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Ansichtsoptionen" }));
    expect(screen.getByRole("menuitemcheckbox", { name: "Basis-Länder einblenden" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    click("Filter");
    expect(screen.getByRole("menuitemcheckbox", { name: "Nur Loops" })).toBeTruthy();
  });
  it("zeigt mit der Maus kein Blatt, aber dieselbe Leiste", async () => {
    await open(false);
    act(() => scene.onSelect("alpha"));
    expect(screen.queryByRole("region", { name: /Ausgewählt/ })).toBeNull();
    click("Handkarten ziehen");
    expect(screen.getByRole("region", { name: "Starthand" })).toBeTruthy();
  });
});
