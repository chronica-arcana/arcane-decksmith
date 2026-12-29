import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import {
  binderPage,
  binderPageCount,
  binderSections,
  indexOfSpot,
  openPages,
  spotAt,
  turnTarget,
  type BinderPage,
  type BinderSection,
  type BinderSpot,
  type Pocket,
  type SetLoad
} from "../binder";
import { getSetCards, getSets, type ScryfallSet } from "../scryfall";
import type { CardRecord } from "../types";
import "../binder.css";

/** Dauer des Umblätterns; muss zu `--turn` in binder.css passen. */
const TURN_MS = 900;
/** Streifen, aus denen sich die umblätternde Seite biegt. */
const STRIPS = 6;
/** Kurz warten, damit schnelles Durchblättern nicht jedes Set lädt. */
const LOAD_DELAY = 250;
const SWIPE = 45;

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof window.matchMedia === "function" && window.matchMedia(query).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}

function SetSymbol({ section }: { section: BinderSection }) {
  const [broken, setBroken] = useState(false);
  return section.icon && !broken
    ? <img className="binder-symbol" src={section.icon} alt="" onError={() => setBroken(true)} />
    : <span className="binder-symbol-text">{section.code.toUpperCase()}</span>;
}

function PocketView({ pocket, onOpenCard }: { pocket: Pocket; onOpenCard: (id: string) => void }) {
  if (pocket.kind === "owned") {
    const { card, count } = pocket;
    return (
      <button
        type="button"
        className="binder-pocket owned"
        onClick={() => onOpenCard(card.id)}
        aria-label={`${card.name}, Nummer ${pocket.number}, ${count} mal im Besitz, anzeigen`}
      >
        {card.imageUri ? <img src={card.imageUri} alt="" draggable={false} /> : <span className="binder-pocket-name">{card.name}</span>}
        {count > 1 && <span className="binder-count">{count}×</span>}
      </button>
    );
  }
  if (pocket.kind === "missing") {
    return (
      <div className="binder-pocket missing" role="img" aria-label={`${pocket.name}, Nummer ${pocket.number}, fehlt`}>
        <span className="binder-pocket-number">#{pocket.number}</span>
        <span className="binder-pocket-name">{pocket.name}</span>
      </div>
    );
  }
  return <div className={`binder-pocket ${pocket.kind}`} aria-hidden="true" />;
}

const PageView = memo(function PageView({ page, summary, onOpenCard }: { page: BinderPage; summary: string; onOpenCard: (id: string) => void }) {
  let content: ReactNode = null;
  if (page.kind === "cover") {
    content = <img className="binder-logo" src={`${import.meta.env.BASE_URL}ad_logo_768.webp`} alt="Arcane Decksmith" draggable={false} />;
  } else if (page.kind === "inside") {
    content = <p>Meine Sammlung<small>{summary}</small></p>;
  } else if (page.kind === "divider") {
    const { section } = page;
    content = (
      <>
        <SetSymbol key={section.code} section={section} />
        <h3>{section.name}</h3>
        <p>
          {section.year && <span>{section.year}</span>}
          <span>{section.total > 0 ? `${section.owned} von ${section.total} Karten` : `${section.owned} Karten`}</span>
        </p>
      </>
    );
  } else if (page.kind === "cards") {
    content = page.pockets.map(pocket => <PocketView key={pocket.key} pocket={pocket} onOpenCard={onOpenCard} />);
  }
  return <div className={`binder-page is-${page.kind}`}>{content}</div>;
});

/** Umblätternde Seite: verschachtelte Streifen, die sich einzeln drehen, damit sie sich wie Papier biegt. */
function Leaf({ front, back, step }: { front: ReactNode; back: ReactNode; step: 1 | -1 }) {
  let strip: ReactNode = null;
  for (let index = STRIPS - 1; index >= 0; index -= 1) {
    strip = (
      <div className={index === 0 ? "binder-strip first" : "binder-strip"}>
        <div className="binder-face front"><div style={{ left: `${-index * 100}%` }}>{front}</div></div>
        <div className="binder-face back"><div style={{ left: `${-(STRIPS - 1 - index) * 100}%` }}>{back}</div></div>
        {strip}
      </div>
    );
  }
  return <div className={`binder-leaf ${step === 1 ? "forward" : "backward"}`} style={{ "--strips": STRIPS } as CSSProperties} aria-hidden="true" inert>{strip}</div>;
}

