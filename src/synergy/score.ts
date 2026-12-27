import { THEMES, themeOf, type Theme } from "./rules";
import type { SynergyGraph, SynergyNode } from "./types";
import { basicSupply, type SupplyGroup } from "./utility";

/** Erhöhen, sobald Punkte nicht mehr mit gespeicherten Ständen vergleichbar sind. */
export const SCORE_VERSION = 2;

/** Ein Thema des Decks mit allen beteiligten Karten. */
export interface PlanTheme {
  id: string;
  label: string;
  cards: string[];
  /** Karten, die auslösen oder liefern, und Karten, die das belohnen; manche tun beides. */
  sources: number;
  payoffs: number;
  /** Anteil der gewerteten Karten (0–1). */
  share: number;
  /** Wie weit der Anteil über zufällig gemischten Karten liegt (0 = wie Zufall, 1 = alle Karten). */
  excess: number;
  /** Verhältnis von Auslösern zu Belohnungen (0–1, 1 = von beidem genug). */
  balance: number;
}

export interface ScoreBreakdown {
  /** Endwert 0–100, gerundet. */
  score: number;
  /** Die höchstens zwei stärksten Themen. */
  plan: PlanTheme[];
  /** Stärke des Deckplans (0–1). */
  strength: number;
  /** Anteil der gewerteten Karten mit konkreter Verbindung zum Plan oder Kommandanten (0–1). */
  embedded: number;
  /** Ausgewogenheit von Auslösern und Belohnungen im Plan (0–1). */
  interplay: number;
  conflictPenalty: number;
  /** Grundversorgung je Gruppe mit Richtwert. */
  supply: SupplyGroup[];
  /** Gewertete Karten ohne konkrete Verbindung zum Plan, Namen alphabetisch. */
  outside: string[];
  /** Wichtigster Ansatz zur Verbesserung; leer, wenn nichts auffällt. */
  hint: string;
}

/** Score = 55 · Deckplan + 25 · Einbindung + 20 · Zusammenspiel − Konflikte. */
export const SCORE_WEIGHTS = { plan: 55, embedded: 25, interplay: 20, conflictMax: 15 };
/** Abzug je Konflikt-Gewicht. */
const CONFLICT_FACTOR = 0.75;
/** Das zweite Thema ergänzt den Plan, ist aber keine Bedingung: Ein reines Stammesdeck darf hoch punkten. */
const SECOND_THEME = 0.5;
/** Gewichtete Stärke beider Themen, ab der der Plan als voll gilt. */
const FULL_PLAN = 1.4;
/** Über 1: Ein halber Plan bringt weniger als die halben Punkte, damit abgestimmte Decks sich deutlich absetzen. */
const PLAN_CURVE = 1.5;
/** Ab diesem Anteil gemeinsamer Karten gilt ein zweites Thema als dasselbe wie das erste. */
const OVERLAP = 0.8;
/** Ab diesem Anteil der selteneren Seite (Auslöser oder Belohnung) gilt ein Thema als ausgewogen. */
const FULL_BALANCE = 0.25;
/** Kleinere Punktverluste sind keinen Hinweis wert. */
const HINT_FROM = 3;

/**
 * Anteil der Karten, der in zufällig gemischten Decks auf ein Thema entfällt. Gemessen mit
 * `tools/synergy-benchmark.mjs`; nach Änderungen an Tags oder Regeln neu bestimmen.
 */
const RANDOM_SHARE: Record<Theme | "tribe", number> = {
  graveyard: 0.28, creatures: 0.21, enchantments: 0.05, artifacts: 0.21, sacrifice: 0.31, counters: 0.11, equipment: 0.03, landfall: 0.03, spells: 0.23,
  tokens: 0.23, tribe: 0.1, etb: 0.12, power: 0.17, life: 0.05, cycling: 0, combat: 0.13, energy: 0, draw: 0.06, historic: 0.09, poison: 0.01,
  abilities: 0.02, discard: 0.01, exile: 0, defender: 0, mutate: 0
};

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const themeLabel = (id: string) => (id.startsWith("tribe:") ? `Kreaturentyp ${id[6].toUpperCase()}${id.slice(7)}` : THEMES[id as Theme]);

