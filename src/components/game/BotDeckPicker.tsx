import { useEffect, useState } from "react";
import { PRECON_PREFIX, RANDOM_PRECON, playablePrecons } from "../../botDecks";
import type { GameApi, RoomFormat } from "../../gameClient";
import { loadPreconDeckList, type PreconDeckSummary } from "../../precons";
import type { DeckRecord } from "../../types";
import DeckPicker, { type DeckPickerResult } from "./DeckPicker";

type Source = "random" | "precon" | "own";
const SOURCES: Array<[Source, string]> = [["random", "Zufällig"], ["precon", "Fertiges Deck"], ["own", "Eigenes Deck"]];

/** Deck eines Bots: ein zufälliges oder gewähltes fertiges Commander-Deck (muss nicht in der Sammlung sein) oder eines der eigenen Decks. */
export default function BotDeckPicker(props: {
  label: string;
  decks: DeckRecord[];
  format: RoomFormat;
  api: GameApi;
  onChange: (result: DeckPickerResult) => void;
}) {
  const { label, format, onChange } = props;
  const [source, setSource] = useState<Source>("random");
  const [precons, setPrecons] = useState<PreconDeckSummary[] | null>(null);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const preconFormat = format === "commander"; // fertige Decks gibt es nur für Commander
  const shown = preconFormat ? source : "own";

  useEffect(() => {
    if (shown === "random") onChange({ deckId: RANDOM_PRECON, ok: true });
    if (shown === "precon") onChange(fileName ? { deckId: PRECON_PREFIX + fileName, ok: true } : { deckId: null, ok: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, fileName]);

  useEffect(() => {
    if (shown !== "precon" || precons) return undefined;
    let active = true;
    loadPreconDeckList()
      .then(list => active && setPrecons(playablePrecons(list)))
      .catch(cause => active && setError(cause instanceof Error ? cause.message : "Die fertigen Decks konnten nicht geladen werden."));
    return () => {
      active = false;
    };
  }, [shown, precons]);

  return (
    <div className="bot-deck">
      {preconFormat && (
        <div className="game-field" role="group" aria-label={label}>
          <span className="game-field-label">{label}</span>
          <div className="segmented">
            {SOURCES.map(([value, text]) => (
              <button key={value} type="button" aria-pressed={value === shown} onClick={() => setSource(value)}>{text}</button>
            ))}
          </div>
        </div>
      )}
      {shown === "random" && <p className="muted">Der Bot bekommt ein zufälliges fertiges Commander-Deck.</p>}
      {shown === "precon" && (
        <div className="game-field">
          <select aria-label={`${label}: fertiges Deck`} value={fileName} onChange={event => setFileName(event.target.value)}>
            <option value="">{precons ? "Fertiges Deck wählen …" : "Wird geladen …"}</option>
            {(precons ?? []).map(deck => (
              <option key={deck.fileName} value={deck.fileName}>{deck.name} ({deck.releaseDate.slice(0, 4)})</option>
            ))}
          </select>
          {error && <div className="error" role="alert">{error}</div>}
        </div>
      )}
      {shown === "own" && <DeckPicker {...props} label={preconFormat ? `${label}: eigenes Deck` : label} />}
    </div>
  );
}
