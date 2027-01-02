import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { DragEvent, MouseEvent } from "react";
import type { CardAbility, GameAction, GameCard, GamePlayer, GameView, GameZone, PayRequirement, TargetOption } from "../../gameClient";
import { blockLimit } from "../../gameClient";
import tableImage from "../../assets/game/table.webp";
import ActionBar, { passInfo, type ActionBarProps } from "./ActionBar";
import { BattlefieldContext, type BattlefieldApi, type Mark } from "./BattlefieldContext";
import CardPreview from "./CardPreview";
import CardView from "./CardView";
import CenterZone from "./CenterZone";
import CoinFlip from "./CoinFlip";
import LogDrawer from "./LogDrawer";
import ChoiceDialog from "./ChoiceDialog";
import CardSheet from "./CardSheet";
import ContextMenu, { type MenuItem } from "./ContextMenu";
import FxLayer from "./FxLayer";
import TargetArrows from "./TargetArrows";
import ManaCounter from "./ManaCounter";
import MulliganScreen from "./MulliganScreen";
import OpponentTabs from "./OpponentTabs";
import PhaseStrip from "./PhaseStrip";
import PlayerZone from "./PlayerZone";
import FullscreenButton from "./FullscreenButton";
import RotateHint from "./RotateHint";
import ManaPick from "./ManaPick";
import ReportDialog from "./ReportDialog";
import SettingsDialog from "./SettingsDialog";
import { useMedia } from "../../useMedia";
import { ONE_FIELD, shownOpponent, turnKey, type ViewedOpponent } from "./shownOpponent";
import { usesTouch } from "./touchInput";
import "./battlefield.css";

const ZONE_LABELS: Record<GameZone, string> = {
  library: "Bibliothek",
  hand: "Hand",
  battlefield: "Schlachtfeld",
  graveyard: "Friedhof",
  exile: "Exil",
  command: "Kommandozone"
};
const MANA_NAMES: Record<string, string> = { W: "Weiß", U: "Blau", B: "Schwarz", R: "Rot", G: "Grün", C: "Farblos" };

/** Zusätzliche Kosten → Beschriftung der Auswahl (siehe TARGET_LABELS in ActionBar). */
const PAY_KINDS: Record<string, string> = { discard: "payDiscard", tap: "payTap", removeAnyCounter: "payCounter", exileHand: "payExileHand", exileGrave: "payExileGrave", return: "payReturn", reveal: "payReveal", behold: "payReveal", blight: "payBlight", exileOwn: "payExileOwn", untap: "payUntap" };
/** Kosten ohne Kartenwahl: zahlt der Server selbst. */
const PAY_WITHOUT_PICK = new Set<string>(["life", "removeCounter", "energy", "exertSelf", "ownCounter", "discardRandom", "foeLife", "evidence", "forage", "team"]);

type Menu = { x: number; y: number; items: MenuItem[] } | null;
type Targeting = { name: string; specs: TargetOption[]; picked: string[]; run: (targets: string[]) => GameAction };

/**
 * Battlefield: der Spielraum. Er füllt den ganzen Bildschirm (ohne Sammlung, Menü oder Seitenkopf der App) und zeigt eine einzige,
 * durchgehende Matte: Gegner oben (gespiegelt; mobil nur einer, immer der, der am Zug ist), Mitte mit Stapel und Kampf, dein Platz unten, darunter die Phasen.
 * Die Regeln setzt der Server durch: Karten, Mana, Ziele und Effekte folgen dem Kartentext; von Hand greifst du nur ein,
 * wenn ein Kartentext nicht automatisch umgesetzt werden kann.
 */
