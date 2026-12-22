import type { SynergyCard } from "./types";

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
