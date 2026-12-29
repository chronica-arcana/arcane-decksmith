// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardRecord, DeckRecord } from "../types";
import { defaultSimName, restoreSim, saveSim, toSavedChanges, type SavedSim } from "./savedSims";
import { SCORE_VERSION } from "./score";
import { diffChanges, INITIAL_SIM, simReducer, type SimAction } from "./simulation";
import type { SynergyCard } from "./types";
import type { SceneCallbacks } from "./ui/graphScene";
import { SynergyView } from "./ui/SynergyWindow";

type Row = { user_id: string; deck_id: string; name: string; data: SavedSim["data"]; updated_at: number };
const db = vi.hoisted(() => ({ rows: [] as unknown[], error: null as { message: string; code?: string } | null }));
/** Kleiner Ersatz für die Tabelle: filtert, sortiert und überschreibt wie Postgres. */
vi.mock("../supabase", () => ({
  supabaseConfigured: true,
  supabase: {
    from: () => {
      const rows = () => db.rows as Row[];
      const query = (finish: (match: (row: Row) => boolean) => unknown) => {
        const filters: Array<[string, unknown]> = [];
        const chain = {
          eq: (key: string, value: unknown) => { filters.push([key, value]); return chain; },
          order: () => chain,
          then: (resolve: (value: unknown) => void) => resolve(db.error ? { data: null, error: db.error } : { data: finish(row => filters.every(([key, value]) => row[key as keyof Row] === value)), error: null })
        };
        return chain;
      };
      return {
        select: () => query(match => rows().filter(match).sort((a, b) => b.updated_at - a.updated_at)),
        delete: () => query(match => { db.rows = rows().filter(row => !match(row)); }),
        upsert: (row: Row) => {
          if (!db.error) db.rows = [...rows().filter(item => item.name !== row.name || item.deck_id !== row.deck_id), JSON.parse(JSON.stringify(row))];
          return Promise.resolve({ error: db.error });
        }
      };
    }
  }
}));

let scene: SceneCallbacks;
vi.mock("./ui/GraphCanvas", () => ({ default: (props: SceneCallbacks) => { scene = props; return null; } }));
vi.mock("./useDeckBracket", () => ({ useCompletePool: (_deck: unknown, pool: unknown) => ({ pool, incomplete: false }), useGameChangers: () => new Set(), usePowerValues: (_deck: unknown, pool: unknown) => pool }));

beforeEach(() => { db.rows = []; db.error = null; });
afterEach(cleanup);

const card = (name: string, extra: Partial<SynergyCard> = {}): SynergyCard => ({
  id: name.toLowerCase(), name, typeLine: "Creature", oracleText: "", count: 1, manaCost: "", cmc: 2, colorIdentity: [],
  isCommander: false, isBasicLand: false, isOwned: true, isSimulated: false, gameChanger: false, ...extra
});
const base = [card("Boss", { isCommander: true }), card("Altar"), card("Swamp", { count: 5, isBasicLand: true })];
const run = (...actions: SimAction[]) => actions.reduce(simReducer, simReducer(INITIAL_SIM, { type: "start" })).present;

describe("Simulationsstand", () => {
  const changes = run({ type: "replace", id: "boss", card: card("Neuer Boss"), commander: true }, { type: "replace", id: "altar", card: card("Ring", { isOwned: false }) }, { type: "remove", id: "swamp" });
  const sim: SavedSim = { name: "A", updatedAt: 1, data: JSON.parse(JSON.stringify(toSavedChanges(base, changes, 70))) };

  it("merkt sich die Berechnungsweise des Scores", () => {
    expect(sim.data).toMatchObject({ score: 70, scoreVersion: SCORE_VERSION });
  });

  it("ergibt nach dem Laden dieselbe Simulation", () => {
    const plan = restoreSim(sim, base, new Set(["neuer boss"]), "commander");
    expect(plan.skipped).toEqual([]);
    expect(diffChanges(base, plan.changes)).toEqual(diffChanges(base, changes));
    expect(plan.changes.added.find(item => item.id === "neuer boss")?.isCommander).toBe(true);
  });
  it("berücksichtigt den heutigen Besitz und ein inzwischen geändertes Deck", () => {
    const plan = restoreSim(sim, [base[0], card("Ring"), base[2]], new Set(["ring"]), "commander");
    expect(plan.skipped).toEqual(["Altar: nicht mehr im Deck, daher nichts zu entfernen", "Ring: schon so oft wie erlaubt im Deck"]);
    expect(restoreSim(sim, base, new Set(["ring"]), "commander").changes.added.find(item => item.id === "ring")?.isOwned).toBe(true);
  });
  it("vergibt ohne eigenen Namen Datum und Uhrzeit, nie doppelt", () => {
    const now = new Date(2026, 11, 26, 14, 5);
    const first = defaultSimName([], now);
    expect(first).toBe("Simulation 26.12.2026, 14:05");
    expect(defaultSimName([first], now)).toBe(`${first} (2)`);
  });
  it.each([["PGRST205", /noch nicht eingerichtet/], ["23503", /Speichere zuerst das Deck/]])("erklärt den Datenbankfehler %s", async (code, text) => {
    db.error = { message: "x", code };
    await expect(saveSim("u", "d", sim)).rejects.toThrow(text);
  });
});

