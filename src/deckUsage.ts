import type { CardRecord, DeckRecord } from "./types";

/** Wo eine Sammlungskarte in einem Deck steckt. */
export interface DeckUsage {
  deckId: string;
  deckName: string;
  /** Exemplare im Deck (Hauptdeck, Sideboard und Kommandant zusammen). */
  count: number;
  commander: boolean;
  sideboard: boolean;
  /** Das Deck nutzt die Karte, aber in einer anderen Druckversion (nur der Name stimmt überein). */
  otherPrinting: boolean;
}

/** Name für den Vergleich: Vorderseite, ohne Groß-/Kleinschreibung. */
export function usageNameKey(name: string): string {
  return name.split(" // ")[0].trim().toLowerCase();
}

/**
 * Für jede Sammlungskarte: in welchen Decks sie aktuell verwendet wird.
 * Treffer über dieselbe Druckversion (Karten-ID) haben Vorrang; sonst zählt derselbe Kartenname
 * (das Deck nutzt dann eine andere Druckversion derselben Karte).
 */
export function deckUsageIndex(cards: CardRecord[], decks: DeckRecord[]): Map<string, DeckUsage[]> {
  const byId = new Map<string, CardRecord>();
  const byName = new Map<string, CardRecord[]>();
  for (const card of cards) {
    byId.set(card.id, card);
    const key = usageNameKey(card.name);
    byName.set(key, [...(byName.get(key) ?? []), card]);
  }

  const result = new Map<string, DeckUsage[]>();
  for (const deck of decks) {
    // je Sammlungskarte ein Eintrag pro Deck
    const perCard = new Map<string, DeckUsage>();
    const add = (id: string, name: string, count: number, part: "main" | "sideboard" | "commander") => {
      if (count <= 0) return;
      const exact = byId.get(id);
      const targets = exact ? [exact] : byName.get(usageNameKey(name)) ?? [];
      for (const card of targets) {
        const usage = perCard.get(card.id) ?? {
          deckId: deck.id,
          deckName: deck.name,
          count: 0,
          commander: false,
          sideboard: false,
          otherPrinting: true
        };
        usage.count += count;
        if (part === "commander") usage.commander = true;
        if (part === "sideboard") usage.sideboard = true;
        if (exact) usage.otherPrinting = false;
        perCard.set(card.id, usage);
      }
    };

    for (const commanderId of deck.commanderIds ?? []) {
      const known = byId.get(commanderId) ?? deck.sourceCards?.find(card => card.id === commanderId);
      if (known) add(commanderId, known.name, 1, "commander");
    }
    for (const card of deck.cards ?? []) add(card.id, card.name, card.count, "main");
    for (const card of deck.sideboard ?? []) add(card.id, card.name, card.count, "sideboard");

    for (const [cardId, usage] of perCard) result.set(cardId, [...(result.get(cardId) ?? []), usage]);
  }

  for (const list of result.values()) list.sort((a, b) => a.deckName.localeCompare(b.deckName, "de"));
  return result;
}

/** Kurztext für eine Nutzung, z. B. „Klingon Fury (2×, Kommandant)“. */
export function describeUsage(usage: DeckUsage): string {
  const parts = [`${usage.count}×`];
  if (usage.commander) parts.push("Kommandant");
  if (usage.sideboard) parts.push("Sideboard");
  if (usage.otherPrinting) parts.push("andere Druckversion");
  return `${usage.deckName} (${parts.join(", ")})`;
}
