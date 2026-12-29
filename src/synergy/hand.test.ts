import { describe, expect, it } from "vitest";
import { manaLinks } from "./hand";
import { buildSynergyGraph } from "./graph";
import { scoreGraph } from "./score";
import type { SynergyCard } from "./types";

const card = (name: string, typeLine: string, manaCost = "", oracleText = "", extra: Partial<SynergyCard> = {}): SynergyCard => ({
  id: name.toLowerCase(), name, count: 1, typeLine, oracleText, manaCost, cmc: 0, colorIdentity: [], isCommander: false, isBasicLand: typeLine.startsWith("Basic"), isOwned: true, isSimulated: false, gameChanger: false, ...extra
});
const deck = [
  card("Boss", "Legendary Creature", "{R}{G}", "", { isCommander: true, colorIdentity: ["R", "G"] }),
  card("Mountain", "Basic Land — Mountain", "", "({T}: Add {R}.)"),
  card("Forest", "Basic Land — Forest", "", "({T}: Add {G}.)"),
  card("Fabled Passage", "Land", "", "{T}, Sacrifice Fabled Passage: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle."),
  card("Bolt", "Instant", "{R}"),
  card("Elf", "Creature — Elf", "{1}{G}"),
  card("Mox", "Artifact", "{0}")
];
const graph = buildSynergyGraph(deck);
const links = (...hand: string[]) => manaLinks(hand, graph.nodes).map(edge => `${edge.source}>${edge.target}:${edge.weight}`);

describe("Manalinien der gezogenen Hand", () => {
  it("verbindet Länder nur mit Karten, die sie mitbezahlen können", () => {
    expect(links("mountain", "forest", "bolt", "elf", "mox").sort()).toEqual(["forest>elf:2", "mountain>bolt:2", "mountain>elf:0.5"]);
  });
  it("rechnet ein Suchland mit allen Farben des Decks", () => {
    expect(links("fabled passage", "bolt", "elf").sort()).toEqual(["fabled passage>bolt:2", "fabled passage>elf:2"]);
  });
  it("bezieht nur gezogene Karten ein und begründet die Linie", () => {
    expect(links("mountain")).toEqual([]);
    expect(manaLinks(["mountain", "bolt"], graph.nodes)[0].reasons[0].text).toBe("Mountain liefert Rot für Bolt");
  });
  it("verändert weder Graph noch Bewertung", () => {
    const before = scoreGraph(graph).score;
    manaLinks(["mountain", "forest", "bolt", "elf"], graph.nodes);
    expect(graph.edges.some(edge => edge.kind === "mana")).toBe(false);
    expect(scoreGraph(graph).score).toBe(before);
  });
});
