import { expect, it } from "vitest";
import { groupCards, limitGroups, sortCards } from "./collectionView";
import type { CardRecord } from "./types";

const card = (name: string, manaValue: number, colors: string[], priceEur?: number) => ({ id: name, name, set: "x", manaValue, colors, count: 1, foil: false, priceEur }) as CardRecord;
const cards = [card("Zeta", 1, ["G", "W"], 5), card("Alpha", 10, []), card("Mitte", 2, ["R"], 9)];
const names = (list: CardRecord[]) => list.map(item => item.name);

it("sortiert nach Name, Mana Value und Wert", () => {
  expect(names(sortCards(cards, "name"))).toEqual(["Alpha", "Mitte", "Zeta"]);
  expect(names(sortCards(cards, "mv"))).toEqual(["Zeta", "Mitte", "Alpha"]);
  expect(names(sortCards(cards, "value"))).toEqual(["Mitte", "Zeta", "Alpha"]);
});

it("gruppiert in fester Reihenfolge und begrenzt über Gruppen hinweg", () => {
  expect(groupCards(cards, "color").map(([name]) => name)).toEqual(["Farblos", "Rot", "Weiß / Grün"]);
  const groups = groupCards(cards, "manaValue");
  expect(groups.map(([name]) => name)).toEqual(["MV 1", "MV 2", "MV 10"]);
  expect(limitGroups(groups, 2).map(([name]) => name)).toEqual(["MV 1", "MV 2"]);
  expect(limitGroups([["A", cards]], 2)[0][1]).toHaveLength(2);
});
