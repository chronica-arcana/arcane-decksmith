import { useEffect, useState } from "react";
import type { CardReport, CardReports, GameApi } from "../../gameClient";

const asText = (report: CardReport) => `Karte spielt falsch: ${report.card}\n${report.note ? `Hinweis: ${report.note}\n` : ""}${report.situation}`;

/** Gemeldete Karten („Karte spielt falsch“): eigene, beim Betreiber die aller Konten. Ohne Meldungen bleibt der Bereich weg. */
export default function ReportsPanel({ api }: { api: GameApi }) {
  const [data, setData] = useState<CardReports | null>(null);
  const [copied, setCopied] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    // Ein älterer Spielserver kennt die Meldungen nicht: dann fehlt der Bereich einfach
    api.getReports().then(result => active && setData(result)).catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api]);

  if (!data || data.entries.length === 0) return null;

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
    } catch {
      setError("Kopieren ist in diesem Browser nicht möglich. Bitte den Text markieren.");
    }
  };
  const finish = async (id: string) => {
    try {
      await api.finishReport(id);
      setData(current => current && { ...current, entries: current.entries.filter(entry => entry.id !== id) });
    } catch {
      setError("Die Meldung konnte nicht gelöscht werden.");
    }
  };

  return (
    <details className="panel game-history game-reports">
      <summary>
        <strong>Gemeldete Karten</strong>
        <span className="muted">{data.entries.length} {data.all ? "von allen Spielern" : "von dir"}</span>
      </summary>
      <div className="game-reports-head">
        <button type="button" className="secondary" onClick={() => void copy("alle", data.entries.map(asText).join("\n\n"))}>{copied === "alle" ? "Kopiert" : "Alle kopieren"}</button>
        {!data.all && <small className="muted">Deine Konto-ID: {data.you}</small>}
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      <ul aria-label="Gemeldete Karten">
        {data.entries.map(report => (
          <li key={report.id}>
            <div>
              <strong>{report.card}</strong>
              <small className="muted">{new Date(report.at).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" })}</small>
              {report.note && <p>{report.note}</p>}
              <details>
                <summary>Spielsituation</summary>
                <pre>{report.situation}</pre>
              </details>
            </div>
            <span className="game-report-actions">
              <button type="button" className="secondary" onClick={() => void copy(report.id, asText(report))}>{copied === report.id ? "Kopiert" : "Kopieren"}</button>
              <button type="button" className="secondary" onClick={() => void finish(report.id)}>Erledigt</button>
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
