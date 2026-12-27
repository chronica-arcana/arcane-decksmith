import { useRef, useState } from "react";
import { useDialogA11y } from "../../components/useDialogA11y";
import { download } from "../../importExport";
import { showToast } from "../../toast";
import { EXPORT_FILES, exportDiff, type ExportFormat, type ExportInput } from "../exportDiff";

/** Beim Verlassen der Simulation: Änderungen speichern, exportieren, verwerfen oder weiter simulieren. */
export default function ExportDialog({ input, onSave, onDiscard, onContinue }: { input: ExportInput; onSave: () => void; onDiscard: () => void; onContinue: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useDialogA11y(ref, onContinue);
  const [format, setFormat] = useState<ExportFormat>("text");
  const [exported, setExported] = useState(false);
  const content = exportDiff(input, format);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(content.replace(/^\uFEFF/, ""));
      setExported(true);
      showToast("Änderungen kopiert.", "success");
    } catch {
      showToast("Kopieren nicht möglich. Bitte den Text markieren oder herunterladen.", "error");
    }
  };

  return (
    <div className="synergy-backdrop">
      <div ref={ref} className="synergy-dialog" role="dialog" aria-modal="true" aria-label="Änderungen exportieren">
        <h2>Änderungen exportieren</h2>
        <p className="synergy-note">Dein gespeichertes Deck wird durch die Simulation nicht verändert.</p>
        <div className="synergy-tabs" role="group" aria-label="Exportformat">
          {(Object.keys(EXPORT_FILES) as ExportFormat[]).map(key => (
            <button key={key} type="button" aria-pressed={format === key} onClick={() => setFormat(key)}>{EXPORT_FILES[key].label}</button>
          ))}
        </div>
        <textarea readOnly value={content} rows={14} aria-label="Änderungsbericht" onFocus={event => event.target.select()} />
        <div className="synergy-dialog-actions">
          <button type="button" className="primary" onClick={() => void copy()}>Kopieren</button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              const file = EXPORT_FILES[format];
              download(`${input.deckName.replace(/[\\/:*?"<>|]/g, "_")}-Simulation.${file.extension}`, content, file.mime);
              setExported(true);
            }}
          >
            Herunterladen
          </button>
          <button type="button" className="secondary" onClick={onSave}>Stand speichern …</button>
          <span />
          <button type="button" className="secondary" onClick={onContinue}>Weiter simulieren</button>
          <button type="button" className={exported ? "secondary" : "danger ghost"} onClick={onDiscard}>{exported ? "Simulation beenden" : "Verwerfen"}</button>
        </div>
      </div>
    </div>
  );
}
