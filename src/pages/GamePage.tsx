import { useEffect, useMemo, useState } from "react";
import HistoryPanel from "../components/game/HistoryPanel";
import DeckPicker, { type DeckPickerResult } from "../components/game/DeckPicker";
import BotDeckPicker from "../components/game/BotDeckPicker";
import ReportsPanel from "../components/game/ReportsPanel";
import GameRoomPanel from "../components/game/GameRoomPanel";
import { getSession } from "../auth";
import { loadDecks } from "../db";
import {
  DEFAULT_GAME_WORKER_URL,
  GameApiError,
  createGameApi,
  normalizeRoomCode,
  type RoomFormat,
  type RoomInfo
} from "../gameClient";
import { BotDeckError, resolveBotDecks } from "../botDecks";
import { sortDecks } from "../deckOverview";
import type { DeckRecord } from "../types";
import "../components/game/game.css";

const FORMAT_LABELS: Record<RoomFormat, string> = { standard: "Standard", commander: "Commander" };
const NO_DECK: DeckPickerResult = { deckId: null, ok: false };

export function gameWorkerUrl(): string {
  return (import.meta.env.VITE_GAME_WORKER_URL as string | undefined)?.trim() || DEFAULT_GAME_WORKER_URL;
}

/**
 * Online spielen: Raum mit Einladungscode erstellen oder beitreten. Ein Konto kann immer nur in einem Raum
 * sein. Das Deck wird auf dem Server streng geprüft (eigene Karten, Formatgültigkeit).
 */
export default function GamePage({ uid }: { uid: string }) {
  const baseUrl = gameWorkerUrl();
  const api = useMemo(() => createGameApi({ baseUrl, getToken: async () => (await getSession())?.accessToken ?? null }), [baseUrl]);

  const [decks, setDecks] = useState<DeckRecord[] | null>(null);
  const [roomCode, setRoomCode] = useState<string | null | undefined>(undefined); // undefined = lädt
  const [notice, setNotice] = useState("");
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([loadDecks(uid), api.getMyRoom()])
      .then(([loadedDecks, room]) => {
        if (!active) return;
        setDecks(sortDecks(loadedDecks));
        setRoomCode(room?.code ?? null);
      })
      .catch(error => {
        if (active) setLoadError(error instanceof Error ? error.message : "Die Daten konnten nicht geladen werden.");
      });
    return () => {
      active = false;
    };
  }, [api, uid]);

  if (loadError) {
    return (
      <section>
        <div className="panel">
          <div className="error" role="alert">{loadError}</div>
        </div>
      </section>
    );
  }
  if (roomCode === undefined || decks === null) return <div className="loading">Spielbereich wird geladen …</div>;

  if (roomCode) {
    return (
      <GameRoomPanel
        code={roomCode}
        baseUrl={baseUrl}
        api={api}
        onLeft={message => {
          setNotice(message ?? "");
          setRoomCode(null);
        }}
      />
    );
  }

  return (
    <Lobby
      decks={decks}
      api={api}
      notice={notice}
      onEntered={code => {
        setNotice("");
        setRoomCode(code);
      }}
    />
  );
}

type Mode = "bot" | "create" | "join";
const MODES: Array<[Mode, string, string]> = [
  ["bot", "Gegen Bots", "Allein gegen 1 bis 3"],
  ["create", "Raum erstellen", "Freunde einladen"],
  ["join", "Raum beitreten", "Mit Einladungscode"]
];

/** Auswahl aus wenigen Möglichkeiten als Knopfreihe. */
function Choice<T extends string | number>({ label, options, value, onChange }: { label: string; options: Array<[T, string]>; value: T; onChange: (value: T) => void }) {
  return (
    <div className="game-field" role="group" aria-label={label}>
      <span className="game-field-label">{label}</span>
      <div className="segmented">
        {options.map(([option, text]) => (
          <button key={option} type="button" aria-pressed={option === value} onClick={() => onChange(option)}>{text}</button>
        ))}
      </div>
    </div>
  );
}

