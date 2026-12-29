import { useEffect, useRef, useState, type FormEvent } from "react";
import { useDialogA11y } from "../../components/useDialogA11y";
import { showToast } from "../../toast";
import { defaultSimName, deleteSim, loadSims, MAX_SIM_NAME, saveSim, type SavedSim } from "../savedSims";
import { SCORE_VERSION } from "../score";

const total = (list: Array<{ count: number }>) => list.reduce((sum, item) => sum + item.count, 0);
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Simulationsstände eines Decks speichern (Name freiwillig), laden und löschen. */
export default function SimsDialog({ uid, deckId, current, currentName, unsaved, onSaved, onLoad, onDeleted, onExport, onClose }: {
  uid: string;
  deckId: string;
  /** Aktuelle Änderungen; `null`, wenn es nichts zu speichern gibt. */
  current: SavedSim["data"] | null;
  /** Name des zuletzt geladenen oder gespeicherten Stands. */
  currentName: string | null;
  /** Das Laden würde ungesicherte Änderungen ersetzen. */
  unsaved: boolean;
  onSaved: (name: string) => void;
  /** Übernimmt den Stand und meldet, was nicht mehr zum Deck passt. */
  onLoad: (sim: SavedSim) => { applied: boolean; skipped: string[] };
  onDeleted: (name: string) => void;
  /** Änderungen als Text exportieren; fehlt, wenn es keine gibt. */
  onExport?: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useDialogA11y(ref, onClose);
  const [sims, setSims] = useState<SavedSim[] | null>(null);
  const [name, setName] = useState(currentName ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [report, setReport] = useState<{ applied: boolean; skipped: string[] } | null>(null);

  useEffect(() => {
    let open = true;
    loadSims(uid, deckId)
      .then(list => { if (open) setSims(list); })
      .catch((reason: unknown) => { if (open) setError(errorText(reason)); });
    return () => { open = false; };
  }, [uid, deckId]);

  const wanted = name.trim();
  const overwrites = Boolean(sims?.some(sim => sim.name === wanted));

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!current || !sims || busy) return;
    void run(async () => {
      const finalName = wanted || defaultSimName(sims.map(sim => sim.name));
      await saveSim(uid, deckId, { name: finalName, data: current, updatedAt: Date.now() });
      showToast(`„${finalName}“ gespeichert.`, "success");
      onSaved(finalName);
    });
  };
  const remove = (sim: SavedSim) => void run(async () => {
    await deleteSim(uid, deckId, sim.name);
    setSims(list => list?.filter(item => item !== sim) ?? null);
    setDeleting(null);
    onDeleted(sim.name);
  });
  const load = (sim: SavedSim) => {
    const result = onLoad(sim);
    if (result.skipped.length > 0) setReport(result);
    else onClose();
  };

  return (
    <div className="synergy-backdrop">
      <div ref={ref} className="synergy-dialog" role="dialog" aria-modal="true" aria-label="Gespeicherte Stände">
        <h2>Gespeicherte Stände</h2>
        {report ? (
          <>
            <p>{report.applied ? "Der Stand ist geladen. Diese Einträge passen nicht mehr zum Deck und wurden ausgelassen:" : "Nichts übernommen, denn kein Eintrag passt mehr zum Deck:"}</p>
            <ul>{report.skipped.map(entry => <li key={entry}>{entry}</li>)}</ul>
            <div className="synergy-dialog-actions"><button type="button" className="primary" onClick={onClose}>Fertig</button></div>
          </>
        ) : (
          <>
            {current && (
              <form className="synergy-sims-save" onSubmit={save}>
                <label htmlFor="synergy-sim-name">Name (freiwillig)</label>
                <div>
                  <input id="synergy-sim-name" value={name} maxLength={MAX_SIM_NAME} autoComplete="off" placeholder="Ohne Namen: Datum und Uhrzeit" onChange={event => setName(event.target.value)} />
                  <button type="submit" className="primary" disabled={!sims || busy}>{overwrites ? "Überschreiben" : "Speichern"}</button>
                </div>
              </form>
            )}
            {error && <p className="synergy-warning" role="alert">{error}</p>}
            {!sims && !error && <p className="synergy-note">Stände werden geladen…</p>}
            {sims?.length === 0 && <p className="synergy-note">Für dieses Deck ist noch kein Stand gespeichert.{!current && " Ändere im Simulationsmodus Karten, dann kannst du ihn hier speichern."}</p>}
            {sims && sims.length > 0 && (
              <>
                {unsaved && <p className="synergy-warning">Beim Laden werden deine ungespeicherten Änderungen ersetzt. „Rückgängig“ holt sie zurück.</p>}
                <ul className="synergy-sims" aria-label="Liste der Stände">
                  {sims.map(sim => (
                    <li key={sim.name}>
                      <div>
                        <b>{sim.name}</b>
                        <small>
                          +{total(sim.data.added)} / −{total(sim.data.removed)} Karten
                          {sim.data.score !== undefined && ` · Kompatibilität ${sim.data.score}${sim.data.scoreVersion === SCORE_VERSION ? "" : " (alte Berechnung)"}`}
                          {` · ${new Date(sim.updatedAt).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" })}`}
                        </small>
                      </div>
                      {deleting === sim.name ? (
                        <>
                          <button type="button" className="danger ghost" disabled={busy} onClick={() => remove(sim)}>Endgültig löschen</button>
                          <button type="button" className="secondary" onClick={() => setDeleting(null)}>Behalten</button>
                        </>
                      ) : (
                        <>
                          <button type="button" className="secondary" disabled={busy} aria-label={`„${sim.name}“ laden`} onClick={() => load(sim)}>Laden</button>
                          <button type="button" className="secondary" disabled={busy} aria-label={`„${sim.name}“ löschen`} onClick={() => setDeleting(sim.name)}>Löschen</button>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <div className="synergy-dialog-actions">
              {onExport && <button type="button" className="secondary" onClick={onExport}>Änderungen exportieren …</button>}
              <span />
              <button type="button" className="secondary" onClick={onClose}>Schließen</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
