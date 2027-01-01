import type { SimResult } from "../../worker/game/src/simulate.js";

/** Anteil mit 95-%-Schwankungsbereich (Wilson), alles in 0..1. */
export type Rate = { value: number; low: number; high: number };

const Z = 1.96;
/** Siegquote, die bei vier gleich starken Decks zu erwarten wäre. */
export const FAIR_SHARE = 0.25;
/** So viele Partien mit und ohne eine Karte braucht es, damit ihr Einfluss gezeigt wird. */
export const MIN_SIDE = 30;
const SEEN_ROUND = 6;

export function rate(hits: number, total: number): Rate {
  if (total === 0) return { value: 0, low: 0, high: 1 };
  const p = hits / total;
  const base = 1 + (Z * Z) / total;
  const middle = (p + (Z * Z) / (2 * total)) / base;
  const spread = (Z * Math.sqrt((p * (1 - p)) / total + (Z * Z) / (4 * total * total))) / base;
  return { value: p, low: Math.max(0, middle - spread), high: Math.min(1, middle + spread) };
}

export type CardImpact = {
  name: string;
  /** Partien, in denen die Karte bis Runde 6 auf der Hand war, und die übrigen. */
  seen: number;
  unseen: number;
  /** Siegquote mit der Karte minus Siegquote ohne sie. */
  delta: number;
  /** Halbe Breite des 95-%-Bereichs von `delta`. */
  margin: number;
};

export type DeckReport = {
  games: number;
  wins: number;
  draws: number;
  failed: number;
  winRate: Rate;
  /** Durchschnittliche Runde der gewonnenen Partien; `null` ohne Siege. */
  winRound: number | null;
  reasons: { label: string; count: number }[];
  losses: { label: string; count: number }[];
  /** Durchschnittliche Länder im Spiel zu Beginn der Runden 2, 3, 4 … */
  lands: number[];
  impact: CardImpact[];
};

/** Fasst die Gründe des Spielkerns („0 Lebenspunkte“, „21 Kommandantenschaden“ …) zusammen. */
function reasonLabel(reason: string): string {
  if (/gewinnt/i.test(reason)) return "Siegtext einer Karte";
  if (/Kommandant/i.test(reason)) return "Kommandantenschaden";
  if (/Gift/i.test(reason)) return "Gift";
  if (/Bibliothek|ziehen/i.test(reason)) return "Leere Bibliothek";
  if (/Leben/i.test(reason)) return "Lebenspunkte auf 0";
  return reason || "Anderer Weg";
}

function count(labels: string[]): { label: string; count: number }[] {
  const map = new Map<string, number>();
  for (const label of labels) map.set(label, (map.get(label) ?? 0) + 1);
  return [...map].map(([label, n]) => ({ label, count: n })).sort((a, b) => b.count - a.count);
}

/** Einfluss jeder Karte: nur Partien, die Runde 6 erreichten, sonst verzerrt die Spiellänge das Bild. */
export function cardImpact(results: SimResult[], names: string[]): CardImpact[] {
  const long = results.filter(result => !result.error && result.rounds >= SEEN_ROUND);
  const sets = long.map(result => new Set(result.seen));
  return [...new Set(names)].flatMap(name => {
    let seen = 0;
    let seenWins = 0;
    let unseen = 0;
    let unseenWins = 0;
    long.forEach((result, index) => {
      if (sets[index].has(name)) {
        seen += 1;
        seenWins += Number(result.won);
      } else {
        unseen += 1;
        unseenWins += Number(result.won);
      }
    });
    if (seen < MIN_SIDE || unseen < MIN_SIDE) return [];
    const a = seenWins / seen;
    const b = unseenWins / unseen;
    return [{ name, seen, unseen, delta: a - b, margin: Z * Math.sqrt((a * (1 - a)) / seen + (b * (1 - b)) / unseen) }];
  }).sort((a, b) => b.delta - a.delta);
}

export function summarize(results: SimResult[], names: string[] = []): DeckReport {
  const games = results.filter(result => !result.error);
  const won = games.filter(result => result.won);
  const lands: number[] = [];
  for (let i = 0; i < 8; i += 1) {
    const values = games.map(result => result.lands[i]).filter(value => value !== undefined);
    if (values.length < Math.max(5, games.length / 4)) break; // zu wenige Partien sind noch dabei
    lands.push(values.reduce((sum, value) => sum + value, 0) / values.length);
  }
  return {
    games: games.length,
    wins: won.length,
    draws: games.filter(result => result.draw).length,
    failed: results.length - games.length,
    winRate: rate(won.length, games.length),
    winRound: won.length === 0 ? null : won.reduce((sum, result) => sum + result.rounds, 0) / won.length,
    reasons: count(won.map(result => reasonLabel(result.reason))),
    losses: count(games.filter(result => !result.won && !result.draw).map(result => reasonLabel(result.reason))),
    lands,
    impact: cardImpact(results, names)
  };
}

export type Comparison = {
  games: number;
  /** Siegquote B minus Siegquote A. */
  delta: number;
  margin: number;
  /** Partien mit verschiedenem Ausgang. */
  onlyA: number;
  onlyB: number;
  clear: boolean;
};

/** Vergleicht zwei Versionen Partie für Partie (gleiche Startzahl = gleiche Gegner, Plätze und Mischung). */
export function compare(a: Map<number, SimResult>, b: Map<number, SimResult>): Comparison {
  const diffs: number[] = [];
  let onlyA = 0;
  let onlyB = 0;
  for (const [seed, first] of a) {
    const second = b.get(seed);
    if (!second || first.error || second.error) continue;
    diffs.push(Number(second.won) - Number(first.won));
    if (first.won && !second.won) onlyA += 1;
    if (second.won && !first.won) onlyB += 1;
  }
  const n = diffs.length;
  const delta = n === 0 ? 0 : diffs.reduce((sum, value) => sum + value, 0) / n;
  const variance = n < 2 ? 0 : diffs.reduce((sum, value) => sum + (value - delta) ** 2, 0) / (n - 1);
  const margin = n < 2 ? 1 : Z * Math.sqrt(variance / n);
  return { games: n, delta, margin, onlyA, onlyB, clear: n >= 50 && Math.abs(delta) > margin };
}
