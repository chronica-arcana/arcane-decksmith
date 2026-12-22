import { describe, expect, it } from "vitest";
import type { SynergyEdge, SynergyGraph, SynergyNode } from "./types";
import { activeFilters, computeDisplay, FILTERS, INITIAL_VIEW, keyCardIds, selectFilter, type ViewState } from "./view";

const node = (id: string, extra: Partial<SynergyNode> = {}): SynergyNode => ({
  id, name: id, count: 1, typeLine: "Creature", oracleText: "", manaCost: "", cmc: 1, colorIdentity: [],
  isCommander: false, isBasicLand: false, isOwned: true, isSimulated: false, gameChanger: false, role: "other", tags: [], ...extra
});
const edge = (source: string, target: string, kind: SynergyEdge["kind"], weight = 1): SynergyEdge => ({ id: `${source}~${target}`, source, target, kind, weight, reasons: [] });
const graph: SynergyGraph = {
  nodes: [node("a"), node("b"), node("c"), node("d"), node("x"), node("wald", { isBasicLand: true })],
  edges: [edge("a", "b", "synergy", 6), edge("b", "c", "loop", 5), edge("c", "d", "conflict")],
  combos: []
};
const connectivity = new Map([["a", "connected"], ["b", "connected"], ["c", "connected"], ["d", "isolated"], ["x", "isolated"], ["wald", "basic"]] as const);
const show = (view: Partial<typeof INITIAL_VIEW>) => computeDisplay(graph, { ...INITIAL_VIEW, ...view }, new Map(connectivity));

describe("Ansicht der Beziehungswolke", () => {
  it("blendet Basis-Länder standardmäßig aus", () => {
    expect(show({}).nodes.get("wald")).toBe("hidden");
    expect(show({ showBasics: true }).nodes.get("wald")).toBe("normal");
  });
  it("filtert Kanten nach Art", () => {
    const visible = (filter: typeof INITIAL_VIEW.filter) => [...show({ filter }).edges].filter(([, state]) => state !== "hidden").map(([id]) => id);
    expect(visible("all")).toHaveLength(3);
    expect(visible("synergies")).toEqual(["a~b", "b~c"]);
    expect(visible("loops")).toEqual(["b~c"]);
    expect(visible("conflicts")).toEqual(["c~d"]);
    expect(visible("isolated")).toEqual([]);
    expect(show({ filter: "isolated" }).nodes.get("x")).toBe("highlighted");
  });
  it("hebt Nachbarn hervor und dunkelt den Rest ab", () => {
    const { nodes, edges } = show({ highlightId: "a" });
    expect([nodes.get("b"), nodes.get("c")]).toEqual(["highlighted", "dimmed"]);
    expect([edges.get("a~b"), edges.get("b~c")]).toEqual(["highlighted", "dimmed"]);
  });
  it("isoliert die direkten Verbindungen einer Karte", () => {
    const { nodes, edges } = show({ focusId: "a" });
    expect([nodes.get("b"), nodes.get("c"), edges.get("b~c")]).toEqual(["normal", "hidden", "hidden"]);
  });
  it("zeigt bei einer Starthand nur deren Verbindungen", () => {
    const { nodes, edges } = show({ hand: ["b", "c", "wald"] });
    expect([nodes.get("wald"), nodes.get("a")]).toEqual(["highlighted", "dimmed"]);
    expect([edges.get("b~c"), edges.get("a~b")]).toEqual(["highlighted", "hidden"]);
  });
  it("bestimmt Schlüsselkarten nach Verbindungsstärke", () => {
    expect([...keyCardIds(graph, 1)]).toEqual(["b"]);
  });
  it("„Alle“ hebt Filter, Fokus, Auswahl und Starthand vollständig auf", () => {
    const full = show({ showBasics: true });
    for (const [filter] of FILTERS) {
      const restricted: ViewState = { showBasics: true, colorByRole: true, filter, focusId: "a", highlightId: "b", hand: ["c"] };
      const reset = selectFilter(restricted, "all");
      expect(computeDisplay(graph, reset, new Map(connectivity))).toEqual(full);
      expect(reset).toMatchObject({ showBasics: true, colorByRole: true });
    }
  });
  it("ein neuer Filter löst die Starthand ab, die ihn sonst überdecken würde", () => {
    const next = selectFilter({ ...INITIAL_VIEW, hand: ["a", "b"], focusId: "c" }, "loops");
    expect(next).toMatchObject({ filter: "loops", hand: null, focusId: "c" });
    expect(show(next).edges.get("b~c")).toBe("highlighted");
  });
  it("benennt aktive Einschränkungen", () => {
    const names = (view: Partial<ViewState>) => activeFilters({ ...INITIAL_VIEW, ...view }, id => (id === "weg" ? undefined : id.toUpperCase()));
    expect(names({})).toEqual([]);
    expect(names({ showBasics: true, colorByRole: true, focusId: "weg" })).toEqual([]);
    expect(names({ filter: "loops", focusId: "a" })).toEqual(["Nur Loops", "Verbindungen von A"]);
    expect(names({ filter: "loops", hand: ["a"] })).toEqual(["Starthand"]);
  });
});
