import { GAME_CHANGERS } from "./gameChangers";
import type { SynergyGraph, SynergyNode } from "./types";

/**
 * Commander-Brackets nach dem Beta-Update vom 14.12.2026.
 * 1 Exhibition und 2 Battlecruiser haben dieselben Kartengrenzen (Unterschied: Spielabsicht),
 * 3 Clash: bis 3 Game Changer, davon kein permanentes Fast Mana,
 * 4 High-Power: bis 6 Game Changer, davon höchstens 3 Fast Mana; Zwei-Karten-Kombos und Extrazüge erlaubt,
 * 5 Unlimited: ohne Grenzen (inkl. cEDH).
 */
export const BRACKET_LABELS = { 1: "Exhibition", 2: "Battlecruiser", 3: "Clash", 4: "High-Power", 5: "Unlimited" } as const;
export type Bracket = keyof typeof BRACKET_LABELS;

export interface BracketReason {
  /** Bracket, in das dieses Merkmal das Deck mindestens zieht. */
  bracket: Bracket;
  text: string;
  cards: string[];
}

export interface BracketResult {
  bracket: Bracket;
  label: string;
  /** Merkmale, die das Deck über Bracket 2 heben, höchstes zuerst. */
  reasons: BracketReason[];
  /** Kennzahlen, auch ohne Einfluss auf die Einstufung. */
  facts: Array<{ label: string; value: number; limit?: string }>;
  /** Was für das nächsthöhere Bracket nötig wäre (jeweils eines genügt). */
  next: string[];
  note: string;
}

/** Game-Changer-Kategorie je Kartenname; live von Scryfall oder aus der mitgelieferten Liste. */
export type GameChangerList = Map<string, string>;

export const gameChangerKey = (name: string) => name.split(" // ")[0].trim().toLowerCase();

export const BUNDLED_GAME_CHANGERS: GameChangerList = new Map(
  Object.entries(GAME_CHANGERS).flatMap(([category, names]) => names.map(name => [gameChangerKey(name), category] as [string, string]))
);

export function isMassLandDenial(text: string): boolean {
  return /destroy all (?:nonbasic )?lands|return all lands to|(?:nonbasic )?lands don'?t untap during|nonbasic lands are mountains|each player sacrifices [^.]*\blands\b|destroy all (?:artifacts, creatures, and lands|permanents)|players? can't (?:play lands|untap more than one land)/i.test(text);
}

export function isExtraTurn(text: string): boolean {
  return /takes? (?:an|two) extra turns?/i.test(text);
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export function evaluateBracket(graph: SynergyGraph, options: { gameChangers?: GameChangerList; cedh?: boolean } = {}): BracketResult {
  const list = options.gameChangers ?? BUNDLED_GAME_CHANGERS;
  const nodes = graph.nodes.filter(node => !node.isBasicLand);
  const names = (items: SynergyNode[]) => items.map(node => node.name).sort((a, b) => a.localeCompare(b, "de"));
  const byId = new Map(nodes.map(node => [node.id, node]));

  const changers = nodes.filter(node => list.has(gameChangerKey(node.name)));
  const fast = changers.filter(node => list.get(gameChangerKey(node.name)) === "fastmana");
  const landDenial = nodes.filter(node => isMassLandDenial(node.oracleText));
  const extraTurns = nodes.filter(node => isExtraTurn(node.oracleText));
  const twoCard = graph.combos.filter(combo => combo.twoCard);
  const tutors = nodes.filter(node => node.tags.includes("tutor"));

  const reasons: BracketReason[] = [];
  const add = (bracket: Bracket, text: string, cards: string[]) => reasons.push({ bracket, text, cards });
  if (options.cedh) add(5, "Im Deck-Editor als cEDH markiert", []);
  if (landDenial.length > 0) add(5, "Massenhafte Landverwehrung ist nur in Bracket 5 erlaubt", names(landDenial));
  if (changers.length > 6) add(5, `${changers.length} Game Changer (Bracket 4 erlaubt 6)`, names(changers));
  else if (changers.length > 3) add(4, `${changers.length} Game Changer (Bracket 3 erlaubt 3)`, names(changers));
  else if (changers.length > 0) add(3, `${changers.length} Game Changer (Bracket 2 erlaubt keine)`, names(changers));
  if (fast.length > 3) add(5, `${fast.length} permanentes Fast Mana (Bracket 4 erlaubt 3)`, names(fast));
  else if (fast.length > 0) add(4, `${fast.length} permanentes Fast Mana (Bracket 3 erlaubt keines)`, names(fast));
  if (twoCard.length > 0) {
    add(4, plural(twoCard.length, "Zwei-Karten-Kombo", "Zwei-Karten-Kombos"), twoCard.map(combo => combo.cards.map(id => byId.get(id)!.name).join(" + ")));
  }
  if (extraTurns.length > 1) add(4, `${extraTurns.length} Extrazug-Karten (mehrere Extrazüge erst ab Bracket 4)`, names(extraTurns));
  reasons.sort((a, b) => b.bracket - a.bracket);

  const bracket = (reasons[0]?.bracket ?? 2) as Bracket;
  const next: string[] =
    bracket <= 2
      ? ["1 Game Changer ohne Fast Mana hebt das Deck in Bracket 3."]
      : bracket === 3
        ? [
            plural(4 - changers.length, "weiterer Game Changer", "weitere Game Changer") + " (insgesamt 4)",
            "1 permanentes Fast Mana von der Game-Changer-Liste (z. B. Mana Vault, Chrome Mox)",
            "1 Zwei-Karten-Kombo",
            extraTurns.length === 1 ? "1 weitere Extrazug-Karte" : "2 Extrazug-Karten"
          ]
        : bracket === 4
          ? [
              plural(7 - changers.length, "weiterer Game Changer", "weitere Game Changer") + " (insgesamt 7)",
              plural(4 - fast.length, "weiteres permanentes Fast Mana", "weitere permanente Fast-Mana-Karten") + " (insgesamt 4)",
              "1 Karte mit massenhafter Landverwehrung"
            ]
          : [];

  return {
    bracket,
    label: `Bracket ${bracket} – ${BRACKET_LABELS[bracket]}`,
    reasons,
    facts: [
      { label: "Game Changer", value: changers.length },
      { label: "davon Fast Mana", value: fast.length },
      { label: "Zwei-Karten-Kombos", value: twoCard.length },
      { label: "Massen-Landverwehrung", value: landDenial.length },
      { label: "Extrazug-Karten", value: extraTurns.length },
      { label: "Tutoren (nur Info)", value: tutors.length }
    ],
    next,
    note:
      bracket === 2
        ? "Die Karten erfüllen auch Bracket 1; den Unterschied macht allein die Spielabsicht (Thema vor Stärke)."
        : bracket === 5
          ? "Höchstes Bracket, es gibt keine weitere Stufe."
          : "Automatische Einschätzung nach Kartenmerkmalen; nicht hinterlegte Kombos und die Spielabsicht bleiben unberücksichtigt."
  };
}
