import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useDialogA11y } from "../../components/useDialogA11y";
import { getCardsByNames } from "../../scryfall";
import type { CardRecord, DeckRecord } from "../../types";
import { synergyId, toSynergyCard } from "../deckInput";
import { parseDiff, planImport, type ImportPlan } from "../importDiff";
import type { SynergyCard } from "../types";

const MAX_BYTES = 1_000_000;
const total = (list: Array<{ count: number }>) => list.reduce((sum, item) => sum + item.count, 0);

/** Liest einen exportierten Änderungsbericht wieder ein und setzt die Simulation damit fort. */
export default function ImportDialog({ deck, base, pool, owned, replaces, onImport, onClose }: {
  deck: Pick<DeckRecord, "name" | "format">;
  base: SynergyCard[];
  /** Bekannte Karten (Sammlung und Deck); alles andere kommt von Scryfall. */
  pool: CardRecord[];
  owned: Set<string>;
  /** Es laufen schon Änderungen, die der Import ersetzt. */
  replaces: boolean;
  onImport: (plan: ImportPlan) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useDialogA11y(ref, onClose);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<{ applied: boolean; skipped: string[] } | null>(null);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => { open.current = false; };
  }, []);
  const diff = useMemo(() => parseDiff(text), [text]);

  const readFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ""; // dieselbe Datei darf erneut gewählt werden
    if (!file) return;
    if (file.size > MAX_BYTES) {
      setError("Diese Datei ist zu groß für einen Änderungsbericht.");
      return;
    }
    try {
      setText(await file.text());
      setError("");
    } catch {
      setError("Die Datei konnte nicht gelesen werden.");
    }
  };

  const run = async () => {
    if (!diff) return;
    setBusy(true);
    setError("");
    try {
      const wanted = new Set(diff.added.map(item => synergyId(item.name)));
      const known = new Map<string, SynergyCard>();
      const learn = (cards: CardRecord[]) => {
        for (const card of cards) {
          const id = synergyId(card.name);
          if (wanted.has(id) && !known.has(id) && (card.oracleText !== undefined || card.isBasicLand)) known.set(id, toSynergyCard(card, { isOwned: owned.has(id) }));
        }
      };
      learn(pool);
      const missing = diff.added.filter(item => !known.has(synergyId(item.name))).map(item => item.name);
      if (missing.length > 0) learn(await getCardsByNames(missing));
      if (!open.current) return;
      const plan = planImport(diff, base, id => known.get(id), deck.format);
      // Passt gar nichts, bleiben laufende Änderungen unangetastet
      const applied = plan.changes.added.length > 0 || Object.keys(plan.changes.removed).length > 0;
      if (applied) onImport(plan);
      if (plan.skipped.length > 0) setReport({ applied, skipped: plan.skipped });
      else onClose();
    } catch {
      if (open.current) setError("Scryfall ist gerade nicht erreichbar. Es wurde nichts übernommen, bitte versuche es gleich noch einmal.");
    } finally {
      if (open.current) setBusy(false);
    }
  };

  return (
    <div className="synergy-backdrop">
      <div ref={ref} className="synergy-dialog" role="dialog" aria-modal="true" aria-label="Export laden">
        <h2>Export laden</h2>
        {report ? (
          <>
            <p>{report.applied ? "Der Export ist geladen. Diese Einträge passten nicht und wurden ausgelassen:" : "Nichts übernommen, denn kein Eintrag passt zum aktuellen Deck:"}</p>
            <ul>{report.skipped.map(entry => <li key={entry}>{entry}</li>)}</ul>
            <div className="synergy-dialog-actions"><button type="button" className="primary" onClick={onClose}>Fertig</button></div>
          </>
        ) : (
          <>
            <p className="synergy-note">Wähle eine exportierte Datei (Text, Markdown oder CSV) oder füge den Bericht ein. Dein gespeichertes Deck wird nicht verändert.</p>
            <label className="synergy-file">Datei wählen <input type="file" accept=".txt,.md,.csv,text/plain,text/markdown,text/csv" onChange={event => void readFile(event)} /></label>
            <textarea value={text} rows={12} aria-label="Exportierter Änderungsbericht" placeholder={"Simulation: …\n+ 1 Kartenname\n− 1 Kartenname"} onChange={event => { setText(event.target.value); setError(""); }} />
            {diff && <p role="status">Erkannt: {total(diff.added)} hinzugefügt, {total(diff.removed)} entfernt.</p>}
            {!diff && text.trim() && <p className="synergy-warning" role="alert">Darin stehen keine Änderungen aus einem Export.</p>}
            {diff?.deckName && diff.deckName !== deck.name && <p className="synergy-warning">Der Export stammt vom Deck „{diff.deckName}“, geöffnet ist „{deck.name}“.</p>}
            {diff && replaces && <p className="synergy-warning">Deine aktuellen Änderungen werden ersetzt. Mit Strg+Z holst du sie zurück.</p>}
            {error && <p className="synergy-warning" role="alert">{error}</p>}
            <div className="synergy-dialog-actions">
              <button type="button" className="primary" disabled={!diff || busy} onClick={() => void run()}>{busy ? "Wird geladen…" : "Laden"}</button>
              <button type="button" className="secondary" onClick={onClose}>Abbrechen</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