/** Sammlung als Sammelordner mit 9 Fächern je Seite, nach Sets sortiert. */
export default function BinderView({ cards, onOpenCard }: { cards: CardRecord[]; onOpenCard: (id: string) => void }) {
  const [catalog, setCatalog] = useState<ScryfallSet[] | null>(null);
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [loads, setLoads] = useState<ReadonlyMap<string, SetLoad>>(new Map());
  const [spot, setSpot] = useState<BinderSpot>({ code: null, page: 0 });
  const [turn, setTurn] = useState<{ id: number; from: BinderSpot; step: 1 | -1 } | null>(null);
  const tabsRef = useRef<HTMLElement>(null);
  const openCardRef = useRef(onOpenCard);
  const [openCard] = useState(() => (id: string) => openCardRef.current(id));
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);

  const single = useMedia("(max-width: 820px)");
  const reducedMotion = useMedia("(prefers-reduced-motion: reduce)");

  useEffect(() => {
    openCardRef.current = onOpenCard;
  });

  useEffect(() => {
    let active = true;
    getSets()
      .then(sets => {
        if (active) setCatalog(sets);
      })
      .catch(error => {
        console.error("Sets für den Sammelordner konnten nicht geladen werden:", error);
        if (!active) return;
        setCatalog([]);
        setCatalogFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const sections = useMemo(() => binderSections(cards, catalog ?? [], loads), [cards, catalog, loads]);
  const count = binderPageCount(sections);
  const index = indexOfSpot(sections, spot);
  const open = openPages(index, single);
  const next = turnTarget(index, 1, count, single);
  const previous = turnTarget(index, -1, count, single);

  const codeAt = (at: number | null) => (at === null ? null : spotAt(sections, at).code);
  // Links zuerst; das Set der nächsten Seite wird schon vorgeladen
  const wanted = [...new Set([codeAt(open.left), codeAt(open.right), codeAt(next)])].filter((code): code is string => code !== null);
  const missingLoads = catalog === null ? "" : wanted.filter(code => !loads.has(code)).join(",");

  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (!missingLoads) return;
    const timer = setTimeout(() => {
      for (const code of missingLoads.split(",")) {
        const update = (load: SetLoad) => {
          if (alive.current) setLoads(current => new Map(current).set(code, load));
        };
        update({ status: "loading", cards: [] });
        getSetCards(code, ({ cards: partial }) => update({ status: "loading", cards: partial }))
          .then(all => update({ status: "ready", cards: all }))
          .catch(error => {
            console.error(`Set ${code} konnte nicht geladen werden:`, error);
            if (alive.current) setLoads(current => new Map(current).set(code, { status: "error", cards: current.get(code)?.cards ?? [] }));
          });
      }
    }, LOAD_DELAY);
    return () => clearTimeout(timer);
  }, [missingLoads]);

  useEffect(() => {
    if (!turn) return;
    const timer = setTimeout(() => setTurn(null), TURN_MS);
    return () => clearTimeout(timer);
  }, [turn]);

  const go = (target: number | null) => {
    if (target === null) return;
    const step = target > index ? 1 : -1;
    if (openPages(target, single).right !== open.right && !reducedMotion) {
      setTurn(current => ({ id: (current?.id ?? 0) + 1, from: spot, step }));
    }
    setSpot(spotAt(sections, target));
  };

  // Bilder der Nachbarseiten vorladen, damit beim Blättern keine leeren Fächer aufblitzen
  const preload = [next, previous]
    .filter(target => target !== null)
    .flatMap(target => {
      const pages = openPages(target, single);
      return [pages.left, pages.right];
    })
    .flatMap(at => {
      const page = at === null ? null : binderPage(sections, at);
      return page?.kind === "cards" ? page.pockets : [];
    })
    .flatMap(pocket => (pocket.kind === "owned" && pocket.card.imageUri ? [pocket.card.imageUri] : []))
    .join("\n");
  useEffect(() => {
    if (preload) for (const src of preload.split("\n")) new Image().src = src;
  }, [preload]);

  const current = sections.find(section => section.code === spotAt(sections, index).code);
  useEffect(() => {
    // Nur die Lesezeichen-Leiste scrollen, nicht die ganze Seite
    const list = tabsRef.current;
    const tab = list?.querySelector<HTMLElement>("[aria-current]");
    if (list && tab) list.scrollTop = tab.offsetTop - list.clientHeight / 2 + tab.offsetHeight / 2;
  }, [current?.code]);

  if (sections.length === 0) {
    return (
      <div className="panel collection-empty-state">
        <strong>Dein Ordner ist noch leer.</strong>
        <span className="muted">Füge Karten zur Sammlung hinzu, dann erscheinen hier ihre Sets.</span>
      </div>
    );
  }
  if (catalog === null) return <div className="loading">Sammelordner wird vorbereitet…</div>;

  const summary = `${sections.length} ${sections.length === 1 ? "Set" : "Sets"} · ${cards.reduce((sum, card) => sum + card.count, 0)} Karten`;
  const view = (at: number | null) =>
    at === null ? null : <PageView page={binderPage(sections, at)} summary={summary} onOpenCard={openCard} />;

  const from = turn ? openPages(indexOfSpot(sections, turn.from), single) : null;
  const forward = turn?.step === 1;
  // Unter der bewegten Seite liegt auf einer Hälfte schon die neue, auf der anderen noch die alte Seite
  const left = from && forward ? from.left : open.left;
  const right = from && !forward ? from.right : open.right;
  const closed = open.right === 0;
  const failed = [codeAt(open.left), codeAt(open.right)].filter(code => code !== null && loads.get(code)?.status === "error");

  const label = closed
    ? "Deckel"
    : current
      ? `${current.name} · Seite ${index - current.start + 1} von ${current.pages}`
      : "Innenseite";

  const onPointerUp = (event: PointerEvent) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    if (Math.abs(dx) < SWIPE || Math.abs(dx) < Math.abs(event.clientY - start.y) * 1.5) return;
    swiped.current = true;
    go(dx < 0 ? next : previous);
  };

  return (
    <section
      className={`binder${single ? " single" : ""}${closed ? " closed" : ""}`}
      aria-label="Sammelordner"
      onKeyDown={event => {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        event.preventDefault();
        go(event.key === "ArrowRight" ? next : previous);
      }}
    >
      <div className="binder-stage">
        <div
          className="binder-book"
          onPointerDown={event => {
            swiped.current = false;
            swipe.current = event.isPrimary ? { x: event.clientX, y: event.clientY } : null;
          }}
          onPointerUp={onPointerUp}
          onPointerCancel={() => {
            swipe.current = null;
          }}
          onClickCapture={event => {
            // Wischen soll nicht zusätzlich eine Karte öffnen
            if (swiped.current) event.stopPropagation();
            swiped.current = false;
          }}
          onClick={() => {
            if (closed) go(next);
          }}
        >
          {!single && <div className="binder-side left">{view(left)}</div>}
          <div className="binder-side right">{view(right)}</div>
          {turn && from && (
            <Leaf
              key={turn.id}
              step={turn.step}
              front={view(forward ? from.right : open.right)}
              back={single ? <div className="binder-page is-blank" /> : view(forward ? open.left : from.left)}
            />
          )}
          {!single && !closed && <div className="binder-rings" aria-hidden="true"><i /><i /><i /></div>}
        </div>

        <nav className="binder-tabs" aria-label="Sets im Ordner" ref={tabsRef}>
          {sections.map(section => (
            <button
              key={section.code}
              type="button"
              title={`${section.name}${section.year ? ` (${section.year})` : ""}`}
              aria-label={`Zu ${section.name} blättern`}
              aria-current={current?.code === section.code ? "true" : undefined}
              onClick={() => go(section.start)}
            >
              <SetSymbol section={section} />
              <span>{section.code.toUpperCase()}</span>
            </button>
          ))}
        </nav>
      </div>

      <div className="binder-controls">
        <button type="button" className="secondary" onClick={() => go(0)} disabled={closed}>Deckel</button>
        <button type="button" className="secondary" onClick={() => go(previous)} disabled={previous === null} aria-label="Zurückblättern">‹</button>
        <span role="status">{label}</span>
        <button type="button" className="secondary" onClick={() => go(next)} disabled={next === null} aria-label="Weiterblättern">›</button>
      </div>

      {catalogFailed && <p className="muted" role="alert">Die Set-Daten konnten nicht geladen werden. Reihenfolge und freie Plätze stimmen deshalb nicht.</p>}
      {failed.length > 0 && (
        <p className="muted" role="alert">
          Das Set konnte nicht vollständig geladen werden.{" "}
          <button
            type="button"
            className="secondary"
            onClick={() => setLoads(currentLoads => new Map([...currentLoads].filter(([code]) => !failed.includes(code))))}
          >
            Erneut versuchen
          </button>
        </p>
      )}
    </section>
  );
}
