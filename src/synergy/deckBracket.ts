import { getCards, searchCards } from "../scryfall";
import type { CardRecord, DeckRecord } from "../types";
import { BUNDLED_GAME_CHANGERS, evaluateBracket, gameChangerKey, type BracketResult, type GameChangerList } from "./bracket";
import { missingCardIds, ownedNames, synergyCardsFromDeck } from "./deckInput";
import { buildSynergyGraph } from "./graph";

/**
 * Einzige Bracket-Berechnung der App: Deckseite, Editor, KI-Analyse und Synergie-Fenster
 * nutzen dieselben Regeln und dieselbe Game-Changer-Liste.
 */
export function deckBracket(deck: DeckRecord, pool: CardRecord[], gameChangers: GameChangerList): BracketResult | null {
  if (deck.format !== "commander") return null;
  const graph = buildSynergyGraph(synergyCardsFromDeck(deck, pool, ownedNames(pool)));
  return evaluateBracket(graph, { gameChangers, cedh: deck.cedh });
}

let listRequest: Promise<GameChangerList> | null = null;

/** Aktuelle Game-Changer-Liste von Scryfall (einmal je Sitzung); ohne Netz gilt die mitgelieferte. */
export function loadGameChangers(): Promise<GameChangerList> {
  listRequest ??= searchCards("is:gamechanger")
    .then(cards => {
      if (cards.length <= 20) throw new Error("Unvollständige Game-Changer-Liste");
      return new Map(cards.map(card => {
        const key = gameChangerKey(card.name);
        return [key, card.game_changer_category ?? BUNDLED_GAME_CHANGERS.get(key) ?? ""] as [string, string];
      }));
    })
    .catch(() => {
      listRequest = null; // beim nächsten Mal erneut versuchen
      return BUNDLED_GAME_CHANGERS;
    });
  return listRequest;
}

const fetchedCards = new Map<string, CardRecord>();

/** Bereits nachgeladene Regeltexte dieser Sitzung. */
export const cachedCards = () => [...fetchedCards.values()];

/** Lädt einzelne Karten nach; leer, wenn Scryfall nicht erreichbar ist. */
export async function fetchCardsById(ids: string[]): Promise<CardRecord[]> {
  const missing = ids.filter(id => !fetchedCards.has(id));
  try {
    for (const card of await getCards(missing)) fetchedCards.set(card.id, card);
  } catch {
    // Ohne Netz bleibt es bei dem, was schon da ist
  }
  return ids.flatMap(id => fetchedCards.get(id) ?? []);
}

/** Lädt Regeltexte, die weder Deck noch Sammlung enthalten. `false`, wenn Karten fehlen blieben. */
export async function fetchMissingCards(deck: DeckRecord, pool: CardRecord[]): Promise<boolean> {
  const missing = missingCardIds(deck, [...cachedCards(), ...pool]);
  if (missing.length === 0) return true;
  try {
    const cards = await getCards(missing);
    for (const card of cards) fetchedCards.set(card.id, card);
    return cards.length >= missing.length;
  } catch {
    return false;
  }
}
