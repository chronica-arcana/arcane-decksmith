import type { GameLogLine } from "../../gameClient";

/** Seitenleiste links (optional) mit dem Spielverlauf. Sie verdeckt die Kartenvorschau nicht, die rechts erscheint. */
export default function LogDrawer({ log, onClose }: { log: GameLogLine[]; onClose: () => void }) {
  return (
    <aside className="drawer" aria-label="Seitenleiste">
      <div className="drawer-head">
        <strong>Verlauf</strong>
        <button type="button" className="secondary" aria-label="Seitenleiste schließen" onClick={onClose}>✕</button>
      </div>
      <ol className="drawer-lines" aria-label="Spielverlauf" reversed>
        {[...log].reverse().map(line => (
          <li key={line.n}>{line.text}</li>
        ))}
      </ol>
    </aside>
  );
}