describe("Speichern in der 3D-Ansicht", () => {
  const record = (name: string) => ({ id: name, name, count: 1, typeLine: "Creature — Vampire", oracleText: "Flying", manaValue: 2, colors: ["B"], colorIdentity: ["B"] }) as unknown as CardRecord;
  const collection = [record("Alpha"), record("Beta")];
  const deck = { id: "d", name: "Testdeck", format: "commander", commanderIds: [], cards: collection.map(item => ({ ...item, available: 1, role: "", reason: "" })) } as unknown as DeckRecord;
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
  const ready = (name: string) => waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name }).disabled).toBe(false));
  const removeCard = (id: string) => {
    act(() => scene.onMenu(id, 10, 10));
    fireEvent.click(screen.getByRole("menuitem", { name: "Karte entfernen" }));
  };
  const openSims = () => {
    click("Menü");
    fireEvent.click(screen.getByRole("menuitem", { name: "Gespeicherte Stände" }));
  };
  const saveAs = async (name: string) => {
    openSims();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: name } });
    await ready("Speichern");
    click("Speichern");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  };
  const start = () => {
    render(<SynergyView uid="u" deck={deck} collection={collection} />);
    click("Simulationsmodus");
    removeCard("alpha");
  };

  it("speichert unter eigenem Namen, beendet ohne Rückfrage und lädt den Stand wieder", async () => {
    start();
    await saveAs("  Mehr Vampire ");
    expect(db.rows).toMatchObject([{ user_id: "u", deck_id: "d", name: "Mehr Vampire" }]);
    click("Simulation beenden");
    expect(screen.queryByRole("dialog")).toBeNull();
    openSims();
    fireEvent.click(await screen.findByRole("button", { name: "„Mehr Vampire“ laden" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("+0 / −1 Karten")).toBeTruthy();
  });
  it("fragt nach weiteren Änderungen wieder nach und kann beim Beenden speichern", async () => {
    start();
    await saveAs("Stand");
    removeCard("beta");
    click("Simulation beenden");
    click("Stand speichern …");
    await ready("Überschreiben"); // Name des letzten Stands ist vorbelegt
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "" } });
    click("Speichern");
    await waitFor(() => expect(screen.getByRole("button", { name: "Simulationsmodus" })).toBeTruthy());
    expect((db.rows as Row[]).map(row => row.name)).toEqual(["Stand", expect.stringMatching(/^Simulation \d/)]);
  });
  it("löscht erst nach Bestätigung", async () => {
    start();
    await saveAs("Weg damit");
    openSims();
    fireEvent.click(await screen.findByRole("button", { name: "„Weg damit“ löschen" }));
    expect(db.rows).toHaveLength(1);
    click("Endgültig löschen");
    await waitFor(() => expect(screen.queryByText("Weg damit")).toBeNull());
    expect(db.rows).toEqual([]);
  });
  it("behält bei einem Fehler Dialog und Änderungen", async () => {
    start();
    openSims();
    await ready("Speichern");
    db.error = { message: "kaputt" };
    click("Speichern");
    expect((await screen.findByRole("alert")).textContent).toBe("kaputt");
    click("Schließen");
    expect(screen.getByText("+0 / −1 Karten")).toBeTruthy();
  });
});
