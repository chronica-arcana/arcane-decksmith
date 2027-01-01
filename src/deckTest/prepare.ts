import { gapsOf } from "../../worker/game/src/automationGaps.js";
import { factsOfCard } from "../../worker/game/src/cardFacts.js";
import type { SimCard, SimDeck, SimFacts } from "../../worker/game/src/simulate.js";
import { playablePrecons } from "../botDecks";
import { loadPreconDeck, loadPreconDeckList } from "../precons";
import { getCardsByNames, getScryfallCardsByIds, normalizeCard, type ScryfallCard } from "../scryfall";
import type { DeckRecord } from "../types";

/** So viele verschiedene fertige Decks stehen als Gegner bereit; je Partie werden drei ausgelost. */
export const OPPONENTS = 12;

export type Swap = { out: string; in: string };
export type Setup = { deck: SimDeck; other: SimDeck | null; opponents: SimDeck[]; facts: SimFacts };

export class DeckTestError extends Error {}

function simCard(card: ScryfallCard, count: number): SimCard {
  const record = normalizeCard(card);
  return {
    id: card.id,
    oracleId: card.oracle_id ?? null,
    name: card.name,
    count,
    typeLine: record.typeLine ?? "",
    manaValue: record.manaValue ?? 0,
    manaCost: record.manaCost ?? "",
    oracleText: record.oracleText ?? "",
    imageUri: null
  };
}

/** Gleichmäßig über die Jahre verteilt, damit alte und neue Decks gleich oft vorkommen. */
export function spread<T>(items: T[], n: number): T[] {
  if (items.length <= n) return items;
  return Array.from({ length: n }, (_, i) => items[Math.floor(((i + 0.5) * items.length) / n)]);
}

/** Ersetzt Karten im Deck (je Eintrag eine Kopie). Ländernamen und Karten, die fehlen, werden gemeldet. */
export function applySwaps(deck: SimDeck, swaps: Swap[], cards: Map<string, SimCard>): SimDeck {
  const main = deck.main.map(card => ({ ...card }));
  for (const swap of swaps) {
    const old = main.find(card => card.name === swap.out && card.count > 0);
    const fresh = cards.get(swap.in);
    if (!old) throw new DeckTestError(`„${swap.out}“ ist nicht (mehr) im Deck.`);
    if (!fresh) throw new DeckTestError(`„${swap.in}“ wurde nicht gefunden. Bitte den englischen Namen angeben.`);
    old.count -= 1;
    const same = main.find(card => card.name === fresh.name);
    if (same) same.count += 1;
    else main.push({ ...fresh, count: 1 });
  }
  return { ...deck, deckId: `${deck.deckId}-b`, main: main.filter(card => card.count > 0) };
}

/** Karten des Decks, deren Text das Spiel noch nicht vollständig umsetzt: Der Bot spielt sie nur teilweise oder gar nicht. */
export const incompleteCards = (deck: SimDeck): string[] =>
  [...deck.commanders, ...deck.main].filter(card => gapsOf({ name: card.name, type: card.typeLine, text: card.oracleText, manaCost: card.manaCost }).length > 0).map(card => card.name);

/** Lädt alles für den Test: Karten des Decks, Vergleichsdeck oder Austauschkarten und fertige Commander-Decks als Gegner. */
export async function prepareTest(
  deck: DeckRecord,
  { other = null, swaps = [], onStep }: { other?: DeckRecord | null; swaps?: Swap[]; onStep?: (text: string) => void } = {}
): Promise<Setup> {
  onStep?.("Gegner werden geladen …");
  const chosen = spread(playablePrecons(await loadPreconDeckList()), OPPONENTS);
  const precons = (await Promise.all(chosen.map(summary => loadPreconDeck(summary).catch(() => null)))).filter(item => item !== null);
  if (precons.length < 3) throw new DeckTestError("Die Gegner-Decks sind gerade nicht erreichbar. Bitte später erneut versuchen.");

  onStep?.("Karten werden geladen …");
  const ids = new Set<string>();
  for (const record of [deck, other]) {
    if (!record) continue;
    for (const id of [...record.commanderIds, ...record.cards.map(card => card.id)]) ids.add(id);
  }
  for (const precon of precons) for (const row of precon.rows) if (row.scryfallId) ids.add(row.scryfallId);
  const extra = swaps.length > 0 ? await getCardsByNames(swaps.map(swap => swap.in)) : [];
  for (const card of extra) ids.add(card.id);
  const { cards } = await getScryfallCardsByIds([...ids]);
  const byId = new Map(cards.map(card => [card.id, card]));
  const facts: SimFacts = new Map(cards.map(card => [card.id, factsOfCard(card)]));

  const own = (record: DeckRecord): SimDeck => {
    const missing = [...record.commanderIds, ...record.cards.map(card => card.id)].filter(id => !byId.has(id));
    if (missing.length > 0) throw new DeckTestError(`${missing.length} Karte${missing.length === 1 ? "" : "n"} von „${record.name}“ konnte${missing.length === 1 ? "" : "n"} nicht geladen werden.`);
    return {
      deckId: record.id,
      name: record.name,
      commanders: record.commanderIds.map(id => simCard(byId.get(id)!, 1)),
      main: record.cards.filter(card => card.count > 0).map(card => simCard(byId.get(card.id)!, card.count)),
      sideboard: []
    };
  };
  const mine = own(deck);
  // Der eingegebene Name kann in Groß-/Kleinschreibung abweichen oder nur die Vorderseite nennen
  const named = new Map(extra.flatMap(card => {
    const full = byId.get(card.id);
    return full ? [[full.name.toLowerCase(), simCard(full, 1)] as const, [full.name.split(" // ")[0].toLowerCase(), simCard(full, 1)] as const] : [];
  }));
  const second = other ? own(other) : swaps.length > 0
    ? applySwaps(mine, swaps, new Map(swaps.flatMap(swap => {
        const card = named.get(swap.in.trim().toLowerCase());
        return card ? [[swap.in, card] as const] : [];
      })))
    : null;

  const opponents = precons.flatMap(precon => {
    const rows = precon.rows.filter(row => row.section !== "sideboard");
    const card = (row: (typeof rows)[number]) => (row.scryfallId && byId.has(row.scryfallId) ? simCard(byId.get(row.scryfallId)!, row.count) : null);
    const commanders = rows.filter(row => row.section === "commander").map(card);
    const main = rows.filter(row => row.section === "main").map(card);
    if (commanders.includes(null) || commanders.length === 0 || main.filter(item => item === null).length > 3) return [];
    return [{ deckId: `precon:${precon.fileName}`, name: precon.name, commanders: commanders as SimCard[], main: main.filter(item => item !== null), sideboard: [] }];
  });
  if (opponents.length < 3) throw new DeckTestError("Die Karten der Gegner-Decks konnten nicht geladen werden. Bitte später erneut versuchen.");
  return { deck: mine, other: second, opponents, facts };
}
