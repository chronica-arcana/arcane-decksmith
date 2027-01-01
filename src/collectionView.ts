import { TYPE_ORDER, primaryTypeGroup } from "./cardFilters";
import { finishCountsFor } from "./collectionState";
import type { CardRecord, GroupBy } from "./types";

/** Sortieren und Gruppieren von Sammlungskarten, gemeinsam für Sammlung und Marktplatz. */

export type CollectionSort = "name" | "mv" | "count" | "value";
export type CardGroup = [string, CardRecord[]];

export const COLOR_NAMES: Record<string, string> = {
  W: "Weiß",
  U: "Blau",
  B: "Schwarz",
  R: "Rot",
  G: "Grün"
};

const COLOR_ORDER = ["W", "U", "B", "R", "G"];

export function highestOwnedUnitValue(card: CardRecord): number | undefined {
  const counts = finishCountsFor(card);
  const prices: number[] = [];
  if (counts.nonfoil > 0 && card.priceEur !== undefined) prices.push(card.priceEur);
  if (counts.foil > 0 && card.priceEurFoil !== undefined) prices.push(card.priceEurFoil);
  return prices.length > 0 ? Math.max(...prices) : undefined;
}

function colorGroupName(colors: string[]): string {
  if (!colors.length) return "Farblos";
  return COLOR_ORDER.filter(color => colors.includes(color)).map(color => COLOR_NAMES[color]).join(" / ");
}

function compareGroupNames(a: string, b: string, group: GroupBy): number {
  if (group === "manaValue") return Number(a.replace("MV ", "")) - Number(b.replace("MV ", ""));

  if (group === "type") return TYPE_ORDER.indexOf(a) - TYPE_ORDER.indexOf(b);

  if (group === "color") {
    if (a === "Farblos" && b !== "Farblos") return -1;
    if (b === "Farblos" && a !== "Farblos") return 1;
    const colors = a.split(" / ").length - b.split(" / ").length;
    if (colors !== 0) return colors;
  }

  return a.localeCompare(b, "de", { numeric: true, sensitivity: "base" });
}

export function sortCards(cards: CardRecord[], sort: CollectionSort): CardRecord[] {
  return [...cards].sort((a, b) => {
    const order =
      sort === "mv"
        ? a.manaValue - b.manaValue
        : sort === "count"
          ? b.count - a.count
          : sort === "value"
            ? (highestOwnedUnitValue(b) ?? -1) - (highestOwnedUnitValue(a) ?? -1)
            : 0;
    return order || a.name.localeCompare(b.name, "de", { sensitivity: "base" });
  });
}

export function groupCards(cards: CardRecord[], group: GroupBy): CardGroup[] {
  if (group === "none") return [["Alle Karten", cards]];

  const grouped = new Map<string, CardRecord[]>();
  for (const card of cards) {
    const key =
      group === "color"
        ? colorGroupName(card.colors)
        : group === "type"
          ? primaryTypeGroup(card.typeLine)
          : group === "set"
            ? card.setName ?? card.set.toUpperCase()
            : `MV ${card.manaValue}`;
    const list = grouped.get(key);
    if (list) list.push(card);
    else grouped.set(key, [card]);
  }
  return [...grouped].sort(([a], [b]) => compareGroupNames(a, b, group));
}

/** Nur die ersten `limit` Karten über alle Gruppen hinweg; leere Gruppen entfallen. */
export function limitGroups(groups: CardGroup[], limit: number): CardGroup[] {
  const shown: CardGroup[] = [];
  let left = limit;
  for (const [name, cards] of groups) {
    if (left <= 0) break;
    shown.push([name, cards.slice(0, left)]);
    left -= cards.length;
  }
  return shown;
}
