import { useEffect, useRef, useState, type FormEvent } from "react";
import { useDialogA11y } from "../../components/useDialogA11y";
import { adviseCards, MAX_WISH, type AdviceContext, type AdviceResult } from "../cardAdvice";
import type { SynergyCard } from "../types";

export interface Advice {
  replace: string | null;
  wish: string;
  onlyOwned: boolean;
  result: AdviceResult | null;
}

/** KI-Beratung: Wunsch beschreiben oder Karte zum Ersetzen wählen, Vorschlag direkt in die Simulation übernehmen. */
export default function AdvisorDialog({ initial, context, onResult, onPick, onClose }: {
  /** Vorbelegung, auch die letzte Beratung: So lassen sich mehrere Vorschläge nacheinander ausprobieren. */
  initial: Advice;
  context: AdviceContext;
  onResult: (advice: Advice) => void;
  onPick: (card: SynergyCard, replace: string | null) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useDialogA11y(ref, onClose);
  const replaceable = context.cards.filter(card => !card.isCommander).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const [replace, setReplace] = useState(initial.replace ?? "");
  const [wish, setWish] = useState(initial.wish);
  const [onlyOwned, setOnlyOwned] = useState(initial.onlyOwned);
  const [result, setResult] = useState(initial.result);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => { open.current = false; };
  }, []);

  const reference = replaceable.find(card => card.id === replace) ?? null;
  const ready = !busy && (wish.trim() !== "" || reference !== null);

  const ask = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const found = await adviseCards({ wish: wish.trim(), reference, onlyOwned }, context);
      if (!open.current) return;
      setResult(found);
      onResult({ replace: reference?.id ?? null, wish, onlyOwned, result: found });
    } catch (cause) {
      if (open.current) setError(cause instanceof Error ? cause.message : "Die KI-Beratung ist fehlgeschlagen.");
    } finally {
      if (open.current) setBusy(false);
    }
  };

  return (
    <div className="synergy-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={ref} className="synergy-dialog synergy-picker synergy-advisor" role="dialog" aria-modal="true" aria-label="KI-Beratung">
        <button type="button" className="synergy-close" onClick={onClose} aria-label="Schließen">×</button>
        <h2>KI-Beratung</h2>
        <form onSubmit={event => void ask(event)}>
          <label>
            Karte ersetzen (optional)
            <select value={reference?.id ?? ""} disabled={busy} onChange={event => setReplace(event.target.value)}>
              <option value="">Keine, neue Karte hinzufügen</option>
              {replaceable.map(card => <option key={card.id} value={card.id}>{card.name}</option>)}
            </select>
          </label>
          <label>
            Was soll die Karte können?
            <textarea
              rows={3}
              maxLength={MAX_WISH}
              value={wish}
              disabled={busy}
              placeholder={reference ? "Leer lassen für ähnliche Fähigkeiten oder z. B. „günstiger und als Spontanzauber“" : "z. B. „Kreatur, die Karten zieht, wenn andere Kreaturen sterben“"}
              onChange={event => setWish(event.target.value)}
            />
          </label>
          <label className="synergy-advisor-owned">
            <input type="checkbox" checked={onlyOwned} disabled={busy} onChange={event => setOnlyOwned(event.target.checked)} />
            Nur Karten aus meiner Sammlung
          </label>
          <button type="submit" className="synergy-advisor-ask" disabled={!ready}>{busy ? "KI sucht passende Karten…" : "Vorschläge suchen"}</button>
        </form>

        {error && <p className="synergy-warning" role="alert">{error}</p>}
        {result && result.suggestions.length === 0 && (
          <p className="synergy-note" role="status">Keine passende Karte gefunden. Beschreibe den Wunsch allgemeiner{onlyOwned ? " oder suche auch außerhalb deiner Sammlung" : ""}.</p>
        )}
        {result && result.suggestions.length > 0 && (
          <>
            <p className="synergy-note" role="status">
              {result.ranked ? "Antippen übernimmt die Karte in die Simulation. Die Begründungen schreibt die KI, maßgeblich ist der Kartentext." : "Die KI konnte die Treffer gerade nicht bewerten. Das sind die beliebtesten Karten zur Suche."}
            </p>
            <ul aria-label="Vorschläge">
              {result.suggestions.map(({ card, reason }) => {
                const full = context.blocked(card);
                return (
                  <li key={card.id}>
                    <button type="button" disabled={full} onClick={() => onPick(card, reference?.id ?? null)}>
                      {card.imageUrl ? <img src={card.imageUrl} alt="" loading="lazy" /> : <span className="synergy-no-image" />}
                      <span>
                        <b>{card.name}</b>
                        <small>{card.typeLine} · MV {card.cmc}</small>
                        <small className={card.isOwned ? "owned" : "missing"}>
                          {card.isOwned ? "In deiner Sammlung" : "Nicht im Besitz"}
                          {!card.isOwned && card.price !== undefined && ` · ca. ${card.price.toLocaleString("de-DE", { style: "currency", currency: "EUR" })}`}
                          {full && " · bereits im Deck"}
                        </small>
                        {reason && <span className="synergy-advisor-reason">{reason}</span>}
                        <small className="synergy-advisor-text">{card.oracleText}</small>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
