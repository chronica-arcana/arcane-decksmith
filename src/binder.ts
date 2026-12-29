import { collectorKey } from "./setProgress";
import type { ScryfallCard, ScryfallSet } from "./scryfall";
import type { CardRecord } from "./types";

/** Aufbau des Sammelordners: Deckel, Innenseite, dann je Set eine Trennseite und Seiten mit 9 Fächern. */
export const POCKETS = 9;
/** Deckel und Innenseite des Deckels. */
export const FRONT_PAGES = 2;

export type Pocket =
  | { kind: "owned"; key: string; number: string; card: CardRecord; count: number }
  | { kind: "missing"; key: string; number: string; name: string }
  | { kind: "loading"; key: string }
  /** Restliche Fächer der letzten Seite eines Sets. */
  | { kind: "unused"; key: string };

export type SetLoad = { status: "loading" | "ready" | "error"; cards: ScryfallCard[] };

export type BinderSection = {
  code: string;
  name: string;
  year: string;
  icon?: string;
  /** Unterschiedliche Sammlernummern im Besitz. */
  owned: number;
  /** Karten des ganzen Sets; 0 = unbekannt. */
  total: number;
  slots: Pocket[];
  /** Trennseite und Kartenseiten. */
  pages: number;
  /** Index der Trennseite im ganzen Ordner. */
  start: number;
};

export type BinderPage =
  | { kind: "cover" }
  | { kind: "inside" }
  | { kind: "blank" }
  | { kind: "divider"; section: BinderSection }
  | { kind: "cards"; section: BinderSection; pockets: Pocket[] };

/** Stelle im Ordner, die auch dann stimmt, wenn sich davor Seitenzahlen ändern. `code: null` = Deckel. */
export type BinderSpot = { code: string | null; page: number };

const byNumber = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

function ownedPockets(cards: CardRecord[]): Map<string, Extract<Pocket, { kind: "owned" }>> {
  const pockets = new Map<string, Extract<Pocket, { kind: "owned" }>>();
  for (const card of cards) {
    if (card.count <= 0) continue;
    const key = collectorKey(card.collectorNumber);
    const known = pockets.get(key);
    // Gleiche Nummer in mehreren Sprachen oder Ausführungen teilt sich ein Fach
    if (known) known.count += card.count;
    else pockets.set(key, { kind: "owned", key, number: card.collectorNumber, card, count: card.count });
  }
  return pockets;
}

function fillPockets(cards: CardRecord[], cardCount: number, load: SetLoad | undefined): Pocket[] {
  const owned = ownedPockets(cards);
  const onlyOwned = () => [...owned.values()].sort((a, b) => byNumber(a.number, b.number));
  // Ohne Kartenliste des Sets bleiben wenigstens die eigenen Karten sichtbar
  if (load?.status === "error" && load.cards.length === 0) return onlyOwned();
  if (!load && cardCount === 0) return Array.from({ length: owned.size }, (_, index) => ({ kind: "loading", key: `l${index}` }));

  const slots: Pocket[] = (load?.cards ?? []).map(card => {
    const key = collectorKey(card.collector_number);
    const pocket = owned.get(key);
    owned.delete(key);
    return pocket ?? { kind: "missing", key, number: card.collector_number, name: card.name };
  });

  if (load && load.status !== "loading") {
    // Eigene Karten, die Scryfalls Liste nicht kennt, kommen ans Ende statt zu verschwinden
    return [...slots, ...onlyOwned()];
  }
  for (let index = slots.length; index < Math.max(cardCount, owned.size); index += 1) slots.push({ kind: "loading", key: `l${index}` });
  return slots;
}

/** Sets nach Erscheinungsdatum (älteste zuerst, unbekannte am Ende), Karten nach Sammlernummer. */
export function binderSections(cards: CardRecord[], catalog: ScryfallSet[], loads: ReadonlyMap<string, SetLoad>): BinderSection[] {
  const infoByCode = new Map(catalog.map(set => [set.code.toLowerCase(), set]));
  const bySet = new Map<string, CardRecord[]>();
  for (const card of cards) {
    if (card.count <= 0) continue;
    const code = card.set.toLowerCase();
    const list = bySet.get(code);
    if (list) list.push(card);
    else bySet.set(code, [card]);
  }

  const released = (code: string) => infoByCode.get(code)?.released_at ?? "9999";
  const codes = [...bySet.keys()].sort((a, b) => released(a).localeCompare(released(b)) || a.localeCompare(b));

  let start = FRONT_PAGES;
  return codes.map(code => {
    const list = bySet.get(code)!;
    const info = infoByCode.get(code);
    const slots = fillPockets(list, info?.card_count ?? 0, loads.get(code));
    const section: BinderSection = {
      code,
      name: info?.name ?? list[0].setName ?? code.toUpperCase(),
      year: info?.released_at?.slice(0, 4) ?? "",
      icon: info?.icon_svg_uri,
      owned: new Set(list.map(card => collectorKey(card.collectorNumber))).size,
      total: info?.card_count ?? 0,
      slots,
      pages: 1 + Math.ceil(slots.length / POCKETS),
      start
    };
    start += section.pages;
    return section;
  });
}

export function binderPageCount(sections: BinderSection[]): number {
  const last = sections.at(-1);
  return last ? last.start + last.pages : FRONT_PAGES;
}

function sectionAt(sections: BinderSection[], index: number): BinderSection | undefined {
  return sections.find(section => index >= section.start && index < section.start + section.pages);
}

export function binderPage(sections: BinderSection[], index: number): BinderPage {
  if (index === 0) return { kind: "cover" };
  if (index === 1) return { kind: "inside" };
  const section = sectionAt(sections, index);
  if (!section) return { kind: "blank" };
  const page = index - section.start;
  if (page === 0) return { kind: "divider", section };
  const pockets = section.slots.slice((page - 1) * POCKETS, page * POCKETS);
  while (pockets.length < POCKETS) pockets.push({ kind: "unused", key: `u${pockets.length}` });
  return { kind: "cards", section, pockets };
}

export function spotAt(sections: BinderSection[], index: number): BinderSpot {
  const section = sectionAt(sections, index);
  return section ? { code: section.code, page: index - section.start } : { code: null, page: Math.min(index, 1) };
}

export function indexOfSpot(sections: BinderSection[], spot: BinderSpot): number {
  if (spot.code === null) return spot.page;
  const section = sections.find(item => item.code === spot.code);
  return section ? section.start + Math.min(spot.page, section.pages - 1) : 0;
}

/**
 * Sichtbare Seiten. Aufgeschlagen liegen links ungerade und rechts gerade Seiten,
 * der geschlossene Deckel liegt allein rechts. Einzeln (Handy) gibt es nur `right`.
 */
export function openPages(index: number, single: boolean): { left: number | null; right: number } {
  if (single) return { left: null, right: index === 1 ? FRONT_PAGES : index };
  const right = Math.floor((index + 1) / 2) * 2;
  return { left: right === 0 ? null : right - 1, right };
}

/** Zielseite beim Blättern oder `null` am Anfang und Ende. */
export function turnTarget(index: number, step: 1 | -1, count: number, single: boolean): number | null {
  const { left, right } = openPages(index, single);
  if (step === 1) {
    const target = single && right === 0 ? FRONT_PAGES : right + 1;
    return target < count ? target : null;
  }
  if (right === 0) return null;
  if (single) return right <= FRONT_PAGES ? 0 : right - 1;
  return left === 1 ? 0 : right - 3;
}