export default function Battlefield({
  game,
  hostId,
  send,
  onRematch,
  onLeave,
  onReport,
  confirmation,
  notice
}: {
  game: GameView;
  hostId: string;
  send: (action: GameAction) => void;
  onRematch: () => void;
  /** Raum verlassen (Bestätigung übernimmt der Aufrufer). */
  onLeave: () => void;
  /** „Karte spielt falsch“: schickt Karte und Spielsituation an den Betreiber. */
  onReport?: (cardId: string, note: string) => void;
  confirmation?: string;
  notice?: string;
}) {
  const me = game.players.find(player => player.userId === game.you);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [hover, setHover] = useState<GameCard | null>(null);
  const [menu, setMenu] = useState<Menu>(null);
  /** Karte im Finger-Menü (groß mit Aktionen). */
  const [sheet, setSheet] = useState<GameCard | null>(null);
  const [zoneView, setZoneView] = useState<{ owner: string; zone: GameZone } | null>(null);
  const [discardPick, setDiscardPick] = useState<string[]>([]);
  const [attackPick, setAttackPick] = useState<string[]>([]);
  const oneField = useMedia(ONE_FIELD);
  const [viewed, setViewed] = useState<ViewedOpponent>(null);
  /** Angriffsziel (Spieler, Planeswalker oder Schlacht); ohne eigene Wahl der gezeigte Gegner. */
  const [attackChoice, setAttackChoice] = useState<ViewedOpponent>(null);
  const [blockPick, setBlockPick] = useState<string | null>(null);
  const [blockState, setBlockState] = useState<{ turn: number; map: Record<string, string[]> }>({ turn: -1, map: {} });
  // Die Auswahl gilt nur für diesen Zug und bleibt stehen, bis der Server den Block angenommen hat (bei Ablehnung geht sie nicht verloren).
  const setBlocks = (update: (current: Record<string, string[]>) => Record<string, string[]>) =>
    setBlockState(current => ({ turn: game.turn.number, map: update(current.turn === game.turn.number ? current.map : {}) }));
  const [castX, setCastX] = useState<{ id: string; name: string; value: number; ability?: number; alt?: number } | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [lifeOpen, setLifeOpen] = useState(false);
  const [dropKey, setDropKey] = useState<string | null>(null);
  const [targeting, setTargeting] = useState<Targeting | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reporting, setReporting] = useState<GameCard | null>(null);
  const [chooseMana, setChooseManaState] = useState(() => {
    try {
      return localStorage.getItem("ad-choose-mana") === "1";
    } catch {
      return false;
    }
  });
  const setChooseMana = (value: boolean) => {
    setChooseManaState(value);
    try {
      localStorage.setItem("ad-choose-mana", value ? "1" : "0");
    } catch {
      // ohne Speicher: gilt nur für diese Sitzung
    }
  };
  const [payPick, setPayPick] = useState<{ action: GameAction; name: string; cost: string } | null>(null);
  const [modePick, setModePick] = useState<{ card: GameCard; x?: number; alt?: number } | null>(null);
  const [modePicked, setModePicked] = useState<number[]>([]);
  const [coinDone, setCoinDone] = useState<number | null>(null);
  const [mountedAt] = useState(() => Date.now());
  const hoverTimer = useRef<number | undefined>(undefined);

  // Vollbild: Der Hintergrund (App mit Sammlung usw.) scrollt nicht mit.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Eine Berührung oder ein Klick außerhalb der Karten blendet die Vorschau aus (Touch kennt kein „Maus verlässt Karte“).
    const hide = (event: Event) => {
      if (event.target instanceof Element && event.target.closest(".gc")) return;
      window.clearTimeout(hoverTimer.current);
      setHover(null);
      setPinnedId(null);
    };
    window.addEventListener("pointerdown", hide);
    return () => {
      document.body.style.overflow = previous;
      window.clearTimeout(hoverTimer.current);
      window.removeEventListener("pointerdown", hide);
    };
  }, []);

  const allCards = useMemo(() => {
    const map = new Map<string, GameCard>();
    for (const player of game.players) {
      for (const list of [player.hand, player.battlefield, player.graveyard, player.exile, player.command, player.looking ?? []]) {
        for (const card of list) {
          map.set(card.id, card);
          for (const face of card.faces ?? []) map.set(face.id, face);
        }
      }
    }
    for (const item of game.stack) if (item.card) map.set(item.card.id, item.card);
    return map;
  }, [game]);

  if (!me) return null;

  const opponents = game.players.filter(player => player.userId !== game.you);
  const livingOpponents = opponents.filter(player => !player.eliminated);
  const nameOf = (id: string | null) => game.players.find(player => player.userId === id)?.name ?? (id ? allCards.get(id)?.name ?? "" : "");
  const step = game.turn.phase;
  const isActive = game.turn.active === game.you;
  const canAct = game.phase === "playing" && !me.eliminated;
  const iHavePriority = game.priority === game.you && canAct && !game.choice && !game.manual;
  const manualMine = game.manual?.userId === game.you;
  const manualText = game.manual?.text ?? "";
  const has = (pattern: RegExp) => pattern.test(manualText);
  /** Im manuellen Fenster ist nur erlaubt, was der Kartentext verlangt. */
  const manualAllows = {
    draw: has(/draw/i),
    mill: has(/mill/i),
    life: has(/life|damage/i),
    counters: has(/counter/i),
    token: has(/token|create/i),
    move: has(/return|exile|destroy|sacrifice|discard|into (your|the|its owner)|onto the battlefield|from (your|a) (graveyard|hand|library)|search/i),
    tap: has(/\btap|untap/i),
    reveal: has(/reveal/i),
    flip: has(/face|manifest|morph/i),
    shuffle: has(/shuffle|search/i),
    look: has(/look|search|scry|surveil/i)
  };
  const canDrawNow = game.phase === "playing" && !me.eliminated && game.turn.active === game.you && step === "draw" && !game.turn.drawn && !game.turn.drawBlocked && game.stack.length === 0 && !game.choice && !game.manual;
  const beganAt = game.turn.beganAt ?? 0;
  const showCoin = game.phase === "playing" && game.turn.number === 1 && beganAt > 0 && coinDone !== beganAt && beganAt >= mountedAt - 4000 && Boolean(game.turn.first);
  const shownId = shownOpponent(game, viewed);
  const shown = opponents.find(player => player.userId === shownId);
  const showOpponent = (id: string) => {
    setViewed({ id, turn: turnKey(game) });
    setAttackChoice(null); // das Angriffsziel folgt dem gezeigten Gegner
  };
  const target = (attackChoice?.turn === turnKey(game) && attackChoice.id) || (livingOpponents.find(player => player.userId === shownId) ?? livingOpponents[0])?.userId || "";
  const setAttackTarget = (id: string) => {
    const owner = opponents.find(player => player.userId === id || player.battlefield.some(card => card.id === id));
    if (owner) showOpponent(owner.userId);
    setAttackChoice({ id, turn: turnKey(game) });
  };
  const awaitingMe = Boolean(game.combat?.awaiting.includes(game.you));
  const blocks = awaitingMe && blockState.turn === game.turn.number ? blockState.map : {};
  /** Angriffe auf mich, meine Planeswalker und von mir beschützte Schlachten. */
  const attackedMe = game.combat?.attackers.filter(attacker => attacker.target === game.you || (allCards.get(attacker.target)?.protector ?? allCards.get(attacker.target)?.owner) === game.you) ?? [];
  const canAttack = me.battlefield.some(card => card.kind === "creature" && !card.tapped && !card.sick && !card.faceDown && !card.keywords?.includes("defender"));
  const attackStep = canAct && isActive && step === "attackers" && game.stack.length === 0 && !game.choice && !game.manual;
  const discarding = game.pendingDiscard?.userId === game.you;
  const previewCard = hover ?? (pinnedId ? allCards.get(pinnedId) : undefined) ?? null;
  const inCombat = new Set<string>();
  for (const card of allCards.values()) if (card.attacking || card.blocking) inCombat.add(card.id);

  const act = (action: GameAction) => send(action);
  const setHoverStable = (card: GameCard | null) => {
    window.clearTimeout(hoverTimer.current);
    // Der Browser meldet auch beim Antippen „Maus darüber“; dort zeigt das Finger-Menü die Karte
    if (card && usesTouch()) return;
    hoverTimer.current = window.setTimeout(() => setHover(card), card ? 70 : 140);
  };
  const zoneOf = (card: GameCard): GameZone | null => {
    for (const zone of ["hand", "battlefield", "graveyard", "exile", "command"] as const) {
      if (me[zone].some(item => item.id === card.id)) return zone;
    }
    return me.looking?.some(item => item.id === card.id) || me.libraryTop?.id === card.id ? "library" : null;
  };
  const moveCard = (card: GameCard, to: GameZone, extra: { position?: "top" | "bottom"; faceDown?: boolean } = {}) =>
    act({ type: "move", id: card.id, to, ...extra });

  // ---------- Zielwahl ----------
  const currentSpec = targeting ? targeting.specs[targeting.picked.length] : undefined;
  /** Schon in derselben „up to …“-Gruppe gewählte Ziele sind nicht noch einmal wählbar. */
  const takenInGroup = (state: Targeting, spec: TargetOption | undefined) =>
    spec?.group === undefined ? [] : state.picked.filter((picked, index) => picked !== "" && state.specs[index]?.group === spec.group);
  const isTarget = (id: string) =>
    Boolean(currentSpec?.options.includes(id)) &&
    !(currentSpec?.kind.startsWith("pay") && currentSpec.kind !== "payCounter" && targeting?.picked.includes(id)) &&
    !(targeting && takenInGroup(targeting, currentSpec).includes(id));
  /** Optionale Ziele ohne Auswahl oder mit voller Gruppe werden automatisch übersprungen. */
  const autoSkip = (state: Targeting): string[] => {
    const picked = [...state.picked];
    while (picked.length < state.specs.length) {
      const spec = state.specs[picked.length];
      if (!spec.optional) break;
      const taken = takenInGroup({ ...state, picked }, spec);
      const full = spec.max !== undefined && taken.length >= spec.max;
      if (!full && spec.options.some(id => !taken.includes(id))) break;
      picked.push("");
    }
    return picked;
  };
  const continueTargeting = (state: Targeting) => {
    const picked = autoSkip(state);
    if (picked.length >= state.specs.length) {
      payOrAct(state.run(picked));
      setTargeting(null);
      setZoneView(current => (current?.zone === "graveyard" ? null : current));
    } else {
      setTargeting({ ...state, picked });
      // Liegen Ziele nur bei einem anderen Gegner, wechselt der Tisch dorthin
      const options = new Set(state.specs[picked.length].options);
      const offers = (player: GamePlayer) => options.has(player.userId) || [...player.battlefield, ...player.graveyard].some(card => options.has(card.id));
      const other = opponents.find(offers);
      if (other && !(shown && offers(shown))) showOpponent(other.userId);
    }
  };
  /** „Kein (weiteres) Ziel“: das aktuelle optionale Ziel – bei „up to X“ die ganze Gruppe – bleibt leer. */
  const skipTarget = () => {
    if (!targeting || !currentSpec?.optional) return;
    const picked = [...targeting.picked, ""];
    while (currentSpec.group !== undefined && picked.length < targeting.specs.length && targeting.specs[picked.length].group === currentSpec.group) picked.push("");
    continueTargeting({ ...targeting, picked });
  };
  const pickTarget = (id: string) => {
    if (!targeting || !isTarget(id)) return;
    continueTargeting({ ...targeting, picked: [...targeting.picked, id] });
  };
  const startTargeting = (name: string, specs: TargetOption[], run: (targets: string[]) => GameAction) => {
    if (specs.length === 0) return payOrAct(run([]));
    continueTargeting({ name, specs, picked: [], run });
    // Ziele im eigenen Friedhof: gleich öffnen, damit man die Karte anklicken kann
    if (specs.some(spec => spec.kind.startsWith("gy") || spec.kind === "payExileGrave")) setZoneView({ owner: game.you, zone: "graveyard" });
  };

  /** Ziele und zusätzliche Kosten (Karten opfern/abwerfen) werden nacheinander gewählt; die Kosten-Auswahl geht als `pay` zum Server. */
  const withPays = (specs: TargetOption[], pays: PayRequirement[] | undefined, build: (targets: string[], pay: string[]) => GameAction, x = 0) => {
    const picks: TargetOption[] = (pays ?? [])
      .filter(item => !PAY_WITHOUT_PICK.has(item.kind))
      .flatMap(item => Array.from({ length: typeof item.n === "number" ? item.n : item.n === "X" ? x : 0 }, () => ({ kind: PAY_KINDS[item.kind] ?? "paySacrifice", options: item.options })));
    return { specs: [...specs, ...picks], run: (picked: string[]) => build(picked.slice(0, specs.length), picked.slice(specs.length)) };
  };

  /** Mit „Mana selbst wählen“ erst die Länder wählen lassen, sonst sofort ausführen. */
  const payOrAct = (action: GameAction) => {
    if (!chooseMana || (action.type !== "cast" && action.type !== "activate" && action.type !== "cycle" && action.type !== "foretell")) return act(action);
    const card = allCards.get(action.id);
    if (!card) return act(action);
    let cost = "";
    if (action.type === "cast") cost = (action.altLife ? "" : action.alt !== undefined ? card.altCosts?.find(item => item.index === action.alt)?.cost ?? "" : action.kicked ? `${card.manaCost ?? ""}${(card.kicker?.cost ?? "").repeat(typeof action.kicked === "number" ? action.kicked : 1)}` : action.evoke ? card.evoke?.cost ?? "" : action.overload ? card.overload?.cost ?? "" : action.mutate ? card.mutate?.cost ?? "" : card.manaCost ?? "").replace(/\{X\}/gi, () => `{${action.x ?? 0}}`);
    else if (action.type === "cycle") cost = card.cycle?.cost ?? "";
    else if (action.type === "foretell") cost = "{2}";
    else cost = (card.abilities?.find(ability => ability.index === action.index)?.costLabel ?? "").replace(/\{T\}|−\{X\}/g, "").replace(/\{X\}/gi, () => `{${action.x ?? 0}}`);
    const sources = me.battlefield.filter(item => item.mana && !item.tapped && !item.sick && item.id !== (action.type === "activate" ? action.id : ""));
    if (!/\{[^}]+\}/.test(cost) || sources.length === 0) return act(action);
    setPayPick({ action, name: card.name ?? "Karte", cost });
  };

  /** `alt`: Nummer der alternativen Kosten („rather than pay this spell's mana cost“); X wird nur gefragt, wenn es in diesen Kosten steht. */
  const startCast = (card: GameCard, x?: number, mode?: number | number[], alt?: number) => {
    if (card.play?.kind === "land") return act({ type: "playLand", id: card.id });
    if (alt === undefined && x === undefined && (/\{X\}/i.test(card.manaCost ?? "") || card.play?.pays?.some(pay => pay.n === "X"))) return setCastX({ id: card.id, name: card.name ?? "", value: 0 });
    const altCost = alt === undefined ? undefined : card.altCosts?.find(item => item.index === alt);
    if (altCost && x === undefined && /\{X\}/i.test(altCost.cost)) return setCastX({ id: card.id, name: card.name ?? "", value: 0, alt });
    if (mode === undefined && !altCost?.targets && card.play?.modes?.length) return setModePick({ card, x, alt });
    const list = Array.isArray(mode) ? [...mode].sort((a, b) => a - b) : null;
    const chosen = typeof mode === "number" ? card.play?.modes?.[mode] : undefined;
    const modeTargets = list ? list.flatMap(index => card.play?.modes?.[index]?.targets ?? []) : chosen?.targets;
    const flow = withPays(altCost?.targets ?? modeTargets ?? card.play?.targets ?? [], altCost ? altCost.pays : card.play?.pays, (targets, pay) => ({
      type: "cast",
      id: card.id,
      ...(alt === undefined ? {} : { alt }),
      ...(typeof mode === "number" ? { mode } : {}),
      ...(list ? { modes: list } : {}),
      ...(x !== undefined ? { x } : {}),
      ...(targets.length > 0 ? { targets } : {}),
      ...(pay.length > 0 ? { pay } : {})
    }), x);
    startTargeting(card.name ?? "Zauber", flow.specs, flow.run);
  };
  const startActivate = (card: GameCard, ability: CardAbility, x?: number) => {
    if (x === undefined && (/\{X\}/i.test(ability.costLabel ?? "") || ability.pays?.some(pay => pay.n === "X"))) return setCastX({ id: card.id, name: card.name ?? "", value: 0, ability: ability.index });
    const flow = withPays(ability.targets, ability.pays, (targets, pay) => ({
      type: "activate",
      id: card.id,
      index: ability.index,
      ...(x !== undefined ? { x } : {}),
      ...(targets.length > 0 ? { targets } : {}),
      ...(pay.length > 0 ? { pay } : {})
    }), x);
    startTargeting(card.name ?? "Fähigkeit", flow.specs, flow.run);
  };

  // ---------- Drag and Drop ----------
  const onDragStart = (card: GameCard, event: DragEvent) => {
    event.dataTransfer.setData("text/plain", card.id);
    event.dataTransfer.effectAllowed = "move";
  };
  const dropProps = (key: string, handler: (card: GameCard) => void) => ({
    onDragOver: (event: DragEvent) => {
      event.preventDefault();
      setDropKey(key);
    },
    onDragLeave: () => setDropKey(current => (current === key ? null : current)),
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      setDropKey(null);
      const card = allCards.get(event.dataTransfer.getData("text/plain"));
      if (card && card.owner === game.you && canAct) handler(card);
    }
  });
  /** Eine Karte auf den Tisch ziehen: Land legen bzw. Zauber wirken (nur, wenn die Regeln es jetzt erlauben). */
  const dropOnTable = (card: GameCard) => {
    const zone = zoneOf(card);
    if ((zone === "hand" || zone === "command") && card.faces?.some(face => face.play?.ok)) cardMenu(card, window.innerWidth / 2, window.innerHeight / 2);
    else if ((zone === "hand" || zone === "command") && card.play?.ok) startCast(card);
    else if (manualMine && manualAllows.move && zone && zone !== "battlefield") moveCard(card, "battlefield");
  };

  // ---------- Menüs ----------
  const canUntapMana = canAct && !game.choice && !game.manual && !game.pendingDiscard;
  const canUntap = (card: GameCard) => canUntapMana && Boolean(me?.manaUndo?.includes(card.id));

  const inspect = (card: GameCard) => {
    window.clearTimeout(hoverTimer.current);
    setHover(null);
    setMenu(null);
    setSheet(card);
  };
  /** Rechtsklick öffnet das Menü am Mauszeiger, langes Drücken die große Karte mit denselben Einträgen. */
  const cardMenu = (card: GameCard, x: number, y: number) => {
    if (usesTouch()) inspect(card);
    else setMenu({ x, y, items: [{ label: "Groß ansehen", onClick: () => setPinnedId(card.id) }, ...cardItems(card)] });
  };
  const cardItems = (card: GameCard): MenuItem[] => [
    ...playItems(card),
    ...(onReport && card.name ? [{ label: "Karte spielt falsch …", onClick: () => setReporting(card) }] : [])
  ];
  const playItems = (card: GameCard): MenuItem[] => {
    const items: MenuItem[] = [];
    const stackItem = game.stack.find(item => item.card?.id === card.id);
    // „Any player may activate this ability“: auch auf Karten der anderen
    if (card.owner !== game.you && canAct && !targeting) {
      for (const ability of card.abilities ?? []) {
        if (!ability.manual) items.push({ label: `Fähigkeit: ${ability.text}`, disabled: !ability.ok, main: ability.ok, onClick: () => startActivate(card, ability) });
      }
    }
    if (card.owner === game.you && canAct && !stackItem && !targeting) {
      const zone = zoneOf(card);
      const moves = (zones: GameZone[]) =>
        zones
          .filter(z => z !== zone && (z !== "command" || (game.format === "commander" && card.cmd)))
          .map(z => ({ label: `→ ${ZONE_LABELS[z]}`, onClick: () => moveCard(card, z) }));
      const library: MenuItem[] = [
        { label: "→ Bibliothek oben", onClick: () => moveCard(card, "library", { position: "top" }) },
        { label: "→ Bibliothek unten", onClick: () => moveCard(card, "library", { position: "bottom" }) }
      ];
      if (zone === "hand" || zone === "command") {
        for (const ability of card.abilities ?? []) {
          items.push({ label: `Fähigkeit: ${ability.text}`, disabled: !ability.ok, onClick: () => startActivate(card, ability) });
        }
      }
      for (const face of card.faces ?? []) {
        const cost = face.play?.kind === "spell" && face.manaCost ? ` ${face.manaCost}` : "";
        items.push({ label: `${face.play?.kind === "land" ? "Als Land spielen" : "Wirken"}: ${face.name}${cost}`, disabled: !face.play?.ok, main: true, onClick: () => startCast(face) });
        for (const alt of face.altCosts ?? []) items.push({ label: `${face.name}: ${alt.label}`, disabled: !alt.ok, onClick: () => startCast(face, undefined, undefined, alt.index) });
      }
      if (zone === "hand" && card.mutate) {
        for (const target of card.mutate.targets) {
          items.push({ label: `Mutate ${card.mutate.cost} → über ${target.name}`, disabled: !card.mutate.ok, onClick: () => payOrAct({ type: "cast", id: card.id, mutate: target.id, over: true }) });
          items.push({ label: `Mutate ${card.mutate.cost} → unter ${target.name}`, disabled: !card.mutate.ok, onClick: () => payOrAct({ type: "cast", id: card.id, mutate: target.id, over: false }) });
        }
      }
      if (zone === "hand" && card.kicker) {
        const kickCard = card;
        items.push({
          label: card.kicker.multi ? `Mit Multikicker ${card.kicker.cost} wirken …` : `Mit Kicker ${card.kicker.cost} wirken`,
          disabled: !card.kicker.ok,
          onClick: () => {
            let kicked: boolean | number = true;
            if (kickCard.kicker?.multi) {
              const count = Number(window.prompt(`Wie oft ${kickCard.kicker.cost} zusätzlich zahlen?`, "1"));
              if (!Number.isInteger(count) || count < 1) return;
              kicked = count;
            }
            const flow = withPays(kickCard.kicker?.targets ?? kickCard.play?.targets ?? [], kickCard.play?.pays, (targets, pay) => ({ type: "cast", id: kickCard.id, kicked, ...(targets.length ? { targets } : {}), ...(pay.length ? { pay } : {}) }));
            startTargeting(kickCard.name ?? "", flow.specs, flow.run);
          }
        });
      }
      const orLife = card.play?.pays?.find(item => item.orLife)?.orLife;
      if (zone === "hand" && orLife) {
        const lifeCard = card;
        items.push({
          label: `Wirken (${orLife} Leben statt Abwerfen)`,
          disabled: !card.play?.ok,
          onClick: () => {
            const flow = withPays(lifeCard.play?.targets ?? [], lifeCard.play?.pays?.filter(item => !item.orLife), (targets, pay) => ({ type: "cast", id: lifeCard.id, payLife: true, ...(targets.length ? { targets } : {}), ...(pay.length ? { pay } : {}) }));
            startTargeting(lifeCard.name ?? "", flow.specs, flow.run);
          }
        });
      }
      if (zone === "hand" && card.altLife) {
        const altCard = card;
        const altLife = card.altLife;
        items.push({
          label: `Für ${altLife.life} Leben statt Mana wirken`,
          disabled: !altLife.ok,
          onClick: () => {
            const flow = withPays(altCard.play?.targets ?? [], altCard.play?.pays, (targets, pay) => ({ type: "cast", id: altCard.id, altLife: true, ...(targets.length ? { targets } : {}), ...(pay.length ? { pay } : {}) }));
            startTargeting(altCard.name ?? "", flow.specs, flow.run);
          }
        });
      }
      if (zone === "hand" || zone === "command" || zone === "graveyard") {
        for (const alt of card.altCosts ?? []) {
          items.push({ label: `Alternative Kosten: ${alt.label}`, disabled: !alt.ok, onClick: () => startCast(card, undefined, undefined, alt.index) });
        }
      }
      if (zone === "hand" && card.overload) {
        items.push({ label: `Overload ${card.overload.cost} (jedes statt eines Ziels)`, disabled: !card.overload.ok, onClick: () => payOrAct({ type: "cast", id: card.id, overload: true }) });
      }
      if (zone === "hand" && card.evoke) {
        items.push({ label: `Evoke ${card.evoke.cost} (wird geopfert)`, disabled: !card.evoke.ok, onClick: () => payOrAct({ type: "cast", id: card.id, evoke: true }) });
      }
      if (zone === "hand" && card.foretell) {
        items.push({ label: `Vorhersagen (Foretell) {2} – später für ${card.foretell.cost}`, disabled: !card.foretell.ok, onClick: () => payOrAct({ type: "foretell", id: card.id }) });
      }
      if (zone === "hand" && card.cycle) {
        items.push({ label: `Cycling ${card.cycle.cost}${card.cycle.search ? " (Land suchen)" : " (Karte ziehen)"}`, disabled: !card.cycle.ok, onClick: () => payOrAct({ type: "cycle", id: card.id }) });
      }
      if ((zone === "hand" || zone === "command" || zone === "graveyard" || zone === "exile" || (zone === "library" && me.libraryTop?.id === card.id)) && card.play) {
        items.push({ label: card.play.kind === "land" ? "Land spielen" : zone === "graveyard" ? "Aus dem Friedhof wirken" : "Wirken", disabled: !card.play.ok, main: true, onClick: () => startCast(card) });
      }
      if (zone === "graveyard") {
        for (const ability of card.abilities ?? []) {
          items.push({ label: `Fähigkeit: ${ability.text}`, disabled: !ability.ok, onClick: () => startActivate(card, ability) });
        }
      }
      if (zone === "battlefield") {
        if (card.mana && !card.tapped && !card.sick) {
          if (!card.manaColors?.length) items.push({ label: "Mana erzeugen", onClick: () => act({ type: "tapMana", id: card.id }) });
          for (const color of card.manaColors ?? []) {
            items.push({ label: `Mana ${MANA_NAMES[color] ?? color}`, onClick: () => act({ type: "tapMana", id: card.id, color }) });
          }
        }
        if (canUntap(card)) items.push({ label: "Zurücktappen (Mana zurücknehmen)", onClick: () => act({ type: "untapMana", id: card.id }) });
        for (const ability of card.abilities ?? []) {
          items.push({ label: `Fähigkeit: ${ability.text}`, disabled: !ability.ok, onClick: () => startActivate(card, ability) });
        }
      }
      if (manualMine) {
        const manual: MenuItem[] = [];
        const creature = card.kind === "creature" || /planeswalker/i.test(card.typeLine ?? "");
        if (zone === "hand") {
          if (manualAllows.reveal) manual.push({ label: "Zeigen / verbergen", onClick: () => act({ type: "reveal", id: card.id }) });
          if (manualAllows.flip) manual.push({ label: "Verdeckt ausspielen", onClick: () => moveCard(card, "battlefield", { faceDown: true }) });
          if (manualAllows.move) manual.push({ label: "→ Schlachtfeld", onClick: () => moveCard(card, "battlefield") }, ...moves(["graveyard", "exile"]), ...library);
        } else if (zone === "battlefield") {
          if (manualAllows.tap) manual.push({ label: card.tapped ? "Enttappen" : "Tappen", onClick: () => act({ type: "tap", id: card.id }) });
          if (manualAllows.flip) manual.push({ label: "Umdrehen", onClick: () => act({ type: "flip", id: card.id }) });
          if (manualAllows.counters && creature) {
            manual.push({ label: "+1/+1 Marker", onClick: () => act({ type: "counter", id: card.id, kind: "+1/+1", delta: 1 }) });
            manual.push({ label: "−1/−1 Marker", onClick: () => act({ type: "counter", id: card.id, kind: "-1/-1", delta: 1 }) });
            for (const kind of Object.keys(card.counters)) manual.push({ label: `${kind}-Marker entfernen`, onClick: () => act({ type: "counter", id: card.id, kind, delta: -1 }) });
          }
          if (manualAllows.move) manual.push(...moves(["hand", "graveyard", "exile", "command"]), ...library);
        } else if (zone && manualAllows.move) {
          manual.push({ label: "→ Schlachtfeld", onClick: () => moveCard(card, "battlefield") }, ...moves(["hand", "graveyard", "exile", "command"]), ...library);
        }
        if (manual.length > 0) items.push({ label: "Laut Kartentext:", onClick: () => undefined, heading: true }, ...manual);
      }
    }
    // Handarbeit an Karten der Gegner (nur im manuellen Fenster, nur was der Kartentext verlangt), z. B. Schaden an einer fremden Kreatur
    if (manualMine && canAct && !stackItem && !targeting && card.owner !== game.you && game.players.some(p => p.userId === card.owner && p.battlefield.some(c => c.id === card.id))) {
      const manual: MenuItem[] = [];
      const isCreature = card.kind === "creature";
      if (isCreature && manualAllows.life) {
        manual.push({ label: "+1 Schaden", onClick: () => act({ type: "damage", id: card.id, delta: 1 }) });
        manual.push({ label: "−1 Schaden", onClick: () => act({ type: "damage", id: card.id, delta: -1 }) });
      }
      if (isCreature && manualAllows.counters) {
        manual.push({ label: "+1/+1 Marker", onClick: () => act({ type: "counter", id: card.id, kind: "+1/+1", delta: 1 }) });
        manual.push({ label: "−1/−1 Marker", onClick: () => act({ type: "counter", id: card.id, kind: "-1/-1", delta: 1 }) });
      }
      if (manualAllows.tap) manual.push({ label: card.tapped ? "Enttappen" : "Tappen", onClick: () => act({ type: "tap", id: card.id }) });
      if (manualAllows.move) {
        manual.push({ label: "→ Friedhof", onClick: () => act({ type: "moveOther", id: card.id, to: "graveyard" }) });
        manual.push({ label: "→ Exil", onClick: () => act({ type: "moveOther", id: card.id, to: "exile" }) });
        manual.push({ label: "→ Hand des Besitzers", onClick: () => act({ type: "moveOther", id: card.id, to: "hand" }) });
      }
      if (manual.length > 0) items.push({ label: "Laut Kartentext:", onClick: () => undefined, heading: true }, ...manual);
    }
    return items;
  };

  const gameMenu = (event: MouseEvent) => {
    const items: MenuItem[] = [{ label: "Einstellungen …", onClick: () => setSettingsOpen(true) }];
    if (manualMine) {
      const manual: MenuItem[] = [];
      if (manualAllows.draw) manual.push({ label: "Karte ziehen", onClick: () => act({ type: "draw" }) });
      if (manualAllows.mill) manual.push({ label: "Oberste Karte millen", onClick: () => act({ type: "mill" }) });
      if (manualAllows.shuffle) manual.push({ label: "Bibliothek mischen", onClick: () => act({ type: "shuffle" }) });
      if (manualAllows.tap) manual.push({ label: "Alles enttappen", onClick: () => act({ type: "untapAll" }) });
      if (manualAllows.token) {
        manual.push({
          label: "Spielstein erzeugen …",
          onClick: () => {
            const name = window.prompt("Spielstein (z. B. „Goblin 1/1“):", "Goblin 1/1")?.trim();
            if (name) act({ type: "token", name });
          }
        });
      }
      if (manualAllows.life) manual.push({ label: "Leben anpassen …", onClick: () => setLifeOpen(true) });
      if (manual.length > 0) items.push({ label: "Laut Kartentext:", onClick: () => undefined, heading: true }, ...manual);
    }
    if (canAct) {
      items.push({
        label: "Aufgeben",
        onClick: () => {
          if (window.confirm("Wirklich aufgeben?")) act({ type: "concede" });
        }
      });
    }
    setMenu({ x: event.clientX, y: event.clientY, items });
  };

  const libraryMenu = (x: number, y: number) => {
    const look = (count: number | "all") => {
      act({ type: "look", count });
      setZoneView({ owner: game.you, zone: "library" });
    };
    setMenu({
      x,
      y,
      items: [
        ...(manualAllows.look ? [{ label: "Oberste 3 ansehen", onClick: () => look(3) }, { label: "Bibliothek durchsuchen", onClick: () => look("all") }] : []),
        ...(manualAllows.shuffle ? [{ label: "Mischen", onClick: () => act({ type: "shuffle" }) }] : []),
        ...(manualAllows.mill ? [{ label: "Oberste Karte millen", onClick: () => act({ type: "mill" }) }] : [])
      ]
    });
  };

  // ---------- Klick = Hauptaktion ----------
  // Mit dem Finger wählt ein Antippen nur dort sofort aus, wo es sich zurücknehmen lässt oder ausdrücklich gefragt ist
  // (Ziele, Angreifer, Blocker, Abwerfen, Mana aus Ländern). Sonst zeigt es die Karte; gespielt wird über den Knopf.
  const clickCard = (card: GameCard, event: MouseEvent) => {
    if (targeting) {
      if (isTarget(card.id)) pickTarget(card.id);
      else if (usesTouch()) inspect(card);
      return;
    }
    const own = card.owner === game.you;
    const zone = own ? zoneOf(card) : null;
    if (!own) {
      if (awaitingMe && blockPick && attackedMe.some(attacker => attacker.id === card.id)) {
        // „can block an additional creature“: derselbe Blocker darf mehrere Angreifer nehmen; ein zweiter Klick hebt den Block auf
        const limit = blockLimit(allCards.get(blockPick));
        const chosen = blocks[blockPick] ?? [];
        const next = limit === 1 ? [card.id] : chosen.includes(card.id) ? chosen.filter(id => id !== card.id) : [...chosen, card.id].slice(-limit);
        setBlocks(current => {
          const rest = Object.fromEntries(Object.entries(current).filter(([blocker]) => blocker !== blockPick));
          return next.length > 0 ? { ...rest, [blockPick]: next } : rest;
        });
        if (next.length >= limit) setBlockPick(null);
      } else if (usesTouch()) inspect(card);
      else if (canAct && !game.choice && !game.manual && card.abilities?.some(ability => ability.ok && !ability.manual)) cardMenu(card, event.clientX, event.clientY);
      return;
    }
    if (discarding && zone === "hand") {
      setDiscardPick(current => (current.includes(card.id) ? current.filter(id => id !== card.id) : [...current, card.id]));
      return;
    }
    if (canAct && !game.choice && !game.manual && !attackStep && !awaitingMe && card.faces?.some(face => face.play?.ok)) {
      cardMenu(card, event.clientX, event.clientY); // mehrseitig: erst die Seite wählen
      return;
    }
    if (zone === "battlefield") {
      if (attackStep && card.kind === "creature") {
        if (!card.tapped && !card.sick && !card.keywords?.includes("defender") && livingOpponents.length > 0) {
          setAttackPick(current => (current.includes(card.id) ? current.filter(id => id !== card.id) : [...current, card.id]));
        } else if (usesTouch()) inspect(card);
        return;
      }
      if (awaitingMe && step === "blockers" && card.kind === "creature" && !card.tapped) {
        setBlockPick(current => (current === card.id ? null : card.id));
        return;
      }
      const quickMana = card.kind === "land" && ((card.mana && !card.tapped) || canUntap(card)) && canAct && !game.choice && (!game.manual || manualMine);
      if (usesTouch() && !quickMana) return inspect(card);
      if (!canAct || game.choice || (game.manual && !manualMine)) return;
      if (card.mana && !card.tapped && !card.sick) {
        const colors = card.manaColors ?? [];
        if (colors.length > 1) {
          setMenu({
            x: event.clientX,
            y: event.clientY,
            items: [
              { label: "Mana wählen", onClick: () => undefined, heading: true },
              ...colors.map(color => ({ label: MANA_NAMES[color] ?? color, onClick: () => act({ type: "tapMana", id: card.id, color }) }))
            ]
          });
        } else act({ type: "tapMana", id: card.id });
        return;
      }
      if (canUntap(card)) {
        act({ type: "untapMana", id: card.id });
        return;
      }
      const abilities = card.abilities ?? [];
      if (abilities.length === 1 && abilities[0].ok) {
        startActivate(card, abilities[0]);
        return;
      }
      if (abilities.length > 0) {
        cardMenu(card, event.clientX, event.clientY);
        return;
      }
      return;
    }
    if (usesTouch()) return inspect(card);
    if ((zone === "hand" || zone === "command" || zone === "graveyard" || zone === "exile" || (zone === "library" && me.libraryTop?.id === card.id)) && canAct && card.play?.ok) {
      startCast(card);
    }
  };

  const markOf = (card: GameCard): Mark =>
    isTarget(card.id)
      ? "target"
      : attackPick.includes(card.id)
        ? "attack"
        : blockPick === card.id
          ? "pick"
          : blocks[card.id]
            ? "block"
            : discardPick.includes(card.id)
              ? "pick"
              : null;

  const api: BattlefieldApi = {
    game,
    me,
    opponents,
    canAct,
    canUntapMana,
    iHavePriority,
    isActive,
    discarding,
    nameOf,
    act,
    moveCard,
    clickCard,
    cardMenu,
    setHover: setHoverStable,
    onDragStart,
    dropProps,
    dropKey,
    dropOnTable,
    markOf,
    openZone: (owner, zone) => setZoneView(current => (current?.owner === owner && current.zone === zone ? null : { owner, zone })),
    libraryMenu,
    manualMine,
    targeting: targeting ? { name: targeting.name, specs: targeting.specs, picked: targeting.picked } : null,
    isTarget,
    pickTarget,
    lifeOpen,
    toggleLife: () => setLifeOpen(open => !open),
    manualAllows,
    canDrawNow,
    drawCard: () => act({ type: "drawStep" }),
    inCombat,
    allCards,
    pendingBlocks: blocks
  };

  const frame = (children: React.ReactNode) =>
    createPortal(
    <div className="room" data-opps={oneField ? 1 : opponents.length} style={{ backgroundImage: `url(${tableImage})` }} role="region" aria-label="Spieltisch" onContextMenu={event => usesTouch() && event.preventDefault()}>
      <header className="room-top">
        <button type="button" className="secondary leave" aria-label="← Raum verlassen" onClick={onLeave}>←<span className="leave-text"> Raum verlassen</span></button>
        {oneField && opponents.length > 1 && game.phase !== "mulligan"
          ? <OpponentTabs shownId={shownId} onShow={showOpponent} />
          : <span className="room-title">{game.format === "commander" ? "Commander" : "Standard"}</span>}
        <div className="room-tools">
          <FullscreenButton />
          <button type="button" className="secondary" aria-pressed={logOpen} onClick={() => setLogOpen(open => !open)}>Verlauf</button>
          <button type="button" className="secondary menu-btn" aria-label="Weitere Aktionen" onClick={gameMenu}>⋯</button>
        </div>
      </header>
      {children}
      {notice && <div className="room-notice" role="alert">{notice}</div>}
      {confirmation && <div className="room-notice good" role="status">{confirmation}</div>}
      {logOpen && <LogDrawer log={game.log} onClose={() => setLogOpen(false)} />}
      <CardPreview card={previewCard} />
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
      {sheet && <CardSheet key={sheet.id} card={allCards.get(sheet.id) ?? sheet} items={game.choice ? [] : cardItems(allCards.get(sheet.id) ?? sheet)} onClose={() => setSheet(null)} />}
      {reporting && (
        <ReportDialog
          card={reporting}
          onClose={() => setReporting(null)}
          onSend={note => {
            onReport?.(reporting.id, note);
            setReporting(null);
          }}
        />
      )}
      <RotateHint onLeave={onLeave} />
    </div>,
    document.body
  );

  if (game.phase === "mulligan") {
    return frame(<MulliganScreen game={game} me={me} act={act} onHover={setHoverStable} onInspect={inspect} />);
  }

  const zoneOwner = zoneView ? game.players.find(player => player.userId === zoneView.owner) : undefined;
  const zoneCards: GameCard[] =
    zoneOwner && zoneView ? (zoneView.zone === "library" ? (zoneOwner.looking ?? []) : zoneOwner[zoneView.zone as "graveyard" | "exile" | "command" | "hand"]) : [];

  const barProps: ActionBarProps = {
    game,
    me,
    hostId,
    nameOf,
    allCards,
    act,
    iHavePriority,
    isActive,
    discarding,
    attackStep,
    awaitingMe,
    livingOpponents,
    attackPick,
    clearAttackPick: () => setAttackPick([]),
    target,
    setAttackTarget,
    blockPick,
    blocks,
    resetBlocks: () => {
      setBlocks(() => ({}));
      setBlockPick(null);
    },
    discardPick,
    clearDiscardPick: () => setDiscardPick([]),
    canAttack,
    targeting,
    skipTarget,
    cancelTargeting: () => setTargeting(null),
    onRematch,
    onLeave
  };

  return (
    <BattlefieldContext.Provider value={api}>
      {frame(
        <>
          <main className="mat">
            {/* PC: alle Gegner nebeneinander; mobil nur der gezeigte (der Schlüssel lässt das Feld beim Wechsel neu einblenden) */}
            <div className={`mat-opps${!oneField && opponents.length > 1 ? " multi" : ""}`} style={oneField ? undefined : { gridTemplateColumns: `repeat(${Math.max(1, opponents.length)}, minmax(0, 1fr))` }}>
              {(oneField ? opponents.filter(player => player === shown) : opponents).map(player => <PlayerZone key={player.userId} player={player} />)}
            </div>
            <CenterZone />
            <ManaCounter />
            <PlayerZone player={me} />
            {/* Aktionsleiste und Hinweise ganz unten bei den Phasen, nicht mitten auf dem Tisch */}
            <div className="bar-dock">
              <ActionBar {...barProps} onHoverCard={setHoverStable} onInspect={inspect} />
            </div>
            <PhaseStrip
              game={game}
              pass={passInfo(barProps)}
              onPass={() => act({ type: "pass" })}
              activeName={nameOf(game.turn.active)}
              hint={isActive ? "Du bist am Zug" : `${nameOf(game.turn.active)} ist am Zug`}
              detail={
                game.phase !== "playing" || game.turn.manualStart
                  ? undefined
                  : game.turn.drew
                    ? "Alles enttappt, Karte gezogen"
                    : game.turn.number === 1 && game.players.length === 2
                      ? "Im ersten Zug zieht der Startspieler nicht"
                      : "Alles enttappt"
              }
            />
          </main>

          <TargetArrows stack={game.stack} you={game.you} />
          <FxLayer fx={game.fx ?? []} />

          {showCoin && game.turn.first && <CoinFlip players={game.players} firstId={game.turn.first} onDone={() => setCoinDone(beganAt)} />}

          {modePick && (
            <div className="modal-back">
              <div className="modal small" role="dialog" aria-label="Modus wählen">
                <h3>{modePick.card.name}: {modePick.card.play?.modeCount && modePick.card.play.modeCount.max > 1 ? `Wähle ${modePick.card.play.modeCount.min === modePick.card.play.modeCount.max ? modePick.card.play.modeCount.min : `${modePick.card.play.modeCount.min}–${modePick.card.play.modeCount.max}`} Modi` : "Wähle einen Modus"}</h3>
                <div className="mode-list">
                  {modePick.card.play?.modes?.map((mode, index) => {
                    const blocked = mode.targets.some(target => target.options.length === 0) || mode.manual;
                    const multi = (modePick.card.play?.modeCount?.max ?? 1) > 1;
                    const picked = modePicked.includes(index);
                    return (
                      <button
                        key={index}
                        type="button"
                        className={picked ? "primary" : "secondary"}
                        aria-pressed={multi ? picked : undefined}
                        disabled={blocked}
                        onClick={() => {
                          if (multi) {
                            setModePicked(current => (current.includes(index) ? current.filter(item => item !== index) : current.length < (modePick.card.play?.modeCount?.max ?? 1) ? [...current, index] : current));
                            return;
                          }
                          const { card, x, alt } = modePick;
                          setModePick(null);
                          startCast(card, x, index, alt);
                        }}
                      >
                        <strong>{mode.label.replace(/~/g, modePick.card.name ?? "")}</strong>
                        {mode.summary && <small className="muted">{mode.summary}</small>}
                      </button>
                    );
                  })}
                </div>
                <div className="start-actions">
                  {(modePick.card.play?.modeCount?.max ?? 1) > 1 && (
                    <button
                      type="button"
                      className="primary"
                      disabled={modePicked.length < (modePick.card.play?.modeCount?.min ?? 1)}
                      onClick={() => {
                        const { card, x, alt } = modePick;
                        const list = modePicked;
                        setModePick(null);
                        setModePicked([]);
                        startCast(card, x, list, alt);
                      }}
                    >
                      Wirken
                    </button>
                  )}
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setModePick(null);
                      setModePicked([]);
                    }}
                  >
                    Abbrechen
                  </button>
                </div>
              </div>
            </div>
          )}

          {settingsOpen && <SettingsDialog me={me} act={act} onClose={() => setSettingsOpen(false)} chooseMana={chooseMana} onChooseMana={setChooseMana} />}
          {payPick && (
            <ManaPick
              name={payPick.name}
              cost={payPick.cost}
              sources={me.battlefield.filter(item => item.mana && !item.tapped && !item.sick && !(payPick.action.type === "activate" && item.id === payPick.action.id))}
              onPay={ids => {
                act({ ...payPick.action, tap: ids } as GameAction);
                setPayPick(null);
              }}
              onAuto={() => {
                act(payPick.action);
                setPayPick(null);
              }}
              onCancel={() => setPayPick(null)}
            />
          )}

          {game.choice && game.choice.userId === game.you && <ChoiceDialog key={game.choice.prompt} choice={game.choice} act={act} onHover={setHoverStable} onInspect={inspect} />}

          {zoneView && zoneOwner && (
            <div className="modal-back" onClick={() => (zoneView.zone === "library" && act({ type: "closeLook" }), setZoneView(null))}>
              <div className="modal" role="dialog" aria-label={ZONE_LABELS[zoneView.zone]} onClick={event => event.stopPropagation()}>
                <div className="modal-head">
                  <h3>
                    {ZONE_LABELS[zoneView.zone]} von {zoneOwner.name}
                    {zoneView.zone === "library" ? " (oberste Karten zuerst)" : ""}
                  </h3>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      if (zoneView.zone === "library") act({ type: "closeLook" });
                      setZoneView(null);
                    }}
                  >
                    Schließen
                  </button>
                </div>
                <div className="zone-list">
                  {zoneCards.length === 0 && <span className="muted">Leer.</span>}
                  {[...zoneCards].reverse().map(card => (
                    <CardView
                      key={card.id}
                      card={card}
                      size="md"
                      marked={markOf(card)}
                      onSelect={clickCard}
                      onHover={setHoverStable}
                      onMenu={cardMenu}
                      onDragStart={card.owner === game.you ? onDragStart : undefined}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {castX && (
            <div className="modal-back">
              <div className="modal small" role="dialog" aria-label="X wählen">
                <h3>{castX.name}: Wert für X</h3>
                <div className="start-actions">
                  <input
                    type="number"
                    min={0}
                    max={99}
                    value={castX.value}
                    onChange={event => setCastX({ ...castX, value: Math.max(0, Number(event.target.value) || 0) })}
                    aria-label="Wert für X"
                  />
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      const card = allCards.get(castX.id);
                      setCastX(null);
                      const ability = card?.abilities?.find(item => item.index === castX.ability);
                      if (card && ability) startActivate(card, ability, castX.value);
                      else if (card && castX.ability === undefined) startCast(card, castX.value, undefined, castX.alt);
                    }}
                  >
                    {castX.ability === undefined ? "Wirken" : "Aktivieren"}
                  </button>
                  <button type="button" className="secondary" onClick={() => setCastX(null)}>Abbrechen</button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </BattlefieldContext.Provider>
  );
}
