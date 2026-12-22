import type { Connectivity } from "./graph";
import type { SynergyEdge, SynergyGraph, SynergyRole } from "./types";

export type GraphFilter = "all" | "synergies" | "loops" | "conflicts" | "isolated";

export interface ViewState {
  showBasics: boolean;
  filter: GraphFilter;
  colorByRole: boolean;
  /** Nur diese Karte und ihre direkten Nachbarn zeigen. */
  focusId: string | null;
  /** Überfahrene oder angeklickte Karte: Nachbarn hervorheben, Rest abdunkeln. */
  highlightId: string | null;
  hand: string[] | null;
}

export const INITIAL_VIEW: ViewState = { showBasics: false, filter: "all", colorByRole: false, focusId: null, highlightId: null, hand: null };

export const FILTERS: Array<[GraphFilter, string]> = [
  ["all", "Alle"],
  ["synergies", "Nur Synergien"],
  ["loops", "Nur Loops"],
  ["conflicts", "Nur Konflikte"],
  ["isolated", "Nur isolierte Karten"]
];

/** Hebt alles auf, was Karten ausblendet oder abdunkelt; Basisländer und Rollenfarben bleiben, wie sie sind. */
export function clearFilters(view: ViewState): ViewState {
  return { ...view, filter: "all", focusId: null, highlightId: null, hand: null };
}

/** „Alle“ zeigt wirklich alles. Jeder andere Filter löst die Starthand ab, die ihn sonst überdecken würde. */
export function selectFilter(view: ViewState, filter: GraphFilter): ViewState {
  return filter === "all" ? clearFilters(view) : { ...view, filter, highlightId: null, hand: null };
}

/** Beschriftung der aktiven Einschränkungen; leer, wenn die ganze Wolke zu sehen ist. */
export function activeFilters(view: ViewState, nameOf: (id: string) => string | undefined): string[] {
  const focus = view.focusId ? nameOf(view.focusId) : undefined;
  return [
    ...(view.hand ? ["Starthand"] : view.filter === "all" ? [] : [FILTERS.find(([filter]) => filter === view.filter)![1]]),
    ...(focus ? [`Verbindungen von ${focus}`] : [])
  ];
}

export const ROLE_COLORS: Record<SynergyRole, string> = {
  fuel: "#f59e0b", outlet: "#ef4444", payoff: "#22c55e", recursion: "#a855f7", control: "#3b82f6", mana: "#eab98a", other: "#94a3b8"
};
export const ROLE_LABELS: Record<SynergyRole, string> = {
  fuel: "Fuel", outlet: "Outlet", payoff: "Payoff", recursion: "Recursion", control: "Control", mana: "Mana", other: "Sonstige"
};

export type NodeDisplay = "hidden" | "dimmed" | "normal" | "highlighted";
export type EdgeDisplay = "hidden" | "dimmed" | "normal" | "highlighted";

export interface Display {
  nodes: Map<string, NodeDisplay>;
  edges: Map<string, EdgeDisplay>;
}

/** Leitet aus Filter, Fokus, Hand und Hover ab, was sichtbar bzw. hervorgehoben ist. */
export function computeDisplay(graph: SynergyGraph, view: ViewState, connectivity: Map<string, Connectivity>): Display {
  const hand = view.hand ? new Set(view.hand) : null;
  const neighbours = (id: string) => new Set([id, ...graph.edges.flatMap(edge => (edge.source === id ? [edge.target] : edge.target === id ? [edge.source] : []))]);
  const focus = view.focusId ? neighbours(view.focusId) : null;

  const edgeMatches = (edge: SynergyEdge) => {
    if (hand) return hand.has(edge.source) && hand.has(edge.target);
    if (focus && edge.source !== view.focusId && edge.target !== view.focusId) return false;
    switch (view.filter) {
      case "all": return true;
      case "synergies": return edge.kind !== "conflict";
      case "loops": return edge.kind === "loop";
      case "conflicts": return edge.kind === "conflict";
      case "isolated": return false;
    }
  };
  const visibleEdges = graph.edges.filter(edgeMatches);
  const touched = new Set(visibleEdges.flatMap(edge => [edge.source, edge.target]));
  const near = view.highlightId
    ? new Set([view.highlightId, ...visibleEdges.flatMap(edge => (edge.source === view.highlightId ? [edge.target] : edge.target === view.highlightId ? [edge.source] : []))])
    : null;

  const nodes = new Map<string, NodeDisplay>(graph.nodes.map(node => {
    let state: NodeDisplay = "normal";
    if (node.isBasicLand && !view.showBasics && !hand?.has(node.id)) state = "hidden";
    else if (hand) state = hand.has(node.id) ? "highlighted" : "dimmed";
    else if (focus && !focus.has(node.id)) state = "hidden";
    else if ((view.filter === "loops" || view.filter === "conflicts") && !touched.has(node.id)) state = "dimmed";
    else if (view.filter === "isolated") state = ["isolated", "weak"].includes(connectivity.get(node.id) ?? "") ? "highlighted" : "dimmed";
    if (near && state !== "hidden") state = near.has(node.id) ? "highlighted" : "dimmed";
    return [node.id, state];
  }));

  const shown = new Set(visibleEdges.map(edge => edge.id));
  const edges = new Map<string, EdgeDisplay>(graph.edges.map(edge => {
    if (!shown.has(edge.id) || nodes.get(edge.source) === "hidden" || nodes.get(edge.target) === "hidden") return [edge.id, "hidden"];
    if (view.highlightId) return [edge.id, edge.source === view.highlightId || edge.target === view.highlightId ? "highlighted" : "dimmed"];
    return [edge.id, hand || focus ? "highlighted" : "normal"];
  }));
  return { nodes, edges };
}

/** Die am stärksten vernetzten Karten rücken neben dem Kommandanten nach innen und werden größer. */
export function keyCardIds(graph: SynergyGraph, count = 3): Set<string> {
  const weight = new Map<string, number>();
  for (const edge of graph.edges) {
    if (edge.kind === "conflict") continue;
    for (const id of [edge.source, edge.target]) weight.set(id, (weight.get(id) ?? 0) + edge.weight);
  }
  return new Set(
    graph.nodes
      .filter(node => !node.isCommander && !node.isBasicLand && (weight.get(node.id) ?? 0) >= 6)
      .sort((a, b) => weight.get(b.id)! - weight.get(a.id)! || (a.id < b.id ? -1 : 1))
      .slice(0, count)
      .map(node => node.id)
  );
}
