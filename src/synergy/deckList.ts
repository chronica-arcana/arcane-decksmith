import { parseExternalImport } from "../importExport";
import type { ImportedDiff } from "./importDiff";
import type { SynergyCard } from "./types";

export interface DeckList {
  cards: Array<{ name: string; count: number }>;
  /** Ausdrücklich genannte Kommandanten; leer, wenn die Liste keine nennt. */
  commanders: string[];
  /** Karten im Sideboard; sie gehören nicht zur Analyse. */
  sideboard: number;
  /** Zeilen ohne gültige Anzahl. */
  skipped: string[];
}

const MAX_COUNT = 99;
/** Zwischenüberschriften wie „Creatures (24)“, die manche Seiten mit ausgeben. */
const CATEGORY = /^(?:creatures?|lands?|instants?|sorcer(?:y|ies)|artifacts?|enchantments?|planeswalkers?|battles?|spells?|companions?|kreaturen|länder|spontanzauber|hexereien|artefakte|verzauberungen)\s*(?:\(\d+\))?\s*:?\s*(?:\(\d+\))?$/i;
const COMMANDER_MARK = /\s*(?:\*CMDR\*|\[Commander\b[^\]]*\])/i;

/** Vergleicht Kartennamen unabhängig von Rückseite, Akzenten, Groß-/Kleinschreibung und Satzzeichen. */
export function nameKey(name: string): string {
  return frontName(name).normalize("NFD").replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();
}

export function frontName(name: string): string {
  return name.split(/\s+\/{1,2}\s+|(?<=\w)\/(?=\w)/)[0].replace(/[’‘`´]/g, "'").trim();
}

/** Liest eine Deckliste mit einer Karte je Zeile, mit oder ohne Anzahl und Druckversion; `null`, wenn keine Karte darin steht. */
export function parseDeckList(source: string): DeckList | null {
  const marked: string[] = [];
  const lines: string[] = [];
  let about = false;
  for (const raw of source.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = raw.trim().replace(/^[-*•]\s+/, "");
    if (CATEGORY.test(line)) continue;
    if (/^kommandant(?:en)?\s*:?$/i.test(line)) { lines.push("Commander"); continue; }
    if (/^hauptdeck\s*:?$/i.test(line)) { lines.push("Deck"); continue; }
    // Kopf eines MTG-Arena-Exports: „About“ und „Name Mein Deck“
    if (/^about$/i.test(line)) { about = true; continue; }
    if (about && /^name\s/i.test(line)) { about = false; continue; }
    if (COMMANDER_MARK.test(line)) marked.push(line.replace(COMMANDER_MARK, ""));
    else lines.push(line);
  }
  const text = marked.length > 0 ? ["Commander", ...marked, "Deck", ...lines].join("\n") : lines.join("\n");
  if (!text.trim()) return null;

  let parsed;
  try {
    parsed = parseExternalImport("", text);
  } catch {
    return null;
  }
  const cards = new Map<string, { name: string; count: number }>();
  const commanders = new Set<string>();
  let sideboard = 0;
  for (const row of parsed.rows) {
    if (row.section === "sideboard") {
      sideboard += row.count;
      continue;
    }
    // Reste wie „(C21) 263 [Ramp]“ hinter dem Namen
    const name = frontName(row.name.replace(/\s+\([a-z0-9]{2,6}\)(?:\s.*)?$/i, ""));
    const key = nameKey(name);
    if (!key) continue;
    const entry = cards.get(key);
    cards.set(key, { name: entry?.name ?? name, count: Math.min(MAX_COUNT, (entry?.count ?? 0) + row.count) });
    if (row.section === "commander") commanders.add(entry?.name ?? name);
  }
  if (cards.size === 0) return null;
  return { cards: [...cards.values()], commanders: [...commanders], sideboard, skipped: (parsed.skipped ?? []).map(row => `${row.name}: ${row.reason}`) };
}

export type ListMode = "replace" | "add";

/** Übersetzt eine Deckliste in Unterschiede zum Deck. Nennt sie keinen Kommandanten, bleibt der bisherige. */
export function listToDiff(list: DeckList, base: SynergyCard[], find: (key: string) => SynergyCard | undefined, mode: ListMode): { diff: ImportedDiff; missing: string[]; commanders: string[] | null } {
  const missing: string[] = [];
  const wanted = new Map<string, { card: SynergyCard; count: number }>();
  for (const { name, count } of list.cards) {
    const card = find(nameKey(name));
    if (card) wanted.set(card.id, { card, count: (wanted.get(card.id)?.count ?? 0) + count });
    else missing.push(`${count > 1 ? `${count}× ` : ""}${name}: Karte nicht gefunden`);
  }
  const diff: ImportedDiff = { deckName: null, added: [], removed: [], swaps: [] };
  if (mode === "add") {
    diff.added = [...wanted.values()].map(({ card, count }) => ({ name: card.name, count }));
    return { diff, missing, commanders: null };
  }

  const named = list.commanders.flatMap(name => find(nameKey(name))?.id ?? []);
  for (const card of base) {
    if (named.length === 0 && card.isCommander && !wanted.has(card.id)) continue;
    const surplus = card.count - (wanted.get(card.id)?.count ?? 0);
    if (surplus > 0) diff.removed.push({ name: card.name, count: surplus });
  }
  for (const { card, count } of wanted.values()) {
    const extra = count - (base.find(item => item.id === card.id)?.count ?? 0);
    if (extra > 0) diff.added.push({ name: card.name, count: extra });
  }
  const current = base.filter(card => card.isCommander).map(card => card.id);
  const same = named.length === current.length && named.every(id => current.includes(id));
  return { diff, missing, commanders: named.length === 0 || same ? null : named };
}
