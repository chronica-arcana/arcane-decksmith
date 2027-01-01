/**
 * Mengenangaben in Kartentexten („where X is …“, „equal to …“, „for each …“) als berechenbare Beschreibung.
 *
 * `parseQuantity("the number of Vampires you control")` → `{ kind: "count", spec: {...}, who: "you" }`.
 * Ausgewertet wird die Beschreibung von der Spiel-Engine (`evalQuantity` in gameLogic.js).
 * Unbekannte Formulierungen ergeben `null` – dann bleibt der Satz unverstanden (kein stilles Raten).
 */

import { broadQuantity } from "./amounts.js";
import { broadCondition } from "./conditions.js";
import { rareQuantity } from "./rareText.js";
import { peakQuantity } from "./peakText.js";
import { mechCondition, mechQuantity } from "./mechText.js";

/** Plural → Singular für einfache Nomen („Vampires“ → „vampire“, „artifact creatures“ → „artifact creature“). */
export function singular(phrase) {
  return phrase
    .trim()
    .split(" ")
    .map((word, index, words) => (index === words.length - 1 ? word === "plains" ? word : /^(?:el|dwar|wol|werewol)ves$/.test(word) ? word.replace(/ves$/, "f") : word.replace(/(?<!zomb|faer)ies$/, "y").replace(/(?<!s)s$/, "") : word))
    .join(" ");
}

const REF = { its: "it", "~'s": "self", "that creature's": "it", "that permanent's": "it", "that card's": "it", "that spell's": "it", "that artifact's": "it", "the sacrificed creature's": "sacrificed", "the exiled creature's": "exiled", "the exiled card's": "exiled", "enchanted creature's": "attached", "equipped creature's": "attached" };

/**
 * @param {string} text Mengenangabe (ohne „where X is“/„equal to“)
 * @param {(phrase: string) => object|null} parseSpec Ziel-Parser des Kartentexts (für Zählfilter)
 */
