import { useEffect, useState } from "react";
import type { GameApi, HistoryEntry } from "../../gameClient";

const FORMATS = { standard: "Standard", commander: "Commander" } as const;

/** Verlauf der letzten Spiele (bis zu 50) mit einfacher Bilanz. */
export default function HistoryPanel({ api }: { api: GameApi }) {
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api
      .getHistory()
      .then(list => active && setEntries(list))
      .catch(() => active && setError("Der Verlauf konnte nicht geladen werden."));
    return () => {
      active = false;
    };
  }, [api]);

  if (error) return <div className="panel"><div className="error" role="alert">{error}</div></div>;
  if (!entries) return null;

  const played = entries.filter(entry => !entry.aborted);
  const wins = played.filter(entry => entry.won).length;
  const losses = played.length - wins;

  if (entries.length === 0) return <p className="muted">Noch keine Spiele gespielt.</p>;

  return (
    <details className="panel game-history">
      <summary>
        <strong>Letzte Spiele</strong>
        <span className="muted">{wins} {wins === 1 ? "Sieg" : "Siege"}, {losses} {losses === 1 ? "Niederlage" : "Niederlagen"}</span>
      </summary>
      <ul aria-label="Spielverlauf">
        {entries.map(entry => (
          <li key={entry.id}>
            <span className={`game-result${entry.aborted ? "" : entry.won ? " won" : " lost"}`}>{entry.aborted ? "abgebrochen" : entry.won ? "Sieg" : "Niederlage"}</span>
            <div>
              {entry.players.map(player => `${player.name} (${player.deckName})`).join(" gegen ")}
              <small className="muted">
                {new Date(entry.endedAt).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" })} · {FORMATS[entry.format]} · {entry.turns} Züge
              </small>
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}
