/** Typen für den Deck-Test im Browser (`src/deckTest`). */
export type SimCard = { id: string; oracleId: string | null; name: string; count: number; typeLine: string; manaValue: number; manaCost: string; oracleText: string; imageUri: string | null };
export type SimDeck = { deckId: string; name: string; commanders: SimCard[]; main: SimCard[]; sideboard: SimCard[] };
export type SimFacts = Map<string, unknown>;
export type SimResult = {
  won: boolean;
  draw: boolean;
  rounds: number;
  place: number;
  reason: string;
  seen: string[];
  cast: string[];
  lands: number[];
  first: boolean;
  table: string[];
  misses: string[];
  error?: string;
};
export const SEEN_ROUND: number;
export const MAX_ROUNDS: number;
export function slotsOf(deck: SimDeck): string[];
export function simulateGame(input: {
  deck: SimDeck;
  opponents: SimDeck[];
  facts: SimFacts;
  seed: number;
  table?: number;
  format?: string;
  defCache?: Map<string, unknown> | null;
  slots?: string[] | null;
}): SimResult;