export function parseQuantity(text, parseSpec) {
  let t = String(text ?? "").toLowerCase().trim().replace(/[.,]$/, "");
  let mult = 1;
  if (t.startsWith("twice ")) {
    mult = 2;
    t = t.slice(6);
  }
  let half = null;
  const halved = t.match(/^half (.+?), rounded (up|down)$/);
  if (halved && mult === 1) [, t, half] = halved;
  const done = q => (q ? { ...q, ...(mult !== 1 ? { mult } : {}), ...(half ? { half } : {}) } : null);
  let m;
  if ((m = t.match(/^(its|~'s|that creature's|that permanent's|that card's|that spell's|that artifact's|the sacrificed creature's|the exiled creature's|the exiled card's|enchanted creature's|equipped creature's) (power|toughness|mana value)$/))) {
    return done({ kind: "stat", ref: REF[m[1]], stat: m[2] === "mana value" ? "mv" : m[2] });
  }
  if ((m = t.match(/^the (power|toughness|mana value) of (?:it|that card|that creature|the sacrificed (?:permanent|creature|artifact)|the exiled card)$/))) {
    return done({ kind: "stat", ref: /sacrificed/.test(t) ? "sacrificed" : "it", stat: m[1] === "mana value" ? "mv" : m[1] });
  }
  if ((m = t.match(/^the sacrificed (?:permanent|creature|artifact)'s (power|toughness|mana value)$/))) return done({ kind: "stat", ref: "sacrificed", stat: m[1] === "mana value" ? "mv" : m[1] });
  if (/^your life total$/.test(t)) return done({ kind: "life" });
  if (/^the (?:amount of )?life you(?:'ve)? gained this turn$/.test(t)) return done({ kind: "lifeGained" });
  if (/^the number of basic land types among lands you control$/.test(t)) return done({ kind: "domain" });
  if (/^the number of cards you've drawn this turn$/.test(t)) return done({ kind: "drawnThisTurn" });
  if (/^the number of card types among cards in your graveyard$/.test(t)) return done({ kind: "graveyardTypes" });
  if (/^the number of creatures that died this turn$/.test(t)) return done({ kind: "diedThisTurn" });
  if (/^the number of creatures in your party$/.test(t)) return done({ kind: "party" });
  if (/^the total power of creatures you control$/.test(t)) return done({ kind: "totalPower" });
  if ((m = t.match(/^the number of (?:(creature|land|artifact|enchantment|instant and sorcery|instant|sorcery) )?cards in all graveyards$/))) return done({ kind: "zone", zone: "allGraveyards", type: m[1] ?? null });
  if (/^the life lost this way$/.test(t)) return done({ kind: "lifeLost" });
  if (/^the number of opponents?(?: you have)?$/.test(t)) return done({ kind: "opponents" });
  if (/^the number of opponents? you attacked this turn$/.test(t)) return done({ kind: "oppAttacked" });
  if ((m = t.match(/^the number of (.+?) you control of the chosen type$/))) {
    const spec = parseSpec(`target ${singular(m[1])}`);
    return spec ? done({ kind: "count", spec: { ...spec, chosenType: true }, who: "you" }) : null;
  }
  if ((m = t.match(/^the greatest (power|toughness) among (.+?) you control$/)) && !/^(creatures|other creatures)$/.test(m[2])) {
    const spec = parseSpec(`target ${singular(m[2])}`);
    return spec && ["creature", "myCreature"].includes(spec.kind) ? done({ kind: "greatest", stat: m[1], what: "creature", spec }) : null;
  }
  if (/^the total mana value of historic permanents you control$/.test(t)) return done({ kind: "totalMv", spec: { kind: "permanent", historic: true } });
  if (/^your devotion to that color$/.test(t)) return done({ kind: "devotionChosen" });
  if (/^the number of cards? in your hand$/.test(t)) return done({ kind: "zone", zone: "hand" });
  if ((m = t.match(/^the number of (?:(creature|land|artifact|enchantment|instant and sorcery|instant|sorcery|permanent) )?cards? in your graveyard$/))) return done({ kind: "zone", zone: "graveyard", type: m[1] ?? null });
  if ((m = t.match(/^the number of (?:([+-]1\/[+-]1|[a-z]+) )?counters? on (~|it|that creature)$/))) return done({ kind: "counters", counter: m[1] ?? "any", ref: m[2] === "~" ? "self" : "it" });
  if ((m = t.match(/^the greatest (power|toughness|mana value) among (creatures|artifacts|permanents|other creatures) you control$/))) {
    return done({ kind: "greatest", stat: m[1] === "mana value" ? "mv" : m[1], what: m[2].replace(/^other /, "").replace(/s$/, ""), other: m[2].startsWith("other") });
  }
  if (/^the greatest mana value among cards revealed this way$/.test(t)) return done({ kind: "revealed", stat: "greatest" });
  if ((m = t.match(/^the number of (nonland )?cards? revealed this way$/))) return done({ kind: "revealed", nonland: Boolean(m[1]) });
  if (/^the total mana value of those cards$/.test(t)) return done({ kind: "milledTotal" });
  if ((m = t.match(/^the number of opponents who control an? (.+)$/))) {
    const spec = parseSpec(`target ${m[1]}`);
    return spec ? done({ kind: "oppsControl", spec }) : null;
  }
  if ((m = t.match(/^your devotion to (white|blue|black|red|green)(?: and (white|blue|black|red|green))?$/))) return done({ kind: "devotion", colors: [m[1], m[2]].filter(Boolean).map(word => COLOR_WORDS[word]) });
  if (/^(?:the number of spells|the number of spell) you've cast this turn$/.test(t)) return done({ kind: "castsThisTurn" });
  if ((m = t.match(/^the number of (.+?) you control (with .+)$/))) {
    const spec = parseSpec(`target ${singular(m[1])} ${m[2]}`);
    return spec ? done({ kind: "count", spec, who: "you" }) : null;
  }
  if (/^the number of colors? of mana spent to cast (?:~|it)$/.test(t)) return done({ kind: "colorsSpent" });
  if (/^the number of your opponents who were dealt combat damage by ~ or a dragon this turn$/.test(t)) return done({ kind: "oppsHitBySelfOrDragon" });
  if (/^the number of differently named lands you control$/.test(t)) return done({ kind: "distinctLands" });
  if ((m = t.match(/^the number of (nonartifact creatures|permanents?|creatures?) destroyed this way$/))) return done({ kind: "destroyedThisWay", ...(/nonartifact/.test(m[1]) ? { nonartifactCreatures: true } : {}) });
  if ((m = t.match(/^the number of (creature |land |artifact )?cards? exiled this way$/))) return done({ kind: "exiledThisWay", type: m[1] ? m[1].trim() : null });
  if (/^the number of opponents who control more creatures than you$/.test(t)) return done({ kind: "oppsMoreCreatures" });
  if (/^the number of counters among creatures you control$/.test(t)) return done({ kind: "countersAmong" });
  if (/^the number of other attacking creatures? that shares? a creature type with it$/.test(t)) return done({ kind: "sharesTypeAttacking" });
  if (/^that card's mana value$/.test(t)) return done({ kind: "discardedStat" });
  if ((m = t.match(/^the number of (players?|opponents?) who lost life this turn$/))) return done({ kind: "playersLostLife", who: m[1].startsWith("opponent") ? "opp" : "any" });
  if (/^the number of colors? among permanents you control$/.test(t)) return done({ kind: "colorsAmong" });
  if (/^the number of attacking creatures(?: you control)?$/.test(t)) return done({ kind: "attacking" });
  if ((m = t.match(/^the number of (.+?) (you control|your opponents control|on the battlefield|that player controls|target player controls)( that entered (?:the battlefield )?this turn)?$/))) {
    const other = /^other /.test(m[1]);
    const parsed = parseSpec(`target ${singular(m[1].replace(/^other /, ""))}`);
    const spec = parsed ? { ...parsed, ...(other ? { another: true } : {}), ...(m[3] ? { enteredThisTurn: true } : {}) } : parsed;
    if (!spec) return done(rareQuantity(t, parseSpec));
    return done({ kind: "count", spec, who: { "you control": "you", "your opponents control": "opp", "on the battlefield": "all", "that player controls": "subject", "target player controls": "subject" }[m[2]] });
  }
  return done(mechQuantity(t) ?? broadQuantity(t, { parseQuantity, parseSpec, singular }) ?? peakQuantity(t, parseSpec, rest => parseQuantity(rest, parseSpec)));
}

/** „… for each <Filter>“: Menge, mit der die Zahl der Effekte multipliziert wird. */
export function parseForEach(tail, parseSpec) {
  return parseQuantity(`the number of ${tail}`, parseSpec);
}

/** Setzt die Mengenangabe auf alle Effekte, deren Zahl „X“ ist (auch verschachtelt, z. B. in „may“). */
export function attachQuantity(effects, quantity, field = "xRef") {
  return effects.map(effect => {
    const next = { ...effect };
    if (["X", "-X"].includes(next.n) || ["X", "-X"].includes(next.p) || ["X", "-X"].includes(next.th) || next.count === "X") next[field] = quantity;
    if (Array.isArray(next.effects)) next.effects = attachQuantity(next.effects, quantity, field);
    return next;
  });
}

/** Hat ein Effekt (oder ein verschachtelter) eine X-Zahl? */
export const usesX = effects => effects.some(effect => ["X", "-X"].includes(effect.n) || effect.count === "X" || ["X", "-X"].includes(effect.p) || ["X", "-X"].includes(effect.th) || (Array.isArray(effect.effects) && usesX(effect.effects)));

const ownX = effect => [effect.n, effect.count, effect.p, effect.th].some(v => v === "X" || v === "-X") || Object.values(effect.filter ?? {}).includes("X") || /\{x\}/i.test(effect.unlessPay ?? "");

/** Steht irgendwo ein X, dessen Wert nirgends beschrieben ist? */
export const unboundX = effects => effects.some(effect => (ownX(effect) && !effect.xRef && !effect.xPer && !effect.nFromDamage) || (Array.isArray(effect.effects) && unboundX(effect.effects)));

/** Trägt eine Menge überall dort nach, wo sie noch fehlt (Vorhandenes bleibt). */
export const bindX = (effects, quantity) =>
  effects.map(effect => {
    const next = Array.isArray(effect.effects) ? { ...effect, effects: bindX(effect.effects, quantity) } : effect;
    return unboundX([{ ...effect, effects: undefined }]) ? attachQuantity([{ ...next, effects: undefined }], quantity).map(item => ({ ...item, ...(next.effects ? { effects: next.effects } : {}) }))[0] : next;
  });

/**
 * Formt „… equal to <Menge>“ in die X-Form um, damit die normalen Satzregeln greifen.
 * @returns {{ text: string, quantity: string } | null}
 */
export function rewriteEqualTo(sentence) {
  const s = sentence.trim().replace(/\.$/, "");
  let m;
  const rules = [
    [/^(.+?) deals? damage equal to (.+?) to (.+)$/i, mm => [`${mm[1]} deals X damage to ${mm[3]}`, mm[2]]],
    [/^(.+?) deals? damage to (.+?) equal to (.+)$/i, mm => [`${mm[1]} deals X damage to ${mm[2]}`, mm[3]]],
    [/^(you|target player|each opponent|each player|that player) (gains?|loses?) life equal to (.+)$/i, mm => [`${mm[1]} ${mm[2]} X life`, mm[3]]],
    [/^(you |target player |that player )?draws? cards equal to (.+)$/i, mm => [`${mm[1] ?? ""}draw X cards`, mm[2]]],
    [/^(you |target player |that player |each opponent )?mills? cards equal to (.+)$/i, mm => [`${mm[1] ?? ""}mill X cards`, mm[2]]],
    [/^(?:you )?create a number of (.+?) equal to (.+)$/i, mm => [`create X ${mm[1]}`, mm[2]]],
    [/^put a number of (.+?) counters on (.+?) equal to (.+)$/i, mm => [`put X ${mm[1]} counters on ${mm[2]}`, mm[3]]],
    [/^put a number of (.+?) counters equal to (.+?) on (.+)$/i, mm => [`put X ${mm[1]} counters on ${mm[3]}`, mm[2]]],
    [/^(.+?) gets? \+x\/\+0 until end of turn, where x is (.+)$/i, mm => [`${mm[1]} gets +X/+0 until end of turn`, mm[2]]]
  ];
  for (const [re, build] of rules) {
    if ((m = s.match(re))) {
      const [text, own] = build(m);
      const quantity = /^~ deals/i.test(s) ? own.replace(/^its /i, "~'s ") : own; // „~ deals damage equal to its power to target …“
      return { text, quantity };
    }
  }
  return null;
}

const COUNT = { thirteen: 13, fourteen: 14, seventeen: 17, a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30 };
const countOf = word => (/^\d+$/.test(word) ? Number(word) : COUNT[word] ?? null);

/**
 * Bedingungen („intervening if“): `parseCondition("you control three or more artifacts")`.
 * Rückgabe: Beschreibung für `evalCondition` in gameLogic.js oder `null` (unbekannt → Satz bleibt unverstanden).
 */
export function parseCondition(text, parseSpec) {
  return knownCondition(text, parseSpec) ?? mechCondition(String(text ?? "")) ?? broadCondition(String(text ?? ""), { parseCondition, parseQuantity, parseSpec, singular });
}

function knownCondition(text, parseSpec) {
  const t = String(text ?? "").toLowerCase().trim();
  let m;
  // „you control an Island or a Swamp“, „an opponent controls a Forest and you control a Plains“
  if ((m = t.match(/^you control (an? [a-z]+) or (an? [a-z]+)$/))) {
    const conds = [m[1], m[2]].map(part => parseCondition(`you control ${part}`, parseSpec));
    return conds.every(Boolean) ? { kind: "anyOf", conds } : null;
  }
  if ((m = t.match(/^(an opponent controls an? .+?) and (you control .+)$/))) {
    const conds = [m[1], m[2]].map(part => parseCondition(part, parseSpec));
    return conds.every(Boolean) ? { kind: "allOf", conds } : null;
  }
  if ((m = t.match(/^an opponent controls an? (.+)$/))) {
    const spec = parseSpec(`target ${m[1]}`);
    return spec ? { kind: "quantityAtLeast", n: 1, q: { kind: "count", spec, who: "opp" } } : null;
  }
  if ((m = t.match(/^you control no (.+)$/))) {
    const spec = parseSpec(`target ${singular(m[1])}`);
    return spec ? { kind: "controls", n: 1, spec, negate: true } : null;
  }
  if (/^you cast (?:it|~)$/.test(t)) return { kind: "wasCast" };
  if (/^you cast (?:it|~) from your hand$/.test(t)) return { kind: "castFromHand" };
  if (/^you created a token this turn$/.test(t)) return { kind: "tokenCreated" };
  if ((m = t.match(/^you attacked with (two|three|four|\d+) or more creatures this turn$/))) return { kind: "attackedWith", n: countOf(m[1]) };
  if ((m = t.match(/^there are (\w+) or more card types among cards in your graveyard$/)) && countOf(m[1])) return { kind: "quantityAtLeast", n: countOf(m[1]), q: { kind: "graveyardTypes" } };
  if ((m = t.match(/^there are (\w+) or more (creatures|artifacts|lands|enchantments) on the battlefield$/)) && countOf(m[1])) return { kind: "quantityAtLeast", n: countOf(m[1]), q: { kind: "count", spec: { kind: m[2].slice(0, -1) }, who: "any" } };
  if ((m = t.match(/^creatures you control have total power (\d+) or greater$/))) return { kind: "quantityAtLeast", n: Number(m[1]), q: { kind: "totalPower" } };
  if ((m = t.match(/^an opponent (?:has )?cast (\w+) or more spells this turn$/)) && countOf(m[1])) return { kind: "oppCastCount", n: countOf(m[1]) };
  if ((m = t.match(/^an opponent has (\d+) or less life$/))) return { kind: "oppLowLife", n: Number(m[1]) };
  if (/^(?:it's|~ is) attacking$/.test(t)) return { kind: "selfAttacking" };
  if (/^~ attacked this turn$/.test(t)) return { kind: "selfAttacked" };
  if ((m = t.match(/^you control (\w+) or more lands with different names$/))) return countOf(m[1]) ? { kind: "quantityAtLeast", n: countOf(m[1]), q: { kind: "distinctLands" } } : null;
  if (/^you control three or more creatures with different powers$/.test(t)) return { kind: "coven" };
  if ((m = t.match(/^you control (a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|\d+)(?: or more)? (.+)$/)) && !/^(commander|your commander)$/.test(m[2])) {
    const n = countOf(m[1]);
    const spec = parseSpec(`target ${singular(m[2].replace(/ other than ~$/, ""))}`);
    return n && spec ? { kind: "controls", n, spec, other: / other than ~$/.test(m[2]) } : null;
  }
  if ((m = t.match(/^you control (?:a|your) commander$/))) return { kind: "commander" };
  if ((m = t.match(/^you don't control an? (.+)$/))) {
    const spec = parseSpec(`target ${singular(m[1])}`);
    return spec ? { kind: "controls", n: 1, spec, negate: true } : null;
  }
  if (/^you attacked (?:with a creature )?this turn$/.test(t)) return { kind: "attacked" };
  if ((m = t.match(/^you gained (?:(\d+) or more )?life this turn$/))) return { kind: "gainedLife", n: m[1] ? Number(m[1]) : 1 };
  if ((m = t.match(/^(a player|an opponent) lost (?:(\d+) or more )?life this turn$/))) return { kind: "playerLostLife", who: m[1] === "an opponent" ? "opp" : "any", n: m[2] ? Number(m[2]) : 1 };
  if (/^you're the monarch$/.test(t)) return { kind: "monarch" };
  if (/^~ is tapped$/.test(t)) return { kind: "selfTapped" };
  if (/^~ is untapped$/.test(t)) return { kind: "selfUntapped" };
  if (/^an opponent controls more lands than you$/.test(t)) return { kind: "oppMoreLands" };
  if ((m = t.match(/^you have (\d+) or (more|less) life$/))) return { kind: "life", n: Number(m[1]), op: m[2] === "more" ? "gte" : "lte" };
  if (/^you have no cards in hand$/.test(t)) return { kind: "emptyHand" };
  if ((m = t.match(/^(?:there are )?(\w+) or more cards (?:are )?in your graveyard$/))) return countOf(m[1]) ? { kind: "graveyard", n: countOf(m[1]) } : null;
  if (/^(?:~|it|this spell) was cast from your hand$/.test(t)) return { kind: "castFromHand" };
  if (/^it's the first combat phase of (?:your|the) turn$/.test(t)) return { kind: "firstCombat" };
  if ((m = t.match(/^(?:~|it|this spell) was cast from exile$/))) return { kind: "castFromExile" };
  if ((m = t.match(/^you cast (?:~|it|this spell) during your main phase$/))) return { kind: "castInMain" };
  if (/^(?:~|it|this spell) was kicked$/.test(t)) return { kind: "kicked" };
  if (/^a card left your graveyard this turn$/.test(t)) return { kind: "gyLeftThisTurn" };
  if ((m = t.match(/^an? (non)?([a-z]+) card was (discarded|milled) this way$/))) return { kind: m[3] === "discarded" ? "discardedType" : "milledType", type: m[2], ...(m[1] ? { non: true } : {}) };
  if (/^its power is less than ~'s power$/.test(t)) return { kind: "subjectPower", op: "lt" };
  if (/^that player controls more lands than you$/.test(t)) return { kind: "subjectMoreLands" };
  if (/^it isn't that player's turn$/.test(t)) return { kind: "notSubjectTurn" };
  if (/^it doesn't have the same name as another creature you control or a creature card in your graveyard$/.test(t)) return { kind: "uniqueName" };
  if ((m = t.match(/^you put (two|three|\d+) or more \+1\/\+1 counters on creatures this way$/))) return { kind: "countersPlaced", n: /^\d+$/.test(m[1]) ? Number(m[1]) : { two: 2, three: 3 }[m[1]] };
  if (/^it has greater power than ~$/.test(t)) return { kind: "subjectPower", op: "gt" };
  if ((m = t.match(/^(?:~|it) has power (\d+) or greater$/)) || (m = t.match(/^~'s power is (\d+) or greater$/))) return { kind: "selfPower", n: Number(m[1]) };
  if ((m = t.match(/^(?:the exiled card's|its|that card's) mana value is (\d+) or greater$/))) return { kind: "quantityAtLeast", n: Number(m[1]), q: { kind: "stat", ref: "it", stat: "mv" } };
  if ((m = t.match(/^(?:~|it|she|he) has (one|two|three|four|five|six|seven|eight|nine|ten|\d+) or more ([a-z+/1-]+) counters on (?:it|her|him|~)$/))) return { kind: "selfCounters", counter: m[2], n: /^\d+$/.test(m[1]) ? Number(m[1]) : { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }[m[1]] };
  if ((m = t.match(/^the player is your opponent and has (one|two|three|four|five|six|seven|\d+) or more cards in (?:hand|their hand)$/))) return { kind: "subjectOppHand", n: /^\d+$/.test(m[1]) ? Number(m[1]) : { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 }[m[1]] };
  if ((m = t.match(/^you've cast (two|three|four|\d+) or more (noncreature )?spells this turn$/))) return { kind: "castCount", n: countOf(m[1]), noncreature: Boolean(m[2]) };
  if ((m = t.match(/^an opponent has (\w+) or more cards in their graveyard$/))) return countOf(m[1]) ? { kind: "oppGraveyard", n: countOf(m[1]) } : null;
  if (/^it's your main phase$/.test(t)) return { kind: "allOf", conds: [{ kind: "yourTurn" }, { kind: "popular", what: "mainPhase" }] };
  if (/^it's your turn$/.test(t)) return { kind: "yourTurn" };
  if (/^it's not your turn$/.test(t)) return { kind: "notYourTurn" };
  return null;
}

const COLOR_WORDS = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const KEYWORD_WORDS = ["flying", "haste", "trample", "vigilance", "menace", "lifelink", "deathtouch", "reach", "first strike", "double strike", "hexproof", "indestructible"];

/**
 * Ausnahmen bei Kopien („except it isn't legendary, it's a 4/4 black Zombie, it has haste“).
 * Rückgabe: Änderungen für die Kopie oder `null`, wenn eine Ausnahme unbekannt ist.
 */
export function parseCopyExceptions(text) {
  const mods = { kws: [], addSubtypes: [] };
  if (!text) return mods;
  // Pronomen vereinheitlichen („her name“, „he's a …“, „his other types“) und „… and has menace“ als eigenen Teil
  const normalized = text
    .toLowerCase()
    .replace(/\.$/, "")
    .replace(/\b(?:her|his)\b/g, "its")
    .replace(/\b(?:she|he)\b/g, "it")
    .replace(/\b(?:she's|he's)\b/g, "it's")
    .replace(/(other types) and (?:has|have) /, "$1, it has ");
  // „a 4/4 Dragon creature with flying in addition to its other types“
  const flat = normalized.replace(/ with ([a-z ]+?) in addition to its other types/, (all, word) => (KEYWORD_WORDS.includes(word) ? (mods.kws.push(word), " in addition to its other types") : all));
  const parts = flat.split(/,\s*(?:and\s+)?|\s+and\s+(?=it|its|they)/).map(part => part.trim()).filter(Boolean);
  for (const part of parts) {
    let m;
    if (/^(?:it|they) (?:isn't|aren't) legendary$/.test(part)) mods.nonlegendary = true;
    else if (/^its name is ~$/.test(part)) mods.keepName = true;
    else if ((m = part.match(/^it has "~'s power and toughness are each equal to (.+?)\.?"$/))) {
      const q = parseQuantity(m[1], () => null);
      if (!q) return null;
      mods.dynamicQ = q;
    }
    else if ((m = part.match(/^it (?:has|gains) (?:([a-z ]+?) and )?this ability$/)) && (!m[1] || KEYWORD_WORDS.includes(m[1]))) {
      mods.keepAbility = true;
      if (m[1]) mods.kws.push(m[1]);
    } else if (/^it's legendary in addition to its other types$/.test(part)) mods.legendary = true;
    else if ((m = part.match(/^(?:it|they) (?:has|have|gains?) ([a-z ]+)$/)) && KEYWORD_WORDS.includes(m[1])) mods.kws.push(m[1]);
    else if ((m = part.match(/^(?:it's|they're) (?:a|an) ((?:\d+\/\d+ )?(?:(?:white|blue|black|red|green|colorless|legendary) )*(?:[a-z]+ )*?)(?:creature )?in addition to its other types$/))) {
      const words = m[1].trim().split(/\s+/).filter(Boolean);
      for (const word of words) {
        if (/^\d+\/\d+$/.test(word)) [mods.power, mods.toughness] = word.split("/").map(Number);
        else if (COLOR_WORDS[word]) mods.color = COLOR_WORDS[word];
        else if (word === "artifact") mods.artifact = true;
        else if (word === "legendary") mods.legendary = true;
        else if (word === "enchantment") mods.enchantment = true;
        else if (word === "creature") mods.addTypes = [...(mods.addTypes ?? []), word];
        else if (word !== "colorless") mods.addSubtypes.push(word);
      }
    } else if ((m = part.match(/^(?:it's|they're) (?:a|an) (\d+)\/(\d+) ((?:(?:white|blue|black|red|green) )*)([a-z]+)$/))) {
      mods.power = Number(m[1]);
      mods.toughness = Number(m[2]);
      const color = m[3].trim().split(/\s+/).find(word => COLOR_WORDS[word]);
      if (color) mods.color = COLOR_WORDS[color];
      mods.addSubtypes.push(m[4]);
    } else if ((m = part.match(/^(?:it|they) (?:enters|enter) with (\w+) additional \+1\/\+1 counters? on (?:it|them)$/))) mods.plusCounters = m[1];
    else if (/^it's an artifact in addition to its other types$/.test(part)) mods.artifact = true;
    else if (/^it's an enchantment in addition to its other types$/.test(part)) mods.enchantment = true;
    else if (/^it's legendary$/.test(part)) mods.legendary = true;
    else if (/^it has changeling$/.test(part)) mods.kws.push("changeling");
    else if ((m = part.match(/^it's (?:a|an) ([a-z]+)(?: creature)? in addition to its other (?:creature|land) types$/))) mods.addSubtypes.push(m[1]);
    else if ((m = part.match(/^it enters with an? ([a-z]+) counter on it$/))) mods.enterCounter = m[1];
    else return null;
  }
  return mods;
}
