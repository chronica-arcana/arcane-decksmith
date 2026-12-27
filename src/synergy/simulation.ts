import type { SynergyCard } from "./types";

/**
 * Der Simulationsmodus speichert nur Änderungen gegenüber dem echten Deck. Ändert sich das Deck
 * im Hauptfenster, bleiben sie erhalten und werden einfach auf den neuen Stand angewendet.
 */
export interface SimChanges {
  added: SynergyCard[];
  removed: Record<string, number>;
  /** Zugeordnete Tauschpaare: Karten-ID alt → neu. */
  swaps: Array<{ from: string; to: string }>;
  /** Kommandanten (Karten-IDs) laut importierter Deckliste; fehlt, wenn die des Decks gelten. */
  commanders?: string[];
}

export interface SimState {
  active: boolean;
  present: SimChanges;
  past: SimChanges[];
  future: SimChanges[];
}

export type SimAction =
  | { type: "start" }
  | { type: "stop" }
  | { type: "add"; card: SynergyCard }
  | { type: "remove"; id: string }
  | { type: "replace"; id: string; card: SynergyCard; commander?: boolean }
  /** Übernimmt eingelesene Änderungen als einen rückgängig machbaren Schritt; startet die Simulation bei Bedarf. */
  | { type: "import"; changes: SimChanges }
  | { type: "undo" }
  | { type: "redo" };

export const NO_CHANGES: SimChanges = { added: [], removed: {}, swaps: [] };
export const INITIAL_SIM: SimState = { active: false, present: NO_CHANGES, past: [], future: [] };

export function addCard(changes: SimChanges, card: SynergyCard): SimChanges {
  // Eine zuvor entfernte Karte kommt einfach zurück
  if ((changes.removed[card.id] ?? 0) > 0) {
    const removed = { ...changes.removed, [card.id]: changes.removed[card.id] - 1 };
    if (removed[card.id] === 0) delete removed[card.id];
    return { ...changes, removed, swaps: changes.swaps.filter(swap => swap.from !== card.id) };
  }
  const existing = changes.added.find(item => item.id === card.id);
  return {
    ...changes,
    added: existing
      ? changes.added.map(item => (item === existing ? { ...item, count: item.count + 1 } : item))
      : [...changes.added, { ...card, count: 1, isSimulated: true }]
  };
}

export function removeCard(changes: SimChanges, id: string): SimChanges {
  const added = changes.added.find(item => item.id === id);
  if (added) {
    const last = added.count === 1;
    return {
      ...changes,
      added: last ? changes.added.filter(item => item !== added) : changes.added.map(item => (item === added ? { ...item, count: item.count - 1 } : item)),
      swaps: last ? changes.swaps.filter(swap => swap.to !== id) : changes.swaps
    };
  }
  return { ...changes, removed: { ...changes.removed, [id]: (changes.removed[id] ?? 0) + 1 } };
}

export function simReducer(state: SimState, action: SimAction): SimState {
  const commit = (present: SimChanges): SimState => ({ ...state, present, past: [...state.past, state.present], future: [] });
  switch (action.type) {
    case "start":
      return { ...INITIAL_SIM, active: true };
    case "import":
      return state.active ? commit(action.changes) : { ...INITIAL_SIM, active: true, present: action.changes, past: [NO_CHANGES] };
    case "stop":
      return INITIAL_SIM;
    case "undo":
      return state.past.length === 0
        ? state
        : { ...state, present: state.past.at(-1)!, past: state.past.slice(0, -1), future: [state.present, ...state.future] };
    case "redo":
      return state.future.length === 0
        ? state
        : { ...state, present: state.future[0], past: [...state.past, state.present], future: state.future.slice(1) };
  }
  if (!state.active) return state;
  switch (action.type) {
    case "add":
      return commit(addCard(state.present, action.card));
    case "remove":
      return commit(removeCard(state.present, action.id));
    case "replace": {
      if (action.id === action.card.id) return state;
      // Ersetzt man eine bereits getauschte Karte erneut, bleibt das Paar „Original → neueste Karte“
      const origin = state.present.swaps.find(swap => swap.to === action.id)?.from ?? action.id;
      const wasAdded = state.present.added.some(item => item.id === action.id);
      const next = addCard(removeCard(state.present, action.id), { ...action.card, isCommander: action.commander === true });
      const paired = !wasAdded || origin !== action.id;
      const isAddition = next.added.some(item => item.id === action.card.id);
      if (action.commander && next.commanders) next.commanders = next.commanders.map(id => (id === action.id ? action.card.id : id));
      return commit(paired && isAddition ? { ...next, swaps: [...next.swaps.filter(swap => swap.from !== origin), { from: origin, to: action.card.id }] } : next);
    }
  }
}

export function applyChanges(base: SynergyCard[], changes: SimChanges): SynergyCard[] {
  const result = base
    .map(card => ({ ...card, count: card.count - (changes.removed[card.id] ?? 0) }))
    .filter(card => card.count > 0);
  for (const added of changes.added) {
    const existing = result.find(card => card.id === added.id);
    if (existing) existing.count += added.count;
    else result.push({ ...added });
  }
  const { commanders } = changes;
  return commanders ? result.map(card => ({ ...card, isCommander: commanders.includes(card.id) })) : result;
}

export interface SimDiff {
  added: Array<{ id: string; name: string; count: number; isOwned: boolean; price?: number }>;
  removed: Array<{ id: string; name: string; count: number }>;
  swaps: Array<{ from: string; to: string }>;
}

/** Tatsächliche Unterschiede zum aktuellen Deck (Namen statt IDs, alphabetisch). */
export function diffChanges(base: SynergyCard[], changes: SimChanges): SimDiff {
  const byId = new Map(base.map(card => [card.id, card]));
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "de");
  const removed = Object.entries(changes.removed)
    .map(([id, count]) => ({ id, name: byId.get(id)?.name ?? id, count: Math.min(count, byId.get(id)?.count ?? 0) }))
    .filter(item => item.count > 0)
    .sort(byName);
  const added = changes.added
    .map(card => ({ id: card.id, name: card.name, count: card.count, isOwned: card.isOwned, ...(card.price !== undefined ? { price: card.price } : {}) }))
    .sort(byName);
  const swaps = changes.swaps.flatMap(swap => {
    const from = removed.find(item => item.id === swap.from);
    const to = added.find(item => item.id === swap.to);
    return from && to ? [{ from: from.name, to: to.name }] : [];
  });
  return { added, removed, swaps };
}

export const hasChanges = (diff: SimDiff) => diff.added.length > 0 || diff.removed.length > 0;
