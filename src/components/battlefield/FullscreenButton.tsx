import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { enterFullscreen, fullscreenMode, leaveFullscreen, useFullscreen } from "./fullscreen";

/** Vollbild an und aus. Auf dem iPhone erklärt der Knopf stattdessen den Weg über den Home-Bildschirm. */
export default function FullscreenButton() {
  const [mode] = useState(fullscreenMode);
  const [help, setHelp] = useState<Element | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const on = useFullscreen();
  // Beim Verlassen des Raums endet auch das Vollbild
  useEffect(() => () => void leaveFullscreen(), []);
  if (mode === "none") return null;

  const label = on ? "Vollbild beenden" : "Vollbild";
  return (
    <>
      <button
        ref={button}
        type="button"
        className="secondary fullscreen-btn"
        aria-label={label}
        title={label}
        aria-pressed={mode === "api" ? on : undefined}
        onClick={() => (mode === "install" ? setHelp(button.current?.closest(".room") ?? document.body) : void (on ? leaveFullscreen() : enterFullscreen()))}
      >
        <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d={on ? "M6 1v5H1M10 1v5h5M6 15v-5H1M10 15v-5h5" : "M1 6V1h5M15 6V1h-5M1 10v5h5M15 10v5h-5"} />
        </svg>
      </button>
      {/* Direkt in den Spieltisch, sonst sperrt die schmale Kopfzeile den Dialog ein */}
      {help && createPortal(
        <div className="modal-back">
          <div className="modal small" role="dialog" aria-modal="true" aria-label="Vollbild auf dem iPhone">
            <h3>Vollbild auf dem iPhone</h3>
            <p>Safari erlaubt Webseiten hier kein Vollbild. Vom Home-Bildschirm gestartet, läuft das Spiel ohne Leisten:</p>
            <ol>
              <li>Tippe in Safari auf „Teilen“.</li>
              <li>Wähle „Zum Home-Bildschirm“.</li>
              <li>Öffne Arcane Decksmith über das neue Symbol und melde dich einmal an.</li>
            </ol>
            <div className="start-actions">
              <button type="button" className="primary" onClick={() => setHelp(null)}>Verstanden</button>
            </div>
          </div>
        </div>,
        help
      )}
    </>
  );
}
