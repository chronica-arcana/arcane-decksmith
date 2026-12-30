import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import Icon from "../../components/Icon";
import ToastHost from "../../components/ToastHost";
import { loadCollection, loadDeck } from "../../db";
import type { CardRecord, DeckRecord } from "../../types";
import { evaluateBracket } from "../bracket";
import { subscribeDeck } from "../channel";
import { canAddCopy, ownedNames, synergyCardsFromDeck } from "../deckInput";
import { buildSynergyGraph } from "../graph";
import { drawHand, manaLinks } from "../hand";
import { connectivityOf, scoreGraph } from "../score";
import { restoreSim, toSavedChanges, type SavedSim } from "../savedSims";
import { applyChanges, diffChanges, hasChanges, INITIAL_SIM, NO_CHANGES, simReducer, type SimChanges } from "../simulation";
import type { SynergyCard } from "../types";
import { useGoldfish } from "../useGoldfish";
import { useCompletePool, useGameChangers, usePowerValues } from "../useDeckBracket";
import { activeFilters, clearFilters, computeDisplay, FILTERS, INITIAL_VIEW, keyCardIds, ROLE_COLORS, ROLE_LABELS, selectFilter, type GraphFilter, type ViewState } from "../view";
import { CardDetails, CardSheet, CardTooltip } from "./CardInfo";
import AdvisorDialog, { type Advice } from "./AdvisorDialog";
import CardPicker from "./CardPicker";
import ContextMenu, { type MenuItem } from "./ContextMenu";
import ExportDialog from "./ExportDialog";
import GraphCanvas, { type GraphCanvasHandle } from "./GraphCanvas";
import { BracketBadge, ScoreDisplay, TempoBadge } from "./Hud";
import ImportDialog from "./ImportDialog";
import SimsDialog from "./SimsDialog";
import { useTouchLayout } from "./touch";
import "./synergy.css";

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
    document.title = deck ? `${deck.name} · 3D-Ansicht` : "3D-Ansicht · Arcane Decksmith";
  }, [deck]);

  if (error) return <div className="synergy-window"><div className="synergy-message" role="alert"><h2>3D-Ansicht</h2><p>{error}</p></div></div>;
  if (!deck || !collection) return <div className="synergy-window"><div className="synergy-message"><p>Deck wird geladen…</p></div></div>;
  return <SynergyView uid={uid} deck={deck} collection={collection} />;
}

