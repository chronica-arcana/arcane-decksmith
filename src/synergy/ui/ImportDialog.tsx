import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useDialogA11y } from "../../components/useDialogA11y";
import { englishNamesFor, getCardsByNames } from "../../scryfall";
import type { CardRecord, DeckRecord } from "../../types";
import { showToast } from "../../toast";
import { synergyId, toSynergyCard } from "../deckInput";
import { frontName, listToDiff, nameKey, parseDeckList, type ListMode } from "../deckList";
import { parseDiff, planImport, type ImportPlan } from "../importDiff";
import { diffChanges, hasChanges, type SimChanges } from "../simulation";
import type { SynergyCard } from "../types";

const MAX_BYTES = 1_000_000;
const total = (list: Array<{ count: number }>) => list.reduce((sum, item) => sum + item.count, 0);

/** Lädt eine Deckliste (eine Karte je Zeile) oder einen exportierten Änderungsbericht in die Simulation. */
export default function ImportDialog({ deck, base, pool, owned, changes, replaces, onImport, onClose }: {
  deck: Pick<DeckRecord, "name" | "format">;
  base: SynergyCard[];
  /** Bekannte Karten (Sammlung und Deck); alles andere kommt von Scryfall. */
  pool: CardRecord[];
  owned: Set<string>;
  /** Laufende Änderungen; „Hinzufügen“ baut darauf auf. */
  changes: SimChanges;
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
  const [mode, setMode] = useState<ListMode>("replace");
  const diff = useMemo(() => parseDiff(text), [text]);
  const list = useMemo(() => (diff ? null : parseDeckList(text)), [diff, text]);
  const commander = base.filter(card => card.isCommander).map(card => card.name).join(" und ");
  const keepsCommander = list && mode === "replace" && list.commanders.length === 0 && commander !== "" && deck.format === "commander";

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

  const runList = async () => {
    if (!list) return;
    setBusy(true);
    setError("");
    try {
      const known = new Map<string, SynergyCard>(base.map(card => [nameKey(card.name), card]));
      const learn = (cards: CardRecord[]) => {
        for (const card of cards) {
          const key = nameKey(card.name);
          if (!known.has(key) && (card.oracleText !== undefined || card.isBasicLand)) known.set(key, toSynergyCard(card, { isOwned: owned.has(synergyId(card.name)) }));
        }
      };
      learn(pool);
      const missing = list.cards.filter(card => !known.has(nameKey(card.name))).map(card => frontName(card.name));
      if (missing.length > 0) learn(await getCardsByNames(missing));
      // Was es auf Englisch nicht gibt, könnte ein deutscher Name sein
      const german = missing.filter(name => !known.has(nameKey(name)));
      if (german.length > 0) {
        const translated = await englishNamesFor(german);
        const unknown = translated.filter(item => !known.has(nameKey(item.name))).map(item => frontName(item.name));
        if (unknown.length > 0) learn(await getCardsByNames(unknown));
        for (const { printed, name } of translated) {
          const card = known.get(nameKey(name));
          if (card) known.set(nameKey(printed), card);
        }
      }
      if (!open.current) return;
      const result = listToDiff(list, base, key => known.get(key), mode);
      const found = result.missing.length < list.cards.length;
      const plan = planImport(result.diff, base, id => [...known.values()].find(card => card.id === id), deck.format, mode === "add" ? changes : undefined);
      if (result.commanders && deck.format === "commander") plan.changes = { ...plan.changes, commanders: result.commanders };
      const skipped = [...list.skipped, ...result.missing, ...plan.skipped];
      // Ohne eine einzige erkannte Karte bliebe ein leeres Deck übrig
      if (found) {
        onImport({ ...plan, skipped });
        showToast(hasChanges(diffChanges(base, plan.changes)) ? "Deckliste geladen." : "Die Liste entspricht deinem Deck.", "success");
      }
      if (skipped.length > 0) setReport({ applied: found, skipped });
      else onClose();
    } catch {
      if (open.current) setError("Scryfall ist gerade nicht erreichbar. Es wurde nichts übernommen, bitte versuche es gleich noch einmal.");
    } finally {
      if (open.current) setBusy(false);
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
      <div ref={ref} className="synergy-dialog" role="dialog" aria-modal="true" aria-label="Deckliste importieren">
        <h2>Deckliste importieren</h2>
        {report ? (
          <>
            <p>{report.applied ? "Der Import ist geladen. Diese Einträge passten nicht und wurden ausgelassen:" : "Nichts übernommen, denn kein Eintrag passt:"}</p>
            <ul>{report.skipped.map(entry => <li key={entry}>{entry}</li>)}</ul>
            <div className="synergy-dialog-actions"><button type="button" className="primary" onClick={onClose}>Fertig</button></div>
          </>
        ) : (
          <>
            <p className="synergy-note">Füge eine Liste mit einer Karte pro Zeile ein, mit oder ohne Anzahl. Auch ein Export aus der Simulation funktioniert. Dein gespeichertes Deck wird nicht verändert.</p>
            <label className="synergy-file">Datei wählen <input type="file" accept=".txt,.md,.csv,text/plain,text/markdown,text/csv" onChange={event => void readFile(event)} /></label>
            <textarea value={text} rows={12} aria-label="Deckliste oder Export" placeholder={"1 Sol Ring\nArcane Signet\n10 Swamp"} onChange={event => { setText(event.target.value); setError(""); }} />
            {diff && <p role="status">Erkannt: {total(diff.added)} hinzugefügt, {total(diff.removed)} entfernt.</p>}
            {!diff && !list && text.trim() && <p className="synergy-warning" role="alert">Darin steht keine Karte.</p>}
            {diff?.deckName && diff.deckName !== deck.name && <p className="synergy-warning">Der Export stammt vom Deck „{diff.deckName}“, geöffnet ist „{deck.name}“.</p>}
            {list && (
              <>
                <p role="status">Erkannt: {total(list.cards)} Karten{list.sideboard > 0 && ` (${list.sideboard} im Sideboard bleiben außen vor)`}.</p>
                <div className="synergy-tabs" role="group" aria-label="Was soll mit der Liste passieren?">
                  <button type="button" aria-pressed={mode === "replace"} onClick={() => setMode("replace")}>Deck ersetzen</button>
                  <button type="button" aria-pressed={mode === "add"} onClick={() => setMode("add")}>Zum Deck hinzufügen</button>
                </div>
                {keepsCommander && <p className="synergy-note">Die Liste nennt keinen Kommandanten, daher bleibt {commander}. Einen anderen gibst du unter einer Zeile „Commander“ an, die übrigen Karten danach unter „Deck“.</p>}
              </>
            )}
            {(diff || (list && mode === "replace")) && replaces && <p className="synergy-warning">Deine aktuellen Änderungen werden ersetzt. „Rückgängig“ holt sie zurück.</p>}
            {error && <p className="synergy-warning" role="alert">{error}</p>}
            <div className="synergy-dialog-actions">
              <button type="button" className="primary" disabled={(!diff && !list) || busy} onClick={() => void (diff ? run() : runList())}>{busy ? "Wird geladen…" : "Laden"}</button>
              <button type="button" className="secondary" onClick={onClose}>Abbrechen</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