function Lobby({
  decks,
  api,
  notice,
  onEntered
}: {
  decks: DeckRecord[];
  api: ReturnType<typeof createGameApi>;
  notice: string;
  onEntered: (code: string) => void;
}) {
  const [mode, setMode] = useState<Mode>("create");
  const [format, setFormat] = useState<RoomFormat>("commander");
  const [maxPlayers, setMaxPlayers] = useState(4);
  const [deck, setDeck] = useState<DeckPickerResult>(NO_DECK);
  const [botCount, setBotCount] = useState(1);
  const [botDecks, setBotDecks] = useState<DeckPickerResult[]>([NO_DECK, NO_DECK, NO_DECK]);
  const [codeInput, setCodeInput] = useState("");
  const [info, setInfo] = useState<RoomInfo | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const withBot = mode === "bot";
  const chosenBots = botDecks.slice(0, botCount);
  const botsReady = !withBot || chosenBots.every(item => item.ok && item.deckId);
  const choose = (next: Mode) => {
    if (next === mode) return;
    setMode(next);
    setDeck(NO_DECK);
    setBotDecks([NO_DECK, NO_DECK, NO_DECK]);
    setInfo(null);
    setError("");
  };

  const describe = (cause: unknown) => (cause instanceof GameApiError || cause instanceof BotDeckError ? cause.message : "Die Aktion ist fehlgeschlagen.");

  /** Betritt den Raum; wer schon in einem anderen ist, landet dort. */
  const enter = async (request: () => Promise<{ code: string }>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      onEntered((await request()).code);
    } catch (cause) {
      if (cause instanceof GameApiError && cause.code) onEntered(cause.code);
      else setError(describe(cause));
    } finally {
      setBusy(false);
    }
  };

  const create = () => {
    const { deckId } = deck;
    if (!deckId || !deck.ok || !botsReady) return;
    void enter(async () => {
      const botDeckIds = withBot ? await resolveBotDecks(chosenBots.flatMap(item => item.deckId ?? [])) : [];
      return api.createRoom({
        format,
        deckId,
        ...(format === "commander" && !withBot ? { maxPlayers } : {}),
        // `botDeckId` für einen Spielserver, der noch keine mehreren Bots kennt
        ...(withBot ? { botDeckId: botDeckIds[0], botDeckIds } : {})
      });
    });
  };

  const join = () => {
    const { deckId } = deck;
    if (!info || !deckId || !deck.ok) return;
    void enter(() => api.joinRoom({ code: info.code, deckId }));
  };

  const lookup = async () => {
    setError("");
    setInfo(null);
    setDeck(NO_DECK);
    const code = normalizeRoomCode(codeInput);
    if (!code) {
      setError("Bitte einen gültigen Einladungscode eingeben (4 bis 12 Buchstaben oder Ziffern).");
      return;
    }
    setBusy(true);
    try {
      setInfo(await api.getRoomInfo(code));
    } catch (cause) {
      setError(describe(cause));
    } finally {
      setBusy(false);
    }
  };

  const joinable = info !== null && info.status === "open" && info.playerCount < info.maxPlayers;

  return (
    <section className="game-page">
      <div>
        <h2>Spielen</h2>
        <p className="muted">Spiele online mit deinen eigenen Decks. Alle Karten müssen in deiner Sammlung sein (Standardländer ausgenommen).</p>
      </div>

      {notice && <div className="notice" role="status">{notice}</div>}

      <div className="game-modes" role="tablist" aria-label="Spielart">
        {MODES.map(([value, label, hint]) => (
          <button key={value} type="button" role="tab" aria-selected={mode === value} onClick={() => choose(value)}>
            <strong>{label}</strong>
            <span>{hint}</span>
          </button>
        ))}
      </div>

      <div className="panel game-form">
        {mode === "join" ? (
          <>
            <form
              className="game-field"
              onSubmit={event => {
                event.preventDefault();
                void lookup();
              }}
            >
              <label className="game-field-label" htmlFor="game-code">Einladungscode</label>
              <div className="game-code-input">
                <input
                  id="game-code"
                  value={codeInput}
                  onChange={event => {
                    setCodeInput(event.target.value.toUpperCase());
                    setInfo(null);
                  }}
                  maxLength={12}
                  autoComplete="off"
                  placeholder="z. B. S7DLYM"
                />
                <button type="submit" className={info ? "secondary" : "primary"} disabled={busy || !codeInput.trim()}>Raum suchen</button>
              </div>
            </form>
            {info && (
              <p className="game-room-found">
                <strong>{FORMAT_LABELS[info.format]}</strong>-Raum von <strong>{info.hostName}</strong> · {info.playerCount} von {info.maxPlayers} Plätzen belegt
              </p>
            )}
            {info && !joinable && (
              <div className="error" role="alert">{info.status !== "open" ? "Das Spiel hat bereits begonnen." : "Der Raum ist voll."}</div>
            )}
            {info && joinable && <DeckPicker key={info.code} label="Dein Deck" decks={decks} format={info.format} api={api} onChange={setDeck} />}
          </>
        ) : (
          <>
            <Choice label="Format" options={[["commander", "Commander"], ["standard", "Standard"]]} value={format} onChange={setFormat} />
            {format === "commander" && !withBot && (
              <Choice label="Spieler" options={[[2, "2"], [3, "3"], [4, "4"]]} value={maxPlayers} onChange={setMaxPlayers} />
            )}
            <DeckPicker key={mode} label="Dein Deck" decks={decks} format={format} api={api} onChange={setDeck} />
            {withBot && (
              <Choice label="Anzahl der Bots" options={[[1, "1"], [2, "2"], [3, "3"]]} value={botCount} onChange={setBotCount} />
            )}
            {withBot && [0, 1, 2].map(index => (
              // Auch verborgene Auswahlen bleiben erhalten, wenn man die Anzahl ändert
              <div key={index} hidden={index >= botCount}>
                <BotDeckPicker label={botCount === 1 && index === 0 ? "Deck des Bots" : `Deck von Bot ${index + 1}`} decks={decks} format={format} api={api} onChange={result => setBotDecks(current => current.map((item, i) => (i === index ? result : item)))} />
              </div>
            ))}
          </>
        )}

        {error && <div className="error" role="alert">{error}</div>}

        {mode === "join" ? (
          joinable && <button type="button" className="primary game-main-action" disabled={!deck.ok || busy} onClick={join}>Beitreten</button>
        ) : (
          <button type="button" className="primary game-main-action" disabled={!deck.ok || !botsReady || busy} onClick={create}>
            {withBot ? "Weiter zum Spielraum" : "Raum erstellen"}
          </button>
        )}
      </div>

      <HistoryPanel api={api} />
      <ReportsPanel api={api} />
    </section>
  );
}
