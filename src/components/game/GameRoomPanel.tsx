import { useEffect, useRef, useState } from "react";
import { getSession } from "../../auth";
import Battlefield from "../battlefield/Battlefield";
import {
  GameApiError,
  type GameAction,
  type GameView,
  connectGame,
  gameSocketUrl,
  type ConnectionStatus,
  type GameApi,
  type GameConnection,
  type RoomView
} from "../../gameClient";

const FORMAT_LABELS = { standard: "Standard", commander: "Commander" } as const;

/** Raumansicht: Einladungscode, Spielerliste, „bereit“, Start (Gastgeber), Entfernen. */
export default function GameRoomPanel({
  code,
  baseUrl,
  api,
  onLeft
}: {
  code: string;
  baseUrl: string;
  api: GameApi;
  /** Der Raum ist nicht mehr nutzbar (verlassen, entfernt, geschlossen). */
  onLeft: (notice?: string) => void;
}) {
  const [status, setStatus] = useState<ConnectionStatus>({ state: "connecting" });
  const [room, setRoom] = useState<RoomView | null>(null);
  const [game, setGame] = useState<GameView | null>(null);
  const [error, setError] = useState("");
  const [actionNotice, setActionNotice] = useState("");
  const [reported, setReported] = useState("");
  const noticeTimer = useRef<number | undefined>(undefined);
  const [copied, setCopied] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const connection = useRef<GameConnection | null>(null);
  const finished = useRef(false);

  useEffect(() => {
    const url = gameSocketUrl(baseUrl, code);
    if (!url) {
      setError("Der Raumcode oder die Adresse des Spiel-Servers ist ungültig.");
      return undefined;
    }
    finished.current = false;
    let reconnect: number | undefined;
    let replaced = false; // Spätes „geschlossen“ einer abgelösten Verbindung darf den neuen Stand nicht überschreiben
    connection.current = connectGame({
      url,
      getToken: async () => (await getSession())?.accessToken ?? null,
      onStatus: next => {
        if (replaced) return;
        setStatus(next);
        if (next.state === "closed" && !finished.current) {
          finished.current = true;
          // 4005 = entfernt/verlassen, 4006 = Raum geschlossen, 4004 = kein Mitglied
          if (next.code === 4004 || next.code === 4005 || next.code === 4006) onLeft(next.detail);
          else reconnect = window.setTimeout(() => setAttempt(value => value + 1), 1500); // Verbindung verloren: automatisch neu verbinden
        }
      },
      onMessage: message => {
        if (message.type === "room") setRoom(message.room);
        if (message.type === "game") setGame(message.game);
        if (message.type === "reported") {
          setReported(message.card);
          window.setTimeout(() => setReported(""), 5000);
        }
        if (message.type === "error") {
          // Abgelehnte Aktionen (z. B. ein ungültiger Block) sofort sichtbar machen
          setActionNotice(message.message);
          window.clearTimeout(noticeTimer.current);
          noticeTimer.current = window.setTimeout(() => setActionNotice(""), 6000);
        }
        if (message.type === "closed" && !finished.current) {
          finished.current = true;
          onLeft(message.reason);
        }
      }
    });
    return () => {
      replaced = true;
      finished.current = true;
      window.clearTimeout(reconnect);
      connection.current?.close();
      connection.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, baseUrl, attempt]);

  // Tab oder Fenster geschlossen: Raum verlassen bzw. (als Gastgeber) schließen. Der Token wird vorab gemerkt, weil beim Schließen nicht mehr gewartet werden kann.
  const tokenRef = useRef<string | null>(null);
  useEffect(() => {
    let alive = true;
    const refresh = () => void getSession().then(session => {
      if (alive) tokenRef.current = session?.accessToken ?? null;
    });
    refresh();
    const timer = window.setInterval(refresh, 5 * 60_000);
    const onHide = (event: PageTransitionEvent) => {
      if (event.persisted || finished.current || !tokenRef.current) return;
      finished.current = true;
      api.leaveRoomOnUnload(tokenRef.current);
    };
    window.addEventListener("pagehide", onHide);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener("pagehide", onHide);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  // Stand abgleichen, wenn der Tab wieder sichtbar wird und regelmäßig, damit keine Seite mit einem veralteten Spiel hängen bleibt.
  useEffect(() => {
    if (status.state !== "open") return undefined;
    const sync = () => connection.current?.send({ type: "sync" });
    const timer = window.setInterval(sync, 20_000);
    const visible = () => document.visibilityState === "visible" && sync();
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [status.state]);

  const run = async (action: () => Promise<unknown>) => {
    setError("");
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof GameApiError ? failure.message : "Die Aktion ist fehlgeschlagen.");
    }
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Der Code konnte nicht kopiert werden. Bitte markieren und kopieren.");
    }
  };

  const sendAction = (action: GameAction) => connection.current?.send({ type: "game", action });
  const leave = () => {
    if (game && game.phase !== "ended" && !window.confirm("Das Spiel läuft noch. Wenn du den Raum verlässt, gibst du auf. Wirklich verlassen?")) return;
    void run(async () => {
      await api.leaveRoom();
      finished.current = true;
      onLeft(room && room.you === room.hostId ? "Du hast den Raum geschlossen." : "Du hast den Raum verlassen.");
    });
  };

  const me = room?.players.find(player => player.userId === room.you);
  const isHost = Boolean(room && room.you === room.hostId);
  const open = room?.status === "open";
  const everyoneReady = Boolean(room && room.players.length >= 2 && room.players.every(player => player.ready));
  const connected = status.state === "open";

  // Läuft das Spiel, gehört der ganze Bildschirm dem Spieltisch (kein Menü, keine Sammlung).
  if (game && room) {
    return (
      <Battlefield
        game={game}
        hostId={room.hostId}
        send={sendAction}
        onReport={(cardId, note) => connection.current?.send({ type: "report", cardId, note })}
        confirmation={reported && `Danke! „${reported}“ ist gemeldet.`}
        onRematch={() => connection.current?.send({ type: "rematch" })}
        onLeave={leave}
        notice={error || (status.state !== "open" ? "Verbindung unterbrochen – verbinde neu …" : actionNotice)}
      />
    );
  }

  const freeSeats = room && open ? room.maxPlayers - room.players.length : 0;
  const waiting = !room || !open || !isHost || everyoneReady
    ? ""
    : room.players.length < 2
      ? "Lade mindestens eine Person mit dem Code ein."
      : "Sobald alle bereit sind, kannst du starten.";

  return (
    <section className="game-page">
      <h2>Dein Spielraum</h2>

      <div className="panel game-room">
        <div className="game-room-head">
          <div>
            <span className="game-field-label">Einladungscode</span>
            <div className="game-room-code">
              <strong aria-label="Einladungscode">{code}</strong>
              <button type="button" className="secondary" onClick={() => void copyCode()}>{copied ? "Kopiert" : "Kopieren"}</button>
            </div>
          </div>
          <span className={`game-pill${connected ? " ok" : ""}`} role="status">
            {connected ? "Verbunden" : status.state === "connecting" ? "Verbinde …" : status.detail}
          </span>
        </div>

        {room && (
          <>
            <p className="muted">
              {FORMAT_LABELS[room.format]} · {room.players.length} von {room.maxPlayers} Spielern · Code gültig bis{" "}
              {new Date(room.expiresAt).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}
            </p>
            <ul className="game-seats" aria-label="Spieler">
              {room.players.map(player => (
                <li key={player.userId} className={player.ready ? "ready" : ""}>
                  <div className="game-seat-who">
                    <strong>{player.name}</strong>
                    <small>
                      {[player.userId === room.you && "du", player.isHost && "Gastgeber", player.bot && "Bot", !player.online && !player.bot && "offline"].filter(Boolean).join(" · ")}
                    </small>
                    <span className="muted">{player.deck.name}</span>
                  </div>
                  <span className={`game-pill${player.ready ? " ok" : ""}`}>{player.ready ? "Bereit" : "Nicht bereit"}</span>
                  {isHost && open && player.userId !== room.you && (
                    <button type="button" className="secondary game-kick" onClick={() => void run(() => api.kickPlayer(player.userId))} aria-label={`${player.name} entfernen`} title="Entfernen">×</button>
                  )}
                </li>
              ))}
              {Array.from({ length: freeSeats }, (_, index) => <li key={`frei-${index}`} className="free">Freier Platz</li>)}
            </ul>
          </>
        )}

        {(error || actionNotice) && <div className="error" role="alert">{error || actionNotice}</div>}
        {room && !open && <div className="notice" role="status">Das Spiel wird vorbereitet …</div>}
        {waiting && <p className="muted">{waiting}</p>}

        <div className="game-room-actions">
          <button type="button" className="secondary" onClick={status.state === "closed" ? () => onLeft() : leave}>
            {status.state === "closed" ? "Zurück zur Auswahl" : isHost ? "Raum schließen" : "Raum verlassen"}
          </button>
          {open && me && (
            <button
              type="button"
              className={me.ready ? "secondary" : "primary"}
              disabled={!connected}
              onClick={() => connection.current?.send({ type: "ready", ready: !me.ready })}
            >
              {me.ready ? "Nicht mehr bereit" : "Bereit"}
            </button>
          )}
          {open && isHost && (
            <button
              type="button"
              className="primary"
              disabled={!connected || !everyoneReady}
              onClick={() => connection.current?.send({ type: "start" })}
            >
              Spiel starten
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
