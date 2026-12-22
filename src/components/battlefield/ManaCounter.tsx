import { useBattlefield } from "./BattlefieldContext";
import { ManaSymbol } from "./ManaSymbol";
import { MANA_COLORS, MANA_COLOR_NAMES } from "./manaColors";

/**
 * Mana, das ich gerade zur Verfügung habe, groß am Rand des Tisches. Solange es nicht ausgegeben ist, lassen sich die von Hand
 * getappten Quellen zurücktappen (`manaUndo` vom Spielserver; ein älterer Server schickt es nicht, dann fehlen nur die Knöpfe).
 */
export default function ManaCounter() {
  const { me, canUntapMana, act } = useBattlefield();
  const colors = MANA_COLORS.filter(color => me.pool[color] > 0);
  if (colors.length === 0) return null;
  const total = colors.reduce((sum, color) => sum + me.pool[color], 0);
  const undo = canUntapMana ? me.manaUndo ?? [] : [];
  const last = me.battlefield.find(card => card.id === undo.at(-1));

  return (
    <aside className="mana-counter" role="group" aria-label="Verfügbares Mana">
      <span className="mana-counter-title">Mana</span>
      <strong className="mana-counter-total" aria-label={`${total} Mana verfügbar`}>{total}</strong>
      <div className="mana-counter-colors">
        {colors.map(color => (
          <span key={color} className="mana-counter-color" title={`${MANA_COLOR_NAMES[color]}: ${me.pool[color]}`} aria-label={`${MANA_COLOR_NAMES[color]}: ${me.pool[color]}`}>
            <ManaSymbol symbol={`{${color}}`} size={20} />
            {me.pool[color]}
          </span>
        ))}
      </div>
      {last && (
        <button type="button" className="secondary" title={`${last.name ?? "Karte"} wieder enttappen`} onClick={() => act({ type: "untapMana", id: last.id })}>
          ↶ Zurück
        </button>
      )}
      {undo.length > 1 && (
        <button type="button" className="secondary" title="Alle Quellen mit ungenutztem Mana wieder enttappen" onClick={() => act({ type: "untapMana", all: true })}>
          Alle zurück
        </button>
      )}
    </aside>
  );
}
