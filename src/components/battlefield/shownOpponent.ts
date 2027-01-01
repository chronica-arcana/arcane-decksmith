import type { GameView } from "../../gameClient";

/** Handy und Tablet: Der Platz reicht nur für ein Gegnerfeld. Am PC liegen alle gleichzeitig auf dem Tisch. */
export const ONE_FIELD = "(max-width: 900px), (max-height: 500px), (pointer: coarse)";

/** Von Hand gewähltes Gegnerfeld; gilt nur bis zum nächsten Zug. */
export type ViewedOpponent = { id: string; turn: string } | null;

export const turnKey = (game: GameView) => `${game.turn.number}-${game.turn.active}`;

/**
 * Welches Gegnerfeld ist zu sehen? Eine Wahl von Hand gilt für den laufenden Zug, sonst zeigt der Tisch den Gegner, der am Zug ist.
 * Bist du selbst dran, bleibt der stehen, der gerade vor dir gespielt hat.
 */
export function shownOpponent(game: GameView, viewed: ViewedOpponent): string {
  const opponents = game.players.filter(player => player.userId !== game.you);
  if (viewed?.turn === turnKey(game) && opponents.some(player => player.userId === viewed.id)) return viewed.id;
  const active = opponents.find(player => player.userId === game.turn.active);
  if (active) return active.userId;
  const mine = game.players.findIndex(player => player.userId === game.you);
  const before = [...game.players.slice(mine + 1), ...game.players.slice(0, mine)].reverse();
  return (before.find(player => !player.eliminated) ?? before[0])?.userId ?? "";
}