/** Gewicht eines Themas. Hängt es an einer einzigen Belohnung („whenever you cast a creature spell“), zählt es nur gut halb. */
const rank = (theme: PlanTheme) => theme.excess * (0.5 + 0.5 * theme.balance);

/** Alle Themen des Decks, stärkstes zuerst. */
export function deckThemes(graph: SynergyGraph, counted: SynergyNode[]): PlanTheme[] {
  const ids = new Set(counted.map(node => node.id));
  const themes = new Map<string, { sources: Set<string>; payoffs: Set<string> }>();
  for (const edge of graph.edges) {
    if (edge.kind === "conflict" || !ids.has(edge.source) || !ids.has(edge.target)) continue;
    for (const { ruleId, from } of edge.reasons) {
      const id = themeOf(ruleId);
      if (!id || !from) continue;
      const sides = themes.get(id) ?? { sources: new Set<string>(), payoffs: new Set<string>() };
      themes.set(id, sides);
      sides.sources.add(from);
      sides.payoffs.add(from === edge.source ? edge.target : edge.source);
    }
  }
  return [...themes].map(([id, { sources, payoffs }]) => {
    const cards = [...new Set([...sources, ...payoffs])].sort();
    const share = cards.length / counted.length;
    const noise = RANDOM_SHARE[id.startsWith("tribe:") ? "tribe" : (id as Theme)];
    return {
      id,
      label: themeLabel(id),
      cards,
      sources: sources.size,
      payoffs: payoffs.size,
      share,
      excess: Math.max(0, (share - noise) / (1 - noise)),
      balance: clamp(Math.min(sources.size, payoffs.size) / cards.length / FULL_BALANCE)
    };
  }).sort((a, b) => rank(b) - rank(a) || b.share - a.share || (a.id < b.id ? -1 : 1));
}

export interface DeckPlan {
  plan: PlanTheme[];
  /** Karten, die in den Score eingehen: alles außer Basisländern und neutraler Grundversorgung. */
  counted: SynergyNode[];
  neutral: Set<string>;
  supply: SupplyGroup[];
  /** Gehört zum Plan, unterstützt den Kommandanten konkret oder ist Teil einer bekannten Kombo. */
  engaged: Set<string>;
}

/** Ermittelt den Deckplan und welche Grundversorgung daran nicht beteiligt und deshalb neutral ist. */
export function deckPlan(graph: SynergyGraph): DeckPlan {
  const { nodes } = graph;
  const commanders = new Set(nodes.filter(node => node.isCommander).map(node => node.id));
  const direct = new Set(commanders);
  const concrete = new Set(commanders);
  for (const edge of graph.edges) {
    if (edge.kind === "conflict" || (edge.kind === "synergy" && !edge.reasons.some(reason => themeOf(reason.ruleId)))) continue;
    concrete.add(edge.source).add(edge.target);
    if (edge.kind === "loop" || commanders.has(edge.source) || commanders.has(edge.target)) direct.add(edge.source).add(edge.target);
  }
  const countedWithout = (neutral: Set<string>) => nodes.filter(node => !node.isBasicLand && !neutral.has(node.id));

  // Erst alle Themen suchen, dann neutral stellen, was zu den gewählten nichts beiträgt
  const [first, ...others] = deckThemes(graph, countedWithout(basicSupply(nodes, concrete).neutral)).filter(theme => theme.excess > 0);
  // Ein zweites Thema aus denselben Karten (Artefakte und historisch) ist kein zusätzlicher Plan
  const second = others.find(theme => theme.cards.filter(id => first.cards.includes(id)).length < OVERLAP * theme.cards.length);
  const chosen = [first, second].filter(theme => theme !== undefined);
  const engaged = new Set([...direct, ...chosen.flatMap(theme => theme.cards)]);
  const { neutral, groups } = basicSupply(nodes, engaged);
  const counted = countedWithout(neutral);
  const plan = deckThemes(graph, counted).filter(theme => chosen.some(item => item.id === theme.id));
  return { plan, counted, neutral, supply: groups, engaged };
}

