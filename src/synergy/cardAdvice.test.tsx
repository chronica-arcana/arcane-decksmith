// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardRecord, DeckRecord } from "../types";
import type { SceneCallbacks } from "./ui/graphScene";
import { adviceColors, adviseCards, type AdviceContext } from "./cardAdvice";
import type { SynergyCard } from "./types";

const { worker, search, named } = vi.hoisted(() => ({ worker: vi.fn(), search: vi.fn(), named: vi.fn() }));
let scene: SceneCallbacks;
vi.mock("./ui/GraphCanvas", () => ({ default: (props: SceneCallbacks) => { scene = props; return null; } }));
vi.mock("./useDeckBracket", () => ({ useCompletePool: (_deck: unknown, pool: unknown) => ({ pool, incomplete: false }), useGameChangers: () => new Set(), usePowerValues: (_deck: unknown, pool: unknown) => pool }));
vi.mock("../aiWorker", () => ({ AI_WORKER_URL: "", postAiWorker: worker }));
vi.mock("../scryfall", () => ({ searchCards: search, getCardsByNames: named, normalizeCard: (card: unknown) => card, getCards: () => Promise.resolve([]) }));

const card = (name: string, extra: Partial<CardRecord> = {}): CardRecord =>
  ({ id: name, name, set: "tst", collectorNumber: "1", lang: "en", foil: false, count: 1, addedAt: 0, updatedAt: 0, manaValue: 2, colors: ["B"], colorIdentity: ["B"], typeLine: "Creature — Human", oracleText: `Text ${name}`, legalities: { commander: "legal", standard: "not_legal" }, ...extra }) as CardRecord;
const node = (name: string, extra: Partial<SynergyCard> = {}): SynergyCard =>
  ({ id: name.toLowerCase(), name, count: 1, typeLine: "Creature", oracleText: "", manaCost: "", cmc: 2, colorIdentity: ["B"], isCommander: false, isBasicLand: false, isOwned: false, isSimulated: false, gameChanger: false, ...extra });
const context = (extra: Partial<AdviceContext> = {}): AdviceContext => ({
  format: "commander",
  cards: [node("Boss", { isCommander: true, colorIdentity: ["B", "G"] }), node("Alt"), node("Schon da", { colorIdentity: ["R"] })],
  owned: new Set(["meine"]),
  blocked: item => item.id === "schon da",
  ...extra
});
const steps = (queries: string[], picks: unknown, names: string[] = []) => worker.mockImplementation(async (_path: string, body: { step: string }) => (body.step === "search" ? { queries, names } : { picks }));

beforeEach(() => {
  worker.mockReset();
  search.mockReset().mockResolvedValue([]);
  named.mockReset().mockResolvedValue([]);
});
afterEach(() => cleanup());

describe("adviseCards", () => {
  const request = { wish: "zieht Karten", reference: null, onlyOwned: false };
  it("sucht echte Karten im Rahmen von Format und Farben und übernimmt nur Karten aus der Liste", async () => {
    steps(["o:draw"], [{ nr: 2, reason: "Zieht." }, { nr: 9, reason: "erfunden" }, { nr: 2, reason: "doppelt" }], ["Genannt"]);
    search.mockResolvedValue([card("Eins"), card("Schon da"), card("Rot", { colorIdentity: ["R"] }), card("Verboten", { legalities: { commander: "banned" } })]);
    named.mockResolvedValue([card("Genannt")]);
    const result = await adviseCards(request, context());
    expect(search).toHaveBeenCalledWith("(o:draw) legal:commander game:paper id<=BG", "edhrec");
    expect(worker.mock.calls[1][1].candidates.map((item: { name: string }) => item.name)).toEqual(["Eins", "Genannt"]);
    expect(result.suggestions.map(item => [item.card.name, item.reason])).toEqual([["Genannt", "Zieht."]]);
  });
  it("beschränkt auf die eigene Sammlung und schließt die ersetzte Karte aus", async () => {
    steps(["o:draw"], [{ nr: 1, reason: "" }]);
    search.mockResolvedValue([card("Alt"), card("Fremde"), card("Meine")]);
    const result = await adviseCards({ wish: "", reference: node("Alt"), onlyOwned: true }, context({ owned: new Set(["alt", "meine"]) }));
    expect(worker.mock.calls[0][1].reference.name).toBe("Alt");
    expect(result.suggestions.map(item => item.card.name)).toEqual(["Meine"]);
  });
  it("lässt die KI einmal breiter suchen, wenn nichts passt", async () => {
    steps(["o:unsinn"], []);
    search.mockRejectedValue(new Error("Scryfall-Fehler 404."));
    expect((await adviseCards(request, context())).suggestions).toEqual([]);
    expect(worker.mock.calls.map(call => call[1].tried)).toEqual([[], ["o:unsinn"]]);
  });
  it("meldet einen Scryfall-Ausfall, statt „nichts gefunden“ zu behaupten", async () => {
    steps(["o:draw"], []);
    search.mockRejectedValue(new Error("Scryfall konnte nach mehreren Versuchen nicht erreicht werden."));
    await expect(adviseCards(request, context())).rejects.toThrow("Scryfall ist gerade nicht erreichbar");
  });
  it("zeigt die Suchtreffer, wenn die Auswahl der KI ausfällt", async () => {
    worker.mockResolvedValueOnce({ queries: ["o:draw"] }).mockRejectedValueOnce(new Error("Limit"));
    search.mockResolvedValue([card("Eins")]);
    expect(await adviseCards(request, context())).toMatchObject({ ranked: false, suggestions: [{ card: { name: "Eins" }, reason: "" }] });
  });
  it("Farben: Commander vor Deckfarben, farbloser Commander bleibt farblos", () => {
    expect(adviceColors(context().cards, "commander")).toEqual(["B", "G"]);
    expect(adviceColors([node("Boss", { isCommander: true, colorIdentity: [] })], "commander")).toEqual([]);
    expect(adviceColors([node("A"), node("B", { colorIdentity: ["R"] })], "standard")).toEqual(["B", "R"]);
    expect(adviceColors([], "standard")).toBeNull();
  });
});

