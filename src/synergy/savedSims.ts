import { cleanRecord } from "../db";
import { supabase } from "../supabase";
import type { DeckRecord } from "../types";
import { planImport, type ImportPlan } from "./importDiff";
import { SCORE_VERSION } from "./score";
import { diffChanges, type SimChanges, type SimDiff } from "./simulation";
import type { SynergyCard } from "./types";

/** Inhalt eines Stands: nur die Unterschiede zum Deck, mit vollständigen Daten der hinzugefügten Karten. */
interface SavedChanges {
  added: SynergyCard[];
  removed: Array<{ name: string; count: number }>;
  swaps: SimDiff["swaps"];
  commanders?: string[];
  /** Synergie-Score beim Speichern, zum Vergleichen in der Liste. */
  score?: number;
  /** Berechnungsweise von `score`; fehlt bei Ständen aus der ersten Fassung. */
  scoreVersion?: number;
}

export interface SavedSim {
  name: string;
  data: SavedChanges;
  updatedAt: number;
}

export const MAX_SIM_NAME = 80;

export function toSavedChanges(base: SynergyCard[], changes: SimChanges, score: number): SavedChanges {
  const diff = diffChanges(base, changes);
  return { added: changes.added, removed: diff.removed.map(({ name, count }) => ({ name, count })), swaps: diff.swaps, score, scoreVersion: SCORE_VERSION, ...(changes.commanders ? { commanders: changes.commanders } : {}) };
}

/** Wendet einen Stand auf das heutige Deck an; was nicht mehr passt, steht in `skipped`. */
export function restoreSim(sim: SavedSim, base: SynergyCard[], owned: Set<string>, format: DeckRecord["format"]): ImportPlan {
  const cards = new Map(sim.data.added.map(card => [card.id, { ...card, isOwned: owned.has(card.id) }]));
  const plan = planImport({ deckName: null, ...sim.data }, base, id => cards.get(id), format);
  const { commanders } = sim.data;
  return commanders ? { ...plan, changes: { ...plan.changes, commanders } } : plan;
}

/** Name für einen Stand ohne eigenen Namen: Datum und Uhrzeit, bei Gleichstand durchnummeriert. */
export function defaultSimName(taken: string[], now = new Date()): string {
  const name = `Simulation ${now.toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}`;
  let result = name;
  for (let i = 2; taken.includes(result); i += 1) result = `${name} (${i})`;
  return result;
}

function table() {
  if (!supabase) throw new Error("Speichern ist ohne Anmeldung nicht möglich.");
  return supabase.from("deck_simulations");
}

function check(error: { message: string; code?: string } | null) {
  if (!error) return;
  if (error.code === "PGRST205" || error.code === "42P01") throw new Error("Die Datenbank ist dafür noch nicht eingerichtet (Migration 20261226000000_simulations.sql fehlt).");
  if (error.code === "23503") throw new Error("Dieses Deck ist noch nicht gespeichert. Speichere zuerst das Deck, dann den Simulationsstand.");
  throw new Error(error.message);
}

export async function loadSims(uid: string, deckId: string): Promise<SavedSim[]> {
  const { data, error } = await table().select("name, data, updated_at").eq("user_id", uid).eq("deck_id", deckId).order("updated_at", { ascending: false });
  check(error);
  return ((data ?? []) as Array<{ name: string; data: SavedChanges; updated_at: number }>).map(row => ({ name: row.name, data: row.data, updatedAt: row.updated_at }));
}

/** Speichert einen Stand; ein vorhandener mit demselben Namen wird überschrieben. */
export async function saveSim(uid: string, deckId: string, sim: SavedSim) {
  const { error } = await table().upsert(
    { user_id: uid, deck_id: deckId, name: sim.name, data: cleanRecord(sim.data), updated_at: sim.updatedAt },
    { onConflict: "user_id,deck_id,name" }
  );
  check(error);
}

export async function deleteSim(uid: string, deckId: string, name: string) {
  const { error } = await table().delete().eq("user_id", uid).eq("deck_id", deckId).eq("name", name);
  check(error);
}
