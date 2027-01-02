import { useState } from "react";
import type { GameCard } from "../../gameClient";

/** „Karte spielt falsch“: kurze Beschreibung, dann gehen Karte und Spielsituation an den Betreiber. */
export default function ReportDialog({ card, onSend, onClose }: { card: GameCard; onSend: (note: string) => void; onClose: () => void }) {
  const [note, setNote] = useState("");
  return (
    <div className="modal-back" onClick={onClose}>
      <form
        className="modal small report-dialog"
        role="dialog"
        aria-label="Karte melden"
        onClick={event => event.stopPropagation()}
        onSubmit={event => {
          event.preventDefault();
          onSend(note.trim());
        }}
      >
        <h3>„{card.name}“ spielt falsch</h3>
        <label>
          Was ist passiert, was hätte passieren sollen?
          <textarea value={note} onChange={event => setNote(event.target.value)} maxLength={500} rows={4} autoFocus placeholder="z. B. Hätte zwei Karten ziehen sollen, es war nur eine." />
        </label>
        <p className="muted">Mitgeschickt wird die aktuelle Spielsituation, so wie du sie siehst, ohne Namen. Die Meldung wird öffentlich auf GitHub angelegt, schreib also bitte nichts Persönliches hinein.</p>
        <div className="start-actions">
          <button type="submit" className="primary">Melden</button>
          <button type="button" className="secondary" onClick={onClose}>Abbrechen</button>
        </div>
      </form>
    </div>
  );
}