describe("KI-Beratung in der Simulation", () => {
  const deck = { id: "d", name: "Test", format: "commander", commanderIds: ["Boss"], cards: ["Alt", "Rest"].map(id => ({ id, name: id, count: 1, manaValue: 2, typeLine: "Creature", role: "", reason: "", available: 1 })), sideboard: [], colors: ["B"], createdAt: 0, updatedAt: 0 } as DeckRecord;
  const collection = [card("Boss", { typeLine: "Legendary Creature — Human" }), card("Alt"), card("Rest")];
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
  const start = async () => {
    const { SynergyView } = await import("./ui/SynergyWindow");
    render(<SynergyView uid="u" deck={deck} collection={collection} />);
    click("Simulationsmodus");
  };

  it("fügt nach Beschreibung hinzu; die Vorschläge bleiben für den nächsten Versuch erhalten", async () => {
    steps(["o:draw"], [{ nr: 1, reason: "Zieht bei jedem Tod." }]);
    search.mockResolvedValue([card("Neu")]);
    await start();
    click("KI-Beratung");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Vorschläge suchen" }).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Was soll die Karte können?"), { target: { value: "zieht Karten" } });
    click("Vorschläge suchen");
    const list = await screen.findByRole("list", { name: "Vorschläge" });
    expect(list.textContent).toContain("Zieht bei jedem Tod.");
    expect(list.textContent).toContain("Text Neu");
    fireEvent.click(within(list).getByRole("button"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("+1 / −0 Karten")).toBeTruthy();
    click("KI-Beratung");
    expect(within(screen.getByRole("list", { name: "Vorschläge" })).getByRole<HTMLButtonElement>("button").disabled).toBe(true);
    expect(worker).toHaveBeenCalledTimes(2);
  });
  it("ersetzt eine Karte über das Kartenmenü, auch ohne Beschreibung", async () => {
    steps(["o:draw"], [{ nr: 1, reason: "Ähnlich." }]);
    search.mockResolvedValue([card("Neu")]);
    await start();
    fireEvent.click(document.body);
    const { act } = await import("@testing-library/react");
    act(() => scene.onMenu("alt", 10, 10));
    fireEvent.click(screen.getByRole("menuitem", { name: "KI-Ersatz suchen …" }));
    expect(screen.getByLabelText<HTMLSelectElement>("Karte ersetzen (optional)").value).toBe("alt");
    click("Vorschläge suchen");
    fireEvent.click(within(await screen.findByRole("list", { name: "Vorschläge" })).getByRole("button"));
    expect(screen.getByText("+1 / −1 Karten")).toBeTruthy();
  });
  it("zeigt Fehler des KI-Dienstes im Fenster", async () => {
    worker.mockRejectedValue(new Error("Das KI-Limit ist gerade erreicht."));
    await start();
    click("KI-Beratung");
    fireEvent.change(screen.getByLabelText("Was soll die Karte können?"), { target: { value: "x" } });
    click("Vorschläge suchen");
    expect((await screen.findByRole("alert")).textContent).toContain("KI-Limit");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Vorschläge suchen" }).disabled).toBe(false);
  });
});
