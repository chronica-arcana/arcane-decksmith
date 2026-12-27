import { useEffect, useMemo, useState } from "react";
import type { CardRecord, DeckRecord } from "../types";
import { BUNDLED_GAME_CHANGERS, type BracketResult, type GameChangerList } from "./bracket";
import { cachedCards, deckBracket, fetchCardsById, fetchMissingCards, loadGameChangers } from "./deckBracket";
import { missingCardIds, missingPowerIds } from "./deckInput";

export function useGameChangers(): GameChangerList {
  const [list, setList] = useState<GameChangerList>(BUNDLED_GAME_CHANGERS);
  useEffect(() => {
    let cancelled = false;
    void loadGameChangers().then(loaded => { if (!cancelled) setList(loaded); });
    return () => { cancelled = true; };
  }, []);
  return list;
}

/** Ergänzt den Kartenpool um fehlende Regeltexte des Decks. */
export function useCompletePool(deck: DeckRecord | null, pool: CardRecord[]): { pool: CardRecord[]; incomplete: boolean } {
  const [fetched, setFetched] = useState<CardRecord[]>(cachedCards);
  const [failed, setFailed] = useState(false);
  const complete = useMemo(() => (fetched.length > 0 ? [...fetched, ...pool] : pool), [fetched, pool]);
  const missing = useMemo(() => (deck ? missingCardIds(deck, complete).sort().join(",") : ""), [deck, complete]);
  useEffect(() => {
    if (!missing || !deck) return;
    let cancelled = false;
    void fetchMissingCards(deck, complete).then(ok => {
      if (cancelled) return;
      setFailed(!ok);
      // Nur bei neuen Karten aktualisieren, sonst entstünde bei unbekannten IDs eine Schleife
      setFetched(current => (cachedCards().length > current.length ? cachedCards() : current));
    });
    return () => { cancelled = true; };
    // Nur eine geänderte Fehlliste löst einen neuen Abruf aus
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing]);
  return { pool: complete, incomplete: failed && missing !== "" };
}

/** Lädt die Stärke älterer Karteneinträge einmal nach; bis dahin und ohne Netz gilt eine Schätzung nach Manabetrag. */
export function usePowerValues(deck: DeckRecord, pool: CardRecord[]): CardRecord[] {
  const [fetched, setFetched] = useState<CardRecord[]>([]);
  const missing = useMemo(() => missingPowerIds(deck, pool).sort().join(","), [deck, pool]);
  useEffect(() => {
    if (!missing) return;
    let cancelled = false;
    void fetchCardsById(missing.split(",")).then(cards => { if (!cancelled && cards.length > 0) setFetched(cards); });
    return () => { cancelled = true; };
  }, [missing]);
  return useMemo(() => (fetched.length > 0 ? [...fetched, ...pool] : pool), [fetched, pool]);
}

export function useDeckBracket(deck: DeckRecord | null, pool: CardRecord[]): BracketResult | null {
  const gameChangers = useGameChangers();
  const complete = useCompletePool(deck?.format === "commander" ? deck : null, pool);
  return useMemo(() => (deck ? deckBracket(deck, complete.pool, gameChangers) : null), [deck, complete.pool, gameChangers]);
}
