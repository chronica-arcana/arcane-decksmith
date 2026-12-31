import type { GamePlayer } from "../../gameClient";
import { useBattlefield } from "./BattlefieldContext";

/**
 * Leiste der Gegner in der Kopfzeile (nur mobil bei mehreren): Der Tisch zeigt dort ein Gegnerfeld, hier sieht man die Lebenspunkte aller
 * und wechselt von Hand. Wer am Zug ist, trägt einen goldenen Punkt; mögliche Ziele auf einem Feld lassen dessen Eintrag leuchten.
 */
export default function OpponentTabs({ shownId, onShow }: { shownId: string; onShow: (userId: string) => void }) {
  const { game, opponents, isTarget } = useBattlefield();
  const hasTarget = (player: GamePlayer) =>
    isTarget(player.userId) || [...player.battlefield, ...player.graveyard].some(card => isTarget(card.id));
  return (
    <div className="opp-tabs" role="group" aria-label="Gegner anzeigen">
      {opponents.map(player => {
        const active = game.phase === "playing" && game.turn.active === player.userId;
        const shown = player.userId === shownId;
        const target = hasTarget(player);
        const label = [
          player.name,
          player.eliminated ? "ausgeschieden" : `${player.life} Leben`,
          active && "am Zug",
          target && "mögliches Ziel"
        ].filter(Boolean).join(", ");
        return (
          <button
            key={player.userId}
            type="button"
            className={`opp-tab${active ? " active" : ""}${target ? " targetable" : ""}${player.eliminated ? " out" : ""}`}
            aria-pressed={shown}
            aria-label={label}
            // Schadenszahlen finden so auch Spieler, deren Feld gerade nicht zu sehen ist
            data-player={shown ? undefined : player.userId}
            onClick={() => onShow(player.userId)}
          >
            <span className="opp-tab-name">{player.name}</span>
            <span className="opp-tab-life">{player.eliminated ? "✕" : `♥ ${player.life}`}</span>
          </button>
        );
      })}
    </div>
  );
}
