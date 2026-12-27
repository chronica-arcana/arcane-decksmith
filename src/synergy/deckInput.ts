import { deckCopyLimit } from "../deckBuilder";
import type { CardRecord, DeckRecord } from "../types";
import type { SynergyCard } from "./types";

const BASIC_LAND_NAMES = /^(?:snow-covered )?(?:plains|island|swamp|mountain|forest|wastes)$/i;

/** Gleiche Karte unabhängig von Druckversion und Rückseite. */
export function synergyId(name: string): string {
  return name.split(" // ")[0].trim().toLowerCase();
}

export function toSynergyCard(card: CardRecord, extra: Partial<SynergyCard> = {}): SynergyCard {
  const prices = [card.priceEur, card.priceEurFoil].filter((value): value is number => typeof value === "number");
  return {
    id: synergyId(card.name),
    name: card.name,
    count: 1,
    typeLine: card.typeLine ?? "",
    oracleText: card.oracleText ?? "",
    manaCost: card.manaCost ?? "",
    cmc: card.manaValue ?? 0,
    ...(/^\d+$/.test(card.power ?? "") ? { power: Number(card.power) } : {}),
    colorIdentity: card.colorIdentity ?? [],
    ...(prices.length > 0 ? { price: Math.min(...prices) } : {}),
    imageUrl: card.imageUris?.normal ?? card.imageUris?.large ?? card.imageUris?.small ?? card.imageUri,
    isCommander: false,
    isBasicLand: card.isBasicLand === true || /^Basic (?:Snow )?Land\b/i.test(card.typeLine ?? "") || BASIC_LAND_NAMES.test(card.name),
    isOwned: false,
    isSimulated: false,
    gameChanger: card.gameChanger === true,
    ...extra
  };
}

function knownCards(deck: DeckRecord, pool: CardRecord[]): Map<string, CardRecord> {
  const known = new Map<string, CardRecord>();
  for (const card of deck.sourceCards ?? []) known.set(card.id, card);
  // Sammlung gewinnt (aktuellere Preise), außer ihr fehlt der Regeltext
  for (const card of pool) {
    const before = known.get(card.id);
    if (card.oracleText === undefined && before) continue;
    // Ältere Einträge kennen die Stärke noch nicht: nachgeladenen Wert behalten
    known.set(card.id, card.power === undefined && before?.power !== undefined ? { ...card, power: before.power } : card);
  }
  return known;
}

/** Karten-IDs, zu denen lokal kein Regeltext vorliegt; sie müssen von Scryfall nachgeladen werden. */
export function missingCardIds(deck: DeckRecord, pool: CardRecord[]): string[] {
  const known = knownCards(deck, pool);
  return [...new Set([...deck.commanderIds, ...deck.cards.map(card => card.id)])]
    .filter(id => {
      const card = known.get(id);
      return !card || (card.oracleText === undefined && !card.isBasicLand);
    });
}

/** Kreaturen, deren Stärke lokal fehlt (vor deren Einführung gespeichert). Nur für den Synergie-Score nötig. */
export function missingPowerIds(deck: DeckRecord, pool: CardRecord[]): string[] {
  const known = knownCards(deck, pool);
  return [...new Set([...deck.commanderIds, ...deck.cards.map(card => card.id)])].filter(id => {
    const card = known.get(id);
    return card?.power === undefined && /\bCreature\b/.test(card?.typeLine ?? "");
  });
}

export function ownedNames(collection: CardRecord[]): Set<string> {
  return new Set(collection.filter(card => card.count > 0).map(card => synergyId(card.name)));
}

/** Wandelt Hauptdeck und Kommandanten um; das Sideboard gehört nicht zur Analyse. */
export function synergyCardsFromDeck(deck: DeckRecord, pool: CardRecord[], owned: Set<string>): SynergyCard[] {
  const known = knownCards(deck, pool);
  const result = new Map<string, SynergyCard>();
  const add = (card: SynergyCard) => {
    const existing = result.get(card.id);
    if (existing) existing.count += card.count;
    else result.set(card.id, card);
  };

  if (deck.format === "commander") {
    for (const id of deck.commanderIds) {
      const card = known.get(id);
      if (card) add(toSynergyCard(card, { isCommander: true, isOwned: owned.has(synergyId(card.name)) }));
    }
  }
  for (const entry of deck.cards) {
    if (entry.count <= 0) continue;
    const card = known.get(entry.id);
    const base = card
      ? toSynergyCard(card)
      : toSynergyCard({ id: entry.id, name: entry.name, manaValue: entry.manaValue, typeLine: entry.typeLine } as CardRecord);
    add({ ...base, count: entry.count, isOwned: owned.has(base.id) });
  }
  return [...result.values()];
}

/** Darf ein weiteres Exemplar hinzu? (Singleton in Commander, vier in Standard, Ausnahmen laut Kartentext.) */
export function canAddCopy(cards: SynergyCard[], card: SynergyCard, format: DeckRecord["format"]): boolean {
  const present = cards.find(item => item.id === card.id)?.count ?? 0;
  const limit = deckCopyLimit({ name: card.name, isBasicLand: card.isBasicLand, oracleText: card.oracleText } as CardRecord, format);
  return present < limit;
}
