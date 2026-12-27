import type { SynergyNode } from "./types";

/**
 * Grundversorgung: Entfernung, Kartenziehen, Mana und Schutz braucht fast jedes Deck. Ohne Beitrag
 * zum Deckplan sind solche Karten kein Fehler und bleiben bis zu einem Richtwert neutral.
 */
export interface SupplyGroup {
  id: "interaction" | "draw" | "mana" | "protection";
  label: string;
  /** Exemplare im Deck, auch solche, die zum Plan beitragen. */
  count: number;
  /** Richtwert für diese Deckgröße. */
  target: number;
}

/** Richtwerte je 100 Karten; die Reihenfolge entscheidet bei Karten mit mehreren Aufgaben. */
const GROUPS: Array<{ id: SupplyGroup["id"]; label: string; per100: number; tags: string[] }> = [
  { id: "interaction", label: "Entfernung, Konter, Boardwipes", per100: 14, tags: ["removal", "boardwipe", "opp_sac"] },
  { id: "mana", label: "Mana", per100: 14, tags: ["ramp", "land_ramp", "landcycling"] },
  { id: "draw", label: "Karten ziehen und suchen", per100: 12, tags: ["draw", "tutor"] },
  { id: "protection", label: "Schutz und Verteidigung", per100: 6, tags: ["protection", "mass_protection", "pillow"] }
];

/**
 * Verteilt die Karten auf die Aufgaben. `engaged` sind Karten, die zum Deckplan beitragen: Sie zählen
 * im Score normal mit. Alle übrige Grundversorgung ist bis zum Richtwert neutral.
 */
export function basicSupply(nodes: SynergyNode[], engaged: Set<string>): { neutral: Set<string>; groups: SupplyGroup[] } {
  const size = nodes.reduce((sum, node) => sum + node.count, 0);
  const neutral = new Set<string>();
  const groups = GROUPS.map(({ id, label, per100 }) => ({ id, label, count: 0, target: Math.max(1, Math.round((per100 * size) / 100)) }));
  const used = groups.map(() => 0);
  // Feste Reihenfolge, damit das Ergebnis nicht von der Kartenreihenfolge abhängt
  for (const node of [...nodes].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (node.isBasicLand) continue;
    if (/\bLand\b/.test(node.typeLine)) {
      if (!engaged.has(node.id)) neutral.add(node.id);
      continue;
    }
    const index = GROUPS.findIndex(group => group.tags.some(tag => node.tags.includes(tag)));
    if (index < 0) continue;
    groups[index].count += node.count;
    if (node.isCommander || engaged.has(node.id) || used[index] + node.count > groups[index].target) continue;
    used[index] += node.count;
    neutral.add(node.id);
  }
  return { neutral, groups };
}
