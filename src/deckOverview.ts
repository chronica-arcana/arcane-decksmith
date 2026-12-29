import type { CardRecord, DeckRecord } from "./types";

/** Decks alphabetisch, Zahlen im Namen nach Wert („Deck 2“ vor „Deck 10“). */
export function sortDecks(decks: DeckRecord[]): DeckRecord[] {
  return [...decks].sort((a, b) => a.name.localeCompare(b.name, "de", { numeric: true, sensitivity: "base" }));
}

/** Nur die Illustration der Karte statt des ganzen Kartenbilds; andere Bildquellen bleiben, wie sie sind. */
export function artCrop(url: string): string {
  return url.replace(/^(https:\/\/cards\.scryfall\.io\/)(?:small|normal|large|png|border_crop)(\/.*)\.(?:jpg|png)/, "$1art_crop$2.jpg");
}

const COLOR_ORDER = ["W", "U", "B", "R", "G"];

/** Farbanteile der Nichtländer in WUBRG-Reihenfolge; mehrfarbige Karten zählen für jede ihrer Farben. */
export function colorShares(deck: DeckRecord, find: (id: string) => CardRecord | undefined): Array<{ color: string; count: number }> {
  const counts = new Map<string, number>();
  for (const { id, count, typeLine } of [...deck.cards, ...deck.commanderIds.map(commander => ({ id: commander, count: 1, typeLine: undefined }))]) {
    const card = find(id);
    if (!card || /\bLand\b/i.test(card.typeLine ?? typeLine ?? "")) continue;
    for (const color of card.colors ?? []) counts.set(color, (counts.get(color) ?? 0) + count);
  }
  const shares = COLOR_ORDER.filter(color => counts.has(color)).map(color => ({ color, count: counts.get(color)! }));
  if (shares.length > 0) return shares;
  return (deck.colors.length > 0 ? COLOR_ORDER.filter(color => deck.colors.includes(color)) : ["C"]).map(color => ({ color, count: 1 }));
}

const RELATIVE = new Intl.RelativeTimeFormat("de", { numeric: "auto" });
const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [["year", 31_536_000], ["month", 2_592_000], ["week", 604_800], ["day", 86_400], ["hour", 3600], ["minute", 60]];

/** „vor 3 Tagen“, „gestern“, „gerade eben“ */
export function timeAgo(time: number, now = Date.now()): string {
  const seconds = Math.max(0, (now - time) / 1000);
  const unit = UNITS.find(([, size]) => seconds >= size);
  return unit ? RELATIVE.format(-Math.floor(seconds / unit[1]), unit[0]) : "gerade eben";
}
