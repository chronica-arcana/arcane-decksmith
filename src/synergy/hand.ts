import { COLOR_NAMES, COLORLESS, identityOf, manaProfile, type CardProfile } from "./manaProfile";
import type { SynergyCard, SynergyEdge, SynergyNode } from "./types";

/** Zieht zufällig `size` Karten aus der Bibliothek (ohne Kommandanten). Ergebnis: Karten-IDs, ggf. mehrfach. */
export function drawHand(cards: SynergyCard[], size = 7, random: () => number = Math.random): string[] {
  const library = cards.filter(card => !card.isCommander).flatMap(card => Array.from({ length: card.count }, () => card.id));
  // Fisher-Yates, nur so weit wie nötig
  const count = Math.min(size, library.length);
  for (let i = 0; i < count; i += 1) {
    const j = i + Math.floor(random() * (library.length - i));
    [library[i], library[j]] = [library[j], library[i]];
  }
  return library.slice(0, count);
}

/** Farben, die ein Land liefern kann; ein Fetchland zählt mit den Farben, die es suchen kann. */
function landColors(land: CardProfile, identity: number): number {
  const any = identity || COLORLESS;
  if (land.fetch) return land.search.types || any;
  return (land.mana?.colors ?? 0) | (land.mana?.chosen ? any : 0);
}

/**
 * Verbindet jedes gezogene Land mit den gezogenen Karten, die es mitbezahlen kann: mit einem farbigen Symbol
 * (starke Linie) oder nur mit dem allgemeinen Manaanteil (schwache Linie).
 */
export function manaLinks(hand: string[], nodes: SynergyNode[]): SynergyEdge[] {
  const ids = new Set(hand);
  const identity = identityOf(nodes);
  const drawn = nodes.filter(node => ids.has(node.id)).map(node => ({ node, profile: manaProfile(node, identity) }));
  const spells = drawn.filter(({ profile }) => !profile.isLand);
  return drawn.filter(({ profile }) => profile.isLand).flatMap(land => {
    const colors = landColors(land.profile, identity);
    if (!colors) return [];
    return spells.flatMap(({ node, profile }): SynergyEdge[] => {
      const paid = profile.pips.reduce((mask, pip) => mask | (pip & colors), 0);
      if (!paid && profile.cost <= profile.pips.length) return [];
      const text = paid
        ? `${land.node.name} liefert ${COLOR_NAMES.filter(([bit]) => paid & bit).map(([, name]) => name).join("/")} für ${node.name}`
        : `${land.node.name} bezahlt nur den allgemeinen Manaanteil von ${node.name}`;
      const weight = paid ? 2 : 0.5;
      return [{ id: `m|${land.node.id}|${node.id}`, source: land.node.id, target: node.id, kind: "mana", weight, reasons: [{ ruleId: "hand-mana", text, kind: "mana", weight, from: land.node.id }] }];
    });
  });
}
