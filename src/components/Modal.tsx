import { useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useDialogA11y } from "./useDialogA11y";

/** Pop-up mit Titel und Schließen-Knopf. `sheet`: schwebt über der Seite, ohne sie abzudunkeln (Filter). */
export default function Modal({ title, onClose, sheet = false, footer, children }: { title: string; onClose: () => void; sheet?: boolean; footer?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const titleId = useId();
  useDialogA11y(ref, onClose);
  return createPortal(
    <div
      className={sheet ? "sheet-backdrop" : "card-modal-backdrop"}
      role="presentation"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section ref={ref} className={`popup${sheet ? " popup-sheet" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="popup-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="secondary" onClick={onClose} aria-label="Schließen">×</button>
        </header>
        <div className="popup-body">{children}</div>
        {footer && <div className="popup-foot">{footer}</div>}
      </section>
    </div>,
    document.body
  );
}
