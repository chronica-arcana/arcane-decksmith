import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import ToastHost from "../../components/ToastHost";
import { loadCollection, loadDeck } from "../../db";
import { getCards, searchCards } from "../../scryfall";
import type { CardRecord, DeckRecord } from "../../types";
import { BUNDLED_GAME_CHANGERS, evaluateBracket, gameChangerKey, type GameChangerList } from "../bracket";
import { subscribeDeck } from "../channel";
import { canAddCopy, missingCardIds, ownedNames, synergyCardsFromDeck } from "../deckInput";
import { buildSynergyGraph, connectivityOf } from "../graph";
import { drawHand } from "../hand";
import { scoreGraph } from "../score";
import { applyChanges, diffChanges, hasChanges, INITIAL_SIM, simReducer } from "../simulation";
import type { SynergyCard } from "../types";
import { computeDisplay, INITIAL_VIEW, keyCardIds, ROLE_COLORS, ROLE_LABELS, type GraphFilter, type ViewState } from "../view";
import { CardDetails, CardTooltip } from "./CardInfo";
import CardPicker from "./CardPicker";
import ContextMenu, { type MenuItem } from "./ContextMenu";
import ExportDialog from "./ExportDialog";
import GraphCanvas, { type GraphCanvasHandle } from "./GraphCanvas";
import { BracketBadge, ScoreDisplay } from "./Hud";
import "./synergy.css";

const FILTERS: Array<[GraphFilter, string]> = [
  ["all", "Alle"],
  ["synergies", "Nur Synergien"],
  ["loops", "Nur Loops"],
  ["conflicts", "Nur Konflikte"],
  ["isolated", "Nur isolierte Karten"]
];

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Lädt Deck und Sammlung und hält das Deck über den Live-Kanal aktuell. */
export default function SynergyWindow({ uid, deckId }: { uid: string; deckId: string }) {
  const [deck, setDeck] = useState<DeckRecord | null>(null);
  const [collection, setCollection] = useState<CardRecord[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    let live = false;
    const unsubscribe = subscribeDeck(deckId, next => {
      live = true;
      setError("");
      setDeck(next);
    });
    Promise.all([loadDeck(uid, deckId), loadCollection(uid)])
      .then(([loadedDeck, loadedCollection]) => {
        if (cancelled) return;
        setCollection(loadedCollection);
        if (live) return; // Entwurf aus dem Editor ist neuer als der gespeicherte Stand
        if (loadedDeck) setDeck(loadedDeck);
        else setError("Dieses Deck existiert nicht mehr.");
      })
      .catch((reason: unknown) => { if (!cancelled) setError(`Daten konnten nicht geladen werden: ${errorText(reason)}`); });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [uid, deckId]);

  useEffect(() => {
    document.title = deck ? `${deck.name} · 3D-Synergien` : "3D-Synergien · Arcane Decksmith";
  }, [deck]);

  if (error) return <div className="synergy-window"><div className="synergy-message" role="alert"><h2>Synergie-Ansicht</h2><p>{error}</p></div></div>;
  if (!deck || !collection) return <div className="synergy-window"><div className="synergy-message"><p>Deck wird geladen…</p></div></div>;
  return <SynergyView deck={deck} collection={collection} />;
}

