import type { SynergyGraph } from "./types";

export interface ScoreBreakdown {
  /** Endwert 0–100, gerundet. */
  score: number;
  /** Anteil der Karten mit mindestens einer positiven Verbindung (0–1). */
  connected: number;
  /** Sättigung der gewichteten Verbindungen je Karte (0–1). */
  density: number;
  /** Anteil der Karten in mindestens einer geschlossenen Dreierkette A–B–C–A (0–1). */
  chains: number;
  isolatedPenalty: number;
  conflictPenalty: number;
  isolatedCount: number;
}

/**
 * Score = 50 · Vernetzung + 25 · Dichte + 25 · geschlossene Ketten − isolierte Karten − Konflikte.
 * 100 heißt also: alles verbunden, dicht, jede Karte Teil einer Kette und keine Reibung.
 */
export const SCORE_WEIGHTS = { connected: 50, density: 25, chains: 25, isolatedMax: 15, conflictMax: 15 };
/** Kantengewicht je Karte, ab dem ihre Dichte als voll gilt (etwa fünf normale Synergien). */
const FULL_DENSITY = 6;
/** Abzug je Konflikt-Gewicht. */
const CONFLICT_FACTOR = 0.75;

export function scoreGraph(graph: SynergyGraph): ScoreBreakdown {
  const nodes = graph.nodes.filter(node => !node.isBasicLand);
  const empty = { score: 0, connected: 0, density: 0, chains: 0, isolatedPenalty: 0, conflictPenalty: 0, isolatedCount: 0 };
  if (nodes.length === 0) return empty;

  const neighbours = new Map(nodes.map(node => [node.id, new Set<string>()]));
  const weight = new Map(nodes.map(node => [node.id, 0]));
  let conflicts = 0;
  for (const edge of graph.edges) {
    if (edge.kind === "conflict") {
      conflicts += edge.weight;
      continue;
    }
    neighbours.get(edge.source)?.add(edge.target);
    neighbours.get(edge.target)?.add(edge.source);
    for (const id of [edge.source, edge.target]) weight.set(id, (weight.get(id) ?? 0) + edge.weight);
  }

  const inChain = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.kind === "conflict") continue;
    const other = neighbours.get(edge.target)!;
    for (const id of neighbours.get(edge.source)!) {
      if (other.has(id)) for (const member of [id, edge.source, edge.target]) inChain.add(member);
    }
  }

  const isolatedCount = nodes.filter(node => neighbours.get(node.id)!.size === 0).length;
  const connected = 1 - isolatedCount / nodes.length;
  const density = nodes.reduce((sum, node) => sum + Math.min(1, weight.get(node.id)! / FULL_DENSITY), 0) / nodes.length;
  const chains = inChain.size / nodes.length;
  const isolatedPenalty = (isolatedCount / nodes.length) * SCORE_WEIGHTS.isolatedMax;
  const conflictPenalty = Math.min(SCORE_WEIGHTS.conflictMax, conflicts * CONFLICT_FACTOR);
  const raw = connected * SCORE_WEIGHTS.connected + density * SCORE_WEIGHTS.density + chains * SCORE_WEIGHTS.chains - isolatedPenalty - conflictPenalty;
  return { score: Math.round(Math.max(0, Math.min(100, raw))), connected, density, chains, isolatedPenalty, conflictPenalty, isolatedCount };
}

export type ScoreBand = "low" | "mid" | "high";

export function scoreBand(score: number): ScoreBand {
  return score < 30 ? "low" : score < 70 ? "mid" : "high";
}

/** Rot unter 30, Orange→Gelb von 30 bis 69, Grün ab 70. */
export function scoreColor(score: number): string {
  const band = scoreBand(score);
  if (band === "low") return "#ff5a5a";
  if (band === "high") return "#4ade80";
  return `hsl(${Math.round(24 + ((score - 30) / 39) * 28)} 95% 58%)`;
}