export function scoreGraph(graph: SynergyGraph): ScoreBreakdown {
  const { plan, counted, supply, engaged } = deckPlan(graph);
  const conflictPenalty = Math.min(SCORE_WEIGHTS.conflictMax, CONFLICT_FACTOR * graph.edges.reduce((sum, edge) => sum + (edge.kind === "conflict" ? edge.weight : 0), 0));
  const result = { score: 0, plan: [], strength: 0, embedded: 0, interplay: 0, conflictPenalty, supply, outside: [], hint: "" };
  if (counted.length === 0) return result;

  const total = plan.reduce((sum, theme) => sum + rank(theme), 0);
  const strength = clamp(plan.reduce((sum, theme, index) => sum + rank(theme) * (index === 0 ? 1 : SECOND_THEME), 0) / FULL_PLAN) ** PLAN_CURVE;
  const interplay = total === 0 ? 0 : plan.reduce((sum, theme) => sum + theme.balance * rank(theme), 0) / total;

  const outside = counted.filter(node => !engaged.has(node.id));
  const embedded = 1 - outside.length / counted.length;

  const raw = strength * SCORE_WEIGHTS.plan + embedded * SCORE_WEIGHTS.embedded + interplay * SCORE_WEIGHTS.interplay - conflictPenalty;
  return {
    ...result,
    score: Math.round(Math.max(0, Math.min(100, raw))),
    plan,
    strength,
    embedded,
    interplay,
    outside: outside.map(node => node.name).sort((a, b) => a.localeCompare(b, "de")),
    hint: weakestPoint({ plan, embedded, interplay, conflictPenalty, supply, outside: outside.length, size: graph.nodes.reduce((sum, node) => sum + node.count, 0) })
  };
}

/** Benennt, was am meisten Punkte kostet; erst danach Lücken in der Grundversorgung. */
function weakestPoint(input: Pick<ScoreBreakdown, "plan" | "embedded" | "interplay" | "conflictPenalty" | "supply"> & { outside: number; size: number }): string {
  const { plan, supply } = input;
  if (plan.length === 0) return "Kein klarer Deckplan erkannt: Kein Thema verbindet mehr Karten als in einem zufälligen Deck.";
  const thin = [...plan].sort((a, b) => a.balance - b.balance)[0];
  const candidates: Array<[lost: number, text: string]> = [
    [(1 - input.interplay) * SCORE_WEIGHTS.interplay, thin.payoffs < thin.sources
      ? `${thin.label}: Auf ${thin.sources} Auslöser ${thin.payoffs === 1 ? "kommt nur 1 Belohnung" : `kommen nur ${thin.payoffs} Belohnungen`}.`
      : `${thin.label}: Auf ${thin.payoffs} Belohnungen ${thin.sources === 1 ? "kommt" : "kommen"} nur ${thin.sources} Auslöser.`],
    [(1 - input.embedded) * SCORE_WEIGHTS.embedded, input.outside === 1 ? "1 Karte trägt nichts zum Plan bei." : `${input.outside} Karten tragen nichts zum Plan bei.`],
    [input.conflictPenalty, "Karten behindern sich gegenseitig (Filter „Nur Konflikte“)."]
  ];
  const [lost, text] = candidates.sort((a, b) => b[0] - a[0])[0];
  if (lost >= HINT_FROM) return text;
  const short = input.size >= 60 ? supply.filter(group => group.count < group.target * 0.6) : [];
  return short.length > 0 ? `Wenig Grundversorgung: ${short.map(group => `${group.label} ${group.count} von ${group.target}`).join(", ")}.` : "";
}

export type Connectivity = "isolated" | "weak" | "neutral" | "connected" | "basic";

/** `isolated`: keine positive Verbindung; `weak`: nur eine einzige lose; `neutral`: Grundversorgung abseits des Plans. */
export function connectivityOf(graph: SynergyGraph): Map<string, Connectivity> {
  const { neutral } = deckPlan(graph);
  const stats = new Map(graph.nodes.map(node => [node.id, { partners: 0, weight: 0 }]));
  for (const edge of graph.edges) {
    if (edge.kind === "conflict") continue;
    for (const id of [edge.source, edge.target]) {
      const entry = stats.get(id)!;
      entry.partners += 1;
      entry.weight += edge.weight;
    }
  }
  return new Map(graph.nodes.map(node => {
    const { partners, weight } = stats.get(node.id)!;
    return [node.id, node.isBasicLand ? "basic" : neutral.has(node.id) ? "neutral" : partners === 0 ? "isolated" : partners === 1 && weight < 1.5 ? "weak" : "connected"];
  }));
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