export function SynergyView({ deck, collection }: { deck: DeckRecord; collection: CardRecord[] }) {
  const [fetched, setFetched] = useState<CardRecord[]>([]);
  const [incomplete, setIncomplete] = useState(false);
  const [gameChangers, setGameChangers] = useState<GameChangerList>(BUNDLED_GAME_CHANGERS);
  const [sim, dispatch] = useReducer(simReducer, INITIAL_SIM);
  const [view, setView] = useState<ViewState>(INITIAL_VIEW);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<{ id: string; x: number; y: number } | null>(null);
  const [menu, setMenu] = useState<{ id: string | null; x: number; y: number } | null>(null);
  const [details, setDetails] = useState<string | null>(null);
  const [picker, setPicker] = useState<{ replace: string | null } | null>(null);
  const [exporting, setExporting] = useState(false);
  const canvas = useRef<GraphCanvasHandle>(null);
  const pointer = useRef({ x: 0, y: 0 });

  // Regeltexte, die weder Deck noch Sammlung enthalten, einmalig von Scryfall holen
  const pool = useMemo(() => [...fetched, ...collection], [fetched, collection]);
  const missing = missingCardIds(deck, pool).sort().join(",");
  useEffect(() => {
    if (!missing) return;
    let cancelled = false;
    getCards(missing.split(","))
      .then(cards => {
        if (cancelled) return;
        if (cards.length > 0) setFetched(current => [...current, ...cards]);
        if (cards.length < missing.split(",").length) setIncomplete(true);
      })
      .catch(() => { if (!cancelled) setIncomplete(true); });
    return () => { cancelled = true; };
  }, [missing]);

  // Aktuelle Game-Changer-Liste; ohne Netz gilt die mitgelieferte
  useEffect(() => {
    let cancelled = false;
    searchCards("is:gamechanger")
      .then(cards => {
        if (!cancelled && cards.length > 20) setGameChangers(new Map(cards.map(card => [gameChangerKey(card.name), card.game_changer_category ?? BUNDLED_GAME_CHANGERS.get(gameChangerKey(card.name)) ?? ""])));
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  const owned = useMemo(() => ownedNames(collection), [collection]);
  const base = useMemo(() => synergyCardsFromDeck(deck, pool, owned), [deck, pool, owned]);
  const cards = useMemo(() => (sim.active ? applyChanges(base, sim.present) : base), [base, sim.active, sim.present]);

  const evaluate = useCallback((list: SynergyCard[]) => {
    const graph = buildSynergyGraph(list);
    return { graph, score: scoreGraph(graph), bracket: deck.format === "commander" ? evaluateBracket(graph, { gameChangers, cedh: deck.cedh }) : null };
  }, [deck.cedh, deck.format, gameChangers]);
  const original = useMemo(() => evaluate(base), [evaluate, base]);
  const current = useMemo(() => (cards === base ? original : evaluate(cards)), [cards, base, original, evaluate]);
  const { graph } = current;
  const nodesById = useMemo(() => new Map(graph.nodes.map(node => [node.id, node])), [graph]);
  const connectivity = useMemo(() => connectivityOf(graph), [graph]);
  const keyCards = useMemo(() => keyCardIds(graph), [graph]);
  const diff = useMemo(() => diffChanges(base, sim.present), [base, sim.present]);
  const changed = sim.active && hasChanges(diff);

  // Verweise auf inzwischen entfernte Karten ignorieren
  const known = useCallback((id: string | null | undefined) => (id && nodesById.has(id) ? id : null), [nodesById]);
  const highlightId = known(hovered?.id) ?? known(selected);
  const input = useMemo(() => {
    const active: ViewState = { ...view, focusId: known(view.focusId), highlightId, hand: view.hand?.filter(id => nodesById.has(id)) ?? null };
    return { graph, view: active, display: computeDisplay(graph, active, connectivity), connectivity, keyCards };
  }, [graph, view, highlightId, connectivity, keyCards, known, nodesById]);

  const patch = (next: Partial<ViewState>) => setView(currentView => ({ ...currentView, ...next }));

  // Strg+Z / Strg+Y in der Simulation, Escape hebt Auswahl und Fokus auf
  const dialogOpen = Boolean(picker || exporting || details || menu);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (dialogOpen) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && (key === "z" || key === "y")) {
        event.preventDefault();
        dispatch({ type: key === "y" || event.shiftKey ? "redo" : "undo" });
      } else if (event.key === "Escape") {
        setSelected(null);
        setView(currentView => ({ ...currentView, focusId: null }));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dialogOpen]);

  // Fenster nicht versehentlich mit offenen Änderungen schließen
  useEffect(() => {
    if (!changed) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed]);

  const leaveSimulation = () => {
    if (changed) setExporting(true);
    else dispatch({ type: "stop" });
  };

  const canvasItems: MenuItem[] = [
    ...(sim.active
      ? ([
          { type: "heading", label: "Simulation" },
          { type: "action", label: "Karte hinzufügen …", run: () => setPicker({ replace: null }) },
          { type: "action", label: "Rückgängig (Strg+Z)", disabled: sim.past.length === 0, run: () => dispatch({ type: "undo" }) },
          { type: "action", label: "Wiederholen (Strg+Y)", disabled: sim.future.length === 0, run: () => dispatch({ type: "redo" }) },
          { type: "action", label: "Änderungen exportieren …", disabled: !changed, run: () => setExporting(true) }
        ] satisfies MenuItem[])
      : []),
    { type: "heading", label: "Ansicht" },
    { type: "action", label: "Ansicht zurücksetzen", run: () => { patch({ focusId: null }); setSelected(null); canvas.current?.resetCamera(); } },
    { type: "action", label: "Basis-Länder einblenden", checked: view.showBasics, run: () => patch({ showBasics: !view.showBasics }) },
    { type: "action", label: "Nach Rolle einfärben", checked: view.colorByRole, run: () => patch({ colorByRole: !view.colorByRole }) },
    { type: "heading", label: "Filter" },
    ...FILTERS.map(([filter, label]): MenuItem => ({ type: "action", label, checked: view.filter === filter, run: () => patch({ filter }) })),
    { type: "heading", label: "Hand-Simulation" },
    { type: "action", label: "7 Karten ziehen (Starthand)", disabled: cards.length === 0, run: () => { setSelected(null); patch({ hand: drawHand(cards), focusId: null }); } },
    { type: "action", label: "Hand zurücksetzen", disabled: !view.hand, run: () => patch({ hand: null }) }
  ];

  const nodeItems = (id: string): MenuItem[] => [
    { type: "action", label: "Verbindungen isolieren", checked: view.focusId === id, run: () => patch({ focusId: view.focusId === id ? null : id, hand: null }) },
    { type: "action", label: "Details & Begründungen", run: () => setDetails(id) },
    ...(sim.active
      ? ([
          { type: "heading", label: "Simulation" },
          { type: "action", label: "Karte ersetzen …", run: () => setPicker({ replace: id }) },
          { type: "action", label: "Karte entfernen", danger: true, run: () => dispatch({ type: "remove", id }) }
        ] satisfies MenuItem[])
      : [])
  ];

  const pick = (card: SynergyCard) => {
    if (picker?.replace) dispatch({ type: "replace", id: picker.replace, card, commander: nodesById.get(picker.replace)?.isCommander });
    else dispatch({ type: "add", card });
    setPicker(null);
  };

  const menuNode = known(menu?.id);
  const tooltipNode = hovered && !menu && !details && !picker && !exporting ? nodesById.get(hovered.id) : undefined;
  const detailNode = details ? nodesById.get(details) : undefined;
  const commanderColors = deck.format === "commander" ? [...new Set(cards.filter(card => card.isCommander).flatMap(card => card.colorIdentity))] : null;
  const handCounts = view.hand?.reduce((counts, id) => counts.set(id, (counts.get(id) ?? 0) + 1), new Map<string, number>());
  const handEdges = view.hand ? graph.edges.filter(edge => input.display.edges.get(edge.id) !== "hidden") : [];

  return (
    <div className={`synergy-window${sim.active ? " simulating" : ""}`} onPointerMove={event => { pointer.current = { x: event.clientX, y: event.clientY }; }}>
      <GraphCanvas
        ref={canvas}
        input={input}
        onHover={id => setHovered(id ? { id, ...pointer.current } : null)}
        onSelect={setSelected}
        onMenu={(id, x, y) => setMenu({ id, x, y })}
      />

      <header className="synergy-hud">
        <ScoreDisplay breakdown={current.score} baseline={sim.active ? original.score.score : null} />
        {current.bracket && <BracketBadge result={current.bracket} />}
        <h1>{deck.name}</h1>
      </header>

      {sim.active && <div className="synergy-banner" role="status">SIMULATIONSMODUS<small>{diff.added.length + diff.removed.length === 0 ? "Rechtsklick: Karten hinzufügen, entfernen, tauschen" : `+${diff.added.reduce((sum, item) => sum + item.count, 0)} / −${diff.removed.reduce((sum, item) => sum + item.count, 0)} Karten`}</small></div>}

      <button type="button" className="synergy-sim-button" aria-pressed={sim.active} onClick={() => (sim.active ? leaveSimulation() : dispatch({ type: "start" }))}>
        {sim.active ? "Simulation beenden" : "Simulationsmodus"}
      </button>

      {view.colorByRole && (
        <ul className="synergy-legend" aria-label="Farben der Rollen">
          {(Object.keys(ROLE_COLORS) as Array<keyof typeof ROLE_COLORS>).map(role => <li key={role}><i style={{ background: ROLE_COLORS[role] }} />{ROLE_LABELS[role]}</li>)}
        </ul>
      )}

      {handCounts && (
        <section className="synergy-hand" aria-label="Starthand">
          <b>Starthand · {handEdges.length} {handEdges.length === 1 ? "Verbindung" : "Verbindungen"}</b>
          <span>{[...handCounts].map(([id, count]) => `${count > 1 ? `${count}× ` : ""}${nodesById.get(id)?.name ?? id}`).join(" · ")}</span>
        </section>
      )}

      {cards.length === 0 && <div className="synergy-message"><p>Dieses Deck enthält noch keine Karten.</p></div>}
      {missing && incomplete && <p className="synergy-incomplete" role="status">Zu einigen Karten fehlt der Regeltext; ihre Verbindungen sind unvollständig.</p>}

      {tooltipNode && <CardTooltip graph={graph} node={tooltipNode} connectivity={connectivity.get(tooltipNode.id)!} x={hovered!.x} y={hovered!.y} />}
      {detailNode && <CardDetails key={detailNode.id} graph={graph} node={detailNode} connectivity={connectivity.get(detailNode.id)!} onSelect={id => { setDetails(id); setSelected(id); }} onClose={() => setDetails(null)} />}
      {menu && <ContextMenu x={menu.x} y={menu.y} title={menuNode ? nodesById.get(menuNode)!.name : deck.name} items={menuNode ? nodeItems(menuNode) : canvasItems} onClose={() => setMenu(null)} />}
      {picker && (
        <CardPicker
          title={picker.replace ? `„${nodesById.get(picker.replace)?.name ?? ""}“ ersetzen` : "Karte hinzufügen"}
          collection={collection}
          owned={owned}
          colors={commanderColors}
          blocked={card => !canAddCopy(cards, card, deck.format)}
          onPick={pick}
          onClose={() => setPicker(null)}
        />
      )}
      {exporting && (
        <ExportDialog
          input={{ deckName: deck.name, diff, scoreBefore: original.score.score, scoreAfter: current.score.score, bracketBefore: original.bracket?.label ?? null, bracketAfter: current.bracket?.label ?? null }}
          onContinue={() => setExporting(false)}
          onDiscard={() => { setExporting(false); dispatch({ type: "stop" }); }}
        />
      )}
      <ToastHost />
    </div>
  );
}