export function SynergyView({ uid, deck, collection }: { uid: string; deck: DeckRecord; collection: CardRecord[] }) {
  const [sim, dispatch] = useReducer(simReducer, INITIAL_SIM);
  const [view, setView] = useState<ViewState>(INITIAL_VIEW);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<{ id: string; x: number; y: number } | null>(null);
  const [menu, setMenu] = useState<{ id: string | null; list?: "view" | "filter"; x: number; y: number } | null>(null);
  const [details, setDetails] = useState<string | null>(null);
  const [picker, setPicker] = useState<{ replace: string | null } | null>(null);
  const [advisor, setAdvisor] = useState<Advice | null>(null);
  const [lastAdvice, setLastAdvice] = useState<Advice | null>(null);
  const [exporting, setExporting] = useState<"stay" | "leave" | null>(null);
  const [simsOpen, setSimsOpen] = useState<"stay" | "leave" | null>(null);
  /** Zuletzt gespeicherter oder geladener Stand; stimmt `changes` mit der Simulation überein, ist nichts offen. */
  const [saved, setSaved] = useState<{ name: string; changes: SimChanges | null } | null>(null);
  const [importing, setImporting] = useState(false);
  const canvas = useRef<GraphCanvasHandle>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const touch = useTouchLayout();

  const { pool: texts, incomplete } = useCompletePool(deck, collection);
  const pool = usePowerValues(deck, texts);
  const gameChangers = useGameChangers();

  const owned = useMemo(() => ownedNames(collection), [collection]);
  const base = useMemo(() => synergyCardsFromDeck(deck, pool, owned), [deck, pool, owned]);
  const cards = useMemo(() => (sim.active ? applyChanges(base, sim.present) : base), [base, sim.active, sim.present]);

  const evaluate = useCallback((list: SynergyCard[]) => {
    const graph = buildSynergyGraph(list);
    return { graph, score: scoreGraph(graph), bracket: deck.format === "commander" ? evaluateBracket(graph, { gameChangers }) : null };
  }, [deck.format, gameChangers]);
  const original = useMemo(() => evaluate(base), [evaluate, base]);
  const current = useMemo(() => (cards === base ? original : evaluate(cards)), [cards, base, original, evaluate]);
  // Testspiele gibt es nur für Commander: Mulligan-Regeln und Vergleichswerte gelten nur dort
  const originalInput = useMemo(() => (deck.format === "commander" ? { cards: base, plan: original.score.plan[0]?.cards ?? [] } : null), [deck.format, base, original]);
  const currentInput = useMemo(
    () => (cards === base || deck.format !== "commander" ? originalInput : { cards, reference: base, plan: current.score.plan[0]?.cards ?? [] }),
    [cards, base, deck.format, originalInput, current]
  );
  const originalTempo = useGoldfish(originalInput);
  const changedTempo = useGoldfish(currentInput === originalInput ? null : currentInput);
  const tempo = currentInput === originalInput ? originalTempo : changedTempo;
  const { graph } = current;
  const nodesById = useMemo(() => new Map(graph.nodes.map(node => [node.id, node])), [graph]);
  const connectivity = useMemo(() => connectivityOf(graph), [graph]);
  const keyCards = useMemo(() => keyCardIds(graph), [graph]);
  const diff = useMemo(() => diffChanges(base, sim.present), [base, sim.present]);
  const changed = sim.active && (hasChanges(diff) || sim.present.commanders !== undefined);
  const unsaved = changed && saved?.changes !== sim.present;

  // Verweise auf inzwischen entfernte Karten ignorieren
  const known = useCallback((id: string | null | undefined) => (id && nodesById.has(id) ? id : null), [nodesById]);
  // Nur bei gezogenen Handkarten kommen die Linien von Ländern zu bezahlbaren Karten dazu; bewertet wird immer `graph`
  const { hand } = view;
  const shownGraph = useMemo(() => (hand ? { ...graph, edges: [...graph.edges, ...manaLinks(hand, graph.nodes)] } : graph), [graph, hand]);
  const highlightId = known(hovered?.id) ?? known(selected);
  const input = useMemo(() => {
    const active: ViewState = { ...view, focusId: known(view.focusId), highlightId, hand: view.hand?.filter(id => nodesById.has(id)) ?? null };
    return { graph: shownGraph, view: active, display: computeDisplay(shownGraph, active, connectivity), connectivity, keyCards };
  }, [shownGraph, view, highlightId, connectivity, keyCards, known, nodesById]);

  const patch = (next: Partial<ViewState>) => setView(currentView => ({ ...currentView, ...next }));
  const showFilter = (filter: GraphFilter) => { setSelected(null); setView(currentView => selectFilter(currentView, filter)); };
  const restrictions = activeFilters(view, id => nodesById.get(id)?.name);
  const resetFilters: MenuItem = { type: "action", label: "Filter zurücksetzen", disabled: restrictions.length === 0 && !selected, run: () => showFilter("all") };

  // Strg+Z / Strg+Y in der Simulation, Escape hebt Auswahl und Fokus auf
  const dialogOpen = Boolean(picker || advisor || exporting || simsOpen || importing || details || menu);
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
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  const resetView = () => {
    setView(INITIAL_VIEW);
    setSelected(null);
    canvas.current?.resetCamera();
  };

  const stopSimulation = () => {
    setSaved(null);
    dispatch({ type: "stop" });
  };
  const leaveSimulation = () => {
    if (unsaved) setExporting("leave");
    else stopSimulation();
  };
  const loadSim = (stored: SavedSim) => {
    const { changes, skipped } = restoreSim(stored, base, owned, deck.format);
    const applied = changes.added.length > 0 || Object.keys(changes.removed).length > 0 || changes.commanders !== undefined;
    if (applied) {
      setSelected(null);
      setView(clearFilters);
      dispatch({ type: "import", changes });
      setSaved({ name: stored.name, changes: skipped.length === 0 ? changes : null });
    }
    return { applied, skipped };
  };

  const drawStartingHand = () => { setSelected(null); patch({ hand: drawHand(cards), focusId: null }); };
  /** Öffnet eine Liste unter dem angeklickten Knopf (am Handy als Blatt am unteren Rand). */
  const openList = (button: HTMLElement, list?: "view" | "filter") => {
    const box = button.getBoundingClientRect();
    setMenu({ id: null, list, x: box.left, y: box.bottom + 6 });
  };
  const lists: Record<"main" | "view" | "filter", { title: string; items: MenuItem[] }> = {
    main: {
      title: deck.name,
      items: [
        { type: "action", label: "Gespeicherte Stände", run: () => setSimsOpen("stay") },
        { type: "action", label: "Deckliste importieren", run: () => setImporting(true) },
        { type: "action", label: "Ansichtsoptionen", run: () => { if (menu) setMenu({ ...menu, list: "view" }); } }
      ]
    },
    view: {
      title: "Ansichtsoptionen",
      items: [
        { type: "action", label: "Ansicht zurücksetzen", run: () => resetView() },
        { type: "action", label: "Basis-Länder einblenden", checked: view.showBasics, run: () => patch({ showBasics: !view.showBasics }) },
        { type: "action", label: "Nach Rolle einfärben", checked: view.colorByRole, run: () => patch({ colorByRole: !view.colorByRole }) }
      ]
    },
    filter: {
      title: "Filter",
      items: [...FILTERS.map(([filter, label]): MenuItem => ({ type: "action", label, checked: view.filter === filter, run: () => showFilter(filter) })), resetFilters]
    }
  };
  const openedList = lists[menu?.list ?? "main"];

  const menuNode = known(menu?.id);
  type ActionItem = Extract<MenuItem, { type: "action" }>;
  const lookItems = (id: string): ActionItem[] => [
    { type: "action", label: "Heranzoomen", run: () => { setSelected(id); canvas.current?.focusCard(id, true); } },
    { type: "action", label: "Verbindungen isolieren", checked: view.focusId === id, run: () => patch({ focusId: view.focusId === id ? null : id, hand: null }) },
    { type: "action", label: "Details & Begründungen", run: () => setDetails(id) }
  ];
  /** Ohne Karte geht die letzte Beratung weiter, damit sich ihre Vorschläge vergleichen lassen. */
  const openAdvisor = (replace: string | null) => setAdvisor(
    lastAdvice && (replace === null || lastAdvice.replace === replace) ? lastAdvice : { replace, wish: "", onlyOwned: false, result: null }
  );
  const simItems = (id: string): ActionItem[] => sim.active
    ? [
        { type: "action", label: "Karte ersetzen …", run: () => setPicker({ replace: id }) },
        ...(nodesById.get(id)?.isCommander ? [] : [{ type: "action", label: "KI-Ersatz suchen …", run: () => openAdvisor(id) } satisfies ActionItem]),
        { type: "action", label: "Karte entfernen", danger: true, run: () => dispatch({ type: "remove", id }) }
      ]
    : [];
  const nodeItems: MenuItem[] = !menuNode ? [] : [
    ...lookItems(menuNode),
    resetFilters,
    { type: "action", label: "Ansicht zurücksetzen", run: () => resetView() },
    ...(sim.active ? [{ type: "heading", label: "Simulation" } satisfies MenuItem, ...simItems(menuNode)] : [])
  ];

  const pick = (card: SynergyCard) => {
    if (picker?.replace) dispatch({ type: "replace", id: picker.replace, card, commander: nodesById.get(picker.replace)?.isCommander });
    else dispatch({ type: "add", card });
    setPicker(null);
  };

  const tooltipNode = hovered && !menu && !details && !picker && !advisor && !exporting && !simsOpen && !importing ? nodesById.get(hovered.id) : undefined;
  const sheetId = touch && !dialogOpen ? known(selected) : null;
  const detailNode = details ? nodesById.get(details) : undefined;
  const commanderColors = deck.format === "commander" ? [...new Set(cards.filter(card => card.isCommander).flatMap(card => card.colorIdentity))] : null;
  const handCounts = view.hand?.reduce((counts, id) => counts.set(id, (counts.get(id) ?? 0) + 1), new Map<string, number>());
  const handLands = view.hand?.filter(id => nodesById.get(id)?.typeLine.split(" // ")[0].includes("Land")).length ?? 0;
  const handEdges = view.hand ? shownGraph.edges.filter(edge => input.display.edges.get(edge.id) !== "hidden") : [];

  return (
    <div className={`synergy-window${sim.active ? " simulating" : ""}${touch ? " touch" : ""}`} onPointerMove={event => { pointer.current = { x: event.clientX, y: event.clientY }; }}>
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
        {currentInput && <TempoBadge state={tempo} baseline={sim.active ? originalTempo : null} />}
        <h1>{deck.name}</h1>
      </header>

      {sim.active && <div className="synergy-banner" role="status">SIMULATIONSMODUS<small>{diff.added.length + diff.removed.length === 0 ? (touch ? "Karte antippen zum Ersetzen oder Entfernen" : "Rechtsklick auf eine Karte: ersetzen oder entfernen") : `+${diff.added.reduce((sum, item) => sum + item.count, 0)} / −${diff.removed.reduce((sum, item) => sum + item.count, 0)} Karten`}</small></div>}

      <nav className="synergy-toolbar" aria-label="Bedienung">
        <button type="button" className="icon-only" aria-haspopup="menu" aria-label="Menü" title="Menü" onClick={event => openList(event.currentTarget)}><Icon name="menu" /></button>
        <button type="button" className={`icon-only${view.filter === "all" ? "" : " filtered"}`} aria-haspopup="menu" aria-label="Filter" title="Filter" onClick={event => openList(event.currentTarget, "filter")}><Icon name="filter" /></button>
        <button type="button" disabled={cards.length === 0} onClick={() => (hand ? patch({ hand: null }) : drawStartingHand())}>{hand ? "Hand ablegen" : "Handkarten ziehen"}</button>
        <button type="button" className="sim" aria-pressed={sim.active} aria-label={sim.active ? "Simulation beenden" : "Simulationsmodus"} onClick={() => (sim.active ? leaveSimulation() : dispatch({ type: "start" }))}>
          {touch ? (sim.active ? "Beenden" : "Simulation") : sim.active ? "Simulation beenden" : "Simulationsmodus"}
        </button>
      </nav>
      {sim.active && (
        <div className="synergy-sim-tools" role="toolbar" aria-label="Simulation">
          <button type="button" className="add" aria-label="Karte hinzufügen" title="Karte hinzufügen" onClick={() => setPicker({ replace: null })}>{touch ? "＋" : "＋ Karte"}</button>
          <button type="button" className="advisor" aria-label="KI-Beratung" title="KI-Beratung: passende Karte finden" onClick={() => openAdvisor(null)}>{touch ? "KI" : "✦ KI-Beratung"}</button>
          <button type="button" aria-label="Rückgängig" title="Rückgängig (Strg+Z)" disabled={sim.past.length === 0} onClick={() => dispatch({ type: "undo" })}>↶</button>
          <button type="button" aria-label="Wiederholen" title="Wiederholen (Strg+Y)" disabled={sim.future.length === 0} onClick={() => dispatch({ type: "redo" })}>↷</button>
        </div>
      )}

      {restrictions.length > 0 && (
        <div className="synergy-filter" role="status">
          <span>{restrictions.join(" · ")}</span>
          <button type="button" onClick={() => showFilter("all")}>Filter zurücksetzen</button>
        </div>
      )}

      {view.colorByRole && (
        <ul className="synergy-legend" aria-label="Farben der Rollen">
          {(Object.keys(ROLE_COLORS) as Array<keyof typeof ROLE_COLORS>).map(role => <li key={role}><i style={{ background: ROLE_COLORS[role] }} />{ROLE_LABELS[role]}</li>)}
        </ul>
      )}

      {handCounts && !sheetId && (
        <section className="synergy-hand" aria-label="Starthand">
          <b>Starthand · {handLands} {handLands === 1 ? "Land" : "Länder"} · {handEdges.length} {handEdges.length === 1 ? "Verbindung" : "Verbindungen"}</b>
          <span>{[...handCounts].map(([id, count]) => `${count > 1 ? `${count}× ` : ""}${nodesById.get(id)?.name ?? id}`).join(" · ")}</span>
        </section>
      )}

      {cards.length === 0 && <div className="synergy-message"><p>Dieses Deck enthält noch keine Karten.</p></div>}
      {incomplete && <p className="synergy-incomplete" role="status">Zu einigen Karten fehlt der Regeltext; ihre Verbindungen sind unvollständig.</p>}

      {tooltipNode && <CardTooltip graph={shownGraph} node={tooltipNode} connectivity={connectivity.get(tooltipNode.id)!} x={hovered!.x} y={hovered!.y} />}
      {sheetId && <CardSheet key={sheetId} graph={shownGraph} node={nodesById.get(sheetId)!} connectivity={connectivity.get(sheetId)!} actions={[...lookItems(sheetId), ...simItems(sheetId)]} onClose={() => setSelected(null)} />}
      {detailNode && <CardDetails key={detailNode.id} graph={shownGraph} node={detailNode} connectivity={connectivity.get(detailNode.id)!} onSelect={id => { setDetails(id); setSelected(id); canvas.current?.focusCard(id); }} onClose={() => setDetails(null)} />}
      {menu && <ContextMenu key={menu.list ?? "main"} x={menu.x} y={menu.y} title={menuNode ? nodesById.get(menuNode)!.name : openedList.title} items={menuNode ? nodeItems : openedList.items} sheet={touch} onClose={() => setMenu(null)} />}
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
      {advisor && (
        <AdvisorDialog
          initial={advisor}
          context={{ format: deck.format, cards, owned, blocked: card => !canAddCopy(cards, card, deck.format) }}
          onResult={setLastAdvice}
          onPick={(card, replace) => {
            dispatch(replace ? { type: "replace", id: replace, card } : { type: "add", card });
            setAdvisor(null);
          }}
          onClose={() => setAdvisor(null)}
        />
      )}
      {exporting && (
        <ExportDialog
          input={{ deckName: deck.name, diff, scoreBefore: original.score.score, scoreAfter: current.score.score, bracketBefore: original.bracket?.label ?? null, bracketAfter: current.bracket?.label ?? null }}
          onSave={() => { setSimsOpen(exporting); setExporting(null); }}
          onContinue={() => setExporting(null)}
          onDiscard={() => { setExporting(null); stopSimulation(); }}
        />
      )}
      {simsOpen && (
        <SimsDialog
          uid={uid}
          deckId={deck.id}
          current={changed ? toSavedChanges(base, sim.present, current.score.score) : null}
          currentName={saved?.name ?? null}
          unsaved={unsaved}
          onSaved={name => {
            if (simsOpen === "leave") stopSimulation();
            else setSaved({ name, changes: sim.present });
            setSimsOpen(null);
          }}
          onLoad={loadSim}
          onDeleted={name => setSaved(last => (last?.name === name ? null : last))}
          onExport={changed ? () => { setExporting(simsOpen); setSimsOpen(null); } : undefined}
          onClose={() => setSimsOpen(null)}
        />
      )}
      {importing && (
        <ImportDialog
          deck={deck}
          base={base}
          pool={pool}
          owned={owned}
          changes={sim.active ? sim.present : NO_CHANGES}
          replaces={changed}
          onImport={plan => { setSelected(null); setView(clearFilters); dispatch({ type: "import", changes: plan.changes }); }}
          onClose={() => setImporting(false)}
        />
      )}
      <ToastHost />
    </div>
  );
}
