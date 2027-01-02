import { useEffect, useState } from "react";
import type { CardReport, CardReports, GameApi } from "../../gameClient";

const asText = (report: CardReport) => `Karte spielt falsch: ${report.card}\n${report.note ? `Hinweis: ${report.note}\n` : ""}${report.situation}`;

/** Gemeldete Karten („Karte spielt falsch“): eigene, beim Betreiber die aller Konten. Ohne Meldungen bleibt der Bereich weg. */
export default function ReportsPanel({ api }: { api: GameApi }) {
  const [data, setData] = useState<CardReports | null>(null);
  const [copied, setCopied] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [showDone, setShowDone] = useState(true);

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
  /** Ändert auf dem Server und lädt danach neu, damit Status und Issue stimmen. */
  const change = async (id: string, action: () => Promise<unknown>) => {
    setBusy(id);
    setError("");
    try {
      await action();
      setData(await api.getReports());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Die Meldung konnte nicht geändert werden.");
    } finally {
      setBusy("");
    }
  };
  const open = data.entries.filter(report => !report.done);
  const shown = showDone ? data.entries : open;

  return (
    <details className="panel game-history game-reports">
      <summary>
        <strong>Gemeldete Karten</strong>
        <span className="muted">{open.length} offen, {data.entries.length - open.length} erledigt · {data.all ? "von allen Spielern" : "von dir"}</span>
      </summary>
      <div className="game-reports-head">
        <button type="button" className="secondary" disabled={open.length === 0} onClick={() => void copy("alle", open.map(asText).join("\n\n"))}>{copied === "alle" ? "Kopiert" : "Offene kopieren"}</button>
        <label className="game-reports-filter">
          <input type="checkbox" checked={showDone} onChange={event => setShowDone(event.target.checked)} /> Erledigte anzeigen
        </label>
        {!data.all && <small className="muted">Deine Konto-ID: {data.you}</small>}
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      <ul aria-label="Gemeldete Karten">
        {shown.map(report => (
          <li key={report.id}>
            <div>
              <strong>{report.card}</strong> <span className={`game-report-status ${report.done ? "done" : "open"}`}>{report.done ? "Erledigt" : "Offen"}</span>
              <small className="muted">
                {new Date(report.at).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" })}
                {data.all && report.issue && <> · <a href={report.issue.url} target="_blank" rel="noreferrer">Issue #{report.issue.number}</a></>}
              </small>
              {report.note && <p>{report.note}</p>}
              <details>
                <summary>Spielsituation</summary>
                <pre>{report.situation}</pre>
              </details>
            </div>
            <span className="game-report-actions">
              <button type="button" className="secondary" onClick={() => void copy(report.id, asText(report))}>{copied === report.id ? "Kopiert" : "Kopieren"}</button>
              {data.all && !report.issue && (
                <button type="button" className="secondary" disabled={busy !== ""} onClick={() => void change(report.id, () => api.openReportIssue(report.id))}>Issue anlegen</button>
              )}
              {data.all && (
                <button type="button" className="secondary" disabled={busy !== ""} onClick={() => void change(report.id, () => api.setReportDone(report.id, !report.done))}>{report.done ? "Wieder öffnen" : "Als erledigt markieren"}</button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
