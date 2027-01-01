import { useEffect, useMemo, useRef, useState } from "react";
import Modal from "../components/Modal";
import type { DeckRecord } from "../types";
import { DeckTestError, incompleteCards, prepareTest, type Setup, type Swap } from "./prepare";
import { runTest, type Results } from "./runner";
import { FAIR_SHARE, MIN_SIDE, compare, summarize, type DeckReport } from "./stats";
import "./deckTest.css";

type Mode = "single" | "deck" | "swaps";
type Run = { status: "idle" | "loading" | "running" | "done"; step: string; done: number; total: number; started: number };
const IDLE: Run = { status: "idle", step: "", done: 0, total: 0, started: 0 };
const GAMES = [200, 500, 1000];
const MODES: Array<[Mode, string]> = [["single", "Nur dieses Deck"], ["swaps", "Karten tauschen"], ["deck", "Anderes Deck"]];

const percent = (value: number) => `${Math.round(value * 100)} %`;
const points = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : "±"}${Math.abs(value * 100).toFixed(0)}`;
const decimal = (value: number) => value.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const isBasic = (typeLine: string) => /^Basic\b/i.test(typeLine);

function WinRate({ title, report }: { title: string; report: DeckReport }) {
  const { value, low, high } = report.winRate;
  return (
    <div className="dt-rate">
      <span className="muted">{title}</span>
      <strong>{percent(value)}</strong>
      <div className="dt-scale" role="img" aria-label={`Siegquote ${percent(value)}, Schwankungsbereich ${percent(low)} bis ${percent(high)}, ausgeglichen wären ${percent(FAIR_SHARE)}`}>
        <span className="dt-band" style={{ left: `${(low * 100).toFixed(1)}%`, width: `${((high - low) * 100).toFixed(1)}%` }} />
        <span className="dt-fair" style={{ left: `${FAIR_SHARE * 100}%` }} />
        <span className="dt-dot" style={{ left: `${(value * 100).toFixed(1)}%` }} />
      </div>
      <small className="muted">{percent(low)} bis {percent(high)} · {report.games} Partien</small>
    </div>
  );
}

function Facts({ report }: { report: DeckReport }) {
  const share = (list: DeckReport["reasons"]) => {
    const total = list.reduce((sum, item) => sum + item.count, 0);
    return list.slice(0, 3).map(item => `${item.label} ${percent(item.count / total)}`).join(", ");
  };
  return (
    <dl className="dt-facts">
      <div><dt>Sieg im Schnitt in Runde</dt><dd>{report.winRound === null ? "–" : decimal(report.winRound)}</dd></div>
      <div><dt>So gewinnt das Deck</dt><dd>{share(report.reasons) || "–"}</dd></div>
      <div><dt>So verliert es</dt><dd>{share(report.losses) || "–"}</dd></div>
      <div><dt>Länder im Spiel</dt><dd>{report.lands.length === 0 ? "–" : report.lands.map((value, i) => `Runde ${i + 1}: ${decimal(value)}`).join(" · ")}</dd></div>
    </dl>
  );
}

function Impact({ report, onSwap }: { report: DeckReport; onSwap?: (name: string) => void }) {
  const [all, setAll] = useState(false);
  const { impact } = report;
  if (impact.length === 0) {
    return <p className="muted">Für den Einfluss einzelner Karten braucht es mehr Partien (je mindestens {MIN_SIDE} mit und ohne die Karte).</p>;
  }
  const widest = Math.max(...impact.map(card => Math.abs(card.delta) + card.margin), 0.1);
  const at = (value: number) => `${(50 + (value / widest) * 50).toFixed(1)}%`;
  const shown = all || impact.length <= 12 ? impact : [...impact.slice(0, 6), ...impact.slice(-6)];
  return (
    <section>
      <h3>Einfluss der Karten</h3>
      <p className="muted">
        Siegquote mit der Karte (bis Runde 6 auf der Hand) minus Siegquote ohne sie, in Prozentpunkten. Der Strich zeigt den Schwankungsbereich:
        Reicht er über die Mitte, ist der Unterschied noch nicht sicher. Bei so vielen Karten ist auch mal ein klarer Ausreißer Zufall.
      </p>
      <ul className="dt-impact">
        {shown.map((card, index) => {
          const sure = Math.abs(card.delta) > card.margin;
          return (
            <li key={card.name} className={`${sure ? (card.delta > 0 ? "good" : "bad") : "open"}${!all && shown !== impact && index === 6 ? " gap" : ""}`}>
              <span>{card.name}</span>
              <span className="dt-impact-bar" aria-hidden="true">
                <i style={{ left: at(card.delta - card.margin), right: `${(50 - ((card.delta + card.margin) / widest) * 50).toFixed(1)}%` }} />
                <b style={{ left: at(card.delta) }} />
              </span>
              <strong>{points(card.delta)}</strong>
              <small className="muted">± {(card.margin * 100).toFixed(0)}</small>
            </li>
          );
        })}
      </ul>
      <div className="dt-field">
      {impact.length > 12 && <button type="button" className="secondary" onClick={() => setAll(value => !value)}>{all ? "Nur stärkste und schwächste" : `Alle ${impact.length} Karten`}</button>}
      {onSwap && <button type="button" className="secondary" onClick={() => onSwap(impact[impact.length - 1].name)}>Schwächste Karte tauschen und vergleichen</button>}
      </div>
    </section>
  );
}

function SwapRows({ deck, swaps, onChange }: { deck: DeckRecord; swaps: Swap[]; onChange: (swaps: Swap[]) => void }) {
  const names = useMemo(() => [...new Set(deck.cards.map(card => card.name))].sort((a, b) => a.localeCompare(b)), [deck]);
  const edit = (index: number, change: Partial<Swap>) => onChange(swaps.map((swap, i) => (i === index ? { ...swap, ...change } : swap)));
  return (
    <div className="dt-swaps">
      {swaps.map((swap, index) => (
        <div key={index}>
          <select aria-label={`Tausch ${index + 1}: Karte raus`} value={swap.out} onChange={event => edit(index, { out: event.target.value })}>
            <option value="">Karte raus …</option>
            {names.map(name => <option key={name}>{name}</option>)}
          </select>
          <span aria-hidden="true">→</span>
          <input aria-label={`Tausch ${index + 1}: Karte rein`} placeholder="Karte rein (englischer Name)" value={swap.in} onChange={event => edit(index, { in: event.target.value })} />
          {swaps.length > 1 && <button type="button" className="secondary" aria-label={`Tausch ${index + 1} entfernen`} onClick={() => onChange(swaps.filter((_, i) => i !== index))}>×</button>}
        </div>
      ))}
      {swaps.length < 15 && <button type="button" className="secondary" onClick={() => onChange([...swaps, { out: "", in: "" }])}>Weiterer Tausch</button>}
    </div>
  );
}

/**
 * Deck-Test: Bots spielen das Deck hunderte Male zu viert gegen fertige Commander-Decks. Auf Wunsch tritt eine zweite Version
 * mit denselben Gegnern, Plätzen und derselben Mischung an.
 */
export default function DeckTestDialog({ deck, decks, onClose }: { deck: DeckRecord; decks: DeckRecord[]; onClose: () => void }) {
  const [mode, setMode] = useState<Mode>("single");
  const [games, setGames] = useState(500);
  const [otherId, setOtherId] = useState("");
  const [swaps, setSwaps] = useState<Swap[]>([{ out: "", in: "" }]);
  const [run, setRun] = useState<Run>(IDLE);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [results, setResults] = useState<Results | null>(null);
  const [error, setError] = useState("");
  const stop = useRef<() => void>(() => undefined);
  const attempt = useRef(0);
  useEffect(() => () => {
    attempt.current += 1;
    stop.current();
  }, []);

  const others = decks.filter(item => item.format === "commander" && item.id !== deck.id);
  const filled = swaps.filter(swap => swap.out && swap.in.trim());
  const ready = mode === "single" || (mode === "deck" ? Boolean(otherId) : filled.length > 0 && filled.length === swaps.filter(swap => swap.out || swap.in.trim()).length);
  const busy = run.status === "loading" || run.status === "running";

  const start = async () => {
    const mine = (attempt.current += 1);
    setError("");
    setResults(null);
    setSetup(null);
    setRun({ ...IDLE, status: "loading", step: "Wird vorbereitet …" });
    try {
      const prepared = await prepareTest(deck, {
        other: mode === "deck" ? others.find(item => item.id === otherId) ?? null : null,
        swaps: mode === "swaps" ? filled.map(swap => ({ out: swap.out, in: swap.in.trim() })) : [],
        onStep: step => attempt.current === mine && setRun(current => ({ ...current, step }))
      });
      if (attempt.current !== mine) return;
      setSetup(prepared);
      setRun({ status: "running", step: "", done: 0, total: games * (prepared.other ? 2 : 1), started: Date.now() });
      let drawn = 0;
      stop.current = runTest(prepared, games, {
        onProgress: (current, done, total) => {
          // Zwischenstände höchstens zweimal je Sekunde zeichnen
          if (done < total && Date.now() - drawn < 500) return;
          drawn = Date.now();
          setResults({ a: new Map(current.a), b: new Map(current.b) });
          setRun(before => ({ ...before, done, total }));
        },
        onDone: () => setRun(before => ({ ...before, status: "done" })),
        onError: message => {
          setError(message);
          setRun(IDLE);
        }
      });
    } catch (cause) {
      if (attempt.current !== mine) return;
      setError(cause instanceof DeckTestError || cause instanceof Error ? cause.message : "Der Test konnte nicht gestartet werden.");
      setRun(IDLE);
    }
  };
  const top = useRef<HTMLDivElement>(null);
  const suggestSwap = (name: string) => {
    setMode("swaps");
    setSwaps([{ out: name, in: "" }]);
    top.current?.scrollIntoView?.({ block: "start" });
  };
  const cancel = () => {
    attempt.current += 1;
    stop.current();
    setRun(before => ({ ...before, status: results ? "done" : "idle" }));
  };

  const names = useMemo(() => setup?.deck.main.filter(card => !isBasic(card.typeLine)).map(card => card.name) ?? [], [setup]);
  const gaps = useMemo(() => (setup ? incompleteCards(setup.deck) : []), [setup]);
  const report = useMemo(() => (results ? summarize([...results.a.values()], names) : null), [results, names]);
  const second = useMemo(() => (results && setup?.other ? summarize([...results.b.values()]) : null), [results, setup]);
  const duel = useMemo(() => (results && setup?.other ? compare(results.a, results.b) : null), [results, setup]);
  const remaining = run.status === "running" && run.done >= 10 ? Math.ceil(((Date.now() - run.started) / run.done) * (run.total - run.done) / 60_000) : null;
  const secondName = mode === "swaps" ? "Mit Tausch" : setup?.other?.name ?? "";

  return (
    <Modal
      title={`Deck-Test: ${deck.name}`}
      onClose={onClose}
      footer={busy
        ? <button type="button" className="secondary" onClick={cancel}>Anhalten</button>
        : <button type="button" className="primary" disabled={!ready} onClick={() => void start()}>{results ? "Neu testen" : "Test starten"}</button>}
    >
      <div className="deck-test" ref={top}>
        <p className="muted">Bots spielen dein Deck zu viert gegen zufällige fertige Commander-Decks. Der Test läuft auf deinem Gerät, lass dieses Fenster so lange offen.</p>
        <fieldset disabled={busy}>
          <div className="dt-field" role="group" aria-label="Was wird getestet?">
            <div className="segmented">{MODES.map(([value, label]) => <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)}>{label}</button>)}</div>
          </div>
          {mode === "deck" && (
            <select aria-label="Vergleichsdeck" value={otherId} onChange={event => setOtherId(event.target.value)}>
              <option value="">{others.length === 0 ? "Kein weiteres Commander-Deck vorhanden" : "Vergleichen mit …"}</option>
              {others.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          )}
          {mode === "swaps" && <SwapRows deck={deck} swaps={swaps} onChange={setSwaps} />}
          <div className="dt-field" role="group" aria-label="Anzahl der Partien">
            <span>Partien</span>
            <div className="segmented">{GAMES.map(value => <button key={value} type="button" aria-pressed={games === value} onClick={() => setGames(value)}>{value.toLocaleString("de-DE")}</button>)}</div>
          </div>
        </fieldset>

        {error && <div className="error" role="alert">{error}</div>}
        {run.status === "loading" && <p role="status">{run.step}</p>}
        {run.status === "running" && (
          <div className="dt-progress" role="status">
            <progress value={run.done} max={run.total} aria-label="Fortschritt" />
            <span>{run.done} von {run.total} Partien{remaining !== null && ` · noch etwa ${remaining} Min.`}</span>
          </div>
        )}

        {report && report.games > 0 && (
          <>
            <div className="dt-rates">
              <WinRate title={second ? deck.name : "Siegquote"} report={report} />
              {second && second.games > 0 && <WinRate title={secondName} report={second} />}
            </div>
            <p className="muted">Der senkrechte Strich bei {percent(FAIR_SHARE)} ist ausgeglichen: Bei vier gleich starken Decks gewinnt jedes ein Viertel der Partien.</p>
            {duel && duel.games > 0 && (
              <p className={`dt-verdict${duel.clear ? (duel.delta > 0 ? " good" : " bad") : ""}`}>
                <strong>{duel.clear ? `„${secondName}“ ist ${duel.delta > 0 ? "stärker" : "schwächer"}` : "Kein sicherer Unterschied"}</strong>
                {` ${points(duel.delta)} Prozentpunkte (± ${(duel.margin * 100).toFixed(0)}) bei ${duel.games} gleichen Partien mit denselben Gegnern und derselben Mischung.`}
                {duel.onlyA + duel.onlyB > 0 && ` Nur die erste Version gewann ${duel.onlyA}, nur die zweite ${duel.onlyB}.`}
              </p>
            )}
            <Facts report={report} />
            <Impact report={report} onSwap={busy ? undefined : suggestSwap} />
            {gaps.length > 0 && (
              <details className="dt-gaps">
                <summary>{gaps.length === 1 ? "1 Karte" : `${gaps.length} Karten`} spielt der Bot nur teilweise oder gar nicht</summary>
                <p className="muted">Ihren Text setzt das Spiel noch nicht vollständig um. Das Deck ist dadurch eher stärker, als der Test zeigt: {gaps.join(", ")}.</p>
              </details>
            )}
            {report.failed > 0 && <p className="muted">{report.failed} Partien wurden wegen eines Regelfehlers nicht gewertet.</p>}
            <p className="muted">Bots spielen solide, aber ohne Kombos und Absprachen. Am aussagekräftigsten ist der Vergleich zweier Versionen.</p>
          </>
        )}
      </div>
    </Modal>
  );
}
