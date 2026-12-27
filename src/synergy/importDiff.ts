import { parseCsvRows } from "../importExport";
import type { DeckRecord } from "../types";
import { canAddCopy, synergyId } from "./deckInput";
import { addCard, applyChanges, NO_CHANGES, removeCard, type SimChanges } from "./simulation";
import type { SynergyCard } from "./types";

export interface ImportedDiff {
  /** Name des Decks laut Export; fehlt bei CSV. */
  deckName: string | null;
  added: Array<{ name: string; count: number }>;
  removed: Array<{ name: string; count: number }>;
  swaps: Array<{ from: string; to: string }>;
}

const MAX_COUNT = 99;

/** Liest einen Änderungsbericht der Simulation (Text, Markdown oder CSV); `null`, wenn keine Änderung darin steht. */
export function parseDiff(source: string): ImportedDiff | null {
  const text = source.replace(/^\uFEFF/, "").trim();
  const result: ImportedDiff = { deckName: null, added: [], removed: [], swaps: [] };
  const put = (list: ImportedDiff["added"], name: string, count: number) => {
    if (name.trim() && Number.isInteger(count) && count > 0) list.push({ name: name.trim(), count: Math.min(MAX_COUNT, count) });
  };

  if (/^"?Aktion"?[,;\t]/i.test(text)) {
    for (const [action = "", count = "", name = "", target = ""] of parseCsvRows(text).slice(1)) {
      if (action === "Hinzugefügt") put(result.added, name, Number(count));
      else if (action === "Entfernt") put(result.removed, name, Number(count));
      else if (action === "Tausch" && name.trim() && target.trim()) result.swaps.push({ from: name.trim(), to: target.trim() });
    }
  } else {
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      const title = line.match(/^(?:#\s*)?Simulation:\s*(.+)$/);
      const change = line.match(/^(?:[-*]\s+)?(?:\*\*)?([+−-])(?:\*\*)?\s*(\d+)\s+(.+)$/);
      const swap = line.match(/^(?:[-*]\s+)?(.+?)\s+->\s+(.+)$/);
      if (title) result.deckName = title[1];
      else if (swap) result.swaps.push({ from: swap[1], to: swap[2] });
      else if (change) put(change[1] === "+" ? result.added : result.removed, change[3].replace(/\s+\(nicht im Besitz\)$/, ""), Number(change[2]));
    }
  }
  return result.added.length + result.removed.length > 0 ? result : null;
}

export interface ImportPlan {
  changes: SimChanges;
  /** Verständliche Hinweise zu Karten, die nicht übernommen wurden. */
  skipped: string[];
}

/** Wendet einen eingelesenen Bericht auf das heutige Deck (oder auf `start`) an. Was nicht mehr passt, wird ausgelassen und gemeldet. */
export function planImport(diff: ImportedDiff, base: SynergyCard[], find: (id: string) => SynergyCard | undefined, format: DeckRecord["format"], start: SimChanges = NO_CHANGES): ImportPlan {
  const skipped: string[] = [];
  let changes = start;
  const copies = (count: number) => (count > 1 ? `${count}× ` : "");

  for (const { name, count } of diff.removed) {
    const id = synergyId(name);
    const present = applyChanges(base, changes).find(card => card.id === id)?.count ?? 0;
    const removable = Math.min(count, present);
    for (let i = 0; i < removable; i += 1) changes = removeCard(changes, id);
    if (removable < count) skipped.push(`${copies(count - removable)}${name}: nicht mehr im Deck, daher nichts zu entfernen`);
  }

  const pairs = diff.swaps.map(swap => ({ from: synergyId(swap.from), to: synergyId(swap.to) }));
  for (const { name, count } of diff.added) {
    const card = find(synergyId(name));
    if (!card) {
      skipped.push(`${copies(count)}${name}: Karte nicht gefunden`);
      continue;
    }
    // Ersetzt die Karte den Kommandanten, übernimmt sie dessen Rolle
    const isCommander = pairs.some(pair => pair.to === card.id && (changes.removed[pair.from] ?? 0) > 0 && base.some(item => item.id === pair.from && item.isCommander));
    let placed = 0;
    while (placed < count && canAddCopy(applyChanges(base, changes), card, format)) {
      changes = addCard(changes, { ...card, isCommander });
      placed += 1;
    }
    if (placed < count) skipped.push(`${copies(count - placed)}${name}: schon so oft wie erlaubt im Deck`);
  }

  const swaps = [...start.swaps, ...pairs].filter(pair => (changes.removed[pair.from] ?? 0) > 0 && changes.added.some(card => card.id === pair.to));
  return { changes: { ...changes, swaps }, skipped };
}
