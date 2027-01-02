/**
 * Spielkern des digitalen Spieltischs (reine Logik, ohne Cloudflare-Abhängigkeiten, in Node testbar).
 *
 * Der **Server** hält den ganzen Spielstand. Jeder Spieler bekommt nur seine eigene Sicht (`gameView`):
 * die eigene Hand, bei den anderen nur Kartenzahlen; Bibliotheken sieht nie jemand.
 *
 * Automatisiert sind die Abläufe, die sich aus den Regeln eindeutig ergeben:
 *  - Zugstruktur (Enttappen, Ziehen, Phasen), Priorität und Stapel (Zauber wirken, Auflösen, Neutralisieren)
 *  - Mana: Manapool und automatisches Tappen von Quellen beim Bezahlen (Hybrid, X, Phyrexian, Kommandantensteuer)
 *  - Land spielen (eines pro Zug), Beschwörungsmüdigkeit, Kampf (Angreifer, Blocker, Erstschlag, Doppelschlag,
 *    Todesberührung, Lebensverbindung, Trampeln, Flug/Reichweite/Drohung) samt Schaden und Sterben
 *  - Kommandanten: Steuer, Kommandantenschaden aus dem Kampf, Rückkehr in die Kommandozone
 *  - Ausscheiden (0 Leben, 10 Giftmarken, 21 Kommandantenschaden) und Spielende
 * Nicht automatisiert sind Kartentexte (Fähigkeiten, Auslöser, Ziele): Das legen die Spieler gemeinsam fest;
 * über „Fähigkeit auf den Stapel“ und das manuelle Bewegen von Karten lässt sich alles abbilden.
 */
import { addShield, originFits, queueFollow, sureNow } from "./preventEffects.js";
import { abilityCost, aimsHit, costsNow, endCosts, manaTaxed, modApplies, modTimes, paintCost, spendCosts } from "./discountEffects.js";
import { evalAmount } from "./amounts.js";
import { deriveDef, maskDef } from "./shapes.js";
import { DUNGEONS } from "./dungeons.js";
import { allRules, buildFaces, enteredFace, enterFace, faceDef, otherFaces, sweepFaces, syncDay, turnDay } from "./faces.js";
import { factHolds } from "./conditions.js";
import { lentGrave, lockedSources, markPool, shownPool, takeLocked, useGraveType } from "./rareEffects.js";
import { flipWon, lifeAfterDamage, noteTokens, replaceCounters, replaceDamage, replaceDeath, replaceDraw, replaceGain, replaceLoss, replaceMill, entryBarred, skimDraws, tokenTwice, settleTokens, sweepGraveyards } from "./replaceEffects.js";
import { endCopies, resolvePermanentCopy } from "./copyEffects.js";
import { describeLimit } from "./limitText.js";
import { inGroup, limitsOn, actBan, useBan, attackBan, attackDuty, blockBan, blocksTapped, castBan, combatMax, combatTax, endLimits, landBan, minBlockers, mustAttackAny, mustBeBlocked, mustBlock, oneBlocker, shadowBlocker, soloBan, staysTapped, untapCaps } from "./limitEffects.js";
import { sweepWhile } from "./tapEffects.js";
import { endLeases, sweepLeases } from "./controlEffects.js";
import { mechAmount, mechHolds, forageWith, mechanicStep, partnerOf, pickEvidence, enterRoom, raiseSpeed, ringBearer, runMechanic, stagedDef, startEngines, takeInitiative } from "./mechanics.js";
import { buildDef } from "./cardFacts.js";
import { COMMON_HELPERS, describeEffect, parseCardText } from "./cardText.js";
import { famFits, inState, SNAP_STATES } from "./familyEffects.js";
import { fanOnly } from "./fanEffects.js";
import { lentCascades, cantLose, gainBarred, handMax, keptMana, peakFits } from "./peakEffects.js";
import { swapWho } from "./laterText.js";
import { emptyPool, describeCost, colorsSpent, couldSpend, planPayment, poolTotal, sideWeight } from "./manaPayment.js";

export const GAME_VERSION = 3;
export const ZONES = ["library", "hand", "battlefield", "graveyard", "exile", "command"];
const PUBLIC_ZONES = new Set(["battlefield", "graveyard", "exile", "command"]);
/** Schritte eines Zuges. Aufnahme der Karte und Enttappen geschehen automatisch zu Beginn. */
export const PHASES = ["draw", "main1", "attackers", "blockers", "damage", "main2", "end"];
export const PLAYER_COUNTERS = ["poison", "energy", "experience"];
export const START_LIFE = { standard: 20, commander: 40 };
export const HAND_SIZE = 7;
export const MAX_LOG = 200;
export const MAX_TOKENS = 60;
export const MAX_COUNTERS = 99;
export const MAX_STACK = 30;

const isObject = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const fail = error => ({ ok: false, error });
const ok = () => ({ ok: true });
const clampInt = (value, min, max) => Math.min(max, Math.max(min, Math.trunc(Number(value))));
const isInt = value => Number.isInteger(value);
const PLAYER_LABELS = { poison: "Giftmarken", energy: "Energie", experience: "Erfahrung" };

export const ZONE_LABELS = {
  library: "Bibliothek",
  hand: "Hand",
  battlefield: "Schlachtfeld",
  graveyard: "Friedhof",
  exile: "Exil",
  command: "Kommandozone"
};

/** Fisher-Yates-Mischen; `random` liefert Zahlen in [0, 1). */
export function shuffle(list, random = Math.random) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// ---------------------------------------------------------------------------
// Grundlagen
// ---------------------------------------------------------------------------

/** Kurzlebige Effekte für die Anzeige (Schaden, Heilung): die letzten werden mit jeder Sicht mitgeschickt. */
function pushFx(game, fx) {
  game.fxSeq += 1;
  game.fx.push({ id: game.fxSeq, ...fx });
  if (game.fx.length > 16) game.fx.splice(0, game.fx.length - 16);
}

function addLog(game, text) {
  game.logSeq += 1;
  game.log.push({ n: game.logSeq, text });
  if (game.log.length > MAX_LOG) game.log.splice(0, game.log.length - MAX_LOG);
}

const tick = game => (game.seq += 1);

function newId(game, prefix = "c") {
  game.nextId += 1;
  return `${prefix}${game.nextId}`;
}

const stationDefs = new WeakMap();
/** Raumschiff mit genug Ladungsmarkern: Artefaktkreatur (gleiche Definition, nur mit Kreaturentyp). */
function stationCreature(base) {
  let creature = stationDefs.get(base);
  if (!creature) {
    creature = { ...base, typeLine: /Creature/.test(base.typeLine ?? "") ? base.typeLine : `${base.typeLine}${base.typeLine ? " " : ""}Creature`, types: { ...base.types, creature: true } };
    stationDefs.set(base, creature);
  }
  return creature;
}
const borgDefs = new WeakMap();
/** Untertypen, die keine Kreaturentypen sind (bleiben beim Assimilieren erhalten). */
const NONCREATURE_SUBTYPES = new Set(["equipment", "vehicle", "aura", "saga", "spacecraft", "food", "clue", "treasure", "blood", "map", "powerstone", "gold", "fortification", "contraption", "shrine", "background", "room", "role", "case", "class", "curse", "cartouche", "forest", "island", "mountain", "plains", "swamp", "desert", "gate", "town", "planet", "cave", "locus", "lair", "sphere"]);
/** Assimiliert: ein Borg-Artefaktkreatur-Permanent, das alle anderen Kreaturentypen verliert. */
function borgDef(base) {
  let borg = borgDefs.get(base);
  if (!borg) {
    const [left, right = ""] = String(base.typeLine ?? "").split("—");
    const words = left.trim().split(/\s+/).filter(word => word && !["Artifact", "Creature"].includes(word));
    const subs = right.trim().split(/\s+/).filter(word => NONCREATURE_SUBTYPES.has(word.toLowerCase()));
    borg = { ...base, typeLine: `${[...words, "Artifact", "Creature"].join(" ")} — ${["Borg", ...subs].join(" ")}`, types: { ...base.types, artifact: true, creature: true }, rules: base.rules?.changeling ? { ...base.rules, changeling: false } : base.rules };
    borgDefs.set(base, borg);
  }
  return borg;
}
const BASIC_COLORS = { plains: "W", island: "U", swamp: "B", mountain: "R", forest: "G" };
const landRuleGames = new WeakMap(); // Partien, in deren Decks überhaupt Karten mit „Each land is a …“ vorkommen
const landVariants = new WeakMap();

const ruleGames = new WeakMap();
/** Kommt diese Regelart in den Decks der Partie überhaupt vor? Spart teure Durchläufe über alle Schlachtfelder. */
function gameUses(game, key, test) {
  if (!ruleGames.has(game.defs)) ruleGames.set(game.defs, new Map());
  const known = ruleGames.get(game.defs);
  if (!known.has(key)) known.set(key, Object.values(game.defs).flatMap(allRules).some(rules => test(rules) || rules.stages?.some(stage => test(stage.rules))));
  return known.get(key) || (game.emblems ?? []).some(id => test(game.xdefs[id]?.rules ?? {}));
}
/** Durch andere Karten veränderte Landtypen (Urborg, Yavimaya, Dryad of the Ilysian Grove, Blood Moon). */
function landDef(game, card, base) {
  if (!landRuleGames.has(game.defs)) landRuleGames.set(game.defs, Object.values(game.defs).flatMap(allRules).some(rules => rules.landsAre));
  if (!landRuleGames.get(game.defs) || !game.players) return base;
  let replaced = null;
  const added = new Set();
  for (const userId of game.seats) {
    for (const id of game.players[userId]?.battlefield ?? []) {
      const source = game.cards[id];
      const rule = source && !source.faceDown ? (game.xdefs[source.def] ?? game.defs[source.def])?.rules?.landsAre : null;
      if (!rule || (rule.mine && userId !== card.owner)) continue;
      if (rule.replace) {
        if (!base.types.basicLand) replaced = rule.types;
      } else for (const type of rule.types) added.add(type);
    }
  }
  if (!replaced && added.size === 0) return base;
  if (!onBattlefield(game, card.id)) return base;
  const has = replaced ? [] : String(base.typeLine).toLowerCase().split(/[^a-z]+/);
  const types = [...new Set([...(replaced ?? []), ...added])].filter(type => !has.includes(type));
  if (types.length === 0) return base;
  const key = `${replaced ? "=" : "+"}${types.sort().join(",")}`;
  if (!landVariants.has(base)) landVariants.set(base, new Map());
  const known = landVariants.get(base);
  if (!known.has(key)) {
    const words = types.map(type => type[0].toUpperCase() + type.slice(1)).join(" ");
    const front = String(base.typeLine);
    const line = replaced ? `${front.split("—")[0].trim()} — ${words}` : `${front}${front.includes("—") ? "" : " —"} ${words}`;
    const own = replaced ? [] : base.rules?.manaAbilities?.length > 0 ? base.rules.manaAbilities : (base.mana ?? []).length > 0 ? [{ alts: [base.mana] }] : [];
    const rules = replaced ? { spell: null, triggers: [], activated: [], notes: [], statics: [] } : { ...base.rules };
    known.set(key, { ...base, typeLine: line, mana: replaced ? null : base.mana, rules: { ...rules, manaAbilities: [...own, ...types.map(type => ({ alts: [[[BASIC_COLORS[type]]]] }))] } });
  }
  return known.get(key);
}

/**
 * Zwischenspeicher für reine Lesevorgänge (Ansicht, Bot-Entscheidung, „kann antworten?“): Solange sich nichts ändert, bleiben Definition,
 * Schlüsselwörter und Dauereffekte einer Karte gleich. `lean` lässt Ziele unbezahlbarer Karten weg.
 */
let memo = null;
function reading(run, lean = false) {
  if (memo) return run();
  memo = { defs: new Map(), words: new Map(), statics: new Map(), identity: new Map(), lean };
  try {
    return run();
  } finally {
    memo = null;
  }
}
/** Innerhalb eines Lesevorgangs kurz etwas verändern (andere Kartenseite): ohne Zwischenspeicher. */
function unremembered(run) {
  const saved = memo;
  memo = null;
  try {
    return run();
  } finally {
    memo = saved;
  }
}

const defOf = (game, card) => {
  if (!memo) return freshDef(game, card);
  let def = memo.defs.get(card);
  if (def === undefined) memo.defs.set(card, (def = freshDef(game, card)));
  return def;
};
const freshDef = (game, card) => {
  if (card.shaped) return game.xdefs[card.shaped] ?? plainDef(game, card);
  return plainDef(game, card);
};
const plainBase = (game, card) => game.xdefs[card.def] ?? game.defs[card.def];
/** Definition ohne die Veränderungen aus shapes.js. */
const plainDef = (game, card) => {
  let base = game.xdefs[card.def] ?? game.defs[card.def];
  if (card.mask && base) return maskDef(base, card.mask);
  if (base?.back) base = faceDef(base, card, combineModes);
  if (base?.rules?.livingMetal && game.turn?.active === card.owner && onBattlefield(game, card.id)) return stationCreature(base);
  if (card.attachedTo && base?.rules?.reconfigure) return maskDef(base, "gear");
  if (base?.rules?.stages) base = stagedDef(game, card, base);
  if (card.impending && card.counters?.time > 0 && base) return dormantGod(base);
  if (base?.types?.land) base = landDef(game, card, base);
  if (card.assimilated && base) return borgDef(base);
  if (base?.rules?.devotionCreature && isDormantGod(game, card, base.rules.devotionCreature)) return dormantGod(base);
  const station = base?.rules?.station;
  return station?.at && (card.counters?.charge ?? 0) >= station.at ? stationCreature(base) : base;
};
/** „As long as your devotion to … is less than …, ~ isn't a creature“: Hingabe aus den Manasymbolen der bleibenden Karten. */
function isDormantGod(game, card, { colors, n }) {
  const player = game.players[card.owner];
  if (!player?.battlefield.includes(card.id)) return false;
  let pips = 0;
  for (const id of player.battlefield) {
    const def = game.xdefs[game.cards[id]?.def] ?? game.defs[game.cards[id]?.def];
    pips += (String(def?.manaCost ?? "").match(/\{[^}]+\}/g) ?? []).filter(symbol => colors.some(color => symbol.includes(color))).length;
  }
  return pips < n;
}
const dormantDefs = new WeakMap();
function dormantGod(def) {
  if (!dormantDefs.has(def)) dormantDefs.set(def, { ...def, types: { ...def.types, creature: false }, typeLine: String(def.typeLine ?? "").replace(/ Creature —.*$/, "") });
  return dormantDefs.get(def);
}
/** Auslöser/Dauereffekte/Fähigkeiten einer Raumschiff-Stufe („N+ | …“) wirken erst ab N Ladungsmarkern. */
const tierOn = (card, item) => !item.minCharge || (card.counters?.charge ?? 0) >= item.minCharge;
const nameOf = (game, id) => game.players?.[id]?.name ?? defOf(game, game.cards[id])?.name ?? "Karte";
/** Untertypen aus der Typzeile („Legendary Creature — Vampire Knight“ → ["vampire", "knight"]). */
const subtypesOf = def => String(def.typeLine ?? "").split("—")[1]?.toLowerCase().split(/\s+/).filter(Boolean) ?? [];
/** Passt der (ggf. pluralisierte) Untertyp „Knights“/„Elves“ auf die Karte? */
function hasSubtype(def, word) {
  if (/^facedowns?$/i.test(word)) return Boolean(def.masked);
  if (def.rules?.changeling && def.types?.creature) return true;
  const types = subtypesOf(def);
  const w = word.toLowerCase() === "plain" ? "plains" : word.toLowerCase();
  return [w, w.replace(/s$/, ""), w.replace(/ves$/, "f"), w.replace(/ves$/, "fe"), w.replace(/ve$/, "f"), w.replace(/ies$/, "y"), w.replace(/men$/, "man")].some(candidate => types.includes(candidate));
}

let staticDepth = 0;
let statDepth = 0; // „creatures with power 2 or less“: Solche Dauereffekte fragen Stärke ab und dürfen sich nicht gegenseitig aufrufen
/** Dauereffekte wie „Creatures you control get +1/+1“ (Boni und Schlüsselwörter), die auf diese Karte wirken. */
function staticEffects(game, card) {
  if (!memo || staticDepth > 0 || statDepth > 0 || conditionDepth > 0) return freshStatics(game, card);
  let known = memo.statics.get(card);
  if (!known) memo.statics.set(card, (known = freshStatics(game, card)));
  return known;
}
/** Karten im Spiel, die Dauereffekte haben könnten. Abgeleitete Fassungen (Landtyp, Raumschiff …) bringen nie eigene mit. */
const staticSources = game => game.seats.flatMap(userId => game.players[userId].battlefield.map(id => game.cards[id]).filter(source => {
  const printed = (game.xdefs[source.def] ?? game.defs[source.def])?.rules;
  return printed?.statics?.length || printed?.stages || source.shaped || source.face || source.doors;
}));
const attachedCards = game => game.seats.flatMap(userId => game.players[userId].battlefield.map(id => game.cards[id]).filter(source => source.attachedTo));
function freshStatics(game, card) {
  const result = { p: 0, th: 0, grants: [], revokes: [] };
  if (!onBattlefield(game, card.id)) return result;
  const isCreature = defOf(game, card).types.creature;
  if (!isCreature && !gameUses(game, "permanents", rules => rules.statics?.some(effect => effect.permanents))) return result;
  const sources = memo ? (memo.sources ??= staticSources(game)) : staticSources(game);
  for (const source of sources) {
    {
      for (const effect of defOf(game, source).rules?.statics ?? []) {
        if (!isCreature && !effect.permanents) continue; // „Other permanents you control have indestructible“
        if (!tierOn(source, { minCharge: effect.minCharge })) continue;
        const applies =
          effect.scope === "self" ? source.id === card.id
          : effect.scope === "host" ? source.attachedTo === card.id
          : effect.scope === "you" ? source.owner === card.owner
          : effect.scope === "youOther" ? source.owner === card.owner && source.id !== card.id
          : effect.scope === "opp" ? source.owner !== card.owner
          : true;
        if (!applies || (effect.enchanted && source.attachedTo !== card.owner)) continue;
        if (effect.tokenOnly && !card.token) continue;
        if (effect.permanents && effect.spec?.kind && effect.spec.kind !== "permanent" && !defOf(game, card).types[effect.spec.kind]) continue;
        if (effect.cond) {
          // „… as long as …“: Bedingungen fragen selbst Werte ab, deshalb nicht verschachteln
          if (conditionDepth > 0) continue;
          conditionDepth += 1;
          try {
            if (!evalCondition(game, { controller: source.owner, source: source.id, targets: [] }, effect.cond)) continue;
          } finally {
            conditionDepth -= 1;
          }
        }
        if (effect.duringYourTurn && game.turn.active !== source.owner) continue;
        if (effect.anyOf && !effect.anyOf.some(word => (word in defOf(game, card).types ? defOf(game, card).types[word] : hasSubtype(defOf(game, card), word)))) continue;
        if (effect.counter && !(effect.counter === "any" ? Object.values(card.counters).some(value => value > 0) : card.counters[effect.counter] > 0)) continue;
        if (effect.colors && !colorsOfCard(game, card).some(color => effect.colors.includes(color))) continue;
        if (effect.subtype && ["artifact", "enchantment", "legendary"].includes(effect.subtype.replace(/s$/, ""))) {
          if (!defOf(game, card).types[effect.subtype.replace(/s$/, "")]) continue;
        } else if (effect.subtype && !hasSubtype(defOf(game, card), effect.subtype)) continue;
        if (effect.chosen && !(source.chosenType && hasSubtype(defOf(game, card), source.chosenType))) continue;
        if (effect.chosenColor && !(source.chosenColor && colorsOfCard(game, card).includes(source.chosenColor))) continue;
        if (effect.spec) {
          // Filter mit Schlüsselwort („creatures with flying get +1/+1“) fragt Dauereffekte ab: Rekursion sperren
          const needsKeywords = Boolean(effect.spec.keyword || effect.spec.noKeyword || effect.spec.fam?.some(want => want.anyKeyword || want.allKeywords || want.noneKeyword || want.state === "suspected" || want.state === "goaded"));
          if (needsKeywords && staticDepth > 0) continue;
          const needsStats = Boolean(effect.spec.stat || effect.spec.either || effect.spec.pumped || effect.spec.weaker || effect.spec.sumMax !== undefined || effect.spec.fam?.some(want => want.stout || want.square || want.greatest || want.size || want.exact || want.below));
          if (needsStats && statDepth > 0) continue;
          if (needsKeywords) staticDepth += 1;
          if (needsStats) statDepth += 1;
          let fits;
          try {
            fits = passesSpecFilter(game, card.id, effect.spec, source.owner, source);
          } finally {
            if (needsKeywords) staticDepth -= 1;
            if (needsStats) statDepth -= 1;
          }
          if (!fits) continue;
        }
        result.p += effect.p;
        result.th += effect.th;
        if (effect.perQ && staticDepth === 0) {
          // „gets +1/+1 for each …“: zählt mit gesperrter Rekursion (Zählfilter können Stärke abfragen)
          staticDepth += 1;
          try {
            const n = evalQuantity(game, { controller: source.owner, source: source.id, targets: [], ...(effect.perQ.each || effect.perQ.q.what === "colorsOfIt" ? { subjectCard: card.id } : {}) }, effect.perQ.q);
            result.p += effect.perQ.p * n;
            result.th += effect.perQ.th * n;
          } finally {
            staticDepth -= 1;
          }
        }
        for (const word of effect.grants) if (word === "protection:notIdentity") result.grants.push(...ALL_COLORS.filter(color => !(commanderIdentity(game, source.owner) ?? ALL_COLORS).includes(color)).map(color => `protection:${color}`));
        else result.grants.push(word === "protection:chosen" ? `protection:${source.chosenColor ?? "none"}` : word);
        if (effect.revokes) result.revokes.push(...effect.revokes);
      }
    }
  }
  if (!isCreature) return result;
  // „As long as ~ is in your graveyard and you control a Mountain, creatures you control have haste.“
  for (const id of game.players[card.owner]?.graveyard ?? []) {
    const rule = defOf(game, game.cards[id]).rules?.gyStatic;
    if (!rule || (rule.cond && conditionDepth > 0)) continue;
    conditionDepth += 1; // sonst fragen sich solche Karten zweier Spieler endlos gegenseitig ab
    try {
      if (!rule.cond || evalCondition(game, { controller: card.owner, source: id, targets: [] }, rule.cond)) result.grants.push(...rule.grants);
    } finally {
      conditionDepth -= 1;
    }
  }
  // Ausrüstung und Auren, die an dieser Kreatur hängen
  for (const source of memo ? (memo.attached ??= attachedCards(game)) : attachedCards(game)) {
    {
      if (source.attachedTo !== card.id) continue;
      const attach = defOf(game, source).rules?.attach;
      if (attach) {
        result.p += attach.p;
        result.th += attach.th;
        if (attach.perQ) {
          const n = evalQuantity(game, { controller: source.owner, source: source.id, targets: [], ...(attach.perQ.q.what === "colorsOfIt" ? { subjectCard: card.id } : {}) }, attach.perQ.q);
          result.p += attach.perQ.p * n;
          result.th += attach.perQ.th * n;
        }
        result.grants.push(...attach.grants);
        result.revokes.push(...(attach.revokes ?? []));
      }
      const per = defOf(game, source).rules?.attachPer;
      if (per) {
        const n = perCount(game, { controller: source.owner }, per.per);
        result.p += per.p * n;
        result.th += per.th * n;
      }
      const conditional = defOf(game, source).rules?.attachLegendary;
      if (conditional && defOf(game, card).types.legendary) {
        result.p += conditional.p;
        result.th += conditional.th;
        result.grants.push(...conditional.grants);
        result.revokes.push(...conditional.revokes);
      }
    }
  }
  return result;
}
const KEYWORD_COUNTERS = new Set(["flying", "first strike", "double strike", "deathtouch", "haste", "hexproof", "indestructible", "lifelink", "menace", "reach", "trample", "vigilance"]);
let conditionDepth = 0; // Sperre: bedingte Schlüsselwörter prüfen keine bedingten Schlüsselwörter anderer Karten
const condGrantsOf = (game, card, def) => {
  if (!def.rules?.condGrants || conditionDepth > 0 || !onBattlefield(game, card.id)) return [];
  conditionDepth += 1;
  try {
    return def.rules.condGrants.filter(item => evalCondition(game, { controller: card.owner, source: card.id, targets: [] }, item.cond)).flatMap(item => item.kws);
  } finally {
    conditionDepth -= 1;
  }
};
/** Wer hat diese Kreatur aufgestachelt – einmalig oder „for as long as you control ~“? */
const goadersOf = (game, card) => [
  ...(card.goadedBy ?? []),
  ...(card.goadWhile ?? []).filter(entry => game.cards[entry.source]?.owner === entry.controller && onBattlefield(game, entry.source)).map(entry => entry.controller)
];
const keywordsOfCard = (game, card) => {
  if (!memo || staticDepth > 0 || statDepth > 0 || conditionDepth > 0) return freshKeywords(game, card);
  let known = memo.words.get(card);
  if (!known) memo.words.set(card, (known = freshKeywords(game, card)));
  return known;
};
const freshKeywords = (game, card) => {
  // Meistgerufene Funktion der Engine: Listen nur anlegen, wenn es dafür etwas einzutragen gibt
  const def = defOf(game, card);
  const { rules } = def;
  const all = [...(def.keywords ?? [])];
  if (rules?.condGrants) all.push(...condGrantsOf(game, card, def));
  if (rules?.selfGrants) all.push(...rules.selfGrants);
  if (rules?.selfGrantsYourTurn && game.turn?.active === card.owner) all.push(...rules.selfGrantsYourTurn);
  for (const tier of rules?.tiers ?? []) if (tierOn(card, { minCharge: tier.n })) all.push(...tier.kws);
  if (card.suspected) all.push("menace", "cant-block");
  const effects = staticEffects(game, card);
  all.push(...effects.grants);
  if (card.tk) all.push(...card.tk);
  if (card.keepKws) all.push(...card.keepKws);
  if (card.timed) for (const entry of card.timed) all.push(...entry.kws);
  for (const kind in card.counters) if (card.counters[kind] > 0 && KEYWORD_COUNTERS.has(kind)) all.push(kind);
  if ((card.goadedBy?.length || card.goadWhile?.length) && goadersOf(game, card).length > 0) all.push("must-attack", "goaded");
  // „gains indestructible for as long as you control ~“
  for (const grant of card.whileGrants ?? []) if (game.cards[grant.source] && onBattlefield(game, grant.source) && game.cards[grant.source].owner === grant.controller) all.push(...grant.kws);
  const keywords = all.includes("ignore-defender") ? all.filter(keyword => keyword !== "defender") : all;
  if (effects.revokes.length === 0 && !card.lostKws?.length) return keywords;
  const revokes = [...effects.revokes, ...(card.lostKws ?? [])]; // „lose hexproof and indestructible until end of turn“
  return keywords.filter(keyword => !revokes.includes(keyword));
};
const hasKeyword = (game, card, keyword) => keywordsOfCard(game, card).includes(keyword);

/** Farben einer Karte aus den Manasymbolen der Kosten (Spielsteine: farblos). */
const colorsOfDef = def => def?.paint ? def.paint : (def?.rules?.devoid ? [] : [...new Set(String(def?.manaCost ?? "").match(/[WUBRG]/g) ?? [])]);
const colorsOfCard = (game, card) => colorsOfDef(defOf(game, card));
/** Hat das Ziel Schutz vor den Farben der Quelle? */
/** Quelle eines Zaubers/einer Fähigkeit: Farben (für Schutz) und Karten-ID („another target“). */
const srcOfDef = (def, id) => ({ colors: colorsOfDef(def), id, def });
const srcOfCard = (game, card) => srcOfDef(defOf(game, card), card.id);
const protectedFrom = (game, card, sourceColors, sourceDef = null, asSpell = Boolean(sourceDef?.types.instant || sourceDef?.types.sorcery)) => {
  // „Protection from artifacts/Humans/everything“
  if (sourceDef && (defOf(game, card).rules?.protectFrom ?? []).some(rule => rule.all || (rule.filter && cardFilterOk(sourceDef, rule.filter)) || (rule.spells && asSpell && sourceColors.length > 0) || (rule.multicolored && sourceColors.length > 1) || (rule.colorless && sourceColors.length === 0) || (rule.type && (rule.type in sourceDef.types ? sourceDef.types[rule.type] : hasSubtype(sourceDef, rule.type))))) return true;
  const protection = [...(defOf(game, card).rules?.protection ?? [])];
  for (const id of game.players[card.owner]?.battlefield ?? []) {
    const other = game.cards[id];
    if (id === card.id) protection.push(...(card.tempProt ?? [])); // „gain protection … until end of turn“
    if (other?.attachedTo === card.id) protection.push(...(defOf(game, other).rules?.attach?.protection ?? []));
  }
  if (sourceColors.some(color => protection.includes(color))) return true;
  if (sourceDef && sourceColors.length === 0 && card.tempProt?.includes("C")) return true; // „protection from colorless“
  // Verliehener Schutz („has protection from Dragons“) als Schlüsselwort
  return keywordsOfCard(game, card).some(word => {
    if (!word.startsWith("protection:")) return false;
    const what = word.slice(11);
    if (what === "colors") return sourceColors.length > 0;
    if (!what.startsWith("{")) return sourceColors.includes(what);
    const rule = JSON.parse(what);
    return rule.all || (rule.multicolored && sourceColors.length > 1) || (rule.colorless && sourceColors.length === 0) || Boolean(rule.type && sourceDef && (rule.type in sourceDef.types ? sourceDef.types[rule.type] : hasSubtype(sourceDef, rule.type)));
  });
};
/** Kampfschaden nach Stärke – oder nach Widerstandskraft („assigns combat damage equal to its toughness“). */
const combatPower = (game, card) => Math.max(0, hasKeyword(game, card, "toughness-damage") ? toughnessOf(game, card) : powerOf(game, card));

/** „Do this only once each turn“: höchstens einmal je Zug und Karte. */
function onceAllowed(game, source, trigger) {
  if (!trigger.effects?.some(effect => effect.type === "onceTurn")) return true;
  const key = `${source.id}|${trigger.text}`;
  game.onceUsed = game.onceUsed ?? {};
  if (game.onceUsed[key] === game.turn.number) return false;
  game.onceUsed[key] = game.turn.number;
  return true;
}

/** Karten, auf die sich „it/they/that token“ beziehen: zuletzt erzeugte Spielsteine oder zuletzt übernommene Karte. */
function lastCards(ctx) {
  if ((ctx.madeTokens ?? []).length > 0) return ctx.madeTokens;
  if (ctx.lastControlled) return [ctx.lastControlled];
  if (ctx.subjectCard) return [ctx.subjectCard]; // „Whenever a creature … enters, it gains haste“
  return [];
}

/** „It gains flying“: zuletzt erzeugte/übernommene Karte, sonst das Ziel, die auslösende Karte oder die Quelle selbst. */
function itCards(game, ctx) {
  if (ctx.madeTokens !== undefined || ctx.lastControlled) return lastCards(ctx);
  const target = [...(ctx.targets ?? [])].reverse().find(id => game.cards[id] && onBattlefield(game, id));
  if (target) return [target];
  if (ctx.subjectCard) return [ctx.subjectCard];
  return ctx.didMay !== false && ctx.source ? [ctx.source] : [];
}

/** „Whenever you put one or more counters on a creature“ und „whenever a +1/+1 counter is put on ~“; `n` = Anzahl („that many“). */
function fireCountersPut(game, card, kind, n = 1) {
  if (game.phase !== "playing") return;
  const before = game.triggerQueue.length;
  notifyCountersPut(game, card, kind);
  fireNthCounter(game, card, kind, n);
  const fresh = game.triggerQueue.slice(before);
  for (const item of fresh) item.damage = n;
  for (let more = 1; more < Math.min(n, 30); more += 1) game.triggerQueue.push(...fresh.filter(item => item.trigger.each).map(item => ({ ...item }))); // „Whenever a counter is put on …“
}

function notifyCountersPut(game, card, kind) {
  card.lastCounterKind = kind;
  game.turn.counterPut = { ...(game.turn.counterPut ?? {}), [card.owner]: game.turn.number };
  fireGlobal(game, "countersPut", card);
  if (kind === "+1/+1") fireTriggers(game, card, "selfCounter");
}

/** „When the twelfth hour counter is put on ~“: auch, wenn mehrere Marken auf einmal darüber hinausgehen. */
function fireNthCounter(game, card, kind, n) {
  const now = card.counters?.[kind] ?? 0;
  for (const trigger of defOf(game, card).rules?.triggers ?? []) {
    if (trigger.event !== "nthCounter" || trigger.counter !== kind || now < trigger.n || now - n >= trigger.n) continue;
    game.triggerQueue.push({ controller: card.owner, source: card.id, sourceName: defOf(game, card).name, trigger, subject: card.owner });
  }
}

/** Ersatzeffekte wie Hardened Scales: „that many plus one +1/+1 counters“ für Kreaturen des Kontrolleurs. */
function counterAmount(game, card, kind, n) {
  if (n <= 0) return n;
  if (kind === "-1/-1" && minusBarred(game, card)) return 0;
  let bonus = 0;
  let mult = 1;
  for (const id of game.players[card.owner]?.battlefield ?? []) {
    const rules = defOf(game, game.cards[id]).rules;
    if (kind === "+1/+1") bonus += rules?.counterBonus ?? 0;
    for (const mod of rules?.counterMods ?? []) {
      // „If one or more <kind> counters would be put on a <Filter> you control, twice that many / that many plus one …“
      if (mod.kind !== "any" && mod.kind !== kind) continue;
      const types = defOf(game, card).types;
      const kindOk = mod.spec.kind === "permanent" || types[mod.spec.kind === "myCreature" ? "creature" : mod.spec.kind];
      if (!kindOk || !passesSpecFilter(game, card.id, mod.spec, game.cards[id].owner, game.cards[id])) continue;
      if (mod.mult) mult *= mod.mult;
      if (mod.plus) bonus += mod.plus;
    }
  }
  return Math.min(MAX_COUNTERS, replaceCounters(game, card, kind, (n + bonus) * mult, MECH));
}

/** Schutz eines Spielers („you gain protection from everything“, „your life total can't change“, „hexproof from blue“). */
const guardsOf = (game, userId) => game.players[userId]?.guards ?? [];
const lifeLocked = (game, userId) => guardsOf(game, userId).some(guard => guard.lifeLock) ||
  (gameUses(game, "lifeFixed", rules => rules.lifeFixed) && (game.players[userId]?.battlefield ?? []).some(id => defOf(game, game.cards[id]).rules?.lifeFixed));

/** Ersetzungseffekte „If you would gain life, you gain twice that much life instead“. */
function lifeGainAmount(game, userId, n) {
  if (lifeLocked(game, userId)) return 0;
  if (n < 0) return -replaceLoss(game, userId, -n, MECH);
  if (n === 0 || gainBarred(game, userId, MECH)) return 0;
  const other = replaceGain(game, userId, n, MECH);
  if (other !== null) return other;
  let mult = 1;
  let plus = 0;
  for (const id of game.players[userId]?.battlefield ?? []) {
    const rules = defOf(game, game.cards[id]).rules;
    if (rules?.lifeDouble) mult *= 2;
    plus += rules?.lifePlus ?? 0;
  }
  return (n + plus) * mult;
}

/** Ersetzungseffekte, die Schaden einer Quelle verdoppeln („deals double that damage instead“). */
function damageAmount(game, source, amount, targetId = null, combat = false) {
  if (!source || amount <= 0) return amount;
  let mult = 1;
  let plus = 0;
  const victim = game.players[targetId] ? targetId : game.cards[targetId]?.owner;
  for (const id of game.players[source.owner]?.battlefield ?? []) {
    for (const mod of defOf(game, game.cards[id]).rules?.damageMods ?? []) {
      // „If a red source you control would deal damage to an opponent …, it deals that much damage plus 2 instead“
      if ((mod.opp && victim === source.owner) || (mod.noncombat && combat) || (mod.color && !colorsOfCard(game, source).includes(mod.color))) continue;
      mult *= mod.mult;
      plus += mod.plus;
    }
  }
  for (const id of game.players[source.owner]?.battlefield ?? []) {
    const rule = defOf(game, game.cards[id]).rules?.damageDouble;
    if (!rule) continue;
    if (rule.spec) {
      if (!onBattlefield(game, source.id) || !defOf(game, source).types[rule.spec.kind === "myCreature" ? "creature" : rule.spec.kind] || !passesSpecFilter(game, source.id, rule.spec, game.cards[id].owner, game.cards[id])) continue;
    }
    mult *= 2;
  }
  return amount * mult + plus;
}

const counterOf = (card, kind) => card.counters[kind] ?? 0;
const ODD_COUNTER = /^([+-]\d+)\/([+-]\d+)$/;
/** Marken wie +1/+1, aber auch +0/+1, +1/+2 oder -2/-1 (`-0/-1` rechnet `toughnessOf` selbst). */
const bonus = (card, toughness = false) => {
  let sum = counterOf(card, "+1/+1") - counterOf(card, "-1/-1");
  for (const kind in card.counters) {
    if (kind === "+1/+1" || kind === "-1/-1" || kind === "-0/-1" || !ODD_COUNTER.test(kind)) continue;
    sum += Number(kind.match(ODD_COUNTER)[toughness ? 2 : 1]) * card.counters[kind];
  }
  return sum;
};
const dynamicBase = (game, card, toughness = false) => {
  const rule = defOf(game, card).rules?.dynamicPT;
  if (toughness ? rule?.powerOnly : rule?.toughnessOnly) return 0;
  if (rule?.q) return evalQuantity(game, { controller: card.owner, source: card.id, targets: [] }, rule.q) + (toughness && !defOf(game, card).toughness ? rule.thPlus ?? 0 : 0); // „power and toughness are each equal to <Menge>“
  return rule ? perCount(game, { controller: card.owner, source: card.id }, rule.per) * (rule.mult ?? 1) : 0;
};
/** Gesetzte Basis-Stärke („has base power and toughness N/N“): Effekt bis Zugende, dauerhaft oder durch Ausrüstung/Aura (zuletzt gesetzt gewinnt). */
function baseOverride(game, card) {
  if (card.tempBase) return card.tempBase;
  let found = card.permBase ?? null;
  for (const userId of game.seats) {
    for (const id of game.players[userId].battlefield) {
      const source = game.cards[id];
      if (source.attachedTo === card.id && defOf(game, source).rules?.attachBase) found = defOf(game, source).rules.attachBase;
    }
  }
  return found;
}
const basePower = (game, card) => baseOverride(game, card)?.p ?? (defOf(game, card).power ?? 0) + dynamicBase(game, card);
const baseToughness = (game, card) => baseOverride(game, card)?.th ?? (defOf(game, card).toughness ?? 0) + dynamicBase(game, card, true);
const timedSum = (card, key) => (card.timed ? card.timed.reduce((sum, entry) => sum + entry[key], 0) : 0);
const rawPower = (game, card) => basePower(game, card) + bonus(card) + (card.tp ?? 0) + timedSum(card, "p") + staticEffects(game, card).p;
const rawToughness = (game, card) => baseToughness(game, card) + bonus(card, true) + (card.tt ?? 0) + timedSum(card, "th") + staticEffects(game, card).th;
// „Switch … power and toughness“ wirkt nach allen anderen Änderungen
const powerOf = (game, card) => (card.switched ? rawToughness(game, card) : rawPower(game, card));
const toughnessOf = (game, card) => (card.switched ? rawPower(game, card) : rawToughness(game, card)) - (card.counters?.["-0/-1"] ?? 0);

function emptyPlayer(name) {
  return {
    name,
    life: 20,
    poison: 0,
    energy: 0,
    experience: 0,
    library: [],
    hand: [],
    battlefield: [],
    graveyard: [],
    exile: [],
    command: [],
    phased: [], // ausgephaste Permanents (existieren bis zum nächsten eigenen Zug nicht)
    looking: null,
    mulligans: 0,
    kept: false,
    eliminated: null,
    cmdDamage: {},
    cmdCasts: {},
    pool: emptyPool(),
    askResponse: true,
    skipToTurn: false, // „Bis zu meinem Zug“: nicht nachfragen, bis der eigene Zug beginnt oder etwas mich trifft
    autoStart: false, // Karten ziehst du standardmäßig per Klick auf die Bibliothek
    turnStartSeq: 0,
    prompts: []
  };
}

function addCard(game, userId, defId, zone, extra = {}) {
  const id = newId(game);
  game.cards[id] = {
    id,
    owner: userId,
    def: defId,
    tapped: false,
    faceDown: false,
    counters: {},
    revealed: false,
    token: false,
    damage: 0,
    deathtouched: false,
    sinceSeq: 0,
    tp: 0,
    tt: 0,
    origOwner: userId,
    ...extra
  };
  game.players[userId][zone].push(id);
  return id;
}

/** Trifft eine Sperre „each player can't …“ bzw. „each opponent can't …“ (Wert "player"/"opponent") auf diesen Spieler zu? */
const ruleAgainst = (game, userId, key) => game.seats.some(seat => game.players[seat].battlefield.some(id => {
  const value = defOf(game, game.cards[id]).rules?.[key];
  return value === "player" || (value === "opponent" && seat !== userId);
}));

function drawCards(game, userId, count) {
  const player = game.players[userId];
  if (count > 0) count = replaceDraw(game, userId, skimDraws(game, userId, count, MECH), MECH);
  let drawn = 0;
  for (let i = 0; i < count; i += 1) {
    if (game.phase === "playing" && player.drawTurn === game.turn?.number && player.drawsThisTurn >= 1 && ruleAgainst(game, userId, "drawLimit")) break; // „can't draw more than one card each turn“
    const dredge = player.dredge;
    delete player.dredge;
    if (dredge && player.graveyard.includes(dredge.id) && player.library.length >= dredge.n) {
      player.graveyard.splice(player.graveyard.indexOf(dredge.id), 1);
      player.graveyard.push(...player.library.splice(-dredge.n, dredge.n).reverse());
      player.hand.push(dredge.id);
      addLog(game, `${player.name} nimmt ${nameOf(game, dredge.id)} mit Dredge ${dredge.n} auf die Hand.`);
      continue;
    }
    if (player.library.length === 0) {
      if (game.phase === "playing" && player.battlefield.some(id => defOf(game, game.cards[id]).rules?.emptyDrawWin)) {
        for (const id of alive(game)) if (id !== userId && !cantLose(game, id, MECH)) eliminate(game, id, `${player.name} gewinnt mit leerer Bibliothek.`, Date.now());
        break;
      }
      player.drewEmpty = true; // Ziehen aus leerer Bibliothek: Niederlage bei der nächsten Prüfung
      break;
    }
    player.hand.push(player.library.pop()); // oben = Ende der Liste
    drawn += 1;
    const top = game.cards[player.hand.at(-1)];
    top.drawnTurn = game.turn?.number;
    if (game.phase === "playing" && player.drawTurn !== game.turn?.number && defOf(game, top).rules?.altCosts?.some(rule => rule.timing === "miracle")) {
      top.miracle = game.turn.number;
    }
    // „If you would draw a card except the first one you draw in each of your draw steps, draw two cards instead“
    const firstInDrawStep = game.turn?.drawStepFirst === true;
    if (game.turn) game.turn.drawStepFirst = false;
    const archives = game.phase === "playing" && !firstInDrawStep ? player.battlefield.filter(id => defOf(game, game.cards[id]).rules?.drawDouble).length : 0;
    for (let k = 0; k < archives && player.library.length > 0; k += 1) {
      player.hand.push(player.library.pop());
      drawn += 1;
    }
    if (game.phase === "playing") {
      if (player.drawTurn !== game.turn?.number) {
        player.drawTurn = game.turn?.number;
        player.drawsThisTurn = 0;
      }
      player.drawsThisTurn += 1;
      if (player.drawsThisTurn === 2) fireGlobal(game, "youDrawSecond", userId);
      if (player.drawsThisTurn >= 3) fireGlobal(game, "youDrawNth", userId);
      fireGlobal(game, "youDraw", userId);
      fireGlobal(game, "oppDraw", userId);
      if (!firstInDrawStep) fireGlobal(game, "oppDrawExtra", userId);
    }
  }
  return drawn;
}

const alive = game => game.seats.filter(userId => !game.players[userId].eliminated);

/** Reihenfolge der lebenden Spieler ab (einschließlich) `fromUserId`. */
function orderFrom(game, fromUserId) {
  const start = Math.max(0, game.seats.indexOf(fromUserId));
  const rotated = [...game.seats.slice(start), ...game.seats.slice(0, start)];
  return rotated.filter(userId => !game.players[userId].eliminated);
}

/**
 * Erstellt ein neues Spiel aus einem Raum (jeder Spieler mit seinem geprüften Deck-Schnappschuss).
 * @param {{ room: object, random?: () => number, now?: number, facts?: Map<string, object>, defCache?: Map<string, object> }} input
 * `defCache` hebt gelesene Kartentexte zwischen vielen Partien auf (Deck-Test); Kartendaten ändern sich im Spiel nicht.
 */
export function createGame({ room, random = Math.random, now = Date.now(), facts = new Map(), defCache = null }) {
  const entries = Object.entries(room.players).sort((a, b) => a[1].seat - b[1].seat);
  const game = {
    version: GAME_VERSION,
    format: room.format,
    phase: "mulligan",
    seats: entries.map(([userId]) => userId),
    players: {},
    cards: {},
    defs: {},
    xdefs: {},
    nextId: 0,
    seq: 0,
    log: [],
    logSeq: 0,
    stack: [],
    priority: null,
    passed: [],
    combat: null,
    pendingDiscard: null,
    choice: null,
    manual: null,
    triggerQueue: [],
    fx: [],
    fxSeq: 0,
    turn: { number: 0, active: null, phase: "main1", first: null, landsPlayed: 0 },
    startedAt: now,
    endedAt: null,
    winner: null,
    summary: null
  };

  for (const [userId, info] of entries) {
    const player = emptyPlayer(info.name);
    player.life = START_LIFE[room.format] ?? 20;
    game.startLife = player.life;
    player.deckName = info.deck.name;
    game.players[userId] = player;
    const addDef = card => {
      const key = `${userId}:${card.id}`;
      const known = defCache?.get(card.id);
      if (known) {
        game.defs[key] = known;
        return key;
      }
      const both = buildFaces(card, facts.get(card.id), buildDef);
      const def = both ?? buildDef(card, facts.get(card.id));
      if (!both) def.rules = parseCardText({ name: def.name, typeLine: def.typeLine, oracleText: def.oracleText });
      const symbols = both ? `${both.identityText} ${both.back.identityText}` : `${def.manaCost} ${def.oracleText}`;
      def.identity = ["W", "U", "B", "R", "G"].filter(color => new RegExp(`\\{[^}]*${color}[^}]*\\}`).test(symbols)); // Farbidentität
      delete def.oracleText;
      game.defs[key] = def;
      defCache?.set(card.id, def);
      return key;
    };
    for (const card of info.deck.commanders ?? []) {
      const key = addDef(card);
      for (let i = 0; i < (card.count || 1); i += 1) addCard(game, userId, key, "command", { cmd: true });
    }
    for (const card of info.deck.main) {
      const key = addDef(card);
      for (let i = 0; i < card.count; i += 1) addCard(game, userId, key, "library");
    }
    shuffle(player.library, random);
    drawCards(game, userId, HAND_SIZE);
  }

  addLog(game, "Das Spiel beginnt. Jeder Spieler hat sieben Karten gezogen und entscheidet über den Mulligan.");
  return game;
}

/** Trennt die unveränderlichen Kartendaten ab (werden nur einmal gespeichert). */
export function splitGame(game) {
  const { defs, ...dynamic } = game;
  return { dynamic, defs };
}
export const joinGame = (dynamic, defs) => (dynamic && defs ? { ...dynamic, defs } : null);

// ---------------------------------------------------------------------------
// Karten-Hilfen
// ---------------------------------------------------------------------------

function locate(game, userId, id) {
  const card = game.cards[id];
  if (!card || card.owner !== userId) return null;
  const player = game.players[userId];
  for (const zone of ZONES) {
    const index = player[zone].indexOf(id);
    if (index !== -1) return { zone, index, card, player };
  }
  return null;
}

function onBattlefield(game, id) {
  const card = game.cards[id];
  return card ? game.players[card.owner].battlefield.includes(id) : false;
}

/** Beschwörungsmüdigkeit: Kreatur steht nicht seit Beginn des letzten eigenen Zuges unter Kontrolle. */
function isSick(game, card) {
  const def = defOf(game, card);
  return def.types.creature && card.sinceSeq > game.players[card.owner].turnStartSeq && !hasKeyword(game, card, "haste");
}

function resetCardState(card) {
  delete card.leash;
  card.tapped = false;
  card.faceDown = false;
  card.counters = {};
  card.revealed = false;
  card.damage = 0;
  card.deathtouched = false;
  card.attachedTo = null;
  card.tk = [];
  card.goadedBy = [];
  card.whileGrants = [];
  delete card.goadWhile;
  delete card.keepKws;
  delete card.mask;
  delete card.gifted;
  for (const key of ["classLevel", "impending", "suspected", "earthbent", "saddledTurn", "pairedWith", "tributePaid"]) delete card[key];
  for (const key of ["face", "doors", "protector", "fallen", "prepared", "mustBlock"]) delete card[key];
  delete card.warped;
  delete card.playFrom;
  delete card.endFor;
  delete card.playAny;
  delete card.plotted;
  delete card.playCost;
  delete card.suspended;
  delete card.miracle;
  delete card.switched;
  delete card.renowned;
  delete card.monstrous;
  delete card.timed;
  delete card.layers;
  delete card.shaped;
  delete card.castZone;
  delete card.castAlt;
  delete card.needQueued;
  delete card.attackCount;
  delete card.lostKws;
  delete card.echoPaid;
  delete card.exileTurn;
  delete card.hitBy;
  delete card.hitTurn;
  for (const key of ["dealtTurn", "dealtEver", "blockedTurn", "hitFoeTurn", "slipsTurn"]) delete card[key];
  delete card.heldBy;
  delete card.heldFrom;
  delete card.lease;
  delete card.stolenFrom;
  delete card.tempProt;
  delete card.absorbTurn;
  card.kicked = false;
  card.kickCount = 0;
  delete card.tempBase;
  delete card.permBase;
  delete card.assimilated;
  delete card.assimilatedBy;
  delete card.vowTo;
  delete card.reboundBy;
  delete card.enterX;
  delete card.exiledWith;
  card.tempTriggers = [];
  card.owner = card.origOwner ?? card.owner;
  card.stolenUntilEot = false;
  card.chosenType = null;
  card.chosenColor = null;
  delete card.side;
  delete card.landFrom;
  delete card.drawnTurn;
  delete card.landPlayed;
  card.foretoldTurn = undefined;
  card.playUntil = undefined;
  card.playBy = undefined;
  if (card.copyBack) card.def = card.copyBack.def;
  delete card.copyBack;
  if (card.cloneOf) {
    card.def = card.cloneOf; // eine Kopie ist außerhalb des Schlachtfelds wieder die Karte selbst
    delete card.cloneOf;
  }
  delete card.freeCast;
  delete card.lent;
  delete card.playWith;
}

/** Zusätzliche Auslösungen, wenn ein betretendes Land der Grund ist (Ancient Greenwarden). */
const ENTER_EVENTS = ["landEnters", "permanentEnters", "creatureEnters", "etb"];
/** „Creatures entering don't cause abilities to trigger“ (Torpor Orb) */
const enterSilenced = (game, ownerId, subject, event) =>
  Boolean(subject) && typeof subject !== "string" && ENTER_EVENTS.includes(event) &&
  game.seats.some(seat => game.players[seat].battlefield.some(id => {
    const rule = defOf(game, game.cards[id]).rules?.enterSilence;
    if (!rule || (rule.opp && seat === ownerId)) return false;
    const { types } = defOf(game, subject);
    return !(rule.nonland && types.land) && (rule.types.length === 0 || rule.types.some(type => types[type]));
  }));
const landTriggerTimes = (game, ownerId, subject, event) => enterSilenced(game, ownerId, subject, event) ? 0 :
  1 + (subject && typeof subject !== "string" && ["landEnters", "permanentEnters", "creatureEnters", "etb"].includes(event) && defOf(game, subject).types.land
    ? game.players[ownerId].battlefield.filter(id => defOf(game, game.cards[id]).rules?.landTriggerDouble).length
    : 0) +
  (subject && typeof subject !== "string" && ["landEnters", "permanentEnters", "creatureEnters", "etb"].includes(event)
    ? game.players[ownerId].battlefield.filter(id => {
        const kinds = defOf(game, game.cards[id]).rules?.enterDouble; // Panharmonicon
        return kinds && (kinds.length === 0 || kinds.some(kind => defOf(game, subject).types[kind]));
      }).length
    : 0);

/** Womit lässt sich „If ~ would enter, sacrifice two untapped lands instead“ bezahlen? (Mox Diamond, Lotus Vale) */
function entryPriceOptions(game, card, rule) {
  const player = game.players[card.owner];
  if (rule.discard) return player.hand.filter(id => castFilterOk(defOf(game, game.cards[id]), rule.discard));
  return player.battlefield.filter(id => id !== card.id && (rule.spec.tapped !== false || !game.cards[id].tapped) && MECH.fits(game, id, rule.spec, card.owner, card));
}

/** Der Preis wurde nicht gezahlt: die Karte war nie im Spiel, es löst also nichts aus. */
function refuseEntry(game, card) {
  const holder = game.players[card.owner];
  holder.battlefield.splice(holder.battlefield.indexOf(card.id), 1);
  addLog(game, `${nameOf(game, card.id)} kommt nicht ins Spiel und geht in den Friedhof.`);
  resetCardState(card);
  game.players[card.origOwner ?? card.owner].graveyard.push(card.id);
}

function enterBattlefield(game, card, paid = false) {
  if (game.phase === "playing" && entryBarred(game, card, MECH)) {
    const holder = game.players[card.owner];
    holder.battlefield.splice(holder.battlefield.indexOf(card.id), 1);
    addLog(game, `${nameOf(game, card.id)} geht ins Exil, statt ins Spiel zu kommen.`);
    resetCardState(card);
    game.players[card.origOwner ?? card.owner].exile.push(card.id);
    return;
  }
  const price = !paid && game.phase === "playing" ? defOf(game, card).rules?.entryPrice : null;
  if (price) {
    if (entryPriceOptions(game, card, price).length < price.n) return refuseEntry(game, card);
    card.pendingClone = true;
    game.triggerQueue.push({ kind: "entry", entry: "price", cardId: card.id, controller: card.owner });
    return;
  }
  enterFace(game, card, MECH);
  refreshShapes(game); // verliehene „When ~ enters“-Fähigkeiten und Typen gelten schon beim Betreten
  // Aus wessen Friedhof kam die Karte (direkt oder daraus gewirkt)?
  card.enteredFromGy = card.castFromGy ?? game.seats.find(userId => game.gySnap?.[userId]?.includes(card.id)) ?? null;
  delete card.castFromGy;
  if (!card.landPlayed) card.landFrom = game.seats.some(userId => game.exSnap?.[userId]?.includes(card.id)) ? "exile" : null;
  card.sinceSeq = tick(game);
  const def = defOf(game, card);
  enteredFace(game, card, MECH);
  if (def.types.planeswalker && def.loyalty) card.counters.loyalty = counterAmount(game, card, "loyalty", def.loyalty);
  if (def.rules?.entersWithCounters) {
    const rule = def.rules.entersWithCounters;
    const n = rule.q ? evalQuantity(game, { controller: card.owner, source: card.id, targets: [] }, rule.q) : rule.n === "X" ? card.enterX ?? 0 : rule.n;
    if (n > 0) card.counters[rule.kind] = (card.counters[rule.kind] ?? 0) + counterAmount(game, card, rule.kind, n);
  }
  for (const rule of def.rules?.enterCountersIf ?? []) {
    // „If ~ was kicked, it enters with …“, Bloodthirst, „with a +1/+1 counter on it for each …“
    const ctx = { controller: card.owner, source: card.id, targets: [] };
    if (rule.cond && !evalCondition(game, ctx, rule.cond)) continue;
    const n = rule.n * (rule.x ? card.enterX ?? 0 : rule.q ? evalQuantity(game, ctx, rule.q) : 1);
    if (n > 0) card.counters[rule.kind] = (card.counters[rule.kind] ?? 0) + counterAmount(game, card, rule.kind, n);
  }
  if (gameUses(game, "enterBonus", rules => rules.enterBonus)) for (const id of game.players[card.owner].battlefield) {
    // „Each other creature you control enters with an additional +1/+1 counter on it“
    const source = game.cards[id];
    for (const rule of defOf(game, source).rules?.enterBonus ?? []) {
      const ctx = { controller: card.owner, source: id, targets: [] };
      if ((rule.other && id === card.id) || !subjectMatches(game, card, rule.spec, source) || (rule.cond && !evalCondition(game, ctx, rule.cond))) continue;
      const n = rule.n * (rule.q ? evalQuantity(game, ctx, rule.q) : 1);
      if (n > 0) card.counters[rule.kind] = (card.counters[rule.kind] ?? 0) + counterAmount(game, card, rule.kind, n);
    }
  }
  if (game.seats.some(userId => userId !== card.owner && game.players[userId].battlefield.some(id => {
    const kinds = defOf(game, game.cards[id]).rules?.oppEnterTapped;
    if (!Array.isArray(kinds)) return kinds && def.types.creature;
    return kinds.some(kind => kind === "permanent" || (kind === "nonbasic land" ? def.types.land && !def.types.basicLand : def.types[kind]));
  }))) card.tapped = true;
  if (gameUses(game, "entersUntapped", rules => rules.entersUntapped) && game.players[card.owner].battlefield.some(id => {
    const rule = defOf(game, game.cards[id]).rules?.entersUntapped;
    return rule && (rule === "permanent" || def.types[rule]);
  })) (game.freshUntapped ??= []).push(card.id); // schlägt jedes „enters tapped“, auch das eines Effekts
  if (def.rules?.entersTapped) card.tapped = true;
  else if (def.rules?.entersTappedUnless && !entryConditionMet(game, card, def.rules.entersTappedUnless)) card.tapped = true;
  else if (def.rules?.shock) game.triggerQueue.push({ kind: "entry", entry: "shock", cardId: card.id, controller: card.owner, life: def.rules.shock.life });
  else if (def.rules?.reveal) game.triggerQueue.push({ kind: "entry", entry: "reveal", cardId: card.id, controller: card.owner, types: def.rules.reveal.types });
  if (def.rules?.chooseSide) game.triggerQueue.push({ kind: "entry", entry: "chooseSide", cardId: card.id, controller: card.owner });
  if (def.rules?.chooseType) game.triggerQueue.push({ kind: "entry", entry: "chooseType", cardId: card.id, controller: card.owner });
  if (def.rules?.cloneOnEnter && game.phase === "playing") {
    card.pendingClone = true;
    game.triggerQueue.push({ kind: "entry", entry: "clone", cardId: card.id, controller: card.owner });
  }
  if (def.rules?.absorbCounters && game.phase === "playing") {
    card.pendingClone = true; // bis zur Wahl nicht an Widerstandskraft 0 sterben
    game.triggerQueue.push({ kind: "entry", entry: "absorbCounters", cardId: card.id, controller: card.owner });
  }
  if (def.rules?.devour && game.phase === "playing") {
    card.pendingClone = true;
    game.triggerQueue.push({ kind: "entry", entry: "devour", cardId: card.id, controller: card.owner });
  }
  if (def.rules?.chooseColor) game.triggerQueue.push({ kind: "entry", entry: "chooseColor", cardId: card.id, controller: card.owner, except: def.rules.chooseColor.except });
  if (game.phase === "playing") fireGlobal(game, "permanentEnters", card);
  if (def.types.creature) {
    for (const id of game.players[card.owner].battlefield) {
      const bonus = defOf(game, game.cards[id]).rules?.etbBonus;
      if (!bonus || id === card.id || (bonus.nontoken && card.token)) continue;
      if (bonus.chosen && !(game.cards[id].chosenType && hasSubtype(def, game.cards[id].chosenType))) continue;
      card.counters[bonus.kind] = (card.counters[bonus.kind] ?? 0) + 1;
    }
  }
  noteTurn(game, card.owner, "entered:permanent", ...(def.types.land ? [] : ["entered:nonland permanent"]), ...["artifact", "creature", "land", "enchantment", "planeswalker"].filter(type => def.types[type]).map(type => `entered:${type}`), ...(def.types.creature ? colorsOfDef(def).map(color => `entered:creature:${color}`) : []));
  if (game.phase === "playing") (game.turnLog[card.owner].came ??= []).push({ id: card.id, line: def.typeLine ?? "" }); // „entered … under your control this turn“
  fireTriggers(game, card, "etb");
  if (def.rules?.saga) addLore(game, card);
  if (def.types.land) fireGlobal(game, "landEnters", card);
  if (def.types.creature) fireGlobal(game, "creatureEnters", card);
  emit(game, "w:enters", { card, player: card.owner });
}

/** Ist die Bedingung von „enters tapped unless …“ erfüllt (dann kommt das Land ungetappt)? */
function entryConditionMet(game, card, condition) {
  const others = game.players[card.owner].battlefield.map(id => game.cards[id]).filter(other => other.id !== card.id);
  if (condition.kind === "cond") return evalCondition(game, { controller: card.owner, source: card.id, targets: [] }, condition.cond);
  if (condition.kind === "lands") {
    const count = others.filter(other => {
      const def = defOf(game, other);
      return def.types.land && (!condition.basic || def.types.basicLand);
    }).length;
    return condition.op === "gte" ? count >= condition.n : count <= condition.n;
  }
  if (condition.kind === "types") {
    return others.some(other => {
      const def = defOf(game, other);
      return def.types.land && condition.types.some(type => new RegExp(`\\b${type}\\b`, "i").test(def.typeLine));
    });
  }
  if (condition.kind === "others") return others.filter(other => hasSubtype(defOf(game, other), condition.type)).length >= condition.n;
  if (condition.kind === "oppCount") return alive(game).filter(id => id !== card.owner).length >= condition.n;
  if (condition.kind === "oppLands") {
    return game.seats.filter(id => id !== card.owner).reduce((sum, id) => sum + game.players[id].battlefield.filter(cardId => defOf(game, game.cards[cardId]).types.land).length, 0) >= condition.n;
  }
  if (condition.kind === "lowLife") return alive(game).some(id => game.players[id].life <= condition.n);
  if (condition.kind === "turn") return (game.players[card.owner].turnsTaken ?? 1) <= condition.n;
  if (condition.kind === "controls") {
    return others.some(other => {
      const def = defOf(game, other);
      if (condition.legendary && !def.types.legendary) return false;
      const word = condition.type;
      if (def.types[word] !== undefined) return def.types[word];
      return new RegExp(`\\b${word}\\b`, "i").test(def.typeLine);
    });
  }
  return true;
}

/** Manaoptionen einer Karte (bei „Thriving“-Ländern kommt die gewählte Farbe dazu). */
/** Von anderen Permanents verliehene Fähigkeiten: angehängte Ausrüstung/Auren und „<Gruppe> you control have "…"“. */
function grantedOf(game, card) {
  const out = { activated: [], mana: null };
  if (!onBattlefield(game, card.id)) return out;
  const addMana = units => {
    if (!units) return;
    out.mana = out.mana && out.mana.length === 1 && units.length === 1 ? [[...new Set([...out.mana[0], ...units[0]])]] : out.mana ?? units;
  };
  for (const userId of game.seats) {
    for (const id of game.players[userId].battlefield) {
      const source = game.cards[id];
      const rules = defOf(game, source).rules;
      if (!rules) continue;
      if (source.attachedTo === card.id) {
        out.activated.push(...(rules.attachActivated ?? []));
        addMana(rules.attachMana);
      }
      if (userId !== card.owner) continue;
      for (const grant of rules.grantedAbilities ?? []) {
        if (!subjectMatches(game, card, grant.spec, source)) continue;
        out.activated.push(...grant.activated);
        addMana(grant.mana);
      }
    }
  }
  return out;
}

const enteredThisTurn = (game, card) => card.sinceSeq > (game.players[game.turn.active]?.turnStartSeq ?? 0);
/** Kosten um andere Kosten verringern: farbige Symbole gegen passende, der Rest gegen beliebiges Mana (Regel 118.7). */
function lessCost(cost, minus) {
  const symbols = text => [...text.matchAll(/\{([^}]+)\}/g)].map(match => match[1]);
  const left = symbols(cost);
  let generic = 0;
  for (const symbol of symbols(minus)) {
    if (/^\d+$/.test(symbol)) generic += Number(symbol);
    else if (symbol !== "X") {
      const at = left.indexOf(symbol) !== -1 ? left.indexOf(symbol) : left.findIndex(other => symbol.split("/").some(color => /[WUBRGC]/.test(color) && other.split("/").includes(color)));
      if (at === -1) generic += 1;
      else left.splice(at, 1);
    }
  }
  return left.map(symbol => (/^\d+$/.test(symbol) ? String(Math.max(0, Number(symbol) - generic)) : symbol)).filter(symbol => symbol !== "0").map(symbol => `{${symbol}}`).join("");
}
/** „as though those creatures had haste“ (Thousand-Year Elixir): gilt nur für Fähigkeiten, nicht zum Angreifen. */
const tooFresh = (game, card) => isSick(game, card) && !(gameUses(game, "readyAbilities", rules => rules.readyAbilities) && game.players[card.owner].battlefield.some(id => defOf(game, game.cards[id]).rules?.readyAbilities));
const powerUpUsed = (card, ability) => Boolean((ability.powerUp || ability.onceEver) && card.poweredUp?.seq === card.sinceSeq && card.poweredUp.used.includes(ability.index));

/** Eigene und verliehene aktivierte Fähigkeiten (verliehene hinten angehängt, Index fortlaufend). */
/** Manakosten einer Fähigkeit; Equip kann günstiger sein (Puresteel Paladin, Helitrooper). Ohne Ziele: der günstigste Fall. */
function equipManaOf(game, userId, card, ability, targets = null) {
  let mana = ability.cost.mana ?? "";
  if (mana && ability.powerUp && enteredThisTurn(game, card)) mana = lessCost(mana, defOf(game, card).manaCost ?? "");
  const costed = () => {
    const cost = abilityCost(game, userId, card, ability, mana, targets, MECH);
    return cost && anyMana(game, userId) ? washMana(cost) : cost;
  };
  if (!mana || ability.effects[0]?.type !== "attach" || !hasSubtype(defOf(game, card), "equipment")) return costed();
  const mine = game.players[userId].battlefield;
  const artifacts = mine.filter(id => defOf(game, game.cards[id]).types.artifact).length;
  if (mine.some(id => artifacts >= (defOf(game, game.cards[id]).rules?.equipFree?.artifacts ?? Infinity))) return "";
  const less = Math.max(0, ...(targets ?? mine).map(id => (game.cards[id] ? defOf(game, game.cards[id]).rules?.equipDiscount ?? 0 : 0)));
  if (less > 0) mana = mana.replace(/\{(\d+)\}/, (_, n) => (Number(n) > less ? `{${Number(n) - less}}` : ""));
  return costed();
}
/** Cycling-Kosten nach allen Regeln (Fluctuator, Suppression Field). */
const cyclingCost = (game, userId, card, cost) => abilityCost(game, userId, card, { kind: "cycling", cost: {} }, cost, null, MECH);

/** Legt eine Karte verdeckt als 2/2-Kreatur unter die Kontrolle von `userId` (Manifest, Cloak). Die Karte ist schon aus ihrer Zone genommen. */
function enterFaceDown(game, id, userId, mask) {
  const card = game.cards[id];
  if (card.owner !== userId) {
    card.origOwner = card.origOwner ?? card.owner;
    card.owner = userId;
  }
  card.mask = mask;
  card.revealed = false;
  game.players[userId].battlefield.push(id);
  enterBattlefield(game, card);
  addLog(game, `${game.players[userId].name} legt eine Karte verdeckt als 2/2-Kreatur ins Spiel.`);
  return id;
}

/** Verdeckte Karte aufdecken: Zugaktion ohne Stapel; Marker, Schaden und Anlegungen bleiben. */
function turnFaceUp(game, card, { mega = false, x = 0 } = {}) {
  if (!["down", "manifest", "cloak"].includes(card.mask) || !onBattlefield(game, card.id)) return;
  delete card.mask;
  refreshShapes(game);
  if (mega) putCounters(game, card, "+1/+1", 1);
  const own = defOf(game, card).rules?.asTurnedUp;
  if (own) runEffects(game, own, { controller: card.owner, source: card.id, sourceName: nameOf(game, card.id), targets: [], unparsed: [], x });
  addLog(game, `${nameOf(game, card.id)} wird aufgedeckt.`);
  const before = new Set(game.triggerQueue);
  fireTriggers(game, card, "turnedUp");
  if (x) for (const item of game.triggerQueue) if (!before.has(item)) item.x = x;
  emit(game, "w:turnedUp", { card, player: card.owner });
}

function abilitiesOf(game, card) {
  const own = defOf(game, card).rules?.activated ?? [];
  const granted = grantedOf(game, card).activated;
  return granted.length === 0 ? own : [...own, ...granted.map((ability, i) => ({ ...ability, index: own.length + i, granted: true }))];
}

const ALL_COLORS = ["W", "U", "B", "R", "G"];

/** Farbidentität der eigenen Kommandanten (Manasymbole in Kosten und Text); ohne Kommandant `null`. */
function commanderIdentity(game, userId) {
  if (memo?.identity.has(userId)) return memo.identity.get(userId);
  const colors = freshIdentity(game, userId);
  memo?.identity.set(userId, colors);
  return colors;
}
function freshIdentity(game, userId) {
  const cards = Object.values(game.cards).filter(card => card.cmd && (card.origOwner ?? card.owner) === userId);
  if (cards.length === 0) return null;
  return ALL_COLORS.filter(color => cards.some(card => (defOf(game, card).identity ?? []).includes(color)));
}

/** Platzhalter einer Manafähigkeit („chosen“, „identity“ …) in Farben auflösen. */
function resolveManaOpts(game, card, opts) {
  const landColors = (userIds, basic = false) => {
    const colors = new Set();
    for (const userId of userIds) {
      for (const id of game.players[userId].battlefield) {
        const def = defOf(game, game.cards[id]);
        if (!def.types.land || (basic && !def.types.basicLand)) continue;
        const own = (def.rules?.manaAbilities ?? []).flatMap(ability => ability.scale?.opts ?? ability.alts?.flat(2) ?? []).filter(color => !["oppLands", "myLands", "myLandColors", "myBasics"].includes(color));
        for (const color of [...own, ...(def.mana ?? []).flat()].flatMap(color => (color.length > 1 ? resolveManaOpts(game, game.cards[id], [color]) : [color]))) colors.add(color);
      }
    }
    return [...colors];
  };
  return opts.flatMap(option => {
    if (option === "chosen") return card.chosenColor ? [card.chosenColor] : [];
    if (option === "identity") return commanderIdentity(game, card.owner) ?? ALL_COLORS;
    if (option === "oppLands") return landColors(alive(game).filter(id => id !== card.owner)).filter(color => color !== "C");
    if (option === "myLands") return landColors([card.owner]);
    if (option === "myLandColors") return landColors([card.owner]).filter(color => color !== "C");
    if (option === "myBasics") return landColors([card.owner], true).filter(color => color !== "C");
    if (option === "legendCreatures" || option === "legendPermanents") {
      const among = game.players[card.owner].battlefield.map(id => game.cards[id]).filter(other => {
        const types = defOf(game, other).types;
        return types.legendary && (option === "legendPermanents" || types.creature || types.planeswalker);
      });
      return ALL_COLORS.filter(color => among.some(other => colorsOfCard(game, other).includes(color)));
    }
    return [option];
  });
}

/** Darf beschränktes Mana hierfür ausgegeben werden? `purpose`: { def } (Zauber) oder { def, ability: true }. */
function spendAllowed(game, card, spend, purpose) {
  if (!spend) return true;
  if (!purpose) return false;
  const filter = purpose.ability ? spend.ability : spend.cast;
  if (!filter) return false;
  if (spend.costX && purpose.ability && !purpose.costX) return false;
  if (filter.equip) return Boolean(purpose.equip);
  if (filter.commander && !purpose.card?.cmd) return false;
  if (filter.from && (filter.from === "notHand" ? !purpose.zone || purpose.zone === "hand" : purpose.zone !== filter.from)) return false;
  if (filter.chosenType && !(card.chosenType && hasSubtype(purpose.def, card.chosenType))) return false;
  return castFilterOk(purpose.def, filter);
}

/**
 * Alle nutzbaren Manafähigkeiten einer Karte als Alternativen: [{ units, side }].
 * Fähigkeiten mit nur einer Einheit werden zu einer Einheit mit mehreren Farben zusammengefasst; `side` nennt Nebenwirkungen je Farbe.
 */
function manaAlternatives(game, card, purpose, { ignoreLimits = false } = {}) {
  const def = defOf(game, card);
  const list = [];
  const add = (units, ability = {}) => {
    const open = units.map(opts => [...new Set(resolveManaOpts(game, card, opts))]);
    if (open.length > 0 && open.every(opts => opts.length > 0)) list.push({ units: open, ability });
  };
  const abilities = def.rules?.manaAbilities ?? [];
  for (const ability of abilities) {
    if (!ignoreLimits && !spendAllowed(game, card, ability.spend, purpose)) continue;
    const ctx = { controller: card.owner, source: card.id, targets: [] };
    if (ability.cond && !evalCondition(game, ctx, ability.cond)) continue;
    if (ability.eachColor) {
      const colors = new Set(game.players[card.owner].battlefield.flatMap(id => colorsOfCard(game, game.cards[id])));
      add([...colors].map(color => [color]), ability);
    } else if (ability.scale) {
      const n = Math.min(40, evalQuantity(game, ctx, ability.scale.q));
      if (n <= 0) continue;
      if (ability.scale.same) for (const color of ability.scale.opts) add(Array(n).fill([color]), ability);
      else add(Array(n).fill(ability.scale.opts), ability);
    } else for (const units of ability.alts) add(units, ability);
  }
  if (abilities.length === 0 && def.mana && !(def.rules?.notes ?? []).some(note => /^\{T\}: Add/i.test(note) && /\b(for each|equal to|where X)\b/i.test(note))) {
    add(def.rules?.chooseColor && card.chosenColor ? def.mana.map(unit => (unit.includes(card.chosenColor) ? unit : [...unit, card.chosenColor])) : def.mana);
  } else if (def.types.land && abilities.length > 0) {
    // Länder mit Grundland-Typ haben deren Manafähigkeit zusätzlich
    for (const [type, color] of Object.entries({ plains: "W", island: "U", swamp: "B", mountain: "R", forest: "G" })) if (hasSubtype(def, type)) add([[color]]);
  }
  // „Lands you control have ‚{T}: Add one mana of any color.‘“ (Chromatic Lantern)
  if (def.types.land && game.players[card.owner].battlefield.some(id => defOf(game, game.cards[id]).rules?.landsAnyColor)) add([ALL_COLORS]);
  const granted = grantedOf(game, card).mana;
  if (granted) add(granted);

  // Wild Growth & Co.: die verzauberten Länder geben zusätzliches Mana, egal welche Fähigkeit benutzt wird
  if (def.types.land && list.length > 0) {
    for (const userId of game.seats) {
      for (const id of game.players[userId].battlefield) {
        const aura = game.cards[id];
        const extra = aura.attachedTo === card.id ? defOf(game, aura).rules?.landAuraMana : null;
        if (!extra) continue;
        const units = extra.map(opts => resolveManaOpts(game, aura, opts)).filter(opts => opts.length > 0);
        for (const entry of list) entry.units = [...entry.units, ...units];
      }
    }
  }
  applyManaBonus(game, card, list);
  const single = list.filter(entry => entry.units.length === 1);
  const alts = list.filter(entry => entry.units.length > 1).map(entry => ({ units: entry.units, side: sideOf(entry, entry.units.flat()) }));
  if (single.length > 0) {
    const side = {};
    const colors = [];
    for (const entry of single) {
      for (const color of entry.units[0]) {
        const cost = sideOf(entry, [color])?.[color] ?? {};
        if (!colors.includes(color)) {
          colors.push(color);
          side[color] = cost;
        } else if (sideWeight(cost) < sideWeight(side[color])) side[color] = cost;
      }
    }
    alts.push({ units: [colors], side });
  }
  return alts.sort((a, b) => b.units.length - a.units.length);
}
/** „Whenever you tap a Swamp for mana, add an additional {B}“, „… it produces three times as much of that mana instead“. */
function applyManaBonus(game, card, list) {
  const tides = (game.turn.tides ?? []).filter(mod => subjectMatches(game, card, mod.spec, card));
  if (list.length === 0 || (tides.length === 0 && !gameUses(game, "manaBonus", rules => rules.manaBonus))) return;
  const mods = game.seats.flatMap(userId => game.players[userId].battlefield.flatMap(id => {
    const source = game.cards[id];
    return (defOf(game, source).rules?.manaBonus ?? []).flatMap(mod => (!mod.chosen ? [mod] : source.chosenColor ? [{ ...mod, units: [source.chosenColor], onlyFor: source.chosenColor }] : [])).filter(mod => (mod.all || userId === card.owner) && subjectMatches(game, card, mod.spec, source));
  }));
  mods.push(...tides); // „Until end of turn, whenever a player taps an Island for mana …“
  if (mods.length === 0) return;
  if (mods.some(mod => mod.mult || mod.same || mod.onlyFor)) {
    // Das zusätzliche Mana hängt von der Farbe ab: freie Farbwahl in einzelne Möglichkeiten zerlegen
    list.splice(0, list.length, ...list.flatMap(entry => {
      const flexible = entry.units.filter(unit => unit.length > 1);
      return flexible.length === 0 ? [entry] : [...new Set(flexible.flat())].filter(color => flexible.every(unit => unit.includes(color))).map(color => ({ ...entry, units: entry.units.map(unit => (unit.length > 1 ? [color] : unit)) }));
    }));
  }
  // erst vervielfachen (Ersetzung), dann zusätzliches Mana (Auslöser)
  for (const mod of [...mods.filter(item => item.mult), ...mods.filter(item => !item.mult)]) {
    for (const entry of list) {
      if (mod.onlyFor && !entry.units.some(unit => unit.includes(mod.onlyFor))) continue;
      if (mod.mult) entry.units = Array.from({ length: mod.mult }, () => entry.units).flat();
      else entry.units = [...entry.units, ...(mod.same ? [[...new Set((entry.produced ??= entry.units).flat())]] : mod.units.map(color => [color]))];
    }
  }
}
const sideOf = ({ ability }, colors) => (ability.damage || ability.freeze || ability.gain || ability.rider || ability.after ? Object.fromEntries(colors.map(color => [color, { ...(ability.after ? { after: ability.after } : {}), damage: ability.damage ?? 0, freeze: Boolean(ability.freeze), gain: ability.gain ?? 0, ...(ability.rider ? { rider: ability.rider } : {}) }])) : undefined);

/** Ergiebigste Manafähigkeit einer Karte (für Anzeige und Prüfungen), sonst `null`. */
function effectiveMana(game, card) {
  const alts = manaAlternatives(game, card, null, { ignoreLimits: true });
  if (alts.length === 0) return null;
  const colors = [...new Set(alts.flatMap(alt => alt.units.flat()))];
  return alts.length > 1 ? [colors] : alts[0].units;
}

/** Quellen tappen und die Nebenwirkungen ihrer Manafähigkeiten ausführen („~ deals 1 damage to you“ …). */
function tapSources(game, plan) {
  for (const id of plan.tap) {
    if (takeLocked(game, id)) continue; // zweckgebundenes Mana aus einer Fähigkeit
    const card = game.cards[id];
    tapCard(game, card);
    emit(game, "w:mana", { card, player: card.owner });
    const side = plan.side?.[id];
    if (!side) continue;
    if (side.freeze) card.frozen = true;
    if (side.after) runEffects(game, side.after, { controller: card.owner, source: id, sourceName: nameOf(game, id), targets: [] });
    if (side.damage) dealDamage(game, card, card.owner, side.damage);
    if (side.gain) {
      const amount = lifeGainAmount(game, card.owner, side.gain);
      game.players[card.owner].life += amount;
      noteLifeGain(game, card.owner, amount);
    }
  }
}

/** Bucht eine Zahlung im Manapool. Ausgegebenes Mana kann nicht mehr durch Zurücktappen zurückgenommen werden. */
function settlePool(player, plan) {
  for (const color of Object.keys(plan.poolUsed)) {
    player.pool[color] -= plan.poolUsed[color];
    noteManaSpent(player, color, plan.poolUsed[color]);
  }
  for (const color of Object.keys(plan.poolAdd)) player.pool[color] += plan.poolAdd[color];
}

/**
 * Von Hand getappte Manaquellen lassen sich zurücktappen, solange ihr Mana noch im Pool liegt. `credit` zählt je Farbe, wie viel
 * davon übrig ist: Mana aus anderen Quellen (z. B. Dark Ritual) darf ein Land nicht wieder enttappen.
 */
function noteManaSpent(player, color, n) {
  if (player.manaTaps && n > 0) player.manaTaps.credit[color] = Math.max(0, (player.manaTaps.credit[color] ?? 0) - n);
}

/**
 * Vorteile des ausgegebenen Manas für diesen Zauber („that spell can't be countered“, „scry 1“). Von Hand getapptes Mana trägt den
 * Vorteil im Pool weiter (`player.manaRiders`); er gilt, sobald ein Zauber Mana dieser Farbe aus dem Pool verbraucht.
 */
function noteRiders(game, userId, plan, item, def) {
  const player = game.players[userId];
  const riders = plan.tap.map(id => plan.side?.[id]?.rider).filter(Boolean);
  for (const [color, n] of Object.entries(plan.poolUsed)) {
    for (let i = 0; i < n; i += 1) {
      const at = (player.manaRiders ?? []).findIndex(entry => entry.color === color);
      if (at !== -1) riders.push(player.manaRiders.splice(at, 1)[0].rider);
    }
  }
  for (const rider of riders) {
    if (rider.sure) item.sure = true;
    riderBonus(game, userId, rider, item, def);
    if (rider.kinScry && def.types.creature && sharesCommanderType(game, userId, def)) {
      game.triggerQueue.push({ controller: userId, source: null, sourceName: "Path of Ancestry", trigger: { event: "cast", text: "Scry", effects: [{ type: "scry", n: rider.kinScry }], specs: [], unparsed: [], summary: `Scry ${rider.kinScry}.` } });
    }
  }
}

/** „If that mana is spent on a creature spell, it gains haste“, „When you spend this mana to cast …, draw a card“ */
function riderBonus(game, userId, rider, item, def) {
  const card = game.cards[item.cardId];
  if (rider.commander ? !card?.cmd : rider.mv ? (rider.mv[1] === "greater" ? (def.manaValue ?? 0) < rider.mv[0] : (def.manaValue ?? 0) > rider.mv[0]) : !rider.filter || !castFilterOk(def, rider.filter)) return;
  if (rider.color && !colorsOfDef(def).includes(rider.color)) return;
  const casts = () => game.players[userId].cmdCasts?.[item.cardId] ?? 0;
  if (rider.haste) item.riderHaste = true;
  if (rider.sureFor) item.sure = true;
  if (rider.counters) item.riderCounters = (item.riderCounters ?? 0) + (rider.counters === "casts" ? casts() : rider.counters);
  if (!rider.effects) return;
  const effects = rider.effects.map(effect => (effect.n === "casts" ? { ...effect, n: casts() } : effect));
  game.triggerQueue.push({ controller: userId, source: item.cardId, sourceName: def.name, subjectCard: item.cardId, trigger: { event: "cast", text: "Ausgegebenes Mana", effects, specs: [], unparsed: [], summary: effects.map(describeEffect).join(" ") } });
}

function sharesCommanderType(game, userId, def) {
  const commanders = Object.values(game.cards).filter(card => card.cmd && (card.origOwner ?? card.owner) === userId).map(card => defOf(game, card));
  return commanders.some(other => other.types.creature && ((def.rules?.changeling && (other.rules?.changeling || subtypesOf(other).length > 0)) || subtypesOf(other).some(word => hasSubtype(def, word)) || (other.rules?.changeling && subtypesOf(def).length > 0)));
}

function countColors(colors) {
  const need = {};
  for (const color of colors) need[color] = (need[color] ?? 0) + 1;
  return need;
}

/** Quellen, die dieser Spieler gerade zurücktappen kann (älteste zuerst). */
function undoableTaps(game, player) {
  const { entries = [], credit = {} } = player.manaTaps ?? {}; // `riders` s. noteRiders
  return entries.filter(entry => {
    if (!player.battlefield.includes(entry.id) || !game.cards[entry.id].tapped) return false;
    return Object.entries(countColors(entry.colors)).every(([color, n]) => Math.min(credit[color] ?? 0, player.pool[color] ?? 0) >= n);
  });
}

function untapManaAction(game, userId, action) {
  const player = game.players[userId];
  const undo = entry => {
    game.cards[entry.id].tapped = false;
    for (const color of entry.colors) {
      player.pool[color] -= 1;
      player.manaTaps.credit[color] -= 1;
    }
    player.manaTaps.entries = player.manaTaps.entries.filter(other => other !== entry);
    if (player.manaRiders) player.manaRiders = player.manaRiders.filter(rider => rider.id !== entry.id);
  };
  if (action.all === true) {
    let last = undoableTaps(game, player).at(-1);
    if (!last) return fail("Es gibt kein ungenutztes Mana zum Zurücktappen.");
    while (last) {
      undo(last);
      last = undoableTaps(game, player).at(-1);
    }
    return ok();
  }
  const entry = undoableTaps(game, player).find(item => item.id === action.id);
  if (!entry) return fail("Das Mana dieser Karte ist schon ausgegeben oder sie wurde nicht von Hand getappt.");
  undo(entry);
  return ok();
}

/** Zwischenzeitlich enttappte oder verschwundene Quellen vergessen: Danach gehört ihr Zustand nicht mehr zum alten Mana. */
function pruneManaTaps(game) {
  for (const player of Object.values(game.players)) {
    if (!player.manaTaps) continue;
    player.manaTaps.entries = player.manaTaps.entries.filter(entry => player.battlefield.includes(entry.id) && game.cards[entry.id].tapped);
  }
}

function manaSources(game, userId, purpose = null) {
  const sources = lockedSources(game, userId, purpose, entry => spendAllowed(game, game.cards[entry.source] ?? {}, entry.spend, purpose));
  for (const id of game.players[userId].battlefield) {
    const card = game.cards[id];
    const def = defOf(game, card);
    if (card.tapped || card.faceDown || tooFresh(game, card) || abilityLocked(game, userId, def) || cannotActivate(game, card, true) || manaTaxed(game, card, MECH)) continue;
    const alts = manaAlternatives(game, card, purpose);
    if (alts.length === 0) continue;
    const cond = def.rules?.manaCond;
    if (cond) {
      const mine = game.players[userId].battlefield.map(cardId => game.cards[cardId]);
      const ok = cond.type === "artifact" ? mine.some(c => defOf(game, c).types.artifact) : mine.some(c => defOf(game, c).types.creature && powerOf(game, c) >= 4);
      if (!ok) continue;
    }
    sources.push({ id, units: alts[0].units, alts });
  }
  return sources;
}

/** Was schon als Zusatzkosten getappt oder (als Treasure) geopfert wird, kann nicht zugleich Mana geben. */
function freeSources(game, sources, picks) {
  const taken = new Set((picks ?? []).flatMap(({ item, ids }) => ids.filter(id => item.kind === "tap" || (game.cards[id]?.token && defOf(game, game.cards[id]).rules?.sacMana))));
  return taken.size > 0 ? sources.filter(source => !taken.has(source.id)) : sources;
}

/** Hat der Spieler beim Wirken bestimmte Länder gewählt (`action.tap`), zahlen nur diese; sonst sucht das Spiel selbst die beste Zahlung. */
function chosenSources(sources, action) {
  if (!Array.isArray(action?.tap) || action.tap.length === 0 || action.tap.length > 60) return sources;
  const wanted = new Set(action.tap.filter(id => typeof id === "string"));
  return sources.filter(source => wanted.has(source.id) || source.id.startsWith("m"));
}

/** Kommandanten verlassen Spielzonen: Der Besitzer darf sie in die Kommandozone zurücklegen. */
function offerCommanderReturn(game, card, to) {
  if (!card?.cmd || to === "command" || to === "battlefield" || to === "stack") return;
  const prompts = game.players[card.owner].prompts;
  if (!prompts.some(prompt => prompt.id === card.id)) prompts.push({ type: "commander", id: card.id });
}

/** Karte stirbt oder wird neutralisiert → Friedhof (Spielsteine verschwinden). */
/** Karten, die „bis diese Karte das Spiel verlässt“ im Exil lagen, kommen zurück aufs Schlachtfeld (Oblivion Ring). */
function releaseExiled(game, card) {
  const ids = card.exiledIds ?? [];
  card.exiledIds = [];
  for (const id of ids) returnFromExile(game, id, `${nameOf(game, card.id)} hat das Spiel verlassen`);
}

/** Eine zeitweise exilierte Karte kehrt unter der Kontrolle ihres Besitzers zurück. */
function returnFromExile(game, id, reason) {
  const back = game.cards[id];
  if (!back) return;
  const owner = game.players[back.origOwner ?? back.owner];
  // „You may cast that card for as long as it remains exiled“ (Hostage Taker): Sie liegt so lange im Exil des Leihenden
  const zone = back.lent && game.players[back.owner] ? game.players[back.owner].exile : owner.exile;
  const index = zone.indexOf(id);
  if (index === -1 || owner.eliminated) return;
  zone.splice(index, 1);
  delete back.lent;
  delete back.playBy;
  back.playUntil = undefined;
  owner.battlefield.push(id);
  back.owner = owner === game.players[back.owner] ? back.owner : back.origOwner ?? back.owner;
  enterBattlefield(game, back);
  addLog(game, `${nameOf(game, id)} kehrt aus dem Exil aufs Schlachtfeld zurück (${reason}).`);
}

/** Neuer Monarch; Karten im Exil „until an opponent becomes the monarch“ kehren dabei zurück. */
function setMonarch(game, userId) {
  if (game.monarch === userId) return;
  game.monarch = userId;
  const due = (game.monarchHeld ?? []).filter(entry => entry.controller !== userId);
  game.monarchHeld = (game.monarchHeld ?? []).filter(entry => entry.controller === userId);
  for (const entry of due) returnFromExile(game, entry.id, "ein Gegner ist Monarch");
}

/**
 * Leiht einem Spieler eine Karte, damit er sie in diesem Zug wirken kann (sie liegt so lange in seinem Exil).
 * `home`: wohin sie beim Besitzer zurückgeht, wenn sie bis zum Zugende nicht gewirkt wurde.
 */
function lendCard(game, id, userId, home) {
  const card = game.cards[id];
  if (!card || !pullCard(game, id)) return;
  card.origOwner = card.origOwner ?? card.owner;
  card.owner = userId;
  card.lent = home;
  game.players[userId].exile.push(id);
}

/** Zugende: nicht gewirkte Leihkarten gehen an ihren Besitzer zurück. */
function returnLent(game) {
  for (const card of Object.values(game.cards)) {
    if (!card.lent || (card.playUntil ?? -1) > game.turn.number) continue; // „until the end of your next turn“
    const { lent } = card;
    delete card.lent;
    const holder = game.players[card.owner];
    const index = holder.exile.indexOf(card.id);
    if (index === -1) continue; // wurde gewirkt
    holder.exile.splice(index, 1);
    resetCardState(card);
    const owner = game.players[card.owner];
    if (lent === "bottom") owner.library.unshift(card.id);
    else owner[lent].push(card.id);
  }
}

/** Zusammengesetzte Definition einer mutierten Kreatur: Eigenschaften der obersten Karte, Fähigkeiten aller Karten. */
function mergedDef(game, parts) {
  const defs = parts.map(part => game.xdefs[part.def] ?? game.defs[part.def]);
  const top = defs[0];
  const rules = { ...top.rules, triggers: [], activated: [], statics: [], notes: [], selfGrants: [], tiers: [] };
  for (const item of defs) {
    rules.triggers.push(...(item.rules?.triggers ?? []));
    rules.statics.push(...(item.rules?.statics ?? []));
    rules.notes.push(...(item.rules?.notes ?? []));
    rules.selfGrants.push(...(item.rules?.selfGrants ?? []));
    rules.activated.push(...(item.rules?.activated ?? []));
  }
  rules.activated = rules.activated.map((ability, index) => ({ ...ability, index }));
  return { ...top, rules, keywords: [...new Set(defs.flatMap(item => item.keywords ?? []))] };
}

/** Mutate: Die zaubernde Karte wird über oder unter die Kreatur gelegt, beide sind eine Kreatur. */
function mutateInto(game, spellCard, host, over) {
  const hostParts = host.mutStack ?? [{ id: host.id, def: host.def }];
  const parts = over ? [{ id: spellCard.id, def: spellCard.def }, ...hostParts] : [...hostParts, { id: spellCard.id, def: spellCard.def }];
  const key = `mut:${host.id}`;
  host.mutStack = parts;
  game.xdefs[key] = mergedDef(game, parts);
  host.def = key;
  addLog(game, `${nameOf(game, spellCard.id)} mutiert ${over ? "über" : "unter"} die Kreatur und bildet ${game.xdefs[key].name}.`);
  fireTriggers(game, host, "mutates");
}

/** Verlässt eine mutierte Kreatur das Spielfeld, wird sie in ihre Einzelkarten zerlegt. Gibt die übrigen Karten zurück. */
function splitMutated(game, card) {
  if (!card.mutStack) return [];
  const own = card.mutStack.find(part => part.id === card.id);
  const others = card.mutStack.filter(part => part.id !== card.id).map(part => part.id);
  delete game.xdefs[`mut:${card.id}`];
  if (own) card.def = own.def;
  card.mutStack = undefined;
  return others;
}

function placeParts(game, ids, zone) {
  for (const id of ids) {
    const part = game.cards[id];
    if (!part) continue;
    resetCardState(part);
    game.players[part.origOwner ?? part.owner][zone].push(id);
  }
}

/** Eigene Kreaturen, auf die ein Mutate-Zauber zielen darf (keine Menschen). */
const mutateTargets = (game, userId) => game.players[userId].battlefield.filter(id => {
  const def = defOf(game, game.cards[id]);
  return def.types.creature && !hasSubtype(def, "Human") && (game.cards[id].origOwner ?? game.cards[id].owner) === userId;
});

/** „Whenever you sacrifice a <Typ>“: vor dem Opfern melden (die Karte ist dann noch bekannt). */
function noteSacrifice(game, card) {
  if (game.phase === "playing" && card) fireGlobal(game, "youSacrifice", card);
  if (card) {
    const def = defOf(game, card);
    noteTurn(game, card.owner, "sacrificed", ...["artifact", "creature", "land", "enchantment"].filter(type => def.types[type]).map(type => `sacrificed:${type}`), ...["food", "clue", "treasure", "blood"].filter(type => hasSubtype(def, type)).map(type => `sacrificed:${type}`));
  }
  if (card) emit(game, "w:sacrifice", { card, player: card.owner });
  if (game.phase === "playing" && card?.token) for (const event of ["tokenSacrificed", "tokenEither"]) fireGlobal(game, event, card);
}

/** „Whenever you discard (or cycle) a card“: ein Auslöser je abgeworfener Karte. */
function fireDiscards(game, ids, by = null) {
  if (game.phase !== "playing") return;
  // Wilt-Leaf Liege: Ein Gegner lässt dich die Karte abwerfen – sie kommt stattdessen ins Spiel
  for (const id of ids) {
    const card = game.cards[id];
    const owner = card ? game.players[card.owner] : null;
    if (!by || !owner || by === card.owner || !owner.graveyard.includes(id) || !(defOf(game, card).rules?.replace ?? []).some(rule => rule.on === "discardSelf")) continue;
    owner.graveyard.splice(owner.graveyard.indexOf(id), 1);
    owner.battlefield.push(id);
    addLog(game, `${nameOf(game, id)} kommt ins Spiel, statt abgeworfen zu werden.`);
    enterBattlefield(game, card);
  }
  // Madness: die abgeworfene Karte geht ins Exil; ihr Besitzer darf sie für die Madness-Kosten wirken
  for (const id of ids) {
    const card = game.cards[id];
    const madness = card ? defOf(game, card).rules?.madness : null;
    const owner = card ? game.players[card.owner] : null;
    if (!madness || !owner || !owner.graveyard.includes(id) || (defOf(game, card).rules?.spell?.specs?.length ?? 0) > 0) continue;
    owner.graveyard.splice(owner.graveyard.indexOf(id), 1);
    owner.exile.push(id);
    game.triggerQueue.push({ kind: "madness", cardId: id, controller: card.owner });
    addLog(game, `${nameOf(game, id)} wird mit Madness abgeworfen (Exil).`);
  }
  for (const id of ids) {
    if (!game.cards[id]) continue;
    noteTurn(game, game.cards[id].owner, "discarded");
    game.cards[id].discardTurn = game.turn.number;
    fireGlobal(game, "youDiscard", game.cards[id]);
    emit(game, "w:discard", { card: game.cards[id], player: game.cards[id].owner, by, amount: 1 }, [id]);
  }
}

/** Lebenspunkte um einen Betrag ändern, samt Auslösern („life total becomes …“ zählt als Gewinn oder Verlust). */
function shiftLife(game, id, by, name) {
  const delta = lifeGainAmount(game, id, by);
  if (delta === 0) return;
  game.players[id].life += delta;
  if (delta > 0) {
    noteLifeGain(game, id, delta);
    game.lastLifeGain = delta;
    fireGlobal(game, "youGainLife", id);
  }
  pushFx(game, { type: delta >= 0 ? "heal" : "damage", player: id, amount: Math.abs(delta) });
  addLog(game, `${game.players[id].name}: Leben ${delta > 0 ? "+" : ""}${delta} (jetzt ${game.players[id].life}, ${name}).`);
}

/** „End the turn“: Stapel ins Exil, Kampf vorbei, gleich zum Aufräumen (ohne Auslöser des Endsegments). */
function endTurnNow(game, cardId) {
  delete game.endTurnNow;
  for (const id of [...game.stack.filter(item => item.kind === "spell" && !item.copy).map(item => item.cardId), cardId].filter(Boolean)) {
    const owner = game.players[game.cards[id]?.origOwner ?? game.cards[id]?.owner];
    if (!owner || onBattlefield(game, id)) continue;
    if (owner.graveyard.includes(id)) owner.graveyard.splice(owner.graveyard.indexOf(id), 1);
    if (!owner.exile.includes(id)) owner.exile.push(id);
  }
  game.stack = [];
  game.triggerQueue = [];
  game.combat = null;
  game.turn.phase = "end";
  game.turn.ended = true;
  addLog(game, "Der Zug wird beendet.");
}

const LAST_WORDS = ["decayed", "flying", "trample", "haste", "menace", "deathtouch", "lifelink", "vigilance", "undying", "persist"];
/** Zuletzt bekannte Stärke und Widerstandskraft („When ~ dies, … equal to its power“). */
function noteStats(game, card) {
  card.lastKws = defOf(game, card).types.creature ? LAST_WORDS.filter(word => hasKeyword(game, card, word)) : [];
  if (defOf(game, card).types.creature) card.lastStats = { power: powerOf(game, card), toughness: toughnessOf(game, card), ...(game.combat?.attackers?.some(entry => entry.id === card.id) ? { attacking: true } : {}) };
  else delete card.lastStats;
}
function toGraveyard(game, card, from = "battlefield") {
  if (defOf(game, card).rules?.exileInstead) return leaveTo(game, card, "exile");
  // Finality-Marke: statt in den Friedhof ins Exil
  if (from === "battlefield" && (card.counters?.finality ?? 0) > 0 && onBattlefield(game, card.id)) {
    addLog(game, `${nameOf(game, card.id)} wird wegen der Finality-Marke ins Exil geschickt.`);
    leaveTo(game, card, "exile");
    return;
  }
  if (from === "battlefield" && card.exileTurn === game.turn.number && onBattlefield(game, card.id)) {
    addLog(game, `${nameOf(game, card.id)} wird ins Exil geschickt, statt zu sterben.`);
    leaveTo(game, card, "exile");
    return;
  }
  const instead = from === "battlefield" ? replaceDeath(game, card, MECH) : null;
  if (instead) {
    addLog(game, `${nameOf(game, card.id)} ${instead.to === "library" ? "wird in die Bibliothek gemischt" : "geht ins Exil"}, statt in den Friedhof zu gehen.`);
    const home = game.players[card.origOwner ?? card.owner];
    leaveTo(game, card, instead.to);
    if (instead.to === "library") shuffle(home.library);
    return;
  }
  const holder = game.players[card.owner]; // Kontrolleur (liegt dort auf dem Feld)
  const owner = game.players[card.origOwner ?? card.owner]; // Besitzer (dort landet die Karte)
  if (from === "battlefield") {
    noteEarthbent(game, card);
    releaseExiled(game, card);
    noteStats(game, card);
    noteTurn(game, card.owner, "left", ...(defOf(game, card).types.land ? [] : ["left:nonland"]), ...(defOf(game, card).types.creature ? ["creatureDied", "left:creature", ...(card.token ? [] : ["diedNontoken"])] : []));
    for (const other of Object.values(game.cards)) {
      if (other.attachedTo !== card.id || !onBattlefield(game, other.id)) continue;
      for (const trigger of defOf(game, other).rules?.triggers ?? []) {
        if (trigger.event === "equippedDies") game.triggerQueue.push({ controller: other.owner, source: other.id, sourceName: defOf(game, other).name, trigger });
      }
    }
    fireTriggers(game, card, "dies");
    fireTriggers(game, card, "leaves");
    emit(game, "w:leaves", { card, player: card.owner, counters: { ...card.counters }, zone: "graveyard" });
    if (defOf(game, card).types.creature) game.creatureDeaths = { turn: game.turn.number, n: (game.creatureDeaths?.turn === game.turn.number ? game.creatureDeaths.n : 0) + 1, real: (game.creatureDeaths?.turn === game.turn.number ? game.creatureDeaths.real ?? 0 : 0) + (card.token ? 0 : 1) };
    if (defOf(game, card).types.creature) fireGlobal(game, "creatureDies", card);
    if (game.phase === "playing") {
      fireGlobal(game, "permanentDies", card);
      fireGlobal(game, "permanentLeaves", card);
    }
    card.lastAttachments = Object.values(game.cards).filter(other => other.attachedTo === card.id && onBattlefield(game, other.id)).map(other => other.id);
  }
  card.gyOrigin = from;
  const parts = from === "battlefield" ? splitMutated(game, card) : [];
  for (const zone of ZONES) {
    const index = holder[zone].indexOf(card.id);
    if (index !== -1) holder[zone].splice(index, 1);
  }
  if (card.token) {
    delete game.cards[card.id];
    placeParts(game, parts, "graveyard");
    return;
  }
  placeParts(game, parts, "graveyard");
  card.lastCounters = { ...card.counters };
  if (from === "battlefield") card.diedTurn = game.turn.number; // „put there from the battlefield this turn“
  resetCardState(card);
  owner.graveyard.push(card.id);
  if (from === "battlefield") offerCommanderReturn(game, card, "graveyard");
}

// ---------------------------------------------------------------------------
// Spielende, Ausscheiden
// ---------------------------------------------------------------------------

function finishGame(game, now, aborted = false) {
  const survivors = alive(game);
  game.phase = "ended";
  game.endedAt = now;
  game.priority = null;
  game.winner = !aborted && survivors.length === 1 ? survivors[0] : null;
  game.summary = {
    aborted,
    winner: game.winner,
    turns: game.turn.number,
    startedAt: game.startedAt,
    endedAt: now,
    format: game.format,
    players: game.seats.map(userId => ({
      userId,
      name: game.players[userId].name,
      deckName: game.players[userId].deckName ?? "",
      eliminated: game.players[userId].eliminated,
      life: game.players[userId].life
    }))
  };
  if (aborted) addLog(game, "Das Spiel wurde abgebrochen.");
  else if (game.winner) addLog(game, `${game.players[game.winner].name} gewinnt das Spiel.`);
  else addLog(game, "Das Spiel ist beendet (Unentschieden).");
}

function eliminate(game, userId, reason, now, random = Math.random) {
  const player = game.players[userId];
  if (player.eliminated || game.phase === "ended") return;
  player.eliminated = reason;
  player.pool = emptyPool();
  delete player.manaTaps;
  addLog(game, `${player.name} scheidet aus (${reason}).`);
  if (alive(game).length <= 1) {
    finishGame(game, now);
    return;
  }
  if (game.phase !== "playing") return;
  // Zauber des ausgeschiedenen Spielers verschwinden, Kampf mit ihm wird beendet.
  game.stack = game.stack.filter(item => {
    if (item.controller !== userId) return true;
    if (item.cardId && game.cards[item.cardId]) toGraveyard(game, game.cards[item.cardId], "stack");
    return false;
  });
  if (game.combat) {
    const involved = game.combat.attackers.some(a => attackTargetOwner(game, a.target) === userId || game.cards[a.id]?.owner === userId);
    if (involved && game.turn.active === userId) game.combat = null;
    else if (involved) {
      game.combat.attackers = game.combat.attackers.filter(a => attackTargetOwner(game, a.target) !== userId && game.cards[a.id]?.owner !== userId);
      game.combat.blocks = game.combat.blocks.filter(b => game.cards[b.blocker]?.owner !== userId);
    }
  }
  if (game.pendingDiscard?.userId === userId) game.pendingDiscard = null;
  if (game.manual?.userId === userId) game.manual = null;
  if (game.choice?.userId === userId) {
    // Offene Auswahl verfällt; Wirkungen eines Mitspielers laufen ohne sie weiter
    const { queue, ctx } = game.choice;
    game.choice = null;
    if (queue?.length > 0 && ctx && !game.players[ctx.controller]?.eliminated) runEffects(game, queue, ctx);
  }
  if (game.turn.active === userId) {
    const next = orderFrom(game, userId)[0];
    game.combat = null;
    game.turn.number += 1;
    startTurn(game, next);
  } else {
    if (game.combat?.phaseWaiting) settleCombatWaiting(game);
    settle(game, random);
  }
}

function commanderCount(game, ownerId) {
  return Object.values(game.cards).filter(card => card.cmd && (card.origOwner ?? card.owner) === ownerId).length;
}

function checkElimination(game, userId, now) {
  const player = game.players[userId];
  if (player.eliminated) return;
  if (cantLose(game, userId, MECH)) {
    delete player.drewEmpty;
    delete player.mustLose;
    return;
  }
  if (player.life <= 0) eliminate(game, userId, "0 Lebenspunkte", now);
  else if (player.poison >= 10) eliminate(game, userId, "10 Giftmarken", now);
  else if (player.mustLose) eliminate(game, userId, `${player.mustLose}${player.mustLose.endsWith(":") ? " verloren" : " nicht bezahlt"}`, now);
  else if (player.drewEmpty) eliminate(game, userId, "Karte aus leerer Bibliothek gezogen", now);
  else if (Object.values(player.cmdDamageCards ?? {}).some(value => value >= 21)) eliminate(game, userId, "21 Kommandantenschaden", now);
  else if (
    Object.entries(player.cmdDamage).some(([owner, value]) => value >= 21 && commanderCount(game, owner) <= 1)
  ) eliminate(game, userId, "21 Kommandantenschaden", now);
}

// ---------------------------------------------------------------------------
// Zugstruktur, Priorität, Stapel
// ---------------------------------------------------------------------------

function clearPools(game) {
  for (const userId of game.seats) {
    const player = game.players[userId];
    const kept = emptyPool();
    // „you don't lose this mana as steps and phases end“: höchstens so viel, wie davon noch übrig ist
    for (const color of Object.keys(player.sticky ?? {})) kept[color] = Math.min(player.pool?.[color] ?? 0, player.sticky[color]);
    if (player.combatMana) {
      // Feuerbändigen: Das Mana bleibt bis zum Ende des Kampfes
      if (["attackers", "blockers", "damage"].includes(game.turn?.phase)) kept.R = Math.max(kept.R, Math.min(player.pool?.R ?? 0, player.combatMana));
      else delete player.combatMana;
    }
    if (player.sticky) player.sticky = { ...kept };
    for (const color of keptMana(game, userId, MECH)) kept[color] = player.pool?.[color] ?? 0;
    player.pool = kept;
    if (!player.lockedSticky || player.lockedSticky !== game.turn?.number) delete player.lockedMana;
    delete player.manaTaps;
    delete player.manaRiders;
  }
}

function startTurn(game, userId, { skipDraw = false } = {}) {
  const past = game.turn.number - 1;
  game.lastTurn = { by: past > 0 ? game.turn.active : null, casts: Object.fromEntries(game.seats.map(id => [id, game.players[id].castTurn === past ? game.players[id].castsThisTurn : 0])) };
  const player = game.players[userId];
  game.turn.active = userId;
  delete player.attackTaxTurn; // „until your next turn“
  delete player.guard;
  endLimits(game, "start", userId);
  endCosts(game, userId);
  game.turn.attackLog = {};
  for (const card of Object.values(game.cards)) {
    if (card.timed) card.timed = card.timed.filter(entry => entry.by !== userId || entry.until);
    if (card.timed?.length === 0) delete card.timed;
    if (card.layers) card.layers = card.layers.filter(layer => !(layer.until === "myTurn" && layer.by === userId));
  }
  if (game.shields) game.shields = game.shields.filter(shield => !(shield.until === "myTurn" && shield.owner === userId));
  endCopies(game, userId);
  refreshShapes(game);
  if (player.guards) player.guards = player.guards.filter(guard => guard.until !== "nextTurn");
  game.turn.attackerIds = {};
  game.turn.combatHits = [];
  game.turn.landsPlayed = 0;
  game.turn.drawn = false;
  game.turn.drawBlocked = skipDraw;
  game.turn.drew = false;
  game.turn.fog = false;
  delete game.turn.noGain;
  delete game.turn.tides;
  dropTurnEmblems(game);
  delete game.turn.tokensMade;
  delete game.turn.cantLose;
  delete player.flashUntil;
  game.turn.attackedWith = 0;
  game.turn.attackedOpponents = {};
  game.turn.plan = null; // kommende Phasen dieses Zuges (siehe turnPlan)
  game.turn.combats = 0;
  game.turn.extraLands = 0;
  game.turn.manualStart = player.autoStart === false && !skipDraw;
  player.skipToTurn = false;
  player.turnsTaken = (player.turnsTaken ?? 0) + 1;
  game.combat = null;
  game.pendingDiscard = null;
  player.turnStartSeq = tick(game);
  // Goad endet, wenn der nächste Zug des aufstachelnden Spielers beginnt
  for (const card of Object.values(game.cards)) if (card.goadedBy?.includes(userId)) card.goadedBy = card.goadedBy.filter(id => id !== userId);
  clearPools(game);
  game.priority = userId;
  game.passed = [];
  // Enttappen und Versorgung laufen immer automatisch.
  const fading = gameUses(game, "phasing", rules => rules.phasing) || Object.values(game.cards).some(card => card.tk?.includes("phasing")) ? player.battlefield.filter(id => defOf(game, game.cards[id]).rules?.phasing) : [];
  turnDay(game, MECH);
  phaseIn(game, userId);
  if (fading.length > 0) phaseOut(game, fading, "Phasing");
  untapAll(game, userId);
  if (game.turn.untapCaps?.some(cap => cap.n > 0)) {
    game.triggerQueue.push({ controller: userId, source: null, sourceName: "Enttappen", trigger: { event: "untapStep", text: "Enttappsegment", effects: [{ type: "untapChoice", caps: game.turn.untapCaps }], specs: [], unparsed: [], summary: "Wähle, was enttappt." } });
  }
  delete game.turn.untapCaps;
  addLog(game, `Zug ${game.turn.number}: ${player.name} ist am Zug (alles enttappt).`);
  fireGlobal(game, "upkeep", userId);
  if (game.initiative === userId) enterRoom(game, userId, true, MECH);
  const due = (game.nextUpkeep ?? []).filter(entry => !entry.yours || entry.controller === userId);
  game.nextUpkeep = (game.nextUpkeep ?? []).filter(entry => !due.includes(entry) && !game.players[entry.controller].eliminated);
  for (const entry of due) {
    if (game.players[entry.controller].eliminated) continue;
    game.triggerQueue.push({ controller: entry.controller, source: entry.source, sourceName: entry.name, trigger: { event: "nextUpkeep", text: entry.name, effects: entry.effects, specs: [], unparsed: [], summary: entry.effects.map(describeEffect).join(" ") } });
  }
  offerRebound(game, userId);
  tickSuspended(game, userId);
  if (!skipDraw && player.battlefield.some(id => defOf(game, game.cards[id]).rules?.skipDraw)) {
    game.turn.phase = "main1";
    game.turn.drawBlocked = true;
    addLog(game, `${player.name} überspringt das Ziehsegment.`);
    beginMain1(game);
    return;
  }
  if (skipDraw) {
    game.turn.phase = "main1";
    addLog(game, `${player.name} zieht im ersten Zug keine Karte.`);
    beginMain1(game);
  } else if (player.autoStart === false) {
    // Karte ziehen: durch Anklicken der Bibliothek (danach geht es automatisch weiter).
    game.turn.phase = "draw";
  } else {
    game.turn.phase = "main1";
    game.turn.drawStepFirst = true;
    const drawn = drawCards(game, userId, 1);
    game.turn.drew = drawn > 0;
    addLog(game, drawn ? `${player.name} zieht eine Karte.` : `${player.name} kann keine Karte ziehen (Bibliothek leer).`);
    beginMain1(game);
  }
}

/** Kontrolle über eine Karte übernehmen (bis zum Zugende oder dauerhaft). Beschwörungsmüdigkeit gilt für den neuen Kontrolleur. */
/** Ward: Wählt ein Spieler eine gegnerische Karte mit Ward als Ziel, kostet das zusätzlich (hier gleich beim Wirken bezahlt). */
/** Zusätzliche Kosten (Karten opfern oder abwerfen, Leben zahlen): was der Spieler wählen müsste. */
/** Beschriftung einer Zahlung in „es sei denn …“. */
function describeToll(option) {
  const parts = option.mana ? [`${option.mana} bezahlen`] : [];
  for (const extra of option.extras) {
    if (extra.kind === "life") parts.push(`${extra.n} Leben zahlen`);
    else parts.push(`${extra.n} ${extra.kind === "discard" ? `Karte${extra.n === 1 ? "" : "n"} abwerfen` : `Permanent${extra.n === 1 ? "" : "s"} ${{ sacrifice: "opfern", tap: "tappen", return: "auf die Hand nehmen" }[extra.kind] ?? "einsetzen"}`}`);
  }
  return parts.join(" und ");
}

/** Eigene Angreifer, die nach dem Blocken ungeblockt sind (Ninjutsu, Sneak). */
const unblockedAttackers = (game, userId) => game.combat && !game.combat.phaseWaiting && game.turn.phase === "damage"
  ? game.combat.attackers.map(entry => entry.id).filter(id => game.cards[id]?.owner === userId && !game.combat.blocks.some(block => block.attacker === id))
  : [];

function payRequirements(game, userId, extras, selfId) {
  const player = game.players[userId];
  return (extras ?? []).map(extra => {
    if (extra.n === "identity") return { ...extra, n: (commanderIdentity(game, userId) ?? []).length, options: [] };
    const suits = id => id !== selfId && (!extra.filter || castFilterOk(defOf(game, game.cards[id]), extra.filter));
    if (extra.kind === "evidence" || extra.kind === "team" || extra.kind === "forage") return { ...extra, options: [] }; // die Auswahl trifft das Spiel
    if (extra.bargain) return { ...extra, options: player.battlefield.filter(id => id !== selfId && (game.cards[id].token || defOf(game, game.cards[id]).types.artifact || defOf(game, game.cards[id]).types.enchantment)) };
    if (extra.kind === "reveal") return { ...extra, options: player.hand.filter(suits) };
    if (extra.kind === "behold") return { ...extra, options: [...player.hand, ...player.battlefield].filter(suits) };
    if (extra.filter) return { ...extra, options: (extra.kind === "exileGrave" ? player.graveyard : player.hand).filter(suits) };
    if (extra.kind === "exileHand") return { ...extra, options: player.hand.filter(id => id !== selfId && (!extra.colors || colorsOfCard(game, game.cards[id]).some(color => extra.colors.includes(color)))) };
    if (extra.kind === "exileGrave") return { ...extra, options: player.graveyard.filter(id => id !== selfId && (!extra.what || defOf(game, game.cards[id]).types[extra.what])) };
    if (extra.kind === "craft") return { ...extra, options: [...player.battlefield, ...player.graveyard].filter(id => id !== selfId && (defOf(game, game.cards[id]).types[extra.what] ?? hasSubtype(defOf(game, game.cards[id]), extra.what))) };
    if (extra.kind === "life" || extra.kind === "foeLife" || extra.kind === "removeCounter" || extra.kind === "energy" || extra.kind === "discardRandom" || extra.kind === "exertSelf" || extra.kind === "ownCounter") return { ...extra, options: [] };
    if (extra.kind === "discard") return { ...extra, options: player.hand.filter(id => id !== selfId && (!extra.what || defOf(game, game.cards[id]).types[extra.what])) };
    if (extra.kind === "removeAnyCounter") {
      return {
        ...extra,
        options: player.battlefield.filter(id => {
          const card = game.cards[id];
          const types = defOf(game, card).types;
          if (extra.nonland && types.land) return false;
          if (extra.among && extra.among !== "permanent" && !types[extra.among]) return false;
          return extra.counter ? (card.counters[extra.counter] ?? 0) > 0 : Object.values(card.counters).some(value => value > 0);
        })
      };
    }
    const options = player.battlefield.filter(id => {
      if (extra.other && id === selfId) return false;
      const card = game.cards[id];
      if (extra.unblocked && !unblockedAttackers(game, userId).includes(id)) return false;
      if (extra.sameColor && !colorsOfCard(game, card).some(color => colorsOfCard(game, game.cards[selfId]).includes(color))) return false;
      if (extra.kind === "tap" && card.tapped) return false;
      if (extra.kind === "untap" && !card.tapped) return false;
      const def = defOf(game, card);
      if (def.types.emblem) return false;
      if (extra.specs) return extra.specs.some(spec => (spec.kind === "permanent" || def.types[spec.kind === "myCreature" ? "creature" : spec.kind]) && passesSpecFilter(game, id, spec, userId, { id: selfId }));
      if (extra.artifactCreature) return def.types.artifact && def.types.creature;
      if (extra.nontoken && card.token) return false;
      if (extra.spec) return (extra.spec.kind === "permanent" || def.types[extra.spec.kind === "myCreature" ? "creature" : extra.spec.kind]) && passesSpecFilter(game, id, extra.spec, userId, { id: selfId });
      const types = def.types;
      return extra.what === "permanent" ? true : extra.what === "nonland" ? !types.land : types[extra.what] ?? hasSubtype(def, extra.what);
    });
    return { ...extra, options };
  });
}

/** Beweise sammeln (Friedhofskarten) bzw. Teamwork (Kreaturen tappen): so wenige Karten wie möglich. */
const autoPay = (game, userId, item, selfId) => (item.kind === "evidence" ? pickEvidence(game, userId, item.n, defOf, selfId) : pickCrew(game, userId, selfId, item.n, "team"));
const canPayExtras = (game, userId, extras, selfId) =>
  payRequirements(game, userId, extras.map(item => (item.n === "X" || item.n === "all" ? { ...item, n: 0 } : item)), selfId).every(item => {
    if (item.kind === "foeLife") return true;
    if (item.kind === "life") return !(lifeLocked(game, userId) && item.n > 0) && game.players[userId].life >= (item.n === "X" ? 0 : item.n); // Leben bis auf 0 zahlen ist erlaubt
    if (item.kind === "energy") return game.players[userId].energy >= item.n;
    if (item.kind === "exertSelf" || item.kind === "ownCounter") return true;
    if (item.kind === "forage") return Boolean(forageWith(game, userId, defOf, hasSubtype));
    if (item.kind === "evidence" || item.kind === "team") return Boolean(autoPay(game, userId, item, selfId));
    if (item.kind === "discardRandom") return game.players[userId].hand.filter(id => id !== selfId).length >= item.n;
    if (item.orLife && game.players[userId].life >= item.orLife) return true;
    if (item.kind === "removeCounter") return item.counter === "any" ? Object.values(game.cards[selfId]?.counters ?? {}).reduce((a, b) => a + b, 0) >= item.n : (game.cards[selfId]?.counters[item.counter] ?? 0) >= item.n;
    if (item.kind === "removeAnyCounter" && item.n > 1) {
      // mehrere Marker „from among“: Summe der passenden Marker zählt
      const total = item.options.reduce((sum, id) => sum + (item.counter ? game.cards[id].counters[item.counter] ?? 0 : Object.values(game.cards[id].counters).reduce((a, b) => a + b, 0)), 0);
      return total >= item.n;
    }
    return item.options.length >= item.n;
  });

/** Prüft die gewählten Karten für zusätzliche Kosten. Rückgabe: `{ picks }` oder `{ error }`. */
function resolvePay(game, userId, extras, pay, selfId) {
  const picks = [];
  const chosen = Array.isArray(pay) ? pay.filter(id => typeof id === "string") : [];
  let cursor = 0;
  for (const item of payRequirements(game, userId, extras, selfId)) {
    if (item.kind === "life") {
      if (lifeLocked(game, userId) && item.n > 0) return { error: "Deine Lebenspunkte können sich gerade nicht ändern." };
      if (game.players[userId].life < item.n) return { error: `Du hast nicht genug Leben (${item.n} zu zahlen).` };
      picks.push({ item, ids: [] });
      continue;
    }
    if (item.kind === "exertSelf" || item.kind === "ownCounter" || item.kind === "foeLife") {
      picks.push({ item, ids: [] });
      continue;
    }
    if (item.kind === "energy") {
      if (game.players[userId].energy < item.n) return { error: `Du hast nicht genug Energie (${item.n} zu zahlen).` };
      picks.push({ item, ids: [] });
      continue;
    }
    if (item.kind === "removeCounter") {
      const have = item.counter === "any" ? Object.values(game.cards[selfId]?.counters ?? {}).reduce((a, b) => a + b, 0) : game.cards[selfId]?.counters[item.counter] ?? 0;
      if (have < item.n) return { error: `Es ist kein ${item.counter}-Marker mehr auf der Karte.` };
      picks.push({ item, ids: [] });
      continue;
    }
    if (item.kind === "forage") {
      const found = forageWith(game, userId, defOf, hasSubtype, selfId);
      if (!found) return { error: "Futtersuche: Du brauchst drei Karten im Friedhof oder ein Food." };
      picks.push({ item: { ...item, kind: found.kind, forage: true }, ids: found.ids });
      continue;
    }
    if (item.kind === "evidence" || item.kind === "team") {
      const found = autoPay(game, userId, item, selfId);
      if (!found) return { error: item.kind === "evidence" ? `Dein Friedhof hat nicht genug Gesamtmanawert (${item.n}).` : `Deine ungetappten Kreaturen haben nicht genug Gesamtstärke (${item.n}).` };
      picks.push({ item: { ...item, kind: item.kind === "evidence" ? "exileGrave" : "tap" }, ids: found });
      if (item.kind === "evidence") picks.at(-1).item.evidence = true;
      continue;
    }
    if (item.kind === "discardRandom") {
      const hand = game.players[userId].hand.filter(id => id !== selfId);
      if (hand.length < item.n) return { error: "Du hast nicht genug Handkarten zum Abwerfen." };
      shuffle(hand);
      picks.push({ item: { ...item, kind: "discard" }, ids: hand.slice(0, item.n) });
      continue;
    }
    const ids = chosen.slice(cursor, cursor + item.n);
    cursor += item.n;
    // Marker entfernen: dieselbe Karte darf mehrfach gewählt werden, solange sie genug Marker hat
    const repeatsOk = item.kind === "removeAnyCounter" && ids.every(id => ids.filter(other => other === id).length <= (item.counter ? game.cards[id]?.counters[item.counter] ?? 0 : Object.values(game.cards[id]?.counters ?? {}).reduce((a, b) => a + b, 0)));
    if (ids.length !== item.n || (!repeatsOk && new Set(ids).size !== ids.length) || ids.some(id => !item.options.includes(id))) {
      const purpose = { discard: "zum Abwerfen", exileHand: "aus der Hand zum Exilieren", exileGrave: "aus dem Friedhof zum Exilieren", return: "zum Zurücknehmen auf die Hand", tap: "zum Tappen", reveal: "zum Vorzeigen", behold: "zum Vorzeigen", blight: "für die -1/-1-Marker", exileOwn: "zum Exilieren" }[item.kind] ?? "zum Opfern";
      return { error: `Wähle ${item.n} Karte${item.n === 1 ? "" : "n"} ${purpose}.` };
    }
    if (item.kind === "discard" && picks.some(pick => pick.item.kind === "discard" && pick.ids.some(id => ids.includes(id)))) return { error: "Wähle zum Abwerfen verschiedene Karten." };
    picks.push({ item, ids });
  }
  return { picks };
}

function applyPay(game, userId, picks, name, selfId) {
  const player = game.players[userId];
  for (const { item, ids } of picks) {
    if (item.forage) emit(game, "w:forage", { player: userId });
    if (item.kind === "life") {
      player.life -= item.n;
      pushFx(game, { type: "damage", player: userId, amount: item.n });
      addLog(game, `${player.name} zahlt ${item.n} Leben (${name}).`);
    } else if (item.kind === "foeLife") {
      const foes = alive(game).filter(id => id !== userId);
      if (item.all || foes.length === 1) for (const id of foes) shiftLife(game, id, item.n, name);
      else game.triggerQueue.push({ controller: userId, source: selfId, sourceName: name, trigger: { event: "paid", text: `Ein Gegner erhält ${item.n} Leben.`, specs: [{ kind: "opponent" }], unparsed: [], effects: [{ type: "life", who: { k: "target", t: 0 }, n: item.n }], summary: `Ein Gegner deiner Wahl erhält ${item.n} Leben.` } });
    } else if (item.kind === "removeAnyCounter") {
      for (const id of ids) {
        const card = game.cards[id];
        const kinds = Object.keys(card?.counters ?? {}).filter(kind => card.counters[kind] > 0);
        const kind = item.counter && kinds.includes(item.counter) ? item.counter : kinds.find(k => k !== "+1/+1") ?? kinds[0];
        if (!kind) continue;
        card.counters[kind] -= 1;
        if (card.counters[kind] <= 0) delete card.counters[kind];
        addLog(game, `${player.name} entfernt einen ${kind}-Marker von ${nameOf(game, id)} (${name}).`);
      }
    } else if (item.kind === "energy") {
      player.energy -= item.n;
      addLog(game, `${player.name} zahlt ${item.n} Energie (${name}).`);
    } else if (item.kind === "removeCounter") {
      const card = game.cards[selfId];
      if (card && item.counter === "any") {
        const kind = Object.keys(card.counters).find(k => card.counters[k] > 0);
        if (kind) {
          card.counters[kind] -= item.n;
          if (card.counters[kind] <= 0) delete card.counters[kind];
        }
      } else if (card) {
        card.counters[item.counter] = (card.counters[item.counter] ?? 0) - item.n; // X = 0 ohne Marker
        if (card.counters[item.counter] <= 0) delete card.counters[item.counter];
      }
    } else if (item.kind === "exertSelf") {
      const card = game.cards[selfId];
      if (card) Object.assign(card, { exertedTurn: game.turn.number, frozen: true });
      addLog(game, `${name} verausgabt sich (Exert).`);
    } else if (item.kind === "ownCounter") {
      if (game.cards[selfId]) placeCounters(game, game.cards[selfId], { [item.counter]: item.n });
      addLog(game, `${player.name} legt ${item.n} ${item.counter}-Marker auf ${name}.`);
    } else if (item.kind === "untap") {
      for (const id of ids) untapCard(game, game.cards[id]);
      addLog(game, `${player.name} enttappt: ${ids.map(id => nameOf(game, id)).join(", ")} (${name}).`);
    } else if (item.kind === "tap") {
      for (const id of ids) tapCard(game, game.cards[id]);
      addLog(game, `${player.name} tappt: ${ids.map(id => nameOf(game, id)).join(", ")} (${name}).`);
    } else if (item.kind === "exileHand" || item.kind === "exileGrave") {
      const zone = item.kind === "exileHand" ? player.hand : player.graveyard;
      for (const id of ids) {
        zone.splice(zone.indexOf(id), 1);
        player.exile.push(id);
      }
      if (ids.length > 0) addLog(game, `${player.name} schickt ins Exil: ${ids.map(id => nameOf(game, id)).join(", ")} (${name}).`);
      if (item.evidence) emit(game, "w:evidence", { player: userId });
    } else if (item.kind === "reveal" || item.kind === "behold") {
      addLog(game, `${player.name} zeigt vor: ${ids.map(id => nameOf(game, id)).join(", ")} (${name}).`);
    } else if (item.kind === "blight") {
      for (const id of ids) placeCounters(game, game.cards[id], { "-1/-1": item.amount });
      addLog(game, `${player.name} legt ${item.amount} -1/-1-Marker auf ${nameOf(game, ids[0])} (${name}).`);
    } else if (item.kind === "exileOwn" || item.kind === "craft") {
      for (const id of ids) {
        addLog(game, `${player.name} schickt ${nameOf(game, id)} ins Exil (${name}).`);
        leaveTo(game, game.cards[id], "exile");
      }
    } else if (item.kind === "return") {
      for (const id of ids) {
        if (item.unblocked) game.combat.sneakTo = game.combat.attackers.find(entry => entry.id === id)?.target;
        addLog(game, `${player.name} nimmt ${nameOf(game, id)} auf die Hand zurück (${name}).`);
        leaveTo(game, game.cards[id], "hand");
      }
    } else if (item.kind === "discard") {
      for (const id of ids) {
        player.hand.splice(player.hand.indexOf(id), 1);
        player.graveyard.push(id);
      }
      addLog(game, `${player.name} wirft ab: ${ids.map(id => nameOf(game, id)).join(", ")} (${name}).`);
    } else {
      for (const id of ids) {
        if (game.cards[id] && onBattlefield(game, id)) {
          addLog(game, `${player.name} opfert ${nameOf(game, id)} (${name}).`);
          noteSacrifice(game, game.cards[id]);
          toGraveyard(game, game.cards[id]);
        }
      }
    }
  }
}

/** Darf die Karte aus dem Exil gespielt werden („you may play that card this turn“)? */
/** „You may cast … without paying its mana cost“: Erlaubnis für diesen Zug (Friedhof, Exil oder Hand). */
const freeCastOk = (game, userId, card, zone) => Boolean(card.freeCast && !(card.freeCast.back && card.face !== "b") && card.freeCast.by === userId && (card.freeCast.from === undefined ? card.freeCast.turn === game.turn.number : game.turn.number >= card.freeCast.from) && ["graveyard", "exile", "hand"].includes(zone));
const impulseOk = (game, userId, card, zone) => zone === "exile" && ((card.onAdventure === userId && !card.face) || card.preparedBy) ? true : zone === "exile" && card.playBy === userId && (card.playUntil ?? -1) >= game.turn.number && (card.playFrom ?? 0) <= game.turn.number;
/** „You may play lands from your graveyard.“ */
const landsFromGraveyard = (game, userId) => game.players[userId].gyOpenTurn === game.turn.number || game.players[userId].battlefield.some(id => defOf(game, game.cards[id]).rules?.landsFromGraveyard || (defOf(game, game.cards[id]).rules?.graveLandOnce && game.players[userId].graveLandTurn !== game.turn.number));
/** „Your opponents can't cast spells during your turn.“ */
const castLocked = (game, userId) =>
  game.turn.active !== userId &&
  game.players[game.turn.active]?.battlefield.some(id => {
    const rule = defOf(game, game.cards[id]).rules?.noOppCastOnMyTurn;
    return rule === "attached" ? Boolean(game.cards[id].attachedTo) : Boolean(rule);
  });

/** „During your turn, your opponents can't … activate abilities of artifacts, creatures, or enchantments.“ */
const cannotActivate = (game, card, mana = false) => hasKeyword(game, card, "no-activate") || (!mana && hasKeyword(game, card, "no-activate-nonmana")) || useBan(game, card.id, mana, MECH);
/** Spieler, die diese Kreatur wegen einer Aura nicht angreifen darf („Enchanted creature can't attack you“). */
const hostBans = (game, card, word) => !hasKeyword(game, card, word) ? [] : Object.values(game.cards).filter(other => other.attachedTo === card.id && onBattlefield(game, other.id) && (defOf(game, other).rules?.statics ?? []).some(effect => effect.grants.includes(word))).map(other => other.owner);

const abilityLocked = (game, userId, def) =>
  game.turn.active !== userId && (def.types.artifact || def.types.creature || def.types.enchantment) &&
  Boolean(game.players[game.turn.active]?.battlefield.some(id => defOf(game, game.cards[id]).rules?.noOppAbilitiesOnMyTurn));
/** Liegt ein Zauber mit „Split second“ auf dem Stapel? */
const splitSecondUp = game => game.stack.some(item => item.kind === "spell" && game.cards[item.cardId] && defOf(game, game.cards[item.cardId]).rules?.splitSecond);

/** Warum darf der Spieler diesen Zauber gerade nicht wirken? `null`, wenn nichts dagegen spricht. */
function castBlock(game, userId, def, zone) {
  if (castLocked(game, userId)) return "Während des Zuges dieses Gegners darfst du keine Zauber wirken.";
  if (splitSecondUp(game)) return "Auf dem Stapel liegt ein Zauber mit Split second: Zauber und Fähigkeiten sind gesperrt.";
  if ((game.castLocks ?? []).some(lock => lock.turn === game.turn.number && lock.by !== userId && (!lock.filter || castFilterOk(def, lock.filter)))) return "Ein Gegner verhindert in diesem Zug das Wirken solcher Zauber.";
  if (castBan(game, userId, def, zone, MECH)) return "Ein Effekt verbietet dir diesen Zauber gerade.";
  if ((def.rules?.castIf ?? []).some(cond => !evalCondition(game, { controller: userId, source: null, targets: [] }, cond))) return "Die Karte darf gerade nicht gewirkt werden („Cast … only …“).";
  const player = game.players[userId];
  if (player.castTurn === game.turn.number && player.castsThisTurn >= 1 && ruleAgainst(game, userId, "castLimit")) return "Du darfst nur einen Zauber je Zug wirken.";
  const against = key => game.seats.some(seat => seat !== userId && game.players[seat].battlefield.some(id => defOf(game, game.cards[id]).rules?.[key]));
  if (zone !== "hand" && against("oppHandOnly")) return "Du darfst Zauber nur aus der Hand wirken.";
  const mainPhase = game.turn.active === userId && (game.turn.phase === "main1" || game.turn.phase === "main2") && game.stack.length === 0;
  if (!mainPhase && against("oppSorcerySpeed")) return "Du darfst Zauber nur in deiner Hauptphase bei leerem Stapel wirken.";
  return null;
}

/** „If you control a commander, you may cast ~ without paying its mana cost.“ */
const hasFreeCast = (game, userId, def, zone = null) => (zone === "hand" && gameUses(game, "freeHand", rules => rules.freeHand) && game.players[userId].battlefield.some(id => {
  const free = defOf(game, game.cards[id]).rules?.freeHand;
  return free && (free === true || free.words.some(word => (word in def.types ? def.types[word] : hasSubtype(def, word))));
})) || Boolean(def.rules?.freeWithCommander) && game.players[userId].battlefield.some(id => game.cards[id].cmd);

/**
 * Alle Kostenregeln anderer Karten, die für diesen Zauber gelten, je mit ihrer Häufigkeit: „Spells you cast from your graveyard
 * cost {2} less“, „Creature spells … of the chosen type“, auch von Gegnern („Noncreature spells cost {1} more“, negativer Betrag),
 * dazu befristete Regeln („the next spell you cast this turn …“) und Eminence aus der Kommandozone.
 */
function spellMods(game, def, userId, zone, { targets, cardId = null, kicked = false } = {}) {
  if (!userId || def.types.land) return [];
  const player = game.players[userId];
  const out = [];
  const facts = { def, userId, cardId, targets, kicked, k: MECH };
  const check = (mod, source, owner) => {
    if (mod.filter && !castFilterOk(def, mod.filter)) return;
    if (mod.fromGraveyard && zone !== "graveyard") return;
    if (mod.nthSpell && (player.castTurn === game.turn.number ? player.castsThisTurn ?? 0 : 0) !== mod.nthSpell - 1) return; // „The second spell you cast each turn“
    if (mod.types && !mod.types.some(word => (word in def.types ? def.types[word] : hasSubtype(def, word)))) return;
    if (mod.chosen && !(source?.chosenType && (hasSubtype(def, source.chosenType) || def.types[source.chosenType]))) return;
    if (mod.zones && !mod.zones.includes(zone)) return;
    if (mod.first && player.castDefs?.turn === game.turn.number && player.castDefs.ids.some(other => game.cards[other] && castFilterOk(defOf(game, game.cards[other]), mod.filter ?? {}))) return;
    const ctx = { controller: mod.byCaster ? userId : owner, source: source?.id ?? null, targets: [], spellDef: def };
    if (mod.cond && !evalCondition(game, ctx, mod.cond)) return;
    if (!modApplies(game, mod, source, owner, facts)) return;
    const old = mod.aimed?.filter(aim => !(aim.group || aim.host || aim.commander || aim.spell || aim.zone));
    if (old?.length && !(targets ?? []).some(target => old.some(aim => (aim.you ? target === owner : aim.self ? target === source?.id : game.cards[target]?.owner === owner && subjectMatches(game, game.cards[target], aim, source))))) return;
    out.push({ mod, times: modTimes(game, mod, ctx, targets, MECH) });
  };
  if (gameUses(game, "costMods", rules => rules.costMods)) {
    for (const seat of game.seats) {
      for (const id of [...game.players[seat].battlefield, ...game.players[seat].command]) {
        const source = game.cards[id];
        if (source.faceDown) continue;
        for (const mod of defOf(game, source).rules?.costMods ?? []) {
          if (!mod.eminence && !onBattlefield(game, id)) continue;
          if (mod.who === "opp" ? source.owner === userId : mod.who === "host" ? source.attachedPlayer !== userId && source.attachedTo !== userId : mod.who !== "all" && source.owner !== userId) continue;
          check(mod, source, source.owner);
        }
      }
    }
  }
  for (const entry of costsNow(game, userId)) check(entry.mod, null, entry.who);
  return out;
}
/** Farbige Rabatte und Aufschläge auf die Manakosten eines Zaubers anwenden. */
function paintSpell(game, def, userId, zone, cost, options = {}) {
  const own = (def.rules?.costRules ?? []).filter(rule => rule.strip || rule.plus).flatMap(rule => {
    const ctx = { controller: userId, source: options.cardId ?? null, targets: [] };
    if (rule.cond && !evalCondition(game, ctx, rule.cond)) return [];
    if (rule.aimed && !aimsHit(game, rule.aimed, options.targets, userId, game.cards[options.cardId], MECH)) return [];
    return [{ ...rule, times: modTimes(game, rule, ctx, options.targets, MECH) }];
  });
  const others = spellMods(game, def, userId, zone, options).filter(({ mod }) => mod.strip || mod.plus).map(({ mod, times }) => ({ ...mod, times }));
  return own.length + others.length > 0 ? paintCost(cost, [...own, ...others]) : cost;
}

/** Kostenverringerung wie „costs {1} less for each creature on the battlefield“ (in Mana). */
function costReduction(game, def, userId, zone = "hand", { targets, cardId = null, kicked = false } = {}) {
  let total = 0;
  const rule = def.rules?.costReduction;
  if (rule) {
    const owners = rule.mine && userId ? [userId] : game.seats;
    const matches = cardId => {
      const other = defOf(game, game.cards[cardId]);
      return rule.per in other.types ? other.types[rule.per] : hasSubtype(other, rule.per);
    };
    const count = owners.reduce((sum, id) => sum + game.players[id].battlefield.filter(matches).length, 0);
    total += rule.amount * count;
  }
  if (def.rules?.costReductionQ && userId) total += def.rules.costReductionQ.amount * evalQuantity(game, { controller: userId, source: null, targets: [] }, def.rules.costReductionQ.q);
  if (def.rules?.condCost && userId && evalCondition(game, { controller: userId, source: null, targets: [] }, def.rules.condCost.cond)) total += def.rules.condCost.amount;
  for (const rule of userId ? def.rules?.costRules ?? [] : []) {
    const ctx = { controller: userId, source: cardId, targets: [] };
    if (rule.cond && !evalCondition(game, ctx, rule.cond)) continue;
    if (rule.targets) {
      // „costs {2} less if it targets …“: vor der Zielwahl (Anzeige) zählt, ob es ein solches Ziel gibt
      const fits = validTargets(game, rule.targets, userId, srcOfDef(def, cardId));
      if (targets ? !targets.some(id => fits.includes(id)) : rule.amount < 0 || fits.length === 0) continue;
    }
    if (rule.aimed && !(targets ? aimsHit(game, rule.aimed, targets, userId, game.cards[cardId], MECH) : rule.amount > 0)) continue;
    total += rule.amount * modTimes(game, rule, ctx, targets, MECH);
  }
  // Dauerhafte Kostenverringerung anderer Permanents („Artifact spells you cast cost {1} less“)
  if (userId) {
    for (const id of game.players[userId].battlefield) {
      const mod = defOf(game, game.cards[id]).rules?.costMod;
      if (!mod) continue;
      const types = def.types;
      const matches = mod.anyOf ? mod.anyOf.some(word => hasSubtype(def, word)) : mod.what === "noncreature" ? !types.creature && !types.land : mod.what === "instant and sorcery" ? types.instant || types.sorcery : mod.what in types ? types[mod.what] : hasSubtype(def, mod.what);
      if (matches) total += mod.amount;
    }
    for (const { mod, times } of spellMods(game, def, userId, zone, { targets, cardId, kicked })) total += mod.amount * times;
  }
  return total;
}

/** Zahlung mit Hilfsmitteln: Delve (Friedhofskarten exilieren) und Convoke (Kreaturen tappen) ersetzen bei Bedarf generisches Mana. */
/** „You may spend mana as though it were mana of any color“ */
const washMana = cost => String(cost ?? "").replace(/\{(?:[WUBRG]|[WUBRG2]\/[WUBRG])\}/gi, "{1}");
const anyMana = (game, userId) => gameUses(game, "anyMana", rules => rules.anyMana) && game.seats.some(seat => game.players[seat].battlefield.some(id => {
  const rule = defOf(game, game.cards[id]).rules?.anyMana;
  return rule === "all" || (rule === "you" && seat === userId);
}));
function planWithAlternatives(game, userId, def, { zone = "hand", cardId = null, targets, kicked, ...args }) {
  args.manaCost = paintSpell(game, def, userId, zone, args.manaCost, { cardId, targets, kicked });
  if ((zone === "exile" && game.cards[cardId]?.playAny === userId) || anyMana(game, userId)) args.manaCost = washMana(args.manaCost);
  const first = planPayment(args);
  if (first.ok) return { plan: first, delve: [], convoke: [] };
  const player = game.players[userId];
  // Convoke tappt Kreaturen, Improvise Artefakte; wer selbst Mana gibt, wird zuletzt genommen
  const lent = def.types.land || !gameUses(game, "spellHelp", rules => rules.spellHelp) ? [] : player.battlefield.flatMap(id => defOf(game, game.cards[id]).rules?.spellHelp ?? []).filter(rule => castFilterOk(def, rule.filter)).map(rule => rule.help);
  lent.push(...spellMods(game, def, userId, zone, { cardId, targets, kicked }).map(({ mod }) => mod.help).filter(Boolean));
  const delveCards = def.rules?.delve || lent.includes("delve") ? player.graveyard.filter(id => id !== cardId) : [];
  const convoke = def.rules?.convoke || lent.includes("convoke");
  const improvise = def.rules?.improvise || lent.includes("improvise");
  const givesMana = new Set(args.sources.map(source => source.id));
  const helpers = convoke || improvise
    ? player.battlefield
        .filter(id => !game.cards[id].tapped && ((convoke && defOf(game, game.cards[id]).types.creature) || (improvise && defOf(game, game.cards[id]).types.artifact)))
        .sort((x, y) => Number(givesMana.has(x)) - Number(givesMana.has(y)) || powerOf(game, game.cards[x]) - powerOf(game, game.cards[y]))
    : [];
  for (let k = 1; k <= delveCards.length + helpers.length; k += 1) {
    const d = Math.min(k, delveCards.length);
    const used = helpers.slice(0, k - d);
    const plan = planPayment({ ...args, sources: args.sources.filter(source => !used.includes(source.id)), extraGeneric: (args.extraGeneric ?? 0) - k });
    if (plan.ok) return { plan, delve: delveCards.slice(0, d), convoke: used };
  }
  return { plan: first, delve: [], convoke: [] };
}

/** „Ward—Pay 2 life“: Leben, das Zauber oder Fähigkeiten eines Gegners mit diesen Zielen zusätzlich kosten. */
const wardLifeExtra = (game, userId, targets) =>
  (targets ?? []).reduce((sum, id) => sum + (game.cards[id] && game.cards[id].owner !== userId && onBattlefield(game, id) ? (defOf(game, game.cards[id]).rules?.wardLife ?? 0) + grantedWardLife(game, id) : 0), 0);
/** „Other creatures you control have "Ward—Pay 2 life."“ */
function grantedWardLife(game, id) {
  const { owner } = game.cards[id];
  return game.players[owner].battlefield.reduce((sum, sourceId) => {
    const grant = defOf(game, game.cards[sourceId]).rules?.wardLifeGrant;
    return sum + (grant && !(grant.other && sourceId === id) && subjectMatches(game, game.cards[id], grant.spec, game.cards[sourceId]) ? grant.life : 0);
  }, 0);
}
/** „Spells your opponents cast that target ~ cost an additional 3 life to cast“ (nur Zauber). */
const targetLifeExtra = (game, userId, targets) =>
  (targets ?? []).reduce((sum, id) => sum + (game.cards[id] && game.cards[id].owner !== userId && onBattlefield(game, id) ? defOf(game, game.cards[id]).rules?.targetLife ?? 0 : 0), 0);

function wardExtra(game, userId, targets) {
  let extra = "";
  for (const id of targets ?? []) {
    const card = game.cards[id];
    if (!card || card.owner === userId || !onBattlefield(game, id)) continue;
    extra += defOf(game, card).rules?.ward ?? "";
    const types = defOf(game, card).types;
    for (const sourceId of game.players[card.owner].battlefield) {
      const grant = defOf(game, game.cards[sourceId]).rules?.wardGrant;
      if (grant && !(grant.other && sourceId === id) && (grant.kind === "permanent" || types[grant.kind])) extra += grant.cost;
    }
  }
  return extra;
}

function takeControl(game, card, newController, untilEot) {
  if (card.owner === newController || !onBattlefield(game, card.id)) return false;
  const previous = card.owner;
  const from = game.players[previous];
  from.battlefield.splice(from.battlefield.indexOf(card.id), 1);
  game.players[newController].battlefield.push(card.id);
  card.owner = newController;
  if (!untilEot) delete card.stolenFrom;
  else if (!card.stolenUntilEot) card.stolenFrom = previous;
  card.stolenUntilEot = Boolean(untilEot);
  delete card.echoPaid; // Echo gilt für jeden neuen Beherrscher
  card.sinceSeq = tick(game);
  return true;
}

/** Aura mit „You control enchanted creature“, die diese Karte gerade hält. */
function heldByAura(game, card) {
  const aura = card.heldBy ? game.cards[card.heldBy] : null;
  return aura && aura.attachedTo === card.id && onBattlefield(game, aura.id) ? aura : null;
}

/** „You control enchanted creature“: Kontrolle folgt der zuletzt gekommenen Aura und endet mit ihr. */
function applyAuraControl(game) {
  let changed = false;
  const holding = game.seats.flatMap(userId => game.players[userId].battlefield.map(id => game.cards[id])).filter(card => card?.attachedTo && defOf(game, card).rules?.controlHost);
  for (const userId of game.seats) {
    for (const id of [...game.players[userId].battlefield]) {
      const card = game.cards[id];
      if (!card || (holding.length === 0 && !card.heldBy)) continue;
      const auras = holding.filter(other => other.attachedTo === id);
      const aura = auras.sort((a, b) => b.sinceSeq - a.sinceSeq)[0];
      if (aura && card.heldBy !== aura.id) {
        card.heldFrom = card.heldBy ? card.heldFrom : card.owner;
        card.heldBy = aura.id;
        if (takeControl(game, card, aura.owner, false)) addLog(game, `${game.players[aura.owner].name} übernimmt ${nameOf(game, id)} (${nameOf(game, aura.id)}).`);
        changed = true;
      } else if (!aura && card.heldBy) {
        const back = [card.heldFrom, card.origOwner].find(seat => game.players[seat] && !game.players[seat].eliminated);
        delete card.heldBy;
        delete card.heldFrom;
        if (back && takeControl(game, card, back, false)) addLog(game, `${game.players[back].name} erhält ${nameOf(game, id)} zurück.`);
        changed = true;
      }
    }
  }
  return changed;
}

/** Am Zugende gehen „bis zum Zugende“-Kontrollwechsel zurück an den Besitzer. */
function returnStolen(game) {
  for (const card of Object.values(game.cards)) {
    if (!card.stolenUntilEot) continue;
    if (!onBattlefield(game, card.id)) continue;
    const back = heldByAura(game, card)?.owner ?? (game.players[card.stolenFrom] && !game.players[card.stolenFrom].eliminated ? card.stolenFrom : card.origOwner);
    card.stolenUntilEot = false;
    delete card.stolenFrom;
    if (back === card.owner) continue;
    const from = game.players[card.owner];
    from.battlefield.splice(from.battlefield.indexOf(card.id), 1);
    if (game.players[back] && !game.players[back].eliminated) game.players[back].battlefield.push(card.id);
    card.owner = back;
    card.stolenUntilEot = false;
    addLog(game, `${nameOf(game, card.id)} kehrt zu ${game.players[back]?.name ?? "seinem Besitzer"} zurück.`);
  }
}

function untapAll(game, userId) {
  let count = 0;
  // „Untap all artifacts you control during each other player's untap step.“
  for (const other of game.seats) {
    if (other === userId || !game.players[other].battlefield.some(id => defOf(game, game.cards[id]).rules?.untapArtifactsOthers)) continue;
    for (const id of game.players[other].battlefield) if (defOf(game, game.cards[id]).types.artifact) game.cards[id].tapped = false;
  }
  // „Untap ~ / all creatures you control during each other player's untap step.“
  for (const other of game.seats) {
    if (other === userId) continue;
    for (const sourceId of game.players[other].battlefield) {
      const what = defOf(game, game.cards[sourceId]).rules?.untapOthers;
      if (!what) continue;
      const ids = what === "self" ? [sourceId] : validTargets(game, what, other, { colors: [], id: sourceId }, { counting: true });
      for (const id of ids) {
        if (!game.cards[id].tapped) continue;
        game.cards[id].tapped = false;
        fireTriggers(game, game.cards[id], "becomesUntapped");
      }
    }
  }
  if (game.players[userId].skipUntap > 0) {
    game.players[userId].skipUntap -= 1;
    addLog(game, `${game.players[userId].name} überspringt das Enttappsegment.`);
    return 0;
  }
  for (const { rule, owner, card: source } of limitsOn(game, "untapToo", MECH)) if (owner !== userId) for (const id of game.players[owner].battlefield) if (inGroup(game, rule.who, id, owner, source, MECH)) untapCard(game, game.cards[id]);
  const mine = game.players[userId].battlefield;
  const lazy = mine.filter(id => game.cards[id].tapped && defOf(game, game.cards[id]).rules?.mayStay && !game.cards[id].frozen);
  const caps = untapCaps(game, userId, mine.filter(id => game.cards[id].tapped && !game.cards[id].frozen && !hasKeyword(game, game.cards[id], "no-untap")), MECH);
  if (lazy.length > 0) caps.push({ n: lazy.length, ids: lazy }); // „You may choose not to untap ~ …“
  const capped = new Set(caps.flatMap(cap => cap.ids));
  if (caps.length > 0) game.turn.untapCaps = caps; // Auswahl, was enttappt, folgt nach dem Segment
  for (const id of mine) {
    const card = game.cards[id];
    if (capped.has(id) || (card.tapped && staysTapped(game, card, MECH))) continue;
    if (card.frozen) {
      if (card.frozenMore > 0) card.frozenMore -= 1;
      else card.frozen = false; // „doesn't untap during its controller's next untap step“
      continue;
    }
    // „~ doesn't untap during your untap step“ (selbst oder durch eine Aura)
    if (card.tapped && (hasKeyword(game, card, "no-untap") || Object.values(game.cards).some(other => other.attachedTo === id && onBattlefield(game, other.id) && defOf(game, other).rules?.hostNoUntap))) continue;
    if (card.counters.stun > 0 && card.tapped) {
      // Betäubungsmarker: statt zu enttappen wird ein Marker entfernt
      card.counters.stun -= 1;
      if (card.counters.stun <= 0) delete card.counters.stun;
      continue;
    }
    if (card.tapped) {
      count += 1;
      card.tapped = false;
      fireTriggers(game, card, "becomesUntapped"); // „Whenever ~ becomes untapped“
    } else card.tapped = false;
  }
  return count;
}

function finishTurn(game) {
  for (const card of Object.values(game.cards)) {
    card.damage = 0;
    card.deathtouched = false;
    card.tp = 0;
    card.tt = 0;
    delete card.tempBase;
    delete card.switched;
    if (card.baseDef) {
      delete game.xdefs[card.def];
      card.def = card.baseDef;
      card.baseDef = undefined;
    }
    card.tk = [];
    delete card.lostKws;
    if (card.layers) card.layers = card.layers.filter(layer => layer.until !== "eot");
    delete card.tempProt;
    card.tempTriggers = [];
    card.regen = false;
    card.noCombat = false;
    card.shield = 0;
  }
  if (game.shields) game.shields = game.shields.filter(shield => shield.until !== "eot" && !(shield.until === "here" && !onBattlefield(game, shield.source)));
  endLimits(game, "end", game.turn.active);
  if (game.later) game.later = game.later.filter(item => item.at !== "cast");
  for (const player of Object.values(game.players)) {
    player.shield = 0;
    delete player.sticky;
    if (player.guards) player.guards = player.guards.filter(guard => guard.until !== "eot");
    delete player.turnTriggers;
    delete player.vengeance;
  }
  clearPools(game);
  returnStolen(game);
  endLeases(game, MECH);
  returnLent(game);
  let next = orderFrom(game, game.turn.active)[1] ?? orderFrom(game, game.turn.active)[0];
  let bonus = false;
  while (game.extraTurns?.length > 0) {
    const extra = game.extraTurns.shift();
    if (game.players[extra] && !game.players[extra].eliminated) {
      next = extra;
      bonus = true;
      break;
    }
  }
  game.turn.number += 1;
  delete game.turn.ended;
  game.turn.extra = bonus;
  startTurn(game, next);
}

function hasPotentialAttackers(game, userId) {
  return game.players[userId].battlefield.some(id => {
    const card = game.cards[id];
    const def = defOf(game, card);
    return def.types.creature && !card.tapped && !card.faceDown && !isSick(game, card) && !hasKeyword(game, card, "defender") && !hasKeyword(game, card, "cant-attack") && alive(game).some(other => other !== userId && attackNeedsMet(game, card, other));
  });
}

/** „can't attack unless defending player controls an Island“ */
function attackNeedsMet(game, card, defenderId) {
  if (attackBan(game, card, defenderId, defenderId, MECH)) return false;
  const spec = defOf(game, card).rules?.attackNeeds;
  return !spec || validTargets(game, spec, card.owner, { colors: [], id: null }, { counting: true }).some(id => game.cards[id].owner === defenderId);
}

/** Gibt es Auslöser „at the beginning of combat“? Dann findet die Kampfphase auch ohne mögliche Angreifer statt. */
function hasCombatStart(game, active) {
  return alive(game).some(userId =>
    game.players[userId].battlefield.some(id =>
      (defOf(game, game.cards[id]).rules?.triggers ?? []).some(trigger => {
        const owner = trigger.scope?.owner ?? "you";
        return trigger.event === "beginCombat" && tierOn(game.cards[id], trigger) && (owner === "any" || (owner === "you") === (userId === active));
      })
    )
  );
}

/** Sagas: ein Wissensmarker, dann löst das passende Kapitel aus; nach dem letzten Kapitel wird die Saga geopfert. */
function addLore(game, card) {
  const def = defOf(game, card);
  if (!def.rules?.saga || !onBattlefield(game, card.id)) return;
  card.counters.lore = (card.counters.lore ?? 0) + 1;
  const chapter = card.counters.lore;
  const max = def.rules.saga.max;
  if (chapter >= max) {
    // Zuerst auf den Stapel, damit es nach dem letzten Kapitel aufgelöst wird
    game.triggerQueue.push({ controller: card.owner, source: card.id, sourceName: def.name, trigger: { event: "chapter", text: "Saga: Opfern nach dem letzten Kapitel", effects: [{ type: "sacrificeSelf" }], specs: [], unparsed: [], summary: "Die Saga wird geopfert." } });
  }
  for (const trigger of def.rules.triggers ?? []) {
    if (trigger.event === "chapter" && trigger.chapter === chapter) game.triggerQueue.push({ controller: card.owner, source: card.id, sourceName: def.name, trigger });
  }
  addLog(game, `${def.name}: Kapitel ${chapter} (Wissensmarker).`);
}

function enterPhase(game, phase) {
  game.turn.phase = phase;
  game.priority = game.turn.active;
  game.passed = [];
  clearPools(game);
  if (phase === "main1") beginMain1(game);
  if (phase === "main2" && game.phase === "playing") {
    fireGlobal(game, "mainPhase", game.turn.active);
    flushTriggers(game);
  }
}

/** Kommende Phasen des Zuges: „combat“ und „main2“; zusätzliche Kampf- und Hauptphasen werden hier eingeschoben. */
function turnPlan(game) {
  if (!game.turn.plan) game.turn.plan = ["draw", "main1"].includes(game.turn.phase) ? ["combat", "main2"] : ["attackers", "blockers", "damage"].includes(game.turn.phase) ? ["main2"] : [];
  return game.turn.plan;
}

/** Wechselt in die nächste geplante Kampf- oder Hauptphase; `false`, wenn nur noch das Zugende folgt. */
function nextPlanned(game) {
  const plan = turnPlan(game);
  while (plan.length > 0) {
    const step = plan.shift();
    if (step === "main2") {
      enterPhase(game, "main2");
      return true;
    }
    game.turn.combats = (game.turn.combats ?? 0) + 1;
    if (step === "combatUntapAll") {
      for (const id of game.players[game.turn.active].battlefield) if (defOf(game, game.cards[id]).types.creature) untapCard(game, game.cards[id]);
    }
    if (step === "combatUntap") untapAttackers(game); // „At the beginning of that combat, untap all creatures that attacked this turn“
    if (alive(game).length > 1 && (hasPotentialAttackers(game, game.turn.active) || hasCombatStart(game, game.turn.active))) {
      enterPhase(game, "attackers");
      fireGlobal(game, "beginCombat", game.turn.active);
      flushTriggers(game);
      return true;
    }
  }
  return false;
}

/** „Untap all creatures that attacked this turn“. */
function untapAttackers(game) {
  let count = 0;
  for (const userId of game.seats) {
    for (const id of game.players[userId].battlefield) {
      const card = game.cards[id];
      if (card.attackedTurn !== game.turn.number || !card.tapped || !defOf(game, card).types.creature) continue;
      card.tapped = false;
      count += 1;
      fireTriggers(game, card, "becomesUntapped");
    }
  }
  if (count > 0) addLog(game, `${count} Kreatur(en), die in diesem Zug angegriffen haben, werden enttappt.`);
}

/** Lässt Permanents (samt allem, was daran hängt) ausphasen: sie existieren bis zum nächsten Zug ihres Kontrolleurs nicht. */
function phaseOut(game, ids, sourceName) {
  for (const id of ids) {
    const host = game.cards[id];
    if (!host || !onBattlefield(game, id)) continue;
    const group = [id];
    for (let i = 0; i < group.length; i += 1) {
      for (const other of Object.values(game.cards)) if (other.attachedTo === group[i] && !group.includes(other.id) && onBattlefield(game, other.id)) group.push(other.id);
    }
    for (const part of group) fireTriggers(game, game.cards[part], "phasesOut");
    const home = (game.players[host.owner].phased ??= []);
    for (const part of group) {
      const field = game.players[game.cards[part].owner].battlefield;
      field.splice(field.indexOf(part), 1);
      home.push(part);
    }
    if (game.combat) {
      game.combat.attackers = game.combat.attackers.filter(a => !group.includes(a.id));
      game.combat.blocks = game.combat.blocks.filter(b => !group.includes(b.blocker) && !group.includes(b.attacker));
    }
    addLog(game, `${group.map(part => nameOf(game, part)).join(", ")} phast aus (${sourceName}).`);
  }
}

/** Vor dem Enttappen phasen die eigenen Permanents wieder ein (kein „enters“-Auslöser). */
function phaseIn(game, userId) {
  const back = game.players[userId].phased ?? [];
  if (back.length === 0) return;
  game.players[userId].phased = [];
  const alivePlayers = alive(game);
  const names = [];
  for (const id of back) {
    const card = game.cards[id];
    if (!card) continue;
    if (!alivePlayers.includes(card.owner)) continue;
    game.players[card.owner].battlefield.push(id);
    names.push(nameOf(game, id));
  }
  addLog(game, `Wieder eingephast: ${names.join(", ")}.`);
  for (const id of back) if (game.cards[id] && onBattlefield(game, id)) fireTriggers(game, game.cards[id], "phasesIn");
}

/** Rebound: zu Beginn der eigenen Versorgung darf die Karte in diesem Zug kostenlos aus dem Exil gewirkt werden. */
const FOREVER = 1e9;
/** Karte im Exil mit Zeitmarkern (Suspend): zu Beginn der eigenen Versorgung sinkt die Zahl, beim letzten darf sie kostenlos gewirkt werden. */
function suspendCard(game, card, n, userId) {
  card.suspended = userId;
  card.counters = { ...card.counters, time: n };
  addLog(game, `${nameOf(game, card.id)} liegt mit ${n} Zeitmarkern im Exil (Suspend).`);
}
function tickSuspended(game, userId) {
  for (const id of [...game.players[userId].exile]) {
    const card = game.cards[id];
    if (card?.suspended !== userId) continue;
    removeTime(game, card, 1);
  }
}
function removeTime(game, card, n) {
  const left = Math.max(0, (card.counters.time ?? 0) - n);
  if (left > 0) {
    card.counters.time = left;
    addLog(game, `${nameOf(game, card.id)}: noch ${left} Zeitmarker.`);
    return;
  }
  const by = card.suspended;
  delete card.counters.time;
  delete card.suspended;
  card.freeCast = { by, turn: game.turn.number, group: newId(game, "f"), after: "suspend" };
  addLog(game, `Suspend: ${game.players[by].name} darf ${nameOf(game, card.id)} jetzt kostenlos aus dem Exil wirken.`);
}

function offerRebound(game, userId) {
  for (const id of game.seats.flatMap(seat => game.players[seat].exile)) {
    const card = game.cards[id];
    if (card.reboundBy !== userId) continue;
    delete card.reboundBy;
    card.freeCast = { by: userId, turn: game.turn.number, group: newId(game, "f") };
    addLog(game, `Rebound: ${game.players[userId].name} darf ${nameOf(game, id)} in diesem Zug kostenlos aus dem Exil wirken.`);
  }
}

/** Beginn der ersten Hauptphase (nach dem Ziehen): Sagas erhalten einen Wissensmarker. */
function beginMain1(game) {
  if (game.phase !== "playing") return;
  if (!game.turn.drawBlocked) fireGlobal(game, "drawStep", game.turn.active); // „At the beginning of each player's draw step“
  for (const id of [...game.players[game.turn.active].battlefield]) if (game.cards[id]) addLore(game, game.cards[id]);
  fireGlobal(game, "mainPhase", game.turn.active);
  if (game.players[game.turn.active].rad > 0) game.triggerQueue.push({ controller: game.turn.active, source: null, sourceName: "Strahlung", trigger: { event: "state", text: "Strahlungsmarken", effects: [{ type: "radTick" }], specs: [], unparsed: [], summary: "Mille so viele Karten, wie du Strahlungsmarken hast." } });
  flushTriggers(game);
}

/** Alle haben nacheinander gepasst und der Stapel ist leer: nächster Schritt. */
function advanceStep(game, now, random) {
  switch (game.turn.phase) {
    case "draw":
      enterPhase(game, "main1");
      return;
    case "main1":
    case "attackers":
      if (!nextPlanned(game)) enterPhase(game, "main2");
      return;
    case "damage":
      if (game.combat) {
        dealCombatDamage(game, now);
        emit(game, "w:combatEnd", { player: game.turn.active });
        for (const id of game.afterCombat ?? []) if (game.cards[id] && onBattlefield(game, id)) MECH.sacrifice(game, game.cards[id]);
        delete game.afterCombat;
        runLater(game, "combatEnd", game.turn.active);
        game.combat = null;
        flushTriggers(game);
        // Kampfschaden-Auslöser lösen sich noch in der Kampfphase auf („additional combat phase after this phase“)
        if (game.phase !== "playing" || game.stack.length > 0 || game.choice || game.manual) return;
      }
      if (!nextPlanned(game)) enterPhase(game, "main2");
      return;
    case "main2":
      if (nextPlanned(game)) return;
      enterPhase(game, "end");
      if (game.monarch === game.turn.active) {
        const drawn = drawCards(game, game.turn.active, 1);
        addLog(game, `${game.players[game.turn.active].name} zieht als Monarch ${drawn ? "eine Karte" : "keine Karte (Bibliothek leer)"}.`);
      }
      fireGlobal(game, "endStep", game.turn.active);
      flushTriggers(game);
      // Im Endschritt wird niemand nach Antworten gefragt: Er wird übersprungen, sobald keine Auslöser mehr offen sind.
      const someoneCanRespond = game.seats.some(id => id !== game.turn.active && !game.players[id].eliminated && game.players[id].askResponse !== false && !sleeping(game, id) && canRespond(game, id));
      if (game.stack.length === 0 && !game.choice && !someoneCanRespond) advanceStep(game, now, random);
      return;
    case "end": {
      for (const id of game.turn.ended ? [] : game.delayedReturns ?? []) {
        const card = game.cards[id];
        const owner = card ? game.players[card.origOwner ?? card.owner] : null;
        if (!card || !owner?.exile.includes(id)) continue;
        owner.exile.splice(owner.exile.indexOf(id), 1);
        owner.battlefield.push(id);
        enterBattlefield(game, card);
        addLog(game, `${nameOf(game, id)} kehrt zu Beginn des Endsegments aufs Schlachtfeld zurück.`);
      }
      if (!game.turn.ended) game.delayedReturns = [];
      const fated = game.players[game.turn.active];
      if (!game.turn.ended && fated?.doomed < game.turn.number) {
        delete fated.doomed;
        fated.mustLose = "Das Ende des zusätzlichen Zuges:";
      }
      for (const userId of game.turn.ended ? [] : game.seats) {
        for (const id of [...game.players[userId].battlefield]) {
          if (game.cards[id]?.endFor && game.cards[id].endFor !== game.turn.active) continue; // „your next end step“
          if (game.cards[id]?.sacEnd) {
            game.cards[id].sacEnd = false;
            addLog(game, `${nameOf(game, id)} wird zu Beginn des Endsegments geopfert.`);
            toGraveyard(game, game.cards[id]);
          } else if (game.cards[id]?.exileEnd) {
            game.cards[id].exileEnd = false;
            addLog(game, `${nameOf(game, id)} wird zu Beginn des Endsegments ins Exil geschickt.`);
            const { warped, owner: holder } = game.cards[id];
            leaveTo(game, game.cards[id], "exile");
            if (warped && game.cards[id]) Object.assign(game.cards[id], { playBy: holder, playUntil: FOREVER, playFrom: game.turn.number + 1 });
          } else if (game.cards[id]?.bottomEnd) {
            const card = game.cards[id];
            card.bottomEnd = false;
            addLog(game, `${nameOf(game, id)} kommt zu Beginn des Endsegments unter die Bibliothek.`);
            leaveTo(game, card, "library");
            const owner = game.players[card.origOwner ?? card.owner];
            if (owner.library.at(-1) === card.id) owner.library.unshift(owner.library.pop());
          } else if (game.cards[id]?.handEnd) {
            game.cards[id].handEnd = false;
            addLog(game, `${nameOf(game, id)} kehrt zu Beginn des Endsegments auf die Hand zurück.`);
            leaveTo(game, game.cards[id], "hand");
          }
        }
      }
      const active = game.players[game.turn.active];
      const noLimit = active.noHandLimit || gameUses(game, "noHandLimitAll", rules => rules.noHandLimitAll) && game.seats.some(id => game.players[id].battlefield.some(card => defOf(game, game.cards[card]).rules?.noHandLimitAll)) || active.battlefield.some(id => defOf(game, game.cards[id]).rules?.noHandLimit);
      const handCap = handMax(game, game.turn.active, HAND_SIZE, MECH);
      if (active.hand.length > handCap && !noLimit) {
        game.pendingDiscard = { userId: game.turn.active, count: active.hand.length - handCap };
        game.priority = null;
        addLog(game, `${active.name} muss ${game.pendingDiscard.count} Karte${game.pendingDiscard.count === 1 ? "" : "n"} abwerfen (Handkartenlimit).`);
        return;
      }
      finishTurn(game);
      return;
    }
    default:
      void random;
  }
}

/** Werte der Ziele vor der Wirkung („last known information“): Stärke, Widerstandskraft, Manawert, Kontrolleur. */
/** Als Kosten geopferte Karte samt ihrer letzten Werte („the sacrificed creature's power“). */
const discardedBy = picks => picks.filter(pick => pick.item.kind === "discard").flatMap(pick => pick.ids);
function sacrificedBy(game, picks) {
  const id = (picks ?? []).find(pick => pick.item.kind === "sacrifice")?.ids[0];
  return id ? { id, snap: snapshotTargets(game, [id]) } : null;
}

const usedThisTurn = (game, card, ability) => (card.abilityUses?.turn === game.turn.number && card.abilityUses.seq === card.sinceSeq ? card.abilityUses.counts[ability.index] ?? 0 : 0);

/** Merkmale, nach denen Karten noch fragen, wenn das Ziel schon weg ist („If it was equipped/attacking, …“). */
const targetStates = (game, card) => (onBattlefield(game, card.id) ? SNAP_STATES.filter(state => inState(game, card, state, MECH)) : []);

function snapshotTargets(game, targets) {
  const snap = {};
  for (const id of targets ?? []) {
    const card = game.cards[id];
    if (!card) continue;
    const def = defOf(game, card);
    snap[id] = { power: def.types.creature ? powerOf(game, card) : 0, toughness: def.types.creature ? toughnessOf(game, card) : 0, mv: def.manaValue ?? 0, controller: card.owner, def, tapped: Boolean(card.tapped), is: targetStates(game, card) };
  }
  return snap;
}

/** Zaubertext eines Stapeleintrags – bei Awaken, Cleave und Gift der Text der gewählten Kosten. */
const spellOf = (item, def) => (item.altSpell === undefined ? def.rules?.spell : def.rules?.altCosts?.[item.altSpell]?.spell ?? def.rules?.spell);

/** Kommt durch Ninjutsu oder Sneak getappt und angreifend ins Spiel. */
function joinAttack(game, card, target) {
  card.tapped = true;
  if (!game.combat || target === undefined || !attackTargetOwner(game, target)) return;
  game.combat.attackers.push({ id: card.id, target });
}

function resolveTop(game) {
  const item = game.stack.pop();
  if (!item) return;
  delete game.sureDamage; // „the damage can't be prevented“ gilt nur für die eine Verrechnung
  game.resolving = { cardId: item.cardId, targets: item.targets ?? [] };
  const controller = game.players[item.controller];
  if (item.kind === "ability") {
    const ctx = { abilitySid: item.abilitySid, controller: item.controller, source: item.source, sourceName: item.sourceName, targets: item.targets ?? [], unparsed: item.unparsed ?? [], hostWas: item.hostWas, subject: item.subject, subjectCard: item.subjectCard, subjectCounters: item.subjectCounters, paidPower: item.paidPower, damage: item.damage, ...(item.early ? { early: true } : {}), x: item.x, snap: { ...snapshotTargets(game, item.targets), ...item.paidSacrifice?.snap }, sacrificed: item.paidSacrifice?.id, ...(item.paidDiscard?.length ? { discardedIds: [...item.paidDiscard] } : {}), ...(item.paidExile?.length ? { lastExiled: item.paidExile } : {}) };
    if ((item.specs?.length ?? 0) > 0 && !dropIllegal(game, item.specs, ctx, item.controller, item.source && game.cards[item.source] ? { ...srcOfCard(game, game.cards[item.source]), subject: item.subject, subjectCard: item.subjectCard } : undefined)) {
      addLog(game, `${item.sourceName}: Fähigkeit verpufft (Ziel nicht mehr gültig).`);
      return;
    }
    const own = item.source ? game.cards[item.source] : null;
    if (own && item.text) {
      // „if this is the second time this ability has resolved this turn“
      if (own.resolvedLog?.turn !== game.turn.number || own.resolvedLog.since !== own.sinceSeq) own.resolvedLog = { turn: game.turn.number, since: own.sinceSeq, n: {} };
      ctx.timesResolved = own.resolvedLog.n[item.text] = (own.resolvedLog.n[item.text] ?? 0) + 1;
    }
    addLog(game, `Fähigkeit von ${controller.name} löst sich auf: ${(item.text ?? "").replace("~", item.sourceName ?? "")}`);
    runEffects(game, item.effects ?? [], ctx);
    return;
  }
  const card = game.cards[item.cardId];
  if (!card) return;
  const def = defOf(game, card);
  const owner = game.players[card.owner];
  if (resolvePermanentCopy(game, item, card, MECH)) return;
  if (def.types.instant || def.types.sorcery) {
    card.spentMana = item.copy ? [] : item.spentMana ?? [];
    const base = spellOf(item, def) ?? { effects: [], specs: [], unparsed: [] };
    const spell = base.modes ? (Array.isArray(item.modeList) ? combineModes(base.modes, item.modeList) : base.modes[item.mode] ?? { effects: [], specs: [], unparsed: [] }) : base;
    let fizzled = false;
    if (item.overloaded) {
      // Overload: statt eines Ziels jedes passende Objekt (ohne Anvisieren: Hexproof schützt nicht)
      const ids = validTargets(game, spell.specs[0], item.controller, srcOfDef(def, card.id), { counting: true });
      addLog(game, `${def.name} löst sich mit Overload auf (${ids.length} betroffen).`);
      for (const id of ids) {
        if (game.choice) break;
        runEffects(game, spell.effects, { controller: item.controller, source: card.id, sourceName: def.name, targets: [id], unparsed: spell.unparsed, x: item.x, snap: { ...snapshotTargets(game, [id]), ...item.paidSacrifice?.snap }, sacrificed: item.paidSacrifice?.id, ...(item.paidDiscard?.length ? { discardedIds: [...item.paidDiscard] } : {}), castInfo: { greatestPower: 0, fromExile: Boolean(item.fromExile) } });
      }
    } else if (spell.specs.length > 0 && !dropIllegal(game, kickSpecs(spell.specs, item.kicked), item, item.controller, srcOfDef(def, card.id))) {
      fizzled = true;
      addLog(game, `${def.name} verpufft (Ziel nicht mehr gültig).`);
    } else {
      addLog(game, `${def.name} löst sich auf.`);
      const caster = game.players[item.controller];
      if (def.rules?.ascendNow && !caster.blessing && caster.battlefield.length >= 10) {
        caster.blessing = true;
        addLog(game, `${caster.name} erhält den Segen der Stadt (Ascend).`);
      }
      runEffects(game, item.spliced ? [...spell.effects, { type: "spliced", list: item.spliced }] : spell.effects, { controller: item.controller, source: card.id, ...(item.copy ? { isCopy: true } : {}), sourceName: def.name, targets: item.targets ?? [], unparsed: spell.unparsed, x: item.x, flashback: Boolean(item.flashback), snap: { ...snapshotTargets(game, item.targets), ...item.paidSacrifice?.snap }, sacrificed: item.paidSacrifice?.id, ...(item.paidDiscard?.length ? { discardedIds: [...item.paidDiscard] } : {}), castInfo: { greatestPower: item.greatestPower ?? 0, fromExile: Boolean(item.fromExile), fromHand: Boolean(item.fromHand) && !item.copy, fromGy: Boolean(item.fromGy) && !item.copy, alt: item.alt, inMain: Boolean(item.inMain), kicked: Boolean(item.kicked), kickCount: item.kickCount ?? 0, kickWith: item.kickWith, spentMana: item.copy ? [] : item.spentMana ?? [], colors: item.colors ?? 0, convoked: item.convoked ?? [] } });
    }
    const rebounds = !fizzled && !item.copy && item.fromHand && def.rules?.rebound;
    if (rebounds) {
      card.reboundBy = item.controller;
      addLog(game, `${def.name} geht ins Exil (Rebound).`);
    }
    if (card.preparedBy) delete game.cards[card.id]; // Kopie des Prepare-Zaubers
    else if (!item.copy && card.face === "b" && !fizzled && plainBase(game, card)?.layout === "adventure" && !card.token) {
      // Adventure: ins Exil, von dort die Vorderseite spielen; Omen: zurück in die Bibliothek
      const home = game.players[card.origOwner ?? card.owner];
      card.owner = card.origOwner ?? card.owner;
      delete card.face;
      delete card.lent;
      if (/\bOmen\b/.test(def.typeLine)) {
        home.library.push(card.id);
        shuffle(home.library);
        addLog(game, `${def.name} wird in die Bibliothek gemischt (Omen).`);
      } else {
        home.exile.push(card.id);
        card.onAdventure = item.controller;
        addLog(game, `${nameOf(game, card.id)} ist auf einem Abenteuer und kann aus dem Exil gespielt werden.`);
      }
    } else if (!item.copy) {
      const home = game.players[card.origOwner ?? card.owner]; // geliehene Karten gehen an ihren Besitzer
      if (card.suspendAfter) suspendCard(game, card, card.suspendAfter, item.controller);
      const moved = ZONES.some(zone => home[zone].includes(card.id)); // „Put ~ on the bottom of its owner's library“ ist schon geschehen
      if (!moved) (item.flashback || item.exileAfter || rebounds || card.suspendAfter ? home.exile : (item.buyback || (card.backToHand && !item.copy)) && !fizzled ? home.hand : home.graveyard).push(card.id);
      delete card.backToHand;
      card.owner = card.origOwner ?? card.owner;
      delete card.suspendAfter;
      delete card.lent;
    }
  } else if (card.mask === "bestow" && !targetsLegal(game, def.rules.spell.specs, item.targets ?? [], item.controller, srcOfDef(def, card.id), { checkLimit: false })) {
    delete card.mask; // Bestow ohne gültiges Ziel: kommt als Kreatur ins Spiel
    owner.battlefield.push(card.id);
    enterBattlefield(game, card);
    addLog(game, `${nameOf(game, card.id)} verliert sein Ziel und kommt als Kreatur ins Spiel.`);
  } else if (def.rules?.aura) {
    const specs = def.rules.spell?.specs ?? [];
    if (specs.length > 0 && !targetsLegal(game, specs, item.targets ?? [], item.controller, srcOfDef(def, card.id), { checkLimit: false })) {
      addLog(game, `${def.name} verpufft (Ziel nicht mehr gültig).`);
      toGraveyard(game, card, "stack");
      return;
    }
    owner.battlefield.push(card.id);
    if (card.mask === "bestow") card.attachedTo = item.targets?.[0] ?? null;
    if (item.altAfter === "fleeting") card.sacEnd = true;
    enterBattlefield(game, card);
    card.attachedTo = item.targets?.[0] ?? null;
    addLog(game, `${def.name} löst sich auf → hängt an ${card.attachedTo ? nameOf(game, card.attachedTo) : "…"}.`);
  } else if (item.mutate && game.cards[item.mutate] && mutateTargets(game, item.controller).includes(item.mutate)) {
    mutateInto(game, card, game.cards[item.mutate], item.over !== false);
  } else {
    owner.battlefield.push(card.id);
    card.enterX = item.x;
    card.spentMana = item.copy ? [] : item.spentMana ?? [];
    card.enterColors = item.copy ? 0 : item.colors ?? 0;
    card.castAlt = item.alt;
    card.castZone = item.copy ? null : item.fromHand ? "hand" : item.fromGy ? "graveyard" : "other"; // „if you cast it (from your hand)“
    card.kicked = Boolean(item.kicked);
    card.kickCount = item.kickCount ?? 0;
    if (item.kickWith) card.kickWith = item.kickWith;
    else delete card.kickWith;
    delete card.lent;
    if (item.entersTapped) card.tapped = true;
    if (item.altAfter === "sneak" && def.types.creature) joinAttack(game, card, item.sneakTo);
    if (item.altAfter === "warp") {
      card.exileEnd = true;
      card.warped = true;
    }
    if (item.altAfter === "suspend" && def.types.creature) card.tk = [...(card.tk ?? []), "haste"];
    if (item.altAfter === "gift") card.gifted = item.targets?.[0];
    if (item.altAfter === "fleeting") card.sacEnd = true;
    if (item.altAfter === "impending") {
      card.impending = true;
      card.counters.time = def.rules.altCosts.find(rule => rule.after === "impending").n;
    }
    if (["dash", "blitz"].includes(item.altAfter) && def.types.creature) {
      // Dash: Eile, am Zugende zurück auf die Hand; Blitz: Eile, am Zugende opfern, beim Sterben eine Karte ziehen
      card.tk = [...(card.tk ?? []), "haste"];
      if (item.altAfter === "dash") card.handEnd = true;
      else {
        card.sacEnd = true;
        card.tempTriggers = [...(card.tempTriggers ?? []), { event: "dies", text: "Blitz", effects: [{ type: "draw", who: { k: "you" }, n: 1 }], specs: [], unparsed: [], summary: "Blitz: Du ziehst eine Karte." }];
      }
    }
    if (item.hasteSacrifice && def.types.creature) {
      card.tk = [...(card.tk ?? []), "haste"];
      card.sacEnd = true;
    }
    if (item.riderHaste && def.types.creature) card.tk = [...(card.tk ?? []), "haste"];
    if (item.riderCounters) card.counters["+1/+1"] = (card.counters["+1/+1"] ?? 0) + counterAmount(game, card, "+1/+1", item.riderCounters);
    if (item.extraCounters) card.counters["+1/+1"] = (card.counters["+1/+1"] ?? 0) + counterAmount(game, card, "+1/+1", item.extraCounters);
    if (card.gifted && def.rules?.present) {
      game.triggerQueue.push({ controller: item.controller, source: card.id, sourceName: def.name, trigger: { event: "etb", text: "Geschenk", effects: [{ type: "present" }], specs: [], unparsed: [], summary: "Geschenk für den gewählten Gegner." } });
    }
    enterBattlefield(game, card);
    if (item.kickCount > 0 && def.rules?.squad) {
      game.triggerQueue.push({ controller: item.controller, source: card.id, sourceName: def.name, trigger: { event: "etb", text: "Squad", effects: [{ type: "copyOf", source: { k: "self" }, mods: { kws: [], addSubtypes: [] }, n: item.kickCount, tapped: false }], specs: [], unparsed: [], summary: `Squad: ${item.kickCount} Kopie(n).` } });
    }
    if (item.evoked) {
      game.triggerQueue.push({ controller: item.controller, source: card.id, sourceName: def.name, trigger: { event: "etb", text: "Evoke: opfern", effects: [{ type: "sacrificeSelf" }], specs: [], unparsed: [], summary: "Evoke: wird geopfert." } });
      addLog(game, `${def.name} wurde mit Evoke gewirkt und wird geopfert.`);
    }
    addLog(game, `${def.name} löst sich auf → Schlachtfeld.`);
  }
}

/**
 * Darf der Spieler jetzt Sofortzauber und Fähigkeiten nutzen? Mit Priorität – und im Blockschritt, während die Verteidiger noch
 * entscheiden, jeder lebende Spieler (Antwort auf den Angriff, bevor Blocker bestimmt sind).
 */
function hasWindow(game, userId) {
  if (game.priority === userId) return true;
  return Boolean(game.combat?.phaseWaiting && game.stack.length === 0 && !game.players[userId].eliminated);
}

/** Entscheidet nach jeder Änderung, wer Priorität hat bzw. ob der Stapel aufgelöst oder der Schritt beendet wird. */
function settle(game, random = Math.random, now = Date.now()) {
  if (game.phase !== "playing" || game.settling) return;
  game.settling = true;
  try {
    settleLoop(game, random, now);
  } finally {
    delete game.settling;
  }
}

/**
 * Kann der Spieler jetzt auf den Stapel antworten? Nur wenn er eine Karte auf der Hand (oder in der Kommandozone) hat, die er jetzt
 * wirken kann – also eine „leuchtende“ Karte (Sofortzauber oder Blitz mit bezahlbarem Mana). Fähigkeiten auf dem Feld lösen keine Rückfrage aus.
 */
/** Kann eine andere Seite der Karte gerade als Zauber gewirkt werden? */
const sidePlayable = (game, userId, id, zone) =>
  otherFaces(plainBase(game, game.cards[id]), game.cards[id], zone).some(face => {
    const options = withFace(game.cards[id], face, () => playOptions(game, userId, id));
    return options?.kind === "spell" && options.ok;
  });
const canRespond = (game, userId) => reading(() => respondable(game, userId), true);
function respondable(game, userId) {
  const saved = game.priority;
  game.priority = userId;
  try {
    const player = game.players[userId];
    for (const zone of ["hand", "command"]) {
      for (const id of player[zone]) {
        const options = playOptions(game, userId, id);
        if (options?.kind === "spell" && options.ok) return true;
        if (sidePlayable(game, userId, id, zone)) return true;
        // Force of Will & Co.: auch ohne Mana spielbar
        if (options?.kind === "spell" && options.timingOk && zone === "hand" && altCostViews(game, userId, game.cards[id]).some(alt => alt.ok)) return true;
      }
    }
    return player.exile.some(id => {
      const card = game.cards[id];
      if (!card?.preparedBy && card?.onAdventure !== userId) return false;
      const options = playOptions(game, userId, id);
      return options?.kind === "spell" && options.ok;
    });
  } finally {
    game.priority = saved;
  }
}

/** Kopiert ein Effekt ein Ziel auf dem Stapel? */
const copiesStack = effects => (effects ?? []).some(effect => (["copyStack", "copySpell"].includes(effect.type) && effect.t !== undefined) || copiesStack(effect.effects));
/** Hat der Spieler eine bezahlbare Fähigkeit auf dem Schlachtfeld, die etwas auf dem Stapel neutralisiert (Siren Stormtamer)? */
const countersStack = effects => (effects ?? []).some(effect => effect.type === "counterSpell" || (effect.type === "script" && effect.id === "spellskite") || countersStack(effect.effects));
const canCounterFromField = (game, userId) =>
  game.players[userId].battlefield.some(id => {
    const card = game.cards[id];
    if (card.faceDown) return false;
    return (defOf(game, card).rules?.activated ?? []).some(ability =>
      countersStack(ability.effects) && !ability.sorcery && !(ability.cost.tap && (card.tapped || tooFresh(game, card))) &&
      ability.specs.every(spec => spec.optional || validTargets(game, spec, userId, srcOfCard(game, card)).length > 0) &&
      (!ability.activateIf || evalCondition(game, { controller: userId, source: id, targets: [] }, ability.activateIf)) &&
      planPayment({ manaCost: ability.cost.mana, pool: game.players[userId].pool, sources: manaSources(game, userId).filter(source => source.id !== id || !ability.cost.tap) }).ok);
  });

/** Liegt oben etwas Eigenes, das der Spieler jetzt mit einer Karte aus der Hand oder einer Fähigkeit kopieren könnte (Fork, Strionic Resonator)? */
function canCopyOwn(game, userId, top) {
  if (top.copy) return false; // nicht nach jeder Kopie erneut fragen
  const player = game.players[userId];
  const hits = (part, card) => copiesStack(part.effects) && (part.specs ?? []).some(spec => validTargets(game, spec, userId, srcOfCard(game, card)).includes(top.sid));
  const saved = game.priority;
  game.priority = userId;
  try {
    return player.hand.some(id => {
      const spell = defOf(game, game.cards[id]).rules?.spell;
      if (!spell || ![spell, ...(spell.modes ?? [])].some(part => hits(part, game.cards[id]))) return false;
      const options = playOptions(game, userId, id);
      return options?.kind === "spell" && options.ok;
    }) || player.battlefield.some(id => {
      const card = game.cards[id];
      return top.source !== id && (defOf(game, card).rules?.activated ?? []).some(ability =>
        hits(ability, card) && !(ability.cost.tap && (card.tapped || tooFresh(game, card))) && planPayment({ manaCost: ability.cost.mana, pool: player.pool, sources: manaSources(game, userId).filter(source => source.id !== id) }).ok);
    });
  } finally {
    game.priority = saved;
  }
}

/** Liegt oben ein eigener Zauber, an den eine bezahlbare Splice-Karte aus der Hand passt? */
const canSplice = (game, userId) =>
  game.players[userId].hand.some(id => {
    const rules = defOf(game, game.cards[id]).rules;
    const ability = rules?.splice && rules.activated.find(entry => entry.effects[0]?.type === "splice");
    if (!ability || !evalCondition(game, { controller: userId, source: id, targets: [] }, ability.activateIf)) return false;
    return ability.specs.every(spec => spec.optional || validTargets(game, spec, userId, srcOfCard(game, game.cards[id])).length > 0) && planPayment({ manaCost: ability.cost.mana, pool: game.players[userId].pool, sources: manaSources(game, userId) }).ok;
  });

/** Schritte, an deren Ende ein Gegner mit passendem Sofortzauber gefragt wird. */
const STEP_WINDOWS = new Set(["main1", "attackers", "damage", "main2", "end"]);

/** Zielt dieses Stapelobjekt auf den Spieler, seine Karten oder seine Zauber? */
function hitsPlayer(game, userId, item) {
  if (!item || item.controller === userId) return false;
  return (item.targets ?? []).some(id => id === userId || game.cards[id]?.owner === userId || game.stack.some(other => other.sid === id && other.controller === userId));
}

/** „Bis zu meinem Zug“ ist an; wird der Spieler zum Ziel, endet es und er wird wieder gefragt. */
function sleeping(game, userId) {
  const player = game.players[userId];
  if (!player.skipToTurn) return false;
  if (hitsPlayer(game, userId, game.stack.at(-1))) player.skipToTurn = false;
  return player.skipToTurn;
}

function settleLoop(game, random, now) {
  for (let guard = 0; guard < 50; guard += 1) {
    if (game.combat?.phaseWaiting && game.stack.length === 0 && !game.choice && !game.pendingDiscard && !game.manual) settleCombatWaiting(game);
    if (game.pendingDiscard || game.choice || game.manual || (game.combat?.phaseWaiting && game.stack.length === 0)) return;
    if (game.turn.phase === "damage" && !game.combat && game.stack.length === 0) {
      advanceStep(game, now, random); // Auslöser des Kampfschadens sind abgehandelt
      if (game.phase !== "playing") return;
      continue;
    }
    const order = orderFrom(game, game.priority ?? game.turn.active);
    const waiting = order.filter(userId => !game.passed.includes(userId));
    if (waiting.length === 0) {
      if (game.stack.length > 0) {
        const resolved = game.stack.at(-1).cardId;
        resolveTop(game);
        checkStateBased(game, now);
        if (game.endTurnNow) {
          endTurnNow(game, resolved);
          if (game.phase !== "playing") return;
          advanceStep(game, now, random);
          if (game.phase !== "playing" || game.pendingDiscard || game.choice) return;
          continue;
        }
        flushTriggers(game);
        game.passed = [];
        game.priority = game.turn.active;
        if (game.phase !== "playing") return;
        continue;
      }
      advanceStep(game, now, random);
      if (game.phase !== "playing" || game.pendingDiscard || game.choice || game.manual || game.combat?.phaseWaiting) return;
      continue;
    }
    const next = waiting[0];
    if (game.stack.length === 0) {
      // Ohne Stapel wird nur der aktive Spieler gefragt (Phasen weiterschalten); alle anderen passen von selbst.
      // Ausnahme: Am Ende jedes Schritts darf auch ein Gegner mit leuchtendem Sofortzauber antworten (nur wenn er das so eingestellt hat).
      const window = STEP_WINDOWS.has(game.turn.phase) && game.players[next].askResponse !== false && !sleeping(game, next) && canRespond(game, next);
      if (next !== game.turn.active && !window) {
        game.passed.push(next);
        continue;
      }
    } else {
      // Mit Stapel: nur nachfragen, wenn dieser Spieler wirklich antworten kann (Sofortzauber, Blitz, Fähigkeit) und nicht
      // der Besitzer des obersten Eintrags ist. Sonst löst das Spiel den Stapel ohne Zutun auf.
      const top = game.stack.at(-1);
      const asks = game.players[next].askResponse !== false && !sleeping(game, next) && (next !== top.controller ? canRespond(game, next) || canCounterFromField(game, next) : canSplice(game, next) || canCopyOwn(game, next, top));
      if (!asks) {
        game.passed.push(next);
        continue;
      }
    }
    game.priority = next;
    return;
  }
}

// ---------------------------------------------------------------------------
// Kampf
// ---------------------------------------------------------------------------

/** Warum kann `blocker` den Angreifer nicht blocken? (`null`, wenn er es kann.) */
/** „You have hexproof/shroud“: darf `controller` diesen Spieler anvisieren? */
function playerWarded(game, id, controller) {
  const { guard } = game.players[id];
  if (guard && (guard.until === "myTurn" || guard.turn === game.turn.number) && (guard.what === "shroud" || controller !== id)) return true;
  if (!gameUses(game, "playerGuard", rules => rules.playerGuard)) return false;
  return game.players[id].battlefield.some(cardId => {
    const guard = defOf(game, game.cards[cardId]).rules?.playerGuard;
    return guard === "shroud" || (guard === "hexproof" && controller !== id);
  });
}

export function cannotBlockReason(game, attacker, blocker) {
  const banned = blockBan(game, attacker, blocker, MECH);
  if (banned) return banned;
  const evade = defOf(game, attacker).rules?.unblockableIf;
  if (evade && game.players[blocker.owner].battlefield.some(id => (evade.kind === "permanent" || defOf(game, game.cards[id]).types[evade.kind]) && passesSpecFilter(game, id, evade, attacker.owner, attacker))) return "unblockbar";
  if (hasKeyword(game, attacker, "unblockable")) return "unblockbar";
  if (hasKeyword(game, attacker, "flying") && !hasKeyword(game, blocker, "flying") && !hasKeyword(game, blocker, "reach")) return "Flug";
  if (hasKeyword(game, attacker, "shadow") !== hasKeyword(game, blocker, "shadow") && !(hasKeyword(game, attacker, "shadow") && shadowBlocker(game, blocker, MECH))) return "Schatten";
  if (hasKeyword(game, attacker, "horsemanship") && !hasKeyword(game, blocker, "horsemanship")) return "Reitkunst";
  if (hasKeyword(game, blocker, "block-only-flying") && !hasKeyword(game, attacker, "flying")) return "blockt nur fliegende Kreaturen";
  for (const rule of defOf(game, attacker).rules?.blockRules ?? []) {
    const fits = rule.specs.some(spec => passesSpecFilter(game, blocker.id, spec, attacker.owner, attacker));
    if (rule.only ? !fits : fits) return "Kartentext";
  }
  const blockerDef = defOf(game, blocker);
  const blockerColors = colorsOfDef(blockerDef);
  if (hasKeyword(game, attacker, "fear") && !blockerDef.types.artifact && !blockerColors.includes("B")) return "Furcht";
  if (hasKeyword(game, attacker, "intimidate") && !blockerDef.types.artifact && !blockerColors.some(color => colorsOfCard(game, attacker).includes(color))) return "Einschüchtern";
  if (hasKeyword(game, attacker, "nonbasic landwalk") && game.players[blocker.owner].battlefield.some(id => defOf(game, game.cards[id]).types.land && !defOf(game, game.cards[id]).types.basicLand)) return "Landwandern";
  for (const land of ["plains", "island", "swamp", "mountain", "forest"]) {
    if (hasKeyword(game, attacker, `${land}walk`) && game.players[blocker.owner].battlefield.some(id => defOf(game, game.cards[id]).types.land && hasSubtype(defOf(game, game.cards[id]), land))) return "Landwandern";
  }
  if (defOf(game, attacker).rules?.blockMinPower && powerOf(game, blocker) < defOf(game, attacker).rules.blockMinPower) return "Zu schwach zum Blocken";
  const grantedMin = keywordsOfCard(game, attacker).map(word => word.match(/^block-min-power:(\d+)$/)).filter(Boolean).map(match => Number(match[1]));
  if (grantedMin.length > 0 && powerOf(game, blocker) < Math.max(...grantedMin)) return "Zu schwach zum Blocken";
  const grantedMax = keywordsOfCard(game, attacker).map(word => word.match(/^block-max-power:(\d+)$/)).filter(Boolean).map(match => Number(match[1]));
  if (grantedMax.length > 0 && powerOf(game, blocker) > Math.min(...grantedMax)) return "Zu stark zum Blocken";
  if (hasKeyword(game, attacker, "skulk") && powerOf(game, blocker) > powerOf(game, attacker)) return "Schleichen";
  if (protectedFrom(game, attacker, blockerColors, defOf(game, blocker))) return "Schutz";
  if (defOf(game, attacker).rules?.powerWall === "self" && powerOf(game, blocker) < powerOf(game, attacker)) return "zu wenig Stärke";
  if (game.players[attacker.owner].battlefield.some(id => defOf(game, game.cards[id]).rules?.powerWall === "all" && powerOf(game, blocker) < powerOf(game, game.cards[id]))) return "zu wenig Stärke";
  return null;
}

/** Kann diese Kreatur gerade überhaupt blocken? */
export const mayBlock = (game, card) => defOf(game, card).types.creature && !card.faceDown && (!card.tapped || blocksTapped(game, card, MECH)) && !hasKeyword(game, card, "cant-block") && !blockBan(game, null, card, MECH);
/** Mindestzahl an Blockern: Drohung und „except by three or more creatures“ */
export const blockersNeeded = (game, card) => Math.max(minBlockers(game, card, MECH), hasKeyword(game, card, "menace") ? 2 : 1);
const singleBlocker = (game, card) => hasKeyword(game, card, "one-blocker") || oneBlocker(game, card, MECH);

/** Wie viele Angreifer darf diese Kreatur blocken („can block an additional creature each combat“)? */
export const blockLimit = (game, card) => 1 + keywordsOfCard(game, card).reduce((sum, word) => sum + (word.startsWith("extra-block:") ? Number(word.slice(12)) : 0), 0);
/** Angreifer, der geblockt werden muss, solange ein freier Blocker dafür da ist („must be blocked if able“). */
export function missingBlock(game, userId, chosen) {
  // „All creatures able to block ~ do so“: jede freie Kreatur, die es könnte
  for (const attacker of game.combat?.attackers ?? []) {
    const card = game.cards[attacker.id];
    if (!card || attackTargetOwner(game, attacker.target) !== userId || !(defOf(game, card).rules?.lure || hasKeyword(game, card, "lure"))) continue;
    const able = game.players[userId].battlefield.map(id => game.cards[id]).filter(blocker => mayBlock(game, blocker) && !cannotBlockReason(game, card, blocker));
    const lured = id => chosen.some(block => block.blocker === id && (defOf(game, game.cards[block.attacker]).rules?.lure || hasKeyword(game, game.cards[block.attacker], "lure")));
    const free = able.filter(blocker => !lured(blocker.id) && chosen.filter(block => block.blocker === blocker.id).length < blockLimit(game, blocker));
    const total = chosen.filter(block => block.attacker === card.id).length + free.length;
    if (free.length > 0 && total >= blockersNeeded(game, card) && !(singleBlocker(game, card) && chosen.some(block => block.attacker === card.id))) return { attacker: card.id, blockers: (singleBlocker(game, card) ? free.slice(0, 1) : free).map(blocker => blocker.id) };
  }
  // „Target creature blocks (~) this turn if able“, Provoke
  for (const id of game.players[userId].battlefield) {
    const blocker = game.cards[id];
    const duty = blocker.mustBlock?.turn === game.turn.number ? blocker.mustBlock : defOf(game, blocker).types.creature && mustBlock(game, blocker, MECH) ? {} : null;
    if (!duty || !mayBlock(game, blocker) || chosen.some(block => block.blocker === id && (!duty.id || block.attacker === duty.id))) continue;
    const goal = (game.combat?.attackers ?? []).find(entry => game.cards[entry.id] && (!duty.id || entry.id === duty.id) && attackTargetOwner(game, entry.target) === userId && blockersNeeded(game, game.cards[entry.id]) === 1 && !cannotBlockReason(game, game.cards[entry.id], blocker));
    if (goal && chosen.filter(block => block.blocker === id).length < blockLimit(game, blocker)) return { attacker: goal.id, blockers: [id] };
  }
  for (const attacker of game.combat?.attackers ?? []) {
    const card = game.cards[attacker.id];
    if (!card || attackTargetOwner(game, attacker.target) !== userId || chosen.some(block => block.attacker === card.id) || !(hasKeyword(game, card, "must-be-blocked") || mustBeBlocked(game, card, null, MECH) || game.players[userId].battlefield.some(id => mustBeBlocked(game, card, game.cards[id], MECH)))) continue;
    const picky = !hasKeyword(game, card, "must-be-blocked") && !mustBeBlocked(game, card, null, MECH); // „by a Dalek“
    const free = game.players[userId].battlefield.map(id => game.cards[id]).filter(blocker => mayBlock(game, blocker) && (!picky || mustBeBlocked(game, card, blocker, MECH)) && !chosen.some(block => block.blocker === blocker.id) && !cannotBlockReason(game, card, blocker));
    if (free.length >= blockersNeeded(game, card)) return { attacker: card.id, blockers: free.slice(0, blockersNeeded(game, card)).map(blocker => blocker.id) };
  }
  return null;
}

/** Wer verteidigt? Ein Angriff gilt einem Spieler oder einem Planeswalker (dann dessen Kontrolleur). */
export function attackTargetOwner(game, target) {
  return game.players[target] ? target : game.cards[target]?.protector ?? game.cards[target]?.owner;
}

function defendersOf(game) {
  return [...new Set(game.combat.attackers.map(attacker => attackTargetOwner(game, attacker.target)))].filter(id => id && game.players[id] && !game.players[id].eliminated);
}

function canBlockAnything(game, userId) {
  return game.players[userId].battlefield.some(id => {
    const card = game.cards[id];
    return mayBlock(game, card);
  });
}

/** Wenn alle Verteidiger entschieden haben (oder nicht blocken können), beginnt der Schadensschritt. */
function settleCombatWaiting(game) {
  const combat = game.combat;
  if (!combat) return;
  const busy = game.stack.length > 0 || game.choice || game.triggerQueue.length > 0; // Angriffsauslöser können Blocker noch enttappen (Provoke)
  for (const userId of defendersOf(game)) {
    if (!busy && !combat.done.includes(userId) && !canBlockAnything(game, userId)) combat.done.push(userId);
  }
  if (defendersOf(game).every(userId => combat.done.includes(userId))) {
    combat.phaseWaiting = false;
    enterPhase(game, "damage");
    for (const attacker of combat.attackers) {
      if (game.cards[attacker.id] && !combat.blocks.some(block => block.attacker === attacker.id)) emit(game, "w:unblocked", { card: game.cards[attacker.id], player: game.cards[attacker.id].owner, to: attackTargetOwner(game, attacker.target) });
    }
  }
}

function dealCombatDamage(game, now) {
  game.dmgStepFired = {}; // „one or more creatures … deal combat damage“: je Auslöser einmal
  const combat = game.combat;
  if (!combat) return;
  if (game.turn.fog) {
    addLog(game, "Der gesamte Kampfschaden dieses Zuges wird verhindert.");
    return;
  }
  const living = id => game.cards[id] && onBattlefield(game, id);
  const anyFirst = id => hasKeyword(game, game.cards[id], "first strike") || hasKeyword(game, game.cards[id], "double strike");
  const involved = [...combat.attackers.map(a => a.id), ...combat.blocks.map(b => b.blocker)].filter(living);
  const stepNeeded = involved.some(anyFirst);

  const runStep = firstStrikeStep => {
    game.damageStep = (game.damageStep ?? 0) + 1;
    const deals = id => {
      const first = hasKeyword(game, game.cards[id], "first strike");
      const dbl = hasKeyword(game, game.cards[id], "double strike");
      return firstStrikeStep ? first || dbl : !first || dbl;
    };
    /** @type {Array<{source: string, card?: string, player?: string, amount: number}>} */
    const hits = [];
    for (const attacker of combat.attackers) {
      if (!living(attacker.id) || !deals(attacker.id)) continue;
      const card = game.cards[attacker.id];
      const power = combatPower(game, card);
      const blockers = combat.blocks.filter(b => b.attacker === attacker.id && living(b.blocker)).map(b => b.blocker);
      const wasBlocked = combat.blocks.some(b => b.attacker === attacker.id);
      if (power === 0) continue;
      if (!wasBlocked || card.slipsTurn === game.turn.number) {
        hits.push({ source: card.id, ...(game.players[attacker.target] ? { player: attacker.target } : { card: attacker.target }), amount: power });
        continue;
      }
      let left = power;
      const deathtouch = hasKeyword(game, card, "deathtouch");
      blockers.forEach((blockerId, index) => {
        const blocker = game.cards[blockerId];
        const lethal = deathtouch ? 1 : Math.max(0, toughnessOf(game, blocker) - blocker.damage);
        const give = index === blockers.length - 1 && !hasKeyword(game, card, "trample") ? left : Math.min(left, lethal);
        if (give > 0) hits.push({ source: card.id, card: blockerId, amount: give });
        left -= give;
      });
      if (hasKeyword(game, card, "trample") && left > 0) hits.push({ source: card.id, ...(game.players[attacker.target] ? { player: attacker.target } : { card: attacker.target }), amount: left });
    }
    for (const block of combat.blocks) {
      if (!living(block.blocker) || !living(block.attacker) || !deals(block.blocker)) continue;
      const power = combat.blocks.find(other => other.blocker === block.blocker && living(other.attacker)) === block ? combatPower(game, game.cards[block.blocker]) : 0; // blockt eine Kreatur mehrere, geht der Schaden an den ersten Angreifer
      if (power > 0) hits.push({ source: block.blocker, card: block.attacker, amount: power });
    }
    for (const hit of hits) {
      const source = game.cards[hit.source];
      if (!source) continue;
      const dealt = inflictDamage(game, source, hit.card ?? hit.player, hit.amount, { combat: true });
      if (dealt > 0 && hit.player && game.monarch === hit.player && source.owner !== hit.player) {
        addLog(game, `${game.players[source.owner].name} wird durch Kampfschaden zum Monarchen.`);
        setMonarch(game, source.owner);
      }
      if (dealt > 0 && hit.player && game.initiative === hit.player && source.owner !== hit.player) takeInitiative(game, source.owner, MECH);
      if (dealt > 0 && hit.player) {
        game.turn.combatHits = [...(game.turn.combatHits ?? []), { source: source.id, owner: source.owner, dragon: hasSubtype(defOf(game, source), "dragon"), player: hit.player, words: subtypesOf(defOf(game, source)), ...(source.cmd ? { cmd: true } : {}), ...(defOf(game, source).types.legendary ? { legendary: true } : {}) }];
        for (const wrath of game.players[hit.player].vengeance ?? []) {
          game.triggerQueue.push({ controller: hit.player, source: wrath.source, sourceName: wrath.name, subjectCard: source.id, trigger: { event: "vengeance", text: wrath.name, effects: wrath.effects, specs: [], unparsed: [], summary: "Zerstört die Kreatur und erzeugt einen Spielstein." } });
        }
        fireGlobal(game, "creatureDealsCombatDamage", source);
        fireGlobal(game, "creaturesDealDamage", source); // je Auslöser höchstens einmal pro Kampfschaden (siehe fireGlobal)
        fireTriggers(game, source, "dealsCombatDamage", hit.player);
        for (const item of game.triggerQueue) if (item.source === source.id && item.trigger.event === "dealsCombatDamage" && item.damage === undefined) item.damage = dealt; // „that much damage“
        for (const other of Object.values(game.cards)) {
          if (other.attachedTo !== source.id || !onBattlefield(game, other.id)) continue;
          for (const trigger of defOf(game, other).rules?.triggers ?? []) {
            if (trigger.event === "equippedDealsCombatDamage") game.triggerQueue.push({ controller: other.owner, source: other.id, subjectCard: source.id, sourceName: defOf(game, other).name, trigger });
          }
        }
      }
    }
    if (hits.length > 0) {
      const summary = hits
        .map(hit => `${nameOf(game, hit.source)} → ${hit.card ? nameOf(game, hit.card) : game.players[hit.player].name}: ${hit.amount}`)
        .join(", ");
      addLog(game, `Kampfschaden${firstStrikeStep ? " (Erstschlag)" : ""}: ${summary}.`);
    }
    checkStateBased(game, now);
    for (const userId of game.seats) checkElimination(game, userId, now);
  };

  if (stepNeeded) runStep(true);
  if (game.phase === "playing") runStep(false);
}

/** Muss `checkStateBased` bei irgendeiner Karte eingreifen? (schneller Vorabblick, meist nicht) */
const anyCritical = game => game.seats.some(userId => game.players[userId].battlefield.some(id => {
  const card = game.cards[id];
  if (!card) return false;
  const def = defOf(game, card);
  if (card.attachedTo && (game.players[card.attachedTo] ? game.players[card.attachedTo].eliminated : !game.cards[card.attachedTo] || !onBattlefield(game, card.attachedTo))) return true;
  if ((def.rules?.needsPermanent && !card.needQueued) || def.rules?.reaches) return true;
  if (def.types.planeswalker && def.loyalty !== null && counterOf(card, "loyalty") <= 0) return true;
  if (!def.types.creature || card.faceDown || card.pendingClone) return false;
  const toughness = toughnessOf(game, card);
  return toughness <= 0 || card.damage >= toughness || Boolean(card.deathtouched && card.damage > 0);
}));

/** Die erste Gruppe gleichnamiger legendärer Permanents eines Spielers. */
function legendGroup(game, userId) {
  const byName = new Map();
  let free = false;
  for (const id of game.players[userId].battlefield) {
    const def = defOf(game, game.cards[id]);
    if (def.rules?.noLegendRule) free = true;
    if (def.types.legendary) byName.set(def.name, [...(byName.get(def.name) ?? []), id]);
  }
  return free ? undefined : [...byName.values()].find(ids => ids.length > 1);
}

/** Zustandsbasierte Aktionen: Kreaturen mit tödlichem Schaden oder Widerstandskraft 0, Planeswalker ohne Loyalität. */
function checkStateBased(game, now) {
  void now;
  checkBlessing(game);
  if (gameUses(game, "engines", rules => rules.engines)) startEngines(game, MECH);
  if (gameUses(game, "dayNight", rules => rules.daybound || rules.nightbound || rules.dayStart)) syncDay(game, MECH);
  if (Object.values(game.defs).some(def => def.back)) sweepFaces(game, MECH);
  refreshShapes(game);
  for (let pass = 0; pass < 10; pass += 1) {
    settleTokens(game, MECH);
    sweepGraveyards(game, MECH);
    let changed = applyAuraControl(game);
    if (sweepLeases(game, MECH)) changed = true;
    if (sweepWhile(game, MECH)) {
      changed = true;
      refreshShapes(game);
    }
    if (reading(() => anyCritical(game))) for (const userId of game.seats) {
      for (const id of [...game.players[userId].battlefield]) {
        const card = game.cards[id];
        if (!card) continue;
        const def = defOf(game, card);
        let dies = false;
        let destroyed = false; // tödlicher Schaden zerstört, Widerstandskraft 0 nicht
        if (def.types.creature && !card.faceDown && !card.pendingClone) { // ein Klon wählt seine Kopie beim Eintritt
          const toughness = toughnessOf(game, card);
          if (toughness <= 0) dies = true;
          else if (!hasKeyword(game, card, "indestructible") && (card.damage >= toughness || (card.deathtouched && card.damage > 0))) dies = destroyed = true;
        }
        if (def.types.planeswalker && def.loyalty !== null && counterOf(card, "loyalty") <= 0) dies = true;
        if (card.attachedTo && (game.players[card.attachedTo] ? game.players[card.attachedTo].eliminated : !game.cards[card.attachedTo] || !onBattlefield(game, card.attachedTo))) {
          card.attachedTo = null;
          if (card.mask === "bestow") {
            delete card.mask; // Bestow: ohne Träger wieder eine Kreatur
            refreshShapes(game);
            addLog(game, `${nameOf(game, card.id)} ist wieder eine Kreatur.`);
            changed = true;
          } else if (def.rules?.aura) dies = true; // eine Aura ohne Ziel kommt auf den Friedhof
        }
        if (def.rules?.needsPermanent && !card.needQueued && validTargets(game, def.rules.needsPermanent, userId, { colors: [], id }, { counting: true }).every(other => game.cards[other].owner !== userId)) {
          // „When you control no Islands, sacrifice ~“
          card.needQueued = true;
          game.triggerQueue.push({ controller: userId, source: id, sourceName: def.name, trigger: { event: "state", text: def.name, effects: [{ type: "sacrificeSelf" }], specs: [], unparsed: [], summary: "Die Bedingung ist nicht mehr erfüllt: wird geopfert." } });
        }
        for (const [at, rule] of (def.rules?.reaches ?? []).entries()) {
          // „When ~ has twenty or more charge counters on it, …“ / „When you control seven or more Thrulls, sacrifice ~“
          const count = rule.counter ? counterOf(card, rule.counter) : game.players[userId].battlefield.filter(other => hasSubtype(defOf(game, game.cards[other]), rule.subtype)).length;
          const key = `reached${at}`;
          if (count < rule.n) delete card[key];
          else if (!card[key]) {
            card[key] = true;
            game.triggerQueue.push({ controller: userId, source: id, sourceName: def.name, trigger: { event: "state", text: def.name, effects: rule.effects, specs: [], unparsed: [], summary: "Die nötige Anzahl ist erreicht." } });
          }
        }
        if (destroyed && umbraSaves(game, card)) {
          changed = true;
          continue;
        }
        if (dies && card.regen && def.types.creature) {
          card.regen = false;
          card.tapped = true;
          card.damage = 0;
          card.deathtouched = false;
          if (game.combat) {
            game.combat.attackers = game.combat.attackers.filter(a => a.id !== card.id);
            game.combat.blocks = game.combat.blocks.filter(b => b.blocker !== card.id && b.attacker !== card.id);
          }
          addLog(game, `${def.name} regeneriert (getappt, Schaden entfernt).`);
          changed = true;
          continue;
        }
        if (dies) {
          addLog(game, `${def.name} (${game.players[userId].name}) kommt auf den Friedhof.`);
          toGraveyard(game, card);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  // Legendenregel: gleichnamige legendäre Permanents eines Spielers – er behält eines.
  if (!game.choice) {
    for (const userId of game.seats) {
      const group = reading(() => legendGroup(game, userId));
      if (group) {
        game.choice = {
          userId,
          kind: "cards",
          prompt: `Legendenregel: Wähle ${nameOf(game, group[0])}, die du behältst (die anderen kommen auf den Friedhof).`,
          options: group,
          min: 1,
          max: 1,
          step: { type: "legend", group },
          queue: [],
          ctx: null
        };
        break;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Kartentext-Engine: Ziele, Effekte, Auslöser, Fähigkeiten, Auswahlen
// ---------------------------------------------------------------------------

const SPELL_KINDS = new Set(["spell", "creatureSpell", "noncreatureSpell", "instantOrSorcerySpell", "ability", "spellOrAbility"]);

function typeMatches(def, what) {
  switch (what) {
    case "basic land": return def.types.basicLand;
    case "land": return def.types.land;
    case "creature": return def.types.creature;
    case "artifact": return def.types.artifact;
    case "enchantment": return def.types.enchantment;
    case "planeswalker": return def.types.planeswalker;
    case "instant": return def.types.instant;
    case "sorcery": return def.types.sorcery;
    case "permanent": return !def.types.instant && !def.types.sorcery;
    default:
      // „forest“, „plains|island“, „knight|legendary artifact“, „noncreature, nonland“: Wörter der Typzeile
      if (what === undefined || what === "card") return true;
      return String(what).split("|").some(part => part.replace(/^an? /, "").split(/,? /).every(word => {
        const [, not, plain] = word.match(/^(non-?)?(.+)$/);
        return plain === "card" || (plain === "permanent" ? !def.types.instant && !def.types.sorcery : new RegExp(`\\b${plain}\\b`, "i").test(def.typeLine ?? "")) !== Boolean(not);
      }));
  }
}

/** Passt eine Karte (außerhalb des Schlachtfelds) zu einem Kartenfilter (siehe parseCardFilter)? */
function cardFilterOk(def, filter) {
  const types = def.types;
  if (filter.anyOf && !filter.anyOf.some(part => cardFilterOk(def, part))) return false;
  if (filter.allTypes?.some(type => !types[type])) return false;
  if (filter.basic !== undefined && Boolean(types.basicLand) !== filter.basic) return false;
  if (filter.snow && !/\bSnow\b/.test(def.typeLine ?? "")) return false;
  if (filter.colorless && colorsOfDef(def).length > 0) return false;
  if (filter.multicolored && colorsOfDef(def).length < 2) return false;
  if (filter.monocolored && colorsOfDef(def).length !== 1) return false;
  if (filter.named && String(def.name).toLowerCase() !== filter.named) return false;
  if (filter.keyword && !(def.keywords ?? []).some(word => word.toLowerCase() === filter.keyword)) return false;
  if (filter.toughnessMax !== undefined && (def.toughness ?? 0) > filter.toughnessMax) return false;
  if (filter.toughnessMin !== undefined && (def.toughness ?? 0) < filter.toughnessMin) return false;
  if (filter.anyTypes && !filter.anyTypes.some(type => types[type])) return false;
  if (filter.permanent && (types.instant || types.sorcery)) return false;
  if (filter.nonTypes?.some(type => types[type])) return false;
  if (filter.subtypes && !filter.subtypes.some(word => hasSubtype(def, word))) return false;
  if (filter.nonSubtypes?.some(word => hasSubtype(def, word))) return false;
  if (filter.historic && !(types.legendary || types.artifact || /\bSaga\b/.test(def.typeLine ?? ""))) return false;
  if (filter.legendary === true && !types.legendary) return false;
  if (filter.legendary === false && types.legendary) return false;
  if (filter.colors && !colorsOfDef(def).some(color => filter.colors.includes(color))) return false;
  if (filter.mvMax !== undefined && (def.manaValue ?? 0) > filter.mvMax) return false;
  if (filter.mvMin !== undefined && (def.manaValue ?? 0) < filter.mvMin) return false;
  if (filter.powerMax !== undefined && (def.power ?? 0) > filter.powerMax) return false;
  if (filter.powerMin !== undefined && (def.power ?? 0) < filter.powerMin) return false;
  return true;
}

/** Passt ein gewirkter Zauber zum Filter von „Whenever you cast a <Filter> spell“? */
/** „Creatures you control can't have -1/-1 counters put on them.“ */
const minusBarred = (game, card) => gameUses(game, "noMinus", rules => rules.noMinus) && (game.players[card.owner]?.battlefield ?? []).some(id => defOf(game, game.cards[id]).rules?.noMinus) && defOf(game, card).types.creature;
/** Marken auf Spielern (Gift, Energie, Erfahrung): „put twice that many …“, „you get that many plus one“. */
function playerCounters(game, byId, toId, n) {
  if (n <= 0 || !gameUses(game, "playerCounters", rules => rules.playerCounters)) return n;
  const mods = game.seats.flatMap(seat => game.players[seat].battlefield.flatMap(id => (defOf(game, game.cards[id]).rules?.playerCounters ?? []).filter(mod => (!mod.by || byId === seat) && (!mod.to || toId === seat))));
  return (n + mods.reduce((sum, mod) => sum + (mod.plus ?? 0), 0)) * mods.reduce((mult, mod) => mult * (mod.mult ?? 1), 1);
}
/** „Whenever a creature dies this turn, …“ wirkt als Emblem, das mit dem Zug verschwindet. */
function dropTurnEmblems(game) {
  for (const seat of game.seats) {
    const { battlefield } = game.players[seat];
    for (const id of battlefield.filter(other => game.cards[other]?.turnEmblem)) {
      battlefield.splice(battlefield.indexOf(id), 1);
      game.emblems = (game.emblems ?? []).filter(def => def !== game.cards[id].def);
      delete game.xdefs[game.cards[id].def];
      delete game.cards[id];
    }
  }
}
function noteDestroyed(ctx, card, holder, plain = false) {
  ctx.destroyedCount = (ctx.destroyedCount ?? 0) + 1;
  ctx.destroyedIds = [...(ctx.destroyedIds ?? []), card.id];
  ctx.destroyedOf = { ...(ctx.destroyedOf ?? {}), [holder]: (ctx.destroyedOf?.[holder] ?? 0) + 1 };
  if (!card.token && !plain) ctx.destroyedNontoken = (ctx.destroyedNontoken ?? 0) + 1;
}
function spellCounterable(game, item) {
  const def = defOf(game, game.cards[item.cardId]);
  const caster = game.players[item.controller];
  if (caster.sureTurn?.turn === game.turn.number && (!caster.sureTurn.types || caster.sureTurn.types.some(type => def.types[type]))) return false;
  if (item.sure || sureNow(game, item, def, MECH) || def.rules?.uncounterable || caster.noCounterTurn === game.turn.number) return false;
  if (gameUses(game, "nothingCountered", rules => rules.nothingCountered) && game.seats.some(seat => game.players[seat].battlefield.some(id => defOf(game, game.cards[id]).rules?.nothingCountered))) return false;
  return !caster.battlefield.some(id => {
    const filter = defOf(game, game.cards[id]).rules?.spellsUncounterable;
    return filter && castFilterOk(def, filter);
  });
}

function castFilterOk(def, filter) {
  if (filter.anyOf) return filter.anyOf.some(part => castFilterOk(def, part));
  if (filter.allTypes?.some(type => !def.types[type])) return false;
  if (filter.anyTypes && !filter.anyTypes.some(type => def.types[type])) return false;
  if (filter.nonTypes?.some(type => def.types[type])) return false;
  if (filter.subtypes && !filter.subtypes.some(word => hasSubtype(def, word))) return false;
  if (filter.nonSubtypes?.some(word => hasSubtype(def, word))) return false;
  if (filter.legendary && !def.types.legendary) return false;
  if (filter.historic && !(def.types.legendary || def.types.artifact || /\bSaga\b/.test(def.typeLine ?? ""))) return false;
  const colors = colorsOfDef(def);
  if (filter.multicolored && colors.length < 2) return false;
  if (filter.colors && !filter.colors.some(color => colors.includes(color))) return false;
  if (filter.colorless && colors.length > 0) return false;
  if (filter.keyword && !(def.keywords ?? []).some(word => word.toLowerCase() === filter.keyword)) return false;
  if (filter.mvMin !== undefined && (def.manaValue ?? 0) < filter.mvMin) return false;
  if (filter.mvMax !== undefined && (def.manaValue ?? 0) > filter.mvMax) return false;
  if (filter.powerMin !== undefined && (def.power ?? 0) < filter.powerMin) return false;
  if (filter.powerMax !== undefined && (def.power ?? 0) > filter.powerMax) return false;
  if (filter.hasX && !/\{X\}/.test(def.manaCost ?? "")) return false;
  return true;
}

/** Passt das auslösende Permanent zum Filter eines allgemeinen Auslösers (Typ der Zielangabe plus Filter)? */
function subjectMatches(game, card, spec, source) {
  const types = defOf(game, card).types;
  const kind = spec.kind === "myCreature" ? "creature" : spec.kind;
  if (kind !== "permanent" && !types[kind]) return false;
  return passesSpecFilter(game, card.id, spec, source.owner, source);
}

/** „with mana value X or less“: X steht beim Wirken fest; für die Vorschau (noch kein X) gilt jedes Ziel als möglich. */
function withinLimit(game, card, def, limit, controller, src) {
  const n = limit.q === "X" ? src?.x ?? game.cards[src?.id]?.enterX : evalQuantity(game, { controller, source: src?.id ?? null, targets: [], subject: src?.subject, subjectCard: src?.subjectCard }, limit.q);
  if (n === undefined) return true;
  const value = limit.of === "mv" ? def.manaValue ?? 0 : limit.of === "power" ? powerOf(game, card) : toughnessOf(game, card);
  return limit.op === "lte" ? value <= n : limit.op === "gte" ? value >= n : value === n;
}

/** Beziehung zwischen zwei Zielen („that shares a card type with it“, „with equal or lesser mana value“). */
function relatedTargets(game, rel, id, otherId) {
  const [card, other] = [game.cards[id], game.cards[otherId]];
  if (!card || !other) return false;
  const [def, base] = [defOf(game, card), defOf(game, other)];
  if (rel.kind === "mv") return (def.manaValue ?? 0) <= (base.manaValue ?? 0);
  if (rel.kind === "kin") return String(def.typeLine ?? "").split("—")[1]?.trim().split(/\s+/).some(word => word && hasSubtype(base, word)) || (Boolean(def.rules?.changeling) && Boolean(String(base.typeLine ?? "").split("—")[1]?.trim()));
  if (rel.kind === "power") return powerOf(game, card) <= powerOf(game, other);
  return ["artifact", "battle", "creature", "enchantment", "land", "planeswalker"].some(type => def.types[type] && base.types[type]);
}

/** Zusätzliche Bedingungen einer Zielangabe („nonblack“, „tapped“, „an opponent controls“, „with power 4 or greater“ …). */
/** „Modified“ (Regel 700.9): Marken, eigene Auren oder Ausrüstung. */
const isModified = (game, card) => Object.values(card.counters ?? {}).some(n => n > 0) || game.seats.some(seat => game.players[seat].battlefield.some(id => {
  const other = game.cards[id];
  return other.attachedTo === card.id && (hasSubtype(defOf(game, other), "equipment") || (hasSubtype(defOf(game, other), "aura") && other.owner === card.owner));
}));
function passesSpecFilter(game, id, spec, controller, src) {
  const card = game.cards[id];
  const def = defOf(game, card);
  if (def.types.emblem) return false; // Embleme sind keine Permanents
  if (spec.another && src?.id === id) return false;
  if (spec.modified && !isModified(game, card)) return false;
  if (spec.pumped && !(def.types.creature && powerOf(game, card) > (def.power ?? 0))) return false;
  if (spec.fam && !famFits(game, card, def, spec.fam, controller, src, MECH)) return false;
  if (spec.peak && !peakFits(game, card, def, spec.peak, MECH)) return false;
  if (spec.colorless && colorsOfDef(def).length > 0) return false;
  if (spec.tones && (spec.tones === "many" ? colorsOfDef(def).length < 2 : colorsOfDef(def).length !== 1)) return false;
  if (spec.enchanted !== undefined && spec.enchanted !== Object.values(game.cards).some(other => other.attachedTo === id && onBattlefield(game, other.id) && hasSubtype(defOf(game, other), "aura"))) return false;
  if (spec.sumMax !== undefined && powerOf(game, card) + toughnessOf(game, card) > spec.sumMax) return false;
  if (spec.either && ![powerOf(game, card), toughnessOf(game, card)].some(value => (spec.either.op === "gte" ? value >= spec.either.n : value <= spec.either.n))) return false;
  if (spec.landNonbasic && def.types.basicLand && !def.types.artifact && !def.types.enchantment) return false;
  if (spec.chosenType || spec.notChosenType) {
    // „of the chosen type“: Die Wahl steht auf der Quelle
    const word = game.cards[src?.id]?.chosenType;
    if (!word || hasSubtype(def, word) !== Boolean(spec.chosenType)) return false;
  }
  if (spec.owned && (card.origOwner ?? card.owner) !== controller) return false;
  if (spec.notOwned && (card.origOwner ?? card.owner) === controller) return false;
  if (spec.limit && !withinLimit(game, card, def, spec.limit, controller, src)) return false;
  if (spec.inCombat && !game.combat?.attackers.some(a => a.id === id) && !game.combat?.blocks.some(b => b.blocker === id)) return false;
  if (spec.damaged && card.hitTurn !== game.turn.number) return false;
  if (spec.weaker && !(game.cards[src?.id] && powerOf(game, card) < powerOf(game, game.cards[src.id]))) return false;
  if (spec.nonbasic && def.types.basicLand) return false;
  if (spec.basic && !def.types.basicLand) return false;
  if (spec.snow && !/\bSnow\b/.test(def.typeLine ?? "")) return false;
  if (spec.notAttacking && game.combat?.attackers.some(a => a.id === id)) return false;
  if (spec.equipped && !Object.values(game.cards).some(other => other.attachedTo === id && onBattlefield(game, other.id) && hasSubtype(defOf(game, other), "equipment"))) return false;
  if (spec.historic && !(def.types.legendary || def.types.artifact || /\bSaga\b/.test(def.typeLine ?? ""))) return false;
  if (spec.mv && (spec.mv.op === "gte" ? (def.manaValue ?? 0) < spec.mv.n : (def.manaValue ?? 0) > spec.mv.n)) return false;
  if (spec.token === true && !card.token) return false;
  if (spec.token === false && card.token) return false;
  if (spec.oppIndex !== undefined) {
    // „for each opponent, … up to one target … that player controls“: Ziel Nr. i gehört dem i-ten Gegner (Sitzreihenfolge)
    const seats = game.seats;
    const start = seats.indexOf(controller);
    const opponents = [...seats.slice(start + 1), ...seats.slice(0, start)].filter(id => !game.players[id].eliminated);
    if (card.owner !== opponents[spec.oppIndex]) return false;
  }
  if (spec.counter && !(spec.counter === "any" ? Object.values(card.counters ?? {}).some(value => value > 0) : (card.counters?.[spec.counter] ?? 0) > 0)) return false;
  if (spec.noKeyword && hasKeyword(game, card, spec.noKeyword)) return false;
  if (spec.enteredThisTurn && !(card.sinceSeq > (game.players[game.turn.active]?.turnStartSeq ?? 0))) return false;
  if (spec.subtypes && !spec.subtypes.some(word => hasSubtype(def, word))) return false;
  if (spec.nonSubtypes?.some(word => hasSubtype(def, word))) return false;
  if (spec.ctrl === "opp" && card.owner === controller) return false;
  if (spec.ctrl === "subject" && card.owner !== src?.subject) return false;
  if (spec.ctrl === "you" && card.owner !== controller) return false;
  if (spec.tapped === true && !card.tapped) return false;
  if (spec.commander && !card.cmd) return false;
  if (spec.creatureTapped && !card.tapped && !def.types.artifact && !def.types.enchantment) return false;
  if (spec.defending) {
    const entry = game.combat?.attackers.find(attacker => attacker.id === src?.id);
    if (!entry || attackTargetOwner(game, entry.target) !== card.owner) return false;
  }
  // „When you do, … with power less than ~'s power“: der +1/+1-Marker desselben Auslösers liegt bei der Zielwahl noch nicht auf der Quelle
  if (spec.weakerThanSource && !(game.cards[src?.id] && powerOf(game, card) < powerOf(game, game.cards[src.id]) + 1)) return false;
  if (spec.tapped === false && card.tapped) return false;
  if (spec.attacking && !game.combat?.attackers.some(a => a.id === id)) return false;
  if (spec.attackingYou && !game.combat?.attackers.some(a => a.id === id && attackTargetOwner(game, a.target) === controller)) return false;
  if (spec.blocking && !game.combat?.blocks.some(b => b.blocker === id)) return false;
  if (spec.nonColors?.length > 0 && colorsOfDef(def).some(color => spec.nonColors.includes(color))) return false;
  if (spec.colors?.length > 0 && !colorsOfDef(def).some(color => spec.colors.includes(color))) return false;
  if (spec.nonTypes?.some(type => def.types[type])) return false;
  if (spec.anyTypes && !spec.anyTypes.some(type => def.types[type]) && !(spec.orSubtype && [spec.orSubtype].flat().some(word => hasSubtype(def, word)))) return false;
  if (spec.types?.some(type => !def.types[type])) return false;
  if (spec.legendary === true && !def.types.legendary) return false;
  if (spec.legendary === false && def.types.legendary) return false;
  if (spec.keyword && !hasKeyword(game, card, spec.keyword)) return false;
  if (spec.stat) {
    const value = spec.stat.of === "power" ? powerOf(game, card) : toughnessOf(game, card);
    if (spec.stat.op === "gte" ? value < spec.stat.n : value > spec.stat.n) return false;
  }
  return true;
}

/** Gültige Ziele (Karten-IDs, Spieler-IDs oder Stapel-IDs) für eine Zielangabe. */
function validTargets(game, spec, controller, src = { colors: [], id: null }, options = {}) {
  const found = targetsOf(game, spec, controller, src, options);
  return spec.another && /^gy/.test(spec.kind) ? found.filter(id => id !== src?.id) : found; // „another target card from your graveyard“
}
function targetsOf(game, spec, controller, src = { colors: [], id: null }, { counting = false } = {}) {
  if (spec.idle) return [];
  const players = counting ? alive(game) : alive(game).filter(id => !playerWarded(game, id, controller) && !guardsOf(game, id).some(guard => guard.protect || (id !== controller && guard.hexColors?.some(color => src?.colors?.includes(color)))));
  const battlefield = [];
  for (const userId of game.seats) {
    for (const id of game.players[userId].battlefield) {
      const card = game.cards[id];
      const def = defOf(game, card);
      if (!counting && card.owner !== controller && keywordsOfCard(game, card).some(keyword => keyword === "hexproof" || keyword === "shroud")) continue; // Zählen ist kein Anvisieren
      if (!counting && card.owner !== controller && guardsOf(game, card.owner).some(guard => guard.ids?.includes(id) && guard.hexColors?.some(color => src?.colors?.includes(color)))) continue; // „hexproof from blue“
      if ((src?.def || (src?.colors?.length ?? 0) > 0) && protectedFrom(game, card, src.colors ?? [], src.def, src.def ? Boolean(src.def.types.instant || src.def.types.sorcery || (src.id && game.cards[src.id] && !onBattlefield(game, src.id) && hasSubtype(src.def, "aura"))) : undefined)) continue;
      battlefield.push({ id, def });
    }
  }
  const pick = predicate => battlefield.filter(item => predicate(item.def.types) && passesSpecFilter(game, item.id, spec, controller, src)).map(item => item.id);
  switch (spec.kind) {
    case "player": return players;
    case "opponent": return players.filter(id => id !== controller);
    case "creature": return pick(t => t.creature);
    case "myCreature": return battlefield.filter(item => item.def.types.creature && game.cards[item.id].owner === controller && passesSpecFilter(game, item.id, spec, controller, src)).map(item => item.id);
    case "gyAny": return [...game.players[controller].graveyard];
    case "gyAnyPlayer": return game.seats.flatMap(id => game.players[id].graveyard);
    case "gyFilter": {
      if (spec.zone === "defending" || spec.zone === "subject") {
        const whose = game.players[partyIds(game, { k: spec.zone }, { controller, source: src?.id ?? null, subject: src?.subject, targets: [] })[0]] ?? null;
        return (whose?.graveyard ?? []).filter(id => cardFilterOk(defOf(game, game.cards[id]), spec.filter));
      }
      let pool = spec.zone === "you" ? game.players[controller].graveyard : game.seats.filter(id => spec.zone === "any" || id !== controller).flatMap(id => game.players[id].graveyard);
      if (spec.oppIndex !== undefined) {
        const start = game.seats.indexOf(controller);
        const opponents = [...game.seats.slice(start + 1), ...game.seats.slice(0, start)].filter(id => !game.players[id].eliminated);
        pool = game.players[opponents[spec.oppIndex]]?.graveyard ?? [];
      }
      const filter = spec.filter.mvMaxQ ? { ...spec.filter, mvMax: evalQuantity(game, { controller, source: src?.id ?? null, targets: [] }, spec.filter.mvMaxQ) } : spec.filter;
      return pool.filter(id => cardFilterOk(defOf(game, game.cards[id]), filter) && !(spec.belowSubject && !((defOf(game, game.cards[id]).manaValue ?? 0) < (game.cards[src?.subjectCard] ? defOf(game, game.cards[src.subjectCard]).manaValue ?? 0 : 0))) && !(spec.another && src?.id === id) && !(spec.diedThisTurn && game.cards[id].diedTurn !== game.turn.number));
    }
    case "gyLandAny": return game.seats.flatMap(id => game.players[id].graveyard).filter(id => defOf(game, game.cards[id]).types.land);
    case "gyInstSorcAny": return game.seats.flatMap(id => game.players[id].graveyard).filter(id => defOf(game, game.cards[id]).types.instant || defOf(game, game.cards[id]).types.sorcery);
    case "gyCreatureAny": return game.seats.flatMap(id => game.players[id].graveyard).filter(id => defOf(game, game.cards[id]).types.creature);
    case "gyInstSorc":
      return game.players[controller].graveyard.filter(id => {
        const def = defOf(game, game.cards[id]);
        return (spec.onlyInstant ? def.types.instant : def.types.instant || def.types.sorcery) && !(spec.mvMax !== undefined && (def.manaValue ?? 0) > spec.mvMax);
      });
    case "gyCreature":
    case "gyArtifact":
    case "gyEnchantment":
    case "gyLand":
    case "gyPermanent": {
      const what = spec.kind.slice(2).toLowerCase();
      return game.players[controller].graveyard.filter(id => {
        const def = defOf(game, game.cards[id]);
        if (spec.mvMax !== undefined && (def.manaValue ?? 0) > spec.mvMax) return false;
        if (spec.mvOfSubject && (def.manaValue ?? 0) !== (game.cards[src?.subjectCard] ? defOf(game, game.cards[src.subjectCard]).manaValue ?? 0 : -1)) return false;
        if (spec.powerMax !== undefined && (def.power ?? 0) > spec.powerMax) return false;
        if (spec.subtypes && !spec.subtypes.some(word => hasSubtype(def, word))) return false;
        return what === "permanent" ? !def.types.instant && !def.types.sorcery : typeMatches(def, what);
      });
    }
    case "playerOrPlaneswalker": return [...players, ...pick(t => t.planeswalker)];
    case "playerOrBattle": return [...players, ...pick(t => t.battle)];
    case "opponentOrBattle": return [...players.filter(id => id !== controller), ...pick(t => t.battle)];
    case "opponentOrPlaneswalker": return [...players.filter(id => id !== controller), ...pick(t => t.planeswalker)];
    case "planeswalker": return pick(t => t.planeswalker);
    case "artifact": return pick(t => t.artifact);
    case "enchantment": return pick(t => t.enchantment);
    case "land": return pick(t => t.land);
    case "permanent": return battlefield.filter(item => passesSpecFilter(game, item.id, spec, controller, src)).map(item => item.id);
    case "nonland": return pick(t => !t.land);
    case "creatureOrPlaneswalker": return pick(t => t.creature || t.planeswalker);
    case "artifactOrEnchantment": return pick(t => t.artifact || t.enchantment);
    case "any": return [...players, ...pick(t => t.creature || t.planeswalker || t.battle)];
    default:
      if (SPELL_KINDS.has(spec.kind)) {
        return game.stack
          .filter(item => {
            // „Counter target activated or triggered ability“ / „spell, activated ability, or triggered ability“
            if (spec.rare === "redirectable" && !(src?.id && MECH.redirectSlot(game, item, src.id) >= 0)) return false;
            if (spec.rare === "notFromHand" && (item.kind !== "spell" || (item.fromHand && game.cards[item.cardId]?.owner === item.controller && !game.cards[item.cardId]?.origOwner))) return false;
            if (spec.singleTarget && (item.targets ?? []).filter(Boolean).length !== 1) return false;
            if (spec.ctrl && (spec.ctrl === "you") !== (item.controller === controller)) return false;
            if (spec.aims && spec.kind === "spellOrAbility" && !(item.targets ?? []).some(id => (id === controller && spec.aimsYou) || (game.cards[id] && onBattlefield(game, id) && validTargets(game, spec.aims, controller, src, { counting: true }).includes(id)))) return false;
            if (item.kind === "ability" && (spec.kind === "ability" || spec.kind === "spellOrAbility")) {
              if (spec.act && (spec.act === "activated") !== Boolean(item.activated)) return false;
              return !spec.from || Boolean(game.cards[item.source] && subjectMatches(game, game.cards[item.source], spec.from, { owner: controller, id: src?.id }));
            }
            if (spec.kind === "ability") return false;
            if (spec.spellTypes && item.cardId && !spec.spellTypes.some(type => defOf(game, game.cards[item.cardId])?.types[type])) return false;
            if (item.kind !== "spell" || !game.cards[item.cardId]) return false;
            if (spec.aims && !(item.targets ?? []).some(id => (id === controller && (spec.aims.you || spec.aimsYou)) || (!spec.aims.you && game.cards[id] && onBattlefield(game, id) && validTargets(game, spec.aims, controller, src, { counting: true }).includes(id)))) return false;
            if (spec.filter) return castFilterOk(defOf(game, game.cards[item.cardId]), spec.filter);
            const t = defOf(game, game.cards[item.cardId]).types;
            if (spec.kind === "creatureSpell") return t.creature;
            if (spec.kind === "noncreatureSpell") return !t.creature;
            if (spec.kind === "instantOrSorcerySpell") return t.instant || t.sorcery;
            return true;
          })
          .map(item => item.sid);
      }
      return [];
  }
}

/** Ziele, die es nur mit (`when: "kicked"`) oder nur ohne Kicker (`"plain"`) gibt: im anderen Fall bleiben sie leer. */
const kickSpecs = (specs, kicked) => (specs.some(spec => spec.when) ? specs.map(spec => (spec.when && (spec.when === "kicked") !== Boolean(kicked) ? { ...spec, optional: true, idle: true } : spec)) : specs);

const targetOptions = (game, specs, controller, src) => specs.map(spec => ({ kind: spec.kind, options: validTargets(game, spec, controller, src), ...(spec.optional ? { optional: true } : {}), ...(spec.limitGroup !== undefined ? { group: spec.limitGroup, max: Math.min(MAX_TARGET_VIEW, targetLimit(game, spec, controller, src)) } : {}) }));
const MAX_TARGET_VIEW = 99;

/** „up to X target …“: Wie viele Ziele der Gruppe dürfen höchstens gewählt werden? */
function targetLimit(game, spec, controller, src) {
  if (spec.limitQ === "X") return src?.x ?? game.cards[src?.id]?.enterX ?? Infinity;
  return spec.limitQ ? evalQuantity(game, { controller, source: src?.id ?? null, targets: [] }, spec.limitQ) : Infinity;
}

function targetsLegal(game, specs, targets, controller, src, { checkLimit = true } = {}) {
  if (!Array.isArray(targets) || targets.length !== specs.length) return false;
  if (checkLimit) {
    for (const group of new Set(specs.filter(spec => spec.limitGroup !== undefined).map(spec => spec.limitGroup))) {
      const indexes = specs.map((spec, index) => (spec.limitGroup === group ? index : -1)).filter(index => index !== -1);
      const chosen = indexes.map(index => targets[index]).filter(id => id !== "");
      if (chosen.length > targetLimit(game, specs[indexes[0]], controller, src) || new Set(chosen).size !== chosen.length) return false; // je Ziel-Wort verschiedene Ziele
      if (specs[indexes[0]].distinctControllers) {
        const owners = chosen.map(id => game.cards[id]?.owner);
        if (new Set(owners).size !== owners.length) return false; // „with different controllers“
      }
    }
  }
  if (specs.some((spec, index) => spec.rel && targets[index] !== "" && !relatedTargets(game, spec.rel, targets[index], targets[spec.rel.to]))) return false;
  if (specs.some((spec, index) => spec.notSame !== undefined && targets[index] !== "" && [spec.notSame].flat().some(other => targets[index] === targets[other]))) return false; // „another target creature“
  // Aufgeteilter Schaden: ein Ziel darf mehrere Punkte bekommen, aber nicht zu viele verschiedene Ziele
  if (checkLimit && specs.some(spec => spec.shareMost)) {
    const most = specs.find(spec => spec.shareMost);
    if (new Set(targets.filter((_, index) => specs[index].share === most.share)).size > most.shareMost) return false;
  }
  return specs.every((spec, index) => (spec.optional && targets[index] === "") || validTargets(game, spec, controller, src).includes(targets[index]));
}

/**
 * Regel 608.2b beim Auflösen: Ein Zauber verpufft nur, wenn alle seine Ziele ungültig sind. Einzelne ungültige Ziele
 * fallen weg (leer wie ein nicht gewähltes optionales Ziel), der Rest wirkt normal.
 */
function dropIllegal(game, specs, holder, controller, src) {
  const targets = holder.targets ?? [];
  if (!Array.isArray(targets) || targets.length !== specs.length) return false;
  if (holder.x !== undefined) src = { ...src, x: holder.x };
  const legal = targets.map((id, index) => (id === "" ? specs[index].optional === true : validTargets(game, specs[index], controller, src).includes(id)));
  if (legal.every(Boolean)) return true;
  if (!targets.some((id, index) => id !== "" && legal[index])) return false;
  holder.targets = targets.map((id, index) => (legal[index] ? id : ""));
  return true;
}

/** Spielstein, der eine Karte kopiert (Encore, Eternalize, Embalm). */
/** Definition einer Kopie mit Ausnahmen (nicht legendär, andere Stärke, zusätzliche Typen, Schlüsselwörter, Farbe). */
/** Ausnahmen, die Typen, Untertypen oder Farben der Vorlage selbst ändern (copyText.js). */
function richCopy(base, mods) {
  const types = { ...base.types };
  let [front, back = ""] = String(base.typeLine ?? "").split(" — ");
  for (const type of mods.addTypes ?? []) {
    if (!types[type]) front = `${front} ${type[0].toUpperCase()}${type.slice(1)}`;
    types[type] = true;
  }
  if (mods.snow && !/\bSnow\b/.test(front)) front = `Snow ${front}`;
  if (mods.onlySubtypes) back = "";
  const paint = mods.paint ?? (mods.addColors ? [...new Set([...colorsOfDef(base), ...mods.addColors])] : null);
  return { ...base, types, typeLine: back ? `${front} — ${back}` : front, ...(paint ? { paint } : {}) };
}

function copyDef(base, mods = {}) {
  const subtypes = (mods.addSubtypes ?? []).map(word => word[0].toUpperCase() + word.slice(1));
  const [front, back = ""] = String(base.typeLine ?? "").split(" — ");
  const legendFront = mods.nonlegendary ? front.replace(/\bLegendary\s*/, "") : mods.legendary && !/Legendary/.test(front) ? `Legendary ${front}` : front;
  const typeLine = `${legendFront}${mods.artifact && !/Artifact/.test(front) ? " Artifact" : ""}${mods.enchantment && !/Enchantment/.test(front) ? " Enchantment" : ""}${subtypes.length || back ? ` — ${[back, ...subtypes].filter(Boolean).join(" ")}` : ""}`.trim();
  if (mods.addTypes || mods.onlySubtypes || mods.paint || mods.addColors || mods.snow) return copyDef(richCopy(base, mods), { ...mods, addTypes: undefined, onlySubtypes: undefined, paint: undefined, addColors: undefined, snow: undefined });
  return {
    ...base,
    ...(mods.name ? { name: mods.name } : {}),
    typeLine,
    types: { ...base.types, ...(mods.nonlegendary ? { legendary: false } : {}), ...(mods.legendary ? { legendary: true } : {}), ...(mods.artifact ? { artifact: true } : {}), ...(mods.enchantment ? { enchantment: true } : {}) },
    ...(mods.power !== undefined ? { power: mods.power, toughness: mods.toughness, powerText: String(mods.power), toughnessText: String(mods.toughness) } : {}),
    ...(mods.color ? { manaCost: `{${mods.color}}` } : {}),
    keywords: [...new Set([...(base.keywords ?? []), ...(mods.kws ?? [])])],
    ...(mods.lend ? { rules: { ...(base.rules ?? {}), ...Object.fromEntries(Object.entries(mods.lend).map(([key, list]) => [key, [...(base.rules?.[key] ?? []), ...list.map((item, i) => (key === "activated" ? { ...item, index: (base.rules?.activated?.length ?? 0) + i } : item))]])) } } : {}),
    ...(mods.dynamicQ ? { power: 0, toughness: 0, rules: { ...(base.rules ?? {}), dynamicPT: { q: mods.dynamicQ } } } : {})
  };
}

/** Ersetzungseffekte „twice that many tokens“: wie viele zusätzliche Spielsteine entstehen je Spielstein? */
function tokenExtras(game, userId) {
  if (game.phase !== "playing") return 0;
  let factor = 1;
  for (const id of game.players[userId]?.battlefield ?? []) if (defOf(game, game.cards[id]).rules?.tokenDouble) factor *= 2;
  factor *= tokenTwice(game, MECH);
  return Math.min(factor, 8) - 1;
}

/** „those tokens plus that many 1/1 green Squirrel creature tokens“ (Chatterfang) und „You created a token this turn“. */
function afterTokens(game, userId, made, id) {
  noteTokens(game, userId, id);
  const player = game.players[userId];
  if (game.phase !== "playing" || !player) return;
  player.tokenTurn = game.turn.number;
  ((game.turn.tokensMade ??= {})[userId]) = (game.turn.tokensMade[userId] ?? 0) + made;
  for (const id of [...player.battlefield]) {
    const plus = game.cards[id] ? defOf(game, game.cards[id]).rules?.tokenPlus : null;
    if (plus) for (let i = 0; i < made; i += 1) createTokenOnce(game, userId, plus);
  }
}

function createCopyToken(game, userId, base, mode, opp, mods) {
  const id = createCopyTokenOnce(game, userId, base, mode, opp, mods);
  const extras = id ? tokenExtras(game, userId) : 0;
  for (let i = extras; i > 0; i -= 1) createCopyTokenOnce(game, userId, base, mode, opp, mods);
  if (id) afterTokens(game, userId, 1 + extras, id);
  return id;
}

function createCopyTokenOnce(game, userId, base, mode, opp, mods) {
  if (mods) {
    const tokens = Object.values(game.cards).filter(card => card.token && card.owner === userId).length;
    if (tokens >= MAX_TOKENS) return null;
    const id = newId(game, "t");
    const key = `token:${id}`;
    const made = copyDef(base, mods);
    game.xdefs[key] = { ...made, typeLine: /^Token/.test(made.typeLine) ? made.typeLine : `Token ${made.typeLine}`, manaValue: base.manaValue };
    game.cards[id] = { id, owner: userId, def: key, tapped: false, faceDown: false, counters: {}, revealed: false, token: true, damage: 0, deathtouched: false, sinceSeq: tick(game), tp: 0, tt: 0 };
    game.players[userId].battlefield.push(id);
    return id;
  }
  const tokens = Object.values(game.cards).filter(card => card.token && card.owner === userId).length;
  if (tokens >= MAX_TOKENS) return null;
  const id = newId(game, "t");
  const key = `token:${id}`;
  const zombie = mode === "eternalize" || mode === "embalm";
  const typeLine = zombie ? `Token ${(base.typeLine ?? "").replace(/^(Legendary )?/, "").replace(/ — .*$/, "")} — Zombie ${(base.typeLine ?? "").split(" — ")[1] ?? ""}`.trim() : `Token ${base.typeLine}`;
  game.xdefs[key] = {
    ...base,
    typeLine,
    types: { ...base.types, legendary: false },
    manaCost: zombie ? (mode === "eternalize" ? "{B}" : "{W}") : base.manaCost,
    power: mode === "eternalize" ? 4 : base.power,
    toughness: mode === "eternalize" ? 4 : base.toughness,
    powerText: mode === "eternalize" ? "4" : base.powerText,
    toughnessText: mode === "eternalize" ? "4" : base.toughnessText,
    keywords: mode === "encore" ? [...new Set([...(base.keywords ?? []), "haste"])] : base.keywords
  };
  game.cards[id] = {
    id, owner: userId, def: key, tapped: false, faceDown: false, counters: {}, revealed: false, token: true,
    damage: 0, deathtouched: false, sinceSeq: tick(game), tp: 0, tt: 0,
    ...(mode === "encore" ? { sacEnd: true, tk: ["must-attack"] } : {})
  };
  game.players[userId].battlefield.push(id);
  if (game.phase === "playing") for (const event of ["tokenCreated", "tokenEither"]) fireGlobal(game, event, game.cards[id]);
  return id;
}

function createToken(game, userId, spec, { manual = false } = {}) {
  // „If one or more creature tokens would be created …, that many 4/4 … Angel tokens … are created instead“
  const replace = manual || spec.power === null || spec.power === undefined ? null : (game.players[userId]?.battlefield ?? []).map(id => defOf(game, game.cards[id]).rules?.creatureTokenReplace).find(Boolean);
  const actual = replace ? { name: replace.name, power: replace.p, toughness: replace.th, keywords: replace.keywords, typeLine: `Token Creature — ${replace.name}` } : spec;
  // „If you would create a Clue, Food, or Treasure token, instead create one of each“ (Academy Manufactor)
  const trio = manual || !TOKEN_TRIO.includes(spec.name) || (spec.power ?? null) !== null ? 0 : (game.players[userId]?.battlefield ?? []).filter(id => defOf(game, game.cards[id]).rules?.tokenTrio).length;
  const kinds = trio === 0 ? [actual] : [actual, ...TOKEN_TRIO.filter(name => name !== spec.name).map(name => ({ name, power: null, toughness: null, artifact: true, ...NAMED_TOKENS[name] }))];
  const each = manual ? 1 : (1 + tokenExtras(game, userId)) * 3 ** Math.max(0, Math.min(trio, 3) - 1);
  let id = null;
  let made = 0;
  for (const kind of kinds) {
    for (let i = 0; i < each; i += 1) {
      const next = createTokenOnce(game, userId, kind);
      if (!next) break;
      id ??= next;
      made += 1;
    }
  }
  if (made > 0 && !manual) afterTokens(game, userId, made, id);
  return id;
}

function createTokenOnce(game, userId, { name, power, toughness, artifact = false, typeLine, oracleText, mana = null, keywords = [] }) {
  const tokens = Object.values(game.cards).filter(card => card.token && card.owner === userId).length;
  if (tokens >= MAX_TOKENS) return null;
  const id = newId(game, "t");
  const key = `token:${id}`;
  const creature = power !== null && power !== undefined;
  const land = creature && / land$/.test(name); // „1/1 green Forest Dryad land creature token“
  if (land) name = name.replace(/ land$/, "");
  game.xdefs[key] = {
    name,
    // Kreaturen-Spielsteine heißen nach ihren Untertypen („Soldier“, „Klingon Warrior“)
    typeLine: typeLine ?? `Token${land ? " Land" : ""}${artifact ? " Artifact" : ""}${creature ? ` Creature — ${name}` : ""}`,
    manaValue: 0,
    imageUri: null,
    manaCost: "",
    types: { creature, land, instant: false, sorcery: false, artifact, enchantment: false, planeswalker: false, battle: false, legendary: false, basicLand: false },
    power: creature ? power : null,
    toughness: creature ? toughness : null,
    powerText: creature ? String(power) : null,
    toughnessText: creature ? String(toughness) : null,
    loyalty: null,
    keywords,
    mana,
    rules: oracleText ? parseCardText({ name, typeLine: typeLine ?? "Token Artifact", oracleText }) : { spell: null, triggers: [], activated: [], notes: [] }
  };
  if (mana && oracleText) game.xdefs[key].rules.sacMana = true;
  if (game.xdefs[key].rules.limits) game.limitTokens = true;
  if (game.xdefs[key].rules.watches) game.tokenWatches = [...new Set([...(game.tokenWatches ?? []), ...game.xdefs[key].rules.watches])];
  game.cards[id] = {
    id, owner: userId, def: key, tapped: false, faceDown: false, counters: {}, revealed: false, token: true,
    damage: 0, deathtouched: false, sinceSeq: tick(game), tp: 0, tt: 0
  };
  game.players[userId].battlefield.push(id);
  // Spielsteine kommen wie andere Permanents ins Spiel (Auslöser „whenever a creature enters“ usw.)
  if (typeLine === "Emblem") {
    game.xdefs[key].types.emblem = true;
    return id; // kein Permanent: kommt nicht „ins Spiel“
  }
  if (game.phase === "playing") {
    enterBattlefield(game, game.cards[id]);
    for (const event of ["tokenCreated", "tokenEither"]) fireGlobal(game, event, game.cards[id]);
  }
  return id;
}

const TOKEN_TRIO = ["Treasure", "Food", "Clue"];
const NAMED_TOKENS = {
  Treasure: { typeLine: "Token Artifact — Treasure", oracleText: "{T}, Sacrifice this artifact: Add one mana of any color.", mana: [["W", "U", "B", "R", "G"]] },
  Food: { typeLine: "Token Artifact — Food", oracleText: "{2}, {T}, Sacrifice this artifact: You gain 3 life." },
  Clue: { typeLine: "Token Artifact — Clue", oracleText: "{2}, Sacrifice this artifact: Draw a card." },
  Lander: { typeLine: "Token Artifact — Lander", oracleText: "{2}, {T}, Sacrifice this artifact: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle." },
  Map: { typeLine: "Token Artifact — Map", oracleText: "{1}, {T}, Sacrifice this artifact: Target creature you control explores. Activate only as a sorcery." },
  Gold: { typeLine: "Token Artifact — Gold", oracleText: "Sacrifice this artifact: Add one mana of any color.", mana: [["W", "U", "B", "R", "G"]] },
  Powerstone: { typeLine: "Token Artifact — Powerstone", oracleText: "{T}: Add {C}.", mana: [["C"]] },
  Junk: { typeLine: "Token Artifact — Junk", oracleText: "{T}, Sacrifice this artifact: Exile the top card of your library. You may play that card this turn. Activate only as a sorcery." },
  Mutagen: { typeLine: "Token Artifact — Mutagen", oracleText: "{1}, {T}, Sacrifice this artifact: Put a +1/+1 counter on target creature. Activate only as a sorcery." },
  Blood: { typeLine: "Token Artifact — Blood", oracleText: "{1}, {T}, Discard a card, Sacrifice this artifact: Draw a card." }
};

/** Spielsteine, die beim Bezahlen geopfert werden (Schatz). */
function spendSacrificial(game, ids) {
  for (const id of ids) {
    const card = game.cards[id];
    const rider = card ? defOf(game, card).rules?.manaRider : null;
    if (rider) {
      // „When you next cast a creature spell this turn, that creature enters with two additional +1/+1 counters on it“
      const player = game.players[card.owner];
      const open = player.nextCreature?.turn === game.turn.number ? player.nextCreature.n : 0;
      player.nextCreature = { turn: game.turn.number, n: open + rider.creatureCounters };
    }
    if (card?.token && defOf(game, card).rules?.sacMana && onBattlefield(game, id)) {
      addLog(game, `${nameOf(game, id)} wird geopfert.`);
      noteSacrifice(game, card);
      toGraveyard(game, card);
    }
  }
}

function playersOf(game, who, ctx) {
  switch (who.k) {
    case "you": return [ctx.controller];
    case "target": return ctx.targets[who.t] && game.players[ctx.targets[who.t]] && !game.players[ctx.targets[who.t]].eliminated ? [ctx.targets[who.t]] : [];
    case "eachOpp": return alive(game).filter(id => id !== ctx.controller);
    case "defending": return partyIds(game, who, ctx).filter(id => !game.players[id].eliminated);
    case "eachOppLostLife": return alive(game).filter(id => id !== ctx.controller && lifeLostThisTurn(game, id) > 0);
    case "each": return alive(game);
    case "ids": return who.ids.filter(id => game.players[id] && !game.players[id].eliminated);
    case "subject": return ctx.subject && game.players[ctx.subject] && !game.players[ctx.subject].eliminated ? [ctx.subject] : [];
    case "controllerOf": {
      const id = ctx.targets[who.t];
      const owner = ctx.snap?.[id]?.controller ?? ctx.targetControllers?.[who.t] ?? game.cards[id]?.owner;
      return owner && game.players[owner] && !game.players[owner].eliminated ? [owner] : [];
    }
    default: return [];
  }
}

/** Alle Regeln zu Schaden (verhindern, umleiten): dauerhafte von Permanents und zeitlich begrenzte aus Effekten. */
function damageRulesOf(game) {
  const out = (game.shields ?? []).filter(shield => shield.until !== "here" || onBattlefield(game, shield.source)).flatMap(shield => shield.rules.map(rule => ({ rule, owner: shield.owner, card: game.cards[shield.source] ?? null, shield })));
  if (!gameUses(game, "damageRules", rules => rules.damageRules) && !game.shapesUsed) return out;
  for (const userId of game.seats) for (const id of game.players[userId].battlefield) {
    const card = game.cards[id];
    for (const rule of defOf(game, card).rules?.damageRules ?? []) {
      if (!rule.cond || evalCondition(game, { controller: userId, source: id, targets: [] }, rule.cond)) out.push({ rule, owner: userId, card });
    }
  }
  return out;
}
/** Gehört dieser Spieler/diese Karte zur Partei (siehe damageText.js)? */
function inParty(game, party, owner, ruleCard, id) {
  const card = game.cards[id];
  switch (party.k) {
    case "you": return id === owner;
    case "self": return Boolean(ruleCard) && id === ruleCard.id;
    case "host": return Boolean(ruleCard?.attachedTo) && id === ruleCard.attachedTo;
    case "eachOpp": return Boolean(game.players[id]) && id !== owner;
    case "each": return Boolean(game.players[id]);
    case "origin": case "facing": case "grp": return originFits(game, party, owner, ruleCard, id, MECH);
    case "ids": return party.ids.includes(id);
    case "source": return Boolean(card) && !(party.side === "opp" && card.owner === owner) && !(party.colors && !party.colors.some(color => colorsOfCard(game, card).includes(color)));
    case "group": return Boolean(card) && onBattlefield(game, id) && !(party.side === "you" && card.owner !== owner) && !(party.side === "opp" && card.owner === owner) && !(party.another && id === ruleCard?.id) && subjectMatches(game, card, party.spec, ruleCard ?? { id: null, owner });
    default: return false;
  }
}
const ruleHits = (game, rule, owner, ruleCard, source, targetId, combat) =>
  (rule.combat === undefined || rule.combat === combat) &&
  (!rule.to || rule.to.some(party => inParty(game, party, owner, ruleCard, targetId))) &&
  (!rule.by || Boolean(source && rule.by.some(party => inParty(game, party, owner, ruleCard, source.id)))) &&
  (!rule.redirect || rule.redirect !== "ids" || rule.redirectIds?.length > 0) &&
  (!rule.needs || (game.cards[targetId]?.counters?.[rule.needs] ?? 0) > 0);
/** Wendet eine Verhinderung an und liefert den übrigen Schaden. */
function preventWith(game, { rule, owner, card: ruleCard, shield }, targetId, amount, source = null) {
  if (rule.maxHit && amount > rule.maxHit) return amount;
  const most = rule.mostQ ? evalQuantity(game, { controller: owner, source: ruleCard?.id ?? null, targets: [] }, rule.mostQ) : rule.most;
  const stopped = rule.leave ? Math.max(0, amount - rule.leave) : most !== undefined ? Math.min(most, amount) : rule.half ? (rule.half === "up" ? Math.ceil(amount / 2) : Math.floor(amount / 2)) : amount;
  if (stopped <= 0) return amount;
  const card = game.cards[targetId];
  addLog(game, `${stopped} Schaden an ${game.players[targetId]?.name ?? nameOf(game, targetId)} wird verhindert.`);
  if (shield?.once) game.shields = game.shields.filter(other => other !== shield);
  for (const follow of shield?.follow ?? rule.follow ?? []) queueFollow(game, follow, { owner, ruleCard, shield, targetId, stopped, source }, MECH);
  const lose = n => {
    card.counters["+1/+1"] = Math.max(0, (card.counters["+1/+1"] ?? 0) - n);
  };
  if (rule.then === "plus" && card) placeCounters(game, card, { "+1/+1": stopped });
  else if (rule.then === "wither" && card) placeCounters(game, card, { "-1/-1": stopped });
  else if (rule.then === "minusMany" && card) lose(stopped);
  else if (rule.then === "minusOne" && card) lose(1);
  else if (rule.then) {
    const who = { k: "ids", ids: [game.players[targetId] ? targetId : owner] };
    const n = stopped * (rule.then === "millTwice" ? 2 : 1);
    runEffect(game, { type: rule.then === "life" ? "life" : "mill", who, n }, { controller: owner, source: ruleCard?.id, sourceName: ruleCard ? nameOf(game, ruleCard.id) : "Verhinderung", targets: [] }, []);
  }
  return amount - stopped;
}
/** Empfänger eines Effekts als IDs (jede höchstens einmal). */
function partyIds(game, party, ctx) {
  const ruleCard = ctx.source ? game.cards[ctx.source] : null;
  if (party.k === "target") return [ctx.targets[party.t]].filter(Boolean);
  if (party.k === "subject") return ctx.subject && game.players[ctx.subject] ? [ctx.subject] : [];
  if (party.k === "defending") {
    const entry = game.combat?.attackers.find(attacker => attacker.id === ctx.source) ?? game.combat?.attackers.find(attacker => attacker.id === ctx.subjectCard);
    return entry ? [attackTargetOwner(game, entry.target)] : [];
  }
  const all = [...alive(game), ...game.seats.flatMap(id => game.players[id].battlefield)];
  if (party.side === "subject") {
    const who = ctx.subject ?? ctx.targets?.find(id => game.players[id]);
    return all.filter(id => game.cards[id]?.owner === who && inParty(game, { ...party, side: null }, ctx.controller, ruleCard, id));
  }
  return all.filter(id => inParty(game, party, ctx.controller, ruleCard, id));
}

/**
 * Fügt einem Spieler oder einer Karte Schaden zu und beachtet dabei Schutz, Gift (Infect), Wither, Todesberührung, Lebensverbindung,
 * Planeswalker-Loyalität und Kommandantenschaden. Gilt für Kampf- und Zauberschaden.
 */
function inflictDamage(game, source, targetId, amount, { combat = false } = {}) {
  if (amount <= 0) return 0;
  const rules = damageRulesOf(game);
  const locked = rules.some(({ rule, owner, card }) => rule.noPrevent && ruleHits(game, rule, owner, card, source, targetId, combat)) || (!combat && source && game.sureDamage === source.id); // „Damage can't be prevented“
  if (!locked && game.players[targetId]?.preventAllTurn === game.turn.number) return 0;
  for (const { rule, owner, card, shield } of rules) {
    // „All damage that would be dealt to you is dealt to ~ instead“
    if (!rule.redirect || !ruleHits(game, rule, owner, card, source, targetId, combat)) continue;
    const other = rule.redirect === "self" ? card?.id : rule.redirect === "srcCtrl" ? source?.owner : rule.redirect === "ids" ? rule.redirectIds[0] : card?.attachedTo;
    if (!other || other === targetId || !(onBattlefield(game, other) || (game.players[other] && !game.players[other].eliminated))) continue;
    if (shield?.once) game.shields = game.shields.filter(entry => entry !== shield);
    addLog(game, `${amount} Schaden wird auf ${game.players[other]?.name ?? nameOf(game, other)} umgeleitet.`);
    targetId = other;
    break;
  }
  if (!locked) for (const entry of rules) {
    if (entry.rule.redirect || entry.rule.noPrevent || entry.rule.scale || amount <= 0 || !ruleHits(game, entry.rule, entry.owner, entry.card, source, targetId, combat)) continue;
    amount = preventWith(game, entry, targetId, amount, source);
  }
  if (amount <= 0) return 0;
  if (!locked && guardsOf(game, targetId).some(guard => guard.protect)) {
    addLog(game, `${amount} Schaden an ${game.players[targetId].name} wird verhindert (Schutz).`);
    return 0;
  }
  amount = damageAmount(game, source, amount, targetId, combat);
  // „it deals double that damage instead“, „that much damage minus 1“
  for (const { rule, owner, card, shield } of rules) {
    if (!rule.scale || !ruleHits(game, rule, owner, card, source, targetId, combat)) continue;
    amount = Math.max(0, rule.scale.half ? Math.floor(amount / 2) : amount * (rule.scale.mult ?? 1) + (rule.scale.plus ?? 0));
    if (shield?.once) game.shields = game.shields.filter(entry => entry !== shield);
  }
  if (amount <= 0) return 0;
  const changed = replaceDamage(game, source, amount, targetId, combat, MECH);
  if (changed.counters) {
    addLog(game, `${nameOf(game, targetId)} erhält ${changed.amount} ${changed.counters}-Marker statt Schaden.`);
    placeCounters(game, game.cards[targetId], { [changed.counters]: changed.amount });
    return 0;
  }
  amount = changed.amount;
  const sourceName = source ? defOf(game, source).name : "Effekt";
  const sourceColors = source ? colorsOfCard(game, source) : [];
  const infect = source && hasKeyword(game, source, "infect");
  const wither = source && hasKeyword(game, source, "wither");
  let dealt = 0;
  // Verhinderung: „Prevent all combat damage … by that creature“ und Schadensschilde
  if (!locked && combat && (source?.noCombat || game.cards[targetId]?.noCombat)) return 0;
  if (!locked && game.cards[targetId]?.absorbTurn === game.turn?.number && onBattlefield(game, targetId)) {
    addLog(game, `${amount} Schaden an ${nameOf(game, targetId)} wird verhindert und zu +1/+1-Markern.`);
    placeCounters(game, game.cards[targetId], { "+1/+1": amount });
    return 0;
  }
  {
    const holder = game.players[targetId] ?? game.cards[targetId];
    if (!locked && holder?.shield > 0) {
      const absorbed = Math.min(holder.shield, amount);
      holder.shield -= absorbed;
      amount -= absorbed;
      addLog(game, `${absorbed} Schaden wird verhindert.`);
      for (const entry of holder.shieldFollow?.turn === game.turn.number ? holder.shieldFollow.list : []) queueFollow(game, entry.follow, { ...entry, ruleCard: game.cards[entry.source] ?? null, shield: entry, targetId, stopped: absorbed, source }, MECH);
      if (amount <= 0) return 0;
    }
  }
  if (game.players[targetId]) {
    const target = game.players[targetId];
    if (infect) target.poison += playerCounters(game, source.owner, targetId, amount);
    else if (!lifeLocked(game, targetId)) target.life = lifeAfterDamage(game, targetId, replaceLoss(game, targetId, amount, MECH), MECH);
    if (target.dmgTurn !== game.turn?.number) {
      target.dmgTurn = game.turn?.number;
      target.dmgTaken = 0;
    }
    target.dmgTaken += amount;
    pushFx(game, { type: "damage", player: targetId, amount });
    if (!combat) addLog(game, `${sourceName} fügt ${target.name} ${amount} ${infect ? "Giftmarken" : "Schaden"} zu.`);
    if (source?.cmd) {
      target.cmdDamage[source.origOwner ?? source.owner] = (target.cmdDamage[source.origOwner ?? source.owner] ?? 0) + amount;
      target.cmdDamageCards = target.cmdDamageCards ?? {};
      target.cmdDamageCards[source.id] = (target.cmdDamageCards[source.id] ?? 0) + amount;
    }
    dealt = amount;
  } else {
    const card = game.cards[targetId];
    if (!card || !onBattlefield(game, targetId)) return 0;
    if (!locked && source && protectedFrom(game, card, sourceColors, defOf(game, source))) {
      addLog(game, `${defOf(game, card).name} hat Schutz: der Schaden von ${sourceName} wird verhindert.`);
      return 0;
    }
    const def = defOf(game, card);
    if (!locked && card.counters.shield > 0 && (def.types.creature || def.types.planeswalker)) {
      card.counters.shield -= 1;
      if (card.counters.shield <= 0) delete card.counters.shield;
      addLog(game, `${def.name}: Ein Schildmarker verhindert den Schaden von ${sourceName} und wird entfernt.`);
      return 0;
    }
    if (def.types.creature) {
      if ((infect || wither) && !minusBarred(game, card)) card.counters["-1/-1"] = (card.counters["-1/-1"] ?? 0) + amount;
      else card.damage += amount;
      pushFx(game, { type: "damage", card: targetId, amount });
      if (source && hasKeyword(game, source, "deathtouch")) card.deathtouched = true;
      dealt = amount;
      for (const trigger of def.rules?.triggers ?? []) {
        if (trigger.event === "dealtDamage") game.triggerQueue.push({ controller: card.owner, source: card.id, sourceName: def.name, trigger, damage: amount });
      }
    }
    if (def.types.battle) {
      card.counters.defense = Math.max(0, (card.counters.defense ?? 0) - amount);
      pushFx(game, { type: "damage", card: targetId, amount });
      dealt = amount;
    }
    if (def.types.planeswalker) {
      card.counters.loyalty = Math.max(0, (card.counters.loyalty ?? 0) - amount);
      pushFx(game, { type: "damage", card: targetId, amount });
      dealt = amount;
    }
    if (!combat) addLog(game, `${sourceName} fügt ${def.name} ${amount} Schaden zu.`);
  }
  if (dealt > 0 && combat && source && game.players[targetId] && defOf(game, source).rules?.toxic) {
    game.players[targetId].poison += playerCounters(game, source.owner, targetId, defOf(game, source).rules.toxic);
    addLog(game, `${game.players[targetId].name} erhält ${defOf(game, source).rules.toxic} Giftmarke(n) (Toxic).`);
  }
  if (dealt > 0 && game.players[targetId]) game.players[targetId].damagedTurn = game.turn.number;
  if (dealt > 0 && source && game.players[targetId]) {
    // „Whenever enchanted creature deals damage to an opponent“
    for (const other of Object.values(game.cards)) {
      if (other.attachedTo !== source.id || !onBattlefield(game, other.id)) continue;
      for (const trigger of defOf(game, other).rules?.triggers ?? []) {
        if (trigger.event !== "hostDamagesPlayer" || (trigger.combat && !combat) || (trigger.oppOnly && targetId === other.owner)) continue;
        game.triggerQueue.push({ controller: other.owner, source: other.id, sourceName: defOf(game, other).name, trigger, subject: targetId, damage: dealt });
      }
    }
  }
  if (dealt > 0) {
    if (source) Object.assign(source, { dealtTurn: game.turn.number, dealtEver: true });
    if (game.players[targetId]) {
      game.players[targetId].hurtTurn = game.turn.number;
      if (source && source.owner !== targetId) source.hitFoeTurn = game.turn.number;
    }
  }
  if (dealt > 0 && game.cards[targetId]) {
    const hit = game.cards[targetId];
    Object.assign(hit, { hitTurn: game.turn.number, hitBy: source?.id ?? null });
    // „a creature dealt damage by ~ this turn“
    if (source && gameUses(game, "hitSources", rules => rules.watches?.includes("w:leaves"))) hit.hitSources = { turn: game.turn.number, ids: [...new Set([...(hit.hitSources?.turn === game.turn.number ? hit.hitSources.ids : []), source.id])] };
  }
  if (dealt > 0) {
    const toCard = game.players[targetId] ? undefined : game.cards[targetId];
    emit(game, "w:damage", { card: source ?? undefined, player: source?.owner, to: toCard ? (defOf(game, toCard).types.planeswalker ? toCard.owner : undefined) : targetId, toCard, amount: dealt, combat });
  }
  if (dealt > 0 && source && onBattlefield(game, source.id) && defOf(game, source).rules?.triggers?.some(trigger => trigger.event === "dealsDamage")) {
    // „Whenever ~ deals damage“: gleichzeitiger Kampfschaden an mehrere Ziele löst einmal mit der Summe aus
    const step = combat ? game.damageStep : null;
    const earlier = step ? game.triggerQueue.filter(item => item.source === source.id && item.trigger.event === "dealsDamage" && item.damageStep === step) : [];
    if (earlier.length > 0) for (const item of earlier) item.damage += dealt;
    else {
      const before = game.triggerQueue.length;
      fireTriggers(game, source, "dealsDamage");
      for (const item of game.triggerQueue.slice(before)) Object.assign(item, { damage: dealt, damageStep: step });
    }
  }
  if (dealt > 0 && source && hasKeyword(game, source, "lifelink")) {
    const healed = lifeGainAmount(game, source.owner, dealt);
    game.players[source.owner].life += healed;
    pushFx(game, { type: "heal", player: source.owner, amount: healed });
    noteLifeGain(game, source.owner, healed);
    game.lastLifeGain = healed;
    fireGlobal(game, "youGainLife", source.owner);
  }
  return dealt;
}

function dealDamage(game, source, targetId, amount) {
  game.dealtTally = (game.dealtTally ?? 0) + (inflictDamage(game, source, targetId, amount) || 0);
}

/** Umbra-Rüstung: Statt der verzauberten Kreatur wird die Aura zerstört. */
function umbraSaves(game, card) {
  const lent = game.players[card.owner].battlefield.some(id => defOf(game, game.cards[id]).rules?.umbraAll);
  const aura = Object.values(game.cards).find(other => other.attachedTo === card.id && onBattlefield(game, other.id) && (defOf(game, other).rules?.umbra || (lent && hasSubtype(defOf(game, other), "aura"))));
  if (!aura) return false;
  card.damage = 0;
  card.deathtouched = false;
  addLog(game, `${nameOf(game, aura.id)} wird statt ${nameOf(game, card.id)} zerstört.`);
  toGraveyard(game, aura);
  return true;
}

function destroyCard(game, card) {
  if (!onBattlefield(game, card.id)) return;
  const def = defOf(game, card);
  if (hasKeyword(game, card, "indestructible")) {
    addLog(game, `${def.name} ist unzerstörbar.`);
    return;
  }
  if (card.counters.shield > 0) {
    card.counters.shield -= 1;
    if (card.counters.shield <= 0) delete card.counters.shield;
    addLog(game, `${def.name}: Ein Schildmarker verhindert die Zerstörung und wird entfernt.`);
    return;
  }
  if (umbraSaves(game, card)) return;
  if (card.regen && def.types.creature) {
    card.regen = false;
    card.tapped = true;
    card.damage = 0;
    addLog(game, `${def.name} regeneriert statt zerstört zu werden.`);
    return;
  }
  addLog(game, `${def.name} wird zerstört.`);
  toGraveyard(game, card);
}

function leaveTo(game, card, zone) {
  if ((zone === "graveyard" && defOf(game, card).rules?.exileInstead) || (card.leash && onBattlefield(game, card.id))) zone = "exile";
  if (zone === "exile" || zone === "graveyard") noteEarthbent(game, card);
  if (onBattlefield(game, card.id)) {
    releaseExiled(game, card);
    noteStats(game, card);
    noteTurn(game, card.owner, "left", ...(defOf(game, card).types.land ? [] : ["left:nonland"]), ...(defOf(game, card).types.creature ? ["left:creature"] : []));
    if (game.phase === "playing") {
      fireTriggers(game, card, "leaves"); // „When ~ leaves the battlefield“
      emit(game, "w:leaves", { card, player: card.owner, counters: { ...card.counters }, zone });
      fireGlobal(game, "permanentLeaves", card);
    }
  }
  const holder = game.players[card.owner];
  const owner = game.players[card.origOwner ?? card.owner];
  const parts = onBattlefield(game, card.id) ? splitMutated(game, card) : [];
  for (const z of ZONES) {
    const index = holder[z].indexOf(card.id);
    if (index !== -1) holder[z].splice(index, 1);
  }
  placeParts(game, parts, zone);
  if (card.token) {
    delete game.cards[card.id];
    return;
  }
  offerCommanderReturn(game, card, zone);
  resetCardState(card);
  owner[zone].push(card.id);
}

/** Auslöser anderer Permanents auf ein Ereignis (Kreatur stirbt/betritt, Land betritt, Beginn der Versorgung, Endphase). */
/**
 * Verzögerte Wirkungen („At the beginning of the next end step, …“, „When you next cast …“): fällige kommen als Auslöser
 * auf den Stapel. `player` ist der aktive Spieler bzw. wer den Zauber wirkt.
 */
function runLater(game, at, player, spell) {
  if (!game.later?.length) return;
  const keep = [];
  for (const item of game.later) {
    const def = spell ? defOf(game, spell) : null;
    const due = item.at === at && !(item.mine && player !== item.ctx.controller) &&
      (at !== "cast" || (player === item.ctx.controller && castFilterOk(def, item.cast.filter) && (def.manaValue ?? 0) <= (item.cast.mvMax ?? Infinity) && (def.manaValue ?? 0) >= (item.cast.mvMin ?? 0)));
    if (game.players[item.ctx.controller]?.eliminated) continue;
    if (!due) {
      keep.push(item);
      continue;
    }
    if (item.now) {
      for (const effect of item.effects) if (effect.type === "spellPlus") game.stack.at(-1).extraCounters = (game.stack.at(-1).extraCounters ?? 0) + effect.n;
      continue;
    }
    const summary = item.effects.map(describeEffect).filter(Boolean).join(" ");
    game.triggerQueue.push({ controller: item.ctx.controller, source: item.ctx.source, sourceName: item.ctx.sourceName, ...(spell ? { subjectCard: spell.id } : {}), trigger: { event: "later", text: summary || item.ctx.sourceName, summary, effects: [{ type: "resume", effects: item.effects, saved: item.ctx }], specs: [], unparsed: [] } });
  }
  game.later = keep;
}
const LATER_STEPS = { endStep: "end", upkeep: "upkeep", mainPhase: "main" };

/** Karten in Friedhöfen mit Auslösern, die von dort aus wirken (Bloodghast, Squee). */
const graveWatchers = (game, seat) => (gameUses(game, "graveWatch", rules => rules.graveWatch) ? game.players[seat].graveyard.filter(id => game.cards[id] && defOf(game, game.cards[id]).rules?.graveWatch) : []);

/** Wirkt dieser Auslöser in der Zone, in der seine Karte gerade liegt? */
const zoneFits = (game, source, trigger) => trigger.zone === "both" || onBattlefield(game, source.id) !== (trigger.zone === "graveyard");

/** „you may pay {E}{E}“: Energie ist kein Mana und wird getrennt bezahlt. */
const energyIn = cost => (String(cost).match(/\{e\}/gi) ?? []).length;
const manaIn = cost => String(cost).replace(/\{e\}/gi, "");

function fireGlobal(game, event, subject) {
  if (LATER_STEPS[event]) runLater(game, LATER_STEPS[event], subject);
  for (const userId of game.seats) {
    for (const id of [...game.players[userId].battlefield, ...graveWatchers(game, userId)]) {
      const source = game.cards[id];
      if (!source) continue;
      const def = defOf(game, source);
      for (const trigger of def.rules?.triggers ?? []) {
        if (trigger.event !== event || !tierOn(source, trigger) || ((trigger.zone || !onBattlefield(game, id)) && !zoneFits(game, source, trigger))) continue;
        const scope = trigger.scope ?? { owner: "you", another: false };
        const subjectOwner = typeof subject === "string" ? subject : subject.owner;
        if (scope.hostOwner && game.cards[source.attachedTo]?.owner !== subjectOwner) continue; // „the upkeep of enchanted creature's controller“
        if (trigger.enchanted && source.attachedTo !== subjectOwner) continue; // „enchanted player“
        if (scope.owner === "you" && subjectOwner !== source.owner) continue;
        if (scope.owner === "opp" && subjectOwner === source.owner) continue;
        if (scope.another && typeof subject !== "string" && subject.id === source.id) continue;
        if (trigger.needs && !evalCondition(game, { controller: source.owner, source: source.id, targets: [], ...(typeof subject === "string" ? { subject } : { subjectCard: subject.id }) }, trigger.needs)) continue;
        if (scope.spec && (typeof subject === "string" || !subjectMatches(game, subject, scope.spec, source))) continue;
        if (trigger.cond === "evolve" && (typeof subject === "string" || !(powerOf(game, subject) > powerOf(game, source) || toughnessOf(game, subject) > toughnessOf(game, source)))) continue;
        if (scope.subtype && (typeof subject === "string" || !hasSubtype(defOf(game, subject), scope.subtype))) continue;
        if (trigger.only && !fanOnly(game, trigger.only, source, subject, MECH)) continue;
        if (trigger.counterKind && (typeof subject === "string" || subject.lastCounterKind !== trigger.counterKind)) continue;
        if (scope.counter && (typeof subject === "string" || !(scope.counter === "any" ? Object.values(subject.counters).some(value => value > 0) : subject.counters[scope.counter] > 0))) continue;
        if (scope.creatureType && (typeof subject === "string" || !(defOf(game, subject).types[scope.creatureType] ?? hasSubtype(defOf(game, subject), scope.creatureType)))) continue;
        if (trigger.sacrificeWhat && (typeof subject === "string" || !(trigger.sacrificeWhat in defOf(game, subject).types ? defOf(game, subject).types[trigger.sacrificeWhat] : hasSubtype(defOf(game, subject), trigger.sacrificeWhat)) || (trigger.sacrificeNontoken && subject.token))) continue;
        if (trigger.attackerSubtype && !(game.combat?.attackers ?? []).some(attacker => game.cards[attacker.id] && hasSubtype(defOf(game, game.cards[attacker.id]), trigger.attackerSubtype))) continue;
        if (trigger.minAttackers && (game.combat?.attackers?.length ?? 0) < trigger.minAttackers) continue;
        if (trigger.mainWhich && trigger.mainWhich !== "each" && trigger.mainWhich !== game.turn.phase) continue;
        if (trigger.castNth) {
          const caster = game.players[subjectOwner];
          if (trigger.noncreature ? defOf(game, subject).types.creature || caster.noncreatureCasts !== trigger.castNth : caster.castsThisTurn !== trigger.castNth) continue;
        }
        if (trigger.nth && game.players[subjectOwner]?.drawsThisTurn !== trigger.nth) continue;
        if (trigger.attacksYou && !(game.combat?.attackers ?? []).some(attacker => attackTargetOwner(game, attacker.target) === source.owner)) continue;
        if (trigger.attackerSpec && !(game.combat?.attackers ?? []).some(attacker => game.cards[attacker.id] && game.cards[attacker.id].owner === source.owner && passesSpecFilter(game, attacker.id, trigger.attackerSpec, source.owner, source))) continue;
        if (scope.nontoken && typeof subject !== "string" && subject.token) continue;
        if (scope.permType && (typeof subject === "string" || !(scope.permType in defOf(game, subject).types ? defOf(game, subject).types[scope.permType] : hasSubtype(defOf(game, subject), scope.permType)))) continue;
        if (scope.anyOf && (typeof subject === "string" || !scope.anyOf.some(word => hasSubtype(defOf(game, subject), word)))) continue;
        if (scope.fromGy && (typeof subject === "string" || !subject.enteredFromGy || (scope.fromGy === "yours" && subject.enteredFromGy !== source.owner))) continue;
        if (scope.commander && (typeof subject === "string" || !subject.cmd)) continue;
        if (scope.spec && (typeof subject === "string" || !subjectMatches(game, subject, scope.spec, source))) continue;
        if (scope.legendary && (typeof subject === "string" || !defOf(game, subject).types.legendary)) continue;
        if (trigger.kinds && (typeof subject === "string" || !trigger.kinds.some(kind => defOf(game, subject).types[kind] || (kind === "saga" && defOf(game, subject).rules?.saga)))) continue;
        if (trigger.castFilter && (typeof subject === "string" || !castFilterOk(defOf(game, subject), trigger.castFilter))) continue;
        if (scope.minPower !== undefined && (typeof subject === "string" || powerOf(game, subject) < scope.minPower)) continue;
        if (scope.maxPower !== undefined && (typeof subject === "string" || powerOf(game, subject) > scope.maxPower)) continue;
        if (trigger.chosenType && (!source.chosenType || typeof subject === "string" || !hasSubtype(defOf(game, subject), source.chosenType))) continue;
        if (event === "creaturesDealDamage") {
          // „one or more …“: je Auslöser höchstens einmal pro Kampfschaden-Schritt
          const key = `${source.id}|${trigger.text}`;
          game.dmgStepFired = game.dmgStepFired ?? {};
          if (game.dmgStepFired[key]) continue;
          game.dmgStepFired[key] = true;
        }
        if (trigger.batch) {
          // „one or more …“: gleichzeitig nur einmal; `damage` zählt mit („that many“)
          const waiting = game.triggerQueue.filter(entry => entry.source === source.id && entry.trigger === trigger);
          for (const entry of waiting) entry.damage = (entry.damage ?? 1) + 1;
          if (waiting.length > 0) continue;
        }
        if (!onceAllowed(game, source, trigger)) continue;
        for (let i = landTriggerTimes(game, source.owner, subject, event); i > 0; i -= 1) game.triggerQueue.push({ controller: source.owner, source: source.id, sourceName: def.name, trigger, ...(trigger.batch ? { damage: 1 } : {}), ...(TRIGGER_CAUSES.cast.has(event) && typeof subject !== "string" ? spellX(game, subject) : {}), ...(event === "youAttack" ? { damage: (game.combat?.attackers ?? []).filter(attacker => game.cards[attacker.id] && (!trigger.attackerSubtype || hasSubtype(defOf(game, game.cards[attacker.id]), trigger.attackerSubtype))).length } : {}), ...(event === "youGainLife" ? { damage: game.lastLifeGain ?? 0 } : {}), subject: subjectOwner, subjectCard: typeof subject === "string" ? null : subject.id, ...(event === "youGainLife" ? { damage: game.lastLifeGain } : {}), ...(event === "permanentDies" || event === "permanentLeaves" || event === "creatureDies" ? { subjectCounters: { ...subject.counters } } : {}) });
      }
    }
  }
}

/** Passt eine Karte zur Subjektangabe eines beobachteten Ereignisses (siehe watchEvents.js)? */
function watchedCard(game, source, rule, card) {
  if (!rule) return true;
  if (rule.any) return !rule.ctrl || Boolean(card) && (card.owner === source.owner) === (rule.ctrl === "you");
  if (!card) return false;
  if (rule.self && card.id === source.id) return true;
  if (rule.host && source.attachedTo === card.id) return true;
  return Boolean(rule.spec) && !(rule.another && card.id === source.id) && subjectMatches(game, card, rule.spec, source);
}

const watchedPlayer = (who, source, player) => who === "enchanted" ? player === source.attachedTo : !who || who === "any" || (player === source.owner) === (who === "you");

/** Trifft ein beobachtetes Ereignis auf diesen Auslöser zu? */
function watchFits(game, source, trigger, info) {
  if (!watchedPlayer(trigger.who, source, info.player) || (trigger.toWho && (!info.to || !watchedPlayer(trigger.toWho, source, info.to)))) return false;
  if (!(trigger.orYou && info.to === source.owner && !info.card) && !watchedCard(game, source, trigger.sub ?? (trigger.orYou ? { none: true } : null), info.card)) return false;
  if (trigger.toSub && !(info.toCard && watchedCard(game, source, trigger.toSub, info.toCard))) return false;
  if (trigger.toWho && info.toCard && !trigger.orWalker && trigger.event === "w:damage") return false;
  if (trigger.playerOnly && info.toCard) return false;
  if (trigger.combat !== undefined && Boolean(info.combat) !== trigger.combat) return false;
  if (trigger.alone && game.combat?.attackers.length !== 1) return false;
  if (trigger.minAttackers && (game.combat?.attackers.filter(entry => !trigger.toWho || attackTargetOwner(game, entry.target) === info.to).length ?? 0) < trigger.minAttackers) return false;
  if (trigger.byYou && info.by !== source.owner) return false;
  if (trigger.by && trigger.by !== "any" && !watchedPlayer(trigger.by, source, info.by)) return false;
  if ((trigger.spellOnly && !info.spell) || (trigger.abilityOnly && info.spell)) return false;
  if (trigger.firstEachTurn && (info.earlierBy ?? []).some(by => trigger.by === "any" || by === info.by)) return false;
  if (trigger.notTo && trigger.notTo === info.zone) return false;
  if (trigger.only && !(info.card && fanOnly(game, trigger.only, source, info.card, MECH))) return false;
  if (trigger.to && !(trigger.to === "graveyardOrExile" ? ["graveyard", "exile"].includes(info.zone) : trigger.to === info.zone)) return false;
  if (trigger.home && !watchedPlayer(trigger.home, source, info.card?.origOwner ?? info.card?.owner)) return false;
  if (trigger.home && info.card?.token && trigger.home === "opp" && info.card.owner === source.owner) return false;
  if (trigger.hitBySelf && !(info.card?.hitSources?.turn === game.turn.number && info.card.hitSources.ids.includes(source.id))) return false;
  if (trigger.hitByHost && !(source.attachedTo && info.card?.hitSources?.turn === game.turn.number && info.card.hitSources.ids.includes(source.attachedTo))) return false;
  if (trigger.fromGraveyard && !(info.card?.enteredFromGy && (trigger.fromGraveyard === "any" || info.card.enteredFromGy === source.owner))) return false;
  if (trigger.tapped && !info.card?.tapped) return false;
  if ((trigger.from && trigger.from !== info.from) || (trigger.notFrom && trigger.notFrom === info.from)) return false;
  if ((trigger.zone && trigger.zone !== info.zone) || (trigger.notZone && trigger.notZone === info.zone)) return false;
  if (trigger.filter && !(info.card && castFilterOk(defOf(game, info.card), trigger.filter))) return false;
  if (trigger.when && (trigger.when === "mine") !== (game.turn.active === info.player)) return false;
  if (trigger.act && trigger.act !== info.act) return false;
  if (trigger.kicked && !info.kicked) return false;
  if (trigger.chosenColor && !(source.chosenColor && colorsOfCard(game, info.card).includes(source.chosenColor))) return false;
  if (trigger.targets && !(info.targets ?? []).some(id => game.cards[id] && onBattlefield(game, id) && watchedCard(game, source, trigger.targets, game.cards[id]))) return false;
  if (trigger.onlyTarget && new Set(info.targets).size !== 1) return false;
  // „your first instant spell each turn“: gezählt werden nur Zauber, die zum Filter passen
  if (trigger.nth && (info.earlier ?? []).filter(def => !trigger.filter || castFilterOk(def, trigger.filter)).length !== trigger.nth - 1) return false;
  return !trigger.cond || evalCondition(game, { controller: source.owner, source: source.id, targets: [], subject: info.to ?? info.player, subjectCard: info.card?.id }, trigger.cond);
}

/** Meldet ein beobachtetes Ereignis allen Permanents (und `extra`: Karten, die das Schlachtfeld schon verlassen haben). */
function emit(game, event, info = {}, extra = []) {
  if (game.phase !== "playing" || (!gameUses(game, event, rules => (rules.watches ?? []).includes(event)) && !game.tokenWatches?.includes(event))) return;
  const ids = [...new Set([...game.seats.flatMap(seat => [...game.players[seat].battlefield, ...graveWatchers(game, seat)]), ...extra])];
  for (const id of ids) {
    const source = game.cards[id];
    if (!source || source.faceDown) continue;
    const def = defOf(game, source);
    const own = def.rules?.triggers ?? [];
    const granted = source.tempTriggers ?? [];
    const gear = !gameUses(game, `gear:${event}`, rules => (rules.attachTriggers ?? []).some(trigger => trigger.event === event)) ? [] : (attachmentMap(game).get(id) ?? []).flatMap(other => (defOf(game, game.cards[other]).rules?.attachTriggers ?? []));
    for (const trigger of [...own, ...granted, ...gear]) {
      if (trigger.event !== event || !tierOn(source, trigger) || (trigger.zone ? !zoneFits(game, source, trigger) : def.rules?.graveWatch && !extra.includes(id) && !onBattlefield(game, id)) || !watchFits(game, source, trigger, info)) continue;
      const step = `${game.turn.number}|${info.combat ? game.damageStep : "-"}`;
      if (trigger.batch || trigger.sum) {
        const earlier = game.triggerQueue.find(item => item.source === id && item.trigger === trigger && item.step === step && (trigger.batch || info.combat));
        if (earlier) {
          earlier.damage = (earlier.damage ?? 0) + (info.amount ?? 0);
          continue;
        }
      }
      if (!onceAllowed(game, source, trigger)) continue;
      const other = info.toCard && (trigger.sub?.self || trigger.sub?.host) ? info.toCard : info.card;
      const subjectCard = trigger.event === "w:damage" && trigger.toSub ? (info.toCard?.id === id ? info.card : info.toCard) : other;
      game.triggerQueue.push({ controller: source.owner, source: id, sourceName: def.name, trigger, subject: info.to ?? info.player, ...(info.sid ? { abilitySid: info.sid } : {}), ...(event === "w:leaves" && info.counters ? { subjectCounters: info.counters } : {}), subjectCard: subjectCard?.id === id ? undefined : subjectCard?.id, damage: info.amount, step, ...(trigger.to ? { subjectCounters: { ...info.card?.counters } } : {}) });
    }
  }
}

/** Karte tappen und melden (`by`: Spieler, dessen Zauber oder Fähigkeit es bewirkt). */
function tapCard(game, card, by = card.owner) {
  if (!card || card.tapped) return;
  card.tapped = true;
  fireTriggers(game, card, "becomesTapped");
  emit(game, "w:tapped", { card, by, player: card.owner });
}

function untapCard(game, card) {
  if (!card?.tapped) return;
  card.tapped = false;
  fireTriggers(game, card, "becomesUntapped");
  emit(game, "w:untapped", { card, player: card.owner });
}

function fireTriggers(game, card, event, subject, subjectCard) {
  const def = defOf(game, card);
  // Von Ausrüstung/Aura verliehene Auslöser („Equipped creature has "Whenever ~ attacks, …"“)
  for (const id of game.players[card.owner]?.battlefield ?? []) {
    const gear = game.cards[id];
    if (gear?.attachedTo !== card.id) continue;
    for (const trigger of defOf(game, gear).rules?.attachTriggers ?? []) {
      if (trigger.event === event) game.triggerQueue.push({ controller: card.owner, source: card.id, sourceName: def.name, trigger, subject, ...(subjectCard ? { subjectCard } : {}) });
    }
  }
  // „Artifact creatures you control have "Whenever ~ deals combat damage …"“
  for (const id of game.players[card.owner]?.battlefield ?? []) {
    for (const granted of defOf(game, game.cards[id]).rules?.grantedTriggers ?? []) {
      if (granted.trigger.event !== event) continue;
      const matches = granted.what === "commander" ? card.cmd && def.types.creature : granted.what in def.types ? def.types[granted.what] && def.types.creature : hasSubtype(def, granted.what);
      if (matches && onBattlefield(game, card.id)) game.triggerQueue.push({ controller: card.owner, source: card.id, sourceName: def.name, trigger: granted.trigger, subject, ...(subjectCard ? { subjectCard } : {}) });
    }
  }
  for (const trigger of [...(def.rules?.triggers ?? []), ...(card.tempTriggers ?? [])]) {
    if (trigger.firstAttack && (card.attackCount ?? 0) > 1) continue; // „attacks for the first time each turn“
    if (trigger.untappedOnly && card.tapped) continue; // „When ~ enters untapped“
    if (trigger.event === event && tierOn(card, trigger) && (!trigger.needs || evalCondition(game, { controller: card.owner, source: card.id, targets: [], subject, subjectCard }, trigger.needs)) && onceAllowed(game, card, trigger)) for (let i = landTriggerTimes(game, card.owner, card, event); i > 0; i -= 1) game.triggerQueue.push({ controller: trigger.forPlayer ?? card.owner, source: card.id, sourceName: def.name, trigger, subject, ...(event === "etb" && card.enterX ? { x: card.enterX } : {}), ...(subjectCard ? { subjectCard } : {}) });
  }
  // Verliehenes Melee („Creatures you control have melee“): Auslöser beim Angriff, sofern die Karte es nicht selbst hat
  if (event === "attacks" && !(def.rules?.triggers ?? []).some(trigger => trigger.text === "Melee") && hasKeyword(game, card, "melee")) {
    game.triggerQueue.push({ controller: card.owner, source: card.id, sourceName: def.name, trigger: MELEE_TRIGGER, subject, ...(subjectCard ? { subjectCard } : {}) });
  }
}
const MELEE_TRIGGER = { event: "attacks", text: "Melee", effects: [{ type: "melee" }], specs: [], unparsed: [], summary: "Melee: +1/+1 für jeden angegriffenen Gegner." };

/** „becomes the target of …“: für jede bleibende Karte unter den Zielen. */
function noteTargets(game, controller, targets, isSpell) {
  let crime = false;
  for (const id of new Set(targets ?? [])) {
    const card = game.cards[id];
    const item = game.stack.find(entry => entry.sid === id);
    if (game.players[id] ? id !== controller : item ? item.controller !== controller : card && (onBattlefield(game, id) || game.players[card.owner]?.graveyard.includes(id)) && card.owner !== controller) crime = true;
    if (game.players[id]) emit(game, "w:target", { to: id, by: controller, spell: isSpell });
    else if (card && onBattlefield(game, id)) {
      const earlierBy = card.targetedBy?.turn === game.turn.number ? card.targetedBy.by : [];
      emit(game, "w:target", { card, player: card.owner, by: controller, spell: isSpell, earlierBy });
      card.targetedBy = { turn: game.turn.number, by: [...earlierBy, controller] };
    }
  }
  if (crime) {
    game.players[controller].crimeTurn = game.turn.number;
    emit(game, "w:crime", { player: controller });
  }
  for (const id of new Set(targets ?? [])) {
    const card = game.cards[id];
    if (!card || !onBattlefield(game, id)) continue;
    for (const trigger of defOf(game, card).rules?.triggers ?? []) {
      if (trigger.event !== "becomesTarget" || (trigger.spellOnly && !isSpell)) continue;
      if ((trigger.by === "opp" && controller === card.owner) || (trigger.by === "you" && controller !== card.owner)) continue;
      if (onceAllowed(game, card, trigger)) game.triggerQueue.push({ controller: card.owner, source: id, sourceName: defOf(game, card).name, trigger, subject: controller });
    }
  }
}

function pushAbility(game, item) {
  if (game.stack.length >= MAX_STACK) return;
  noteTargets(game, item.controller, item.targets, false);
  game.stack.push({ sid: newId(game, "s"), kind: "ability", cardId: null, ...item });
  game.passed = [];
  if (!game.combat?.phaseWaiting) game.priority = game.turn.active;
}

/** Kreaturentyp wählen: beim Eintritt („As ~ enters, choose a creature type“) oder beim Verrechnen eines Zaubers. */
function openTypeChoice(game, card, userId) {
  const types = new Set();
  for (const other of Object.values(game.cards)) {
    const def = defOf(game, other);
    if (!/Creature|Tribal|Kindred/.test(def.typeLine ?? "")) continue;
    for (const word of subtypesOf(def)) types.add(word);
  }
  // Cloud Key: „choose artifact, creature, enchantment, instant, or sorcery“ – feste Auswahl von Kartentypen
  const fixed = defOf(game, card).rules?.chooseType;
  const TYPE_LABELS = { artifact: "Artefakt", creature: "Kreatur", enchantment: "Verzauberung", instant: "Spontanzauber", land: "Land", planeswalker: "Planeswalker", sorcery: "Hexerei" };
  const names = Array.isArray(fixed) ? fixed : [...types].sort().map(word => word.charAt(0).toUpperCase() + word.slice(1));
  if (names.length === 0) return;
  game.choice = {
    userId,
    kind: "cards",
    prompt: `${nameOf(game, card.id)}: Wähle einen ${Array.isArray(fixed) ? "Kartentyp" : "Kreaturentyp"}.`,
    options: names.map(word => `type:${word}`),
    labels: Object.fromEntries(names.map(word => [`type:${word}`, TYPE_LABELS[word] ?? word])),
    min: 1,
    max: 1,
    step: { type: "chooseType", cardId: card.id },
    queue: [],
    ctx: null
  };
}

/** Zielangaben eines Eintrags auf dem Stapel (Zauber mit gewähltem Modus, Aura oder Fähigkeit). */
function specsOfItem(game, item) {
  if (item.kind === "ability") return item.specs ?? [];
  const spell = spellOf(item, defOf(game, game.cards[item.cardId]));
  if (!spell?.modes) return kickSpecs(spell?.specs ?? [], item.kicked);
  return (Array.isArray(item.modeList) ? combineModes(spell.modes, item.modeList) : spell.modes[item.mode])?.specs ?? [];
}

/** Länder mit Wahl beim Ins-Spiel-Kommen: Shock-Land (Leben zahlen) und „Karte zeigen“. Ohne Möglichkeit kommt das Land getappt. */
function openEntryChoice(game, entry) {
  const card = game.cards[entry.cardId];
  const player = game.players[entry.controller];
  if (!card || !onBattlefield(game, card.id)) return;
  const name = nameOf(game, card.id);
  if (entry.entry === "shock") {
    if (player.life <= entry.life) {
      card.tapped = true;
      return;
    }
    game.choice = {
      userId: entry.controller,
      kind: "yesno",
      prompt: `${name}: ${entry.life} Leben zahlen, damit es ungetappt ins Spiel kommt?`,
      labels: { yes: `${entry.life} Leben zahlen (ungetappt)`, no: "Nicht zahlen (getappt)" },
      options: ["yes", "no"],
      min: 1,
      max: 1,
      step: { type: "shock", cardId: card.id, life: entry.life },
      queue: [],
      ctx: null
    };
    return;
  }
  if (entry.entry === "price") {
    const rule = defOf(game, card).rules.entryPrice;
    const options = entryPriceOptions(game, card, rule);
    if (options.length < rule.n) return refuseEntry(game, card);
    game.choice = {
      userId: entry.controller,
      kind: "cards",
      prompt: rule.discard ? `${name}: Karte abwerfen, damit es ins Spiel kommt? (Keine = in den Friedhof)` : `${name}: Was opferst du, damit es ins Spiel kommt?`,
      options,
      min: rule.discard ? 0 : rule.n,
      max: rule.n,
      step: { type: "entryPrice", cardId: card.id },
      queue: [],
      ctx: null
    };
    return;
  }
  if (entry.entry === "chooseColor") {
    const colors = ["W", "U", "B", "R", "G"].filter(color => color !== entry.except);
    game.choice = {
      userId: entry.controller,
      kind: "cards",
      prompt: `${name}: Wähle eine Farbe.`,
      options: colors.map(color => `color:${color}`),
      labels: { "color:W": "Weiß", "color:U": "Blau", "color:B": "Schwarz", "color:R": "Rot", "color:G": "Grün" },
      min: 1,
      max: 1,
      step: { type: "chooseColor", cardId: card.id },
      queue: [],
      ctx: null
    };
    return;
  }
  if (entry.entry === "clone") {
    const rule = defOf(game, card).rules.cloneOnEnter;
    const fits = other => {
      const types = defOf(game, other).types;
      return rule.what === "permanent" ? true : rule.what.includes("artifact") && types.artifact ? true : rule.what.includes("creature") ? types.creature : types[rule.what];
    };
    const fromGraveyard = rule.zone === "graveyard" || rule.zone === "anyGraveyard";
    const pool = rule.zone === "graveyard" ? game.players[entry.controller].graveyard : rule.zone === "anyGraveyard" ? game.seats.flatMap(id => game.players[id].graveyard) : game.seats.flatMap(id => game.players[id].battlefield);
    const options = pool.filter(id => {
      const other = game.cards[id];
      if (!other || id === card.id || !fits(other)) return false;
      if (rule.gyType && !defOf(game, other).types[rule.gyType]) return false;
      if (rule.clone && !validTargets(game, rule.clone, entry.controller, { colors: [], id: card.id }, { counting: true }).includes(id)) return false;
      if (rule.mvSpent && (defOf(game, other).manaValue ?? 0) > (card.spentMana?.length ?? 0)) return false;
      if (!fromGraveyard && rule.mine && other.owner !== entry.controller) return false;
      if (!fromGraveyard && rule.spec && !passesSpecFilter(game, id, rule.spec, entry.controller, card)) return false;
      if (rule.diedThisTurn && other.diedTurn !== game.turn.number) return false;
      return true;
    });
    if (options.length === 0) {
      delete card.pendingClone;
      return;
    }
    game.choice = {
      userId: entry.controller,
      kind: "cards",
      prompt: `${name}: Als Kopie welcher Karte soll es ins Spiel kommen? (Keine = als es selbst)`,
      options,
      min: 0,
      max: 1,
      step: { type: "clone", cardId: card.id },
      queue: [],
      ctx: null
    };
    return;
  }
  if (entry.entry === "devour") {
    // „As ~ enters, you may sacrifice any number of creatures. ~ enters with N +1/+1 counters for each.“
    const rule = defOf(game, card).rules.devour;
    const options = player.battlefield.filter(id => id !== card.id && (defOf(game, game.cards[id]).types[rule.what] || hasSubtype(defOf(game, game.cards[id]), rule.what)));
    if (options.length === 0) {
      delete card.pendingClone;
      return;
    }
    game.choice = { userId: entry.controller, kind: "cards", prompt: `${name}: Was soll verschlungen (geopfert) werden? Je ${rule.n} +1/+1-Marker.`, options, min: 0, max: options.length, step: { type: "devour", cardId: card.id, n: rule.n }, queue: [], ctx: null };
    return;
  }
  if (entry.entry === "absorbCounters") {
    // „As ~ enters, remove all counters from any number of …“
    const rule = defOf(game, card).rules.absorbCounters;
    const options = game.seats.flatMap(id => game.players[id].battlefield).filter(id => id !== card.id && rule.types.some(type => defOf(game, game.cards[id]).types[type]) && Object.values(game.cards[id].counters).some(n => n > 0));
    if (options.length === 0) {
      delete card.pendingClone;
      return;
    }
    game.choice = { userId: entry.controller, kind: "cards", prompt: `${name}: Von welchen Permanents sollen alle Marker entfernt werden?`, options, min: 0, max: options.length, step: { type: "absorbCounters", cardId: card.id, mult: rule.mult }, queue: [], ctx: null };
    return;
  }
  if (entry.entry === "chooseSide") {
    const names = defOf(game, card).rules?.chooseSide ?? [];
    if (names.length > 0) game.choice = { userId: entry.controller, kind: "yesno", prompt: `${name}: Welche Seite wählst du?`, options: names.map((_, i) => String(i + 1)), labels: Object.fromEntries(names.map((word, i) => [String(i + 1), word])), min: 1, max: 1, step: { type: "chooseSide", cardId: card.id }, queue: [], ctx: null };
    return;
  }
  if (entry.entry === "chooseType") {
    openTypeChoice(game, card, entry.controller);
    return;
  }
  const options = player.hand.filter(id => {
    const typeLine = defOf(game, game.cards[id]).typeLine;
    return entry.types.some(type => new RegExp(`\\b${type}\\b`, "i").test(typeLine));
  });
  if (options.length === 0) {
    card.tapped = true;
    return;
  }
  game.choice = {
    userId: entry.controller,
    kind: "cards",
    prompt: `${name}: Zeige eine Karte (${entry.types.join(" oder ")}) aus deiner Hand, damit es ungetappt ins Spiel kommt. Sonst kommt es getappt.`,
    options,
    min: 0,
    max: 1,
    step: { type: "reveal", cardId: card.id },
    queue: [],
    ctx: null
  };
}

/** Wartende Auslöser auf den Stapel legen; bei Auslösern mit Ziel wählt der Besitzer das Ziel. */
/** „Whenever one or more (creature) cards leave your graveyard“: Abgleich mit dem letzten Stand des Friedhofs. */
function checkGraveyardLeaves(game) {
  if (game.phase !== "playing") return;
  game.gySnap = game.gySnap ?? {};
  const watched = gameUses(game, "w:graveyard", rules => (rules.watches ?? []).includes("w:graveyard"));
  for (const userId of game.seats) {
    const now = game.players[userId].graveyard;
    const before = game.gySnap[userId];
    game.gySnap[userId] = [...now];
    if (gameUses(game, "cameFrom", rules => rules.triggers?.some(trigger => trigger.needs?.what === "cameFrom"))) game.exSnap = { ...game.exSnap, [userId]: [...game.players[userId].exile] };
    const fresh = watched ? new Set(game.players[userId].library) : null;
    const origin = game.libSnap?.[userId] ?? [];
    if (watched) game.libSnap = { ...game.libSnap, [userId]: [...fresh] };
    if (!before) continue;
    const had = new Set(before);
    for (const id of now) {
      if (had.has(id) || !game.cards[id]) continue;
      const card = game.cards[id];
      card.gyEnterTurn = game.turn.number; // „put there … this turn“
      if (!defOf(game, card).types.instant && !defOf(game, card).types.sorcery) noteTurn(game, userId, "descended");
      noteTurn(game, userId, "buried", ...(defOf(game, card).types.creature ? ["buried:creature"] : []));
      const from = origin.includes(id) ? "library" : card.gyOrigin ?? "hand";
      delete card.gyOrigin;
      emit(game, "w:graveyard", { card, player: userId, from }, [id]);
    }
    const current = new Set(now);
    const left = before.filter(id => !current.has(id));
    if (left.length === 0) continue;
    const creatureLeft = left.some(id => game.cards[id] && defOf(game, game.cards[id]).types.creature);
    noteTurn(game, userId, ...left.map(() => "leftGy"));
    game.players[userId].gyLeftTurn = game.turn.number; // „if a card left your graveyard this turn“
    for (const seat of game.seats) {
      for (const id of [...game.players[seat].battlefield]) {
        const source = game.cards[id];
        for (const trigger of defOf(game, source).rules?.triggers ?? []) {
          if (trigger.event !== "gyLeave" || source.owner !== userId) continue;
          if (trigger.creatureOnly && !creatureLeft) continue;
          if (trigger.types && !left.some(id => game.cards[id] && trigger.types.some(type => defOf(game, game.cards[id]).types[type]))) continue;
          if (trigger.needs && !evalCondition(game, { controller: source.owner, source: source.id, targets: [] }, trigger.needs)) continue;
          if (!onceAllowed(game, source, trigger)) continue;
          const times = trigger.each ? left.filter(cardId => game.cards[cardId] && (!trigger.creatureOnly || defOf(game, game.cards[cardId]).types.creature)).length : 1;
          for (let i = 0; i < times; i += 1) game.triggerQueue.push({ controller: source.owner, source: source.id, sourceName: defOf(game, source).name, trigger, subject: userId });
        }
      }
    }
  }
}

/** Lebensverlust seit dem letzten Abgleich: pro Zug mitzählen und „Whenever an opponent loses life“ auslösen. */
function checkLifeLoss(game) {
  if (game.phase !== "playing") return;
  game.lifeSnap = game.lifeSnap ?? {};
  for (const userId of game.seats) {
    const player = game.players[userId];
    const before = game.lifeSnap[userId];
    game.lifeSnap[userId] = player.life;
    if (before === undefined || player.life >= before) continue;
    const lost = before - player.life;
    if (player.lifeLossTurn !== game.turn.number) {
      player.lifeLossTurn = game.turn.number;
      player.lifeLostThisTurn = 0;
      emit(game, "w:firstLoss", { player: userId, amount: lost });
    }
    raiseSpeed(game, userId, MECH);
    player.lifeLostThisTurn += lost;
    for (const seat of game.seats) {
      for (const id of [...game.players[seat].battlefield]) {
        const source = game.cards[id];
        for (const trigger of defOf(game, source).rules?.triggers ?? []) {
          if (trigger.event !== "lifeLoss") continue;
          const owner = trigger.scope?.owner ?? "opp";
          if ((owner === "opp" && userId === source.owner) || (owner === "you" && userId !== source.owner)) continue;
          if (!onceAllowed(game, source, trigger)) continue;
          game.triggerQueue.push({ controller: source.owner, source: source.id, sourceName: defOf(game, source).name, trigger, subject: userId, damage: lost });
        }
      }
    }
  }
}

/** Das X eines gerade gewirkten Zauberspruchs („Whenever you cast a spell with {X} … put X +1/+1 counters“). */
const spellX = (game, subject) => {
  const spell = game.stack.findLast(item => item.kind === "spell" && item.cardId === subject.id);
  return spell?.x ? { x: spell.x } : {};
};

/** Wie viel Leben hat ein Spieler in diesem Zug verloren? */
function lifeLostThisTurn(game, userId) {
  const player = game.players[userId];
  if (!player) return 0;
  const recorded = player.lifeLossTurn === game.turn.number ? player.lifeLostThisTurn ?? 0 : 0;
  const pending = Math.max(0, (game.lifeSnap?.[userId] ?? player.life) - player.life); // noch nicht abgeglichener Verlust
  return recorded + pending;
}

/** Auslöser, die durch angreifende bzw. sterbende Kreaturen, Lebensgewinn … entstehen („causes a triggered ability … to trigger“). */
const TRIGGER_CAUSES = {
  attacking: new Set(["attacks", "creatureAttacks", "w:attacks", "youAttack", "w:declared"]),
  dying: new Set(["dies", "creatureDies"]),
  gain: new Set(["youGainLife", "w:firstGain"]),
  draw: new Set(["youDraw", "oppDraw", "anyDraw", "youDrawSecond", "youDrawNth"]),
  hit: new Set(["dealsCombatDamage", "creaturesDealDamage"]),
  cast: new Set(["castSpell", "castKind", "castCreature", "castNoncreature", "castNth", "castSecond", "selfCast", "w:cast"]),
  enter: new Set(["etb", "creatureEnters", "permanentEnters", "landEnters"]),
  move: new Set(["etb", "creatureEnters", "permanentEnters", "landEnters", "dies", "creatureDies", "permanentDies", "permanentLeaves", "leaves"])
};
/** Wie oft löst diese Fähigkeit zusätzlich aus („that ability triggers an additional time“)? */
function extraTriggers(game, item) {
  if (!item.source || !item.trigger || !gameUses(game, "triggerDouble", rules => rules.triggerDouble)) return 0;
  const source = game.cards[item.source];
  let times = 0;
  for (const id of game.players[item.controller]?.battlefield ?? []) {
    const doubler = game.cards[id];
    for (const rule of defOf(game, doubler).rules?.triggerDouble ?? []) {
      if (rule.kit) times += source && game.seats.some(seat => game.players[seat].battlefield.some(other => game.cards[other].attachedTo === doubler.id && hasSubtype(defOf(game, game.cards[other]), "equipment"))) && (source.id === doubler.id || (source.attachedTo === doubler.id && hasSubtype(defOf(game, source), "equipment"))) ? 1 : 0;
      else if (rule.host) times += doubler.attachedTo === item.source ? 1 : 0;
      else if (rule.sources) times += source && rule.sources.some(spec => FACT_TOOLS.fitsSpec(game, item.source, spec, item.controller, doubler)) ? 1 : 0;
      else {
        const { event, combat } = item.trigger;
        if (!(TRIGGER_CAUSES[rule.cause].has(event) || (rule.cause === "hit" && event === "w:damage" && combat && item.trigger.toWho))) continue;
        const cause = game.cards[item.subjectCard] ?? source;
        if (rule.spell && !(cause && castFilterOk(defOf(game, cause), rule.spell))) continue;
        if (rule.specs && !(cause && rule.specs.some(spec => FACT_TOOLS.fitsSpec(game, cause.id, spec, item.controller, doubler)))) continue;
        times += !rule.mine || cause?.owner === item.controller ? 1 : 0;
      }
    }
  }
  return Math.min(times, 8);
}

function flushTriggers(game) {
  for (const id of game.freshUntapped ?? []) if (onBattlefield(game, id)) game.cards[id].tapped = false;
  delete game.freshUntapped;
  checkGraveyardLeaves(game);
  checkLifeLoss(game);
  while (game.triggerQueue.length > 0 && !game.choice) {
    const next = game.triggerQueue.shift();
    if (game.players[next.controller]?.eliminated) continue; // Ausgeschiedene haben keine Auslöser mehr
    if (next.kind === "entry") {
      openEntryChoice(game, next);
      continue;
    }
    if (next.kind === "madness") {
      const card = game.cards[next.cardId];
      const player = game.players[next.controller];
      const madness = card ? defOf(game, card).rules?.madness : null;
      if (!card || !madness || !player.exile.includes(card.id)) continue;
      const affordable = !madness.hasX && player.life > madness.life && planPayment({ manaCost: madness.cost, pool: player.pool, sources: manaSources(game, next.controller) }).ok;
      if (!affordable) {
        player.exile.splice(player.exile.indexOf(card.id), 1);
        player.graveyard.push(card.id);
        addLog(game, `${nameOf(game, card.id)} kommt in den Friedhof (Madness nicht bezahlbar).`);
        continue;
      }
      openChoice(game, {
        userId: next.controller,
        kind: "yesno",
        prompt: `Madness: ${nameOf(game, card.id)} für ${describeCost(madness.cost)}${madness.life ? ` und ${madness.life} Leben` : ""} wirken?`,
        options: ["yes", "no"],
        labels: { yes: "Wirken", no: "In den Friedhof" },
        min: 1,
        max: 1,
        step: { type: "madness", cardId: card.id },
        queue: [],
        ctx: null
      });
      continue;
    }
    let { trigger } = next;
    if (!next.again) for (let i = extraTriggers(game, next); i > 0; i -= 1) game.triggerQueue.unshift({ ...next, again: true });
    if (trigger.modes && trigger.random) {
      // „choose one at random —“: der Modus wird zufällig bestimmt, danach wie ein normaler Auslöser
      const index = Math.floor(Math.random() * trigger.modes.length);
      const chosen = trigger.modes[index];
      addLog(game, `${next.sourceName}: Zufallsmodus „${chosen.label}“.`);
      trigger = { ...trigger, modes: undefined, effects: chosen.effects, specs: chosen.specs, unparsed: chosen.unparsed, summary: chosen.label };
    }
    const base = {
      controller: next.controller,
      source: next.source,
      sourceName: next.sourceName,
      subject: next.subject,
      subjectCard: next.subjectCard,
      subjectCounters: next.subjectCounters,
      damage: next.damage,
      ...(next.abilitySid ? { abilitySid: next.abilitySid } : {}),
      ...(trigger.event === "upkeep" && game.turn.drew ? { early: true } : {}), // die Karte fürs Ziehsegment liegt schon auf der Hand
      x: next.x, // „When ~ enters, draw X cards“: das beim Wirken bezahlte X
      text: trigger.summary || trigger.text,
      effects: trigger.effects,
      specs: trigger.specs,
      unparsed: trigger.unparsed
    };
    if (trigger.modes) {
      // „choose one that hasn't been chosen this turn“: schon gewählte Modi fallen weg
      const seenKey = `${next.source}|${trigger.text}`;
      const taken = trigger.fresh && game.modesTaken?.[seenKey]?.turn === game.turn.number ? game.modesTaken[seenKey].list : [];
      const openModes = trigger.modes.map((_, index) => String(index)).filter(index => !taken.includes(index));
      if (openModes.length === 0) continue;
      // Modaler Auslöser: erst den Modus wählen (bei „choose two“ zwei), dann ggf. Ziele
      const both = trigger.commanderPick && game.players[next.controller].battlefield.some(id => game.cards[id].cmd) ? trigger.commanderPick : null;
      openChoice(game, {
        userId: next.controller,
        kind: trigger.pick > 1 || both || trigger.range ? "cards" : "yesno",
        prompt: `${next.sourceName}: Wähle ${trigger.range ? `${trigger.range[0]} bis ${trigger.range[1]} Modi` : both ? "einen oder beide Modi" : "einen Modus"}.`,
        options: openModes,
        labels: Object.fromEntries(trigger.modes.map((mode, index) => [String(index), mode.label])),
        min: trigger.range?.[0] ?? trigger.pick ?? 1,
        max: trigger.range?.[1] ?? both ?? trigger.pick ?? 1,
        step: { type: "triggerMode", base, trigger },
        queue: [],
        ctx: null
      });
      continue;
    }
    if (trigger.effects.length === 0 && trigger.unparsed.length === 0) continue;
    if (trigger.specs.length === 0) {
      pushAbility(game, { ...base, targets: next.frozen ?? [] });
      continue;
    }
    openTriggerTarget(game, next.controller, base, [], next.sourceName, trigger.text);
  }
}

/** Fragt das nächste Ziel eines Auslösers ab (bei mehreren Zielen nacheinander). Gibt `false` zurück, wenn es kein gültiges Ziel gibt. */
function openTriggerTarget(game, controller, base, picked, sourceName, text) {
  const spec = base.specs[picked.length];
  const src = base.source && game.cards[base.source] ? { ...srcOfCard(game, game.cards[base.source]), subject: base.subject, subjectCard: base.subjectCard } : undefined;
  const groupUsed = spec.limitGroup === undefined ? 0 : picked.filter((id, index) => id !== "" && base.specs[index].limitGroup === spec.limitGroup).length;
  const full = spec.limitGroup !== undefined && groupUsed >= targetLimit(game, spec, controller, src);
  const taken = spec.limitGroup === undefined ? [] : picked.filter((id, index) => id !== "" && base.specs[index].limitGroup === spec.limitGroup);
  const options = full ? [] : validTargets(game, spec, controller, src).filter(id => !taken.includes(id) && !(spec.notSame !== undefined && [spec.notSame].flat().some(other => picked[other] === id)) && !(spec.rel && !relatedTargets(game, spec.rel, id, picked[spec.rel.to])));
  if (options.length === 0) {
    if (spec.optional) {
      // kein Ziel vorhanden: der Auslöser läuft ohne dieses Ziel weiter
      const rest = [...picked, ""];
      if (rest.length < base.specs.length) return openTriggerTarget(game, controller, base, rest, sourceName, text);
      pushAbility(game, { ...base, targets: rest });
      return true;
    }
    addLog(game, `${sourceName}: Auslöser verfällt (kein gültiges Ziel).`);
    return false;
  }
  game.choice = {
    userId: controller,
    kind: "targets",
    prompt: `Ziel ${base.specs.length > 1 ? `${picked.length + 1} von ${base.specs.length} ` : ""}für ${sourceName}: ${String(text ?? base.text).replace("~", sourceName)}`,
    options,
    min: spec.optional ? 0 : 1,
    max: 1,
    step: { type: "trigger", item: base, picked },
    queue: [],
    ctx: null
  };
  return true;
}

/** Führt Effekte aus. Gibt `true` zurück, wenn eine Auswahl geöffnet wurde (der Rest wartet in `choice.queue`). */
/** Führt eingeschobene Effekte aus; öffnet einer eine Auswahl, warten die übrigen samt `rest` in deren Warteschlange. */
function runSequence(game, sequence, ctx, rest) {
  for (let i = 0; i < sequence.length; i += 1) {
    if (runEffect(game, sequence[i], ctx, [...sequence.slice(i + 1), ...rest])) return true;
  }
  return false;
}

function runEffects(game, effects, ctx) {
  for (let i = 0; i < effects.length; i += 1) {
    game.actingFor = ctx.controller;
    const stopped = runEffect(game, effects[i], ctx, effects.slice(i + 1));
    delete game.actingFor;
    settleTokens(game, MECH);
    if (stopped) return true;
  }
  afterEffects(game, ctx);
  return false;
}

function afterEffects(game, ctx) {
  if (ctx.unparsed?.length > 0) {
    const manualCard = ctx.source ? game.cards[ctx.source] : null;
    game.manual = { userId: ctx.controller, text: ctx.unparsed.join(" "), source: ctx.sourceName ?? "", hints: manualHints(ctx.unparsed.join(" ")), cardId: manualCard?.id ?? null, imageUri: manualCard ? defOf(game, manualCard).imageUri ?? null : null };
    addLog(game, `${game.players[ctx.controller].name} muss einen Kartentext manuell umsetzen: ${ctx.unparsed.join(" ")}`);
  }
}

/** Beschriftung für Ziele, die keine Karten sind (Spieler, Einträge auf dem Stapel). */
const targetLabels = (game, options) => Object.fromEntries(options.flatMap(id => {
  const spell = game.stack.find(entry => entry.sid === id);
  return game.players[id] ? [[id, game.players[id].name]] : spell ? [[id, spell.cardId ? nameOf(game, spell.cardId) : spell.sourceName ?? "Fähigkeit"]] : [];
}));
/** Marker außerhalb eines Kartentextes legen (mit allen Verdopplern und Auslösern). */
const putCounters = (game, card, kind, n) => n > 0 && runEffect(game, { type: "counters", n, kind, self: true }, { controller: card.owner, source: card.id, sourceName: nameOf(game, card.id), targets: [] }, []);

function openChoice(game, choice) {
  game.choice = { min: 0, max: 1, queue: [], ...choice };
  return true;
}

/** Merkt sich, wie viel Leben ein Spieler in diesem Zug erhalten hat („if you gained life this turn“). */
function noteLifeGain(game, userId, amount) {
  const player = game.players[userId];
  if (!player || amount <= 0) return;
  if (player.lifeGainTurn !== game.turn.number) {
    player.lifeGainTurn = game.turn.number;
    player.lifeGained = 0;
  }
  if (player.lifeGained === 0) emit(game, "w:firstGain", { player: userId, amount });
  player.lifeGained += amount;
}

/** Verschiebt Zielindizes eines Effekts (für zusammengesetzte Modi). */
function shiftTargets(effect, offset) {
  if (!offset) return effect;
  const shift = value => {
    if (Array.isArray(value)) return value.map(shift);
    if (!value || typeof value !== "object" || value.type === "withCard") return value; // eigene Zielliste
    const next = {};
    for (const [key, part] of Object.entries(value)) {
      if (["t", "a", "b", "from", "to", "powerOf", "forTargetController"].includes(key) && typeof part === "number") next[key] = part + offset;
      else if (key === "ts" && Array.isArray(part)) next[key] = part.map(t => t + offset);
      else next[key] = key === "lend" ? part : shift(part); // verliehene Fähigkeiten haben eigene Ziele
    }
    return next;
  };
  return shift(effect);
}

/** Mehrere gewählte Modi zu einem Effekt mit gemeinsamen Zielen zusammenfügen (in Kartenreihenfolge). */
function combineModes(modes, list) {
  const out = { effects: [], specs: [], unparsed: [] };
  for (const index of [...list].sort((a, b) => a - b)) {
    const mode = modes[index];
    if (!mode) continue;
    const offset = out.specs.length;
    out.specs.push(...mode.specs.map(spec => (offset === 0 || (spec.limitGroup === undefined && spec.share === undefined && spec.notSame === undefined) ? spec : { ...spec, ...(spec.notSame !== undefined ? { notSame: [spec.notSame].flat().map(index => index + offset) } : {}), ...(spec.limitGroup !== undefined ? { limitGroup: spec.limitGroup + offset } : {}), ...(spec.share !== undefined ? { share: spec.share + offset } : {}) })));
    if (mode.extraCost) out.extraCost = (out.extraCost ?? "") + mode.extraCost;
    out.effects.push(...mode.effects.map(effect => shiftTargets(effect, offset)));
    out.unparsed.push(...mode.unparsed);
  }
  return out;
}

/** Wie viele Modi darf der Spieler wählen? */
function modeLimits(game, userId, spell) {
  const count = spell.modeCount ?? { min: 1, max: 1 };
  const commander = count.commanderMax && game.players[userId].battlefield.some(id => game.cards[id].cmd);
  return { min: Math.max(1, count.min), max: commander ? Math.max(count.max, count.commanderMax) : count.max };
}

/** Prüft eine Bedingung (siehe parseCondition in quantity.js) für den Kontrolleur aus `ctx`. */
/** Farben eines Ziels: Zauber auf dem Stapel oder Karte im Spiel. */
function colorsOfTarget(game, target) {
  const card = game.cards[target] ?? game.cards[game.stack.find(item => item.sid === target)?.cardId];
  return card ? colorsOfCard(game, card) : [];
}

const FACT_TOOLS = {
  onBattlefield: (game, id) => onBattlefield(game, id), couldSpend, attackTargetOwner, alive, defOf, hasSubtype, powerOf, toughnessOf, enteredThisTurn, colorsOfCard,
  lifeLost: (game, id) => lifeLostThisTurn(game, id),
  evalQuantity: (game, ctx, q) => evalQuantity(game, ctx, q),
  fitsSpec: (game, id, spec, controller, source) => subjectMatches(game, game.cards[id], spec, source) && passesSpecFilter(game, id, spec, controller, source)
};
/** Werkzeuge für mechanics.js. */
const MECH = {
  enteredThisTurn: (...args) => enteredThisTurn(...args), playerCounters, basePowerOf: (game, card) => basePower(game, card),
  fireDiscards: (...args) => fireDiscards(...args),
  shiftLife: (...args) => shiftLife(...args),
  alive: (...args) => alive(...args),
  lendCard: (...args) => lendCard(...args),
  cardFilterOk: (def, filter) => cardFilterOk(def, filter), runSequence: (...args) => runSequence(...args),
  partyIds: (...args) => partyIds(...args),
  lifeLost: (game, id) => lifeLostThisTurn(game, id),
  inGroup: (game, group, id, owner, card) => inGroup(game, group, id, owner, card, MECH), tapCard: (...args) => tapCard(...args),
  colorsOfCard: (...args) => colorsOfCard(...args),
  fitsSpec: (game, id, spec, controller, source) => FACT_TOOLS.fitsSpec(game, id, spec, controller, source), attackTargetOwner: (...args) => attackTargetOwner(...args), colorsOfDef, describeLimit, untapCard: (...args) => untapCard(...args),
  canPay: (game, userId, cost) => planPayment({ manaCost: cost, pool: game.players[userId].pool, sources: manaSources(game, userId) }).ok,
  payMana: (game, userId, cost) => {
    const plan = planPayment({ manaCost: cost, pool: game.players[userId].pool, sources: manaSources(game, userId) });
    if (!plan.ok) return false;
    tapSources(game, plan);
    spendSacrificial(game, plan.tap);
    settlePool(game.players[userId], plan);
    addLog(game, `${game.players[userId].name} bezahlt ${cost}.`);
    return true;
  },
  discardIds: (game, userId, ids, by) => {
    const player = game.players[userId];
    for (const id of ids) {
      player.hand.splice(player.hand.indexOf(id), 1);
      player.graveyard.push(id);
      addLog(game, `${player.name} wirft ${nameOf(game, id)} ab.`);
    }
    fireDiscards(game, ids, by);
  },
  destroyCard: (...args) => destroyCard(...args), dealDamage: (...args) => dealDamage(...args), drawCards: (...args) => drawCards(...args), lastCards: ctx => lastCards(ctx),
  parseEffects: text => COMMON_HELPERS.parseEffectText(text).effects,
  auraFits: (game, id, target) => {
    const def = defOf(game, game.cards[id]);
    return targetsLegal(game, def.rules?.spell?.specs ?? [], [target], game.cards[id].owner, srcOfDef(def, id), { checkLimit: false });
  },
  /** Welches Ziel eines Zaubers oder einer Fähigkeit darf auf `id` umgelenkt werden? (-1 = keines) */
  redirectSlot: (game, item, id) => {
    const source = item.cardId ? srcOfCard(game, game.cards[item.cardId]) : item.source && game.cards[item.source] ? srcOfCard(game, game.cards[item.source]) : undefined;
    return specsOfItem(game, item).findIndex((spec, index) => item.targets?.[index] && item.targets[index] !== id && validTargets(game, spec, item.controller, source).includes(id));
  },
  gameUses: (...args) => gameUses(...args), enteredThisTurn: (...args) => enteredThisTurn(...args),
  copyDef: (...args) => copyDef(...args), plainDef: (...args) => plainDef(...args), createCopyToken: (...args) => createCopyToken(...args), enterBattlefield: (...args) => enterBattlefield(...args),
  joinAttack: (...args) => joinAttack(...args), copyOnStack: (...args) => copyOnStack(...args),
  takeControl: (...args) => takeControl(...args), permanents: game => game.seats.flatMap(id => game.players[id].battlefield).map(id => game.cards[id]),
  fits: (game, id, spec, controller, source) => validTargets(game, spec, controller, { colors: [], id: source?.id ?? null }, { counting: true }).includes(id),
  hasKeyword: (...args) => hasKeyword(...args), holds: (...args) => evalCondition(...args),
  castFilterOk: (def, filter) => castFilterOk(def, filter), hasSubtype, turnFaceUp: (...args) => turnFaceUp(...args), applyPay: (...args) => applyPay(...args), shuffle,
  addLog, tick, newId, nameOf, defOf, powerOf, toughnessOf, isSick, onBattlefield: (game, id) => onBattlefield(game, id), leaveTo, tapCard, putCounters: (...args) => putCounters(...args), createToken,
  openChoice, runEffects, emit, fireTriggers, evalQuantity, playersOf, refreshShapes, queueCopies: (...args) => queueCopies(...args),
  matches: (game, card, spec, source) => FACT_TOOLS.fitsSpec(game, card.id, spec, card.owner, source),
  opponents: (game, userId) => alive(game).filter(id => id !== userId),
  creatures: game => alive(game).flatMap(id => game.players[id].battlefield).map(id => game.cards[id]).filter(card => defOf(game, card).types.creature),
  sacrifice: (game, card) => {
    addLog(game, `${game.players[card.owner].name} opfert ${nameOf(game, card.id)}.`);
    noteSacrifice(game, card);
    toGraveyard(game, card);
  },
  /** Karte aus Friedhof oder Exil unter der Kontrolle von `userId` ins Spiel bringen. */
  isGoaded: (game, card) => hasKeyword(game, card, "goaded") || (card.goadedBy?.length ?? 0) > 0 || staticGoaders(game, card).length > 0,
  enterFor: (game, card, userId) => {
    if (card.owner !== userId) {
      card.origOwner ??= card.owner;
      card.owner = userId;
    }
    game.players[userId].battlefield.push(card.id);
    const { tapped } = card;
    enterBattlefield(game, card);
    card.tapped ||= tapped;
  }
};
/** Erdgebändigtes Land stirbt oder geht ins Exil: Es kehrt getappt zurück. */
function noteEarthbent(game, card) {
  if (!card.earthbent || card.token || !onBattlefield(game, card.id)) return;
  game.triggerQueue.push({ controller: card.earthbent, source: card.id, sourceName: defOf(game, card).name, trigger: { event: "leaves", text: "Erdbändigen", effects: [{ type: "earthReturn", id: card.id }], specs: [], unparsed: [], summary: "Das Land kehrt getappt ins Spiel zurück." } });
}
/** Veränderte Typen, Farben und Fähigkeiten (shapes.js) für alle bleibenden Karten neu bestimmen. */
function refreshShapes(game) {
  if (!game.shapesUsed && !gameUses(game, "shaping", rules => rules.shaping)) return;
  const cards = game.seats.flatMap(id => game.players[id].battlefield).map(id => game.cards[id]).filter(Boolean);
  const before = new Map(cards.map(card => [card.id, card.shaped]));
  // Quellen und Filter lesen die unveränderte Karte, sonst schalten sich Effekte wechselseitig an und aus
  for (const card of cards) delete card.shaped;
  const active = [];
  for (const source of cards) {
    if (source.faceDown) continue;
    for (const [i, rule] of (defOf(game, source).rules?.shaping ?? []).entries()) {
      if (!tierOn(source, rule)) continue;
      if (rule.cond && !evalCondition(game, { controller: source.owner, source: source.id, targets: [] }, rule.cond)) continue;
      active.push({ source, rule, tag: `${source.id}.${i}` });
    }
  }
  const found = [];
  for (const card of cards) {
    const layers = [];
    for (const { source, rule, tag } of active) {
      const applies = rule.scope === "self" ? source === card
        : rule.scope === "host" ? source.attachedTo === card.id
        : rule.scope === "pair" ? Boolean(partnerOf(game, source)) && (source === card || partnerOf(game, source) === card)
        : (rule.scope === "all" || (rule.scope === "opp") === (source.owner !== card.owner)) && !(rule.scope === "youOther" && source === card);
      if (applies && (!rule.spec || subjectMatches(game, card, rule.spec, source))) {
        if (rule.shape?.chosenType && !source.chosenType) continue;
        layers.push({ at: source.sinceSeq ?? 0, tag, shape: rule.shape?.chosenType ? { ...rule.shape, subtypes: [source.chosenType] } : rule.shape, lend: rule.lend });
      }
    }
    layers.push(...(card.layers ?? []).filter(layer => !layer.ring || layer.ring === card.owner));
    if (layers.length > 0) found.push([card, layers.sort((a, b) => a.at - b.at)]);
  }
  for (const [card, layers] of found) {
    const key = `shape:${card.id}`;
    const sig = `${card.def}|${card.mask ?? ""}${card.attachedTo && plainDef(game, card).rules?.reconfigure ? "gear" : ""}|${layers.map(layer => layer.tag).join(",")}`;
    if (before.get(card.id) !== key || game.xdefs[key]?.sig !== sig) game.xdefs[key] = { ...deriveDef(plainDef(game, card), layers), sig };
    before.delete(card.id);
    card.shaped = key;
  }
  for (const [id, key] of before) if (key) delete game.xdefs[key];
}
/** Zugprotokoll für Bedingungen wie „if a creature died under your control this turn“ (Zähler je Spieler). */
function noteTurn(game, userId, ...keys) {
  if (game.phase !== "playing") return;
  if (game.turnLog?.turn !== game.turn.number) game.turnLog = { turn: game.turn.number };
  const log = (game.turnLog[userId] ??= {});
  for (const key of keys) log[key] = (log[key] ?? 0) + 1;
}
/** Ascend: mit zehn bleibenden Karten kommt der Segen der Stadt und bleibt bis Spielende. */
function checkBlessing(game) {
  if (!gameUses(game, "ascend", rules => rules.ascend)) return;
  for (const userId of game.seats) {
    const player = game.players[userId];
    if (player.blessing || player.battlefield.length < 10 || !player.battlefield.some(id => defOf(game, game.cards[id]).rules?.ascend)) continue;
    player.blessing = true;
    addLog(game, `${player.name} erhält den Segen der Stadt (Ascend).`);
  }
}

function evalCondition(game, ctx, cond) {
  const controller = game.players[ctx.controller];
  const sourceCard = ctx.source ? game.cards[ctx.source] : null;
  const mine = controller.battlefield.map(id => game.cards[id]);
  return Boolean(
    (cond.kind === "fact" && factHolds(game, ctx, cond, FACT_TOOLS)) ||
    mechHolds(game, ctx, cond, MECH) ||
    (cond.kind === "selfDiscarded" && sourceCard?.discardTurn === game.turn.number) ||
    (cond.kind === "selfAttached" && Boolean(sourceCard?.attachedTo)) ||
    (cond.kind === "gifted" && Boolean(sourceCard?.gifted)) ||
    (cond.kind === "not" && !evalCondition(game, ctx, cond.cond)) ||
    (cond.kind === "anyOf" && cond.conds.some(part => evalCondition(game, ctx, part))) ||
    (cond.kind === "allOf" && cond.conds.every(part => evalCondition(game, ctx, part))) ||
    (cond.kind === "tokenCreated" && controller.tokenTurn === game.turn.number) ||
    (cond.kind === "attackedWith" && (game.turn.attackerIds?.[ctx.controller]?.length ?? 0) >= cond.n) ||
    (cond.kind === "oppCastCount" && alive(game).some(id => id !== ctx.controller && game.players[id].castTurn === game.turn.number && game.players[id].castsThisTurn >= cond.n)) ||
    (cond.kind === "oppCastColor" && alive(game).some(id => id !== ctx.controller && game.players[id].castColors?.turn === game.turn.number && cond.colors.some(color => game.players[id].castColors.colors.includes(color)))) ||
    (cond.kind === "oppLowLife" && alive(game).some(id => id !== ctx.controller && game.players[id].life <= cond.n)) ||
    (cond.kind === "selfAttacking" && (game.combat?.attackers ?? []).some(entry => entry.id === ctx.source)) ||
    (cond.kind === "selfAttacked" && sourceCard?.attackedTurn === game.turn.number) ||
    (cond.kind === "creaturePower" && mine.some(card => defOf(game, card).types.creature && powerOf(game, card) >= cond.n)) ||
    (cond.kind === "commander" && mine.some(card => card.cmd)) ||
    (cond.kind === "playerLostLife" && alive(game).some(id => (cond.who !== "opp" || id !== ctx.controller) && lifeLostThisTurn(game, id) >= cond.n)) ||
    (cond.kind === "controls" && (validTargets(game, { ...cond.spec, ctrl: "you" }, ctx.controller, { colors: [], id: ctx.source }, { counting: true }).filter(id => !(cond.other && id === ctx.source)).length >= cond.n) !== Boolean(cond.negate)) ||
    (cond.kind === "attacked" && (game.turn.attackedOpponents?.[ctx.controller]?.length ?? 0) > 0) ||
    (cond.kind === "gainedLife" && controller.lifeGainTurn === game.turn.number && (controller.lifeGained ?? 0) >= cond.n) ||
    (cond.kind === "oppDamaged" && alive(game).some(id => id !== ctx.controller && game.players[id].damagedTurn === game.turn.number)) ||
    (cond.kind === "beforeAttackers" && game.turn.active === ctx.controller && (game.turn.phase === "attackers" ? game.turn.combats === 1 : ["upkeep", "draw", "main1"].includes(game.turn.phase) && !(game.turn.combats > 0))) ||
    (cond.kind === "strongerAttacker" && sourceCard && (game.combat?.attackers ?? []).some(entry => entry.id !== sourceCard.id && game.cards[entry.id] && powerOf(game, game.cards[entry.id]) > powerOf(game, sourceCard))) ||
    (cond.kind === "monarch" && game.monarch === ctx.controller) ||
    (cond.kind === "selfTapped" && sourceCard?.tapped) ||
    (cond.kind === "oppMoreLands" && game.seats.some(id => id !== ctx.controller && game.players[id].battlefield.filter(c => defOf(game, game.cards[c]).types.land).length > controller.battlefield.filter(c => defOf(game, game.cards[c]).types.land).length)) ||
    (cond.kind === "life" && (cond.op === "gte" ? controller.life >= cond.n : controller.life <= cond.n)) ||
    (cond.kind === "revealedType" && ctx.rev && game.cards[ctx.rev] && defOf(game, game.cards[ctx.rev]).types[cond.type]) ||
    (cond.kind === "revealedOnTop" && ctx.rev && controller.library.at(-1) === ctx.rev) ||
    (cond.kind === "notDrewThisWay" && !(ctx.drewCount > 0)) ||
    (cond.kind === "targetColor" && colorsOfTarget(game, ctx.targets?.[cond.t]).includes(cond.color)) ||
    (cond.kind === "inCombat" && ["attackers", "blockers", "damage"].includes(game.turn.phase)) ||
    (cond.kind === "declined" && ctx.didMay === false) ||
    (cond.kind === "emptyHand" && controller.hand.length === 0) ||
    (cond.kind === "graveyard" && controller.graveyard.length >= cond.n) ||
    (cond.kind === "castFromExile" && Boolean(ctx.castInfo?.fromExile)) ||
    (cond.kind === "castFromHand" && Boolean(ctx.castInfo?.fromHand || sourceCard?.castZone === "hand")) ||
    (cond.kind === "wasCast" && Boolean(sourceCard?.castZone)) ||
    (cond.kind === "firstCombat" && game.turn.combats === 1 && game.turn.active === ctx.controller) ||
    (cond.kind === "notExerted" && sourceCard && sourceCard.exertedTurn !== game.turn.number) ||
    (cond.kind === "castInMain" && Boolean(ctx.castInfo?.inMain)) ||
    (cond.kind === "kicked" && Boolean(ctx.castInfo?.kicked || sourceCard?.kicked)) ||
    (cond.kind === "gyStaticCond" && sourceCard && game.players[ctx.controller].graveyard.includes(sourceCard.id)) ||
    (cond.kind === "gyLeftThisTurn" && controller.gyLeftTurn === game.turn.number) ||
    (cond.kind === "coven" && new Set(mine.filter(card => defOf(game, card).types.creature).map(card => powerOf(game, card))).size >= 3) ||
    (cond.kind === "uniqueName" && ctx.subjectCard && game.cards[ctx.subjectCard] && (() => {
      const own = defOf(game, game.cards[ctx.subjectCard]).name;
      return !mine.some(card => card.id !== ctx.subjectCard && defOf(game, card).types.creature && defOf(game, card).name === own) && !controller.graveyard.some(id => defOf(game, game.cards[id]).types.creature && defOf(game, game.cards[id]).name === own);
    })()) ||
    (cond.kind === "countersPlaced" && (ctx.countersPlaced ?? 0) >= cond.n) ||
    (cond.kind === "notSubjectTurn" && ctx.subject && game.turn.active !== ctx.subject) ||
    (cond.kind === "subjectMoreLands" && ctx.subject && game.players[ctx.subject] && game.players[ctx.subject].battlefield.filter(id => defOf(game, game.cards[id]).types.land).length > controller.battlefield.filter(id => defOf(game, game.cards[id]).types.land).length) ||
    (cond.kind === "selfPower" && sourceCard && powerOf(game, sourceCard) >= cond.n) ||
    (cond.kind === "discardedType" && (ctx.discardedIds ?? []).some(id => game.cards[id] && (cond.type === "card" || (cond.non ? !defOf(game, game.cards[id]).types[cond.type] : defOf(game, game.cards[id]).types[cond.type])))) ||
    (cond.kind === "milledType" && (ctx.milledIds ?? []).some(id => game.cards[id] && (cond.non ? !defOf(game, game.cards[id]).types[cond.type] : defOf(game, game.cards[id]).types[cond.type]))) ||
    (cond.kind === "subjectPower" && ctx.subjectCard && game.cards[ctx.subjectCard] && sourceCard && (cond.op === "lt" ? powerOf(game, game.cards[ctx.subjectCard]) < powerOf(game, sourceCard) : powerOf(game, game.cards[ctx.subjectCard]) > powerOf(game, sourceCard))) ||
    (cond.kind === "quantityAtLeast" && evalQuantity(game, ctx, cond.q) >= cond.n) ||
    (cond.kind === "selfCounters" && (sourceCard?.counters?.[cond.counter] ?? 0) >= cond.n) ||
    (cond.kind === "subjectOppHand" && ctx.subject && ctx.subject !== ctx.controller && (game.players[ctx.subject]?.hand.length ?? 0) >= cond.n) ||
    (cond.kind === "yourTurn" && game.turn.active === ctx.controller) ||
    (cond.kind === "notYourTurn" && game.turn.active !== ctx.controller) ||
    (cond.kind === "selfUntapped" && sourceCard && !sourceCard.tapped) ||
    (cond.kind === "counterPutThisTurn" && game.turn.counterPut?.[ctx.controller] === game.turn.number) ||
    (cond.kind === "controlsCount" && mine.filter(card => typeMatches(defOf(game, card), cond.what) || hasSubtype(defOf(game, card), cond.what)).length >= cond.n) ||
    (cond.kind === "castCount" && controller.castTurn === game.turn.number && (cond.noncreature ? controller.noncreatureCasts ?? 0 : controller.castsThisTurn ?? 0) >= cond.n) ||
    (cond.kind === "oppGraveyard" && game.seats.some(id => id !== ctx.controller && game.players[id].graveyard.length >= cond.n))
  );
}

/** Wertet eine Mengenangabe aus (siehe quantity.js). */
const CARD_TYPES = ["artifact", "battle", "creature", "enchantment", "instant", "kindred", "land", "planeswalker", "sorcery"];

/** Größe der Party: je höchstens ein Kleriker, Schurke, Krieger und Zauberer, jede Kreatur zählt nur für eine Rolle. */
function partySize(defs) {
  const roles = ["cleric", "rogue", "warrior", "wizard"];
  const best = (role, used) => (role === roles.length ? 0 : Math.max(best(role + 1, used), ...defs.map((def, i) => (used.includes(i) || !hasSubtype(def, roles[role]) ? 0 : 1 + best(role + 1, [...used, i])))));
  // je Rolle genügen vier Anwärter, mehr Auswahl ändert das Ergebnis nicht
  const keep = new Set(roles.flatMap(role => defs.map((def, i) => [def, i]).filter(([def]) => hasSubtype(def, role)).slice(0, 4).map(([, i]) => i)));
  defs = defs.filter((_, i) => keep.has(i));
  return best(0, []);
}

function evalQuantity(game, ctx, q) {
  const me = game.players[ctx.controller];
  const source = ctx.source ? game.cards[ctx.source] : null;
  const itCard = () => (ctx.subjectCard && game.cards[ctx.subjectCard]) || (ctx.targets?.[0] && game.cards[ctx.targets[0]]) || source;
  const statOf = (card, stat, snapId) => {
    const snap = snapId ? ctx.snap?.[snapId] : null;
    if (!card) return snap ? snap[stat] ?? 0 : 0;
    const def = defOf(game, card);
    if (stat === "mv") return def.manaValue ?? snap?.mv ?? 0;
    if (onBattlefield(game, card.id) && def.types.creature) return stat === "power" ? powerOf(game, card) : toughnessOf(game, card);
    return snap?.[stat] ?? card.lastStats?.[stat] ?? (stat === "power" ? def.power ?? 0 : def.toughness ?? 0);
  };
  let value = 0;
  switch (q.kind) {
    case "amount": value = evalAmount(game, ctx, q, FACT_TOOLS); break;
    case "stat": {
      const card = q.ref === "self" ? source : q.ref === "exiled" ? game.cards[ctx.lastExiled?.at(-1)] ?? itCard() : q.ref === "sacrificed" ? (ctx.sacrificed ? game.cards[ctx.sacrificed] ?? null : itCard()) : q.ref === "attached" ? (source?.attachedTo ? game.cards[source.attachedTo] : null) : itCard();
      value = statOf(card, q.stat, q.ref === "sacrificed" ? ctx.sacrificed : card?.id);
      break;
    }
    case "attackedTimes": {
      const card = ctx.subjectCard ? game.cards[ctx.subjectCard] : source;
      value = card?.attackedTurn === game.turn.number ? card.attackCount ?? 1 : 0;
      break;
    }
    case "subjectCounters": value = Object.values(ctx.subjectCounters ?? {}).reduce((sum, n) => sum + Math.max(0, n), 0); break;
    case "commanderCasts": value = Object.values(game.players[ctx.controller]?.cmdCasts ?? {}).reduce((sum, n) => sum + n, 0); break;
    case "opponents": value = alive(game).filter(id => id !== ctx.controller).length; break;
    case "revealed": {
      const defs = (ctx.revealedIds ?? []).filter(id => game.cards[id]).map(id => defOf(game, game.cards[id]));
      value = q.stat === "greatest" ? Math.max(0, ...defs.map(def => def.manaValue ?? 0)) : defs.filter(def => !q.nonland || !def.types.land).length;
      break;
    }
    case "life": value = me.life; break;
    case "totalMv": value = me.battlefield.filter(id => passesSpecFilter(game, id, q.spec, ctx.controller, { id: ctx.source })).reduce((sum, id) => sum + (defOf(game, game.cards[id]).manaValue ?? 0), 0); break;
    case "lifeGained": value = me.lifeGainTurn === game.turn.number ? me.lifeGained ?? 0 : 0; break;
    case "drawnThisTurn": value = me.drawTurn === game.turn.number ? me.drawsThisTurn ?? 0 : 0; break;
    case "diedThisTurn": value = game.creatureDeaths?.turn === game.turn.number ? (q.nontoken ? game.creatureDeaths.real ?? 0 : game.creatureDeaths.n) : 0; break;
    case "domain": value = Object.keys(BASIC_COLORS).filter(type => me.battlefield.some(id => defOf(game, game.cards[id]).types.land && hasSubtype(defOf(game, game.cards[id]), type))).length; break;
    case "graveyardTypes": value = CARD_TYPES.filter(type => me.graveyard.some(id => new RegExp(`\\b${type}\\b`, "i").test(defOf(game, game.cards[id]).typeLine))).length; break;
    case "totalPower": value = me.battlefield.filter(id => defOf(game, game.cards[id]).types.creature).reduce((sum, id) => sum + powerOf(game, game.cards[id]), 0); break;
    case "party": value = partySize(me.battlefield.map(id => defOf(game, game.cards[id])).filter(def => def.types.creature)); break;
    case "ownLastCounters":
      // Marker der Quelle: auf dem Schlachtfeld oder zuletzt bekannt (Modular)
      value = source ? (onBattlefield(game, source.id) ? source.counters : source.lastCounters)?.[q.counter] ?? 0 : 0;
      break;
    case "devotion":
      for (const id of me.battlefield) {
        for (const [, symbol] of String(defOf(game, game.cards[id]).manaCost ?? "").matchAll(/\{([^}]+)\}/g)) if (q.colors.some(color => symbol.split("/").includes(color))) value += 1;
      }
      break;
    case "castsThisTurn": value = me.castTurn === game.turn.number ? me.castsThisTurn ?? 0 : 0; break;
    case "colorsSpent": value = ctx.castInfo?.colors ?? game.cards[ctx.source]?.enterColors ?? 0; break;
    case "oppsHitBySelfOrDragon": value = new Set((game.turn.combatHits ?? []).filter(hit => hit.player !== ctx.controller && (hit.dragon || hit.source === ctx.source)).map(hit => hit.player)).size; break;
    case "milledTotal": value = (ctx.milledIds ?? []).reduce((sum, id) => sum + (game.cards[id] ? defOf(game, game.cards[id]).manaValue ?? 0 : 0), 0); break;
    case "exiledMv": {
      const last = game.cards[(ctx.lastExiled ?? []).at(-1)];
      value = last ? defOf(game, last).manaValue ?? 0 : 0;
      break;
    }
    case "powerDiff": {
      const other = game.cards[ctx.targets?.[q.t]];
      value = other && source && onBattlefield(game, other.id) ? powerOf(game, other) - powerOf(game, source) : 0;
      break;
    }
    case "oppsControl": value = alive(game).filter(id => id !== ctx.controller && validTargets(game, { ...q.spec, ctrl: undefined }, ctx.controller, { colors: [], id: ctx.source }, { counting: true }).some(cardId => game.cards[cardId]?.owner === id)).length; break;
    case "lifeLost": value = ctx.lifeLost ?? 0; break;
    case "eventAmount": value = Math.max(0, (ctx.damage ?? ctx.lifeLost ?? 0) * (q.times ?? 1) + (q.plus ?? 0)); break; // „that much“, „that many“
    case "sharesTypeAttacking": {
      const it = ctx.subjectCard ? game.cards[ctx.subjectCard] : null;
      const mine = it ? subtypesOf(defOf(game, it)) : [];
      value = it ? (game.combat?.attackers ?? []).filter(a => a.id !== it.id && game.cards[a.id] && (defOf(game, game.cards[a.id]).rules?.changeling || defOf(game, it).rules?.changeling || subtypesOf(defOf(game, game.cards[a.id])).some(word => mine.includes(word)))).length : 0;
      break;
    }
    case "countersAmong": value = game.players[ctx.controller].battlefield.map(id => game.cards[id]).filter(card => defOf(game, card).types.creature).reduce((sum, card) => sum + Object.values(card.counters ?? {}).reduce((a, b) => a + Math.max(0, b), 0), 0); break;
    case "discardedStat": {
      const last = (ctx.discardedIds ?? []).at(-1);
      value = last && game.cards[last] ? defOf(game, game.cards[last]).manaValue ?? 0 : 0;
      break;
    }
    case "destroyedThisWay": value = q.nonartifactCreatures ? ctx.destroyedNonartifactCreatures ?? 0 : ctx.destroyedCount ?? 0; break;
    case "exiledThisWay": value = (ctx.exiledCards ?? []).filter(id => game.cards[id] && (!q.type || defOf(game, game.cards[id]).types[q.type])).length; break;
    case "oppsMoreCreatures": {
      const mine = game.players[ctx.controller].battlefield.filter(id => defOf(game, game.cards[id]).types.creature).length;
      value = alive(game).filter(id => id !== ctx.controller && game.players[id].battlefield.filter(cardId => defOf(game, game.cards[cardId]).types.creature).length > mine).length;
      break;
    }
    case "playersLostLife": value = alive(game).filter(id => lifeLostThisTurn(game, id) > 0 && (q.who !== "opp" || id !== ctx.controller)).length; break;
    case "oppAttacked": value = game.turn.attackedOpponents?.[ctx.controller]?.length ?? 0; break;
    case "kickCount": value = ctx.castInfo?.kickCount ?? (ctx.source ? game.cards[ctx.source]?.kickCount : 0) ?? 0; break;
    case "zone": value = (q.zone === "hand" ? me.hand : q.zone === "allGraveyards" ? game.seats.flatMap(id => game.players[id].graveyard) : me.graveyard).filter(id => !q.type || (q.type === "instant and sorcery" ? defOf(game, game.cards[id]).types.instant || defOf(game, game.cards[id]).types.sorcery : typeMatches(defOf(game, game.cards[id]), q.type))).length; break;
    case "counters": {
      const card = q.ref === "self" ? source : itCard();
      value = card ? (q.counter === "any" ? Object.values(card.counters).reduce((a, b) => a + b, 0) : card.counters[q.counter] ?? 0) : 0;
      break;
    }
    case "greatest": {
      const ids = me.battlefield.filter(id => typeMatches(defOf(game, game.cards[id]), q.what) && !(q.other && id === ctx.source) && (!q.spec || passesSpecFilter(game, id, { ...q.spec, ctrl: undefined }, ctx.controller, { id: ctx.source })));
      value = Math.max(0, ...ids.map(id => statOf(game.cards[id], q.stat)));
      break;
    }
    case "distinctLands": value = new Set(me.battlefield.filter(id => defOf(game, game.cards[id]).types.land).map(id => defOf(game, game.cards[id]).name)).size; break;
    case "attacking": value = (game.combat?.attackers ?? []).filter(attacker => game.cards[attacker.id]?.owner === ctx.controller).length; break;
    case "colorsAmong": {
      const colors = new Set();
      for (const id of game.players[ctx.controller]?.battlefield ?? []) for (const color of colorsOfCard(game, game.cards[id])) colors.add(color);
      value = colors.size;
      break;
    }
    case "count": {
      const owners = q.who === "you" ? [ctx.controller] : q.who === "opp" ? game.seats.filter(id => id !== ctx.controller) : q.who === "subject" ? [ctx.subject ?? game.cards[ctx.targets?.[0]]?.owner ?? ctx.targets?.[0]].filter(Boolean) : game.seats;
      value = validTargets(game, { ...q.spec, ctrl: undefined }, ctx.controller, { colors: [], id: ctx.source }, { counting: true }).filter(id => game.cards[id] && owners.includes(game.cards[id].owner)).length;
      break;
    }
    default: value = mechAmount(game, ctx, q, MECH) ?? 0;
  }
  if (q.half) value = q.half === "up" ? Math.ceil(value / 2) : Math.floor(value / 2);
  return Math.max(0, value * (q.mult ?? 1));
}

/** Anzahl für „… for each …“. */
function perCount(game, ctx, per) {
  const mine = game.players[ctx.controller];
  const ofType = (ids, type) => ids.filter(id => defOf(game, game.cards[id]).types[type]).length;
  const everyone = type => game.seats.reduce((sum, id) => sum + ofType(game.players[id].battlefield, type), 0);
  switch (per) {
    case "creature you control": return ofType(mine.battlefield, "creature");
    case "land you control": return ofType(mine.battlefield, "land");
    case "artifact you control": return ofType(mine.battlefield, "artifact");
    case "creature your opponents control": return game.seats.filter(id => id !== ctx.controller).reduce((sum, id) => sum + ofType(game.players[id].battlefield, "creature"), 0);
    case "creature": return everyone("creature");
    case "land": return everyone("land");
    case "artifact": return everyone("artifact");
    case "card in your hand": return mine.hand.length;
    case "card in your graveyard": return mine.graveyard.length;
    case "land card in your graveyard": return mine.graveyard.filter(id => defOf(game, game.cards[id]).types.land).length;
    case "artifact card in your graveyard": return mine.graveyard.filter(id => defOf(game, game.cards[id]).types.artifact).length;
    case "creature card in your graveyard": return mine.graveyard.filter(id => defOf(game, game.cards[id]).types.creature).length;
    case "artifact your opponents control": return game.seats.filter(id => id !== ctx.controller).reduce((sum, id) => sum + ofType(game.players[id].battlefield, "artifact"), 0);
    case "land your opponents control": return game.seats.filter(id => id !== ctx.controller).reduce((sum, id) => sum + ofType(game.players[id].battlefield, "land"), 0);
    case "other creature you control": return ofType(mine.battlefield, "creature") - (ctx.source && mine.battlefield.includes(ctx.source) && defOf(game, game.cards[ctx.source]).types.creature ? 1 : 0);
    case "opponent": return alive(game).filter(id => id !== ctx.controller).length;
    case "attacking creature": return game.combat?.attackers?.length ?? 0;
    case "creature you control with a +1/+1 counter": return mine.battlefield.filter(id => defOf(game, game.cards[id]).types.creature && (game.cards[id].counters["+1/+1"] ?? 0) > 0).length;
    default: return 0;
  }
}

/** Schwurmarken (Promise of Loyalty): die Kreatur kann `controller` nicht angreifen, solange sie eine trägt. */
function putVow(game, ids, controller) {
  for (const id of ids) {
    const card = game.cards[id];
    if (!card) continue;
    card.counters.vow = (card.counters.vow ?? 0) + 1;
    card.vowTo = [...new Set([...(card.vowTo ?? []), controller])];
    fireCountersPut(game, card, "vow");
    addLog(game, `${nameOf(game, id)} erhält eine Schwurmarke.`);
  }
}

/** Nimmt eine Karte aus ihrer jetzigen Zone (Bibliothek, Hand, Friedhof, Exil) – `false`, wenn sie in keiner liegt. */
function pullCard(game, id) {
  for (const userId of game.seats) {
    for (const zone of ["library", "hand", "graveyard", "exile", "command"]) {
      const list = game.players[userId][zone];
      const index = list.indexOf(id);
      if (index === -1) continue;
      list.splice(index, 1);
      return true;
    }
  }
  return false;
}

/** Assimilieren: Karte (oder gegnerische Kreatur) kommt mit +1/+1-Marker unter deine Kontrolle und wird Borg-Artefaktkreatur. */
function assimilate(game, id, ctx) {
  const card = game.cards[id];
  if (!card) return false;
  const label = nameOf(game, id);
  const mark = () => {
    card.assimilated = true;
    card.assimilatedBy = ctx.source ?? null;
  };
  if (onBattlefield(game, id)) {
    takeControl(game, card, ctx.controller, false);
    mark();
  } else {
    if (!pullCard(game, id)) return false;
    resetCardState(card);
    game.players[ctx.controller].battlefield.push(id);
    card.owner = ctx.controller; // der Besitzer bleibt (origOwner)
    mark();
  }
  card.counters["+1/+1"] = (card.counters["+1/+1"] ?? 0) + counterAmount(game, card, "+1/+1", 1);
  return { card, label };
}

/** Marker eines verlassenen Permanents auf ein anderes legen. */
function placeCounters(game, card, counters) {
  for (const [kind, n] of Object.entries(counters ?? {})) {
    if (n <= 0) continue;
    const placed = counterAmount(game, card, kind, n);
    card.counters[kind] = Math.min(MAX_COUNTERS, (card.counters[kind] ?? 0) + placed);
    card.counterTurn = game.turn.number;
    fireCountersPut(game, card, kind, placed);
  }
}

/** +1/+1-Marker auf eine der Karten: bei nur einer Möglichkeit sofort, sonst wählt der Spieler. */
function pickForCounters(game, ctx, rest, options, n, prompt) {
  if (options.length === 0) return false;
  if (options.length === 1) {
    placeCounters(game, game.cards[options[0]], { "+1/+1": n });
    addLog(game, `${nameOf(game, options[0])} erhält ${n}× +1/+1.`);
    return false;
  }
  return openChoice(game, { userId: ctx.controller, kind: "cards", prompt, options, min: 1, max: 1, step: { type: "countersChoose", kind: "+1/+1", n }, queue: rest, ctx });
}

function runEffect(game, rawEffect, ctx, rest) {
  markPool(game, rawEffect, ctx);
  // X: berechnete Menge („where X is …“) oder der beim Wirken gewählte Wert.
  if (rawEffect.xRef) {
    const value = evalQuantity(game, rawEffect.quantityFor ? { ...ctx, controller: rawEffect.quantityFor } : ctx, rawEffect.xRef);
    const fill = v => (v === "X" ? value : v === "-X" ? -value : v);
    rawEffect = { ...rawEffect, n: rawEffect.n === "X" ? value * (rawEffect.negate ? -1 : 1) : fill(rawEffect.n), p: fill(rawEffect.p), th: fill(rawEffect.th), ...(rawEffect.count !== undefined ? { count: fill(rawEffect.count) } : {}), xRef: undefined, xValue: value };
  } else if (rawEffect.p === "X" || rawEffect.th === "X" || rawEffect.p === "-X" || rawEffect.th === "-X") {
    const value = Math.max(0, ctx.x ?? 0);
    const fill = v => (v === "X" ? value : v === "-X" ? -value : v);
    rawEffect = { ...rawEffect, p: fill(rawEffect.p), th: fill(rawEffect.th) };
  }
  let effect = rawEffect.n === "X" ? { ...rawEffect, n: Math.max(0, ctx.x ?? 0) * (rawEffect.negate ? -1 : 1) } : rawEffect;
  if (effect.per) effect = { ...effect, n: effect.n * perCount(game, ctx, effect.per) };
  if (effect.perQ) {
    const times = evalQuantity(game, effect.quantityFor ? { ...ctx, controller: effect.quantityFor } : ctx, effect.perQ);
    effect = effect.n === undefined && typeof effect.p === "number" ? { ...effect, p: effect.p * times, th: effect.th * times, perQ: undefined } : { ...effect, n: effect.n * times, perQ: undefined };
  }
  const ref = effect.xFrom ?? effect.nFrom;
  if (ref) {
    const targetId = ctx.targets[ref.t];
    const info = ctx.snap?.[targetId] ?? snapshotTargets(game, [targetId])[targetId] ?? {};
    let value = info[ref.stat] ?? 0;
    if (ref.cast) value = (ctx.castInfo?.[ref.cast] ?? 0) * (ref.mult ?? 1);
    if (ref.digMv) value = ctx.digMv ?? 0;
    if (ref.damage) value = ctx.damage ?? 0;
    if (ref.discarded) value = ctx.discarded ?? 0;
    effect = { ...effect, n: (ref.negate ? -value : value) + (effect.plus ?? 0) };
  }
  const controller = game.players[ctx.controller];
  const name = ctx.sourceName ?? "Effekt";
  const sourceCard = ctx.source ? game.cards[ctx.source] : null;
  const targetCard = effect.t !== undefined ? game.cards[ctx.targets[effect.t]] : null;
  switch (effect.type) {
    case "draw":
      for (const id of playersOf(game, effect.who, ctx)) {
        const drawn = drawCards(game, id, effect.n);
        if (id === ctx.controller) ctx.drewCount = (ctx.drewCount ?? 0) + drawn;
        addLog(game, `${game.players[id].name} zieht ${drawn === 1 ? "eine Karte" : `${drawn} Karten`} (${name}).`);
      }
      return false;
    case "life":
      if (effect.onlyFromExile && !ctx.castInfo?.fromExile) return false;
      if (effect.nFromDamage) effect = { ...effect, n: Math.max(0, ctx.damage ?? ctx.lifeLost ?? 0) * (effect.negate ? -1 : 1) }; // „you gain that much life“ (Schaden bzw. verlorenes Leben)
      for (const id of playersOf(game, effect.who, ctx)) {
        const delta = lifeGainAmount(game, id, effect.n);
        game.players[id].life += delta;
        if (delta < 0) ctx.lifeLost = (ctx.lifeLost ?? 0) - delta;
        if (delta > 0) {
          noteLifeGain(game, id, delta);
          game.lastLifeGain = delta;
          fireGlobal(game, "youGainLife", id);
        }
        pushFx(game, { type: delta >= 0 ? "heal" : "damage", player: id, amount: Math.abs(delta) });
        addLog(game, `${game.players[id].name}: Leben ${delta > 0 ? "+" : ""}${delta} (jetzt ${game.players[id].life}, ${name}).`);
      }
      return false;
    case "mill":
      for (const id of playersOf(game, effect.who, ctx)) {
        const player = game.players[id];
        const names = [];
        const amount = replaceMill(game, id, effect.n, MECH);
        for (let i = 0; i < amount && player.library.length > 0; i += 1) {
          const cardId = player.library.pop();
          player.graveyard.push(cardId);
          names.push(nameOf(game, cardId));
          ctx.milledIds = [...(ctx.milledIds ?? []), cardId];
        }
        addLog(game, `${player.name} millt: ${names.join(", ") || "–"} (${name}).`);
      }
      return false;
    case "discard": {
      const ids = playersOf(game, effect.who, ctx);
      for (let index = 0; index < ids.length; index += 1) {
        const player = game.players[ids[index]];
        if (player.hand.length === 0) continue;
        if (player.hand.length <= effect.n) {
          const gone = player.hand.splice(0, player.hand.length);
          player.graveyard.push(...gone);
          addLog(game, `${player.name} wirft ab: ${gone.map(id => nameOf(game, id)).join(", ")} (${name}).`);
          ctx.discarded = (ctx.discarded ?? 0) + gone.length;
          ctx.discardedIds = [...(ctx.discardedIds ?? []), ...gone];
          fireDiscards(game, gone, ctx.controller);
          continue;
        }
        return openChoice(game, {
          userId: ids[index],
          kind: "cards",
          prompt: `Wirf ${effect.n} Karte${effect.n === 1 ? "" : "n"} ab (${name}).`,
          options: [...player.hand],
          min: effect.n,
          max: effect.n,
          step: { type: "discard" },
          queue: [{ type: "discard", who: { k: "ids", ids: ids.slice(index + 1) }, n: effect.n }, ...rest],
          ctx
        });
      }
      return false;
    }
    case "scry": {
      const count = Math.min(effect.n, controller.library.length);
      if (count === 0) return false;
      const options = controller.library.slice(-count).reverse();
      addLog(game, `${controller.name} wühlt ${count} (${name}).`);
      emit(game, "w:scry", { player: ctx.controller, amount: count });
      return openChoice(game, {
        userId: ctx.controller,
        kind: "cards",
        prompt: `Wühlen ${count}: Wähle die Karten, die unter die Bibliothek kommen (die übrigen bleiben oben).`,
        options,
        min: 0,
        max: count,
        step: { type: "scry" },
        queue: rest,
        ctx
      });
    }
    case "damage": {
      game.dealtTally = 0; // „the damage dealt this way“
      const source = sourceCard ?? null;
      const to = effect.to;
      if (effect.nFromDamage) effect = { ...effect, n: Math.max(0, ctx.damage ?? 0) };
      if (to.k === "defending" && source) {
        const entry = game.combat?.attackers.find(a => a.id === source.id);
        if (entry) dealDamage(game, source, attackTargetOwner(game, entry.target), effect.n);
      }
      if (to.k === "subject" && ctx.subject && game.players[ctx.subject]) dealDamage(game, source, ctx.subject, effect.n);
      if (to.k === "controllerOf") for (const id of playersOf(game, to, ctx)) dealDamage(game, source, id, effect.n);
      if (to.k === "subjectController") {
        const id = ctx.subject ?? game.cards[ctx.subjectCard]?.owner;
        if (game.players[id]) dealDamage(game, source, id, effect.n);
      }
      if (["controllerOf", "subjectController"].includes(to.k)) return false;
      if (to.k === "mayYes") for (const id of (ctx.mayYes ?? []).filter(p => !to.opponentsOnly || p !== (ctx.origController ?? ctx.controller))) dealDamage(game, source, id, effect.n);
      if (to.k === "eachOtherOpp") for (const id of alive(game).filter(p => p !== ctx.controller && p !== ctx.subject)) dealDamage(game, source, id, effect.n);
      if (to.k === "randomOpp") {
        const foes = alive(game).filter(id => id !== ctx.controller);
        if (foes.length > 0) dealDamage(game, source, foes[Math.floor(Math.random() * foes.length)], effect.n);
        return false;
      }
      if (to.k === "target" && effect.excess && game.cards[ctx.targets[to.t]] && defOf(game, game.cards[ctx.targets[to.t]]).types.creature) {
        // „Excess damage is dealt to that creature's controller instead“
        const card = game.cards[ctx.targets[to.t]];
        const need = Math.min(effect.n, source && hasKeyword(game, source, "deathtouch") ? 1 : Math.max(0, toughnessOf(game, card) - (card.damage ?? 0)));
        const { owner } = card;
        dealDamage(game, source, card.id, need);
        if (effect.n > need) dealDamage(game, source, owner, effect.n - need);
      } else if (to.k === "target") dealDamage(game, source, ctx.targets[to.t], effect.n);
      else if (to.k === "you") dealDamage(game, source, ctx.controller, effect.n);
      else if (to.k === "eachOpp") for (const id of alive(game).filter(p => p !== ctx.controller)) dealDamage(game, source, id, effect.n);
      else if (to.k === "each") for (const id of alive(game)) dealDamage(game, source, id, effect.n);
      else if (to.k === "flyingAndPlayers") {
        for (const userId of game.seats) for (const id of [...game.players[userId].battlefield]) if (defOf(game, game.cards[id]).types.creature && hasKeyword(game, game.cards[id], "flying")) dealDamage(game, source, id, effect.n);
        for (const id of alive(game)) dealDamage(game, source, id, effect.n);
      } else if (to.k === "everything") {
        for (const userId of game.seats) for (const id of [...game.players[userId].battlefield]) if (defOf(game, game.cards[id]).types.creature) dealDamage(game, source, id, effect.n);
        for (const id of alive(game)) dealDamage(game, source, id, effect.n);
      } else {
        for (const userId of game.seats) {
          for (const id of [...game.players[userId].battlefield]) {
            const c = game.cards[id];
            if (!defOf(game, c).types.creature) continue;
            if (to.k === "eachOppCreature" && c.owner === ctx.controller) continue;
            dealDamage(game, source, id, effect.n);
          }
        }
      }
      return false;
    }
    case "destroy":
      if (targetCard) {
        const holder = targetCard.owner;
        destroyCard(game, targetCard);
        if (!onBattlefield(game, targetCard.id)) noteDestroyed(ctx, targetCard, holder);
      }
      return false;
    case "may": {
      const text = effect.effects.map(item => describeEffect(item)).filter(Boolean).join(" ");
      const decider = effect.who ? playersOf(game, effect.who, ctx)[0] : ctx.controller;
      if (!decider) return false;
      return openChoice(game, {
        userId: decider,
        kind: "yesno",
        prompt: `${name}: ${text || "Optionalen Effekt ausführen?"}`,
        options: ["yes", "no"],
        labels: { yes: "Ja", no: "Nein" },
        min: 1,
        max: 1,
        step: { type: "may", effects: effect.effects },
        queue: rest,
        ctx
      });
    }
    case "eachMay": {
      // „Each player/opponent may …“: nacheinander in Zugreihenfolge, beginnend beim Wirkenden
      ctx.origController = ctx.origController ?? ctx.controller;
      ctx.mayYes = [];
      ctx.mayNo = [];
      const seats = game.seats;
      const start = seats.indexOf(ctx.origController);
      const order = [...seats.slice(start), ...seats.slice(0, start)].filter(id => !game.players[id].eliminated && (effect.who.k === "each" || id !== ctx.origController));
      return runSequence(game, order.map(player => ({ type: "mayAs", player, effects: effect.effects })), ctx, rest);
    }
    case "mayAs": {
      const text = effect.effects.map(item => describeEffect(item)).filter(Boolean).join(" ");
      return openChoice(game, {
        userId: effect.player,
        kind: "yesno",
        prompt: `${name}: ${text || "Optionalen Effekt ausführen?"}`,
        options: ["yes", "no"],
        labels: { yes: "Ja", no: "Nein" },
        min: 1,
        max: 1,
        step: { type: "mayAs", player: effect.player, effects: effect.effects },
        queue: rest,
        ctx
      });
    }
    case "setActor":
      ctx.controller = effect.player;
      return false;
    case "forEachMay": {
      const orig = ctx.origController ?? ctx.controller;
      const list = (effect.did ? ctx.mayYes : ctx.mayNo) ?? [];
      const players = list.filter(id => !effect.opponentsOnly || id !== orig);
      // Mengen („for each instant and sorcery card in your graveyard“) zählen weiter für den Wirkenden
      const fixed = effect.effects.map(item => (item.perQ || item.xRef ? { ...item, quantityFor: orig } : item));
      const queue = players.flatMap(player => [{ type: "setActor", player }, ...fixed, { type: "setActor", player: orig }]);
      return runSequence(game, queue, ctx, rest);
    }
    case "repeatPerMay": {
      const orig = ctx.origController ?? ctx.controller;
      const list = ((effect.did ? ctx.mayYes : ctx.mayNo) ?? []).filter(id => !effect.opponentsOnly || id !== orig);
      return runSequence(game, list.flatMap(() => effect.effects), ctx, rest);
    }
    case "ifDid": {
      if (!ctx.didMay) return false;
      for (let i = 0; i < effect.effects.length; i += 1) {
        if (runEffect(game, effect.effects[i], ctx, [...effect.effects.slice(i + 1), ...rest])) return true;
      }
      return false;
    }
    case "sacrifice": {
      const ids = playersOf(game, effect.who, ctx);
      const matches = userId => game.players[userId].battlefield.filter(id => {
        if (effect.nontoken && game.cards[id].token) return false;
        if (effect.spec) return subjectMatches(game, game.cards[id], effect.spec, { id: ctx.source, owner: ctx.controller });
        const types = defOf(game, game.cards[id]).types;
        return effect.what === "permanent" ? true : effect.what === "nonland" ? !types.land : types[effect.what];
      });
      for (let i = 0; i < ids.length; i += 1) {
        const userId = ids[i];
        const options = matches(userId);
        if (effect.who.k === "you") ctx.didMay = options.length > 0; // „Sacrifice a creature. If you do, …“
        if (options.length === 0) continue;
        if (effect.greatest) {
          const rank = id => (effect.greatest === "mv" ? defOf(game, game.cards[id]).manaValue ?? 0 : powerOf(game, game.cards[id]));
          const best = Math.max(...options.map(rank));
          const strongest = options.filter(id => rank(id) === best);
          options.splice(0, options.length, ...strongest);
        }
        const n = effect.n ?? 1;
        if (options.length <= n) {
          addLog(game, `${game.players[userId].name} opfert ${options.map(id => nameOf(game, id)).join(", ")} (${name}).`);
          for (const id of options) noteSacrifice(game, game.cards[id]);
          for (const id of options) toGraveyard(game, game.cards[id]);
          continue;
        }
        const remaining = ids.slice(i + 1);
        return openChoice(game, {
          userId,
          kind: "cards",
          prompt: `Opfere ${{ creature: "eine Kreatur", artifact: "ein Artefakt", enchantment: "eine Verzauberung", land: "ein Land", permanent: "ein Permanent", nonland: "ein Nichtland-Permanent" }[effect.what] ?? "ein Permanent"} (${name}).`,
          options,
          min: n,
          max: n,
          step: { type: "sacrificeOne" },
          queue: remaining.length > 0 ? [{ ...effect, who: { k: "ids", ids: remaining } }, ...rest] : rest,
          ctx
        });
      }
      return false;
    }
    case "control": {
      if (!targetCard || !takeControl(game, targetCard, ctx.controller, effect.untilEot)) return false;
      ctx.lastControlled = targetCard.id;
      ctx.lastGroup = [...(ctx.lastGroup ?? []), targetCard.id];
      addLog(game, `${controller.name} übernimmt die Kontrolle über ${nameOf(game, targetCard.id)}${effect.untilEot ? " bis zum Zugende" : ""} (${name}).`);
      return false;
    }
    case "untapLast": {
      const card = ctx.lastControlled ? game.cards[ctx.lastControlled] : null;
      if (card) card.tapped = false;
      return false;
    }
    case "hasteLast": {
      const card = ctx.lastControlled ? game.cards[ctx.lastControlled] : null;
      if (card) card.tk = [...(card.tk ?? []), "haste"];
      return false;
    }
    case "fog":
      game.turn.fog = true;
      addLog(game, `Kampfschaden wird in diesem Zug verhindert (${name}).`);
      return false;
    case "extraTurn":
      game.extraTurns = [...(game.extraTurns ?? []), ctx.controller];
      addLog(game, `${controller.name} erhält nach diesem Zug einen zusätzlichen Zug (${name}).`);
      return false;
    case "grantKw": {
      const card = effect.self ? sourceCard : targetCard;
      if (card) card.tk = [...(card.tk ?? []), ...effect.kws];
      return false;
    }
    case "gyPick": {
      const options = controller.graveyard.filter(id => castFilterOk(defOf(game, game.cards[id]), effect.filter));
      const n = Math.min(effect.n, options.length);
      if (n === 0) return false;
      return openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `Welche Karte${n > 1 ? "n" : ""} kommt aus deinem Friedhof auf die Hand? (${name})`, options, min: effect.upTo ? 0 : n, max: n, step: { type: "gyPick" }, queue: rest, ctx });
    }
    case "copyEachToken": {
      const tokens = controller.battlefield.filter(id => game.cards[id].token);
      for (const id of tokens) {
        const made = createCopyToken(game, ctx.controller, defOf(game, game.cards[id]), null, null, null);
        if (!made) break;
        ctx.madeTokens = [...(ctx.madeTokens ?? []), made];
        enterBattlefield(game, game.cards[made]);
      }
      addLog(game, `${controller.name} verdoppelt ${tokens.length} Spielstein(e) (${name}).`);
      return false;
    }
    case "igniteAll": {
      if (!targetCard || !onBattlefield(game, targetCard.id)) return false;
      const amount = Math.max(0, powerOf(game, targetCard));
      const creatures = game.seats.flatMap(id => game.players[id].battlefield).filter(id => id !== targetCard.id && defOf(game, game.cards[id]).types.creature);
      for (const id of [...creatures, ...alive(game).filter(id => id !== ctx.controller)]) dealDamage(game, targetCard, id, amount);
      addLog(game, `${nameOf(game, targetCard.id)} fügt jeder anderen Kreatur und jedem Gegner ${amount} Schaden zu (${name}).`);
      return false;
    }
    case "nextSure":
      controller.nextSureTurn = game.turn.number;
      return false;
    case "attach": {
      const host = targetCard;
      if (!sourceCard || !host || !onBattlefield(game, sourceCard.id) || !onBattlefield(game, host.id)) return false;
      sourceCard.attachedTo = host.id;
      addLog(game, `${nameOf(game, sourceCard.id)} wird an ${nameOf(game, host.id)} gehängt.`);
      return false;
    }
    case "grantTemp": {
      const host = sourceCard?.attachedTo ? game.cards[sourceCard.attachedTo] : null;
      if (host) host.tk = [...(host.tk ?? []), ...effect.kws];
      return false;
    }
    case "reanimate": {
      const card = effect.subject ? (ctx.subjectCard ? game.cards[ctx.subjectCard] : null) : targetCard;
      const holder = card ? (effect.anyGraveyard || effect.subject ? game.seats.map(id => game.players[id]).find(p => p.graveyard.includes(card.id)) : controller.graveyard.includes(card.id) ? controller : null) : null;
      if (!card || !holder) return false;
      holder.graveyard.splice(holder.graveyard.indexOf(card.id), 1);
      if (effect.to === "top") {
        holder.library.push(card.id);
        addLog(game, `${nameOf(game, card.id)} kommt aus dem Friedhof oben auf die Bibliothek (${name}).`);
        return false;
      }
      if (effect.to === "hand") {
        controller.hand.push(card.id);
        addLog(game, `${nameOf(game, card.id)} kommt aus dem Friedhof auf die Hand (${name}).`);
        return false;
      }
      const newController = effect.ownerControl ? card.origOwner ?? card.owner : ctx.controller;
      game.players[newController].battlefield.push(card.id);
      card.owner = newController; // der Besitzer bleibt (origOwner)
      if (effect.counterKind) card.counters[effect.counterKind] = (card.counters[effect.counterKind] ?? 0) + 1;
      enterBattlefield(game, card);
      if (effect.tapped) card.tapped = true;
      ctx.lastControlled = card.id;
      const extra = (effect.counters ?? 0) + (rest.find(item => item.type === "reanimateCounters")?.n ?? 0);
      if (extra > 0) card.counters["+1/+1"] = (card.counters["+1/+1"] ?? 0) + extra;
      addLog(game, `${nameOf(game, card.id)} kehrt aus dem Friedhof aufs Schlachtfeld zurück${extra ? ` mit ${extra} +1/+1-Markern` : ""} (${name}).`);
      return false;
    }
    case "flashbackTokenCounters": {
      const token = ctx.lastToken ? game.cards[ctx.lastToken] : null;
      if (ctx.flashback && token) token.counters["+1/+1"] = (token.counters["+1/+1"] ?? 0) + effect.n;
      return false;
    }
    case "reanimateCounters":
    case "noop":
      return false;
    case "destroyAll": {
      const kinds = Array.isArray(effect.what) ? effect.what : [effect.what];
      for (const userId of game.seats) {
        for (const id of [...game.players[userId].battlefield]) {
          const c = game.cards[id];
          if (!c) continue;
          const def = defOf(game, c);
          if (!kinds.some(kind => typeMatches(def, kind))) continue;
          if (effect.nontoken && c.token) continue;
          if (effect.nonTypes?.some(type => def.types[type])) continue;
          if (effect.exceptMade && (ctx.madeTokens ?? []).includes(id)) continue;
          if (effect.onlyTapped && !c.tapped) continue;
          if (effect.subtype && !hasSubtype(def, effect.subtype)) continue;
          if (effect.nonSubtype && hasSubtype(def, effect.nonSubtype)) continue;
          if (effect.noCounters && Object.values(c.counters).some(value => value > 0)) continue;
          if (effect.oppOnly && c.owner === ctx.controller) continue;
          if (effect.filter) {
            const value = effect.filter.of === "power" ? powerOf(game, c) : effect.filter.of === "toughness" ? toughnessOf(game, c) : def.manaValue ?? 0;
            const limit = effect.filter.n === "X" ? ctx.x ?? 0 : effect.filter.n;
            if (effect.filter.op === "gte" ? value < limit : value > limit) continue;
          }
          const holder = c.owner;
          if (effect.mode === "exile") leaveTo(game, c, "exile");
          else destroyCard(game, c);
          // „for each permanent destroyed this way“ (Unzerstörbares/Regeneriertes zählt nicht)
          if (!onBattlefield(game, c.id)) {
            noteDestroyed(ctx, c, holder);
            if (defOf(game, c)?.types?.creature && !defOf(game, c).types.artifact) ctx.destroyedNonartifactCreatures = (ctx.destroyedNonartifactCreatures ?? 0) + 1;
          }
        }
      }
      return false;
    }
    case "exile":
      if (targetCard) {
        addLog(game, `${nameOf(game, targetCard.id)} wird ins Exil geschickt (${name}).`);
        const keep = effect.until && sourceCard && onBattlefield(game, sourceCard.id);
        const exiledId = targetCard.id;
        const isToken = targetCard.token;
        leaveTo(game, targetCard, "exile");
        if (!isToken) targetCard.exiledWith = ctx.source; // „exiled with ~“
        if (!isToken) ctx.lastExiled = effect.keepPrevious ? [...(ctx.lastExiled ?? []), exiledId] : [exiledId];
        if (effect.untilMonarch && !isToken) game.monarchHeld = [...(game.monarchHeld ?? []), { id: exiledId, controller: ctx.controller }];
        if (keep && !isToken) sourceCard.exiledIds = [...(sourceCard.exiledIds ?? []), exiledId];
      }
      return false;
    case "tuck":
      if (targetCard && onBattlefield(game, targetCard.id)) {
        addLog(game, `${nameOf(game, targetCard.id)} kommt ${effect.pos === "top" ? "oben auf" : "unter"} die Bibliothek (${name}).`);
        const owner = game.players[targetCard.origOwner ?? targetCard.owner];
        const isToken = targetCard.token;
        leaveTo(game, targetCard, "library");
        if (!isToken && effect.pos === "bottom") {
          owner.library.pop();
          owner.library.unshift(targetCard.id);
        }
      }
      return false;
    case "exileAllGraveyards": {
      for (const id of game.seats) {
        const holder = game.players[id];
        holder.exile.push(...holder.graveyard);
        holder.graveyard = [];
      }
      addLog(game, `Alle Friedhöfe werden ins Exil geschickt (${name}).`);
      return false;
    }
    case "exileGraveyard": {
      const id = ctx.targets[effect.t];
      const player = game.players[id];
      if (!player) return false;
      const count = player.graveyard.length;
      ctx.exiledCards = [...(ctx.exiledCards ?? []), ...player.graveyard];
      for (const cardId of player.graveyard) game.cards[cardId].exiledWith = ctx.source; // „exiled with ~“
      player.exile.push(...player.graveyard);
      player.graveyard = [];
      addLog(game, `Der Friedhof von ${player.name} wird ins Exil geschickt (${count} Karte${count === 1 ? "" : "n"}, ${name}).`);
      return false;
    }
    case "discardHand": {
      let greatest = 0;
      for (const id of playersOf(game, effect.who, ctx)) {
        const player = game.players[id];
        const thrown = [...player.hand];
        const count = thrown.length;
        greatest = Math.max(greatest, count);
        player.graveyard.push(...thrown);
        player.hand = [];
        ctx.discarded = (ctx.discarded ?? 0) + count;
        addLog(game, `${player.name} wirft die ganze Hand ab (${count} Karte${count === 1 ? "" : "n"}, ${name}).`);
        fireDiscards(game, thrown, ctx.controller);
      }
      if (effect.drawGreatest) for (const id of playersOf(game, effect.who, ctx)) drawCards(game, id, greatest);
      return false;
    }
    case "ifCounterThisTurn": {
      if (sourceCard?.counterTurn !== game.turn.number) return false;
      for (let i = 0; i < effect.effects.length; i += 1) if (runEffect(game, effect.effects[i], ctx, [...effect.effects.slice(i + 1), ...rest])) return true;
      return false;
    }
    case "goad": {
      const ids = effect.all
        ? game.seats.filter(id => id !== ctx.controller).flatMap(id => game.players[id].battlefield).filter(id => defOf(game, game.cards[id]).types.creature)
        : effect.eachOfSubject
          ? (game.players[ctx.subject]?.battlefield ?? []).filter(id => defOf(game, game.cards[id]).types.creature)
        : effect.eachOfTarget !== undefined
          ? (game.players[ctx.targets[effect.eachOfTarget]]?.battlefield ?? []).filter(id => defOf(game, game.cards[id]).types.creature)
          : effect.subjectCard
            ? [ctx.subjectCard].filter(Boolean)
            : [ctx.targets[effect.t]].filter(Boolean);
      for (const id of ids) {
        const card = game.cards[id];
        if (!card || !onBattlefield(game, id)) continue;
        card.goadedBy = [...new Set([...(card.goadedBy ?? []), ctx.controller])];
      }
      ctx.lastGroup = ids;
      addLog(game, `${name}: ${ids.length} Kreatur(en) aufgestachelt.`);
      return false;
    }
    case "tapEach": {
      const pool = effect.ofTarget !== undefined ? game.players[ctx.targets[effect.ofTarget]]?.battlefield ?? [] : game.seats.flatMap(id => game.players[id].battlefield);
      const hits = pool.filter(id => {
        const c = game.cards[id];
        if (effect.spec.kind === "myCreature" && c.owner !== ctx.controller) return false;
        return subjectMatches(game, c, effect.spec, sourceCard ?? { owner: ctx.controller, id: ctx.source });
      });
      for (const id of hits) if (effect.untap) untapCard(game, game.cards[id]);
      else tapCard(game, game.cards[id], ctx.controller);
      ctx.lastGroup = hits;
      addLog(game, `${name}: ${hits.length} Permanent(s) ${effect.untap ? "enttappt" : "getappt"}.`);
      return false;
    }
    case "grantWhileControl": {
      if (targetCard && onBattlefield(game, targetCard.id) && sourceCard) {
        targetCard.whileGrants = [...(targetCard.whileGrants ?? []), { kws: effect.kws, source: sourceCard.id, controller: ctx.controller }];
        addLog(game, `${nameOf(game, targetCard.id)} erhält ${effect.kws.join(", ")}, solange ${nameOf(game, sourceCard.id)} kontrolliert wird.`);
      }
      return false;
    }
    case "preventAllToYou":
      controller.preventAllTurn = game.turn.number;
      addLog(game, `${controller.name}: Aller Schaden an dir wird in diesem Zug verhindert (${name}).`);
      return false;
    case "countersLast": {
      const last = lastCards(ctx);
      for (const id of last.length > 0 ? last : effect.fallbackT !== undefined ? [ctx.targets[effect.fallbackT]].filter(Boolean) : ctx.hostIt ? [ctx.hostIt] : effect.orSelf && ctx.source ? [ctx.source] : []) {
        const card = game.cards[id];
        if (!card || !onBattlefield(game, id)) continue;
        const placed = counterAmount(game, card, effect.kind, effect.n === "X" ? Math.max(0, effect.xValue ?? ctx.x ?? 0) : effect.n);
        card.counters[effect.kind] = Math.min(MAX_COUNTERS, (card.counters[effect.kind] ?? 0) + placed);
        fireCountersPut(game, card, effect.kind, placed);
      }
      return false;
    }
    case "grantTriggersLast": {
      const ids = effect.t !== undefined ? [ctx.targets[effect.t]] : lastCards(ctx);
      for (const id of ids) {
        const card = game.cards[id];
        if (card && onBattlefield(game, id)) card.tempTriggers = [...(card.tempTriggers ?? []), ...effect.triggers.map(trigger => (/^when(?:ever)? that /i.test(trigger.text ?? "") ? { ...trigger, forPlayer: ctx.controller } : trigger))]; // „When that creature dies this turn, you …“
      }
      return false;
    }
    case "topToHandIf": {
      const top = controller.library.at(-1);
      const card = top ? game.cards[top] : null;
      if (!card || !sourceCard) return false;
      const def = defOf(game, card);
      if (!(def.types.creature && sourceCard.chosenType && hasSubtype(def, sourceCard.chosenType))) return false;
      controller.library.pop();
      controller.hand.push(card.id);
      addLog(game, `${controller.name} zeigt ${def.name} und nimmt die Karte auf die Hand (${name}).`);
      return false;
    }
    case "pumpLast": {
      // „Whenever ~ attacks, it gets +1/+0 for each …“: ohne andere Karte im Spiel ist die Quelle gemeint
      const ids = lastCards(ctx).length > 0 || ctx.madeTokens !== undefined ? lastCards(ctx) : itCards(game, ctx);
      for (const id of ids) {
        const card = game.cards[id];
        if (!card || !onBattlefield(game, id)) continue;
        card.tp = (card.tp ?? 0) + effect.p;
        card.tt = (card.tt ?? 0) + effect.th;
      }
      return false;
    }
    case "setBase": {
      const cards = effect.self ? [sourceCard] : effect.t !== undefined ? [game.cards[ctx.targets[effect.t]]] : lastCards(ctx).map(id => game.cards[id]);
      for (const card of cards) {
        if (!card || !onBattlefield(game, card.id)) continue;
        if (effect.eot) card.tempBase = { p: effect.p, th: effect.th };
        else card.permBase = { p: effect.p, th: effect.th };
        addLog(game, `${nameOf(game, card.id)} hat Basis-Stärke ${effect.p}/${effect.th}${effect.eot ? " bis zum Zugende" : ""}.`);
      }
      return false;
    }
    case "becomeCopy": {
      // „~ becomes a copy of …“: die Karte übernimmt die kopierbaren Werte; „until end of turn“ endet mit dem Zug, sonst beim Verlassen des Schlachtfelds
      const self = sourceCard;
      const target = effect.t !== undefined ? game.cards[ctx.targets[effect.t]] : effect.subject ? game.cards[ctx.subjectCard] : null;
      if (!self || !target || target.id === self.id || !onBattlefield(game, self.id) || !onBattlefield(game, target.id)) return false;
      const ownKey = self.baseDef ?? self.cloneOf ?? self.def;
      const own = game.defs[ownKey] ?? game.xdefs[ownKey];
      const mods = { ...(effect.mods ?? {}), ...(effect.mods?.keepName ? { name: own.name } : {}) };
      const def = copyDef(plainDef(game, target), mods);
      if (effect.mods?.keepAbility) {
        // „and it has this ability“: die kopierende Fähigkeit bleibt erhalten
        const keeps = item => JSON.stringify(item.effects ?? []).includes("becomeCopy");
        def.rules = {
          ...(def.rules ?? {}),
          triggers: [...(def.rules?.triggers ?? []), ...(own.rules?.triggers ?? []).filter(keeps)],
          activated: [...(def.rules?.activated ?? []), ...(own.rules?.activated ?? []).filter(keeps).map((item, i) => ({ ...item, index: (def.rules?.activated?.length ?? 0) + i }))]
        };
      }
      const key = `copy:${self.id}:${tick(game)}`;
      game.xdefs[key] = def;
      if (effect.until === "eot") self.baseDef = self.baseDef ?? self.def;
      else if (effect.until === "nextTurn") self.copyBack = { by: ctx.controller, def: self.copyBack?.def ?? self.baseDef ?? self.def };
      else self.cloneOf = self.cloneOf ?? self.def;
      self.def = key;
      addLog(game, `${own.name} wird ${effect.until === "eot" ? "bis zum Zugende " : ""}zur Kopie von ${defOf(game, target).name}.`);
      return false;
    }
    case "countersEach": {
      const holders = effect.ofTarget !== undefined ? [game.players[ctx.targets[effect.ofTarget]]].filter(Boolean) : game.seats.map(id => game.players[id]);
      const hits = holders.flatMap(holder => [...holder.battlefield]).filter(id => {
        const c = game.cards[id];
        if (effect.spec.kind === "myCreature" && c.owner !== ctx.controller) return false;
        return subjectMatches(game, c, effect.spec, sourceCard ?? { owner: ctx.controller, id: ctx.source });
      });
      ctx.lastGroup = hits;
      for (const id of hits) {
        const c = game.cards[id];
        ctx.countersPlaced = (ctx.countersPlaced ?? 0) + counterAmount(game, c, effect.kind, effect.n);
        const placed = counterAmount(game, c, effect.kind, effect.n);
        c.counters[effect.kind] = Math.min(MAX_COUNTERS, (c.counters[effect.kind] ?? 0) + placed);
        fireCountersPut(game, c, effect.kind, placed);
        c.counterTurn = game.turn.number;
      }
      addLog(game, `${hits.length} Permanent(s) erhalten ${effect.n}× ${effect.kind} (${name}).`);
      return false;
    }
    case "countersAll": {
      const holders = effect.opp ? game.seats.filter(id => id !== ctx.controller).map(id => game.players[id]) : [controller];
      ctx.lastGroup = [];
      for (const id of holders.flatMap(holder => [...holder.battlefield])) {
        const c = game.cards[id];
        if (!defOf(game, c).types.creature || (effect.other && c.id === ctx.source)) continue;
        if (effect.subtype && !hasSubtype(defOf(game, c), effect.subtype)) continue;
        if (effect.attacking && !game.combat?.attackers?.some(attacker => attacker.id === c.id)) continue;
        ctx.lastGroup.push(id);
        const placed = counterAmount(game, c, effect.kind, effect.n);
        c.counters[effect.kind] = Math.min(MAX_COUNTERS, (c.counters[effect.kind] ?? 0) + placed);
        fireCountersPut(game, c, effect.kind, placed);
        c.counterTurn = game.turn.number;
      }
      addLog(game, `Jede ${effect.other ? "andere " : ""}Kreatur von ${controller.name} erhält ${effect.n}× ${effect.kind} (${name}).`);
      return false;
    }
    case "digUntil": {
      const revealed = [];
      let found = null;
      while (controller.library.length > 0) {
        const id = controller.library.pop();
        if (typeMatches(defOf(game, game.cards[id]), effect.what)) {
          found = id;
          break;
        }
        revealed.push(id);
      }
      shuffle(revealed);
      controller.library.unshift(...revealed); // der Rest unter die Bibliothek, in zufälliger Reihenfolge
      const goal = rest.find(item => item.type === "digRest");
      if (goal?.waste) {
        controller.library.splice(0, revealed.length);
        controller.graveyard.push(...revealed);
      }
      if (found && goal?.to === "battlefield") {
        controller.battlefield.push(found);
        enterBattlefield(game, game.cards[found]);
        if (goal.tapped) game.cards[found].tapped = true;
        addLog(game, `${controller.name} deckt ${revealed.length + 1} Karten auf und legt ${nameOf(game, found)} aufs Schlachtfeld (${name}).`);
      } else if (found) {
        controller.hand.push(found);
        ctx.digMv = defOf(game, game.cards[found]).manaValue ?? 0;
        addLog(game, `${controller.name} deckt ${revealed.length + 1} Karten auf und nimmt ${nameOf(game, found)} auf die Hand (${name}).`);
      } else addLog(game, `${controller.name} deckt die Bibliothek auf, findet aber keine passende Karte (${name}).`);
      return false;
    }
    case "digRest":
      return false;
    case "regenerate": {
      const card = effect.self ? sourceCard : targetCard;
      if (card) {
        card.regen = true;
        addLog(game, `${nameOf(game, card.id)} erhält einen Regenerationsschild bis zum Zugende (${name}).`);
      }
      return false;
    }
    case "prevent": {
      const id = ctx.targets[effect.t];
      const holder = game.players[id] ?? game.cards[id];
      if (holder) {
        holder.shield = (holder.shield ?? 0) + effect.n;
        addLog(game, `Die nächsten ${effect.n} Schaden an ${game.players[id]?.name ?? nameOf(game, id)} werden in diesem Zug verhindert (${name}).`);
      }
      return false;
    }
    case "noCombat": {
      const card = game.cards[ctx.targets[effect.t]];
      if (card) card.noCombat = true;
      return false;
    }
    case "counterTo":
      return false;
    case "flicker": {
      const card = targetCard;
      if (!card || !onBattlefield(game, card.id)) return false;
      const ownerId = card.origOwner ?? card.owner;
      const returnTo = effect.control === "you" ? ctx.controller : ownerId;
      const isToken = card.token;
      leaveTo(game, card, "exile");
      if (isToken) return false;
      const owner = game.players[ownerId];
      owner.exile.splice(owner.exile.indexOf(card.id), 1);
      game.players[returnTo].battlefield.push(card.id);
      card.owner = returnTo;
      if (effect.counterKind) card.counters[effect.counterKind] = (card.counters[effect.counterKind] ?? 0) + 1;
      enterBattlefield(game, card);
      if (effect.tapped) card.tapped = true;
      ctx.lastControlled = card.id;
      addLog(game, `${nameOf(game, card.id)} wird exiliert und kommt sofort zurück (${name}).`);
      return false;
    }
    case "grantAll": {
      for (const id of [...controller.battlefield]) {
        const c = game.cards[id];
        if (effect.what === "creature" && !defOf(game, c).types.creature) continue;
        if (effect.withCounter && !Object.values(c.counters).some(value => value > 0)) continue;
        c.tk = [...(c.tk ?? []), ...effect.kws];
      }
      addLog(game, `Deine ${effect.what === "permanent" ? "Permanents" : "Kreaturen"} erhalten ${effect.kws.join(", ")} bis zum Zugende (${name}).`);
      return false;
    }
    case "bounceOwn": {
      const options = controller.battlefield.filter(id => {
        const types = defOf(game, game.cards[id]).types;
        return !(effect.another && id === ctx.source) && (effect.what === "permanent" || types[effect.what]) && (!effect.spec || subjectMatches(game, game.cards[id], effect.spec, sourceCard));
      });
      if (options.length === 0) return false;
      return openChoice(game, {
        userId: ctx.controller,
        kind: "cards",
        prompt: `${name}: Wähle ${effect.what === "permanent" ? "ein Permanent" : "eines deiner Permanents"}, das zurück auf die Hand geht.`,
        options,
        min: 1,
        max: 1,
        step: { type: "bounceLand" },
        queue: rest,
        ctx
      });
    }
    case "tapOrUntap": {
      if (!targetCard) return false;
      return openChoice(game, {
        userId: ctx.controller,
        kind: "yesno",
        prompt: `${name}: ${nameOf(game, targetCard.id)} tappen oder enttappen?`,
        labels: { yes: "Tappen", no: "Enttappen" },
        options: ["yes", "no"],
        min: 1,
        max: 1,
        step: { type: "tapOrUntap", id: targetCard.id },
        queue: rest,
        ctx
      });
    }
    case "payGateQ": // „… unless that player pays {X}, where X is ~'s power“
      return runEffect(game, { type: "payGate", cost: `{${evalQuantity(game, ctx, effect.costQ)}}`, payer: effect.payer, effects: effect.effects }, ctx, rest);
    case "castLockTurn":
      game.castLocks = [...(game.castLocks ?? []).filter(lock => lock.turn === game.turn.number), { turn: game.turn.number, by: ctx.controller, ...(effect.filter ? { filter: effect.filter } : {}) }];
      addLog(game, `Gegner von ${controller.name} können in diesem Zug keine ${effect.filter ? "Nichtkreaturen-Zauber" : "Zauber"} wirken (${name}).`);
      return false;
    case "flashTurn":
      controller.flashTurn = game.turn.number;
      addLog(game, `${controller.name} darf Zauber in diesem Zug wie mit Aufblitzen wirken (${name}).`);
      return false;
    case "guardPlayer": {
      const { until, protect, lifeLock, hexColors } = effect;
      controller.guards = [...(controller.guards ?? []), { until, ...(protect ? { protect } : {}), ...(lifeLock ? { lifeLock } : {}), ...(hexColors ? { hexColors, ids: [...controller.battlefield] } : {}) }];
      addLog(game, `${controller.name} ist ${until === "eot" ? "bis zum Zugende" : "bis zum nächsten eigenen Zug"} geschützt: ${[protect ? "Schutz vor allem" : "", lifeLock ? "Lebenspunkte ändern sich nicht" : "", hexColors ? `Hexproof vor ${hexColors.join("/")}` : ""].filter(Boolean).join(", ")} (${name}).`);
      return false;
    }
    case "loseKwAll": {
      for (const seat of game.seats) {
        if (seat === ctx.controller) continue;
        for (const id of game.players[seat].battlefield) if (effect.what === "permanent" || defOf(game, game.cards[id]).types[effect.what]) game.cards[id].lostKws = [...(game.cards[id].lostKws ?? []), ...effect.kws];
      }
      addLog(game, `Permanents der Gegner verlieren ${effect.kws.join(", ")} bis zum Zugende (${name}).`);
      return false;
    }
    case "doubleCounters": {
      const cards = effect.all ? controller.battlefield.map(id => game.cards[id]).filter(card => defOf(game, card).types.creature) : [effect.self ? sourceCard : targetCard];
      for (const card of cards) {
        if (effect.kinds && card && onBattlefield(game, card.id)) {
          const all = Object.fromEntries(Object.entries(card.counters).filter(([, n]) => n > 0));
          if (Object.keys(all).length > 0) placeCounters(game, card, all);
          continue;
        }
        const have = card && onBattlefield(game, card.id) ? card.counters["+1/+1"] ?? 0 : 0;
        if (have > 0) placeCounters(game, card, { "+1/+1": have });
      }
      addLog(game, `+1/+1-Marker werden verdoppelt (${name}).`);
      return false;
    }
    case "chooseTypeNow": {
      if (!sourceCard) return false;
      const saved = game.choice;
      openTypeChoice(game, sourceCard, ctx.controller);
      if (!game.choice || game.choice === saved) return false;
      game.choice.queue = rest;
      game.choice.ctx = ctx;
      return true;
    }
    case "lookTopX":
      ctx.lookX = effect.n;
      ctx.look = effect.n > 0 ? controller.library.slice(-effect.n).reverse() : [];
      ctx.looked = effect.n > 0 ? controller.library.slice(-effect.n).reverse() : [];
      return false;
    case "keepOneOnTop":
      if (!ctx.looked?.length) return false;
      return openChoice(game, {
        userId: ctx.controller,
        kind: "cards",
        prompt: `${name}: Welche Karte bleibt oben auf der Bibliothek? (Keine = alle nach unten)`,
        options: [...ctx.looked],
        min: 0,
        max: 1,
        step: { type: "keepOneOnTop", looked: [...ctx.looked] },
        queue: rest,
        ctx
      });
    case "copyCast": {
      const original = game.stack.find(item => item.sid === effect.sid) ;
      const def = original ? defOf(game, game.cards[original.cardId]) : null;
      if (!original || !(def.types.instant || def.types.sorcery) || game.stack.length >= MAX_STACK) return false;
      const copy = { ...original, sid: newId(game, "s"), controller: ctx.controller, copy: true, targets: [...(original.targets ?? [])] };
      game.stack.push(copy);
      addLog(game, `${controller.name} kopiert ${def.name}.`);
      const more = effect.n > 1 ? [{ ...effect, n: effect.n - 1 }] : [];
      const next = [...copy.targets.map((_, at) => ({ type: "retargetCopy", sid: copy.sid, at })), ...more, ...rest];
      if (next.length === rest.length) return false;
      runEffects(game, next, ctx);
      return true;
    }
    case "retargetCopy": {
      const item = game.stack.find(entry => entry.sid === effect.sid);
      const spec = item?.targets[effect.at] ? specsOfItem(game, item)[effect.at] : null;
      if (!spec) return false;
      const options = validTargets(game, spec, item.controller, srcOfCard(game, game.cards[item.cardId ?? item.source])).filter(id => id !== item.sid && id !== item.targets[effect.at]);
      if (options.length === 0) return false;
      const stay = item.targets[effect.at];
      const all = [stay, ...options];
      return openChoice(game, { userId: item.controller, kind: "cards", prompt: `Kopie von ${item.cardId ? nameOf(game, item.cardId) : item.sourceName}: Wähle das Ziel (das erste bleibt wie beim Original).`, options: all, labels: targetLabels(game, all), min: 1, max: 1, step: { type: "retarget", sid: item.sid, at: effect.at }, queue: rest, ctx });
    }
    case "suspendSelf":
      if (!sourceCard) return false;
      if (controller.exile.includes(sourceCard.id)) suspendCard(game, sourceCard, effect.n, ctx.controller);
      else sourceCard.suspendAfter = effect.n;
      return false;
    case "plotSelf":
      if (sourceCard) sourceCard.freeCast = { by: ctx.controller, from: game.turn.number + 1, sorcery: true, group: sourceCard.id };
      return false;
    case "ninjutsu": {
      const zone = ["hand", "command"].find(key => controller[key].includes(sourceCard?.id));
      if (!zone) return false;
      controller[zone].splice(controller[zone].indexOf(sourceCard.id), 1);
      controller.battlefield.push(sourceCard.id);
      joinAttack(game, sourceCard, game.combat?.sneakTo);
      enterBattlefield(game, sourceCard);
      addLog(game, `${name} kommt angreifend ins Spiel (Ninjutsu).`);
      return false;
    }
    case "turnUp":
      if (sourceCard) turnFaceUp(game, sourceCard, { ...effect, x: ctx.x });
      return false;
    case "equipSelf":
      if (!sourceCard || !targetCard || !onBattlefield(game, sourceCard.id) || !onBattlefield(game, targetCard.id)) return false;
      sourceCard.attachedTo = targetCard.id;
      refreshShapes(game);
      addLog(game, `${name} wird an ${nameOf(game, targetCard.id)} angelegt.`);
      return false;
    case "unattachSelf":
      if (!sourceCard) return false;
      sourceCard.attachedTo = null;
      refreshShapes(game);
      addLog(game, `${name} ist wieder eine Kreatur.`);
      return false;
    case "present": {
      const present = sourceCard?.gifted ? defOf(game, sourceCard).rules?.present : null;
      if (present && game.players[sourceCard.gifted]) runEffects(game, present, { ...ctx, targets: [sourceCard.gifted] });
      return false;
    }
    case "manifest": {
      const from = effect.from ? playersOf(game, effect.from, ctx)[0] : null;
      for (const id of playersOf(game, effect.who, ctx)) {
        const holder = game.players[from ?? id];
        for (let i = 0; i < effect.n && holder.library.length > 0; i += 1) ctx.lastPut = enterFaceDown(game, holder.library.pop(), id, effect.how === "cloak" ? "cloak" : "manifest");
      }
      return false;
    }
    case "manifestDread": {
      const [who] = playersOf(game, effect.who, ctx);
      const n = effect.n === "X" ? ctx.x ?? 0 : effect.n;
      if (!who || n <= 0 || game.players[who].library.length === 0) return false;
      const { library } = game.players[who];
      const more = n > 1 ? [{ ...effect, who: { k: "ids", ids: [who] }, n: n - 1 }] : [];
      const options = library.slice(-2).reverse();
      return openChoice(game, { userId: who, kind: "cards", prompt: `${name}: Welche Karte kommt verdeckt ins Spiel? Die andere geht auf den Friedhof.`, options, min: 1, max: 1, step: { type: "manifestDread", looked: options }, queue: [...more, ...rest], ctx });
    }
    case "manifestHand": {
      const options = [...controller.hand];
      if (options.length === 0) return false;
      const n = Math.min(effect.n, options.length);
      return openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${name}: Wähle, was verdeckt ins Spiel kommt.`, options, min: n, max: n, step: { type: "manifestHand", how: effect.how }, queue: rest, ctx });
    }
    case "attachToLast": {
      const host = game.cards[ctx.lastToken ?? ctx.lastPut];
      if (!sourceCard || !host || !onBattlefield(game, sourceCard.id) || !onBattlefield(game, host.id)) return false;
      sourceCard.attachedTo = host.id;
      refreshShapes(game);
      return false;
    }
    case "awakenLand": {
      if (!targetCard || !onBattlefield(game, targetCard.id)) return false;
      const n = effect.nRef ? Math.max(0, evalQuantity(game, ctx, effect.nRef)) : effect.n === "X" ? ctx.x ?? 0 : effect.n;
      targetCard.layers = [...(targetCard.layers ?? []), { at: tick(game), tag: newId(game, "l"), until: "always", by: ctx.controller, shape: { types: ["creature"], keep: true, ...(effect.bare ? {} : { subtypes: ["elemental"] }), p: 0, th: 0 } }];
      targetCard.keepKws = [...(targetCard.keepKws ?? []), "haste"];
      game.shapesUsed = true;
      refreshShapes(game);
      putCounters(game, targetCard, "+1/+1", n);
      addLog(game, `${nameOf(game, targetCard.id)} wird mit ${n} +1/+1-Marker${n === 1 ? "" : "n"} zur Kreatur (${name}).`);
      return false;
    }
    case "winIfDeep":
      return (ctx.lookX ?? 0) >= controller.library.length ? runEffect(game, { type: "winGame" }, ctx, rest) : false;
    case "retarget": {
      const item = game.stack.find(entry => entry.sid === ctx.targets[effect.t]);
      const at = item ? (item.targets ?? []).findIndex(Boolean) : -1;
      const spec = at === -1 ? null : specsOfItem(game, item)[at];
      if (!spec) return false;
      const itemSource = item.cardId ? srcOfCard(game, game.cards[item.cardId]) : item.source && game.cards[item.source] ? srcOfCard(game, game.cards[item.source]) : undefined;
      const options = validTargets(game, spec, item.controller, itemSource).filter(id => id !== item.targets[at] && id !== item.sid);
      if (options.length === 0) {
        addLog(game, `${name}: Es gibt kein anderes gültiges Ziel.`);
        return false;
      }
      return openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${name}: Wähle das neue Ziel.`, options, labels: targetLabels(game, options), min: 1, max: 1, step: { type: "retarget", sid: item.sid, at }, queue: rest, ctx });
    }
    case "later": {
      const { sourceName: _, ...saved } = ctx;
      game.later = [...(game.later ?? []), { at: effect.at, ...(effect.mine ? { mine: true } : {}), ...(effect.cast ? { cast: effect.cast } : {}), ...(effect.now ? { now: true } : {}), effects: effect.effects, ctx: { ...structuredClone(saved), sourceName: name } }];
      return false;
    }
    case "resume":
      return runSequence(game, effect.effects, { ...structuredClone(effect.saved), ...(ctx.subjectCard ? { subjectCard: ctx.subjectCard } : {}) }, rest);
    case "toll": {
      // „X unless that player sacrifices a creature or pays 3 life“: jeder Betroffene entscheidet für sich
      const ids = playersOf(game, effect.who, ctx);
      if (ids.length === 0) return false;
      if (ids.length > 1 || !["you", "ids", "controllerOf"].includes(effect.who.k)) {
        return runSequence(game, ids.map(id => ({ ...effect, who: { k: "ids", ids: [id] }, effects: swapWho(effect.effects, "subject", { k: "ids", ids: [id] }) })), ctx, rest);
      }
      const payer = ids[0];
      const usable = effect.options.filter(option => canPayExtras(game, payer, option.extras, ctx.source) && (!option.mana || planPayment({ manaCost: option.mana, pool: game.players[payer].pool, sources: manaSources(game, payer) }).ok));
      if (usable.length === 0) return runSequence(game, effect.effects, ctx, rest);
      return openChoice(game, {
        userId: payer,
        kind: "yesno",
        prompt: `${name}: Zahlen, damit der Effekt ausbleibt? (${effect.effects.map(describeEffect).filter(Boolean).join(" ")})`,
        options: [...usable.map((_, index) => String(index)), "no"],
        labels: { ...Object.fromEntries(usable.map((option, index) => [String(index), describeToll(option)])), no: "Nicht zahlen" },
        min: 1,
        max: 1,
        step: { type: "toll", payer, options: usable, effects: effect.effects },
        queue: rest,
        ctx
      });
    }
    case "tollPick": {
      const [need] = payRequirements(game, effect.payer, effect.extras, ctx.source);
      return openChoice(game, {
        userId: effect.payer,
        kind: "cards",
        prompt: `${name}: ${describeToll({ extras: effect.extras })}.`,
        options: need.options,
        min: need.n,
        max: need.n,
        step: { type: "tollPick", payer: effect.payer, extras: effect.extras },
        queue: rest,
        ctx
      });
    }
    case "exileTops": {
      const all = [];
      for (const id of playersOf(game, effect.who, ctx)) {
        const moved = [];
        for (let i = 0; i < effect.n && game.players[id].library.length > 0; i += 1) {
          moved.push(game.players[id].library.pop());
          game.players[id].exile.push(moved.at(-1));
        }
        if (moved.length > 0) addLog(game, `${game.players[id].name} schickt ${moved.map(cardId => nameOf(game, cardId)).join(", ")} aus der Bibliothek ins Exil (${name}).`);
        all.push(...moved);
      }
      ctx.lastExiled = all;
      return false;
    }
    case "giveCounter": {
      const to = game.cards[ctx.subjectCard];
      if (!sourceCard || !to || !onBattlefield(game, sourceCard.id) || !onBattlefield(game, to.id) || !(sourceCard.counters["+1/+1"] > 0)) return false;
      sourceCard.counters["+1/+1"] -= 1;
      if (sourceCard.counters["+1/+1"] === 0) delete sourceCard.counters["+1/+1"];
      placeCounters(game, to, { "+1/+1": 1 });
      addLog(game, `Ein +1/+1-Marker wandert von ${nameOf(game, sourceCard.id)} auf ${nameOf(game, to.id)}.`);
      return false;
    }
    case "fireSelf":
      if (ctx.source && game.cards[ctx.source]) fireTriggers(game, game.cards[ctx.source], effect.event);
      return false;
    case "myriad": {
      const [defender] = playersOf(game, { k: "defending" }, ctx);
      const base = sourceCard ? defOf(game, sourceCard) : null;
      if (!base || !defender || !game.combat) return false;
      ctx.madeTokens = [];
      for (const opp of alive(game).filter(id => id !== ctx.controller && id !== defender)) {
        const id = createCopyToken(game, ctx.controller, base, "copy", opp, {});
        if (!id) continue;
        enterBattlefield(game, game.cards[id]);
        game.cards[id].tapped = true;
        game.combat.attackers.push({ id, target: opp });
        ctx.madeTokens.push(id);
        addLog(game, `${controller.name} erhält eine angreifende Kopie von ${base.name} (${name}).`);
      }
      return false;
    }
    case "exileLast":
      for (const id of ctx.madeTokens ?? []) if (game.cards[id] && onBattlefield(game, id)) leaveTo(game, game.cards[id], "exile");
      return false;
    case "payGate":
    case "mayPay": {
      const payerId = effect.payer ? playersOf(game, effect.payer, ctx)[0] : ctx.controller;
      if (!payerId) return false;
      const plan = planPayment({ manaCost: manaIn(effect.cost), pool: game.players[payerId].pool, sources: manaSources(game, payerId) });
      if (!plan.ok || game.players[payerId].energy < energyIn(effect.cost)) {
        // wer nicht zahlen kann: „unless pays“ → Effekt läuft; „may pay“ → nichts
        if (effect.type === "mayPay") ctx.didMay = false;
        else for (let i = 0; i < effect.effects.length; i += 1) if (runEffect(game, effect.effects[i], ctx, [...effect.effects.slice(i + 1), ...rest])) return true;
        return false;
      }
      return openChoice(game, {
        userId: payerId,
        kind: "yesno",
        prompt: effect.type === "mayPay" ? `${name}: ${effect.cost} zahlen?` : `${name}: ${effect.cost} zahlen, damit der Effekt ausbleibt?`,
        labels: { yes: `${effect.cost} bezahlen`, no: "Nicht bezahlen" },
        options: ["yes", "no"],
        min: 1,
        max: 1,
        step: { type: "payGate", cost: effect.cost, payerId, effects: effect.effects ?? [], mode: effect.type },
        queue: rest,
        ctx
      });
    }
    case "namedToken": {
      const template = NAMED_TOKENS[effect.name];
      if (!template) return false;
      if (effect.forTargetController !== undefined) {
        const targetId = ctx.targets[effect.forTargetController];
        const stackItem = ctx.snap?.[targetId];
        const recipient = game.cards[targetId]?.owner ?? stackItem?.controller ?? game.stack.find(item => item.sid === targetId)?.controller ?? ctx.targetController;
        if (recipient && game.players[recipient]) {
          for (let i = 0; i < effect.n; i += 1) createToken(game, recipient, { name: effect.name, power: null, toughness: null, artifact: true, ...template });
          addLog(game, `${game.players[recipient].name} erzeugt ${effect.n}× ${effect.name}-Spielstein (${name}).`);
        }
        return false;
      }
      let made = 0;
      const amount = effect.nFromDamage ? Math.max(0, ctx.damage ?? 0) : effect.n;
      for (let i = 0; i < amount; i += 1) {
        const tokenId = createToken(game, ctx.controller, { name: effect.name, power: null, toughness: null, artifact: true, ...template });
        if (!tokenId) continue;
        made += 1;
        if (effect.tapped) game.cards[tokenId].tapped = true;
      }
      addLog(game, `${controller.name} erzeugt ${made}× ${effect.name}-Spielstein (${name}).`);
      return false;
    }
    case "manaAny": {
      const perColor = effect.n?.kind === "devotionChosen"; // „equal to your devotion to that color“
      const amount = perColor ? 1 : typeof effect.n === "object" && effect.n ? evalQuantity(game, ctx, effect.n) : effect.n ?? 1;
      if (amount <= 0) return false;
      return openChoice(game, {
        userId: ctx.controller,
        kind: "cards",
        prompt: `${name}: Wähle die Farbe des Manas.`,
        options: ["W", "U", "B", "R", "G"].map(color => `color:${color}`),
        labels: { "color:W": "Weiß", "color:U": "Blau", "color:B": "Schwarz", "color:R": "Rot", "color:G": "Grün" },
        min: 1,
        max: 1,
        step: { type: "manaAny", n: amount, ...(perColor ? { devotion: true } : {}) },
        queue: rest,
        ctx
      });
    }
    case "putBack": {
      const options = [...controller.hand];
      if (options.length === 0) return false;
      const count = Math.min(effect.n, options.length);
      return openChoice(game, {
        userId: ctx.controller,
        kind: "cards",
        prompt: `${name}: Wähle ${count} Karte${count === 1 ? "" : "n"} von der Hand, die oben auf die Bibliothek kommen (zuerst Gewählte liegen unten).`,
        options,
        min: count,
        max: count,
        step: { type: "putBack" },
        queue: rest,
        ctx
      });
    }
    case "revealHand": {
      const id = ctx.targets[effect.t];
      if (!game.players[id]) return false;
      ctx.revealFrom = id;
      addLog(game, `${game.players[id].name} zeigt die Hand: ${game.players[id].hand.map(card => nameOf(game, card)).join(", ") || "leer"} (${name}).`);
      return false;
    }
    case "chooseFromRevealed": {
      const from = ctx.revealFrom ? game.players[ctx.revealFrom] : null;
      if (!from) return false;
      const options = from.hand.filter(id => {
        const types = defOf(game, game.cards[id]).types;
        return !effect.exclude.some(type => types[type]);
      });
      if (options.length === 0) return false;
      return openChoice(game, {
        userId: ctx.controller,
        kind: "cards",
        prompt: `${name}: Wähle eine Karte aus der Hand von ${from.name}.`,
        options,
        min: 1,
        max: 1,
        step: { type: "chooseRevealed" },
        queue: rest,
        ctx
      });
    }
    case "discardChosen": {
      const from = ctx.revealFrom ? game.players[ctx.revealFrom] : null;
      const id = ctx.chosenCard;
      if (!from || !id || !from.hand.includes(id)) return false;
      from.hand.splice(from.hand.indexOf(id), 1);
      from.graveyard.push(id);
      addLog(game, `${from.name} wirft ${nameOf(game, id)} ab (${name}).`);
      return false;
    }
    case "revealTop": {
      const id = controller.library.at(-1);
      ctx.rev = id ?? null;
      ctx.revDone = false;
      if (id) addLog(game, `${controller.name} deckt ${nameOf(game, id)} auf (${name}).`);
      return false;
    }
    case "revealIf": {
      const id = ctx.rev;
      if (!id || !controller.library.includes(id)) return false;
      if (typeMatches(defOf(game, game.cards[id]), effect.what)) {
        controller.library.splice(controller.library.indexOf(id), 1);
        controller.battlefield.push(id);
        enterBattlefield(game, game.cards[id]);
        if (effect.tapped && game.cards[id]) game.cards[id].tapped = true;
        ctx.revDone = true;
        addLog(game, `${nameOf(game, id)} kommt aufs Schlachtfeld (${name}).`);
      }
      return false;
    }
    case "revealElse": {
      const id = ctx.rev;
      if (!id || ctx.revDone || !controller.library.includes(id)) return false;
      controller.library.splice(controller.library.indexOf(id), 1);
      controller.hand.push(id);
      addLog(game, `${nameOf(game, id)} kommt auf die Hand (${name}).`);
      return false;
    }
    case "bite":
    case "fight": {
      const aId = effect.selfA ? ctx.source : ctx.targets[effect.type === "bite" ? effect.from : effect.a];
      const bId = ctx.targets[effect.type === "bite" ? effect.to : effect.b];
      const a = game.cards[aId];
      const b = game.cards[bId];
      if (!a || !b || !onBattlefield(game, aId) || !onBattlefield(game, bId)) return false;
      const dmg = Math.max(0, powerOf(game, a)) * (effect.times ?? 1);
      const trample = effect.type === "bite" && rest.some(item => item.type === "biteTrample") && hasKeyword(game, a, "trample");
      const lethalLeft = Math.max(0, toughnessOf(game, b) - b.damage);
      inflictDamage(game, a, bId, dmg);
      if (trample && dmg > lethalLeft) inflictDamage(game, a, b.owner, dmg - lethalLeft);
      if (effect.type === "fight") {
        inflictDamage(game, b, aId, Math.max(0, powerOf(game, b)));
        ctx.fought = [aId, bId];
      }
      addLog(game, `${nameOf(game, aId)} ${effect.type === "fight" ? "kämpft gegen" : "beißt"} ${nameOf(game, bId)} (${name}).`);
      return false;
    }
    case "biteTrample":
      return false;
    case "returnSelf": {
      const card = sourceCard;
      if (!card) return false;
      const owner = game.players[card.origOwner ?? card.owner];
      const index = owner.graveyard.indexOf(card.id);
      if (index === -1) {
        // Zauber, der sich beim Verrechnen selbst zurückholt: liegt noch auf dem Stapel bzw. wird gleich abgelegt
        const { instant, sorcery } = defOf(game, card).types;
        if (onBattlefield(game, card.id)) leaveTo(game, card, "hand");
        else if ((instant || sorcery) && !ZONES.some(zone => owner[zone].includes(card.id))) card.backToHand = true;
        return false;
      }
      owner.graveyard.splice(index, 1);
      owner.hand.push(card.id);
      addLog(game, `${nameOf(game, card.id)} kehrt auf die Hand zurück (${name}).`);
      return false;
    }
    case "bounce":
      if (targetCard) {
        addLog(game, `${nameOf(game, targetCard.id)} geht zurück auf die Hand (${name}).`);
        leaveTo(game, targetCard, "hand");
      }
      ctx.didMay ??= Boolean(targetCard); // „Return up to one … If you do, …“
      return false;
    case "bounceOwnLand": {
      const options = controller.battlefield.filter(id => defOf(game, game.cards[id]).types.land);
      if (options.length === 0) return false;
      return openChoice(game, {
        userId: ctx.controller,
        kind: "cards",
        prompt: `Wähle ein Land, das zurück auf deine Hand geht (${name}).`,
        options,
        min: 1,
        max: 1,
        step: { type: "bounceLand" },
        queue: rest,
        ctx
      });
    }
    case "tap":
    case "untap":
      if (targetCard && effect.type === "tap") tapCard(game, targetCard, ctx.controller);
      else if (targetCard) untapCard(game, targetCard);
      return false;
    case "copySpell": {
      if (effect.n === "X") effect = { ...effect, n: ctx.x ?? 0 };
      const original = effect.subject
        ? [...game.stack].reverse().find(item => item.kind === "spell" && item.cardId === (ctx.subjectCard ?? ctx.source))
        : game.stack.find(item => item.sid === ctx.targets[effect.t]);
      const cardDef = original?.cardId ? defOf(game, game.cards[original.cardId]) : null;
      if (!original || !cardDef) return false;
      ctx.madeCopies = copyOnStack(game, original, ctx.controller, effect.n);
      if (ctx.madeCopies.length > 0) addLog(game, `${controller.name} kopiert ${cardDef.name}${ctx.madeCopies.length > 1 ? ` (${ctx.madeCopies.length}-mal)` : ""} (${name}).`);
      return false;
    }
    case "counterSpell": {
      const index = game.stack.findIndex(item => item.sid === ctx.targets[effect.t]);
      if (index !== -1) ctx.targetController = game.stack[index].controller;
      if (index !== -1) ctx.targetControllers = { ...(ctx.targetControllers ?? {}), [effect.t]: game.stack[index].controller };
      if (index !== -1 && game.stack[index].cardId && !spellCounterable(game, game.stack[index])) {
        addLog(game, `${nameOf(game, game.stack[index].cardId)} kann nicht neutralisiert werden.`);
        return false;
      }
      if (effect.unlessQ) effect = { ...effect, unlessPay: `{${effect.unlessBase + effect.unlessPer * Math.max(0, evalQuantity(game, ctx, effect.unlessQ))}}` };
      if (effect.unlessPay) effect = { ...effect, unlessPay: effect.unlessPay.replace(/\{x\}/i, `{${ctx.x ?? 0}}`) };
      if (index !== -1 && effect.unlessPay) {
        const payer = game.stack[index].controller;
        const plan = planPayment({ manaCost: effect.unlessPay, pool: game.players[payer].pool, sources: manaSources(game, payer) });
        if (plan.ok) {
          return openChoice(game, {
            userId: payer,
            kind: "yesno",
            prompt: `${name}: ${effect.unlessPay} bezahlen, damit dein Zauber nicht neutralisiert wird?`,
            labels: { yes: `${effect.unlessPay} bezahlen`, no: "Nicht bezahlen (neutralisiert)" },
            options: ["yes", "no"],
            min: 1,
            max: 1,
            step: { type: "unlessPay", sid: ctx.targets[effect.t], cost: effect.unlessPay, sourceName: name, ...(rest.some(entry => entry.type === "counterTo" && entry.to === "exile") ? { exile: true } : {}) },
            queue: rest,
            ctx
          });
        }
      }
      if (index !== -1) {
        const [item] = game.stack.splice(index, 1);
        if (item.copy) addLog(game, `Eine Kopie von ${item.cardId ? nameOf(game, item.cardId) : item.sourceName} wird neutralisiert (${name}).`);
        else if (item.cardId && game.cards[item.cardId]) {
          const marker = rest.find(entry => entry.type === "counterTo");
          const spellCard = game.cards[item.cardId];
          if (marker?.to === "exile" && !spellCard.token) {
            addLog(game, `${nameOf(game, spellCard.id)} wird neutralisiert und ins Exil geschickt (${name}).`);
            leaveTo(game, spellCard, "exile");
          } else if (marker && !spellCard.token) {
            const owner = game.players[spellCard.origOwner ?? spellCard.owner];
            if (marker.to === "field" && !spellCard.token && (!marker.only || marker.only.some(type => defOf(game, spellCard).types[type])) && !(defOf(game, spellCard).types.instant || defOf(game, spellCard).types.sorcery)) {
              // Desertion: die Karte kommt unter deiner Kontrolle ins Spiel
              spellCard.owner = ctx.controller;
              controller.battlefield.push(spellCard.id);
              enterBattlefield(game, spellCard);
            } else if (marker.to === "field") toGraveyard(game, spellCard, "stack");
            else if (marker.to === "top") owner.library.push(spellCard.id);
            else if (marker.to === "bottom") owner.library.unshift(spellCard.id);
            else owner.hand.push(spellCard.id);
            addLog(game, `${nameOf(game, spellCard.id)} wird neutralisiert${{ top: " und oben auf die Bibliothek gelegt", bottom: " und unter die Bibliothek gelegt", hand: " und auf die Hand gelegt", field: "" }[marker.to] ?? ""} (${name}).`);
          } else {
            addLog(game, `${nameOf(game, item.cardId)} wird neutralisiert (${name}).`);
            toGraveyard(game, spellCard, "stack");
            offerCommanderReturn(game, spellCard, "graveyard");
          }
        }
      }
      return false;
    }
    case "counters": {
      const card = effect.subjectCard ? game.cards[ctx.subjectCard] : effect.self ? sourceCard : targetCard;
      if (card && onBattlefield(game, card.id)) {
        const placed = counterAmount(game, card, effect.kind, effect.n);
        card.counters[effect.kind] = Math.min(MAX_COUNTERS, (card.counters[effect.kind] ?? 0) + placed);
        fireCountersPut(game, card, effect.kind, placed);
        if (effect.n > 0) card.counterTurn = game.turn.number;
        const both = Math.min(card.counters["+1/+1"] ?? 0, card.counters["-1/-1"] ?? 0);
        if (both > 0) {
          for (const key of ["+1/+1", "-1/-1"]) {
            card.counters[key] -= both;
            if (card.counters[key] === 0) delete card.counters[key];
          }
        }
        addLog(game, `${nameOf(game, card.id)} erhält ${effect.n}× ${effect.kind} (${name}).`);
      }
      return false;
    }
    case "pump": {
      const card = effect.self ? sourceCard : targetCard;
      if (card && onBattlefield(game, card.id)) {
        card.tp = (card.tp ?? 0) + effect.p;
        card.tt = (card.tt ?? 0) + effect.th;
        addLog(game, `${nameOf(game, card.id)} erhält ${effect.p >= 0 ? "+" : ""}${effect.p}/${effect.th >= 0 ? "+" : ""}${effect.th} bis zum Zugende (${name}).`);
      }
      return false;
    }
    case "pumpAll": {
      const scope = effect.scope ?? "you";
      const xv = effect.xPer ? perCount(game, ctx, effect.xPer) : Math.max(0, ctx.x ?? 0);
      ctx.lastGroup = [];
      if (effect.p === "X") effect = { ...effect, p: xv };
      if (effect.th === "X") effect = { ...effect, th: xv };
      for (const userId of game.seats) {
        if ((scope === "you" && userId !== ctx.controller) || (scope === "opp" && userId === ctx.controller)) continue;
        for (const id of game.players[userId].battlefield) {
          const c = game.cards[id];
          if (effect.anyOf && !effect.anyOf.some(word => hasSubtype(defOf(game, c), word))) continue;
          if (effect.attackingOnly && !game.combat?.attackers?.some(attacker => attacker.id === c.id)) continue;
          if (effect.nonType && defOf(game, c).types[effect.nonType]) continue;
          if (effect.spec && !passesSpecFilter(game, id, effect.spec, ctx.controller, sourceCard ?? { id: ctx.source })) continue;
          if (defOf(game, c).types.creature) {
            ctx.lastGroup.push(id);
            c.tp = (c.tp ?? 0) + effect.p;
            c.tt = (c.tt ?? 0) + effect.th;
            if (effect.kws?.length) c.tk = [...(c.tk ?? []), ...effect.kws];
          }
        }
      }
      const who = scope === "you" ? "Deine Kreaturen" : scope === "opp" ? "Kreaturen deiner Gegner" : "Alle Kreaturen";
      addLog(game, `${who} erhalten ${effect.p >= 0 ? "+" : ""}${effect.p}/${effect.th >= 0 ? "+" : ""}${effect.th} bis zum Zugende (${name}).`);
      return false;
    }
    case "surveil": {
      const count = Math.min(effect.n, controller.library.length);
      if (count === 0) return false;
      addLog(game, `${controller.name} überwacht ${count} (${name}).`);
      emit(game, "w:surveil", { player: ctx.controller, amount: count });
      return openChoice(game, {
        userId: ctx.controller,
        kind: "cards",
        prompt: `Überwachen ${count}: Wähle die Karten, die auf den Friedhof kommen (die übrigen bleiben oben).`,
        options: controller.library.slice(-count).reverse(),
        min: 0,
        max: count,
        step: { type: "surveil" },
        queue: rest,
        ctx
      });
    }
    case "token": {
      if (effect.eachOppAttack) {
        // „for each opponent, create a … token that's tapped and attacking that player“
        for (const id of alive(game).filter(id => id !== ctx.controller)) runEffect(game, { ...effect, eachOppAttack: false, attackWhom: id }, ctx, []);
        return false;
      }
      let made = 0;
      for (let i = 0; i < effect.n * (effect.eachPlayer ? alive(game).length : 1); i += 1) {
        const recipientId = effect.eachPlayer ? alive(game)[Math.floor(i / effect.n)] : effect.forWho ? playersOf(game, effect.forWho, ctx)[0] ?? ctx.controller : ctx.controller;
        const tokenId = createToken(game, recipientId, { name: effect.named ?? effect.name, ...(effect.named ? { typeLine: `Token ${effect.artifact ? "Artifact " : ""}Creature — ${effect.name}` } : {}), power: effect.p, toughness: effect.th, artifact: effect.artifact, keywords: effect.keywords ?? [], ...(effect.oracleText ? { oracleText: effect.oracleText.replace(/\bnamed ~/g, `named ${name}`), typeLine: `Token ${effect.artifact ? "Artifact " : ""}Creature — ${effect.name}` } : {}) });
        if (tokenId) {
          made += 1;
          if (effect.tapped && game.cards[tokenId]) game.cards[tokenId].tapped = true;
          if (effect.attacking && game.combat && game.cards[tokenId]) {
            // greift denselben Spieler an wie die Quelle, sonst den ersten Gegner (Regel 508.4: wird nicht „angreifend erklärt“)
            const target = effect.attackWhom ?? game.combat.attackers.find(attacker => attacker.id === ctx.source)?.target ?? game.combat.attackers.find(attacker => game.cards[attacker.id]?.owner === ctx.controller)?.target ?? alive(game).find(id => id !== game.cards[tokenId].owner);
            if (target) game.combat.attackers.push({ id: tokenId, target });
          }
          ctx.lastToken = tokenId;
          ctx.madeTokens = [...(ctx.madeTokens ?? []), tokenId];
        }
      }
      addLog(game, `${controller.name} erzeugt ${made}× ${effect.name} ${effect.p}/${effect.th} (${name}).`);
      return false;
    }
    case "search": {
      const actorId = effect.forWho ? playersOf(game, effect.forWho, ctx)[0] : ctx.controller;
      if (!actorId) return false;
      const actor = game.players[actorId];
      const filter = effect.filter ? { ...effect.filter } : null;
      if (filter) for (const key of ["mvMax", "mvMin", "powerMax", "powerMin"]) if (filter[key] === "X") filter[key] = ctx.x ?? 0;
      const checks = (effect.checks ?? []).map(check => ({ ...check, n: check.q === "X" ? ctx.x ?? 0 : evalQuantity(game, ctx, check.q) }));
      const passes = def => checks.every(({ stat, op, n }) => {
        const value = stat === "mv" ? def.manaValue ?? 0 : def[stat] ?? 0;
        return op === "eq" ? value === n : op === "lte" ? value <= n : op === "gte" ? value >= n : op === "lt" ? value < n : value > n;
      });
      const options = actor.library.filter(id => (filter ? cardFilterOk(defOf(game, game.cards[id]), filter) : typeMatches(defOf(game, game.cards[id]), effect.what)) && passes(defOf(game, game.cards[id])));
      shuffle(actor.library);
      addLog(game, `${actor.name} durchsucht die Bibliothek (${name}).`);
      emit(game, "w:search", { player: actorId });
      if (options.length === 0) return false;
      const count = Math.min(effect.thatMany ? ctx.damage ?? ctx.x ?? 0 : effect.count === "X" ? ctx.x ?? 0 : effect.count ?? 1, options.length);
      if (count <= 0) return false;
      return openChoice(game, {
        userId: actorId,
        kind: "cards",
        prompt: `Wähle ${count > 1 ? `bis zu ${count} Karten` : "eine Karte"} (${effect.label && effect.label !== "card" ? effect.label : String(effect.what) === "card" ? "beliebig" : String(effect.what).replace(/\|/g, " oder ")}) aus deiner Bibliothek (${name}).`,
        options,
        min: 0,
        max: count,
        step: { type: "search", to: effect.to, tapped: effect.tapped, sameType: effect.sameType, ...(effect.sum ? { sum: effect.sum } : {}), ...(effect.differentNames ? { differentNames: true } : {}), ...(effect.plus ? { counters: effect.plus } : {}), untapIf: rest.find(item => item.type === "searchUntapIf")?.n },
        queue: rest,
        ctx
      });
    }
    case "tuckSelf": {
      const card = sourceCard;
      if (!card) return false;
      const owner = game.players[card.origOwner ?? card.owner];
      for (const zone of ZONES) {
        const index = owner[zone].indexOf(card.id);
        if (index !== -1 && zone !== "library") owner[zone].splice(index, 1);
      }
      if (!owner.library.includes(card.id)) owner.library.unshift(card.id);
      addLog(game, `${nameOf(game, card.id)} kommt unter die Bibliothek (${name}).`);
      return false;
    }
    case "untapAllMine": {
      for (const id of controller.battlefield) if (typeMatches(defOf(game, game.cards[id]), effect.what) && !(effect.other && id === ctx.source)) game.cards[id].tapped = false;
      addLog(game, `${controller.name} enttappt alle Kreaturen (${name}).`);
      return false;
    }
    case "topLandMay": {
      const top = controller.library[controller.library.length - 1];
      if (top === undefined || !defOf(game, game.cards[top]).types.land) return false;
      return openChoice(game, {
        userId: ctx.controller,
        kind: "yesno",
        prompt: `${name}: Oben liegt ${nameOf(game, top)}. Aufs Schlachtfeld legen${effect.tapped ? " (getappt)" : ""}?`,
        options: ["yes", "no"],
        labels: { yes: "Aufs Schlachtfeld", no: "Liegen lassen" },
        min: 1,
        max: 1,
        step: { type: "topLand", id: top, tapped: effect.tapped },
        queue: rest,
        ctx
      });
    }
    case "attachTargetTo": {
      const gear = game.cards[ctx.targets[effect.t]];
      const holder = game.cards[ctx.targets[effect.to]];
      if (!gear || !holder || !onBattlefield(game, gear.id) || !onBattlefield(game, holder.id)) return false;
      gear.attachedTo = holder.id;
      addLog(game, `${nameOf(game, gear.id)} wird an ${nameOf(game, holder.id)} angehängt (${name}).`);
      return false;
    }
    case "attachToSelf": {
      const gear = game.cards[ctx.targets[effect.t]];
      if (!gear || !sourceCard || !onBattlefield(game, gear.id) || !onBattlefield(game, sourceCard.id)) return false;
      gear.attachedTo = sourceCard.id;
      addLog(game, `${nameOf(game, gear.id)} wird an ${nameOf(game, sourceCard.id)} angehängt (${name}).`);
      return false;
    }
    case "discover": {
      // Discover N: oben exilieren bis Nichtland mit Manawert ≤ N; kostenlos wirken (in diesem Zug) oder auf die Hand; Rest zufällig unter die Bibliothek
      const revealed = [];
      let found = null;
      while (controller.library.length > 0) {
        const id = controller.library.pop();
        const def = defOf(game, game.cards[id]);
        if (!def.types.land && (def.manaValue ?? 0) <= effect.n) {
          found = id;
          break;
        }
        revealed.push(id);
      }
      shuffle(revealed);
      controller.library.unshift(...revealed);
      if (!found) {
        addLog(game, `${controller.name}: Discover ${effect.n} findet nichts (${name}).`);
        return false;
      }
      controller.exile.push(found);
      addLog(game, `${controller.name} entdeckt ${nameOf(game, found)} (Discover ${effect.n}, ${name}).`);
      return openChoice(game, {
        userId: ctx.controller,
        kind: "yesno",
        prompt: effect.cascade ? `Cascade: ${nameOf(game, found)} ohne Manakosten wirken? (Nein = unter die Bibliothek)` : `Discover: ${nameOf(game, found)} ohne Manakosten wirken? (Nein = auf die Hand)`,
        options: ["yes", "no"],
        labels: { yes: "Kostenlos wirken", no: effect.cascade ? "Unter die Bibliothek" : "Auf die Hand" },
        min: 1,
        max: 1,
        step: { type: "discover", cardId: found, ...(effect.cascade ? { cascade: true } : {}) },
        queue: rest,
        ctx
      });
    }
    case "freeCast":
    case "freeCastFromHand":
    case "freeCastLast": {
      const ids =
        effect.type === "freeCast" ? [ctx.targets[effect.t]].filter(Boolean)
        : effect.type === "freeCastLast" ? (ctx.lastExiled ?? [])
        : controller.hand.filter(id => {
          const def = defOf(game, game.cards[id]);
          if (def.types.land || (def.manaValue ?? 0) > effect.mvMax) return false;
          return !effect.what || typeMatches(def, effect.what) || (effect.what === "instant or sorcery" && (def.types.instant || def.types.sorcery));
        });
      const group = newId(game, "f");
      for (const id of ids) {
        if (!game.cards[id] || (effect.each && defOf(game, game.cards[id]).types.land)) continue;
        if (game.cards[id].owner !== ctx.controller) lendCard(game, id, ctx.controller, "exile");
        game.cards[id].freeCast = { by: ctx.controller, turn: game.turn.number, group: effect.each ? newId(game, "f") : group };
      }
      ctx.freeGroup = group;
      if (ids.length > 0) addLog(game, `${controller.name} darf ${ids.length === 1 ? nameOf(game, ids[0]) : effect.each ? ids.map(id => nameOf(game, id)).join(", ") : "einen passenden Zauber"} in diesem Zug ohne Manakosten wirken (${name}).`);
      return false;
    }
    case "freeCastExile": {
      for (const card of Object.values(game.cards)) if (ctx.freeGroup && card.freeCast?.group === ctx.freeGroup) card.freeCast.exileAfter = true;
      if (ctx.lastPermit && game.cards[ctx.lastPermit]?.gyPermit) game.cards[ctx.lastPermit].gyPermit.exileAfter = true;
      return false;
    }
    case "copyOf": {
      const ref = effect.source;
      const original = ref.k === "self" ? sourceCard : ref.k === "target" ? game.cards[ctx.targets[ref.t]] : ctx.thatHost ? game.cards[ctx.thatHost] : (ctx.madeTokens?.length ? game.cards[ctx.madeTokens.at(-1)] : null) ?? (ctx.lastExiled?.length ? game.cards[ctx.lastExiled.at(-1)] : null) ?? (ctx.subjectCard ? game.cards[ctx.subjectCard] : sourceCard);
      if (!original) return false;
      const base = defOf(game, original);
      if (effect.n === "X") effect = { ...effect, n: Math.max(0, ctx.x ?? 0) };
      for (let i = 0; i < effect.n; i += 1) {
        const id = createCopyToken(game, ctx.controller, base, null, null, effect.mods);
        if (!id) break;
        if (effect.tapped) game.cards[id].tapped = true;
        ctx.madeTokens = [...(ctx.madeTokens ?? []), id];
        enterBattlefield(game, game.cards[id]);
      }
      addLog(game, `${controller.name} erzeugt ${effect.n > 1 ? `${effect.n} Kopien` : "eine Kopie"} von ${base.name} als Spielstein (${name}).`);
      return false;
    }
    case "copyForOthers": {
      // Fractured Identity: jeder Spieler außer dem (früheren) Beherrscher erhält eine Spielstein-Kopie
      const id = ctx.targets[effect.t];
      const original = id ? game.cards[id] : null;
      if (!original) return false;
      const holder = ctx.snap?.[id]?.controller ?? original.owner;
      const base = defOf(game, original);
      for (const seat of game.seats.filter(seat => seat !== holder && !game.players[seat].eliminated)) {
        const made = createCopyToken(game, seat, base, null, null, null);
        if (made) enterBattlefield(game, game.cards[made]);
      }
      addLog(game, `Alle anderen Spieler erhalten eine Kopie von ${base.name} (${name}).`);
      return false;
    }
    case "returnSelfFromGy": {
      const card = sourceCard;
      const owner = card ? game.players[card.origOwner ?? card.owner] : null;
      if (!card || !owner?.graveyard.includes(card.id) || (effect.to === "battlefield" && card.token)) return false;
      owner.graveyard.splice(owner.graveyard.indexOf(card.id), 1);
      if (effect.to === "hand") {
        owner.hand.push(card.id);
        addLog(game, `${nameOf(game, card.id)} kommt aus dem Friedhof auf die Hand (${name}).`);
      } else {
        if (effect.mine) card.owner = ctx.controller;
        game.players[card.owner].battlefield.push(card.id);
        enterBattlefield(game, card);
        if (effect.tapped) card.tapped = true;
        if (effect.counter && onBattlefield(game, card.id)) placeCounters(game, card, { [effect.counter]: 1 });
        addLog(game, `${nameOf(game, card.id)} kehrt aus dem Friedhof aufs Schlachtfeld zurück (${name}).`);
      }
      return false;
    }
    case "sacrificeOwn": {
      const options = controller.battlefield.filter(id => {
        if (effect.other && id === ctx.source) return false;
        const def = defOf(game, game.cards[id]);
        if (effect.what === "token") return game.cards[id].token;
        if (effect.anyOf) return effect.anyOf.some(word => (word in def.types ? def.types[word] : hasSubtype(def, word)));
        return effect.what === "permanent" ? true : effect.what === "nonland" ? !def.types.land : typeMatches(def, effect.what) || hasSubtype(def, effect.what);
      });
      if (options.length === 0) {
        ctx.didMay = false;
        return false;
      }
      ctx.didMay = true;
      if (options.length === 1) {
        ctx.sacrificed = options[0];
        ctx.snap = { ...(ctx.snap ?? {}), ...snapshotTargets(game, options) };
        addLog(game, `${controller.name} opfert ${nameOf(game, options[0])} (${name}).`);
        noteSacrifice(game, game.cards[options[0]]);
        toGraveyard(game, game.cards[options[0]]);
        return false;
      }
      return openChoice(game, {
        userId: ctx.controller,
        kind: "cards",
        prompt: `Wähle, was du opferst (${name}).`,
        options,
        min: 1,
        max: 1,
        step: { type: "sacrificeOne" },
        queue: rest,
        ctx
      });
    }
    case "wheel": {
      for (const id of alive(game)) {
        const holder = game.players[id];
        holder.library.push(...holder.hand, ...holder.graveyard);
        holder.hand = [];
        holder.graveyard = [];
        shuffle(holder.library);
        drawCards(game, id, effect.n);
      }
      addLog(game, `Alle mischen Hand und Friedhof in die Bibliothek und ziehen ${effect.n} Karten (${name}).`);
      return false;
    }
    case "commanderToHand": {
      const id = controller.command.find(cardId => game.cards[cardId]?.cmd);
      if (!id) return false;
      controller.command.splice(controller.command.indexOf(id), 1);
      controller.hand.push(id);
      addLog(game, `${controller.name} nimmt ${nameOf(game, id)} aus der Kommandozone auf die Hand (${name}).`);
      return false;
    }
    case "untapLands": {
      const lands = controller.battlefield.filter(id => game.cards[id].tapped && defOf(game, game.cards[id]).types.land).slice(0, effect.n);
      for (const id of lands) game.cards[id].tapped = false;
      addLog(game, `${controller.name} enttappt ${lands.length} Länder (${name}).`);
      return false;
    }
    case "attachSubject": {
      const target = ctx.subjectCard ? game.cards[ctx.subjectCard] : null;
      if (!sourceCard || !target || !onBattlefield(game, sourceCard.id) || !onBattlefield(game, target.id)) return false;
      sourceCard.attachedTo = target.id;
      addLog(game, `${nameOf(game, sourceCard.id)} wird an ${nameOf(game, target.id)} angehängt (${name}).`);
      return false;
    }
    case "unearth": {
      if (!sourceCard || !controller.graveyard.includes(sourceCard.id)) return false;
      controller.graveyard.splice(controller.graveyard.indexOf(sourceCard.id), 1);
      controller.battlefield.push(sourceCard.id);
      enterBattlefield(game, sourceCard);
      sourceCard.tk = [...(sourceCard.tk ?? []), "haste"];
      sourceCard.exileEnd = true;
      addLog(game, `${nameOf(game, sourceCard.id)} kehrt mit Unearth zurück (Eile, am Zugende ins Exil).`);
      return false;
    }
    case "keepN": {
      // „that player chooses up to two creatures they control, then sacrifices the rest“
      const players = playersOf(game, effect.who, ctx);
      return runSequence(game, players.map(player => ({ type: "keepNFor", player, n: effect.n, what: effect.what, vow: effect.vow, exact: effect.exact })), ctx, rest);
    }
    case "keepNFor": {
      const holder = game.players[effect.player];
      const options = holder.battlefield.filter(id => typeMatches(defOf(game, game.cards[id]), effect.what));
      if (options.length <= effect.n) {
        if (effect.vow) putVow(game, options, ctx.controller);
        return false;
      }
      return openChoice(game, {
        userId: effect.player,
        kind: "cards",
        prompt: effect.vow ? `${name}: Wähle eine Kreatur, die du mit einer Schwurmarke behältst – der Rest wird geopfert.` : `${name}: Wähle bis zu ${effect.n} Karten, die du behältst – der Rest wird geopfert.`,
        options,
        min: effect.vow ? 1 : effect.exact ? effect.n : 0,
        max: effect.n,
        step: { type: "keepN", player: effect.player, options, ...(effect.vow ? { vow: ctx.controller } : {}) },
        queue: rest,
        ctx
      });
    }
    case "phaseOut":
      phaseOut(game, [...(effect.self && sourceCard ? [sourceCard.id] : []), ...(targetCard ? [targetCard.id] : []), ...(effect.all ? controller.battlefield.filter(id => effect.all === "permanent" || typeMatches(defOf(game, game.cards[id]), effect.all)) : [])], name);
      return false;
    case "extraPhase": {
      const plan = turnPlan(game);
      const second = plan.indexOf("main2");
      const at = effect.after === "secondMain" && game.turn.phase !== "main2" && second !== -1 ? second + 1 : 0;
      plan.splice(at, 0, ...effect.steps);
      ctx.extraAt = at;
      addLog(game, `In diesem Zug folgt eine zusätzliche Kampfphase${effect.steps.length > 1 ? " und danach eine zusätzliche Hauptphase" : ""} (${name}).`);
      return false;
    }
    case "extraCombatUntap": {
      const plan = turnPlan(game);
      if (ctx.extraAt !== undefined && plan[ctx.extraAt] === "combat") plan[ctx.extraAt] = effect.all ? "combatUntapAll" : "combatUntap";
      return false;
    }
    case "untapAttackers":
      untapAttackers(game);
      return false;
    case "exert":
      if (sourceCard && onBattlefield(game, sourceCard.id)) {
        sourceCard.exertedTurn = game.turn.number;
        sourceCard.frozen = true; // enttappt im nächsten Enttappsegment nicht
        addLog(game, `${nameOf(game, sourceCard.id)} verausgabt sich (Exert).`);
      }
      return false;
    case "digEach": {
      // „exiles/reveals cards from the top of their library until they … a creature card“
      ctx.dug = [];
      ctx.dugHits = [];
      for (const id of playersOf(game, effect.who, ctx)) {
        const player = game.players[id];
        const shown = [];
        for (let at = player.library.length - 1; at >= 0; at -= 1) {
          const cardId = player.library[at];
          shown.push(cardId);
          if (!typeMatches(defOf(game, game.cards[cardId]), effect.what)) continue;
          ctx.dugHits.push(cardId);
          break;
        }
        if (effect.exile) for (const cardId of shown) {
          player.library.pop();
          player.exile.push(cardId);
        }
        ctx.dug.push(...shown);
        if (effect.last) ctx.lastExiled = [...ctx.dugHits];
        addLog(game, `${player.name} ${effect.exile ? "schickt" : "deckt"} ${shown.length} Karte(n) ${effect.exile ? "ins Exil" : "auf"}: ${shown.map(cardId => nameOf(game, cardId)).join(", ") || "keine"} (${name}).`);
      }
      return false;
    }
    case "nextUpkeep": {
      const who = effect.who === "targetController" ? ctx.targetController ?? (targetCard ? targetCard.owner : null) : ctx.controller;
      if (who) game.nextUpkeep = [...(game.nextUpkeep ?? []), { controller: who, source: ctx.source, name, yours: Boolean(effect.yours), effects: effect.effects }];
      return false;
    }
    case "drawUpTo":
      return openChoice(game, {
        userId: ctx.controller,
        kind: "yesno",
        prompt: `${name}: Wie viele Karten ziehst du?`,
        options: Array.from({ length: effect.n + 1 }, (_, i) => String(effect.n - i)),
        labels: Object.fromEntries(Array.from({ length: effect.n + 1 }, (_, i) => [String(i), i === 0 ? "Keine" : `${i} ziehen`])),
        min: 1,
        max: 1,
        step: { type: "drawUpTo" },
        queue: rest,
        ctx
      });
    case "payOrLose": {
      const affordable = planPayment({ manaCost: effect.cost, pool: controller.pool, sources: manaSources(game, ctx.controller) }).ok;
      return openChoice(game, {
        userId: ctx.controller,
        kind: "yesno",
        prompt: `${name}: ${effect.cost} bezahlen? Sonst verlierst du die Partie.${affordable ? "" : " (Dein Mana reicht nicht.)"}`,
        options: affordable ? ["yes", "no"] : ["no"],
        labels: { yes: `${effect.cost} bezahlen`, no: "Partie verlieren" },
        min: 1,
        max: 1,
        step: { type: "payOrLose", cost: effect.cost, name },
        queue: rest,
        ctx
      });
    }
    case "manaPer": {
      const n = effect.handOf !== undefined ? game.players[ctx.targets[effect.handOf]]?.hand.length ?? 0 : evalQuantity(game, ctx, effect.q);
      controller.pool[effect.symbol] += n;
      ctx.madeMana = effect.symbol;
      addLog(game, `${controller.name} erhält ${n} Mana (${effect.symbol}, ${name}).`);
      return false;
    }
    case "grantTarget":
      if (targetCard && onBattlefield(game, targetCard.id)) {
        targetCard.tk = [...(targetCard.tk ?? []), ...effect.kws];
        addLog(game, `${nameOf(game, targetCard.id)} erhält ${effect.kws.join(", ")} (${name}).`);
      }
      return false;
    case "doubleStats": {
      const cards = effect.all ? controller.battlefield.map(id => game.cards[id]) : [effect.self ? sourceCard : targetCard];
      const plan = cards.filter(card => card && onBattlefield(game, card.id) && defOf(game, card).types.creature && (!effect.subtype || hasSubtype(defOf(game, card), effect.subtype))).map(card => [card, powerOf(game, card), toughnessOf(game, card)]);
      for (const [card, power, toughness] of plan) {
        card.tp = (card.tp ?? 0) + power * (effect.times ?? 1);
        if (effect.both) card.tt = (card.tt ?? 0) + toughness * (effect.times ?? 1);
      }
      addLog(game, `Werte verdoppelt: ${plan.map(([card]) => nameOf(game, card.id)).join(", ") || "–"} (${name}).`);
      return false;
    }
    case "bounceAll": {
      const ids = validTargets(game, effect.spec, ctx.controller, { colors: [], id: ctx.source }, { counting: true }).filter(id => game.cards[id] && !effect.except?.some(word => hasSubtype(defOf(game, game.cards[id]), word)));
      for (const id of ids) if (onBattlefield(game, id)) leaveTo(game, game.cards[id], "hand");
      addLog(game, `${ids.length} Permanent(s) kehren auf die Hand zurück (${name}).`);
      return false;
    }
    case "creaturesHurtOwners":
      for (const card of alive(game).flatMap(id => game.players[id].battlefield).map(id => game.cards[id]).filter(card => defOf(game, card).types.creature)) dealDamage(game, card, card.owner, effect.n);
      return false;
    case "gyToLibrary": {
      if (!targetCard || !game.seats.some(id => game.players[id].graveyard.includes(targetCard.id))) return false;
      const owner = game.players[targetCard.origOwner ?? targetCard.owner];
      pullCard(game, targetCard.id);
      if (effect.to === "top") owner.library.push(targetCard.id);
      else owner.library.unshift(targetCard.id);
      addLog(game, `${nameOf(game, targetCard.id)} kommt ${effect.to === "top" ? "oben auf" : "unter"} die Bibliothek (${name}).`);
      return false;
    }
    case "topSelf":
      if (sourceCard && onBattlefield(game, sourceCard.id) && !sourceCard.token) {
        const owner = game.players[sourceCard.origOwner ?? sourceCard.owner];
        leaveTo(game, sourceCard, "hand");
        const at = owner.hand.indexOf(sourceCard.id);
        if (at !== -1) {
          owner.hand.splice(at, 1);
          owner.library.push(sourceCard.id);
        }
        addLog(game, `${nameOf(game, sourceCard.id)} kommt oben auf die Bibliothek.`);
      }
      return false;
    case "livingDeath": {
      const back = alive(game).map(id => {
        const holder = game.players[id];
        const ids = holder.graveyard.filter(cardId => defOf(game, game.cards[cardId]).types.creature);
        holder.graveyard = holder.graveyard.filter(cardId => !ids.includes(cardId));
        holder.exile.push(...ids);
        return [holder, ids];
      });
      for (const card of alive(game).flatMap(id => game.players[id].battlefield).map(id => game.cards[id]).filter(item => defOf(game, item).types.creature)) {
        noteSacrifice(game, card);
        toGraveyard(game, card);
      }
      for (const [holder, ids] of back) {
        holder.exile = holder.exile.filter(cardId => !ids.includes(cardId));
        holder.battlefield.push(...ids);
      }
      for (const id of back.flatMap(([, ids]) => ids)) enterBattlefield(game, game.cards[id]);
      addLog(game, `Alle Kreaturen werden mit denen in den Friedhöfen getauscht (${name}).`);
      return false;
    }
    case "noCounterTurn":
      controller.noCounterTurn = game.turn.number;
      return false;
    case "either":
      return openChoice(game, { userId: ctx.controller, kind: "yesno", prompt: `${name}: Was wählst du?`, options: effect.options.map((_, i) => String(i)), labels: Object.fromEntries(effect.options.map((option, i) => [String(i), option.effects.map(describeEffect).join(" ")])), min: 1, max: 1, step: { type: "either", options: effect.options }, queue: rest, ctx });
    case "discardRandom": {
      if (controller.hand.length === 0) return false;
      const [id] = controller.hand.splice(Math.floor(Math.random() * controller.hand.length), 1);
      controller.graveyard.push(id);
      addLog(game, `${controller.name} wirft zufällig ${nameOf(game, id)} ab (${name}).`);
      fireDiscards(game, [id], ctx.controller);
      return false;
    }
    case "searchBoth": {
      const options = [...controller.library, ...controller.graveyard].filter(id => defOf(game, game.cards[id]).types.basicLand || defOf(game, game.cards[id]).name === effect.name);
      addLog(game, `${controller.name} durchsucht Bibliothek und Friedhof (${name}).`);
      if (options.length === 0) {
        shuffle(controller.library);
        return false;
      }
      return openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `Wähle ein Standardland oder ${effect.name} (${name}).`, options, min: 0, max: 1, step: { type: "searchBoth" }, queue: rest, ctx });
    }
    case "oppsPickGy": {
      const start = game.seats.indexOf(ctx.controller);
      const order = [...game.seats.slice(start + 1), ...game.seats.slice(0, start)].filter(id => !game.players[id].eliminated);
      ctx.picked = [];
      return runSequence(game, order.map(player => ({ type: "pickGy", player })), ctx, rest);
    }
    case "pickGy": {
      const options = controller.graveyard.filter(id => defOf(game, game.cards[id]).types.creature && !(ctx.picked ?? []).includes(id));
      if (options.length === 0) return false;
      return openChoice(game, { userId: effect.player, kind: "cards", prompt: `${name}: Wähle eine Kreaturenkarte im Friedhof von ${controller.name}; sie kehrt unter dessen Kontrolle zurück.`, options, min: 1, max: 1, step: { type: "pickGy" }, queue: rest, ctx });
    }
    case "returnPicked": {
      const ids = (ctx.picked ?? []).filter(id => controller.graveyard.includes(id));
      for (const id of ids) {
        pullCard(game, id);
        controller.battlefield.push(id);
      }
      for (const id of ids) enterBattlefield(game, game.cards[id]);
      addLog(game, `${ids.map(id => nameOf(game, id)).join(", ") || "Nichts"} kehrt aufs Schlachtfeld zurück (${name}).`);
      return false;
    }
    case "subjectDamage": {
      const card = game.cards[ctx.subjectCard];
      if (card && onBattlefield(game, card.id)) dealDamage(game, card, ctx.targets[effect.t], Math.max(0, powerOf(game, card)));
      return false;
    }
    case "countersChoose": {
      const options = validTargets(game, { ...effect.spec, ctrl: "you" }, ctx.controller, { colors: [], id: ctx.source }, { counting: true });
      if (options.length === 0) return false;
      return openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${name}: Wähle bis zu ${effect.max} Kreaturen für je ${effect.n}× ${effect.kind}.`, options, min: 0, max: Math.min(effect.max, options.length), step: { type: "countersChoose", n: effect.n, kind: effect.kind }, queue: rest, ctx });
    }
    case "endCombat": {
      // Regel 723: Zauber und Fähigkeiten auf dem Stapel gehen ins Exil, Kreaturen verlassen den Kampf
      for (const item of game.stack.splice(0)) {
        const card = item.kind === "spell" && !item.copy ? game.cards[item.cardId] : null;
        if (card) game.players[card.origOwner ?? card.owner].exile.push(card.id);
      }
      game.combat = null;
      game.turn.phase = "damage"; // läuft von hier in die nächste geplante Phase
      addLog(game, `${controller.name} beendet die Kampfphase (${name}).`);
      return false;
    }
    case "protectAll":
      return openChoice(game, {
        userId: ctx.controller,
        kind: "cards",
        prompt: `${name}: Schutz vor welcher Farbe?`,
        options: [...(effect.colorless ? ["color:C"] : []), ...["W", "U", "B", "R", "G"].map(color => `color:${color}`)],
        labels: { "color:W": "Weiß", "color:U": "Blau", "color:B": "Schwarz", "color:R": "Rot", "color:G": "Grün", ...(effect.colorless ? { "color:C": "Farblos" } : {}) },
        min: 1,
        max: 1,
        step: { type: "protectAll", artifact: effect.artifact, only: effect.self ? ctx.source : effect.t !== undefined ? ctx.targets[effect.t] : null },
        queue: rest,
        ctx
      });
    case "forgeCounters": {
      if (!targetCard || !onBattlefield(game, targetCard.id)) return false;
      const { types } = defOf(game, targetCard);
      placeCounters(game, targetCard, { ...(types.creature ? { "+1/+1": 1 } : {}), ...(types.planeswalker ? { loyalty: 1 } : {}) });
      addLog(game, `${nameOf(game, targetCard.id)} erhält einen Marker (${name}).`);
      return false;
    }
    case "absorbDamage":
      if (targetCard && onBattlefield(game, targetCard.id)) targetCard.absorbTurn = game.turn.number;
      return false;
    case "vengeance":
      controller.vengeance = [...(controller.vengeance ?? []), { source: ctx.source, name, effects: effect.effects }];
      addLog(game, `${controller.name}: Kreaturen, die in diesem Zug Kampfschaden zufügen, werden zerstört (${name}).`);
      return false;
    case "destroySubject": {
      const card = game.cards[ctx.subjectCard];
      if (card && onBattlefield(game, card.id)) destroyCard(game, card);
      return false;
    }
    case "reanimateAttach": {
      const host = ctx.targets[effect.onto];
      if (!targetCard || !controller.graveyard.includes(targetCard.id) || !host || !onBattlefield(game, host)) return false;
      pullCard(game, targetCard.id);
      controller.battlefield.push(targetCard.id);
      targetCard.attachedTo = host;
      enterBattlefield(game, targetCard);
      addLog(game, `${nameOf(game, targetCard.id)} kehrt an ${nameOf(game, host)} zurück (${name}).`);
      return false;
    }
    case "turnTrigger":
      controller.turnTriggers = [...(controller.turnTriggers ?? []), { source: ctx.source, name, trigger: { event: "castNoncreature", text: name, effects: effect.effects, specs: [], unparsed: [], summary: describeEffect(effect.effects[0]) } }];
      return false;
    case "copyOwnToken": {
      const options = controller.battlefield.filter(id => game.cards[id].token && !hasSubtype(defOf(game, game.cards[id]), effect.not));
      if (options.length === 0) return false;
      return openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${name}: Welchen Spielstein kopierst du?`, options, min: 1, max: 1, step: { type: "copyOwnToken" }, queue: rest, ctx });
    }
    case "conniveConvoked":
      return runSequence(game, (ctx.castInfo?.convoked ?? []).filter(id => onBattlefield(game, id)).map(id => ({ type: "connive", id })), ctx, rest);
    case "connive": {
      drawCards(game, ctx.controller, 1);
      addLog(game, `${nameOf(game, effect.id)}: Connive – ${controller.name} zieht eine Karte.`);
      if (controller.hand.length === 0) return false;
      return openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `Connive (${nameOf(game, effect.id)}): Wirf eine Karte ab; bei einer Nichtland-Karte erhält die Kreatur einen +1/+1-Marker.`, options: [...controller.hand], min: 1, max: 1, step: { type: "connive", card: effect.id }, queue: rest, ctx });
    }
    case "vehicleToken": {
      const id = createToken(game, ctx.controller, { name: effect.name, power: null, toughness: null, artifact: true, typeLine: "Token Legendary Artifact — Vehicle", oracleText: `Crew ${effect.crew}`, keywords: effect.kws });
      if (!id) return false;
      const def = game.xdefs[game.cards[id].def];
      Object.assign(def, { power: effect.p, toughness: effect.th, powerText: String(effect.p), toughnessText: String(effect.th), types: { ...def.types, legendary: true } });
      addLog(game, `${controller.name} erzeugt ${effect.name} (${name}).`);
      return false;
    }
    case "flipCoin": {
      const won = flipWon(game, ctx.controller, MECH);
      ctx.coinWon = won;
      addLog(game, `${controller.name} wirft eine Münze und ${won ? "gewinnt" : "verliert"} (${name}).`);
      if (won) fireGlobal(game, "coinWon", ctx.controller);
      return false;
    }
    case "arrogance":
      ctx.keptIds = [];
      return runSequence(game, alive(game).flatMap(player => ["artifact", "creature", "enchantment", "planeswalker"].map(what => ({ type: "arrogancePick", player, what }))), ctx, rest);
    case "arrogancePick": {
      const options = game.players[effect.player].battlefield.filter(id => defOf(game, game.cards[id]).types[effect.what]);
      if (options.length <= 1) {
        ctx.keptIds = [...(ctx.keptIds ?? []), ...options];
        return false;
      }
      return openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${name}: Was behält ${game.players[effect.player].name}? (${{ artifact: "Artefakt", creature: "Kreatur", enchantment: "Verzauberung", planeswalker: "Planeswalker" }[effect.what]})`, options, min: 1, max: 1, step: { type: "arrogancePick" }, queue: rest, ctx });
    }
    case "arroganceSweep": {
      const doomed = alive(game).flatMap(id => game.players[id].battlefield).filter(id => !defOf(game, game.cards[id]).types.land && !(ctx.keptIds ?? []).includes(id));
      for (const id of doomed) {
        if (!game.cards[id] || !onBattlefield(game, id)) continue;
        noteSacrifice(game, game.cards[id]);
        toGraveyard(game, game.cards[id]);
      }
      addLog(game, `${doomed.length} Permanent(s) werden geopfert (${name}).`);
      return false;
    }
    case "exileOppGraveyards": {
      ctx.exiledCards = [];
      for (const id of alive(game).filter(id => id !== ctx.controller)) {
        const holder = game.players[id];
        ctx.exiledCards.push(...holder.graveyard);
        holder.exile.push(...holder.graveyard.splice(0));
      }
      addLog(game, `${ctx.exiledCards.length} Friedhofskarten der Gegner gehen ins Exil (${name}).`);
      return false;
    }
    case "pickExiledCreature": {
      const options = (ctx.exiledCards ?? []).filter(id => game.cards[id] && defOf(game, game.cards[id]).types.creature);
      if (options.length === 0) return false;
      return openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${name}: Welche Kreaturenkarte wird zum Artefakt-Spielstein?`, options, min: 0, max: 1, step: { type: "pickGy" }, queue: rest, ctx });
    }
    case "magiciteToken": {
      const original = game.cards[ctx.picked?.[0]];
      if (!original) return false;
      const base = defOf(game, original);
      const types = Object.fromEntries(Object.keys(base.types).map(type => [type, type === "artifact" || (type === "legendary" && Boolean(base.types.legendary))]));
      const id = createCopyToken(game, ctx.controller, { ...base, types, typeLine: `${types.legendary ? "Legendary " : ""}Artifact`, power: null, toughness: null, powerText: null, toughnessText: null }, null, null, { kws: [], addSubtypes: [] });
      if (id) {
        enterBattlefield(game, game.cards[id]);
        addLog(game, `${controller.name} erzeugt ${base.name} als Artefakt-Spielstein (${name}).`);
      }
      return false;
    }
    case "exileFromGys":
      return runSequence(game, playersOf(game, effect.who, ctx).map(player => ({ type: "exileFromGy", player, min: effect.min })), ctx, rest);
    case "exileFromGy": {
      const options = [...game.players[effect.player].graveyard];
      if (options.length === 0) return false;
      return openChoice(game, { userId: effect.player, kind: "cards", prompt: `${name}: Welche Karte deines Friedhofs geht ins Exil?`, options, min: effect.min, max: 1, step: { type: "exileFromGy" }, queue: rest, ctx });
    }
    case "returnExiledWith": {
      const ids = controller.exile.filter(id => game.cards[id].exiledWith && game.cards[id].exiledWith === ctx.source && defOf(game, game.cards[id]).types.creature);
      for (const id of ids) returnFromExile(game, id, name);
      return false;
    }
    case "goadWhile":
      for (const card of [sourceCard, targetCard]) {
        if (card && sourceCard && onBattlefield(game, card.id)) card.goadWhile = [...(card.goadWhile ?? []), { source: sourceCard.id, controller: ctx.controller }];
      }
      return false;
    case "shareKeywords": {
      const mine = controller.battlefield.map(id => game.cards[id]).filter(card => defOf(game, card).types.creature);
      const found = new Set(mine.flatMap(card => keywordsOfCard(game, card)).filter(word => effect.kws.includes(word) || (effect.landwalk && /walk$/.test(word))));
      const colors = effect.protection ? [...new Set(mine.flatMap(card => ["W", "U", "B", "R", "G"].filter(color => protectedFrom(game, card, [color]))))] : [];
      for (const card of mine) {
        card.tk = [...(card.tk ?? []), ...found];
        if (colors.length > 0) card.tempProt = [...new Set([...(card.tempProt ?? []), ...colors])];
      }
      if (found.size + colors.length > 0) addLog(game, `Kreaturen von ${controller.name} teilen: ${[...found, ...colors.map(color => `Schutz vor ${color}`)].join(", ")} (${name}).`);
      return false;
    }
    case "stickyMana":
      if (controller.lockedMana?.length) controller.lockedSticky = game.turn.number;
      if (ctx.lastMana) controller.sticky = { ...(controller.sticky ?? {}), [ctx.lastMana.color]: (controller.sticky?.[ctx.lastMana.color] ?? 0) + ctx.lastMana.n };
      return false;
    case "parley": {
      ctx.revealedIds = [];
      for (const id of alive(game)) {
        const top = game.players[id].library.at(-1);
        if (top === undefined) continue;
        ctx.revealedIds.push(top);
        addLog(game, `${game.players[id].name} deckt ${nameOf(game, top)} auf (${name}).`);
      }
      for (const id of alive(game)) drawCards(game, id, 1);
      return false;
    }
    case "castTop": {
      const id = ctx.rev;
      const def = id && game.cards[id] ? defOf(game, game.cards[id]) : null;
      if (!def || def.types.land || controller.library.at(-1) !== id || (def.manaValue ?? 0) > evalQuantity(game, ctx, effect.q)) return false;
      return openChoice(game, {
        userId: ctx.controller,
        kind: "yesno",
        prompt: `${name}: ${def.name} in diesem Zug ohne Manakosten wirken?`,
        options: ["yes", "no"],
        labels: { yes: "Kostenlos wirken", no: "Liegen lassen" },
        min: 1,
        max: 1,
        step: { type: "castTop", id },
        queue: rest,
        ctx
      });
    }
    case "freeCastRider": {
      for (const card of Object.values(game.cards)) if (ctx.freeGroup && card.freeCast?.group === ctx.freeGroup) card.freeCast.hasteSacrifice = true;
      return false;
    }
    case "exileTopOf": {
      const player = game.players[ctx.targets[effect.t]];
      if (!player) return false;
      const ids = effect.n > 0 ? player.library.splice(-effect.n).reverse() : [];
      player.exile.push(...ids);
      ctx.lastExiled = ids;
      ctx.dug = [...ids];
      addLog(game, `${player.name} legt ${ids.map(id => nameOf(game, id)).join(", ") || "nichts"} ins Exil (${name}).`);
      return false;
    }
    case "castAmong": {
      const pool = effect.from === "milled" ? ctx.milledIds ?? [] : ctx.lastExiled ?? [];
      const options = pool.filter(id => game.cards[id] && (effect.what === "nonland" ? !defOf(game, game.cards[id]).types.land : typeMatches(defOf(game, game.cards[id]), effect.what)));
      if (options.length === 0) return false;
      return openChoice(game, {
        userId: ctx.controller,
        kind: "cards",
        prompt: `${name}: Welche Karte willst du in diesem Zug ${effect.free ? "ohne Manakosten " : ""}wirken?`,
        options,
        min: 0,
        max: 1,
        step: { type: "castAmong", free: Boolean(effect.free), home: effect.from === "milled" ? "graveyard" : "bottom" },
        queue: rest,
        ctx
      });
    }
    case "searchHold": {
      const options = controller.library.filter(id => typeMatches(defOf(game, game.cards[id]), effect.what));
      ctx.held = null;
      addLog(game, `${controller.name} durchsucht die Bibliothek (${name}).`);
      if (options.length === 0) return false;
      return openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `Wähle eine passende Karte aus deiner Bibliothek (${name}).`, options, min: 0, max: 1, step: { type: "searchHold" }, queue: rest, ctx });
    }
    case "heldToField": {
      if (!ctx.held || !controller.library.includes(ctx.held) || !evalCondition(game, ctx, effect.cond)) return false;
      return openChoice(game, {
        userId: ctx.controller,
        kind: "yesno",
        prompt: `${name}: ${nameOf(game, ctx.held)} getappt aufs Schlachtfeld legen? (Nein = auf die Hand)`,
        options: ["yes", "no"],
        labels: { yes: "Aufs Schlachtfeld", no: "Auf die Hand" },
        min: 1,
        max: 1,
        step: { type: "heldToField", tapped: effect.tapped },
        queue: rest,
        ctx
      });
    }
    case "heldToHand": {
      const id = ctx.held;
      if (!id || !controller.library.includes(id)) return false;
      controller.library.splice(controller.library.indexOf(id), 1);
      controller.hand.push(id);
      addLog(game, `${controller.name} zeigt ${nameOf(game, id)} und nimmt die Karte auf die Hand (${name}).`);
      return false;
    }
    case "playExiledUntilNext": {
      if ((ctx.lastExiled ?? []).length === 0) return false;
      for (const card of Object.values(game.cards)) {
        if (card.playWith !== ctx.source || !ctx.source) continue;
        delete card.playWith;
        card.playUntil = undefined;
        card.playBy = undefined;
      }
      for (const id of ctx.lastExiled) {
        const card = game.cards[id];
        if (!card) continue;
        card.playUntil = Number.MAX_SAFE_INTEGER;
        card.playBy = ctx.controller;
        card.playWith = ctx.source;
        addLog(game, `${controller.name} darf ${nameOf(game, id)} spielen, bis ${name} die nächste Karte ins Exil schickt.`);
      }
      return false;
    }
    case "mayPayLife": {
      ctx.didMay = false;
      if (controller.life < effect.n) return false;
      return runEffect(game, { type: "may", effects: [{ type: "life", who: { k: "you" }, n: -effect.n }] }, ctx, rest);
    }
    case "foughtDiesDraw": {
      for (const id of ctx.fought ?? []) {
        const card = game.cards[id];
        if (card && onBattlefield(game, id)) card.tempTriggers = [...(card.tempTriggers ?? []), { event: "dies", forPlayer: ctx.controller, text: `${name}: zieht eine Karte`, effects: [{ type: "draw", who: { k: "you" }, n: 1 }], specs: [], unparsed: [], summary: "Du ziehst eine Karte." }];
      }
      return false;
    }
    case "enterBonus":
      return false; // wird beim Legen aus der Hand berücksichtigt (siehe handToField)
    case "handOrGyToField": {
      const options = [...controller.hand, ...controller.graveyard].filter(id => typeMatches(defOf(game, game.cards[id]), effect.what));
      if (options.length === 0) return false;
      return openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${name}: Welche Karte aus Hand oder Friedhof kommt aufs Schlachtfeld?`, options, min: 0, max: 1, step: { type: "handOrGyToField" }, queue: rest, ctx });
    }
    case "ownerDrawShuffle": {
      if (!targetCard || !onBattlefield(game, targetCard.id)) return false;
      const ownerId = targetCard.origOwner ?? targetCard.owner;
      addLog(game, `${game.players[ownerId].name} zieht ${drawCards(game, ownerId, effect.n)} Karten und mischt ${nameOf(game, targetCard.id)} in die Bibliothek (${name}).`);
      leaveTo(game, targetCard, "library");
      shuffle(game.players[ownerId].library);
      return false;
    }
    case "attackTaxTurn":
      controller.attackTaxTurn = effect.n;
      addLog(game, `Bis zum nächsten Zug von ${controller.name} kostet jeder Angreifer gegen diesen Spieler {${effect.n}} (${name}).`);
      return false;
    case "digEachRest": {
      const left = shuffle((ctx.dug ?? []).filter(id => game.seats.some(seat => game.players[seat].library.includes(id) || game.players[seat].exile.includes(id))));
      for (const id of left) {
        pullCard(game, id);
        game.players[game.cards[id].origOwner ?? game.cards[id].owner].library.unshift(id);
      }
      ctx.dug = [];
      return false;
    }
    case "assimilate": {
      let ids;
      if (effect.t !== undefined) ids = [ctx.targets[effect.t]].filter(Boolean);
      else if (effect.ids) ids = effect.ids;
      else {
        const pool = effect.from === "exiledWith" ? game.seats.flatMap(id => game.players[id].exile).filter(id => game.cards[id].exiledWith === ctx.source && defOf(game, game.cards[id]).types.creature) : ctx.dugHits ?? [];
        if (pool.length > 1) {
          return openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${name}: Welche Kreaturenkarte wird assimiliert?`, options: pool, min: 1, max: 1, step: { type: "prepend", make: "assimilate" }, queue: rest, ctx });
        }
        ids = pool;
      }
      for (const id of ids) {
        const wasOnField = onBattlefield(game, id);
        const done = assimilate(game, id, ctx);
        if (!done) continue;
        addLog(game, `${done.label} wird assimiliert und kämpft als Borg für ${controller.name} (${name}).`);
        if (!wasOnField) enterBattlefield(game, done.card);
        fireCountersPut(game, done.card, "+1/+1");
      }
      return false;
    }
    case "returnAssimilated": {
      // „Exile the Borg assimilated with ~, then return it to the battlefield under its owner's control“
      const borgs = Object.values(game.cards).filter(card => card.assimilated && card.assimilatedBy === ctx.source && onBattlefield(game, card.id));
      for (const card of borgs) {
        const isToken = card.token;
        leaveTo(game, card, "exile");
        if (isToken || !pullCard(game, card.id)) continue;
        game.players[card.owner].battlefield.push(card.id);
        enterBattlefield(game, card);
        addLog(game, `${nameOf(game, card.id)} kehrt unter der Kontrolle von ${game.players[card.owner].name} zurück (${name}).`);
      }
      return false;
    }
    case "giveCounters": {
      // Marker eines verlassenen Permanents („put those counters on …“, „put ~'s counters on that creature“)
      const counters = effect.from === "subject" ? ctx.subjectCounters : effect.from === "it" && ctx.subjectCounters ? ctx.subjectCounters : sourceCard && !onBattlefield(game, sourceCard.id) ? sourceCard.lastCounters : sourceCard?.counters;
      if (targetCard && onBattlefield(game, targetCard.id)) {
        placeCounters(game, targetCard, counters);
        addLog(game, `${nameOf(game, targetCard.id)} erhält die Marker (${name}).`);
      }
      return false;
    }
    case "giveEquipment": {
      const gear = (sourceCard?.lastAttachments ?? []).filter(id => game.cards[id] && onBattlefield(game, id) && game.cards[id].owner === ctx.controller && hasSubtype(defOf(game, game.cards[id]), "equipment"));
      if (!targetCard || !onBattlefield(game, targetCard.id) || gear.length === 0) return false;
      if (gear.length > 1 && !effect.id) {
        return openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${name}: Welche Ausrüstung wird an ${nameOf(game, targetCard.id)} angelegt?`, options: gear, min: 1, max: 1, step: { type: "prepend", make: "giveEquipment", t: effect.t }, queue: rest, ctx });
      }
      const id = effect.id ?? gear[0];
      game.cards[id].attachedTo = targetCard.id;
      addLog(game, `${nameOf(game, id)} wird an ${nameOf(game, targetCard.id)} angelegt (${name}).`);
      return false;
    }
    case "shuffleSelf": {
      if (!sourceCard || sourceCard.token) return false;
      const owner = game.players[sourceCard.origOwner ?? sourceCard.owner];
      if (onBattlefield(game, sourceCard.id)) leaveTo(game, sourceCard, "library");
      else {
        if (!owner.graveyard.includes(sourceCard.id)) return false; // inzwischen woanders
        pullCard(game, sourceCard.id);
        owner.library.push(sourceCard.id);
      }
      shuffle(owner.library);
      addLog(game, `${nameOf(game, sourceCard.id)} wird in die Bibliothek gemischt.`);
      return false;
    }
    case "spreadCounters": {
      // „move any number of +1/+1 counters from ~ onto other creatures“: Kreatur, dann Anzahl, beliebig oft
      const have = sourceCard && onBattlefield(game, sourceCard.id) ? sourceCard.counters[effect.kind] ?? 0 : 0;
      const options = have > 0 ? game.seats.flatMap(id => game.players[id].battlefield).filter(id => id !== sourceCard.id && defOf(game, game.cards[id]).types.creature) : [];
      if (options.length === 0) return false;
      return openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${name}: Auf welche Kreatur sollen Marker wandern? (${have} übrig, keine Auswahl = fertig)`, options, min: 0, max: 1, step: { type: "spreadTo", kind: effect.kind }, queue: rest, ctx });
    }
    case "exileSameNameTokens": {
      const original = ctx.snap?.[ctx.targets[effect.t]];
      const target = game.cards[ctx.targets[effect.t]];
      const nameToMatch = target ? defOf(game, target).name : original?.name;
      const holderId = original?.controller ?? target?.origOwner ?? target?.owner;
      if (!nameToMatch || !holderId) return false;
      for (const id of [...game.players[holderId].battlefield]) {
        const card = game.cards[id];
        if (card?.token && defOf(game, card).name === nameToMatch) leaveTo(game, card, "exile");
      }
      return false;
    }
    case "gyPermit": {
      const card = targetCard;
      if (card && controller.graveyard.includes(card.id)) {
        card.gyPermit = { by: ctx.controller, turn: game.turn.number, exileAfter: Boolean(effect.exileAfter) };
        ctx.lastPermit = card.id;
        addLog(game, `${controller.name} darf ${nameOf(game, card.id)} in diesem Zug aus dem Friedhof wirken (${name}).`);
      }
      return false;
    }
    case "discardUnlessArtifact": {
      if (controller.hand.length === 0) return false;
      return openChoice(game, {
        userId: ctx.controller,
        kind: "cards",
        prompt: `Wirf zwei Karten ab – oder eine Artefaktkarte (${name}).`,
        options: [...controller.hand],
        min: 1,
        max: Math.min(2, controller.hand.length),
        step: { type: "discardUnlessArtifact" },
        queue: rest,
        ctx
      });
    }
    case "chooseEach": {
      ctx.chosenIds = [];
      const players = playersOf(game, effect.who, ctx);
      return runSequence(game, players.map(player => ({ type: "chooseOneFor", player, byPlayer: effect.byPlayer, spec: effect.spec, greatest: effect.greatest })), ctx, rest);
    }
    case "chooseOneFor": {
      // keine Zielwahl (Hexproof schützt nicht): passende Permanents dieses Spielers
      let options = game.players[effect.player].battlefield.filter(id => {
        const card = game.cards[id];
        const types = defOf(game, card).types;
        const kind = effect.spec.kind === "myCreature" ? "creature" : effect.spec.kind;
        if (kind !== "permanent" && !(kind === "artifactOrEnchantment" ? types.artifact || types.enchantment : types[kind]) && !(effect.spec.anyTypes && effect.spec.anyTypes.some(type => types[type]))) return false;
        return passesSpecFilter(game, id, { ...effect.spec, ctrl: undefined }, ctx.controller, { id: ctx.source });
      });
      if (effect.greatest && options.length > 0) {
        const value = id => (effect.greatest === "mv" ? defOf(game, game.cards[id]).manaValue ?? 0 : powerOf(game, game.cards[id]));
        const best = Math.max(...options.map(value));
        options = options.filter(id => value(id) === best);
      }
      if (options.length === 0) return false;
      if (options.length === 1) {
        ctx.chosenIds = [...(ctx.chosenIds ?? []), options[0]];
        return false;
      }
      return openChoice(game, {
        userId: effect.byPlayer ? effect.player : ctx.controller,
        kind: "cards",
        prompt: `${name}: Wähle ${effect.byPlayer ? "eine deiner" : `eine Karte von ${game.players[effect.player].name} aus den`} passenden Karten.`,
        options,
        min: 1,
        max: 1,
        step: { type: "chooseOneFor" },
        queue: rest,
        ctx
      });
    }
    case "chosenAct": {
      for (const id of ctx.chosenIds ?? []) {
        const card = game.cards[id];
        if (!card || !onBattlefield(game, id)) continue;
        if (effect.act === "bounce") leaveTo(game, card, "hand");
        else destroyCard(game, card);
      }
      return false;
    }
    case "handSwap": {
      // „Each player discards their hand, then draws that many cards“
      const swaps = playersOf(game, effect.who, ctx).map(id => [id, [...game.players[id].hand]]);
      for (const [id, cards] of swaps) {
        const player = game.players[id];
        player.hand = [];
        if (effect.how === "discard") player.graveyard.push(...cards);
        else if (effect.how === "exile") player.exile.push(...cards);
        else if (effect.how === "bottom") player.library.unshift(...cards);
        else {
          player.library.push(...cards);
          shuffle(player.library);
        }
        if (effect.how === "exile") {
          for (const card of cards) game.cards[card].exiledWith = ctx.source;
          ctx.exiledCards = [...(ctx.exiledCards ?? []), ...cards];
          ctx.lastExiled = [...ctx.exiledCards];
        }
        addLog(game, `${player.name} ${{ discard: "wirft die ganze Hand ab", exile: "schickt die ganze Hand ins Exil", bottom: "legt die ganze Hand unter die Bibliothek", shuffle: "mischt die ganze Hand in die Bibliothek" }[effect.how]} (${cards.length}, ${name}).`);
        if (effect.how === "discard") {
          ctx.discarded = (ctx.discarded ?? 0) + cards.length;
          ctx.discardedIds = [...(ctx.discardedIds ?? []), ...cards];
          fireDiscards(game, cards, ctx.controller);
        }
      }
      for (const [id, cards] of swaps) drawCards(game, id, Math.max(0, cards.length + (effect.plus ?? 0)));
      return false;
    }
    case "discardDraw": {
      // „discards up to two cards, then draws that many cards“ – ein Spieler nach dem anderen
      const [id, ...others] = effect.players ?? playersOf(game, effect.who, ctx);
      if (!id) return false;
      const hand = game.players[id].hand;
      const next = [{ type: "discardDrawn", player: id, base: ctx.discarded ?? 0, plus: effect.plus ?? 0 }, ...(others.length ? [{ ...effect, players: others }] : [])];
      if (hand.length === 0) return runSequence(game, next, ctx, rest);
      return openChoice(game, {
        userId: id,
        kind: "cards",
        prompt: `Wirf ${effect.max ? `bis zu ${effect.max}` : "beliebig viele"} Karten ab und zieh ebenso viele (${name}).`,
        options: [...hand],
        min: 0,
        max: Math.min(hand.length, effect.max ?? hand.length),
        step: { type: "discard" },
        queue: [...next, ...rest],
        ctx
      });
    }
    case "discardDrawn":
      drawCards(game, effect.player, (ctx.discarded ?? 0) - effect.base + effect.plus);
      return false;
    case "discardAny": {
      if (controller.hand.length === 0) return false;
      return openChoice(game, {
        userId: ctx.controller,
        kind: "cards",
        prompt: `Wirf beliebig viele Karten ab (${name}).`,
        options: [...controller.hand],
        min: 0,
        max: controller.hand.length,
        step: { type: "discard" },
        queue: rest,
        ctx
      });
    }
    case "otherwise":
      // „Otherwise, …“: nur wenn die vorige Bedingung nicht erfüllt war
      if (ctx.lastIfMet !== false) return false;
      return runSequence(game, effect.effects, ctx, rest);
    case "winGame":
      for (const id of alive(game)) if (id !== ctx.controller && !cantLose(game, id, MECH)) eliminate(game, id, `${controller.name} gewinnt durch ${name}.`, Date.now());
      return false;
    case "gainControlAll": {
      const from = effect.ofSubject ? ctx.subject : null;
      const player = from ? game.players[from] : null;
      if (!player || from === ctx.controller) return false;
      for (const id of [...player.battlefield]) {
        const card = game.cards[id];
        if (!typeMatches(defOf(game, card), effect.what)) continue;
        player.battlefield.splice(player.battlefield.indexOf(id), 1);
        controller.battlefield.push(id);
        card.origOwner = card.origOwner ?? card.owner;
        card.owner = ctx.controller;
        card.sinceSeq = tick(game);
      }
      addLog(game, `${controller.name} übernimmt alle passenden Permanents von ${player.name} (${name}).`);
      return false;
    }
    case "ifCond": {
      const met = evalCondition(game, ctx, effect.cond);
      // „If it was a creature card, …. If it was a land card, …. Otherwise, …“: „sonst“ heißt keins von allen
      ctx.lastIfMet = met || (effect.cond.what === "itWas" && ctx.wasMet === true);
      if (effect.cond.what === "itWas") ctx.wasMet = ctx.lastIfMet;
      if (!met) return false;
      for (let i = 0; i < effect.effects.length; i += 1) if (runEffect(game, effect.effects[i], ctx, [...effect.effects.slice(i + 1), ...rest])) return true;
      return false;
    }
    case "returnExiledEnd": {
      for (const id of ctx.lastExiled ?? []) game.delayedReturns = [...(game.delayedReturns ?? []), id];
      return false;
    }
    case "exileTop": {
      const ids = [];
      for (let i = 0; i < effect.n && controller.library.length > 0; i += 1) {
        const id = controller.library.pop();
        controller.exile.push(id);
        ids.push(id);
      }
      ctx.lastExiled = ids;
      addLog(game, `${controller.name} legt ${ids.map(id => nameOf(game, id)).join(", ") || "nichts"} aus der Bibliothek ins Exil (${name}).`);
      return false;
    }
    case "playExiled": {
      const until = game.turn.number + (effect.next ? Math.max(1, alive(game).length) : 0);
      for (const id of ctx.lastExiled ?? []) {
        const card = game.cards[id];
        if (!card || (effect.castOnly && defOf(game, card).types.land)) continue;
        if (card.owner !== ctx.controller) lendCard(game, id, ctx.controller, "exile"); // Karte eines anderen Spielers (Ragavan)
        card.playUntil = until;
        card.playBy = ctx.controller;
      }
      if ((ctx.lastExiled ?? []).length > 0) addLog(game, `${controller.name} darf ${(ctx.lastExiled ?? []).map(id => nameOf(game, id)).join(", ")} ${effect.next ? "bis zum Ende des nächsten Zuges" : "in diesem Zug"} aus dem Exil spielen (${name}).`);
      return false;
    }
    case "grantLast": {
      for (const id of effect.many && ctx.lastGroup?.length ? ctx.lastGroup : itCards(game, ctx)) if (game.cards[id] && onBattlefield(game, id)) game.cards[id].tk = [...(game.cards[id].tk ?? []), ...effect.kws];
      return false;
    }
    case "delayedLast": {
      for (const id of effect.t !== undefined ? [ctx.targets[effect.t]] : effect.many && ctx.lastGroup?.length ? ctx.lastGroup : lastCards(ctx)) {
        const card = game.cards[id];
        if (!card || !onBattlefield(game, id)) continue;
        if (effect.mine) card.endFor = ctx.controller;
        else delete card.endFor;
        if (effect.what === "sacrifice") card.sacEnd = true;
        else if (effect.what === "bottom") card.bottomEnd = true;
        else card.exileEnd = true;
      }
      return false;
    }
    case "delayedSelf":
      if (sourceCard && onBattlefield(game, sourceCard.id)) sourceCard.handEnd = true;
      return false;
    case "keepGrant":
      if (sourceCard && onBattlefield(game, sourceCard.id)) sourceCard.keepKws = [...(sourceCard.keepKws ?? []), ...effect.kws];
      return false;
    case "withCard": {
      // Wirkung auf die verzauberte/ausgerüstete Karte: sie wird als zusätzliches Ziel eingesetzt
      const hostId = effect.who === "subject" ? ctx.subjectCard : effect.who === "self" ? sourceCard?.id : sourceCard?.attachedTo ?? ctx.hostWas;
      if (!hostId || !onBattlefield(game, hostId)) return false;
      if (effect.who === undefined) ctx.hostIt = hostId; // „untap equipped creature, then put a counter on it“
      const at = ctx.targets?.length ?? 0;
      ctx.targets = [...(ctx.targets ?? []), hostId];
      ctx.snap = { ...(ctx.snap ?? {}), ...snapshotTargets(game, [hostId]) };
      const shift = value => (Array.isArray(value) ? value.map(shift) : isObject(value) ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === "t" && item === 0 ? at : shift(item)])) : value);
      return runSequence(game, shift(effect.effects), ctx, rest);
    }
    case "flank": {
      const blocker = game.cards[ctx.subjectCard];
      if (!blocker || !onBattlefield(game, blocker.id) || hasKeyword(game, blocker, "flanking")) return false;
      blocker.tp = (blocker.tp ?? 0) - 1;
      blocker.tt = (blocker.tt ?? 0) - 1;
      addLog(game, `${nameOf(game, blocker.id)} erhält -1/-1 bis zum Zugende (Flanking).`);
      return false;
    }
    case "rampage": {
      const extra = (game.combat?.blocks.filter(block => block.attacker === ctx.source).length ?? 0) - 1;
      return extra > 0 ? runEffect(game, { type: "pump", self: true, p: effect.n * extra, th: effect.n * extra }, ctx, rest) : false;
    }
    case "renown":
      if (!sourceCard || !onBattlefield(game, sourceCard.id) || sourceCard.renowned) return false;
      sourceCard.renowned = true;
      placeCounters(game, sourceCard, { "+1/+1": effect.n });
      addLog(game, `${name} ist nun angesehen (Renown) und erhält ${effect.n}× +1/+1.`);
      return false;
    case "fadeTick": {
      if (!sourceCard || !onBattlefield(game, sourceCard.id)) return false;
      const left = sourceCard.counters[effect.kind] ?? 0;
      if (left > 0) {
        sourceCard.counters[effect.kind] = left - 1;
        if (left === 1) delete sourceCard.counters[effect.kind];
        addLog(game, `${name}: noch ${left - 1} Marker.`);
        // Vanishing opfert mit dem letzten Marker, Fading erst, wenn keiner mehr entfernt werden kann
        if (effect.kind === "fade" || left > 1) return false;
      } else if (effect.kind === "time") return false;
      return runEffect(game, { type: "sacrificeSelf" }, ctx, rest);
    }
    case "echo":
      if (!sourceCard || !onBattlefield(game, sourceCard.id) || sourceCard.echoPaid) return false;
      sourceCard.echoPaid = true;
      return runEffect(game, { type: "payGate", cost: effect.cost, payer: { k: "you" }, effects: [{ type: "sacrificeSelf" }] }, ctx, rest);
    case "cumulative": {
      if (!sourceCard || !onBattlefield(game, sourceCard.id)) return false;
      placeCounters(game, sourceCard, { age: 1 });
      return runEffect(game, { type: "payGate", cost: effect.cost.repeat(sourceCard.counters.age ?? 1), payer: { k: "you" }, effects: [{ type: "sacrificeSelf" }] }, ctx, rest);
    }
    case "groupAct": {
      const ids = validTargets(game, effect.spec, ctx.controller, { colors: [], id: ctx.source }, { counting: true });
      for (const id of ids) {
        const card = game.cards[id];
        if (!card || !onBattlefield(game, id)) continue;
        if (effect.act === "shield") {
          const holder = game.players[id] ?? game.cards[id];
          holder.shield = (holder.shield ?? 0) + n;
          addLog(game, `Die nächsten ${n} Schaden an ${game.players[id]?.name ?? nameOf(game, id)} werden in diesem Zug verhindert (${name}).`);
        } else if (effect.act === "damage") dealDamage(game, sourceCard, id, effect.n);
        else if (effect.act === "destroy") {
          const holder = card.owner;
          destroyCard(game, card);
          if (!onBattlefield(game, id) && !card.token) ctx.destroyedNontoken = (ctx.destroyedNontoken ?? 0) + 1;
          if (!onBattlefield(game, id)) noteDestroyed(ctx, card, holder, true); // „for each permanent destroyed this way“
        }
        else if (effect.act === "bounce") {
          addLog(game, `${nameOf(game, id)} kommt auf die Hand zurück (${name}).`);
          leaveTo(game, card, "hand");
        } else {
          addLog(game, `${nameOf(game, id)} wird ins Exil geschickt (${name}).`);
          leaveTo(game, card, "exile");
        }
      }
      return false;
    }
    case "exileIfDies": {
      const cards = effect.t !== undefined ? [game.cards[ctx.targets[effect.t]]] : Object.values(game.cards).filter(card => card.hitTurn === game.turn.number && card.hitBy === ctx.source);
      for (const card of cards) if (card && onBattlefield(game, card.id)) card.exileTurn = game.turn.number;
      return false;
    }
    case "amass": {
      const armies = () => controller.battlefield.filter(id => defOf(game, game.cards[id]).types.creature && hasSubtype(defOf(game, game.cards[id]), "army") && !defOf(game, game.cards[id]).rules?.changeling);
      // Ohne Armee entsteht ein 0/0-Spielstein; die Marker folgen sofort, also vor der Prüfung auf Widerstandskraft 0
      if (armies().length === 0) createToken(game, ctx.controller, { name: `${effect.subtype} Army`, power: 0, toughness: 0 });
      for (const id of armies()) {
        const def = game.xdefs[game.cards[id].def];
        if (def && !hasSubtype(def, effect.subtype)) def.typeLine = `${def.typeLine} ${effect.subtype}`;
      }
      return effect.n > 0 ? pickForCounters(game, ctx, rest, armies(), effect.n, `${name}: Welche Armee erhält ${effect.n} +1/+1-Marker?`) : false;
    }
    case "bolster": {
      const mine = controller.battlefield.filter(id => defOf(game, game.cards[id]).types.creature);
      const least = Math.min(...mine.map(id => toughnessOf(game, game.cards[id])));
      return pickForCounters(game, ctx, rest, mine.filter(id => toughnessOf(game, game.cards[id]) === least), effect.n, `${name}: Welche Kreatur erhält ${effect.n} +1/+1-Marker?`);
    }
    case "populate": {
      const options = controller.battlefield.filter(id => game.cards[id].token && defOf(game, game.cards[id]).types.creature);
      if (options.length === 0) return false;
      return openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${name}: Welchen Kreaturen-Spielstein kopierst du (Populate)?`, options, min: 1, max: 1, step: { type: "populate" }, queue: rest, ctx });
    }
    case "conniveOf": {
      const id = effect.self ? ctx.source : effect.t !== undefined ? ctx.targets[effect.t] : lastCards(ctx)[0] ?? ctx.source;
      const card = game.cards[id];
      return card && onBattlefield(game, id) && card.owner === ctx.controller ? runEffect(game, { type: "connive", id }, ctx, rest) : false;
    }
    case "switchPT": {
      const card = effect.self ? sourceCard : targetCard;
      if (card && onBattlefield(game, card.id)) {
        card.switched = !card.switched;
        addLog(game, `${nameOf(game, card.id)}: Stärke und Widerstandskraft werden vertauscht (${name}).`);
      }
      return false;
    }
    case "gyShuffle":
      for (const id of playersOf(game, effect.who, ctx)) {
        const player = game.players[id];
        player.library.push(...player.graveyard);
        player.graveyard = [];
        shuffle(player.library);
        addLog(game, `${player.name} mischt den Friedhof in die Bibliothek (${name}).`);
      }
      return false;
    case "selfGrant":
      if (sourceCard && onBattlefield(game, sourceCard.id)) sourceCard.tk = [...(sourceCard.tk ?? []), ...effect.kws];
      return false;
    case "onceTurn":
      return false;
    case "jobSelect": {
      const hero = effect.token === "Rebel"
        ? createToken(game, ctx.controller, { name: "Rebel", power: 2, toughness: 2, typeLine: "Token Creature — Phyrexian Rebel" })
        : createToken(game, ctx.controller, { name: "Hero", power: 1, toughness: 1, typeLine: "Token Creature — Hero" });
      if (hero && sourceCard && onBattlefield(game, sourceCard.id)) {
        sourceCard.attachedTo = hero;
        addLog(game, `${nameOf(game, sourceCard.id)} hängt sich an einen Hero-Spielstein (${name}).`);
      }
      return false;
    }
    case "hideaway": {
      const n = Math.min(effect.n, controller.library.length);
      if (n === 0 || !sourceCard) return false;
      const top = controller.library.slice(-n);
      return openChoice(game, {
        userId: ctx.controller,
        kind: "cards",
        prompt: `${name}: Wähle eine der obersten ${n} Karten, die verdeckt ins Exil kommt (der Rest geht unten in die Bibliothek).`,
        options: top,
        min: 1,
        max: 1,
        step: { type: "hideaway", source: sourceCard.id, top },
        queue: rest,
        ctx
      });
    }
    case "playHidden": {
      if (!sourceCard?.hidden || !game.cards[sourceCard.hidden]) {
        addLog(game, `${name}: Es gibt keine versteckte Karte.`);
        return false;
      }
      const cond = effect.cond;
      const met =
        !cond ||
        (cond.kind === "totalPower" && controller.battlefield.reduce((sum, id) => sum + (defOf(game, game.cards[id]).types.creature ? Math.max(0, powerOf(game, game.cards[id])) : 0), 0) >= cond.n) ||
        (cond.kind === "creaturePower" && controller.battlefield.some(id => defOf(game, game.cards[id]).types.creature && powerOf(game, game.cards[id]) >= cond.n)) ||
        (cond.kind === "oppDamage" && game.seats.some(id => id !== ctx.controller && game.players[id].dmgTurn === game.turn.number && game.players[id].dmgTaken >= cond.n)) ||
        (cond.kind === "attacked" && (game.turn.attackedWith ?? 0) >= cond.n);
      if (!met) {
        addLog(game, `${name}: Die Bedingung ist nicht erfüllt.`);
        return false;
      }
      const hidden = game.cards[sourceCard.hidden];
      const hiddenDef = defOf(game, hidden);
      if (hiddenDef.types.instant || hiddenDef.types.sorcery) {
        addLog(game, `${name}: ${hiddenDef.name} ist ein Spontan-/Hexereizauber – bitte von Hand wirken (die Karte bleibt im Exil).`);
        hidden.faceDown = false;
        sourceCard.hidden = null;
        game.manual = { userId: ctx.controller, text: `${hiddenDef.name} ohne Manakosten wirken (liegt im Exil).`, source: name, hints: [], cardId: hidden.id, imageUri: hiddenDef.imageUri ?? null };
        return false;
      }
      controller.exile.splice(controller.exile.indexOf(hidden.id), 1);
      hidden.faceDown = false;
      sourceCard.hidden = null;
      controller.battlefield.push(hidden.id);
      enterBattlefield(game, hidden);
      addLog(game, `${controller.name} spielt ${hiddenDef.name} kostenlos (${name}).`);
      return false;
    }
    case "gyReturnAll": {
      const holders = effect.allGraveyards ? game.seats.map(id => game.players[id]) : [controller];
      for (const holder of holders) for (const id of [...holder.graveyard]) {
        const card = game.cards[id];
        if (!card || (effect.filter ? !cardFilterOk(defOf(game, card), effect.filter) : !typeMatches(defOf(game, card), effect.what))) continue;
        if (effect.exceptSacrificed && id === ctx.sacrificed) continue;
        holder.graveyard.splice(holder.graveyard.indexOf(id), 1);
        controller.battlefield.push(id);
        if (card.owner !== ctx.controller) {
          card.origOwner = card.origOwner ?? card.owner;
          card.owner = ctx.controller;
        }
        enterBattlefield(game, card);
        if (effect.tapped) card.tapped = true;
      }
      addLog(game, `${controller.name} legt alle passenden Karten aus dem Friedhof aufs Schlachtfeld (${name}).`);
      return false;
    }
    case "handToField": {
      const options = controller.hand.filter(id => typeMatches(defOf(game, game.cards[id]), effect.what) && !(effect.mvMax !== undefined && (defOf(game, game.cards[id]).manaValue ?? 0) > effect.mvMax));
      if (options.length === 0) return false;
      return openChoice(game, {
        userId: ctx.controller,
        kind: "cards",
        prompt: `Wähle ${effect.what === "land" ? "ein Land" : "eine Karte"} aus deiner Hand, die aufs Schlachtfeld kommt (${name}).`,
        options,
        min: 1,
        max: Math.min(effect.count ?? 1, options.length),
        ...(effect.count ? { min: 0 } : {}),
        step: { type: "handField", tapped: effect.tapped, bonus: rest.some(item => item.type === "enterBonus") ? evalQuantity(game, ctx, rest.find(item => item.type === "enterBonus").q) : 0 },
        queue: rest,
        ctx
      });
    }
    case "gyReturn": {
      const options = controller.graveyard.filter(id => typeMatches(defOf(game, game.cards[id]), effect.what));
      if (options.length === 0) return false;
      return openChoice(game, {
        userId: ctx.controller,
        kind: "cards",
        prompt: `Wähle eine Karte aus deinem Friedhof (${name}).`,
        options,
        min: 1,
        max: 1,
        step: { type: "gyReturn", to: effect.to, counters: rest.find(item => item.type === "reanimateCounters")?.n ?? 0 },
        queue: rest,
        ctx
      });
    }
    case "mana":
      for (const color of effect.symbols) controller.pool[color] += 1;
      ctx.madeMana = effect.symbols[0];
      addLog(game, `${controller.name} erhält ${effect.symbols.join("")} (${name}).`);
      return false;
    case "exileSelf":
      if (sourceCard && onBattlefield(game, sourceCard.id)) {
        addLog(game, `${nameOf(game, sourceCard.id)} wird exiliert.`);
        leaveTo(game, sourceCard, "exile");
        ctx.lastExiled = [sourceCard.id];
      } else if (sourceCard && !ctx.isCopy && (defOf(game, sourceCard).types.instant || defOf(game, sourceCard).types.sorcery) && !game.stack.some(item => item.cardId === sourceCard.id)) {
        // „Exile ~.“ am Ende eines Zaubers: statt in den Friedhof (nach einer Auswahl liegt er schon dort)
        const home = game.players[sourceCard.origOwner ?? sourceCard.owner];
        const at = home.graveyard.indexOf(sourceCard.id);
        if (at !== -1) home.graveyard.splice(at, 1);
        else if (ZONES.some(zone => home[zone].includes(sourceCard.id))) return false;
        home.exile.push(sourceCard.id);
        addLog(game, `${nameOf(game, sourceCard.id)} wird exiliert.`);
      }
      return false;
    case "untapSelf":
      ctx.lastControlled = ctx.source; // „Untap ~ and put a +1/+1 counter on it“
      untapCard(game, sourceCard);
      return false;
    case "sacrificeSelf":
      if (sourceCard && onBattlefield(game, sourceCard.id)) {
        addLog(game, `${controller.name} opfert ${nameOf(game, sourceCard.id)}.`);
        noteSacrifice(game, sourceCard);
        toGraveyard(game, sourceCard);
      }
      return false;
    case "energy":
      controller.energy += playerCounters(game, ctx.controller, ctx.controller, effect.n);
      if (effect.n > 0) emit(game, "w:energy", { player: ctx.controller, amount: effect.n });
      addLog(game, `${controller.name} erhält ${effect.n} Energie (${name}).`);
      return false;
    case "monstrosity":
      if (sourceCard && !sourceCard.monstrous) {
        sourceCard.monstrous = true;
        sourceCard.counters["+1/+1"] = (sourceCard.counters["+1/+1"] ?? 0) + counterAmount(game, sourceCard, "+1/+1", effect.n);
        sourceCard.counterTurn = game.turn.number;
        addLog(game, `${nameOf(game, sourceCard.id)} wird monströs (${effect.n} +1/+1-Marker).`);
        const before = game.triggerQueue.length;
        emit(game, "w:monstrous", { card: sourceCard, player: ctx.controller });
        for (const item of game.triggerQueue.slice(before)) item.x = effect.n;
      }
      return false;
    case "proliferateTimes": {
      const times = effect.n === "X" ? 0 : effect.n;
      return runSequence(game, Array.from({ length: Math.max(0, times) }, () => ({ type: "proliferate" })), ctx, rest);
    }
    case "proliferate": {
      // vereinfacht und automatisch: eigene Marker (außer −1/−1) und gegnerische schädliche Marker (−1/−1, Gift) werden erhöht
      let count = 0;
      for (const userId of game.seats) {
        for (const id of game.players[userId].battlefield) {
          const c = game.cards[id];
          for (const kind of Object.keys(c.counters)) {
            const mine = c.owner === ctx.controller;
            const harmful = kind === "-1/-1";
            if ((mine && !harmful) || (!mine && harmful)) {
              c.counters[kind] += 1;
              count += 1;
            }
          }
        }
        if (userId !== ctx.controller && game.players[userId].poison > 0) {
          game.players[userId].poison += playerCounters(game, ctx.controller, userId, 1);
          count += 1;
        }
      }
      addLog(game, `${controller.name} verbreitet Marker (${count}×, ${name}).`);
      emit(game, "w:proliferate", { player: ctx.controller });
      return false;
    }
    case "undying": {
      const card = sourceCard;
      if (!card) return false;
      const owner = game.players[card.origOwner ?? card.owner];
      if (!owner.graveyard.includes(card.id) || (card.lastCounters?.[effect.kind] ?? 0) > 0) return false;
      owner.graveyard.splice(owner.graveyard.indexOf(card.id), 1);
      owner.battlefield.push(card.id);
      card.owner = owner === game.players[card.owner] ? card.owner : card.origOwner ?? card.owner;
      enterBattlefield(game, card);
      card.counters[effect.kind] = (card.counters[effect.kind] ?? 0) + 1;
      addLog(game, `${nameOf(game, card.id)} kehrt mit einem ${effect.kind}-Marker zurück (${effect.kind === "+1/+1" ? "Undying" : "Persist"}).`);
      return false;
    }
    case "melee": {
      if (!sourceCard || !game.combat) return false;
      const defenders = new Set(game.combat.attackers.filter(a => game.cards[a.id]?.owner === ctx.controller).map(a => attackTargetOwner(game, a.target)));
      sourceCard.tp = (sourceCard.tp ?? 0) + defenders.size;
      sourceCard.tt = (sourceCard.tt ?? 0) + defenders.size;
      addLog(game, `${nameOf(game, sourceCard.id)} erhält +${defenders.size}/+${defenders.size} (Melee).`);
      return false;
    }
    case "adapt": {
      if (!sourceCard || (sourceCard.counters["+1/+1"] ?? 0) > 0) return false;
      sourceCard.counters["+1/+1"] = counterAmount(game, sourceCard, "+1/+1", effect.n);
      sourceCard.counterTurn = game.turn.number;
      addLog(game, `${nameOf(game, sourceCard.id)} adaptiert: ${effect.n} +1/+1-Marker.`);
      return false;
    }
    case "monarch":
      addLog(game, `${controller.name} wird zum Monarchen.`);
      setMonarch(game, ctx.controller);
      return false;
    case "lookTop": {
      const n = Math.min(Math.max(0, effect.n === "X" ? effect.xValue ?? ctx.x ?? 0 : effect.n), controller.library.length);
      ctx.look = n > 0 ? controller.library.slice(-n) : [];
      addLog(game, `${controller.name} sieht sich die obersten ${n} Karten an (${name}).`);
      return false;
    }
    case "lookTake": {
      const options = (effect.from === "milled" || !ctx.look ? (ctx.milledIds ?? []).filter(id => controller.graveyard.includes(id)) : ctx.look).filter(id => effect.what === "card" || typeMatches(defOf(game, game.cards[id]), effect.what));
      if (options.length === 0) return false;
      return openChoice(game, {
        userId: ctx.controller,
        kind: "cards",
        prompt: `${name}: Wähle ${effect.count > 1 ? `bis zu ${effect.count} Karten` : "eine Karte"} (${String(effect.what) === "card" ? "beliebig" : String(effect.what).replace(/\|/g, " oder ")}) ${effect.to === "battlefield" ? "fürs Schlachtfeld" : "für deine Hand"}.`,
        options,
        min: effect.optional ? 0 : Math.min(effect.count, options.length),
        max: Math.min(effect.count, options.length),
        step: { type: "lookTake", to: effect.to },
        queue: rest,
        ctx
      });
    }
    case "lookRest": {
      const left = (ctx.look ?? []).filter(id => controller.library.includes(id));
      for (const id of left) controller.library.splice(controller.library.indexOf(id), 1);
      if (effect.to === "graveyard") {
        controller.graveyard.push(...left);
        addLog(game, `${controller.name} legt ${left.length} Karten auf den Friedhof (${name}).`);
      } else {
        shuffle(left);
        controller.library.unshift(...left);
        addLog(game, `${controller.name} legt ${left.length} Karten in zufälliger Reihenfolge unter die Bibliothek (${name}).`);
      }
      ctx.look = [];
      return false;
    }
    case "rearrange": {
      const n = Math.min(effect.n, controller.library.length);
      if (n <= 1) return false;
      const top = controller.library.slice(-n);
      return openChoice(game, {
        userId: ctx.controller,
        kind: "cards",
        prompt: `${name}: Lege die obersten ${n} Karten zurück – in der Reihenfolge, in der du sie anklickst (zuerst Gewählte kommen oben).`,
        options: top,
        min: n,
        max: n,
        step: { type: "rearrange" },
        queue: rest,
        ctx
      });
    }
    case "shuffleLib":
      shuffle(controller.library);
      addLog(game, `${controller.name} mischt die Bibliothek.`);
      return false;
    case "extraLandTurn":
      game.turn.extraLands = (game.turn.extraLands ?? 0) + 1;
      addLog(game, `${controller.name} darf in diesem Zug ein zusätzliches Land spielen (${name}).`);
      return false;
    case "ifXAtLeast": {
      if ((ctx.x ?? 0) < effect.n) return false;
      for (let i = 0; i < effect.effects.length; i += 1) if (runEffect(game, effect.effects[i], ctx, [...effect.effects.slice(i + 1), ...rest])) return true;
      return false;
    }
    case "manaChoice":
      return openChoice(game, {
        userId: ctx.controller,
        kind: "cards",
        prompt: `${name}: Wähle das Mana.`,
        options: effect.options.map((option, index) => `mana:${index}`),
        labels: Object.fromEntries(effect.options.map((option, index) => [`mana:${index}`, option.map(symbol => `{${symbol}}`).join("")])),
        min: 1,
        max: 1,
        step: { type: "manaChoice", options: effect.options },
        queue: rest,
        ctx
      });
    case "searchUntapIf":
      return false;
    case "chaosWarp": {
      const card = targetCard;
      if (!card || !onBattlefield(game, card.id)) return false;
      const ownerId = card.origOwner ?? card.owner;
      const owner = game.players[ownerId];
      const isToken = card.token;
      leaveTo(game, card, "library");
      if (!isToken) {
        owner.library.pop();
        owner.library.push(card.id);
      }
      shuffle(owner.library);
      const topId = owner.library.at(-1);
      addLog(game, `${owner.name} mischt ${nameOf(game, card.id)} in die Bibliothek und deckt ${topId ? nameOf(game, topId) : "nichts"} auf (${name}).`);
      if (topId && !defOf(game, game.cards[topId]).types.instant && !defOf(game, game.cards[topId]).types.sorcery) {
        owner.library.pop();
        owner.battlefield.push(topId);
        enterBattlefield(game, game.cards[topId]);
      }
      return false;
    }
    case "copyToken": {
      const base = sourceCard ? defOf(game, sourceCard) : null;
      if (!base) return false;
      const targets = effect.mode === "encore" ? alive(game).filter(id => id !== ctx.controller) : [ctx.controller];
      for (const opp of targets) {
        const id = createCopyToken(game, ctx.controller, base, effect.mode, opp);
        if (id) addLog(game, `${controller.name} erhält eine Spielstein-Kopie von ${base.name} (${name}).`);
      }
      return false;
    }
    case "moveCounter": {
      const from = game.cards[ctx.targets[effect.from]];
      const to = game.cards[ctx.targets[effect.to]];
      if (!from || !to || from.id === to.id || !onBattlefield(game, from.id) || !onBattlefield(game, to.id)) return false;
      const kinds = Object.keys(from.counters).filter(kind => from.counters[kind] > 0);
      if (kinds.length === 0) return false;
      const kind = kinds.includes("+1/+1") ? "+1/+1" : kinds[0];
      const amount = effect.all ? from.counters[kind] : 1;
      from.counters[kind] -= amount;
      if (from.counters[kind] <= 0) delete from.counters[kind];
      to.counters[kind] = Math.min(MAX_COUNTERS, (to.counters[kind] ?? 0) + amount);
      to.counterTurn = game.turn.number;
      addLog(game, `${amount}× ${kind} wandert von ${nameOf(game, from.id)} auf ${nameOf(game, to.id)} (${name}).`);
      fireGlobal(game, "countersPut", to);
      return false;
    }
    case "doubleKinds": {
      const card = game.cards[ctx.targets[effect.t]];
      if (card && onBattlefield(game, card.id)) {
        for (const kind of Object.keys(card.counters)) card.counters[kind] = Math.min(MAX_COUNTERS, card.counters[kind] * 2);
        addLog(game, `Die Marker auf ${nameOf(game, card.id)} werden verdoppelt (${name}).`);
      }
      return false;
    }
    case "freeze": {
      const card = effect.t !== null && effect.t !== undefined ? game.cards[ctx.targets[effect.t]] : ctx.subjectCard ? game.cards[ctx.subjectCard] : ctx.lastControlled ? game.cards[ctx.lastControlled] : null;
      if (card) {
        card.frozen = true;
        addLog(game, `${nameOf(game, card.id)} bleibt im nächsten Enttappschritt getappt (${name}).`);
      }
      return false;
    }
    case "explore": {
      const card = effect.t !== undefined ? game.cards[ctx.targets[effect.t]] : effect.who === "self" ? sourceCard : ctx.subjectCard ? game.cards[ctx.subjectCard] : null;
      if (!card || !onBattlefield(game, card.id)) return false;
      const top = controller.library[controller.library.length - 1];
      if (top === undefined) return false;
      const topDef = defOf(game, game.cards[top]);
      if (topDef.types.land) {
        controller.library.pop();
        controller.hand.push(top);
        addLog(game, `${nameOf(game, card.id)} erkundet: ${topDef.name} ist ein Land und kommt auf die Hand (${name}).`);
      } else {
        card.counters["+1/+1"] = (card.counters["+1/+1"] ?? 0) + counterAmount(game, card, "+1/+1", 1);
        addLog(game, `${nameOf(game, card.id)} erkundet: ${topDef.name} liegt oben, ${nameOf(game, card.id)} erhält einen +1/+1-Marker (${name}).`);
      }
      emit(game, "w:explore", { card, player: card.owner });
      return false;
    }
    case "station": {
      if (!sourceCard || !onBattlefield(game, sourceCard.id)) return false;
      const amount = ctx.paidPower ?? 0;
      sourceCard.counters.charge = (sourceCard.counters.charge ?? 0) + amount;
      addLog(game, `${nameOf(game, sourceCard.id)} erhält ${amount} Ladungsmarker (${name}).`);
      return false;
    }
    case "emblem": {
      if (effect.who) {
        for (const owner of playersOf(game, effect.who, ctx)) runEffect(game, { ...effect, who: undefined }, { ...ctx, controller: owner }, []);
        return false;
      }
      const id = createTokenOnce(game, ctx.controller, { name: effect.turn ? name : `Emblem: ${name}`, power: null, toughness: null, typeLine: "Emblem", oracleText: effect.oracleText });
      if (!id) return false;
      game.emblems = [...(game.emblems ?? []), game.cards[id].def];
      if (effect.turn) {
        game.cards[id].turnEmblem = true;
        addLog(game, `${name} wirkt bis zum Ende des Zuges.`);
        return false;
      }
      refreshShapes(game);
      addLog(game, `${controller.name} bekommt ein Emblem (${name}).`);
      return false;
    }
    case "damageTo": {
      const from = effect.powerOf !== undefined ? game.cards[ctx.targets[effect.powerOf]] : sourceCard;
      if (effect.powerOf !== undefined && (!from || !onBattlefield(game, from.id))) return false;
      const n = effect.powerOf !== undefined ? Math.max(0, powerOf(game, from)) : effect.n;
      for (const id of new Set(effect.to.flatMap(party => partyIds(game, party, ctx)))) if (effect.powerOf === undefined || id !== from.id || effect.to.some(party => party.k === "target")) dealDamage(game, from ?? null, id, n);
      return false;
    }
    case "share": {
      const shares = new Map();
      for (const t of effect.ts) if (ctx.targets[t]) shares.set(ctx.targets[t], (shares.get(ctx.targets[t]) ?? 0) + 1);
      for (const [id, n] of shares) {
        if (effect.act === "damage") dealDamage(game, sourceCard ?? null, id, n);
        else if (game.cards[id] && onBattlefield(game, id)) placeCounters(game, game.cards[id], { [effect.kind ?? "+1/+1"]: n });
      }
      return false;
    }
    case "shield": {
      // Ziele werden jetzt festgehalten, Gruppen („creatures you control“) gelten auch für später Hinzukommende
      addShield(game, effect, effect.rules, ctx, MECH);
      addLog(game, `${name}: ${describeEffect(effect)}`);
      return false;
    }
    case "shieldNext": {
      for (const id of partyIds(game, effect.to, ctx)) {
        const holder = game.players[id] ?? game.cards[id];
        holder.shield = (holder.shield ?? 0) + Math.max(0, effect.n);
        if (effect.follow) holder.shieldFollow = { turn: game.turn.number, list: [...(holder.shieldFollow?.turn === game.turn.number ? holder.shieldFollow.list : []), ...effect.follow.map(follow => ({ follow, owner: ctx.controller, source: ctx.source, sourceName: name, targets: [...(ctx.targets ?? [])] }))] };
        addLog(game, `Die nächsten ${effect.n} Schaden an ${game.players[id]?.name ?? nameOf(game, id)} werden in diesem Zug verhindert (${name}).`);
      }
      return false;
    }
    case "shieldSource": {
      const ids = partyIds(game, effect.to, ctx);
      const options = [...new Set([...game.stack.map(item => item.cardId ?? item.source), ...game.seats.flatMap(id => game.players[id].battlefield)])].filter(id => game.cards[id] && (!effect.color || colorsOfCard(game, game.cards[id]).includes(effect.color)) && (!effect.cardType || (effect.cardType === "colorless" ? colorsOfCard(game, game.cards[id]).length === 0 : defOf(game, game.cards[id]).types[effect.cardType])));
      if (ids.length === 0 || options.length === 0) return false;
      return openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${name}: Wähle die Quelle, deren nächster Schaden verhindert wird.`, options, min: 1, max: 1, step: { type: "shieldSource", to: ids, combat: effect.combat, follow: effect.follow }, queue: rest, ctx });
    }
    case "alter": {
      const { pred } = effect;
      const cards = effect.self ? (sourceCard && onBattlefield(game, sourceCard.id) ? [sourceCard] : [])
        : effect.group ? game.seats.flatMap(id => game.players[id].battlefield).map(id => game.cards[id]).filter(card => (effect.group.scope === "all" || (effect.group.scope === "you") === (card.owner === ctx.controller)) && !(effect.group.another && card.id === ctx.source) && subjectMatches(game, card, effect.group.spec, sourceCard ?? { id: ctx.source, owner: ctx.controller }))
        : targetCard && onBattlefield(game, targetCard.id) ? [targetCard] : [];
      const x = effect.xValue ?? Math.max(0, ctx.x ?? 0);
      const value = word => (word === "X" ? x : word === "-X" ? -x : word);
      for (const card of cards) {
        const [p, th] = [value(pred.p), value(pred.th)];
        if (effect.until === "eot") {
          card.tp = (card.tp ?? 0) + p;
          card.tt = (card.tt ?? 0) + th;
          card.tk = [...(card.tk ?? []), ...pred.kws];
          if (pred.revokes) card.lostKws = [...(card.lostKws ?? []), ...pred.revokes];
        } else if (effect.until === "tapped" || effect.until === "while") {
          if (!sourceCard || !onBattlefield(game, sourceCard.id) || (effect.until === "tapped" && !sourceCard.tapped)) continue;
          if (p || th || pred.kws.length) card.timed = [...(card.timed ?? []), { by: ctx.controller, p, th, kws: pred.kws, until: effect.until, source: ctx.source }];
        } else if (effect.until === "myTurn") {
          if (p || th || pred.kws.length) card.timed = [...(card.timed ?? []), { by: ctx.controller, p, th, kws: pred.kws }];
        } else if (pred.kws.length) card.keepKws = [...(card.keepKws ?? []), ...pred.kws];
        if (!pred.shape && !pred.lend) continue;
        const shape = pred.shape && pred.shape.p !== undefined ? { ...pred.shape, p: value(pred.shape.p), th: value(pred.shape.th) } : pred.shape;
        card.layers = [...(card.layers ?? []), { at: tick(game), tag: newId(game, "l"), until: effect.until, source: ctx.source, by: ctx.controller, shape, lend: pred.lend }];
        game.shapesUsed = true;
      }
      if (cards.length === 1) ctx.lastControlled = cards[0].id;
      if (effect.group) ctx.lastGroup = cards.map(card => card.id);
      refreshShapes(game);
      if (cards.length > 0) addLog(game, `${name}: ${describeEffect(effect)}`);
      return false;
    }
    case "animate": {
      const card = sourceCard;
      if (!card || !onBattlefield(game, card.id)) return false;
      const base = defOf(game, card);
      card.baseDef = card.baseDef ?? card.def;
      const key = `anim:${card.id}`;
      game.xdefs[key] = {
        ...base,
        typeLine: /Creature/.test(base.typeLine ?? "") ? base.typeLine : `${base.typeLine}${base.typeLine ? " " : ""}Creature`,
        types: { ...base.types, creature: true },
        power: effect.p ?? base.power ?? 0,
        toughness: effect.th ?? base.toughness ?? 0,
        powerText: String(effect.p ?? base.power ?? 0),
        toughnessText: String(effect.th ?? base.toughness ?? 0),
        keywords: [...new Set([...(base.keywords ?? []), ...(effect.kws ?? [])])]
      };
      card.def = key;
      addLog(game, `${nameOf(game, card.id)} wird bis zum Zugende zur Kreatur (${name}).`);
      return false;
    }
    case "livingWeapon": {
      const germ = createToken(game, ctx.controller, { name: "Phyrexian Germ", power: 0, toughness: 0, typeLine: "Token Creature — Phyrexian Germ" });
      if (germ && sourceCard && onBattlefield(game, sourceCard.id)) {
        sourceCard.attachedTo = germ;
        addLog(game, `${nameOf(game, sourceCard.id)} hängt sich an einen Germ-Spielstein (${name}).`);
      }
      return false;
    }
    case "impendingTick": {
      const left = (sourceCard?.counters.time ?? 0) - 1;
      if (left < 0) return false;
      if (left > 0) sourceCard.counters.time = left;
      else delete sourceCard.counters.time;
      refreshShapes(game);
      addLog(game, `${name}: ein Zeitmarker weniger (${left} übrig).`);
      return false;
    }
    case "dredge":
      if (controller.dredge?.id === sourceCard?.id) {
        delete controller.dredge;
        addLog(game, `${controller.name} zieht wieder normal (kein Dredge mit ${name}).`);
      } else {
        controller.dredge = { id: sourceCard.id, n: effect.n };
        addLog(game, `${controller.name} ersetzt das nächste Ziehen durch Dredge ${effect.n} (${name}).`);
      }
      return false;
    default: {
      const done = runMechanic(game, effect, ctx, rest, MECH);
      if (done !== undefined) return done;
      addLog(game, `Hinweis: Der Effekt „${effect.type}“ dieser Karte wird nicht automatisch umgesetzt.`);
      return false;
    }
  }
}

/** Antwort auf eine offene Auswahl (Ziel, Karten abwerfen/suchen/wühlen …). */
function chooseAction(game, userId, action, random, now) {
  const choice = game.choice;
  if (!choice || choice.userId !== userId) return fail("Du musst gerade nichts auswählen.");
  const ids = Array.isArray(action.ids) ? action.ids : [];
  if (new Set(ids).size !== ids.length || ids.some(id => !choice.options.includes(id))) return fail("Ungültige Auswahl.");
  if (ids.length < choice.min || ids.length > choice.max) {
    return fail(choice.min === choice.max ? `Wähle genau ${choice.min}.` : `Wähle zwischen ${choice.min} und ${choice.max}.`);
  }
  if (choice.step?.type === "search" && choice.step.sameType && ids.length === 2) {
    const typeOf = id => (String(defOf(game, game.cards[id]).typeLine).match(/\b(Plains|Island|Swamp|Mountain|Forest|Wastes)\b/) ?? [])[1];
    if (typeOf(ids[0]) !== typeOf(ids[1])) return fail("Die beiden Länder müssen einen gemeinsamen Landtyp teilen.");
  }
  if (choice.step?.type === "search" && choice.step.sum && ids.reduce((sum, id) => sum + (defOf(game, game.cards[id]).manaValue ?? 0), 0) > choice.step.sum) return fail(`Zusammen höchstens Manawert ${choice.step.sum}.`);
  if (choice.step?.differentNames && new Set(ids.map(id => defOf(game, game.cards[id]).name)).size !== ids.length) return fail("Die Karten müssen verschiedene Namen haben.");
  if (choice.step?.type === "discardUnlessArtifact") {
    const artifact = ids.length === 1 && defOf(game, game.cards[ids[0]]).types.artifact;
    if (!artifact && ids.length < choice.max) return fail("Wirf zwei Karten ab oder eine Artefaktkarte.");
  }
  game.choice = null;
  const player = game.players[userId];
  const step = choice.step;
  const ctx = choice.ctx;
  switch (step.type) {
    case "trigger": {
      const picked = [...(step.picked ?? []), ids[0] ?? ""];
      if (picked.length < step.item.specs.length) {
        if (!openTriggerTarget(game, userId, step.item, picked, step.item.sourceName, step.item.text)) game.choice = null;
        return ok();
      }
      pushAbility(game, { ...step.item, targets: picked });
      break;
    }
    case "clone": {
      const card = game.cards[step.cardId];
      if (card) delete card.pendingClone;
      const chosen = game.cards[ids[0]];
      if (!card || !chosen || !onBattlefield(game, card.id)) break;
      const rule = defOf(game, card).rules?.cloneOnEnter ?? { mods: {} };
      const key = `clone:${card.id}:${tick(game)}`;
      const ownName = defOf(game, card).name;
      game.xdefs[key] = copyDef(plainDef(game, chosen), { ...rule.mods, ...(rule.mods?.keepName ? { name: ownName } : {}) });
      if (rule.untilEot) card.baseDef = card.baseDef ?? card.def; // „until end of turn“
      else card.cloneOf = card.cloneOf ?? card.def;
      if (rule.mods?.keepAll) {
        // „except it has ~'s other abilities“: die eigenen Fähigkeiten kommen hinzu
        const own = plainDef(game, { ...card, def: card.cloneOf ?? card.def })?.rules ?? {};
        const copied = game.xdefs[key].rules ?? {};
        const both = name => [...(copied[name] ?? []), ...(own[name] ?? [])];
        game.xdefs[key].rules = { ...own, ...copied, cloneOnEnter: undefined, triggers: both("triggers"), statics: both("statics"), activated: both("activated").map((item, index) => ({ ...item, index })) };
      }
      card.def = key;
      const { types, loyalty } = game.xdefs[key];
      if (types.planeswalker && loyalty && !card.counters.loyalty) card.counters.loyalty = counterAmount(game, card, "loyalty", loyalty);
      for (const item of rule.plus ?? []) {
        if ((item.type && !game.xdefs[key].types[item.type]) || (item.mine && chosen.owner !== card.owner)) continue;
        card.counters[item.kind] = (card.counters[item.kind] ?? 0) + item.n;
        if (item.kw) game.xdefs[key].keywords = [...(game.xdefs[key].keywords ?? []), item.kw];
      }
      if (rule.tapped) card.tapped = true;
      if (rule.mods?.enterCounter) card.counters[rule.mods.enterCounter] = (card.counters[rule.mods.enterCounter] ?? 0) + 1;
      if (rule.mods?.plusCounters) {
        const n = rule.mods.plusCounters === "x" ? card.enterX ?? 0 : ({ one: 1, two: 2, three: 3 }[rule.mods.plusCounters] ?? Number(rule.mods.plusCounters) ?? 0);
        if (n > 0) card.counters["+1/+1"] = (card.counters["+1/+1"] ?? 0) + n;
      }
      addLog(game, `${player.name}: ${nameOf(game, card.id)} kommt als Kopie von ${defOf(game, chosen).name} ins Spiel.`);
      fireTriggers(game, card, "etb");
      break;
    }
    case "topLand": {
      const card = game.cards[step.id];
      if (ids[0] !== "yes" || !card || player.library[player.library.length - 1] !== card.id) break;
      player.library.pop();
      player.battlefield.push(card.id);
      enterBattlefield(game, card);
      if (step.tapped) card.tapped = true;
      addLog(game, `${player.name} legt ${nameOf(game, card.id)} von der Bibliothek aufs Schlachtfeld.`);
      break;
    }
    case "madness": {
      const card = game.cards[step.cardId];
      const madness = card ? defOf(game, card).rules?.madness : null;
      if (!card || !madness || !player.exile.includes(card.id)) break;
      player.exile.splice(player.exile.indexOf(card.id), 1);
      const plan = ids[0] === "yes" ? planPayment({ manaCost: madness.cost, pool: player.pool, sources: manaSources(game, userId) }) : null;
      if (!plan?.ok || player.life <= madness.life) {
        player.graveyard.push(card.id);
        addLog(game, `${nameOf(game, card.id)} kommt in den Friedhof.`);
        break;
      }
      tapSources(game, plan);
      spendSacrificial(game, plan.tap);
      settlePool(player, plan);
      if (madness.life) player.life -= madness.life;
      game.stack.push({ sid: newId(game, "s"), kind: "spell", controller: userId, cardId: card.id, x: 0, flashback: false, mode: null, targets: [], fromExile: true, alt: "madness" });
      game.priority = userId;
      game.passed = [];
      addLog(game, `${player.name} wirkt ${nameOf(game, card.id)} für Madness (${describeCost(madness.cost)}).`);
      break;
    }
    case "triggerMode": {
      if (step.trigger.fresh) {
        const key = `${step.base.source}|${step.trigger.text}`;
        const before = game.modesTaken?.[key]?.turn === game.turn.number ? game.modesTaken[key].list : [];
        game.modesTaken = { ...game.modesTaken, [key]: { turn: game.turn.number, list: [...before, ...ids] } };
      }
      const mode = ids.length > 1 ? combineModes(step.trigger.modes, ids.map(Number)) : step.trigger.modes[Number(ids[0])];
      if (!mode) break;
      const base = { ...step.base, text: mode.label ?? ids.map(index => step.trigger.modes[Number(index)]?.label).join(" "), effects: mode.effects, specs: mode.specs, unparsed: mode.unparsed };
      if (mode.specs.length === 0) pushAbility(game, { ...base, targets: [] });
      else openTriggerTarget(game, userId, base, [], base.sourceName, mode.label);
      break;
    }
    case "chooseColor": {
      const card = game.cards[step.cardId];
      if (card) card.chosenColor = ids[0].slice(6);
      break;
    }
    case "retarget": {
      const item = game.stack.find(entry => entry.sid === step.sid);
      if (item) {
        item.targets = item.targets.map((id, index) => (index === step.at ? ids[0] : id));
        noteTargets(game, item.controller, [ids[0]], item.kind === "spell");
        addLog(game, `Neues Ziel: ${game.players[ids[0]]?.name ?? (game.cards[ids[0]] ? nameOf(game, ids[0]) : "Zauber auf dem Stapel")}.`);
      }
      break;
    }
    case "manifestDread": {
      player.library = player.library.filter(id => !step.looked.includes(id));
      ctx.lastPut = enterFaceDown(game, ids[0], userId, "manifest");
      for (const id of step.looked) if (id !== ids[0]) player.graveyard.push(id);
      break;
    }
    case "manifestHand":
      for (const id of ids) {
        player.hand.splice(player.hand.indexOf(id), 1);
        ctx.lastPut = enterFaceDown(game, id, userId, step.how === "cloak" ? "cloak" : "manifest");
      }
      break;
    case "keepOneOnTop": {
      const rest = step.looked.filter(id => player.library.includes(id) && !ids.includes(id));
      player.library = [...shuffle(rest), ...player.library.filter(id => !step.looked.includes(id)), ...ids];
      addLog(game, `${player.name} lässt ${ids.length} Karte${ids.length === 1 ? "" : "n"} oben, ${rest.length} kommen nach unten.`);
      break;
    }
    case "chooseSide": {
      const card = game.cards[step.cardId];
      if (!card) break;
      card.side = Number(ids[0]);
      refreshShapes(game);
      addLog(game, `${nameOf(game, card.id)}: gewählt ist ${defOf(game, card).rules?.chooseSide?.[card.side - 1] ?? "eine Seite"}.`);
      break;
    }
    case "chooseType": {
      const card = game.cards[step.cardId];
      if (card) {
        card.chosenType = ids[0].slice(5);
        addLog(game, `${nameOf(game, card.id)}: gewählter Typ ist ${card.chosenType}.`);
      }
      break;
    }
    case "manaAny": {
      const color = ids[0].slice(6);
      if (step.devotion) step.n = evalQuantity(game, { controller: userId, targets: [] }, { kind: "devotion", colors: [color] });
      player.pool[color] = (player.pool[color] ?? 0) + (step.n ?? 1);
      if (ctx) ctx.madeMana = color;
      if (ctx) ctx.lastMana = { color, n: step.n ?? 1 };
      addLog(game, `${player.name} erhält ${step.n ?? 1} Mana (${color}).`);
      break;
    }
    case "putBack": {
      for (const id of ids) {
        player.hand.splice(player.hand.indexOf(id), 1);
        player.library.push(id);
      }
      addLog(game, `${player.name} legt ${ids.length} Karte${ids.length === 1 ? "" : "n"} oben auf die Bibliothek.`);
      break;
    }
    case "chooseRevealed":
      ctx.chosenCard = ids[0];
      break;
    case "lookTake":
      for (const id of ids) {
        const from = player.library.includes(id) ? player.library : player.graveyard;
        from.splice(from.indexOf(id), 1);
        if (step.to === "battlefield") {
          player.battlefield.push(id);
          enterBattlefield(game, game.cards[id]);
          addLog(game, `${player.name} legt ${nameOf(game, id)} aufs Schlachtfeld.`);
          continue;
        }
        player.hand.push(id);
        addLog(game, `${player.name} nimmt ${nameOf(game, id)} auf die Hand.`);
      }
      break;
    case "rearrange":
      for (const id of ids) player.library.splice(player.library.indexOf(id), 1);
      for (const id of [...ids].reverse()) player.library.push(id);
      addLog(game, `${player.name} legt ${ids.length} Karten in neuer Reihenfolge zurück.`);
      break;
    case "manaChoice": {
      const option = step.options[Number(ids[0].slice(5))] ?? [];
      for (const color of option) player.pool[color] = (player.pool[color] ?? 0) + 1;
      if (ctx) [ctx.madeMana] = option;
      addLog(game, `${player.name} erhält ${option.join("")}.`);
      break;
    }
    case "tapOrUntap": {
      const card = game.cards[step.id];
      if (card) card.tapped = ids[0] === "yes";
      break;
    }
    case "toll": {
      const option = step.options[Number(ids[0])];
      ctx.didMay = Boolean(option);
      if (!option) {
        choice.queue = [...step.effects, ...choice.queue];
        break;
      }
      if (option.mana) {
        const plan = planPayment({ manaCost: option.mana, pool: player.pool, sources: manaSources(game, userId) });
        if (plan.ok) {
          tapSources(game, plan);
          spendSacrificial(game, plan.tap);
          settlePool(player, plan);
          addLog(game, `${player.name} bezahlt ${option.mana}.`);
        }
      }
      if (option.extras.some(extra => extra.kind !== "life")) choice.queue = [{ type: "tollPick", payer: userId, extras: option.extras }, ...choice.queue];
      else if (option.extras.length > 0) applyPay(game, userId, resolvePay(game, userId, option.extras, [], ctx.source).picks, ctx.sourceName ?? "Effekt", ctx.source);
      break;
    }
    case "tollPick":
      applyPay(game, userId, resolvePay(game, userId, step.extras, ids, ctx.source).picks, ctx.sourceName ?? "Effekt", ctx.source);
      break;
    case "payGate": {
      const paying = ids[0] === "yes";
      if (paying) {
        const plan = planPayment({ manaCost: manaIn(step.cost), pool: game.players[step.payerId].pool, sources: manaSources(game, step.payerId) });
        if (plan.ok) {
          game.players[step.payerId].energy -= energyIn(step.cost);
          tapSources(game, plan);
          spendSacrificial(game, plan.tap);
          settlePool(game.players[step.payerId], plan);
          addLog(game, `${game.players[step.payerId].name} bezahlt ${step.cost}.`);
        }
      }
      if (step.mode === "mayPay") ctx.didMay = paying;
      else if (!paying) choice.queue = [...step.effects, ...choice.queue];
      break;
    }
    case "unlessPay": {
      const index = game.stack.findIndex(item => item.sid === step.sid);
      if (index === -1) break;
      const payer = game.stack[index].controller;
      const plan = ids[0] === "yes" ? planPayment({ manaCost: step.cost, pool: game.players[payer].pool, sources: manaSources(game, payer) }) : null;
      if (plan?.ok) {
        tapSources(game, plan);
  spendSacrificial(game, plan.tap);
        settlePool(game.players[payer], plan);
        addLog(game, `${game.players[payer].name} bezahlt ${step.cost}: der Zauber bleibt (${step.sourceName}).`);
      } else {
        const [item] = game.stack.splice(index, 1);
        if (item.cardId && game.cards[item.cardId]) {
          addLog(game, `${nameOf(game, item.cardId)} wird neutralisiert (${step.sourceName}).`);
          if (step.exile) leaveTo(game, game.cards[item.cardId], "exile");
          else toGraveyard(game, game.cards[item.cardId], "stack");
          if (!step.exile) offerCommanderReturn(game, game.cards[item.cardId], "graveyard");
        }
      }
      break;
    }
    case "may":
      ctx.didMay = ids[0] === "yes";
      if (ctx.didMay) choice.queue = [...step.effects, ...choice.queue];
      break;
    case "discover": {
      const card = game.cards[step.cardId];
      if (!card || !player.exile.includes(card.id)) break;
      if (ids[0] === "yes") {
        card.freeCast = { by: userId, turn: game.turn.number, group: newId(game, "f") };
        addLog(game, `${player.name} darf ${nameOf(game, card.id)} jetzt ohne Manakosten wirken.`);
      } else if (step.cascade) {
        player.exile.splice(player.exile.indexOf(card.id), 1);
        player.library.unshift(card.id);
        addLog(game, `${player.name} legt ${nameOf(game, card.id)} unter die Bibliothek.`);
      } else {
        player.exile.splice(player.exile.indexOf(card.id), 1);
        player.hand.push(card.id);
        addLog(game, `${player.name} nimmt ${nameOf(game, card.id)} auf die Hand.`);
      }
      break;
    }
    case "castTop": {
      if (ids[0] !== "yes" || player.library.at(-1) !== step.id) break;
      lendCard(game, step.id, userId, "library");
      game.cards[step.id].freeCast = { by: userId, turn: game.turn.number, group: newId(game, "f") };
      addLog(game, `${player.name} darf ${nameOf(game, step.id)} jetzt ohne Manakosten wirken.`);
      break;
    }
    case "castAmong": {
      const id = ids[0];
      if (!id || !game.cards[id]) break;
      ctx.dug = (ctx.dug ?? []).filter(other => other !== id);
      lendCard(game, id, userId, step.home);
      if (step.free) game.cards[id].freeCast = { by: userId, turn: game.turn.number, group: newId(game, "f") };
      else {
        game.cards[id].playUntil = game.turn.number;
        game.cards[id].playBy = userId;
      }
      addLog(game, `${player.name} darf ${nameOf(game, id)} in diesem Zug ${step.free ? "ohne Manakosten " : ""}wirken.`);
      break;
    }
    case "shieldSource":
      game.shields = [...(game.shields ?? []), { owner: ctx.controller, source: ctx.source, until: "eot", once: true, ...(step.follow ? { follow: step.follow, sourceName: ctx.sourceName, targets: [...(ctx.targets ?? [])] } : {}), rules: [{ to: [{ k: "ids", ids: step.to }], by: [{ k: "ids", ids }], ...(step.combat ? { combat: true } : {}) }] }];
      addLog(game, `${player.name}: Der nächste Schaden von ${nameOf(game, ids[0])} wird verhindert.`);
      break;
    case "searchHold":
      ctx.held = ids[0] ?? null;
      break;
    case "drawUpTo": {
      const drawn = drawCards(game, userId, Number(ids[0]));
      addLog(game, `${player.name} zieht ${drawn} Karte(n).`);
      break;
    }
    case "payOrLose": {
      const plan = ids[0] === "yes" ? planPayment({ manaCost: step.cost, pool: player.pool, sources: manaSources(game, userId) }) : null;
      if (!plan?.ok) {
        player.mustLose = step.name;
        break;
      }
      tapSources(game, plan);
      spendSacrificial(game, plan.tap);
      settlePool(player, plan);
      player.life -= plan.lifeLoss;
      addLog(game, `${player.name} bezahlt ${step.cost} (${step.name}).`);
      break;
    }
    case "either":
      choice.queue = [...step.options[Number(ids[0])].effects, ...choice.queue];
      break;
    case "searchBoth":
      if (ids[0] && pullCard(game, ids[0])) {
        player.hand.push(ids[0]);
        addLog(game, `${player.name} zeigt ${nameOf(game, ids[0])} und nimmt die Karte auf die Hand.`);
      }
      shuffle(player.library);
      break;
    case "pickGy":
      ctx.picked = [...(ctx.picked ?? []), ...ids];
      for (const id of ids) addLog(game, `${player.name} wählt ${nameOf(game, id)}.`);
      break;
    case "populate":
      choice.queue = [{ type: "copyOf", source: { k: "target", t: ctx.targets?.length ?? 0 }, mods: {}, n: 1, tapped: false }, ...choice.queue];
      ctx.targets = [...(ctx.targets ?? []), ids[0]];
      break;
    case "countersChoose":
      for (const id of ids) {
        if (!onBattlefield(game, id)) continue;
        placeCounters(game, game.cards[id], { [step.kind]: step.n });
        addLog(game, `${nameOf(game, id)} erhält ${step.n}× ${step.kind}.`);
      }
      break;
    case "protectAll": {
      const color = ids[0].slice(6);
      for (const id of step.only ? [step.only].filter(cardId => onBattlefield(game, cardId)) : player.battlefield) {
        const { types } = defOf(game, game.cards[id]);
        if ((types.creature || step.only) && (!step.artifact || types.artifact)) game.cards[id].tempProt = [...new Set([...(game.cards[id].tempProt ?? []), color])];
      }
      addLog(game, `${player.name} wählt Schutz vor ${choice.labels[ids[0]]}.`);
      break;
    }
    case "copyOwnToken": {
      const made = createCopyToken(game, userId, defOf(game, game.cards[ids[0]]), null, null, { kws: [], addSubtypes: [] });
      if (made) {
        enterBattlefield(game, game.cards[made]);
        addLog(game, `${player.name} kopiert den Spielstein ${nameOf(game, made)}.`);
      }
      break;
    }
    case "connive": {
      const id = ids[0];
      player.hand.splice(player.hand.indexOf(id), 1);
      player.graveyard.push(id);
      addLog(game, `${player.name} wirft ${nameOf(game, id)} ab (Connive).`);
      fireDiscards(game, [id], ctx?.controller);
      if (!defOf(game, game.cards[id]).types.land && onBattlefield(game, step.card)) placeCounters(game, game.cards[step.card], { "+1/+1": 1 });
      break;
    }
    case "arrogancePick":
      ctx.keptIds = [...(ctx.keptIds ?? []), ...ids];
      break;
    case "exileFromGy":
      for (const id of ids) {
        player.graveyard.splice(player.graveyard.indexOf(id), 1);
        player.exile.push(id);
        game.cards[id].exiledWith = ctx.source;
        addLog(game, `${player.name} schickt ${nameOf(game, id)} aus dem Friedhof ins Exil.`);
      }
      break;
    case "heldToField": {
      if (ids[0] !== "yes" || !player.library.includes(ctx.held)) break;
      player.library.splice(player.library.indexOf(ctx.held), 1);
      player.battlefield.push(ctx.held);
      enterBattlefield(game, game.cards[ctx.held]);
      if (step.tapped) game.cards[ctx.held].tapped = true;
      addLog(game, `${player.name} legt ${nameOf(game, ctx.held)} aufs Schlachtfeld.`);
      break;
    }
    case "handOrGyToField": {
      if (!ids[0] || !pullCard(game, ids[0])) break;
      player.battlefield.push(ids[0]);
      enterBattlefield(game, game.cards[ids[0]]);
      addLog(game, `${player.name} legt ${nameOf(game, ids[0])} aufs Schlachtfeld.`);
      break;
    }
    case "prepend":
      // gewählte Karte in den wartenden Effekt einsetzen
      choice.queue = [step.make === "assimilate" ? { type: "assimilate", ids } : { type: step.make, t: step.t, id: ids[0] }, ...choice.queue];
      break;
    case "spreadTo": {
      const have = game.cards[ctx.source]?.counters[step.kind] ?? 0;
      if (!ids[0] || have <= 0) break;
      const amounts = Array.from({ length: have }, (_, i) => String(have - i));
      return openChoice(game, { userId, kind: "yesno", prompt: `Wie viele Marker wandern auf ${nameOf(game, ids[0])}?`, options: amounts, labels: Object.fromEntries(amounts.map(n => [n, n])), min: 1, max: 1, step: { type: "spreadAmount", kind: step.kind, to: ids[0] }, queue: choice.queue, ctx }) && ok();
    }
    case "spreadAmount": {
      const from = game.cards[ctx.source];
      const to = game.cards[step.to];
      const n = Math.min(Number(ids[0]), from?.counters[step.kind] ?? 0);
      if (from && to && onBattlefield(game, from.id) && onBattlefield(game, to.id) && n > 0) {
        from.counters[step.kind] -= n;
        if (from.counters[step.kind] <= 0) delete from.counters[step.kind];
        placeCounters(game, to, { [step.kind]: n });
        addLog(game, `${n}× ${step.kind} wandert von ${nameOf(game, from.id)} auf ${nameOf(game, to.id)}.`);
      }
      choice.queue = [{ type: "spreadCounters", kind: step.kind }, ...choice.queue];
      break;
    }
    case "entryPrice": {
      const card = game.cards[step.cardId];
      if (!card || !onBattlefield(game, card.id)) break;
      delete card.pendingClone;
      const rule = defOf(game, card).rules.entryPrice;
      if (ids.length < rule.n) {
        refuseEntry(game, card);
        break;
      }
      const player = game.players[card.owner];
      for (const id of ids) {
        if (rule.discard) {
          player.hand.splice(player.hand.indexOf(id), 1);
          player.graveyard.push(id);
        } else {
          noteSacrifice(game, game.cards[id]);
          toGraveyard(game, game.cards[id]);
        }
      }
      addLog(game, `${player.name} ${rule.discard ? "wirft eine Karte ab" : `opfert ${ids.length === 1 ? "ein Permanent" : `${ids.length} Permanents`}`} für ${nameOf(game, card.id)}.`);
      if (rule.discard) fireDiscards(game, ids);
      enterBattlefield(game, card, true);
      break;
    }
    case "devour": {
      const card = game.cards[step.cardId];
      if (!card) break;
      delete card.pendingClone;
      const eaten = ids.filter(id => onBattlefield(game, id));
      if (eaten.length > 0 && onBattlefield(game, card.id)) card.counters["+1/+1"] = (card.counters["+1/+1"] ?? 0) + counterAmount(game, card, "+1/+1", eaten.length * step.n);
      for (const id of eaten) {
        noteSacrifice(game, game.cards[id]);
        toGraveyard(game, game.cards[id]);
      }
      card.devoured = eaten.length;
      addLog(game, `${nameOf(game, card.id)} verschlingt ${eaten.length} Karte${eaten.length === 1 ? "" : "n"}.`);
      break;
    }
    case "absorbCounters": {
      const card = game.cards[step.cardId];
      if (!card) break;
      delete card.pendingClone;
      let removed = 0;
      for (const id of ids) {
        const other = game.cards[id];
        if (!other || !onBattlefield(game, id)) continue;
        removed += Object.values(other.counters).reduce((sum, n) => sum + Math.max(0, n), 0);
        other.counters = {};
      }
      if (removed > 0 && onBattlefield(game, card.id)) card.counters["+1/+1"] = (card.counters["+1/+1"] ?? 0) + counterAmount(game, card, "+1/+1", removed * step.mult);
      addLog(game, `${nameOf(game, card.id)}: ${removed} Marker entfernt, kommt mit ${removed * step.mult} +1/+1-Markern ins Spiel.`);
      break;
    }
    case "chooseOneFor":
      if (ctx && ids[0]) ctx.chosenIds = [...(ctx.chosenIds ?? []), ids[0]];
      break;
    case "keepN": {
      if (step.vow) putVow(game, ids, step.vow);
      for (const id of step.options) {
        if (ids.includes(id) || !game.cards[id] || !onBattlefield(game, id)) continue;
        noteSacrifice(game, game.cards[id]);
        toGraveyard(game, game.cards[id]);
      }
      addLog(game, `${player.name} opfert alle übrigen Kreaturen.`);
      break;
    }
    case "discardUnlessArtifact": {
      for (const id of ids) {
        player.hand.splice(player.hand.indexOf(id), 1);
        player.graveyard.push(id);
      }
      addLog(game, `${player.name} wirft ab: ${ids.map(id => nameOf(game, id)).join(", ")}.`);
      fireDiscards(game, ids, ctx?.controller);
      break;
    }
    case "mayAs": {
      const orig = ctx.origController ?? ctx.controller;
      if (ids[0] === "yes") {
        ctx.mayYes = [...(ctx.mayYes ?? []), step.player];
        choice.queue = [{ type: "setActor", player: step.player }, ...step.effects, { type: "setActor", player: orig }, ...choice.queue];
      } else ctx.mayNo = [...(ctx.mayNo ?? []), step.player];
      break;
    }
    case "sacrificeOne": {
      const card = game.cards[ids[0]];
      if (ctx && card) {
        ctx.sacrificed = card.id;
        ctx.snap = { ...(ctx.snap ?? {}), ...snapshotTargets(game, [card.id]) };
      }
      for (const id of ids) {
        const chosen = game.cards[id];
        if (!chosen || !onBattlefield(game, id)) continue;
        addLog(game, `${game.players[userId].name} opfert ${nameOf(game, id)}.`);
        noteSacrifice(game, chosen);
        toGraveyard(game, chosen);
      }
      break;
    }
    case "gyPick": {
      for (const id of ids) {
        if (!player.graveyard.includes(id)) continue;
        player.graveyard.splice(player.graveyard.indexOf(id), 1);
        player.hand.push(id);
        addLog(game, `${nameOf(game, id)} kommt aus dem Friedhof auf die Hand.`);
      }
      break;
    }
    case "discard":
      for (const id of ids) {
        player.hand.splice(player.hand.indexOf(id), 1);
        player.graveyard.push(id);
      }
      addLog(game, `${player.name} wirft ab: ${ids.map(id => nameOf(game, id)).join(", ")}.`);
      if (ctx) {
        ctx.discarded = (ctx.discarded ?? 0) + ids.length;
        ctx.discardedIds = [...(ctx.discardedIds ?? []), ...ids];
      }
      fireDiscards(game, ids, ctx?.controller);
      break;
    case "shock": {
      const card = game.cards[step.cardId];
      if (ids[0] === "yes") {
        player.life -= step.life;
        pushFx(game, { type: "damage", player: userId, amount: step.life });
        addLog(game, `${player.name} zahlt ${step.life} Leben: ${nameOf(game, step.cardId)} kommt ungetappt.`);
      } else if (card) {
        card.tapped = true;
        addLog(game, `${nameOf(game, step.cardId)} kommt getappt ins Spiel.`);
      }
      break;
    }
    case "reveal": {
      const card = game.cards[step.cardId];
      if (ids.length > 0) addLog(game, `${player.name} zeigt ${nameOf(game, ids[0])}: ${nameOf(game, step.cardId)} kommt ungetappt.`);
      else if (card) {
        card.tapped = true;
        addLog(game, `${nameOf(game, step.cardId)} kommt getappt ins Spiel.`);
      }
      break;
    }
    case "legend": {
      for (const id of step.group) {
        const card = game.cards[id];
        if (id !== ids[0] && card && onBattlefield(game, id)) {
          addLog(game, `${nameOf(game, id)} kommt wegen der Legendenregel auf den Friedhof.`);
          toGraveyard(game, card);
        }
      }
      break;
    }
    case "bounceLand": {
      const card = game.cards[ids[0]];
      if (card) {
        addLog(game, `${nameOf(game, card.id)} geht zurück auf die Hand.`);
        leaveTo(game, card, "hand");
      }
      break;
    }
    case "surveil":
      for (const id of ids) {
        player.library.splice(player.library.indexOf(id), 1);
        player.graveyard.push(id);
      }
      addLog(game, `${player.name} legt ${ids.length} Karte${ids.length === 1 ? "" : "n"} auf den Friedhof.`);
      break;
    case "scry": {
      for (const id of ids) {
        player.library.splice(player.library.indexOf(id), 1);
        player.library.unshift(id);
      }
      addLog(game, `${player.name} legt ${ids.length} Karte${ids.length === 1 ? "" : "n"} unter die Bibliothek.`);
      break;
    }
    case "hideaway": {
      const picked = game.cards[ids[0]];
      if (!picked) break;
      player.library.splice(player.library.indexOf(picked.id), 1);
      const rest = step.top.filter(id => id !== picked.id && player.library.includes(id));
      for (const id of rest) player.library.splice(player.library.indexOf(id), 1);
      shuffle(rest);
      player.library.unshift(...rest); // unten in zufälliger Reihenfolge
      picked.faceDown = true;
      player.exile.push(picked.id);
      const host = game.cards[step.source];
      if (host) host.hidden = picked.id;
      addLog(game, `${player.name} legt eine Karte verdeckt ins Exil (Hideaway), der Rest kommt nach unten.`);
      break;
    }
    case "search":
    case "handField":
    case "gyReturn": {
      if (step.type === "handField" && ctx) [ctx.lastPut] = ids; // „If you put a Cave onto the battlefield this way“
      for (const [position, id] of ids.entries()) {
        const card = game.cards[id];
        const from = step.type === "search" ? player.library : step.type === "handField" ? player.hand : player.graveyard;
        from.splice(from.indexOf(id), 1);
        const target = step.type === "handField" ? "battlefield" : step.to === "split" ? (position === 0 ? "battlefield" : "hand") : step.to;
        if (target === "graveyard") {
          player.graveyard.push(id);
          addLog(game, `${player.name} legt ${nameOf(game, id)} in den Friedhof.`);
          continue;
        }
        if (target === "top") {
          player.library.push(id);
          addLog(game, `${player.name} legt eine Karte oben auf die Bibliothek.`);
          continue;
        }
        if (target === "battlefield") {
          player.battlefield.push(id);
          enterBattlefield(game, card);
          if (step.tapped) card.tapped = true;
          if (step.bonus > 0) {
            const { types } = defOf(game, card);
            const spacecraft = hasSubtype(defOf(game, card), "spacecraft");
            placeCounters(game, card, { ...(types.creature ? { "+1/+1": step.bonus } : {}), ...(spacecraft ? { charge: step.bonus } : {}) });
          }
          if (step.untapIf && player.battlefield.filter(landId => defOf(game, game.cards[landId]).types.land).length >= step.untapIf) card.tapped = false;
          if (step.counters) card.counters["+1/+1"] = (card.counters["+1/+1"] ?? 0) + step.counters;
        } else player.hand.push(id);
        addLog(game, `${player.name} nimmt ${nameOf(game, id)} ${target === "hand" ? "auf die Hand" : "aufs Schlachtfeld"}.`);
      }
      break;
    }
    case "cycleX":
      cycleAction(game, userId, { id: step.cardId, tap: step.tap, x: Number(ids[0]) });
      break;
    case "mechanic":
      mechanicStep(game, step, ids, userId, ctx, MECH);
      if (step.what === "script" && game.choice) {
        // Der Ablauf fragt weiter: die übrigen Wirkungen folgen erst nach der letzten Antwort
        game.choice.queue = [...(game.choice.queue ?? []), ...choice.queue];
        choice.queue = [];
      }
      if (ctx?.next) {
        choice.queue = [...ctx.next, ...choice.queue]; // Folgefrage derselben Wirkung
        delete ctx.next;
      }
      break;
    default:
      break;
  }
  if (ctx) runEffects(game, choice.queue, ctx);
  flushTriggers(game);
  settle(game, random, now);
  return ok();
}

// ---------------------------------------------------------------------------
// Sicht pro Spieler
// ---------------------------------------------------------------------------

/** Darf der Spieler diesen Zauber wie mit Aufblitzen wirken (eigenes Flash oder „You may cast <Typ> spells as though they had flash“)? */
function hasFlashFor(game, userId, def) {
  if (def.keywords.includes("flash") || game.players[userId]?.flashTurn === game.turn.number) return true;
  if (game.players[userId]?.flashUntil?.some(word => def.types[word])) return true;
  if (def.rules?.flashIf && evalCondition(game, { controller: userId, targets: [] }, def.rules.flashIf)) return true;
  return game.seats.flatMap(seat => game.players[seat].battlefield).some(id => {
    const rule = defOf(game, game.cards[id]).rules?.flashFor;
    return rule && (rule.any || game.cards[id].owner === userId) && (!rule.color || colorsOfDef(def).includes(rule.color)) && (rule.all || rule.words.some(word => (word in def.types ? def.types[word] : hasSubtype(def, word))));
  });
}

/** „You may play lands / cast <Typ> spells from the top of your library“: darf die oberste Karte gespielt werden? */
const topPlayOk = (game, userId, card, zone) => topPlayRules(game, userId, card, zone).length > 0;
/** „If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost“ (Bolas's Citadel); `null`, wenn normal bezahlt wird. */
function topToll(game, userId, card, zone) {
  const rules = topPlayRules(game, userId, card, zone);
  return rules.length > 0 && !defOf(game, card).types.land && rules.every(rule => rule.payLife) ? defOf(game, card).manaValue ?? 0 : null;
}
/** Eigene Karten, die das Spielen dieser obersten Bibliothekskarte erlauben. */
function topPlayRules(game, userId, card, zone) {
  if (zone !== "library" || game.players[userId].library.at(-1) !== card.id) return [];
  const def = defOf(game, card);
  return game.players[userId].battlefield.filter(id => {
    const source = game.cards[id];
    const rule = defOf(game, source).rules?.topPlay;
    if (!rule) return false;
    if (rule.whileAttached && !source.attachedTo) return false;
    if (rule.cond && !evalCondition(game, { controller: userId, source: source.id, targets: [] }, rule.cond)) return false;
    if (def.types.land) return rule.lands && (!rule.landFilter || castFilterOk(def, rule.landFilter));
    if (!rule.cast) return false;
    if (rule.cast.filter && !castFilterOk(def, rule.cast.filter)) return false;
    if (rule.cast.words && !rule.cast.words.some(word => (word in def.types ? def.types[word] : hasSubtype(def, word)))) return false;
    if (rule.cast.chosenType && !(source.chosenType && hasSubtype(def, source.chosenType))) return false;
    if (rule.cast.minPower !== undefined && !(def.types.creature && (def.power ?? 0) >= rule.cast.minPower)) return false;
    return true;
  }).map(id => defOf(game, game.cards[id]).rules.topPlay);
}

/** Sieht ein Spieler die oberste Karte dieser Bibliothek (eigene Erlaubnis oder offen gespielt)? */
function topVisible(game, ownerId, viewerId) {
  const rules = (game.players[ownerId]?.battlefield ?? []).map(id => defOf(game, game.cards[id]).rules ?? {});
  const inert = rule => (rule.inert ?? []).join(" ");
  const revealed = rule => rule.topRevealed || /play with the top card of your library revealed/i.test(inert(rule));
  const looks = rule => rule.topPlay || rule.topLook || /look at the top card of your library any time/i.test(inert(rule));
  return rules.some(revealed) || (ownerId === viewerId && rules.some(looks));
}

/** „You may cast ~ from your graveyard (as long as / if …)“. */
function gyCastOk(game, userId, card, zone) {
  if (zone !== "graveyard") return false;
  const rule = defOf(game, card).rules?.gyCast;
  if (rule && (!rule.cond || evalCondition(game, { controller: userId, source: card.id, targets: [] }, rule.cond))) return true;
  if (game.players[userId].gyOpenTurn === game.turn.number && game.players[userId].graveyard.includes(card.id) && !defOf(game, card).types.land) return true; // Yawgmoth's Will
  if (lentGrave(game, userId, card, MECH)) return true; // Underworld Breach, Lier, Six, Muldrotha
  if (card.gyPermit && card.gyPermit.by === userId && card.gyPermit.turn === game.turn.number) return true; // „you may cast target … card from your graveyard“
  return Boolean(gyOncePermission(game, userId, card));
}

/** „Once during each of your turns, you may cast a <Filter> spell from your graveyard“ (Edgar, Banon): passende Erlaubnis oder `null`. */
function gyOncePermission(game, userId, card) {
  const player = game.players[userId];
  if (game.turn.active !== userId || player.gyOnceTurn === game.turn.number) return null;
  for (const id of player.battlefield) {
    const rule = defOf(game, game.cards[id]).rules?.gyCastOnce;
    if (!rule) continue;
    if (!cardFilterOk(defOf(game, card), rule.filter)) continue;
    if (rule.thisTurnNotBattlefield && !(card.gyEnterTurn === game.turn.number && card.diedTurn !== game.turn.number)) continue;
    return rule;
  }
  return null;
}

/** Kosten für das Wirken aus dem Friedhof (Retrace, Jump-start, Escape) – nur, wenn die Karte das selbst kann. */
function gyCostRule(game, card) {
  const rule = defOf(game, card).rules?.gyCast ?? (card.gyPermit?.turn === game.turn.number || game.players[card.owner]?.gyOpenTurn === game.turn.number ? null : lentGrave(game, card.owner, card, MECH));
  return rule && (rule.extras || rule.mana) && !(card.gyPermit && card.gyPermit.turn === game.turn.number) ? rule : null;
}

/** Manakosten einer Wirkweise; `addMana` steht für die normalen Kosten plus Aufschlag („sacrifice a creature or pay {3}{B}“). */
const altMana = (def, rule) => (rule.addMana === undefined ? rule.mana : `${def.manaCost ?? ""}${rule.addMana}`);
const altZoneOk = (rule, zone) => (rule.zone ? zone === rule.zone : zone === "hand" || zone === "command");
/** Eigene Ziele einer Wirkweise (Awaken, Cleave, Gift, Bestow); `null` = Ziele des Zaubers selbst. */
const altSpecs = (def, rule) => rule.spell?.specs ?? (rule.face === "bestow" ? [{ kind: "creature" }] : rule.face ? [] : null);
/** Eigenes Zeitfenster: nach den Blocks (Sneak) bzw. direkt nach dem Ziehen (Miracle). */
const altTiming = (game, userId, card, rule) => !rule?.timing ? null : rule.timing === "flash" ? true : rule.timing === "miracle" ? card.miracle === game.turn.number : unblockedAttackers(game, userId).length > 0;
/** Manakosten einer Karte; aus dem Exil gelten beim Luftbändigen die dort festgelegten Kosten. */
const playPrice = (found, userId, def) => def.facePrice ?? (found.zone === "exile" && found.card.playBy === userId && found.card.playCost ? found.card.playCost : def.manaCost);
/** Um wie viel sinken die Kosten durch die getappte/geopferte Karte (Harmonize: Stärke, Emerge: Manawert)? */
const altDiscount = (game, rule, ids) => (rule?.reduceBy ? ids.reduce((max, id) => Math.max(max, rule.reduceBy === "power" ? powerOf(game, game.cards[id]) : defOf(game, game.cards[id]).manaValue ?? 0), 0) : 0);
const altExtras = (def, rule) => [...(rule.instead ? [] : def.rules?.additionalCost ?? []), ...rule.extras];
/** Alternative Kosten einer Handkarte (Force of Will, Evoke mit Karte, Dash …) für die Anzeige. */
function altCostViews(game, userId, card) {
  if (!card.face && !card.doors && plainBase(game, card)?.half) return withFace(card, "a", () => altCostViews(game, userId, card));
  const def = defOf(game, card);
  const zone = locate(game, userId, card.id)?.zone;
  return (def.rules?.altCosts ?? []).flatMap((rule, index) => {
    if (!altZoneOk(rule, zone)) return [];
    const extras = altExtras(def, rule);
    const open = Boolean(altCostOptions(game, userId, card, altMana(def, rule), rule)?.ok) && (!rule.cond || evalCondition(game, { controller: userId, source: card.id, targets: [] }, rule.cond)) && canPayExtras(game, userId, extras, card.id);
    const specs = altSpecs(def, rule) ?? (rule.kick && def.rules.spell?.specs?.some(spec => spec.when) ? kickSpecs(def.rules.spell.specs, true) : null);
    return [{ index, label: rule.label, cost: altMana(def, rule), ok: open, pays: payRequirements(game, userId, extras, card.id), ...(specs ? { targets: targetOptions(game, specs, userId, srcOfDef(def, card.id)) } : {}) }];
  });
}

/** Was kann dieser Spieler mit der Karte aus der Hand (bzw. Kommandozone) jetzt tun? */
export function playOptions(game, userId, id) {
  const found = locate(game, userId, id);
  // Split-Karten: ohne Angabe ist die linke Hälfte gemeint (Typ, Kosten und Ziele nur von ihr)
  if (found && found.zone !== "battlefield" && !found.card.face && plainBase(game, found.card)?.half) return withFace(found.card, "a", () => playOptions(game, userId, id));
  const flashbackOk = found && found.zone === "graveyard" && Boolean(defOf(game, found.card).rules?.flashback);
  const foretoldOk = Boolean(found && found.zone === "exile" && found.card.foretoldTurn !== undefined && found.card.foretoldTurn < game.turn.number && defOf(game, found.card).rules?.foretell);
  const impulse = Boolean(found && impulseOk(game, userId, found.card, found.zone));
  const free = Boolean(found && freeCastOk(game, userId, found.card, found.zone));
  const gyLand = Boolean(found && found.zone === "graveyard" && defOf(game, found.card).types.land && landsFromGraveyard(game, userId));
  const gyCast = Boolean(found && gyCastOk(game, userId, found.card, found.zone));
  const fromTop = Boolean(found && topPlayOk(game, userId, found.card, found.zone));
  if (!found || (found.zone !== "hand" && found.zone !== "command" && !flashbackOk && !foretoldOk && !impulse && !gyLand && !free && !gyCast && !fromTop)) return null;
  const def = defOf(game, found.card);
  const player = game.players[userId];
  const playing = game.phase === "playing" && !player.eliminated && !game.pendingDiscard && !game.choice && !game.manual;
  const mainPhase = game.turn.active === userId && (game.turn.phase === "main1" || game.turn.phase === "main2") && game.stack.length === 0;

  if (def.types.land) {
    const okNow = playing && (found.zone === "hand" || impulse || gyLand || fromTop) && game.priority === userId && mainPhase && !landBan(game, userId, found.zone, MECH) && game.turn.landsPlayed < 1 + (game.turn.extraLands ?? 0) + landBonus(game, player);
    return { kind: "land", ok: okNow };
  }
  const instantSpeed = def.types.instant || hasFlashFor(game, userId, def) || topPlayRules(game, userId, found.card, found.zone).some(rule => rule.flash);
  const toll = topToll(game, userId, found.card, found.zone);
  const timingOk = playing && hasWindow(game, userId) && (instantSpeed || mainPhase || (free && !found.card.freeCast.sorcery)) && !castBlock(game, userId, def, found.zone);
  let affordable = false;
  const priceless = !def.manaCost && def.rules?.suspends && !free; // keine Manakosten (Ancestral Vision)
  const gyRule = found.zone === "graveyard" && !flashbackOk && !free ? gyCostRule(game, found.card) : null;
  const extras = [...(def.rules?.additionalCost ?? []), ...(gyRule?.extras ?? [])];
  if (timingOk && !priceless) {
    const tax = found.zone === "command" ? 2 * (player.cmdCasts[id] ?? 0) : 0;
    affordable = planWithAlternatives(game, userId, def, { manaCost: free ? "" : gyRule?.mana ? gyRule.mana : flashbackOk ? def.rules.flashback : foretoldOk ? def.rules.foretell : toll !== null || hasFreeCast(game, userId, def, found.zone) ? "" : playPrice(found, userId, def), zone: found.zone, cardId: id, extraGeneric: tax - costReduction(game, def, userId, found.zone, { cardId: id }), pool: player.pool, sources: manaSources(game, userId, { def, card: found.card, zone: found.zone }) }).plan.ok;
    if (affordable && extras.length > 0 && !canPayExtras(game, userId, extras, id)) affordable = false;
    if (toll > 0 && (player.life < toll || lifeLocked(game, userId))) affordable = false;
  }
  const spell = def.rules?.spell;
  if (memo?.lean && !(timingOk && affordable)) return { kind: "spell", ok: false, timingOk, pays: [], targets: [], manual: false };
  return {
    kind: "spell",
    ok: timingOk && affordable,
    timingOk,
    pays: extras.length > 0 ? payRequirements(game, userId, extras, id) : [],
    targets: spell && !spell.modes && spell.specs.length > 0 ? targetOptions(game, kickSpecs(spell.specs, false), userId, srcOfDef(def, id)) : [],
    modes: spell?.randomMode ? undefined : spell?.modes?.map(mode => ({ label: mode.label, summary: mode.summary, targets: targetOptions(game, mode.specs, userId, srcOfDef(def, id)), manual: mode.unparsed.length > 0 })),
    ...(spell?.modes && (spell.modeCount || false) ? { modeCount: modeLimits(game, userId, spell) } : {}),
    manual: Boolean(spell && !spell.modes && spell.unparsed.length > 0)
  };
}

/** Aktivierbare Fähigkeiten einer eigenen Karte auf dem Schlachtfeld (mit gültigen Zielen). */
export function abilityOptions(game, userId, card) {
  const def = defOf(game, card);
  const owner = game.players[card.owner];
  const where = onBattlefield(game, card.id) ? "battlefield" : owner?.graveyard.includes(card.id) ? "graveyard" : owner?.hand.includes(card.id) ? "hand" : owner?.command.includes(card.id) ? "command" : null;
  const list = abilitiesOf(game, card).filter(ability => (ability.zone ?? "battlefield") === where || (ability.orCommand && where === "command"));
  const mine = card.owner === userId;
  const open = mine ? list : where === "battlefield" ? list.filter(ability => ability.anyPlayer && !ability.cost.sacrifice) : [];
  if (open.length === 0 || !game.players[userId]) return [];
  const player = game.players[userId];
  const playing = game.phase === "playing" && !player.eliminated && !game.pendingDiscard && !game.choice && !game.manual;
  const mainPhase = game.turn.active === userId && (game.turn.phase === "main1" || game.turn.phase === "main2") && game.stack.length === 0;
  return open.map(ability => {
    let okNow = playing && !(ability.anyPlayer === "opp" && mine) && !actBan(game, userId, ability, MECH) && tierOn(card, ability) && hasWindow(game, userId) && !splitSecondUp(game) && !(where === "battlefield" && (abilityLocked(game, userId, def) || cannotActivate(game, card))) && (!ability.sorcery || mainPhase) && (ability.timing !== "cast" || mainPhase || def.types.instant || hasFlashFor(game, userId, def)) && ability.effects.length + ability.unparsed.length > 0;
    if (okNow && ability.cost.tap && (card.tapped || tooFresh(game, card))) okNow = false;
    if (okNow && ability.cost.loyalty !== undefined) {
      okNow = card.loyaltyTurn !== game.turn.number && (card.counters.loyalty ?? 0) + ability.cost.loyalty >= 0;
    }
    if (okNow && ability.cost.extra && !canPayExtras(game, userId, ability.cost.extra, card.id)) okNow = false;
    if (okNow && powerUpUsed(card, ability)) okNow = false;
    if (okNow && ability.perTurn && usedThisTurn(game, card, ability) >= ability.perTurn) okNow = false;
    if (okNow && ability.activateIf && !evalCondition(game, { controller: userId, source: card.id, targets: [] }, ability.activateIf)) okNow = false;
    if (okNow && ability.cost.mill && player.library.length < ability.cost.mill) okNow = false;
    if (okNow && ability.cost.crew && !pickCrew(game, userId, card.id, ability.cost.crew)) okNow = false;
    const price = okNow ? equipManaOf(game, userId, card, ability) : "";
    if (price) {
      const sources = manaSources(game, userId, { def, ability: true, equip: ability.effects[0]?.type === "attach" && hasSubtype(defOf(game, card), "equipment"), costX: /\{X\}/.test(ability.cost.mana ?? "") }).filter(source => source.id !== card.id);
      okNow = planPayment({ manaCost: price, pool: player.pool, sources }).ok;
    }
    if (memo?.lean && !okNow) return { index: ability.index, ok: false, pays: [], targets: [], manual: false };
    return {
      index: ability.index,
      text: ability.summary || ability.text.replace(/~/g, def.name),
      costLabel: [ability.cost.tap ? "{T}" : "", ability.cost.mana, ability.cost.sacrifice ? "Opfern" : "", ability.cost.bounceSelf ? "Auf die Hand zurück" : "", ability.cost.loyaltyX ? "−{X}" : ability.cost.loyalty !== undefined ? (ability.cost.loyalty > 0 ? `+${ability.cost.loyalty}` : `${ability.cost.loyalty}`) : ""].filter(Boolean).join(", "),
      ok: okNow,
      pays: ability.cost.extra ? payRequirements(game, userId, ability.cost.extra, card.id) : [],
      targets: targetOptions(game, ability.specs, userId, srcOfDef(def, card.id)),
      manual: ability.unparsed.length > 0
    };
  });
}

let attachmentCache = null;
function attachmentMap(game) {
  if (attachmentCache?.game === game) return attachmentCache.map;
  const map = new Map();
  for (const other of Object.values(game.cards)) {
    if (!other.attachedTo) continue;
    if (!map.has(other.attachedTo)) map.set(other.attachedTo, []);
    map.get(other.attachedTo).push(other.id);
  }
  return map;
}

/** Weitere spielbare Seiten (nur für den Besitzer) und die gerade nicht sichtbare Seite für die Großansicht. */
function facesView(game, card, viewerId) {
  const base = plainBase(game, card);
  if (!base?.back || card.mask) return {};
  const hidden = card.face === "b" ? base : base.back;
  const view = base.half || base.layout === "adventure" || base.layout === "prepare" ? {} : { otherSide: { name: hidden.name, typeLine: hidden.typeLine, imageUri: hidden.imageUri } };
  if (card.owner !== viewerId) return view;
  if (card.prepared && game.cards[card.prepared]) return { ...view, faces: [cardView(game, card.prepared, viewerId, { side: true })] };
  const zone = locate(game, viewerId, card.id)?.zone;
  const faces = zone ? otherFaces(base, card, zone) : [];
  return faces.length === 0 ? view : { ...view, faces: faces.map(face => withFace(card, face, () => ({ ...cardView(game, card.id, viewerId, { side: true }), id: `${card.id}#${face}` }))).filter(item => item.play) };
}

function cardView(game, id, viewerId, { hideFace = false, side = false } = {}) {
  const card = game.cards[id];
  const def = defOf(game, card);
  const view = {
    id,
    owner: card.owner,
    tapped: card.tapped,
    counters: card.counters,
    token: card.token,
    faceDown: card.faceDown,
    damage: card.damage,
    sick: isSick(game, card),
    cmd: Boolean(card.cmd),
    ...(goadersOf(game, card).length > 0 ? { goaded: true, goadedBy: goadersOf(game, card) } : {}),
    kind: def.types.land ? "land" : def.types.creature ? "creature" : "other",
    chosenType: card.chosenType ?? null,
    attachedTo: card.attachedTo ?? null,
    attachedName: card.attachedTo && game.cards[card.attachedTo] ? nameOf(game, card.attachedTo) : null,
    attachments: (attachmentMap(game).get(id) ?? []).map(otherId => nameOf(game, otherId)),
    attacking: Boolean(game.combat?.attackers.some(a => a.id === id)),
    blocking: game.combat?.blocks.find(b => b.blocker === id)?.attacker ?? null
  };
  if (hideFace) return { ...view, kind: "other" };
  const creature = def.types.creature;
  const mana = effectiveMana(game, card);
  return {
    ...view,
    name: def.name,
    typeLine: def.typeLine,
    manaValue: def.manaValue,
    manaCost: def.manaCost,
    imageUri: def.imageUri,
    keywords: keywordsOfCard(game, card),
    power: creature ? (def.powerText !== null && def.power === null && !def.rules?.dynamicPT ? null : powerOf(game, card)) : null,
    toughness: creature ? (def.toughnessText !== null && def.toughness === null && !def.rules?.dynamicPT ? null : toughnessOf(game, card)) : null,
    abilities: (card.owner === viewerId && (onBattlefield(game, id) || onlyOwnZones(game, card.owner, id))) || (card.owner !== viewerId && !card.faceDown && onBattlefield(game, id) && (defOf(game, card).rules?.activated ?? []).some(ability => ability.anyPlayer)) ? abilityOptions(game, viewerId, card) : [],
    cycle: card.owner === viewerId ? cycleOptions(game, viewerId, card) : null,
    foretell: card.owner === viewerId ? foretellOptions(game, viewerId, card) : null,
    evoke: card.owner === viewerId ? evokeOptions(game, viewerId, card) : null,
    ...(card.owner === viewerId && def.rules?.overload ? { overload: altCostOptions(game, viewerId, card, def.rules.overload) } : {}),
    ...(card.owner === viewerId && def.rules?.kicker && game.players[viewerId]?.hand.includes(id) ? { kicker: { cost: def.rules.kicker, ...(def.rules.spell?.specs?.some(spec => spec.when) ? { targets: targetOptions(game, kickSpecs(def.rules.spell.specs, true), viewerId, srcOfDef(def, id)) } : {}),  ok: Boolean(altCostOptions(game, viewerId, card, `${def.manaCost ?? ""}${def.rules.kicker}`)?.ok), ...(def.rules.multikicker ? { multi: true } : {}) } } : {}),
    ...(card.owner === viewerId && def.rules?.altLife && game.players[viewerId]?.hand.includes(id)
      ? { altLife: { life: def.rules.altLife.life, ok: Boolean(altCostOptions(game, viewerId, card, "")?.ok) && game.players[viewerId].life >= def.rules.altLife.life && evalCondition(game, { controller: viewerId, source: id, targets: [] }, def.rules.altLife.cond) } }
      : {}),
    ...(card.owner === viewerId && def.rules?.altCosts && onlyOwnZones(game, viewerId, id) ? { altCosts: altCostViews(game, viewerId, card) } : {}),
    protector: card.protector,
    ...(side ? {} : facesView(game, card, viewerId)),
    mutate: card.owner === viewerId ? mutateOptions(game, viewerId, card) : null,
    mutated: card.mutStack ? card.mutStack.length : 0,
    rulesNotes: (def.rules?.notes ?? []).slice(0, 4).map(note => note.replace(/~/g, def.name)),
    mana: Boolean(mana),
    manaColors: mana ? [...new Set(mana.flat())] : [],
    ...(card.owner === viewerId ? { play: playOptions(game, viewerId, id) } : {})
  };
}

const onlyOwnZones = (game, userId, id) => ["hand", "command", "graveyard"].some(zone => game.players[userId]?.[zone].includes(id));

/** Sicht eines Spielers auf das Spiel. Verdeckte Karten anderer (Hand, Bibliothek, verdeckt gelegte) werden nie mitgeschickt. */
export function gameView(game, viewerId) {
  attachmentCache = null;
  attachmentCache = { game, map: attachmentMap(game) };
  try {
    return reading(() => buildGameView(game, viewerId));
  } finally {
    attachmentCache = null;
  }
}

function buildGameView(game, viewerId) {
  const players = game.seats.map(userId => {
    const p = game.players[userId];
    const mine = userId === viewerId;
    return {
      userId,
      name: p.name,
      deckName: p.deckName,
      life: p.life,
      poison: p.poison,
      energy: p.energy,
      experience: p.experience,
      ...(p.rad ? { rad: p.rad } : {}),
      speed: p.speed,
      dungeon: p.dungeon ? { name: DUNGEONS[p.dungeon.key].name, room: p.dungeon.room } : undefined,
      ring: p.ring ? { level: p.ring.level, bearer: ringBearer(game, userId) } : undefined,
      eliminated: p.eliminated,
      mulligans: p.mulligans,
      kept: p.kept,
      pool: shownPool(p),
      manaUndo: mine ? undoableTaps(game, p).map(entry => entry.id) : undefined,
      askResponse: p.askResponse,
      autoStart: mine ? p.autoStart : undefined,
      skipToTurn: mine ? Boolean(p.skipToTurn) : undefined,
      prompts: mine ? p.prompts : [],
      counts: {
        library: p.library.length,
        hand: p.hand.length,
        battlefield: p.battlefield.length,
        graveyard: p.graveyard.length,
        exile: p.exile.length,
        command: p.command.length
      },
      hand: mine
        ? p.hand.map(id => cardView(game, id, viewerId))
        : p.hand.filter(id => game.cards[id].revealed).map(id => cardView(game, id, viewerId)),
      battlefield: p.battlefield.map(id => cardView(game, id, viewerId, { hideFace: !mine && game.cards[id].faceDown })),
      graveyard: p.graveyard.map(id => cardView(game, id, viewerId)),
      exile: p.exile.map(id => cardView(game, id, viewerId, { hideFace: !mine && game.cards[id].faceDown })),
      command: p.command.map(id => cardView(game, id, viewerId)),
      phased: (p.phased ?? []).map(id => cardView(game, id, viewerId, { hideFace: !mine && game.cards[id].faceDown })),
      looking: mine && p.looking ? p.looking.map(id => cardView(game, id, viewerId)) : null,
      libraryTop: p.library.length > 0 && topVisible(game, userId, viewerId) ? cardView(game, p.library.at(-1), viewerId) : null,
      cmdDamage: p.cmdDamage,
      cmdCasts: p.cmdCasts
    };
  });
  return {
    format: game.format,
    phase: game.phase,
    you: viewerId,
    turn: game.turn,
    priority: game.priority,
    stack: game.stack.map(item => ({
      sid: item.sid,
      controller: item.controller,
      kind: item.kind,
      text: item.text ?? "",
      sourceName: item.sourceName ?? "",
      targets: (item.targets ?? []).filter(id => id && (game.players[id] || (game.cards[id] && !["hand", "library"].includes(locate(game, game.cards[id].owner, id)?.zone)) || game.stack.some(other => other.sid === id))),
      card: item.cardId ? cardView(game, item.cardId, viewerId) : null
    })),
    combat: game.combat
      ? {
          attackers: game.combat.attackers,
          blocks: game.combat.blocks,
          awaiting: game.combat.phaseWaiting ? defendersOf(game).filter(id => !game.combat.done.includes(id)) : []
        }
      : null,
    pendingDiscard: game.pendingDiscard,
    fx: game.fx.slice(-12),
    choice: game.choice
      ? {
          userId: game.choice.userId,
          kind: game.choice.kind,
          prompt: game.choice.prompt,
          min: game.choice.min,
          max: game.choice.max,
          options:
            game.choice.userId === viewerId
              ? game.choice.options.map(id => {
                  if (game.choice.labels && game.choice.labels[id]) return { id, label: game.choice.labels[id] };
                  if (game.players[id]) return { id, player: { userId: id, name: game.players[id].name } };
                  if (game.cards[id]) return { id, card: cardView(game, id, viewerId) };
                  const item = game.stack.find(entry => entry.sid === id);
                  return { id, card: item?.cardId ? cardView(game, item.cardId, viewerId) : null, spell: true };
                })
              : []
        }
      : null,
    manual: game.manual,
    monarch: game.monarch ?? null,
    initiative: game.initiative ?? null,
    dayNight: game.dayNight ?? null,
    winner: game.winner,
    startedAt: game.startedAt,
    endedAt: game.endedAt,
    players,
    log: game.log.slice(-100)
  };
}

// ---------------------------------------------------------------------------
// Aktionen
// ---------------------------------------------------------------------------

const FREE_DURING_DISCARD = new Set(["discard", "concede", "dice", "coin"]);
/** Handarbeit am Spielstand: nur erlaubt, wenn ein Kartentext nicht automatisch umgesetzt werden kann. */
const HINT_WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
const hintNumber = word => (/^\d+$/.test(word) ? Number(word) : HINT_WORDS[String(word).toLowerCase()] ?? null);

/**
 * Vorschläge für das manuelle Fenster: Aus dem nicht automatisch verstandenen Kartentext werden einfache Schritte abgeleitet.
 * Schritte ohne Ziel sind direkt ausführbare Aktionen; Schritte mit Ziel erklären, wo man klickt.
 * @returns {{ label: string, action?: object }[]}
 */
export function manualHints(text) {
  const hints = [];
  const lower = String(text ?? "").toLowerCase();
  const seen = new Set();
  const add = hint => {
    if (seen.has(hint.label) || hints.length >= 6) return;
    seen.add(hint.label);
    hints.push(hint);
  };
  let m;
  const drawRe = /\b(?:you )?draws? (a|an|one|two|three|four|five|six|seven|\d+) cards?\b/g;
  while ((m = drawRe.exec(lower))) {
    const n = hintNumber(m[1]);
    if (n) add({ label: `${n} Karte${n === 1 ? "" : "n"} ziehen`, action: { type: "draw", count: n } });
  }
  const gainRe = /\byou gain (\d+) life\b/g;
  while ((m = gainRe.exec(lower))) add({ label: `${m[1]} Leben erhalten`, action: { type: "life", delta: Number(m[1]) } });
  const loseRe = /\byou lose (\d+) life\b/g;
  while ((m = loseRe.exec(lower))) add({ label: `${m[1]} Leben verlieren`, action: { type: "life", delta: -Number(m[1]) } });
  const millRe = /\bmill (a|one|two|three|four|five|\d+) cards?\b/g;
  while ((m = millRe.exec(lower))) {
    const n = hintNumber(m[1]);
    if (n) add({ label: `${n} Karte${n === 1 ? "" : "n"} millen`, action: { type: "mill", count: n } });
  }
  const tokenRe = /\bcreate (a|an|one|two|three|four|\d+) (?:tapped )?(\d+)\/(\d+) [a-z ]*?([a-z]+) (?:artifact )?creature tokens?/g;
  while ((m = tokenRe.exec(lower))) {
    const n = hintNumber(m[1]) ?? 1;
    const name = `${m[4][0].toUpperCase()}${m[4].slice(1)} ${m[2]}/${m[3]}`;
    add({ label: `${n > 1 ? `${n}× ` : ""}Spielstein ${name} erzeugen`, action: { type: "token", name }, repeat: n });
  }
  const namedRe = /\bcreate (a|an|one|two|three|\d+) (?:tapped )?(treasure|food|clue|gold|map|lander|blood|powerstone) tokens?/g;
  while ((m = namedRe.exec(lower))) {
    const n = hintNumber(m[1]) ?? 1;
    const name = m[2][0].toUpperCase() + m[2].slice(1);
    add({ label: `${n > 1 ? `${n}× ` : ""}${name}-Spielstein erzeugen`, action: { type: "token", name }, repeat: n });
  }
  if ((m = lower.match(/\b(?:scry|look at the top) (a|one|two|three|four|five|six|\d+)\b/))) {
    const n = hintNumber(m[1]);
    if (n) add({ label: `Oberste ${n} Karte${n === 1 ? "" : "n"} ansehen`, action: { type: "look", count: n } });
  }
  if (/\bdeals? (?:\d+|x|that much) damage\b/.test(lower)) add({ label: "Schaden: Kreatur rechtsklicken → „Schaden“, Spieler über die Lebenspunkte" });
  if (/\b(destroy|exile|return [^.]* to (?:its|their) owner's hand)\b/.test(lower)) add({ label: "Zerstören, Exil oder Hand: Karte rechtsklicken → passende Zone" });
  if (/\+1\/\+1 counters?|-1\/-1 counters?|counters? on\b/.test(lower)) add({ label: "Marker: Kreatur rechtsklicken → Marker hinzufügen/entfernen" });
  if (/\bsearch your library\b/.test(lower)) add({ label: "Bibliothek durchsuchen: Bibliothek anklicken → ansehen", action: { type: "look", count: "all" } });
  if (/\b(tap|untap)\b/.test(lower)) add({ label: "Tappen/Enttappen: Karte rechtsklicken" });
  return hints;
}

const MANUAL_ACTIONS = new Set([
  "draw", "mill", "shuffle", "look", "closeLook", "move", "tap", "untapAll", "flip", "reveal", "counter", "token",
  "life", "pcounter", "cmddmg", "pool", "ability", "counterSpell", "damage", "moveOther"
]);

/**
 * Wendet eine Aktion eines Spielers an und verändert dabei `game`.
 * @returns {{ ok: true } | { ok: false, error: string }}
 */
export function applyAction(game, userId, action, { random = Math.random, now = Date.now() } = {}) {
  // „c12#b“: die Rückseite der Karte c12 (so meldet sie die Kartenansicht)
  if (isObject(action) && typeof action.id === "string" && /#(?:b|ab)$/.test(action.id)) {
    const [id, face] = action.id.split("#");
    return applyAction(game, userId, { ...action, id, face }, { random, now });
  }
  const player = game.players[userId];
  if (!player) return fail("Du bist nicht Teil dieses Spiels.");
  if (!isObject(action) || typeof action.type !== "string") return fail("Ungültige Aktion.");
  if (game.phase === "ended") return fail("Das Spiel ist beendet.");
  if (player.eliminated) return fail("Du bist ausgeschieden.");

  if (game.phase === "mulligan") return mulliganAction(game, userId, action, random, now);

  if (game.pendingDiscard && !FREE_DURING_DISCARD.has(action.type)) {
    return fail(
      game.pendingDiscard.userId === userId
        ? `Du musst zuerst ${game.pendingDiscard.count} Karte${game.pendingDiscard.count === 1 ? "" : "n"} abwerfen.`
        : "Warte, bis der aktive Spieler seine Karten abgeworfen hat."
    );
  }

  if (game.choice && action.type !== "choose" && !["concede", "dice", "coin"].includes(action.type)) {
    return fail(game.choice.userId === userId ? "Triff zuerst die offene Auswahl." : `${game.players[game.choice.userId].name} trifft gerade eine Auswahl.`);
  }
  // Liegt neben dem manuellen Fenster noch eine Auswahl offen, geht sie vor (sonst blockieren sich beide)
  if (game.manual && !(game.choice && action.type === "choose") && !MANUAL_ACTIONS.has(action.type) && !["manualDone", "concede", "dice", "coin"].includes(action.type)) {
    return fail(game.manual.userId === userId ? "Setze zuerst den Kartentext um und bestätige mit „Fertig“." : `${game.players[game.manual.userId].name} setzt gerade einen Kartentext manuell um.`);
  }
  if (MANUAL_ACTIONS.has(action.type) && game.manual?.userId !== userId) {
    return fail("Das regelt das Spiel automatisch. Manuell eingreifen kannst du nur, wenn ein Kartentext nicht automatisch umgesetzt werden kann.");
  }

  const result = handleAction(game, userId, action, random, now);
  if (result.ok && game.phase === "playing") {
    checkStateBased(game, now);
    flushTriggers(game);
    for (const id of game.seats) checkElimination(game, id, now);
    // Auslöser und Zauber auf dem Stapel lösen sich auf, sobald niemand mehr antworten kann.
    if (game.phase === "playing" && game.stack.length > 0) settle(game, random, now);
  }
  pruneManaTaps(game);
  repairGame(game);
  return result;
}

function handleAction(game, userId, action, random, now) {
  const player = game.players[userId];
  switch (action.type) {
    case "draw": {
      const count = isInt(action.count) ? clampInt(action.count, 1, 20) : 1;
      const drawn = drawCards(game, userId, count);
      addLog(game, `${player.name} zieht ${drawn === 1 ? "eine Karte" : `${drawn} Karten`}.`);
      return ok();
    }
    case "mill": {
      const count = isInt(action.count) ? clampInt(action.count, 1, 50) : 1;
      const names = [];
      for (let i = 0; i < count && player.library.length > 0; i += 1) {
        const id = player.library.pop();
        player.graveyard.push(id);
        names.push(nameOf(game, id));
      }
      addLog(game, `${player.name} millt ${names.length} Karte${names.length === 1 ? "" : "n"}: ${names.join(", ") || "–"}.`);
      return ok();
    }
    case "shuffle":
      shuffle(player.library, random);
      player.looking = null;
      addLog(game, `${player.name} mischt die Bibliothek.`);
      return ok();
    case "look": {
      const all = action.count === "all";
      const count = all ? player.library.length : isInt(action.count) ? clampInt(action.count, 1, 50) : 0;
      if (!all && count < 1) return fail("Anzahl fehlt.");
      player.looking = player.library.slice(-count).reverse(); // oberste zuerst
      addLog(
        game,
        all ? `${player.name} durchsucht die Bibliothek.` : `${player.name} sieht sich die obersten ${Math.min(count, player.library.length)} Karten der Bibliothek an.`
      );
      return ok();
    }
    case "closeLook":
      player.looking = null;
      return ok();
    case "move":
      return moveAction(game, userId, action);
    case "tap": {
      // im manuellen Fenster auch Karten der Gegner (z. B. „Tap target creature“)
      const card = game.cards[action.id];
      if (!card || !onBattlefield(game, card.id)) return fail("Diese Karte liegt nicht auf dem Schlachtfeld.");
      card.tapped = typeof action.tapped === "boolean" ? action.tapped : !card.tapped;
      return ok();
    }
    case "untapAll":
      for (const id of player.battlefield) game.cards[id].tapped = false;
      addLog(game, `${player.name} enttappt alle Permanents.`);
      return ok();
    case "flip": {
      const found = locate(game, userId, action.id);
      if (!found || (found.zone !== "battlefield" && found.zone !== "exile")) return fail("Diese Karte kann nicht umgedreht werden.");
      found.card.faceDown = !found.card.faceDown;
      addLog(game, `${player.name} dreht eine Karte ${found.card.faceDown ? "verdeckt" : `auf (${nameOf(game, found.card.id)})`}.`);
      return ok();
    }
    case "reveal": {
      const found = locate(game, userId, action.id);
      if (!found || found.zone !== "hand") return fail("Nur Handkarten können gezeigt werden.");
      found.card.revealed = !found.card.revealed;
      addLog(game, found.card.revealed ? `${player.name} zeigt ${nameOf(game, found.card.id)}.` : `${player.name} versteckt eine Handkarte wieder.`);
      return ok();
    }
    case "counter":
      return counterAction(game, userId, action);
    case "token":
      return tokenAction(game, userId, action);
    case "life": {
      let delta;
      if (isInt(action.set)) delta = clampInt(action.set, -999, 999) - player.life;
      else if (isInt(action.delta)) delta = clampInt(action.delta, -999, 999);
      else return fail("Ungültige Lebenspunkte.");
      if (delta === 0) return ok();
      player.life += delta;
      addLog(game, `${player.name}: Leben ${delta > 0 ? "+" : ""}${delta} (jetzt ${player.life}).`);
      return ok();
    }
    case "pcounter": {
      if (!PLAYER_COUNTERS.includes(action.kind) || !isInt(action.delta) || action.delta === 0 || Math.abs(action.delta) > 20) {
        return fail("Ungültiger Spielermarker.");
      }
      player[action.kind] = Math.max(0, player[action.kind] + action.delta);
      addLog(game, `${player.name}: ${PLAYER_LABELS[action.kind]} ${action.delta > 0 ? "+" : ""}${action.delta} (jetzt ${player[action.kind]}).`);
      return ok();
    }
    case "cmddmg": {
      const source = game.players[action.from];
      if (!source || action.from === userId) return fail("Ungültiger Kommandant.");
      if (game.format !== "commander") return fail("Kommandantenschaden gibt es nur bei Commander.");
      if (!isInt(action.delta) || action.delta === 0 || Math.abs(action.delta) > 21) return fail("Ungültiger Schaden.");
      const next = Math.max(0, (player.cmdDamage[action.from] ?? 0) + action.delta);
      player.cmdDamage[action.from] = next;
      addLog(game, `${player.name} erhält Kommandantenschaden von ${source.name}: ${next} insgesamt.`);
      return ok();
    }
    case "dice": {
      const sides = isInt(action.sides) ? clampInt(action.sides, 2, 100) : 6;
      addLog(game, `${player.name} würfelt W${sides}: ${1 + Math.floor(random() * sides)}.`);
      return ok();
    }
    case "coin":
      addLog(game, `${player.name} wirft eine Münze: ${random() < 0.5 ? "Kopf" : "Zahl"}.`);
      return ok();
    case "askResponse":
      if (typeof action.value !== "boolean") return fail("Ungültige Einstellung.");
      player.askResponse = action.value;
      return ok();
    case "tapMana":
      return tapManaAction(game, userId, action);
    case "untapMana":
      return untapManaAction(game, userId, action);
    case "damage": {
      // Handarbeit (nur im manuellen Fenster): Schaden auf einer beliebigen Kreatur markieren oder entfernen
      const card = game.cards[action.id];
      if (!card || !onBattlefield(game, card.id) || !defOf(game, card).types.creature) return fail("Schaden geht nur auf Kreaturen im Spiel.");
      if (!isInt(action.delta) || action.delta === 0 || Math.abs(action.delta) > 99) return fail("Ungültiger Schaden.");
      card.damage = Math.max(0, card.damage + action.delta);
      addLog(game, `${player.name}: ${nameOf(game, card.id)} ${action.delta > 0 ? `erhält ${action.delta} Schaden` : `verliert ${-action.delta} Schaden`} (von Hand).`);
      return ok();
    }
    case "moveOther": {
      // Handarbeit: eine beliebige Karte auf dem Schlachtfeld zerstören, exilieren oder zurück auf die Hand ihres Besitzers schicken
      const card = game.cards[action.id];
      if (!card || !onBattlefield(game, card.id)) return fail("Die Karte liegt nicht auf dem Schlachtfeld.");
      if (!["graveyard", "exile", "hand"].includes(action.to)) return fail("Unbekannte Zone.");
      addLog(game, `${player.name} schickt ${nameOf(game, card.id)} ${action.to === "graveyard" ? "auf den Friedhof" : action.to === "exile" ? "ins Exil" : "zurück auf die Hand"} (von Hand).`);
      if (action.to === "graveyard") toGraveyard(game, card);
      else leaveTo(game, card, action.to);
      return ok();
    }
    case "pool": {
      if (!["W", "U", "B", "R", "G", "C"].includes(action.color) || !isInt(action.delta) || action.delta === 0 || Math.abs(action.delta) > 5) {
        return fail("Ungültige Manaangabe.");
      }
      noteManaSpent(player, action.color, -action.delta);
      player.pool[action.color] = Math.min(99, Math.max(0, player.pool[action.color] + action.delta));
      return ok();
    }
    case "playLand":
      return playLandAction(game, userId, action);
    case "cast": {
      const result = castAction(game, userId, action);
      if (result.ok) {
        flushTriggers(game); // Auslöser auf das Wirken (z. B. „Whenever an opponent casts a spell“) liegen über dem Zauber
        settle(game, random, now); // löst sich von selbst auf, wenn niemand antworten kann
      }
      return result;
    }
    case "ability": {
      if (game.priority !== userId) return fail("Du hast gerade keine Priorität.");
      const text = typeof action.text === "string" ? action.text.replace(/[\n\r]+/g, " ").trim().slice(0, 100) : "";
      if (!text) return fail("Beschreibung der Fähigkeit fehlt.");
      if (game.stack.length >= MAX_STACK) return fail("Der Stapel ist voll.");
      game.stack.push({ sid: newId(game, "s"), kind: "ability", controller: userId, text, cardId: null });
      game.priority = userId;
      game.passed = [];
      addLog(game, `${player.name} legt eine Fähigkeit auf den Stapel: ${text}`);
      return ok();
    }
    case "skipToTurn":
      if (typeof action.value !== "boolean") return fail("Ungültige Einstellung.");
      if (action.value && (game.phase !== "playing" || game.turn.active === userId)) return fail("Das geht nur, während andere am Zug sind.");
      player.skipToTurn = action.value && !hitsPlayer(game, userId, game.stack.at(-1));
      // Wartet das Spiel gerade auf diesen Spieler, passt er sofort
      if (player.skipToTurn && game.priority === userId && !game.choice && !game.manual && !game.pendingDiscard && !(game.combat?.phaseWaiting && game.stack.length === 0) && !game.passed.includes(userId)) {
        game.passed.push(userId);
        settle(game, random, now);
      }
      return ok();
    case "autoStart":
      if (typeof action.value !== "boolean") return fail("Ungültige Einstellung.");
      player.autoStart = action.value;
      return ok();
    case "drawStep": {
      if (game.turn.active !== userId || game.turn.phase !== "draw") return fail("Karten ziehst du im Zieh-Schritt deines Zuges.");
      if (game.turn.drawBlocked) return fail("Der Startspieler zieht im ersten Zug keine Karte.");
      if (game.turn.drawn) return fail("Du hast in diesem Zug bereits gezogen.");
      game.turn.drawStepFirst = true;
      const drawn = drawCards(game, userId, 1);
      game.turn.drawn = true;
      game.turn.drew = drawn > 0;
      addLog(game, drawn ? `${player.name} zieht eine Karte.` : `${player.name} kann keine Karte ziehen (Bibliothek leer).`);
      enterPhase(game, "main1"); // nach dem Ziehen geht es automatisch weiter
      return ok();
    }
    case "choose":
      return chooseAction(game, userId, action, random, now);
    case "foretell":
      return foretellAction(game, userId, action);
    case "cycle": {
      const result = cycleAction(game, userId, action);
      if (result.ok) settle(game, random, now);
      return result;
    }
    case "activate": // Auslöser („Whenever you activate an ability“) kommen über die Fähigkeit auf den Stapel; `applyAction` verrechnet danach
      return activateAction(game, userId, action);
    case "manualDone":
      if (game.manual?.userId !== userId) return fail("Es gibt nichts zu bestätigen.");
      game.manual = null;
      addLog(game, `${player.name} hat den Kartentext umgesetzt.`);
      settle(game, random, now);
      return ok();
    case "pass": {
      if (game.priority !== userId) return fail("Du hast gerade keine Priorität.");
      if (game.turn.phase === "draw" && game.turn.active === userId && !game.turn.drawn && !game.turn.drawBlocked && game.stack.length === 0) {
        return fail("Ziehe zuerst eine Karte: Klicke auf deine Bibliothek.");
      }
      if (game.turn.phase === "attackers" && game.turn.active === userId && !game.combat && game.stack.length === 0) {
        const gap = attackGap(game, userId, []);
        if (gap) return fail(gap);
      }
      game.passed.push(userId);
      settle(game, random, now);
      return ok();
    }
    case "counterSpell": {
      if (game.priority !== userId) return fail("Du hast gerade keine Priorität.");
      const index = game.stack.findIndex(item => item.sid === action.sid);
      if (index === -1) return fail("Dieser Zauber liegt nicht (mehr) auf dem Stapel.");
      const [item] = game.stack.splice(index, 1);
      if (item.cardId && game.cards[item.cardId]) {
        const card = game.cards[item.cardId];
        addLog(game, `${nameOf(game, card.id)} wird neutralisiert.`);
        toGraveyard(game, card, "stack");
        offerCommanderReturn(game, card, "graveyard");
      } else addLog(game, `Eine Fähigkeit wird neutralisiert: ${item.text}`);
      game.passed = [];
      return ok();
    }
    case "declareAttackers":
      return declareAttackersAction(game, userId, action, random, now);
    case "declareBlockers":
      return declareBlockersAction(game, userId, action);
    case "endTurn": {
      if (game.turn.active !== userId) return fail("Du bist nicht am Zug.");
      if (game.stack.length > 0) return fail("Der Stapel muss zuerst aufgelöst werden.");
      if (game.combat?.phaseWaiting) return fail("Der Kampf läuft noch (Blocker werden bestimmt).");
      game.combat = null;
      game.turn.phase = "end";
      game.passed = [];
      clearPools(game);
      advanceStep(game, now, random);
      settle(game, random, now);
      return ok();
    }
    case "discard": {
      const pending = game.pendingDiscard;
      if (!pending || pending.userId !== userId) return fail("Du musst gerade nichts abwerfen.");
      const ids = Array.isArray(action.ids) ? action.ids : [];
      if (new Set(ids).size !== pending.count || ids.length !== pending.count) {
        return fail(`Wähle genau ${pending.count} Karte${pending.count === 1 ? "" : "n"} zum Abwerfen.`);
      }
      for (const id of ids) if (!player.hand.includes(id)) return fail("Diese Karte ist nicht in deiner Hand.");
      for (const id of ids) {
        player.hand.splice(player.hand.indexOf(id), 1);
        player.graveyard.push(id);
      }
      addLog(game, `${player.name} wirft ${ids.length} Karte${ids.length === 1 ? "" : "n"} ab: ${ids.map(id => nameOf(game, id)).join(", ")}.`);
      game.pendingDiscard = null;
      finishTurn(game);
      return ok();
    }
    case "commanderZone": {
      const prompt = player.prompts.find(item => item.id === action.id);
      if (!prompt) return fail("Dazu gibt es keine offene Frage.");
      player.prompts = player.prompts.filter(item => item.id !== action.id);
      if (action.yes === true) {
        const found = locate(game, userId, action.id);
        if (!found || found.zone === "command" || found.zone === "battlefield") return ok();
        player[found.zone].splice(found.index, 1);
        resetCardState(found.card);
        player.command.push(found.card.id);
        addLog(game, `${player.name} legt ${nameOf(game, found.card.id)} in die Kommandozone.`);
      }
      return ok();
    }
    case "concede":
      eliminate(game, userId, "aufgegeben", now, random);
      return ok();
    default:
      return fail("Unbekannte Aktion.");
  }
}

function counterAction(game, userId, action) {
  let found = locate(game, userId, action.id);
  if (!found && game.cards[action.id] && onBattlefield(game, action.id)) {
    const owner = game.players[game.cards[action.id].owner];
    found = { zone: "battlefield", index: owner.battlefield.indexOf(action.id), card: game.cards[action.id], player: owner };
  }
  if (!found || (found.zone !== "battlefield" && found.zone !== "command")) return fail("Marker gehen nur auf Karten im Spiel.");
  const kind = typeof action.kind === "string" ? action.kind.trim().slice(0, 20) : "";
  if (!kind || !isInt(action.delta) || action.delta === 0 || Math.abs(action.delta) > MAX_COUNTERS) return fail("Ungültiger Marker.");
  const counters = found.card.counters;
  const next = Math.min(MAX_COUNTERS, Math.max(0, (counters[kind] ?? 0) + action.delta));
  if (action.delta > 0) found.card.counterTurn = game.turn.number;
  if (next === 0) delete counters[kind];
  else counters[kind] = next;
  if (Object.keys(counters).length > 6) {
    delete counters[kind];
    return fail("Höchstens 6 verschiedene Markerarten je Karte.");
  }
  // +1/+1 und -1/-1 heben sich auf
  const both = Math.min(counters["+1/+1"] ?? 0, counters["-1/-1"] ?? 0);
  if (both > 0) {
    for (const key of ["+1/+1", "-1/-1"]) {
      counters[key] -= both;
      if (counters[key] === 0) delete counters[key];
    }
  }
  return ok();
}

function tokenAction(game, userId, action) {
  const player = game.players[userId];
  const name = typeof action.name === "string" ? action.name.replace(/[^\p{L}\p{N} /+*'.,:-]/gu, "").trim().slice(0, 40) : "";
  if (!name) return fail("Name des Spielsteins fehlt.");
  const stats = name.match(/(\d+)\/(\d+)/);
  const id = createToken(game, userId, { name, power: stats ? Number(stats[1]) : null, toughness: stats ? Number(stats[2]) : null }, { manual: true });
  if (!id) return fail(`Höchstens ${MAX_TOKENS} Spielsteine je Spieler.`);
  addLog(game, `${player.name} erzeugt einen Spielstein: ${name}.`);
  return ok();
}

function tapManaAction(game, userId, action) {
  const found = locate(game, userId, action.id);
  if (!found || found.zone !== "battlefield") return fail("Diese Karte liegt nicht auf deinem Schlachtfeld.");
  const def = defOf(game, found.card);
  if (!effectiveMana(game, found.card)) return fail("Diese Karte erzeugt kein einfaches Mana.");
  if (found.card.tapped) return fail("Diese Karte ist bereits getappt.");
  if (isSick(game, found.card)) return fail("Diese Kreatur ist noch beschwörungsmüde.");
  if (cannotActivate(game, found.card, true)) return fail("Die Fähigkeiten dieser Karte können gerade nicht aktiviert werden.");
  if (abilityLocked(game, userId, def)) return fail("Während des Zuges dieses Gegners darfst du diese Fähigkeiten nicht aktivieren.");
  // Von Hand getapptes Mana liegt im Pool und kann nicht mehr beschränkt werden: beschränkte Fähigkeiten bezahlt nur das Wirken selbst
  const alts = manaAlternatives(game, found.card, null);
  if (alts.length === 0) return fail("Dieses Mana ist gerade nicht verfügbar oder nur für bestimmte Zauber nutzbar – beim Wirken tappt das Spiel die Karte selbst.");
  const wanted = typeof action.color === "string" ? action.color : null;
  const colors = new Set(alts.flatMap(alt => alt.units.flat()));
  const alt = colors.size === 1 ? alts[0] : alts.find(entry => entry.units.some(options => options.includes(wanted)));
  if (!alt) return fail("Bitte eine Manafarbe wählen.");
  const additions = alt.units.map(options => (options.includes(wanted) ? wanted : options[0]));
  if (alt.units.some(options => options.length > 1 && !options.includes(wanted))) return fail("Bitte eine Manafarbe wählen.");
  const costs = additions.map(color => alt.side?.[color]).find(Boolean);
  tapSources(game, { tap: [found.card.id], side: costs ? { [found.card.id]: costs } : {} });
  for (const color of additions) found.player.pool[color] += 1;
  if (costs?.rider) found.player.manaRiders = [...(found.player.manaRiders ?? []), { color: additions[0], rider: costs.rider, id: found.card.id }];
  // Zurücknehmen geht nur ohne Nebenwirkung: kein Schaden, kein geopferter Schatz, kein vorgemerkter Bonus
  const sideEffect = Boolean(costs && (costs.after || costs.damage || costs.gain || costs.freeze));
  if (!sideEffect && !gameUses(game, "tapWatch", rules => (rules.watches ?? []).some(event => event === "w:mana" || event === "w:tapped" || event === "becomesTapped")) && !def.rules?.manaRider && !(found.card.token && def.rules?.sacMana)) {
    const taps = (found.player.manaTaps ??= { entries: [], credit: {} });
    taps.entries.push({ id: found.card.id, colors: additions });
    for (const color of additions) taps.credit[color] = (taps.credit[color] ?? 0) + 1;
  }
  spendSacrificial(game, [found.card.id]);
  return ok();
}

const playLandAction = (game, userId, action) => playFace(game, userId, action, () => playLandSide(game, userId, action));

/** Zusätzliche Länder je Zug: eigene Karten und „Each player may play an additional land …“. */
const landBonus = (game, player) => player.battlefield.reduce((sum, id) => sum + (defOf(game, game.cards[id]).rules?.extraLand ?? 0), 0) +
  game.seats.flatMap(id => game.players[id].battlefield).reduce((sum, id) => sum + (defOf(game, game.cards[id]).rules?.extraLandAll ?? 0), 0);

function playLandSide(game, userId, action) {
  if (game.priority !== userId) return fail("Du hast gerade keine Priorität.");
  const found = locate(game, userId, action.id);
  const fromElsewhere = found && ((found.zone === "exile" && impulseOk(game, userId, found.card, "exile")) || (found.zone === "graveyard" && landsFromGraveyard(game, userId)) || topPlayOk(game, userId, found.card, found.zone));
  if (!found || (found.zone !== "hand" && !fromElsewhere)) return fail("Das Land muss in deiner Hand sein.");
  if (!defOf(game, found.card).types.land) return fail("Das ist kein Land.");
  if (game.turn.active !== userId || (game.turn.phase !== "main1" && game.turn.phase !== "main2") || game.stack.length > 0) {
    return fail("Länder spielst du nur in deiner Hauptphase bei leerem Stapel.");
  }
  const extraLands = (game.turn.extraLands ?? 0) + landBonus(game, found.player);
  if (landBan(game, userId, found.zone, MECH)) return fail("Ein Effekt verbietet dir gerade, Länder zu spielen.");
  if (game.turn.landsPlayed >= 1 + extraLands) return fail("Du hast in diesem Zug schon ein Land gespielt (mit „Manuell bewegen“ trotzdem möglich).");
  found.player[found.zone].splice(found.index, 1);
  found.card.playUntil = undefined;
  if (found.zone === "exile") delete found.card.faceDown;
  found.card.playBy = undefined;
  delete found.card.onAdventure;
  found.player.battlefield.push(found.card.id);
  found.card.landFrom = found.zone;
  found.card.landPlayed = true;
  if (found.zone === "graveyard") found.player.graveLandTurn = game.turn.number;
  enterBattlefield(game, found.card);
  game.turn.landsPlayed += 1;
  fireGlobal(game, "landPlayed", found.card);
  emit(game, "w:play", { card: found.card, player: userId, zone: found.zone });
  addLog(game, `${found.player.name} spielt ${nameOf(game, found.card.id)}.`);
  return ok();
}

/** Führt `run` aus, während die Karte die andere Seite zeigt; bei Misserfolg (oder bloßer Ansicht) gilt wieder die alte. */
function withFace(card, face, run, keep) {
  return unremembered(() => faced(card, face, run, keep));
}
function faced(card, face, run, keep = () => false) {
  const before = { face: card.face, shaped: card.shaped };
  card.face = face;
  delete card.shaped;
  const result = run();
  if (keep(result)) return result;
  for (const key of ["face", "shaped"]) {
    if (before[key] === undefined) delete card[key];
    else card[key] = before[key];
  }
  return result;
}
/** Seite prüfen und dann wirken bzw. als Land spielen; Split-Zauber ohne Angabe gelten als linke Hälfte. */
function playFace(game, userId, action, run) {
  const card = game.cards[action.id];
  const base = card && plainBase(game, card);
  const zone = card ? locate(game, userId, action.id)?.zone : null;
  const face = action.face ?? (base?.half && zone && zone !== "battlefield" && !card.face ? "a" : undefined);
  if (face === undefined) return run();
  if (!zone || (face !== "a" && !otherFaces(base, card, zone).includes(face)) || (face === "a" && !base.half)) return fail("Diese Seite kannst du hier nicht spielen.");
  return withFace(card, face, run, result => result.ok);
}
const castAction = (game, userId, action) => playFace(game, userId, action, () => castSide(game, userId, action));

function castSide(game, userId, action) {
  const card = game.cards[action.id];
  const zone = isInt(action.alt) && card ? locate(game, userId, action.id)?.zone : null;
  const rule = zone && zone !== "battlefield" ? defOf(game, card).rules?.altCosts?.[action.alt] ?? null : null;
  if (rule && !altZoneOk(rule, zone)) return fail("Diese alternativen Kosten gibt es hier nicht.");
  if (!rule?.face) return castCard(game, userId, action, rule);
  card.mask = rule.face; // Prototype, Bestow, Morph: schon als Zauber gilt die andere Gestalt
  const result = castCard(game, userId, action, rule);
  if (!result.ok) delete card.mask;
  return result;
}

/** Kopien beim Wirken (Replicate, Casualty, Conspire) als Auslöser; für jede darf ihr Spieler neue Ziele wählen. */
/** Legt `n` Kopien eines Stapeleintrags (Zauber oder Fähigkeit) auf den Stapel und gibt ihre Stapel-Ids zurück. */
function copyOnStack(game, original, controller, n, mods) {
  const made = [];
  for (let i = 0; i < n && game.stack.length < MAX_STACK; i += 1) {
    const copy = { ...original, sid: newId(game, "s"), controller, copy: true, targets: [...(original.targets ?? [])], ...(mods ? { copyMods: mods } : {}) };
    game.stack.push(copy);
    made.push(copy.sid);
  }
  if (made.length > 0) game.passed = [];
  return made;
}

function queueCopies(game, userId, item, n, name) {
  game.triggerQueue.push({ controller: userId, source: item.cardId, sourceName: name, trigger: { event: "cast", text: "Kopie", effects: [{ type: "copyCast", sid: item.sid, n }], specs: [], unparsed: [], summary: `Kopiert den Zauber ${n}×.` } });
}

function castCard(game, userId, action, altRule) {
  const player = game.players[userId];
  if (!hasWindow(game, userId)) return fail("Du hast gerade keine Priorität.");
  const found = locate(game, userId, action.id);
  const def = found ? defOf(game, found.card) : null;
  const flashback = Boolean(found && found.zone === "graveyard" && def?.rules?.flashback);
  const foretold = Boolean(found && found.zone === "exile" && found.card.foretoldTurn !== undefined && def?.rules?.foretell);
  if (foretold && found.card.foretoldTurn >= game.turn.number) return fail("Vorhergesagte Karten kannst du erst in einem späteren Zug wirken.");
  const impulse = Boolean(found && impulseOk(game, userId, found.card, found.zone));
  const free = Boolean(found && freeCastOk(game, userId, found.card, found.zone));
  const gyCast = Boolean(found && (gyCastOk(game, userId, found.card, found.zone) || topPlayOk(game, userId, found.card, found.zone)));
  const lentRule = found?.zone === "graveyard" && !flashback && !free && !defOf(game, found.card).rules?.gyCast && game.players[userId].gyOpenTurn !== game.turn.number && found.card.gyPermit?.turn !== game.turn.number ? lentGrave(game, userId, found.card, MECH) : null;
  const gyOnce = !lentRule && found && found.zone === "graveyard" && !defOf(game, found.card).rules?.gyCast && !flashback ? gyOncePermission(game, userId, found.card) : null;
  const blocked = def ? castBlock(game, userId, def, found.zone) : null;
  if (blocked) return fail(blocked);
  if (!found || !def || (found.zone !== "hand" && found.zone !== "command" && !flashback && !foretold && !impulse && !free && !gyCast && !altRule)) {
    return fail("Zaubern kannst du nur aus der Hand, der Kommandozone, (mit Rückblende) aus dem Friedhof oder (vorhergesagt) aus dem Exil.");
  }
  if (def.types.land) return fail("Länder werden mit „Land spielen“ gelegt.");
  if (!def.manaCost && def.rules?.suspends && !altRule && !free) return fail("Diese Karte hat keine Manakosten und kann so nicht gewirkt werden.");
  const instantSpeed = altTiming(game, userId, found.card, altRule) ?? (def.types.instant || hasFlashFor(game, userId, def) || topPlayRules(game, userId, found.card, found.zone).some(rule => rule.flash));
  const mainPhase = game.turn.active === userId && (game.turn.phase === "main1" || game.turn.phase === "main2") && game.stack.length === 0;
  if (altRule?.timing && !instantSpeed) return fail("Diese Wirkweise ist gerade nicht möglich.");
  if (!instantSpeed && !mainPhase && !(free && !found.card.freeCast?.sorcery)) {
    return fail("Dieser Zauber geht nur in deiner Hauptphase bei leerem Stapel (Sofortzauber und Blitz jederzeit).");
  }
  if (game.stack.length >= MAX_STACK) return fail("Der Stapel ist voll.");
  const freeInfo = free ? found.card.freeCast : null;
  if (freeInfo) for (const other of Object.values(game.cards)) if (other.freeCast?.group === freeInfo.group) delete other.freeCast; // nur eine Karte je Erlaubnis
  const spellRules = altRule?.spell ?? def.rules?.spell;
  let activeRules = spellRules;
  let mode = null;
  let modeList = null;
  if (spellRules?.modes && Array.isArray(action.modes)) {
    const limits = modeLimits(game, userId, spellRules);
    modeList = [...new Set(action.modes.filter(index => Number.isInteger(index) && spellRules.modes[index]))];
    if (modeList.length < limits.min || modeList.length > limits.max) return fail(limits.min === limits.max ? `Wähle genau ${limits.min} Modi.` : `Wähle ${limits.min} bis ${limits.max} Modi.`);
    activeRules = combineModes(spellRules.modes, modeList);
  } else if (spellRules?.modes && spellRules.randomMode) {
    mode = Math.floor(Math.random() * spellRules.modes.length); // „Choose one at random“ (Modi ohne Ziele)
    activeRules = spellRules.modes[mode];
    addLog(game, `${def.name}: Zufallsmodus „${activeRules.label}“.`);
  } else if (spellRules?.modes) {
    mode = action.mode;
    if (!Number.isInteger(mode) || !spellRules.modes[mode]) return fail("Wähle zuerst einen Modus für diesen Zauber.");
    activeRules = spellRules.modes[mode];
  }
  const overloaded = action.overload === true && Boolean(def.rules?.overload) && found.zone === "hand";
  const altLifeOk = action.altLife === true && Boolean(def.rules?.altLife) && found.zone === "hand";
  if (altLifeOk && !evalCondition(game, { controller: userId, source: found.card.id, targets: [] }, def.rules.altLife.cond)) return fail("Die Bedingung für die alternativen Kosten ist nicht erfüllt.");
  if (altLifeOk && player.life < def.rules.altLife.life) return fail("Nicht genug Leben für die alternativen Kosten.");
  // weitere alternative Kosten (Force of Will, Evoke mit Karte, Dash …)
  if (isInt(action.alt) && !altRule) return fail("Diese alternativen Kosten gibt es nicht.");
  if (altRule?.cond && !evalCondition(game, { controller: userId, source: found.card.id, targets: [] }, altRule.cond)) return fail("Die Bedingung für die alternativen Kosten ist nicht erfüllt.");
  if (altLifeOk && lifeLocked(game, userId)) return fail("Deine Lebenspunkte können sich gerade nicht ändern.");
  const gyRule = found.zone === "graveyard" && !flashback && !free && !altRule ? gyCostRule(game, found.card) : null;
  const specs = overloaded ? [] : kickSpecs(activeRules?.specs ?? [], altRule?.kick || (def.rules?.kicker && action.kicked));
  if (Array.isArray(action.targets) && specs.some(spec => spec.idle)) action = { ...action, targets: action.targets.map((id, index) => (specs[index]?.idle ? "" : id)) };
  if (specs.length > 0 && !targetsLegal(game, specs, action.targets, userId, { ...srcOfDef(def, found.card.id), x: isInt(action.x) ? clampInt(action.x, 0, 99) : 0 })) return fail("Wähle gültige Ziele für diesen Zauber.");

  const x = isInt(action.x) && topToll(game, userId, found.card, found.zone) === null && !(hasFreeCast(game, userId, def, found.zone) && !action.kicked && action.alt === undefined && /\{X\}/i.test(def.manaCost ?? "") && !def.rules?.freeWithCommander) ? clampInt(action.x, 0, 99) : 0; // ohne Manakosten gewirkt ist X = 0
  const tax = found.zone === "command" ? 2 * (player.cmdCasts[found.card.id] ?? 0) : 0;
  const extraCost = [...(altRule ? altExtras(def, altRule) : def.rules?.additionalCost ?? []), ...(gyRule?.extras ?? [])].map(item => (item.n === "X" ? { ...item, n: x } : action.payLife === true && item.orLife ? { kind: "life", n: item.orLife } : item)); // „pay X life“ bzw. „discard a card or pay 3 life“
  const extraPay = resolvePay(game, userId, extraCost, action.pay, found.card.id);
  if (extraPay.error) return fail(extraPay.error);
  const tapPaid = new Set(extraPay.picks.filter(pick => pick.item.kind === "tap").flatMap(pick => pick.ids));
  const ward = specs.length > 0 ? wardExtra(game, userId, action.targets) : "";
  const wardLife = specs.length > 0 ? wardLifeExtra(game, userId, action.targets) + targetLifeExtra(game, userId, action.targets) + (def.rules?.lifePerTarget ?? 0) * new Set(action.targets.filter(Boolean)).size : 0;
  if (wardLife > 0 && (lifeLocked(game, userId) || player.life < wardLife)) return fail(`Ward: Du musst ${wardLife} Leben zahlen.`);
  const evoked = action.evoke === true && Boolean(def.rules?.evoke) && found.zone === "hand";
  const mutating = typeof action.mutate === "string" && Boolean(def.rules?.mutate) && found.zone === "hand";
  if (mutating && !mutateTargets(game, userId).includes(action.mutate)) return fail("Mutate: Wähle eine eigene Kreatur, die kein Mensch ist.");
  const kickTimes = !def.rules?.kicker ? 0 : def.rules.multikicker && isInt(action.kicked) ? clampInt(action.kicked, 0, 20) : action.kicked === true ? 1 : 0;
  const manyTargets = def.rules?.costPerTarget && specs.length > 0 ? def.rules.costPerTarget.repeat(Math.max(0, new Set(action.targets.filter(Boolean)).size - 1)) : "";
  // Escalate zahlt je weiteren Modus, Entwine einmal für alle Modi
  const modeCost = modeList?.length > 1 && spellRules.escalate ? spellRules.escalate.repeat(modeList.length - 1) : modeList?.length > 1 && spellRules.entwine ? spellRules.entwine : "";
  if (modeCost && spellRules.entwine && modeList.length !== spellRules.modes.length) return fail("Entwine: Wähle einen Modus oder alle.");
  const tierCost = manyTargets + modeCost + (activeRules?.extraCost ?? "") + (kickTimes > 0 ? def.rules.kicker.repeat(kickTimes) : ""); // Tiered-Zusatzkosten bzw. (Multi-)Kicker
  const toll = freeInfo ? null : topToll(game, userId, found.card, found.zone);
  if (toll > 0 && (lifeLocked(game, userId) || player.life < toll)) return fail(`Dafür musst du ${toll} Leben zahlen.`);
  const cost = tierCost + (freeInfo || altLifeOk || toll !== null ? "" : altRule ? altMana(def, altRule) : gyRule?.mana ? gyRule.mana : flashback ? def.rules.flashback : foretold ? def.rules.foretell : evoked ? def.rules.evoke : overloaded ? def.rules.overload : mutating ? def.rules.mutate : hasFreeCast(game, userId, def, found.zone) ? "" : playPrice(found, userId, def)) + ward;
  const alt = planWithAlternatives(game, userId, def, { manaCost: cost, x, extraGeneric: tax - altDiscount(game, altRule, extraPay.picks.flatMap(pick => pick.ids)) - costReduction(game, def, userId, found.zone, { cardId: found.card.id, targets: specs.length > 0 ? action.targets : [], kicked: kickTimes > 0 }) - wayDiscount(game, userId, altRule), zone: found.zone, cardId: found.card.id, targets: specs.length > 0 ? action.targets : [], kicked: kickTimes > 0, pool: player.pool, sources: chosenSources(freeSources(game, manaSources(game, userId, { def, card: found.card, zone: found.zone }), extraPay.picks), action).filter(source => !tapPaid.has(source.id)) });
  const plan = alt.plan;
  if (plan.ok && plan.lifeLoss && lifeLocked(game, userId)) return fail("Deine Lebenspunkte können sich gerade nicht ändern.");
  if (!plan.ok) {
    return fail(`Nicht genug Mana für ${describeCost(cost, x, tax)}${tax ? " (inkl. Kommandantensteuer)" : ""}${ward ? " (inkl. Ward)" : ""}.`);
  }
  for (const id of alt.convoke) {
    tapCard(game, game.cards[id]);
    addLog(game, `${nameOf(game, id)} wird zum Bezahlen getappt (${def.rules?.convoke ? "Convoke" : "Improvise"}).`);
  }
  if (alt.delve.length > 0) {
    for (const id of alt.delve) {
      player.graveyard.splice(player.graveyard.indexOf(id), 1);
      player.exile.push(id);
    }
    addLog(game, `${alt.delve.length} Friedhofskarte${alt.delve.length === 1 ? "" : "n"} werden exiliert (Delve).`);
  }
  tapSources(game, plan);
  spendSacrificial(game, plan.tap);
  settlePool(player, plan);
  if (plan.lifeLoss) player.life -= plan.lifeLoss;
  if (wardLife > 0) {
    player.life -= wardLife;
    addLog(game, `${player.name} zahlt ${wardLife} Leben (Ward).`);
  }
  const paid = ` (${describeCost(cost, x, tax)}${flashback ? ", Rückblende" : ""})`;
  player[found.zone].splice(found.index, 1);
  const paidSacrifice = sacrificedBy(game, extraPay.picks);
  applyPay(game, userId, extraPay.picks, def.name); // erst danach: das Abwerfen verschiebt sonst die Position der Karte
  if (toll > 0) {
    player.life -= toll;
    pushFx(game, { type: "damage", player: userId, amount: toll });
    addLog(game, `${player.name} zahlt ${toll} Leben statt der Manakosten (${def.name}).`);
  }
  if (altLifeOk) {
    player.life -= def.rules.altLife.life;
    addLog(game, `${player.name} zahlt ${def.rules.altLife.life} Leben statt der Manakosten (${def.name}).`);
  }
  if (found.zone === "command") player.cmdCasts[found.card.id] = (player.cmdCasts[found.card.id] ?? 0) + 1;
  found.card.revealed = false;
  const greatestPower = player.battlefield.reduce((max, id) => (defOf(game, game.cards[id]).types.creature ? Math.max(max, powerOf(game, game.cards[id])) : max), 0);
  found.card.faceDown = false;
  game.stack.push({ sid: newId(game, "s"), kind: "spell", controller: userId, cardId: found.card.id, x, flashback, mode, targets: specs.length > 0 ? action.targets : [], greatestPower, fromExile: found.zone === "exile", fromHand: found.zone === "hand", fromGy: found.zone === "graveyard", inMain: mainPhase, ...(foretold ? { alt: "foretell" } : altRule ? { alt: String(altRule.after ?? altRule.label ?? "").split(" ")[0].toLowerCase().replace(/\W/g, "") } : {}), ...(kickTimes > 0 ? { kicked: true, kickCount: kickTimes } : {}), ...(gyOnce?.entersTapped ? { entersTapped: true } : {}), evoked, ...(overloaded ? { overloaded: true } : {}), ...(modeList ? { modeList } : {}), ...(freeInfo?.exileAfter || (found.zone === "graveyard" && (found.card.gyPermit?.exileAfter || lentRule?.exileAfter || gyOnce?.exileAfter)) ? { exileAfter: true } : {}), ...(mutating ? { mutate: action.mutate, over: action.over !== false } : {}) });
  game.stack.at(-1).paidSacrifice = paidSacrifice;
  game.stack.at(-1).paidDiscard = discardedBy(extraPay.picks);
  noteRiders(game, userId, plan, game.stack.at(-1), def);
  if (player.nextSureTurn === game.turn.number) {
    game.stack.at(-1).sure = true;
    delete player.nextSureTurn;
  }
  if (altRule?.kick) Object.assign(game.stack.at(-1), { kicked: true, kickCount: altRule.kickWith?.length ?? 1, ...(altRule.kickWith ? { kickWith: altRule.kickWith } : {}) });
  if (altRule?.after === "evoke") game.stack.at(-1).evoked = true;
  else if (altRule?.after) game.stack.at(-1).altAfter = altRule.after;
  if (altRule?.after === "sneak") game.stack.at(-1).sneakTo = game.combat?.sneakTo;
  if (altRule?.after === "warp") noteTurn(game, userId, "warped");
  if (altRule?.spell) game.stack.at(-1).altSpell = action.alt;
  if (altRule?.exileAfter) game.stack.at(-1).exileAfter = true;
  if (freeInfo?.after) game.stack.at(-1).altAfter = freeInfo.after;
  delete found.card.miracle;
  delete found.card.onAdventure;
  if (found.card.preparedBy) delete game.cards[found.card.preparedBy]?.prepared;
  const copies = altRule?.copy ?? (def.rules?.replicate ? kickTimes : 0);
  if (copies > 0) queueCopies(game, userId, game.stack.at(-1), copies, def.name);
  if (gyRule?.exileAfter) game.stack.at(-1).exileAfter = true;
  if (def.rules?.buyback && kickTimes > 0) game.stack.at(-1).buyback = true;
  game.stack.at(-1).colors = colorsSpent(plan.spent ?? []);
  game.stack.at(-1).spentMana = plan.spent ?? [];
  if (alt.convoke.length > 0) game.stack.at(-1).convoked = [...alt.convoke];
  delete found.card.inGrave;
  if (found.zone === "graveyard") found.card.castFromGy = userId;
  else delete found.card.castFromGy;
  if (freeInfo?.hasteSacrifice) game.stack.at(-1).hasteSacrifice = true;
  if (def.types.creature && player.nextCreature) {
    if (player.nextCreature.turn === game.turn.number) game.stack.at(-1).extraCounters = player.nextCreature.n;
    delete player.nextCreature;
  }
  if (gyOnce) player.gyOnceTurn = game.turn.number;
  if (lentRule?.perType) useGraveType(game, player, def);
  game.priority = userId;
  game.passed = [];
  addLog(game, `${player.name} wirkt ${def.name}${paid}.`);
  noteTargets(game, userId, game.stack.at(-1).targets, true);
  for (let i = (def.rules?.cascade ?? 0) + lentCascades(game, userId, def, found.zone, MECH); i > 0; i -= 1) {
    game.triggerQueue.push({ controller: userId, source: found.card.id, sourceName: def.name, trigger: { event: "cast", text: "Cascade", effects: [{ type: "discover", n: (def.manaValue ?? 0) + x * (def.manaCost?.match(/\{X\}/g)?.length ?? 0) - 1, cascade: true }], specs: [], unparsed: [], summary: "Cascade: eine billigere Karte ohne Manakosten wirken." } });
  }
  if (found.zone === "exile") player.exileCastTurn = game.turn.number;
  if (def.types.creature) fireGlobal(game, "castCreature", found.card);
  else {
    fireGlobal(game, "castNoncreature", found.card);
    for (const watch of player.turnTriggers ?? []) game.triggerQueue.push({ controller: userId, source: watch.source, sourceName: watch.name, subjectCard: found.card.id, trigger: watch.trigger });
  }
  fireGlobal(game, "castSpell", found.card);
  if (player.castDefs?.turn !== game.turn.number) player.castDefs = { turn: game.turn.number, ids: [] };
  runLater(game, "cast", userId, found.card);
  emit(game, "w:cast", { card: found.card, player: userId, zone: found.zone, targets: game.stack.at(-1).targets, kicked: kickTimes > 0, earlier: player.castDefs.ids.filter(id => game.cards[id]).map(id => defOf(game, game.cards[id])) });
  player.castDefs.ids.push(found.card.id);
  spendCosts(game, userId, def, found.zone, MECH);
  // „When you cast ~“: löst beim Wirken aus, auch wenn der Zauber neutralisiert wird
  for (const trigger of def.rules?.triggers ?? []) if (trigger.event === "selfCast") game.triggerQueue.push({ controller: userId, source: found.card.id, sourceName: def.name, trigger, x });
  fireGlobal(game, "castKind", found.card);
  player.castColors = { turn: game.turn.number, colors: [...new Set([...(player.castColors?.turn === game.turn.number ? player.castColors.colors : []), ...colorsOfDef(def)])] };
  if (player.castTurn !== game.turn.number) {
    player.castTurn = game.turn.number;
    player.castsThisTurn = 0;
  }
  player.castsThisTurn += 1;
  player.castMv = (player.castMvTurn === game.turn.number ? player.castMv : 0) + (def.manaValue ?? 0);
  player.castMvTurn = game.turn.number;
  if (def.types.instant || def.types.sorcery) (player.castNames ??= {})[def.name] = (player.castNames[def.name] ?? 0) + 1; // „you've cast another spell named ~ this game“
  if (player.noncreatureTurn !== game.turn.number) {
    player.noncreatureTurn = game.turn.number;
    player.noncreatureCasts = 0;
  }
  if (!def.types.creature) player.noncreatureCasts += 1;
  if (player.castsThisTurn === 2) fireGlobal(game, "castSecond", found.card);
  fireGlobal(game, "castNth", found.card);
  if ((def.rules?.storm || ((def.types.instant || def.types.sorcery) && player.battlefield.some(id => defOf(game, game.cards[id]).rules?.castStorm)))) {
    const original = game.stack.find(item => item.cardId === found.card.id && item.kind === "spell" && !item.copy);
    for (let i = 0; i < player.castsThisTurn - 1 && original && game.stack.length < MAX_STACK; i += 1) {
      game.stack.push({ ...original, sid: newId(game, "s"), copy: true, targets: [...(original.targets ?? [])] });
    }
    if (player.castsThisTurn > 1) addLog(game, `Storm: ${def.name} wird ${player.castsThisTurn - 1}× kopiert.`);
  }
  if (!def.types.creature) {
    for (const id of player.battlefield) {
      const card = game.cards[id];
      if (hasKeyword(game, card, "prowess")) {
        card.tp = (card.tp ?? 0) + 1;
        card.tt = (card.tt ?? 0) + 1;
      }
    }
  }
  return ok();
}

/** Cycling: Karte aus der Hand abwerfen und Mana zahlen, dann eine Karte ziehen (oder nach einem Land suchen). */
/** Vorhersagen (Foretell): in deinem Zug für {2} verdeckt ins Exil, später für die Vorhersagekosten wirken. */
function foretellOptions(game, userId, card) {
  const def = defOf(game, card);
  const cost = def.rules?.foretell;
  if (!cost || !game.players[userId].hand.includes(card.id)) return null;
  const player = game.players[userId];
  const playing = game.phase === "playing" && !player.eliminated && !game.pendingDiscard && !game.choice && !game.manual;
  const ok = playing && (game.turn.active === userId || foretellAnytime(game, userId)) && hasWindow(game, userId) && planPayment({ manaCost: foretellCost(game, userId, card), pool: player.pool, sources: manaSources(game, userId) }).ok;
  return { ok, cost };
}

function foretellAction(game, userId, action) {
  const player = game.players[userId];
  if (!hasWindow(game, userId)) return fail("Du hast gerade keine Priorität.");
  const found = locate(game, userId, action.id);
  if (!found || found.zone !== "hand" || !defOf(game, found.card).rules?.foretell) return fail("Diese Karte kann nicht vorhergesagt werden.");
  if (game.turn.active !== userId && !foretellAnytime(game, userId)) return fail("Vorhersagen darfst du nur in deinem eigenen Zug.");
  const plan = planPayment({ manaCost: foretellCost(game, userId, found.card), pool: player.pool, sources: chosenSources(manaSources(game, userId), action) });
  if (!plan.ok) return fail("Nicht genug Mana für {2}.");
  tapSources(game, plan);
  spendSacrificial(game, plan.tap);
  settlePool(player, plan);
  player.hand.splice(player.hand.indexOf(found.card.id), 1);
  player.exile.push(found.card.id);
  found.card.faceDown = true;
  found.card.foretoldTurn = game.turn.number;
  addLog(game, `${player.name} sagt eine Karte vorher (verdeckt im Exil).`);
  return ok();
}

/** „Dash costs you pay cost {2} less“ */
const wayDiscount = (game, userId, rule) => (!rule?.after ? 0 : game.players[userId].battlefield.reduce((sum, id) => sum + (defOf(game, game.cards[id]).rules?.wayMods ?? []).filter(mod => mod.way === rule.after).reduce((n, mod) => n + mod.amount * modTimes(game, mod, { controller: userId, source: id, targets: [] }, null, MECH), 0), 0));
/** Vorhersagen: Kosten und ob es auch in fremden Zügen geht (Cosmos Charger). */
const foretellCost = (game, userId, card) => abilityCost(game, userId, card, { kind: "foretell", cost: {}, special: true }, "{2}", null, MECH);
const foretellAnytime = (game, userId) => game.players[userId].battlefield.some(id => (defOf(game, game.cards[id]).rules?.abilityMods ?? []).some(mod => mod.anyTurn));

/** Alternative Kosten aus der Hand (Overload): bezahlbar und zeitlich erlaubt? */
function altCostOptions(game, userId, card, cost, rule = null) {
  const def = defOf(game, card);
  const player = game.players[userId];
  const zone = locate(game, userId, card.id)?.zone;
  if (!zone || !(rule ? altZoneOk(rule, zone) : zone === "hand")) return null;
  const playing = game.phase === "playing" && !player.eliminated && !game.pendingDiscard && !game.choice && !game.manual;
  const mainPhase = game.turn.active === userId && (game.turn.phase === "main1" || game.turn.phase === "main2") && game.stack.length === 0;
  const timing = playing && hasWindow(game, userId) && (altTiming(game, userId, card, rule) ?? (def.types.instant || hasFlashFor(game, userId, def) || mainPhase)) && !castBlock(game, userId, def, zone);
  const tax = zone === "command" ? 2 * (player.cmdCasts[card.id] ?? 0) : 0;
  const discount = rule?.reduceBy ? altDiscount(game, rule, payRequirements(game, userId, rule.extras, card.id)[0].options) : 0;
  const ok = timing && planWithAlternatives(game, userId, def, { manaCost: cost, zone, cardId: card.id, extraGeneric: tax - discount - costReduction(game, def, userId, zone, { cardId: card.id }) - wayDiscount(game, userId, rule), pool: player.pool, sources: manaSources(game, userId, { def, card, zone }) }).plan.ok;
  return { ok, cost };
}

/** Evoke: alternative Kosten; die Kreatur wird beim Ins-Spiel-Kommen geopfert. */
function evokeOptions(game, userId, card) {
  const def = defOf(game, card);
  if (!def.rules?.evoke || !game.players[userId].hand.includes(card.id)) return null;
  const player = game.players[userId];
  const playing = game.phase === "playing" && !player.eliminated && !game.pendingDiscard && !game.choice && !game.manual;
  const mainPhase = game.turn.active === userId && (game.turn.phase === "main1" || game.turn.phase === "main2") && game.stack.length === 0;
  const timing = playing && hasWindow(game, userId) && (def.keywords.includes("flash") || mainPhase);
  const ok = timing && planPayment({ manaCost: def.rules.evoke, pool: player.pool, sources: manaSources(game, userId) }).ok;
  return { ok, cost: def.rules.evoke };
}

function mutateOptions(game, userId, card) {
  const def = defOf(game, card);
  if (!def.rules?.mutate || !game.players[userId].hand.includes(card.id)) return null;
  const player = game.players[userId];
  const playing = game.phase === "playing" && !player.eliminated && !game.pendingDiscard && !game.choice && !game.manual;
  const mainPhase = game.turn.active === userId && (game.turn.phase === "main1" || game.turn.phase === "main2") && game.stack.length === 0;
  const targets = mutateTargets(game, userId).map(id => ({ id, name: nameOf(game, id) }));
  const ok = playing && hasWindow(game, userId) && (def.keywords.includes("flash") || mainPhase) && targets.length > 0 && planPayment({ manaCost: def.rules.mutate, pool: player.pool, sources: manaSources(game, userId) }).ok;
  return { ok, cost: def.rules.mutate, targets };
}

function cycleOptions(game, userId, card) {
  const def = defOf(game, card);
  const cycling = def.rules?.cycling;
  if (!cycling || !game.players[userId].hand.includes(card.id)) return null;
  const player = game.players[userId];
  const playing = game.phase === "playing" && !player.eliminated && !game.pendingDiscard && !game.choice && !game.manual;
  const payable = playing && hasWindow(game, userId) && planPayment({ manaCost: cyclingCost(game, userId, card, cycling.cost), pool: player.pool, sources: manaSources(game, userId) }).ok;
  return { ok: payable, cost: cycling.cost, search: cycling.search };
}

function cycleAction(game, userId, action) {
  if (!hasWindow(game, userId)) return fail("Du hast gerade keine Priorität.");
  const found = locate(game, userId, action.id);
  if (!found || found.zone !== "hand") return fail("Cycling geht nur mit Karten aus deiner Hand.");
  const def = defOf(game, found.card);
  const cycling = def.rules?.cycling;
  if (!cycling) return fail("Diese Karte hat kein Cycling.");
  const player = game.players[userId];
  const manaCost = cyclingCost(game, userId, found.card, cycling.cost);
  const sources = chosenSources(manaSources(game, userId), action);
  const hasX = /\{X\}/i.test(cycling.cost);
  if (hasX && action.x === undefined) {
    // „Cycling {X}{1}{U}“: erst X wählen, dann zahlen
    let most = -1;
    while (most < 30 && planPayment({ manaCost, pool: player.pool, sources, x: most + 1 }).ok) most += 1;
    if (most < 0) return fail(`Nicht genug Mana für Cycling ${describeCost(cycling.cost)}.`);
    const options = Array.from({ length: most + 1 }, (_, i) => String(most - i));
    openChoice(game, { userId, kind: "yesno", prompt: `Cycling ${def.name}: Wie groß ist X?`, options, labels: Object.fromEntries(options.map(n => [n, `X = ${n}`])), min: 1, max: 1, step: { type: "cycleX", cardId: found.card.id, tap: action.tap }, ctx: null });
    return ok();
  }
  const x = hasX ? clampInt(action.x, 0, 30) : 0;
  const plan = planPayment({ manaCost, pool: player.pool, sources, x });
  if (!plan.ok) return fail(`Nicht genug Mana für Cycling ${describeCost(cycling.cost)}.`);
  tapSources(game, plan);
  spendSacrificial(game, plan.tap);
  settlePool(player, plan);
  toGraveyard(game, found.card, "hand");
  fireTriggers(game, found.card, "cycled"); // „When you cycle this card“
  if (hasX) for (const entry of game.triggerQueue) if (entry.source === found.card.id && entry.trigger?.event === "cycled") entry.x = x;
  fireGlobal(game, "youCycle", found.card);
  fireDiscards(game, [found.card.id]);
  const search = cycling.search;
  const effects = search
    ? cycling.effects ?? [{ type: "search", what: ["plains", "island", "swamp", "mountain", "forest"].includes(search) ? "basic land" : search, to: "hand", tapped: false }]
    : [{ type: "draw", who: { k: "you" }, n: 1 }];
  game.stack.push({
    sid: newId(game, "s"),
    kind: "ability",
    controller: userId,
    cardId: null,
    source: found.card.id,
    sourceName: def.name,
    text: search ? `Durchsucht die Bibliothek nach ${cycling.effects ? `einer Karte (${search})` : `einem ${search === "basic land" ? "Basic Land" : "Land"}`} und legt es auf die Hand.` : "Du ziehst 1 Karte.",
    effects,
    activated: true,
    specs: [],
    targets: [],
    unparsed: []
  });
  game.priority = userId;
  game.passed = [];
  addLog(game, `${player.name} spielt Cycling: ${def.name} wird abgeworfen.`);
  return ok();
}

/** Wählt automatisch die schwächste Gruppe ungetappter Kreaturen, deren Gesamtstärke für die Besatzung reicht (so wenige wie möglich). */
function pickCrew(game, userId, vehicleId, need, mode) {
  const pool = game.players[userId].battlefield
    .filter(id => id !== vehicleId && defOf(game, game.cards[id]).types.creature && !game.cards[id].tapped)
    .map(id => {
      const { crewPlus = 0, crewToughness } = mode === "team" ? {} : defOf(game, game.cards[id]).rules ?? {};
      return { id, power: Math.max(0, (crewToughness ? toughnessOf : powerOf)(game, game.cards[id]) + crewPlus) };
    })
    .slice(0, 14);
  let best = null;
  for (let mask = 1; mask < 1 << pool.length; mask += 1) {
    const chosen = pool.filter((_, i) => mask & (1 << i));
    const sum = chosen.reduce((total, item) => total + item.power, 0);
    if (sum < need) continue;
    if (!best || chosen.length < best.chosen.length || (chosen.length === best.chosen.length && sum < best.sum)) best = { chosen, sum };
  }
  return best ? best.chosen.map(item => item.id) : null;
}

const MANA_EFFECTS = new Set(["mana", "manaAny", "manaMix", "manaChoice"]);
function activateAction(game, userId, action) {
  const player = game.players[userId];
  if (!hasWindow(game, userId)) return fail("Du hast gerade keine Priorität.");
  const theirs = game.cards[action.id] && game.cards[action.id].owner !== userId && onBattlefield(game, action.id) && !game.cards[action.id].faceDown ? game.cards[action.id] : null;
  const open = theirs ? abilitiesOf(game, theirs)[action.index] : null; // „Any player may activate this ability“
  const found = open?.anyPlayer && !open.cost.sacrifice ? { zone: "battlefield", card: theirs } : locate(game, userId, action.id);
  const ability = found ? abilitiesOf(game, found.card)[action.index] : null;
  if (ability?.anyPlayer === "opp" && !theirs) return fail("Diese Fähigkeit dürfen nur deine Gegner aktivieren.");
  const wantZone = ability?.zone ?? "battlefield";
  if (!found || (found.zone !== wantZone && !(ability?.orCommand && found.zone === "command"))) return fail(wantZone === "graveyard" ? "Die Karte muss auf deinem Friedhof liegen." : "Die Karte muss auf deinem Schlachtfeld liegen.");
  const card = found.card;
  const def = defOf(game, card);
  if (!ability) return fail("Diese Fähigkeit gibt es nicht.");
  if (splitSecondUp(game)) return fail("Auf dem Stapel liegt ein Zauber mit Split second: Zauber und Fähigkeiten sind gesperrt.");
  if (actBan(game, userId, ability, MECH)) return fail("Ein Effekt verbietet dir gerade, Fähigkeiten zu aktivieren.");
  if (wantZone === "battlefield" && cannotActivate(game, card)) return fail("Die Fähigkeiten dieser Karte können gerade nicht aktiviert werden.");
  if (wantZone === "battlefield" && abilityLocked(game, userId, def)) return fail("Während des Zuges dieses Gegners darfst du diese Fähigkeiten nicht aktivieren.");
  if (!tierOn(card, ability)) return fail("Dafür sind noch nicht genug Ladungsmarker auf der Karte.");
  const mainPhase = game.turn.active === userId && (game.turn.phase === "main1" || game.turn.phase === "main2") && game.stack.length === 0;
  if (ability.sorcery && !mainPhase) return fail("Diese Fähigkeit geht nur in deiner Hauptphase bei leerem Stapel.");
  if (ability.timing === "cast" && !mainPhase && !def.types.instant && !hasFlashFor(game, userId, def)) return fail("Das geht nur, wenn du die Karte auch wirken dürftest.");
  if (game.stack.length >= MAX_STACK) return fail("Der Stapel ist voll.");
  if (ability.cost.tap && (card.tapped || tooFresh(game, card))) return fail(card.tapped ? "Die Karte ist bereits getappt." : "Diese Kreatur ist noch beschwörungsmüde.");
  if (ability.cost.loyalty !== undefined && game.seats.some(id => game.players[id].battlefield.some(other => defOf(game, game.cards[other]).rules?.noLoyalty))) return fail("Loyalitätsfähigkeiten sind gerade gesperrt.");
  if (ability.cost.loyalty !== undefined) {
    if (card.loyaltyTurn === game.turn.number) return fail("Pro Zug darf nur eine Loyalitätsfähigkeit je Planeswalker benutzt werden.");
    if ((card.counters.loyalty ?? 0) + ability.cost.loyalty - (ability.cost.loyaltyX && isInt(action.x) ? clampInt(action.x, 0, 99) : 0) < 0) return fail("Nicht genug Loyalität.");
  }
  if (ability.specs.length > 0 && !targetsLegal(game, ability.specs, action.targets, userId, { ...srcOfDef(def, card.id), x: isInt(action.x) ? clampInt(action.x, 0, 99) : 0 })) return fail("Wähle gültige Ziele für diese Fähigkeit.");
  if (powerUpUsed(card, ability)) return fail("Diese Fähigkeit ist nur einmal erlaubt.");
  if (ability.perTurn && usedThisTurn(game, card, ability) >= ability.perTurn) return fail("Diese Fähigkeit ist nur einmal je Zug erlaubt.");
  if (ability.activateIf && !evalCondition(game, { controller: userId, source: card.id, targets: [] }, ability.activateIf)) return fail("Die Bedingung dieser Fähigkeit ist nicht erfüllt („Activate only if …“).");
  if (ability.cost.mill && player.library.length < ability.cost.mill) return fail("Deine Bibliothek hat nicht genug Karten zum Millen.");

  const spent = ability.cost.extra?.find(item => item.n === "all"); // „Remove all … counters from ~“: X ist ihre Zahl
  const x = spent ? card.counters[spent.counter] ?? 0 : (ability.cost.loyaltyX || /\{X\}/i.test(ability.cost.mana ?? "") || ability.cost.extra?.some(item => item.n === "X")) && isInt(action.x) ? clampInt(action.x, 0, 99) : 0;
  const extraPay = resolvePay(game, userId, ability.cost.extra?.map(item => (item.n === "X" || item.n === "all" ? { ...item, n: x } : item)), action.pay, card.id);
  if (extraPay.error) return fail(extraPay.error);
  let crewed = [];
  if (ability.cost.crew) {
    crewed = pickCrew(game, userId, card.id, ability.cost.crew);
    if (!crewed) return fail(`Besatzung ${ability.cost.crew}: Du hast nicht genug ungetappte Kreaturen mit der nötigen Gesamtstärke.`);
  }
  const abilityWardLife = ability.specs.length > 0 ? wardLifeExtra(game, userId, action.targets) : 0;
  if (abilityWardLife > 0 && (lifeLocked(game, userId) || player.life < abilityWardLife)) return fail(`Ward: Du musst ${abilityWardLife} Leben zahlen.`);
  const abilityWard = ability.specs.length > 0 ? wardExtra(game, userId, action.targets) : "";
  const abilityMana = equipManaOf(game, userId, card, ability, action.targets) + abilityWard;
  if (abilityMana) {
    const sources = chosenSources(freeSources(game, manaSources(game, userId, { def: defOf(game, card), ability: true, equip: ability.effects[0]?.type === "attach" && hasSubtype(defOf(game, card), "equipment"), costX: /\{X\}/.test(ability.cost.mana ?? "") }), extraPay.picks).filter(source => source.id !== card.id), action);
    const plan = planPayment({ manaCost: abilityMana, x, pool: player.pool, sources });
    if (!plan.ok) return fail(`Nicht genug Mana für ${describeCost(abilityMana, x)}${abilityWard ? " (inkl. Ward)" : ""}.`);
    tapSources(game, plan);
  spendSacrificial(game, plan.tap);
    settlePool(player, plan);
  }
  if (abilityWardLife > 0) {
    player.life -= abilityWardLife;
    addLog(game, `${player.name} zahlt ${abilityWardLife} Leben (Ward).`);
  }
  if (ability.cost.discardHand) {
    const thrown = player.hand.filter(id => id !== card.id);
    player.hand = player.hand.filter(id => id === card.id);
    player.graveyard.push(...thrown);
    addLog(game, `${player.name} wirft ${thrown.length} Handkarte${thrown.length === 1 ? "" : "n"} ab (${def.name}).`);
    fireDiscards(game, thrown);
  }
  if (ability.cost.tap) {
    tapCard(game, card);
  }
  for (const id of crewed) tapCard(game, game.cards[id]);
  if (crewed.length > 0) addLog(game, `${player.name} tappt zur Besatzung: ${crewed.map(id => nameOf(game, id)).join(", ")}.`);
  if (ability.powerUp || ability.onceEver) card.poweredUp = { seq: card.sinceSeq, used: [...(card.poweredUp?.seq === card.sinceSeq ? card.poweredUp.used : []), ability.index] };
  if (ability.perTurn) card.abilityUses = { turn: game.turn.number, seq: card.sinceSeq, counts: { ...(card.abilityUses?.turn === game.turn.number && card.abilityUses.seq === card.sinceSeq ? card.abilityUses.counts : {}), [ability.index]: usedThisTurn(game, card, ability) + 1 } };
  const paidSacrifice = sacrificedBy(game, extraPay.picks);
  const hostWas = ability.cost.bounceSelf ? card.attachedTo : undefined; // „Return this Aura …: Put … on enchanted creature“
  applyPay(game, userId, extraPay.picks, def.name, card.id);
  if (ability.cost.mill) {
    const milled = player.library.splice(-ability.cost.mill, ability.cost.mill).reverse();
    player.graveyard.push(...milled);
    addLog(game, `${player.name} millt ${milled.length} Karte(n) (${def.name}).`);
  }
  if (ability.cost.sacrifice) {
    addLog(game, `${player.name} opfert ${def.name}.`);
    noteSacrifice(game, card);
    toGraveyard(game, card);
  }
  if (ability.cost.discardSelf && player.hand.includes(card.id)) {
    player.hand.splice(player.hand.indexOf(card.id), 1);
    player.graveyard.push(card.id);
    addLog(game, `${player.name} wirft ${def.name} ab.`);
    fireDiscards(game, [card.id]);
  }
  if (ability.cost.bounceSelf && onBattlefield(game, card.id)) {
    addLog(game, `${player.name} nimmt ${def.name} auf die Hand zurück.`);
    leaveTo(game, card, "hand");
  }
  if (ability.cost.exileSelf) {
    if (onBattlefield(game, card.id)) {
      addLog(game, `${player.name} schickt ${def.name} ins Exil.`);
      leaveTo(game, card, "exile");
    } else {
      const fromHand = player.hand.includes(card.id);
      const zone = fromHand ? player.hand : player.graveyard;
      zone.splice(zone.indexOf(card.id), 1);
      player.exile.push(card.id);
      addLog(game, `${player.name} legt ${def.name} aus ${fromHand ? "der Hand" : "dem Friedhof"} ins Exil.`);
    }
  }
  if (ability.cost.loyalty !== undefined) {
    card.counters.loyalty = (card.counters.loyalty ?? 0) + ability.cost.loyalty - (ability.cost.loyaltyX ? x : 0);
    card.loyaltyTurn = game.turn.number;
  }
  // Mana-Fähigkeiten (Regel 605) benutzen den Stapel nicht: Das Mana ist sofort da
  const givesMana = ability.cost.loyalty === undefined && ability.specs.length === 0 && !(ability.unparsed?.length > 0) && ability.effects.some(effect => MANA_EFFECTS.has(effect.type));
  if (ability.special || givesMana) {
    // Besondere Aktion (Morph, Suspend, Plot): wirkt sofort und benutzt nicht den Stapel
    addLog(game, `${player.name}: ${def.name} – ${(ability.summary || ability.text).replace(/ \(.*\)$/, "")}`);
    runEffects(game, ability.effects, { controller: userId, source: card.id, sourceName: def.name, targets: givesMana ? [] : action.targets ?? [], unparsed: [], x, snap: { ...paidSacrifice?.snap }, sacrificed: paidSacrifice?.id });
    game.priority = userId;
    game.passed = [];
    return ok();
  }
  game.stack.push({
    sid: newId(game, "s"),
    kind: "ability",
    controller: userId,
    cardId: null,
    source: card.id,
    sourceName: def.name,
    text: ability.summary || ability.text,
    effects: ability.effects,
    specs: ability.specs,
    targets: ability.specs.length > 0 ? action.targets : [],
    unparsed: ability.unparsed,
    activated: true,
    x,
    ...(hostWas ? { hostWas } : {}),
    paidSacrifice,
    paidDiscard: discardedBy(extraPay.picks),
    paidExile: extraPay.picks.filter(pick => ["exileGrave", "exileHand"].includes(pick.item.kind)).flatMap(pick => pick.ids),
    paidPower: extraPay.picks.filter(pick => pick.item.kind === "tap").flatMap(pick => pick.ids).reduce((sum, id) => sum + Math.max(0, powerOf(game, game.cards[id])), 0)
  });
  game.priority = userId;
  game.passed = [];
  noteTargets(game, userId, game.stack.at(-1).targets, false);
  emit(game, "w:ability", { card: game.cards[card.id] ?? null, player: userId, act: ability.cost.loyalty !== undefined ? "loyalty" : "", sid: game.stack.at(-1).sid, targets: game.stack.at(-1).targets });
  addLog(game, `${player.name} aktiviert ${def.name}: ${ability.summary || ability.text.replace(/~/g, def.name)}`);
  return ok();
}

/** Dauerhaftes Goad („All Tribbles … are goaded“): die Kontrolleure dieser Quellen gelten als Aufstachler. */
function staticGoaders(game, card) {
  const out = [];
  for (const userId of game.seats) {
    for (const id of game.players[userId].battlefield) {
      const rules = defOf(game, game.cards[id]).rules;
      if ((rules?.statics ?? []).some(effect => effect.goad && (!effect.subtype || hasSubtype(defOf(game, card), effect.subtype)))) out.push(userId);
    }
  }
  return out;
}

/** Kreaturen, die angreifen müssen, wenn sie können („attacks each combat if able“, Goad). */
/** „can't attack you … for as long as it has a vow counter on it“: Spieler, die diese Kreatur nicht angreifen darf. */
const vowedTo = card => ((card.counters?.vow ?? 0) > 0 ? card.vowTo ?? [] : []);

/** Kostet ein Angriff etwas (Ghostly Prison …), besteht keine Pflicht, die Kosten zu zahlen (Regel 508.1d). */
const attackCosts = (game, userId) =>
  game.seats.some(seat => seat !== userId && (game.players[seat].attackTaxTurn || game.players[seat].battlefield.some(id => defOf(game, game.cards[id]).rules?.attackTax))) || limitsOn(game, "attackTax", MECH).length > 0;

/**
 * Welche Angriffspflicht verletzt diese Aufstellung? Es zählt nur, was zusätzlich noch möglich wäre (Regel 508.1d):
 * Höchstzahlen und zu wenige Kreaturen entschuldigen, sonst käme niemand mehr aus dem Angriffsschritt.
 */
function attackGap(game, userId, attackers) {
  const targets = attackers.map(attacker => attacker.target);
  const opponents = alive(game).filter(id => id !== userId);
  const roomFor = id => combatMax(game, "attackMax", [...targets, id], MECH) === null;
  const forced = forcedAttackers(game, userId);
  const missing = forced.find(id => !attackers.some(attacker => attacker.id === id) && (attackers.some(attacker => !forced.includes(attacker.id)) || opponents.some(other => attackNeedsMet(game, game.cards[id], other) && roomFor(other))));
  if (missing) return `${nameOf(game, missing)} muss angreifen, wenn möglich.`;
  if (attackCosts(game, userId)) return null;
  const duties = mustAttackAny(game, userId, MECH).map(({ rule, owner }) => ({ goals: rule.vs ? [owner] : opponents, name: rule.vs ? game.players[owner].name : "einen Gegner" }));
  const hits = (duty, list) => list.some(attacker => duty.goals.includes(attackTargetOwner(game, attacker.target)));
  for (const duty of duties) {
    if (hits(duty, attackers)) continue;
    const can = game.players[userId].battlefield.some(id => {
      const card = game.cards[id];
      if (!defOf(game, card).types.creature || card.tapped || card.faceDown || isSick(game, card)) return false;
      const rest = attackers.filter(attacker => attacker.id !== id);
      // Angreifer, die schon eine andere Pflicht allein erfüllen, sind nicht frei
      if (rest.length < attackers.length ? duties.some(other => hits(other, attackers) && !hits(other, rest)) : !duty.goals.some(roomFor)) return false;
      if (hasKeyword(game, card, "defender") || hasKeyword(game, card, "cant-attack") || soloBan(game, "attack", id, MECH)) return false;
      return duty.goals.some(goal => attackProblem(game, userId, card, goal, rest.length + 1) === null);
    });
    if (can) return `Du musst ${duty.name} mit mindestens einer Kreatur angreifen.`;
  }
  return null;
}

/** Sucht zu einem gewünschten Angriff den nächstliegenden erlaubten (für Bot-Züge); `null`, wenn nur Weitergehen bleibt. */
export function legalAttack(game, userId, wish) {
  const opponents = alive(game).filter(id => id !== userId);
  const ready = game.players[userId].battlefield.filter(id => {
    const card = game.cards[id];
    return defOf(game, card).types.creature && !card.tapped && !card.faceDown && !isSick(game, card) && !hasKeyword(game, card, "defender") && !hasKeyword(game, card, "cant-attack");
  });
  const fits = list => list.every(({ id, target }) => attackProblem(game, userId, game.cards[id], target, list.length) === null) && combatMax(game, "attackMax", list.map(attacker => attacker.target), MECH) === null && attackGap(game, userId, list) === null;
  if (wish.length > 0 && fits(wish)) return wish;
  if (attackGap(game, userId, []) === null) return null;
  const options = ready.slice(0, 12).flatMap(id => opponents.map(target => ({ id, target })));
  let lists = [[]];
  // Schrittweise ergänzen: jede Kreatur höchstens einmal, kleine Aufstellungen zuerst
  for (let tries = 0; lists.length > 0 && tries < 3000; ) {
    const next = [];
    for (const list of lists) {
      for (const option of options.slice(list.length ? options.indexOf(list.at(-1)) + 1 : 0)) {
        if (list.some(entry => entry.id === option.id) || (tries += 1) > 3000) continue;
        const wider = [...list, option];
        if (fits(wider)) return wider;
        next.push(wider);
      }
    }
    lists = next;
  }
  // Pflichten zu verflochten: alle, die dürfen, auf das erste erlaubte Ziel
  const all = ready.map(id => ({ id, target: opponents.find(target => attackProblem(game, userId, game.cards[id], target, ready.length) === null) })).filter(entry => entry.target);
  return fits(all) ? all : null;
}

function forcedAttackers(game, userId) {
  if (attackCosts(game, userId)) return [];
  return game.players[userId].battlefield.filter(id => {
    const c = game.cards[id];
    if (!defOf(game, c).types.creature || c.tapped || c.faceDown || isSick(game, c)) return false;
    if (alive(game).every(other => other === userId || vowedTo(c).includes(other) || !attackNeedsMet(game, c, other))) return false; // darf niemanden angreifen
    return (hasKeyword(game, c, "must-attack") || attackDuty(game, c, MECH)) && !soloBan(game, "attack", c.id, MECH) && !hasKeyword(game, c, "defender") && !hasKeyword(game, c, "cant-attack") && !hasKeyword(game, c, "no-attack-alone");
  });
}

/** Warum darf diese Kreatur dieses Ziel nicht angreifen (Goad, Eide, Kartentexte)? `null`, wenn nichts dagegen spricht. */
function attackProblem(game, userId, card, target, count) {
  const def = defOf(game, card);
  const opponents = alive(game).filter(id => id !== userId);
  if (hasKeyword(game, card, "no-attack-alone") && count < 2) return `${def.name} kann nicht allein angreifen.`;
  const goaders = [...goadersOf(game, card), ...staticGoaders(game, card), ...hostBans(game, card, "goaded-host")];
  if (goaders.includes(attackTargetOwner(game, target)) && opponents.some(id => !goaders.includes(id))) return (`${def.name} ist aufgestachelt und muss einen anderen Spieler angreifen.`);
  if (hostBans(game, card, "cant-attack-host").includes(attackTargetOwner(game, target))) return (`${def.name} kann diesen Spieler nicht angreifen (Aura).`);
  if (vowedTo(card).includes(attackTargetOwner(game, target))) return (`${def.name} hat Treue geschworen und kann diesen Spieler nicht angreifen.`);
  const defender = attackTargetOwner(game, target);
  const duty = attackDuty(game, card, MECH);
  const open = duty ? opponents.filter(id => attackNeedsMet(game, card, id)) : [];
  if (duty?.to.some(id => open.includes(id)) && !duty.to.includes(defender)) return (`${def.name} muss einen bestimmten Spieler angreifen, wenn möglich.`);
  if (duty?.away.includes(defender) && open.some(id => !duty.away.includes(id))) return (`${def.name} muss einen anderen Spieler angreifen, wenn möglich.`);
  if (soloBan(game, "attack", card.id, MECH) && count < 2) return (`${def.name} kann nicht allein angreifen.`);
  if (target !== defender ? attackBan(game, card, target, defender, MECH) : false) return (`${def.name} kann diesen Planeswalker nicht angreifen (Kartentext).`);
  if (target === defender && !attackNeedsMet(game, card, defender)) return (`${def.name} kann diesen Spieler nicht angreifen (Kartentext).`);
  return null;
}

/** Bezahlt Angriffs- oder Blockkosten automatisch; liefert eine Fehlermeldung, wenn es nicht reicht. */
function payCombat(game, userId, { mana, life }, what) {
  const player = game.players[userId];
  if (life > 0 && (lifeLocked(game, userId) || player.life < life)) return `${what}: Du musst ${life} Leben zahlen.`;
  if (mana) {
    const plan = planPayment({ manaCost: mana, pool: player.pool, sources: manaSources(game, userId) });
    if (!plan.ok) return `${what}: Du musst ${mana} bezahlen, hast aber nicht genug Mana.`;
    tapSources(game, plan);
    spendSacrificial(game, plan.tap);
    settlePool(player, plan);
    addLog(game, `${player.name} bezahlt ${mana} (${what}).`);
  }
  if (life > 0) {
    player.life -= life;
    addLog(game, `${player.name} zahlt ${life} Leben (${what}).`);
  }
  return null;
}

function declareAttackersAction(game, userId, action, random, now) {
  if (game.turn.active !== userId) return fail("Du bist nicht am Zug.");
  if (game.turn.phase !== "attackers") return fail("Angreifer bestimmst du im Angriffsschritt.");
  if (game.stack.length > 0) return fail("Der Stapel muss zuerst aufgelöst werden.");
  const list = Array.isArray(action.attackers) ? action.attackers : [];
  if (list.length > 40) return fail("Zu viele Angreifer.");
  const opponents = alive(game).filter(id => id !== userId);
  const attackers = [];
  const seen = new Set();
  for (const entry of list) {
    if (!isObject(entry) || typeof entry.id !== "string" || seen.has(entry.id)) return fail("Ungültige Angreifer.");
    seen.add(entry.id);
    const card = game.cards[entry.id];
    if (!card || card.owner !== userId || !game.players[userId].battlefield.includes(entry.id)) return fail("Angreifer müssen auf deinem Schlachtfeld liegen.");
    const def = defOf(game, card);
    if (!def.types.creature || card.faceDown) return fail(`${def.name} ist keine Kreatur.`);
    if (card.tapped) return fail(`${def.name} ist getappt.`);
    if (isSick(game, card)) return fail(`${def.name} ist beschwörungsmüde.`);
    if (hasKeyword(game, card, "defender")) return fail(`${def.name} kann nicht angreifen (Verteidiger).`);
    if (hasKeyword(game, card, "cant-attack")) return fail(`${def.name} kann nicht angreifen.`);
    const target = typeof entry.target === "string" ? entry.target : opponents.length === 1 ? opponents[0] : "";
    const walker = game.cards[target];
    const walkerOk = walker && onBattlefield(game, target) && ((defOf(game, walker).types.planeswalker && opponents.includes(walker.owner)) || (defOf(game, walker).types.battle && opponents.includes(walker.protector)));
    if (!opponents.includes(target) && !walkerOk) return fail("Wähle für jeden Angreifer einen Gegner oder einen gegnerischen Planeswalker.");
    const problem = attackProblem(game, userId, card, target, list.length);
    if (problem) return fail(problem);
    attackers.push({ id: entry.id, target });
  }
  const mostAttackers = combatMax(game, "attackMax", attackers.map(attacker => attacker.target), MECH);
  if (mostAttackers !== null) return fail(`Es darf höchstens ${mostAttackers} Kreatur angreifen.`);
  const gap = attackGap(game, userId, attackers);
  if (gap) return fail(gap);
  if (attackers.length === 0) {
    addLog(game, `${game.players[userId].name} greift nicht an.`);
    if (!nextPlanned(game)) enterPhase(game, "main2");
    settle(game, random, now);
    return ok();
  }
  // Angriffssteuer (Ghostly Prison, Propaganda): wird beim Angriff automatisch bezahlt
  const taxByDefender = new Map();
  for (const attacker of attackers) {
    const defenderId = attackTargetOwner(game, attacker.target);
    taxByDefender.set(defenderId, (taxByDefender.get(defenderId) ?? 0) + 1);
  }
  let taxCost = "";
  for (const [defenderId, count] of taxByDefender) {
    if (game.players[defenderId].attackTaxTurn) taxCost += `{${game.players[defenderId].attackTaxTurn * count}}`;
    for (const id of game.players[defenderId].battlefield) {
      const per = defOf(game, game.cards[id]).rules?.attackTax;
      if (per) taxCost += `{${per * count}}`;
    }
  }
  const attackCost = combatTax(game, "attackTax", attackers, MECH);
  attackCost.mana += taxCost;
  const attackFail = payCombat(game, userId, attackCost, "Angriffssteuer");
  if (attackFail) return fail(attackFail);
  game.combat = { attackers, blocks: [], done: [], phaseWaiting: true }; // schon für die Bedingungen der Angriffsauslöser
  // Wer wurde zuletzt von wem angegriffen? Danach verteilen die Bots ihre Angriffe.
  const raided = new Set(attackers.map(attacker => attackTargetOwner(game, attacker.target)));
  game.raids = [...(game.raids ?? []), ...[...raided].map(target => ({ by: userId, target, turn: game.turn.number }))].slice(-12);
  for (const attacker of attackers) {
    const card = game.cards[attacker.id];
    card.attackCount = card.attackedTurn === game.turn.number ? (card.attackCount ?? 0) + 1 : 1;
    card.attackedTurn = game.turn.number;
    noteTurn(game, card.owner, "attacked");
    ((game.turn.attackLog ??= {})[card.id] ??= []).push(attacker.target);
    (game.turn.attackerIds ??= {})[userId] = [...new Set([...(game.turn.attackerIds[userId] ?? []), card.id])];
    if (!hasKeyword(game, card, "vigilance")) tapCard(game, card);
    fireTriggers(game, card, "attacks");
    fireGlobal(game, "creatureAttacks", card);
    for (const other of Object.values(game.cards)) {
      if (other.attachedTo !== card.id || !onBattlefield(game, other.id)) continue;
      for (const trigger of defOf(game, other).rules?.triggers ?? []) {
        if (trigger.event === "attachedAttacks") game.triggerQueue.push({ controller: other.owner, source: other.id, sourceName: defOf(game, other).name, trigger });
      }
    }
  }
  if (attackers.length === 1) fireGlobal(game, "attacksAlone", game.cards[attackers[0].id]); // Exalted
  if (attackers.some(attacker => hasKeyword(game, game.cards[attacker.id], "goaded") || staticGoaders(game, game.cards[attacker.id]).length > 0)) fireGlobal(game, "goadedAttack", userId);
  game.turn.attackedWith = attackers.length;
  for (const hit of new Set(attackers.map(attacker => attacker.target).filter(id => game.players[id]))) emit(game, "w:wasAttacked", { player: hit });
  for (const attacker of attackers) emit(game, "w:attacks", { amount: 1, card: game.cards[attacker.id], player: userId, to: attackTargetOwner(game, attacker.target), toCard: game.players[attacker.target] ? undefined : game.cards[attacker.target] });
  emit(game, "w:declared", { player: userId });
  for (const id of new Set(attackers.map(attacker => attackTargetOwner(game, attacker.target)))) emit(game, "w:playerAttacked", { player: userId, to: id });
  game.turn.attackedOpponents = { ...(game.turn.attackedOpponents ?? {}), [userId]: [...new Set([...(game.turn.attackedOpponents?.[userId] ?? []), ...attackers.map(attacker => attackTargetOwner(game, attacker.target)).filter(Boolean)])] };
  fireGlobal(game, "youAttack", userId); // „Whenever you attack“ (einmal je Angriff)
  fireGlobal(game, "anyAttack", userId); // „Whenever one or more creatures attack“
  game.turn.phase = "blockers";
  game.priority = null;
  game.passed = [];
  addLog(
    game,
    `${game.players[userId].name} greift an: ${attackers.map(a => `${nameOf(game, a.id)} → ${game.players[a.target]?.name ?? nameOf(game, a.target)}`).join(", ")}.`
  );
  settleCombatWaiting(game);
  return ok();
}

/** Höchstzahl an Blockern erreicht oder Blocken kostet etwas: keine Pflicht (Regel 509.1c). */
export const blockExcused = (game, chosen, must) =>
  limitsOn(game, "blockTax", MECH).length > 0 || combatMax(game, "blockMax", [...new Set([...chosen.map(block => block.blocker), ...must.blockers])], MECH) !== null;

function declareBlockersAction(game, userId, action) {
  const combat = game.combat;
  if (!combat || !combat.phaseWaiting || game.turn.phase !== "blockers") return fail("Es werden gerade keine Blocker bestimmt.");
  if (game.stack.length > 0) return fail("Der Stapel muss zuerst aufgelöst werden.");
  if (!defendersOf(game).includes(userId) || combat.done.includes(userId)) return fail("Du musst nicht (mehr) blocken.");
  const list = Array.isArray(action.blocks) ? action.blocks : [];
  const chosen = [];
  for (const entry of list) {
    if (!isObject(entry) || typeof entry.blocker !== "string" || typeof entry.attacker !== "string") return fail("Ungültige Blocker.");
    const blocker = game.cards[entry.blocker];
    const already = chosen.filter(block => block.blocker === entry.blocker);
    if (already.some(block => block.attacker === entry.attacker) || (already.length > 0 && already.length >= blockLimit(game, blocker))) return fail(`${nameOf(game, entry.blocker)} darf nicht so viele Angreifer blocken.`);
    if (!blocker || blocker.owner !== userId || !game.players[userId].battlefield.includes(entry.blocker)) return fail("Blocker müssen auf deinem Schlachtfeld liegen.");
    const bdef = defOf(game, blocker);
    if (!bdef.types.creature || blocker.faceDown) return fail(`${bdef.name} ist keine Kreatur.`);
    if (blocker.tapped && !blocksTapped(game, blocker, MECH)) return fail(`${bdef.name} ist getappt und kann nicht blocken.`);
    if (!mayBlock(game, blocker)) return fail(`${bdef.name} kann nicht blocken.`);
    const attacker = combat.attackers.find(a => a.id === entry.attacker && attackTargetOwner(game, a.target) === userId);
    if (!attacker) return fail("Du kannst nur Angreifer blocken, die dich angreifen.");
    const acard = game.cards[attacker.id];
    const why = cannotBlockReason(game, acard, blocker);
    if (why) return fail(`${bdef.name} kann ${nameOf(game, acard.id)} nicht blocken (${why}).`);
    chosen.push({ blocker: entry.blocker, attacker: entry.attacker });
  }
  for (const attacker of combat.attackers.filter(a => game.cards[a.id] && attackTargetOwner(game, a.target) === userId)) {
    const count = chosen.filter(b => b.attacker === attacker.id).length;
    if (count > 1 && singleBlocker(game, game.cards[attacker.id])) return fail(`${nameOf(game, attacker.id)} kann nur von einer Kreatur geblockt werden.`);
    const needed = blockersNeeded(game, game.cards[attacker.id]);
    if (needed > 2 && count > 0 && count < needed) return fail(`${nameOf(game, attacker.id)} muss von mindestens ${needed} Kreaturen geblockt werden.`);
    if (count === 1 && needed === 2) {
      return fail(`${nameOf(game, attacker.id)} hat Drohung und muss von mindestens zwei Kreaturen geblockt werden.`);
    }
  }
  if (new Set(chosen.map(block => block.blocker)).size === 1 && (hasKeyword(game, game.cards[chosen[0].blocker], "no-block-alone") || soloBan(game, "block", chosen[0].blocker, MECH))) return fail(`${nameOf(game, chosen[0].blocker)} kann nicht allein blocken.`);
  const mostBlocks = combatMax(game, "blockMax", [...new Set(chosen.map(block => block.blocker))], MECH);
  if (mostBlocks !== null) return fail(`Es darf höchstens ${mostBlocks} Kreatur blocken.`);
  const must = missingBlock(game, userId, chosen);
  if (must && !blockExcused(game, chosen, must)) return fail(`${nameOf(game, must.attacker)} muss geblockt werden, wenn möglich.`);
  const blockCost = combatTax(game, "blockTax", chosen.map(block => ({ id: block.blocker, attacker: block.attacker, target: userId })), MECH);
  const blockFail = payCombat(game, userId, blockCost, "Blocken");
  if (blockFail) return fail(blockFail);
  combat.blocks.push(...chosen);
  for (const { blocker } of chosen) if (game.cards[blocker]) game.cards[blocker].blockedTurn = game.turn.number;
  for (const id of new Set(chosen.map(entry => entry.blocker))) if (game.cards[id]) fireTriggers(game, game.cards[id], "blocks");
  for (const entry of chosen) if (game.cards[entry.blocker] && game.cards[entry.attacker]) fireTriggers(game, game.cards[entry.attacker], "blockedBy", undefined, entry.blocker);
  for (const id of new Set(chosen.map(entry => entry.attacker))) {
    if (!game.cards[id]) continue;
    fireTriggers(game, game.cards[id], "becomesBlocked");
    emit(game, "w:blocked", { card: game.cards[id], player: game.cards[id].owner });
  }
  for (const entry of chosen) {
    const [blocker, attacker] = [game.cards[entry.blocker], game.cards[entry.attacker]];
    if (!blocker || !attacker) continue;
    emit(game, "w:blocks", { card: blocker, player: userId });
    emit(game, "w:blocksWhat", { card: blocker, player: userId, toCard: attacker });
    emit(game, "w:blockedBy", { card: attacker, player: attacker.owner, toCard: blocker });
    emit(game, "w:blockPair", { card: blocker, player: userId, toCard: attacker });
    emit(game, "w:blockPair", { card: attacker, player: attacker.owner, toCard: blocker });
  }
  combat.done.push(userId);
  addLog(
    game,
    chosen.length === 0
      ? `${game.players[userId].name} blockt nicht.`
      : `${game.players[userId].name} blockt: ${chosen.map(b => `${nameOf(game, b.blocker)} ← ${nameOf(game, b.attacker)}`).join(", ")}.`
  );
  settleCombatWaiting(game);
  return ok();
}

function mulliganAction(game, userId, action, random, now) {
  const player = game.players[userId];
  if (action.type === "concede") {
    eliminate(game, userId, "aufgegeben", now, random);
    if (game.phase === "mulligan" && alive(game).every(id => game.players[id].kept)) startPlaying(game, random);
    return ok();
  }
  if (action.type === "dice" || action.type === "coin") return handleAction(game, userId, action, random, now);
  if (player.kept) return fail("Du hast deine Starthand bereits behalten.");

  if (action.type === "mulligan") {
    if (player.mulligans >= HAND_SIZE - 1) return fail("Weitere Mulligans sind nicht möglich.");
    player.library.push(...player.hand);
    player.hand = [];
    shuffle(player.library, random);
    drawCards(game, userId, HAND_SIZE);
    player.mulligans += 1;
    addLog(game, `${player.name} nimmt einen Mulligan (${player.mulligans}).`);
    return ok();
  }

  if (action.type === "keep") {
    const free = game.format === "commander" ? 1 : 0;
    const bottomCount = Math.max(0, player.mulligans - free);
    const bottom = Array.isArray(action.bottom) ? action.bottom : [];
    if (new Set(bottom).size !== bottom.length || bottom.length !== bottomCount) {
      return fail(bottomCount === 0 ? "Du musst keine Karten unter die Bibliothek legen." : `Lege genau ${bottomCount} Karte${bottomCount === 1 ? "" : "n"} unter die Bibliothek.`);
    }
    for (const id of bottom) {
      if (!player.hand.includes(id)) return fail("Diese Karte ist nicht in deiner Hand.");
    }
    for (const id of bottom) {
      player.hand.splice(player.hand.indexOf(id), 1);
      player.library.unshift(id); // unten = Anfang der Liste
    }
    player.kept = true;
    addLog(game, `${player.name} behält die Starthand${bottomCount ? ` (${bottomCount} Karte${bottomCount === 1 ? "" : "n"} unten)` : ""}.`);
    if (alive(game).every(id => game.players[id].kept)) startPlaying(game, random);
    return ok();
  }
  return fail("Zuerst muss jeder Spieler seine Starthand behalten oder einen Mulligan nehmen.");
}

function startPlaying(game, random) {
  game.phase = "playing";
  const candidates = alive(game);
  const first = candidates[Math.floor(random() * candidates.length)];
  game.turn.first = first;
  game.turn.number = 1;
  game.turn.beganAt = Date.now();
  addLog(game, `${game.players[first].name} beginnt (zufällig bestimmt).`);
  // Leylines: „If ~ is in your opening hand, you may begin the game with it on the battlefield.“ (immer von Vorteil)
  for (const userId of [first, ...candidates.filter(id => id !== first)]) {
    const player = game.players[userId];
    for (const id of player.hand.filter(card => defOf(game, game.cards[card]).rules?.openingHand)) {
      player.hand.splice(player.hand.indexOf(id), 1);
      player.battlefield.push(id);
      enterBattlefield(game, game.cards[id]);
      addLog(game, `${player.name} beginnt mit ${nameOf(game, id)} auf dem Schlachtfeld.`);
    }
  }
  startTurn(game, first, { skipDraw: game.seats.length === 2 });
}

function moveAction(game, userId, action) {
  const player = game.players[userId];
  const found = locate(game, userId, action.id);
  if (!found) return fail("Das ist nicht deine Karte.");
  if (!ZONES.includes(action.to)) return fail("Unbekannte Zone.");
  const { zone: from, card } = found;
  const to = action.to;
  if (from === "library" && !player.looking?.includes(card.id)) {
    return fail("Karten aus der Bibliothek kannst du nur bewegen, nachdem du sie angesehen hast.");
  }

  const wasFaceDown = card.faceDown;
  player[from].splice(found.index, 1);
  if (player.looking) player.looking = player.looking.filter(id => id !== card.id);
  if (from === "battlefield" && card.mutStack) placeParts(game, splitMutated(game, card), to === "battlefield" ? "graveyard" : to);

  // Spielsteine verschwinden, sobald sie das Schlachtfeld verlassen.
  if (card.token && to !== "battlefield") {
    addLog(game, `${player.name}: Spielstein ${nameOf(game, card.id)} verschwindet.`);
    delete game.cards[card.id];
    return ok();
  }

  const publicFrom = PUBLIC_ZONES.has(from) && !wasFaceDown;
  if (from !== to) resetCardState(card);
  if (to === "library") {
    if (action.position === "bottom") player.library.unshift(card.id);
    else player.library.push(card.id);
  } else {
    player[to].push(card.id);
  }
  if (to === "battlefield" && from !== "battlefield") enterBattlefield(game, card);
  if (from === "command" && to !== "command") {
    player.cmdCasts[card.id] = (player.cmdCasts[card.id] ?? 0) + 1;
  }
  if (action.faceDown === true && (to === "battlefield" || to === "exile")) card.faceDown = true;
  if (from === "battlefield") offerCommanderReturn(game, card, to);

  const hiddenMove = (!PUBLIC_ZONES.has(to) || card.faceDown) && !publicFrom;
  const name = hiddenMove ? "eine Karte" : nameOf(game, card.id);
  addLog(game, `${player.name} bewegt ${name}: ${ZONE_LABELS[from]} → ${ZONE_LABELS[to]}${to === "library" ? (action.position === "bottom" ? " (unten)" : " (oben)") : ""}.`);
  return ok();
}

/**
 * Selbstheilung: Wartet niemand auf eine Auswahl oder einen Kartentext und hat trotzdem kein lebender Spieler die Priorität,
 * bekommt der aktive Spieler sie. So kann der Zustand „alle warten auf alle“ nicht entstehen.
 */
export function repairGame(game) {
  if (game.phase !== "playing") return false;
  if (game.choice || game.manual || game.pendingDiscard || game.combat?.phaseWaiting) return false;
  const holder = game.priority ? game.players[game.priority] : null;
  if (holder && !holder.eliminated) return false;
  const active = game.turn.active && !game.players[game.turn.active]?.eliminated ? game.turn.active : alive(game)[0];
  if (!active) return false;
  game.priority = active;
  game.passed = [];
  addLog(game, "Der Spielzustand wurde korrigiert.");
  return true;
}

/** Spiel abbrechen (Raum geschlossen oder abgelaufen); liefert die Zusammenfassung für den Verlauf. */
export function abortGame(game, now = Date.now()) {
  if (game.phase === "ended") return game.summary;
  finishGame(game, now, true);
  return game.summary;
}

/** Spieler verlässt mitten im Spiel: gilt als aufgegeben. */
export function playerLeft(game, userId, { random = Math.random, now = Date.now() } = {}) {
  if (!game.players[userId] || game.phase === "ended") return;
  eliminate(game, userId, "hat den Raum verlassen", now, random);
  if (game.phase === "mulligan" && alive(game).every(id => game.players[id].kept)) startPlaying(game, random);
}

export { poolTotal };

/** Hilfsfunktionen für den Bot (nur lesend). */
/** Größtes bezahlbares X eines Zaubers aus Hand oder Kommandozone bzw. einer Fähigkeit im Spiel (`index`). */
function affordX(game, userId, id, index = null, cap = 20) {
  const card = game.cards[id];
  const def = defOf(game, card);
  const player = game.players[userId];
  let fits;
  if (index !== null) {
    const ability = abilitiesOf(game, card)[index];
    const sources = manaSources(game, userId, { def, ability: true, costX: true }).filter(source => source.id !== id);
    fits = x => planPayment({ manaCost: ability.cost.mana, x, pool: player.pool, sources }).ok;
  } else {
    const zone = locate(game, userId, id)?.zone;
    const tax = zone === "command" ? 2 * (player.cmdCasts[id] ?? 0) : 0;
    const args = { manaCost: def.manaCost, zone, cardId: id, extraGeneric: tax - costReduction(game, def, userId, zone, { cardId: id }), pool: player.pool, sources: manaSources(game, userId, { def, card, zone }) };
    fits = x => planWithAlternatives(game, userId, def, { ...args, x }).plan.ok;
  }
  let x = 0;
  while (x < cap && fits(x + 1)) x += 1;
  return x;
}

/** Nur die eigenen Karten mit ihren Möglichkeiten (für den Bot; die ganze Ansicht braucht er nicht). */
function ownView(game, userId) {
  attachmentCache = { game, map: attachmentMap(game) };
  try {
    const { hand, command, battlefield } = game.players[userId];
    const show = id => cardView(game, id, userId);
    return { hand: hand.map(show), command: command.map(show), battlefield: battlefield.map(show) };
  } finally {
    attachmentCache = null;
  }
}

export const _internals = { reading, ownView, affordX, abilitiesOf, subjectMatches, manaSources, defOf, powerOf, toughnessOf, hasKeyword, onBattlefield, alive, cannotBlockReason, attackTargetOwner, attackNeedsMet, attackProblem, forcedAttackers, finishTurn };
