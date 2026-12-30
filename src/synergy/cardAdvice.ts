import { postAiWorker } from "../aiWorker";
import { getCardsByNames, normalizeCard, searchCards } from "../scryfall";
import type { CardRecord, DeckRecord } from "../types";
import { synergyId, toSynergyCard } from "./deckInput";
import type { SynergyCard } from "./types";

/**
 * KI-Beratung bei der Kartensuche. Die KI nennt nie direkt das Ergebnis, weil sie Karten und Fähigkeiten erfinden kann:
 * 1. Sie übersetzt den Wunsch in Scryfall-Suchen und Namensideen.
 * 2. Scryfall liefert dazu echte Karten, gefiltert nach Format, Farben und Deckinhalt.
 * 3. Sie wählt aus diesen Karten anhand des echten Regeltexts aus und begründet die Wahl.
 */

export const MAX_WISH = 500;
/** Mehr Kandidaten sprengen das Minutenlimit des KI-Dienstes. */
const MAX_CANDIDATES = 24;
const PER_QUERY = 12;
const MAX_TEXT = 320;

export interface AdviceRequest {
  wish: string;
  /** Karte, die ersetzt werden soll. */
  reference: SynergyCard | null;
  onlyOwned: boolean;
}

export interface AdviceContext {
  format: DeckRecord["format"];
  cards: SynergyCard[];
  owned: Set<string>;
  /** Karte darf (z. B. wegen Singleton) nicht noch einmal ins Deck. */
  blocked: (card: SynergyCard) => boolean;
}

export interface AdviceResult {
  suggestions: Array<{ card: SynergyCard; reason: string }>;
  /** `false`: Die Auswahl der KI ist ausgefallen, gezeigt werden die Suchtreffer ohne Begründung. */
  ranked: boolean;
}

/** Erlaubte Farben: Identität des Commanders, sonst alle Farben des Decks. `null` ohne Einschränkung. */
export function adviceColors(cards: SynergyCard[], format: DeckRecord["format"]): string[] | null {
  const commanders = format === "commander" ? cards.filter(card => card.isCommander) : [];
  const source = commanders.length > 0 ? commanders : cards;
  if (source.length === 0) return null;
  const colors = new Set(source.flatMap(card => card.colorIdentity));
  return commanders.length === 0 && colors.size === 0 ? null : [...colors];
}

const describe = (card: SynergyCard) => ({ name: card.name, type: card.typeLine, cost: card.manaCost, text: card.oracleText.slice(0, MAX_TEXT) });

const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim() !== "") : []);

/** „Kein Treffer“ und ungültige Suchen (404/400) sind hier kein Fehler: Es gibt mehrere Suchen. */
async function trySearch(query: string): Promise<{ cards: CardRecord[]; failed: boolean }> {
  try {
    return { cards: (await searchCards(query, "edhrec")).map(card => normalizeCard(card)), failed: false };
  } catch (error) {
    return { cards: [], failed: !(error instanceof Error && /40[04]/.test(error.message)) };
  }
}

async function findCandidates(request: AdviceRequest, context: AdviceContext, triedQueries: string[]) {
  const colors = adviceColors(context.cards, context.format);
  const commander = context.cards.filter(card => card.isCommander).map(card => card.name);
  const plan = (await postAiWorker("/card-advice", {
    step: "search",
    wish: request.wish,
    reference: request.reference ? describe(request.reference) : null,
    format: context.format,
    commander,
    tried: triedQueries
  })) as { queries?: unknown; names?: unknown };
  const queries = strings(plan.queries);
  const limits = [`legal:${context.format}`, "game:paper", ...(colors ? [`id<=${colors.length > 0 ? colors.join("") : "c"}`] : [])].join(" ");

  const allowed = (record: CardRecord): SynergyCard | null => {
    const card = toSynergyCard(record, { isOwned: context.owned.has(synergyId(record.name)) });
    if (card.id === request.reference?.id || context.blocked(card)) return null;
    if (request.onlyOwned && !card.isOwned) return null;
    if (record.legalities?.[context.format] !== "legal") return null;
    if (colors && card.colorIdentity.some(color => !colors.includes(color))) return null;
    return card;
  };

  const lists: SynergyCard[][] = [];
  let failures = 0;
  for (const query of queries) {
    const { cards, failed } = await trySearch(`(${query}) ${limits}`);
    if (failed) failures += 1;
    lists.push(cards.map(allowed).filter(card => card !== null).slice(0, PER_QUERY));
  }
  const names = strings(plan.names);
  if (names.length > 0) {
    try {
      lists.push((await getCardsByNames(names)).map(allowed).filter(card => card !== null));
    } catch {
      failures += 1;
    }
  }
  const requests = queries.length + (names.length > 0 ? 1 : 0);
  if (requests > 0 && failures === requests) {
    throw new Error("Scryfall ist gerade nicht erreichbar. Bitte versuche es gleich noch einmal.");
  }

  // Reihum aus jeder Suche nehmen, damit eine breite Suche die genaue nicht verdrängt
  const found = new Map<string, SynergyCard>();
  for (let rank = 0; rank < Math.max(0, ...lists.map(list => list.length)); rank += 1) {
    for (const list of lists) {
      const card = list[rank];
      if (card && found.size < MAX_CANDIDATES) found.set(card.id, card);
    }
  }
  return { candidates: [...found.values()], queries };
}

export async function adviseCards(request: AdviceRequest, context: AdviceContext): Promise<AdviceResult> {
  let { candidates, queries } = await findCandidates(request, context, []);
  // Zu enge oder ungültige Suchen: die KI einmal breiter suchen lassen
  if (candidates.length === 0) ({ candidates, queries } = await findCandidates(request, context, queries));
  if (candidates.length === 0) return { suggestions: [], ranked: true };

  try {
    const answer = (await postAiWorker("/card-advice", {
      step: "choose",
      wish: request.wish,
      reference: request.reference ? describe(request.reference) : null,
      format: context.format,
      commander: context.cards.filter(card => card.isCommander).map(card => card.name),
      candidates: candidates.map(describe)
    })) as { picks?: unknown };
    const suggestions = new Map<string, { card: SynergyCard; reason: string }>();
    for (const pick of Array.isArray(answer.picks) ? (answer.picks as Array<{ nr?: unknown; reason?: unknown }>) : []) {
      const card = typeof pick?.nr === "number" ? candidates[pick.nr - 1] : undefined;
      if (card && !suggestions.has(card.id)) suggestions.set(card.id, { card, reason: typeof pick.reason === "string" ? pick.reason : "" });
    }
    return { suggestions: [...suggestions.values()], ranked: true };
  } catch {
    return { suggestions: candidates.slice(0, 8).map(card => ({ card, reason: "" })), ranked: false };
  }
}
