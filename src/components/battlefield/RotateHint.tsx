import { useMedia } from "../../useMedia";

/** Handy im Hochformat (Tablets und schmale Fenster am Computer bleiben spielbar) */
const PHONE_UPRIGHT = "(orientation: portrait) and (max-width: 600px) and (pointer: coarse)";

/** Auf dem Handy wird nur im Querformat gespielt: Im Hochformat verdeckt dieser Hinweis den Tisch, die Partie läuft weiter. */
export default function RotateHint({ onLeave }: { onLeave: () => void }) {
  if (!useMedia(PHONE_UPRIGHT)) return null;
  return (
    <div className="rotate-hint" role="alertdialog" aria-modal="true" aria-label="Handy quer halten">
      <span className="rotate-phone" aria-hidden="true" />
      <h3>Bitte das Handy quer halten</h3>
      <p className="muted">Der Spieltisch braucht die Breite. Deine Partie läuft weiter. Dreht sich nichts, schalte die Ausrichtungssperre im Kontrollzentrum aus.</p>
      <button type="button" className="secondary" onClick={onLeave}>← Raum verlassen</button>
    </div>
  );
}
