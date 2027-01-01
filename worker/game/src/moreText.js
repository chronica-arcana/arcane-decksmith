/**
 * Fünfte Satzgruppe: „that much/that many“ aus dem auslösenden Ereignis, Handtausch („discards their hand, then draws
 * that many cards“), „you may have <wer> <tut etwas>“, Aktivierungsgrenzen, doppelt auslösende Fähigkeiten,
 * Verzauberungsziele und Karten der Starthand.
 *
 * Unbekanntes ergibt überall `null` – der Satz bleibt dann unverstanden.
 */
import { timingCondition } from "./limitText.js";
import { attachQuantity, parseCondition, usesX } from "./quantity.js";

const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const numberOf = word => (/^\d+$/.test(word) ? Number(word) : NUMBERS[word] ?? null);

/** Ereignisse, die eine Zahl mitbringen (Schaden, Leben, Energie, Hellsicht …). */
export const COUNTED_EVENTS = new Set(["dealsDamage", "dealtDamage", "dealsCombatDamage", "w:damage", "lifeLoss", "youGainLife", "w:firstGain", "w:firstLoss", "w:scry", "w:surveil", "w:energy"]);
/** Vor „that many“ genannte Handlungen können selbst die gemeinte Zahl sein – dann ist der Bezug nicht sicher. */
const OTHER_COUNT = /\b(?:discard|reveal|search|sacrifice|exile|return|destroy|remove|mill|pay|counters?|choose|roll|cards?|look|untap|tap|create|lose|gain|draw)/i;

/** Meint „that much/that many“ in diesem Auslöser die Zahl des Ereignisses? */
export const countsEvent = (events, text) => {
  const at = text.search(/\bthat (?:much|many)\b/i);
  return at !== -1 && events.every(event => COUNTED_EVENTS.has(event.event) || (event.batch && ["w:discard", "permanentEnters"].includes(event.event))) && !OTHER_COUNT.test(text.slice(0, at).replace(/^.*?(?:you may|if you do,?|when you do,?)\s*$/i, "").replace(/\b(?:it|~|you|that player|target opponent|they)\b/gi, "").replace(/\b(?:gain|lose|draw|mill|create|exile|discard|look at)s?\s*$/i, ""));
};

const THIRD = { have: "has", do: "does", fight: "fights", discard: "discards", draw: "draws" };
const third = verb => THIRD[verb] ?? (/(?:s|sh|ch|x|o)$/.test(verb) ? `${verb}es` : `${verb}s`);
const VERBS = "lose|gain|discard|draw|mill|deal|fight|get|sacrifice|shuffle|create|connive|block|become|exile|untap|tap|scry|surveil";
const PLAIN = new Set(["it", "~", "that player", "target player", "target opponent", "each opponent", "each player", "an opponent", "its controller", "that creature", "target creature", "target land you control", "enchanted creature", "equipped creature"]);

const HAND_WHO = { "each player": { k: "each" }, "each opponent": { k: "eachOpp" }, "that player": { k: "subject" }, you: { k: "you" } };
function handWho(word, specs, h) {
  if (!word) return { k: "you" };
  if (HAND_WHO[word]) return HAND_WHO[word];
  const t = h.addTarget(specs, word);
  return t === null ? null : { k: "target", t };
}

/** @returns {Array<object>|null} Effekte des Satzes */
export function moreSentence(raw, specs, h) {
  const s = raw.trim().replace(/\.$/, "");
  const lower = s.toLowerCase();
  let m;

  // Handtausch: abwerfen / einmischen / darunterlegen / exilieren, dann ebenso viele ziehen
  if ((m = lower.match(/^(?:(you|each player|each opponent|that player|target player|target opponent) )?(discards?|shuffles?|puts?|exiles?) (?:(?:all )?(?:the )?cards (?:in|from) (?:your|their) hand|(?:your|their) hand)( into (?:your|their) library| on the bottom of (?:your|their) library(?: in any order| in a random order)?)?, then draws? that many cards( plus one| minus one)?$/))) {
    const verb = m[2].replace(/s$/, "");
    const how = { discard: "discard", exile: "exile", shuffle: /into/.test(m[3] ?? "") ? "shuffle" : null, put: /bottom/.test(m[3] ?? "") ? "bottom" : null }[verb];
    if (!how || (m[3] && ["discard", "exile"].includes(how))) return null;
    const who = handWho(m[1], specs, h);
    return who && [{ type: "handSwap", who, how, ...(m[4] ? { plus: /plus/.test(m[4]) ? 1 : -1 } : {}) }];
  }
  if ((m = lower.match(/^(?:(you|each player|each opponent|that player|target player|target opponent) )?discards? (any number of|up to (\w+)) cards, then draws? that many cards( plus one)?$/))) {
    const max = m[3] ? numberOf(m[3]) : null;
    if (m[3] && !max) return null;
    const who = handWho(m[1], specs, h);
    return who && [{ type: "discardDraw", who, ...(max ? { max } : {}), ...(m[4] ? { plus: 1 } : {}) }];
  }

  // „When ~ dies, return it to the battlefield tapped under its owner's control with a +1/+1 counter on it“
  if ((m = lower.match(/^return ~ to the battlefield( tapped)?(?: under (its owner's|your) control)?(?: with an? ([+-]1\/[+-]1|[a-z]+) counter on (?:it|~))?$/)) && (m[1] || m[2] || m[3])) {
    return [{ type: "returnSelfFromGy", to: "battlefield", tapped: Boolean(m[1]), ...(m[2] === "your" ? { mine: true } : {}), ...(m[3] ? { counter: m[3] } : {}) }];
  }
  // Offspring u. Ä.: „create a token that's a copy of ~, except it's 1/1“
  if ((m = lower.match(/^if ~ was kicked, create a token that's a copy of ~, except it's (\d+)\/(\d+)$/))) {
    return [{ type: "ifCond", cond: { kind: "kicked" }, effects: [{ type: "copyOf", source: { k: "self" }, n: 1, mods: { kws: [], addSubtypes: [], power: Number(m[1]), toughness: Number(m[2]) } }] }];
  }

  // „that much damage“, „that many cards“: die Zahl des auslösenden Ereignisses
  if (h.pronoun?.()?.much && (lower.match(/\b(?:twice )?that (?:much|many)\b/g) ?? []).length === 1 && !/\bx\b/i.test(lower)) {
    const twice = /\btwice that (?:much|many)\b/.test(lower);
    const plus = lower.match(/\bthat many cards (plus|minus) one$/)?.[1];
    const inner = h.parseSentence(s.replace(/\b(?:twice )?that (?:much|many)\b/i, "X").replace(/ (?:plus|minus) one$/i, ""), specs);
    if (inner && usesX(inner)) return attachQuantity(inner, { kind: "eventAmount", ...(twice ? { times: 2 } : {}), ...(plus ? { plus: plus === "plus" ? 1 : -1 } : {}) });
    return null;
  }

  // „you may have that player lose 1 life“ = „that player loses 1 life“ nach Wahl
  if ((m = s.match(new RegExp(`^you may have (.+?) (${VERBS})\\b(.*)$`, "i"))) && PLAIN.has(m[1].toLowerCase()) && !/^ (?:a |an )?copy of|unless|as though/i.test(m[3])) {
    const text = `${m[1]} ${third(m[2].toLowerCase())}${m[3]}`;
    const inner = h.parseSentence(text, specs);
    return inner ? [{ type: "may", effects: inner }] : null;
  }
  return null;
}

/**
 * Grenzen am Ende einer Fähigkeit: „Activate only as a sorcery and only if …“.
 * @returns {{ text: string, limits: object } | null}
 */
export function activationLimits(text, h, parseCondition) {
  const m = text.match(/^(.*?)\s*activate (?:this ability )?only (.+?)\.?$/i);
  if (!m) return null;
  const limits = {};
  const conds = [];
  for (const part of m[2].split(/,? and only /i)) {
    const words = part.trim().toLowerCase();
    if (words === "as a sorcery") limits.sorcery = true;
    else if (words === "as an instant") continue;
    else if (words === "once each turn") limits.perTurn = 1;
    else if (words === "once") limits.onceEver = true;
    else if (words === "during your turn") conds.push({ kind: "yourTurn" });
    else if (words === "during an opponent's turn") conds.push({ kind: "fact", fact: "oppTurn" });
    else if (words === "during combat") conds.push({ kind: "inCombat" });
    else if (words === "during your turn, before attackers are declared") conds.push({ kind: "beforeAttackers" });
    else if (words.startsWith("if ")) {
      const cond = parseCondition(part.trim().slice(3), phrase => h.parseTargetSpec(phrase));
      if (!cond) return null;
      conds.push(cond);
    } else {
      const cond = timingCondition(words, h);
      if (!cond) return null;
      conds.push(cond);
    }
  }
  if (conds.length > 0) limits.activateIf = conds.length === 1 ? conds[0] : { kind: "allOf", conds };
  return { text: m[1], limits };
}

const HOSTS = new Set(["creature", "myCreature", "artifact", "enchantment", "land", "planeswalker", "permanent"]);
/** „Enchant creature or Vehicle“, „Enchant nonblack creature“: Zielangabe der Aura. */
export function enchantSpec(line, h) {
  const m = line.match(/^enchant (.+?)\.?$/i);
  if (!m || /\b(?:player|opponent$|card|graveyard|another aura|modified|commander)\b/i.test(m[1])) return null;
  const spec = h.parseTargetSpec(`target ${m[1].toLowerCase()}`);
  if (!spec || spec.optional || !HOSTS.has(spec.kind) || spec.subtypes?.some(word => !h.isSubtype(word))) return null;
  return spec;
}

/** Wer löst doppelt aus? `source` filtert die Quelle der Fähigkeit, `cause` das Ereignis. */
function doubleRule(line, h) {
  const s = line.trim().replace(/\.$/, "");
  const again = ",? (?:that ability|it) triggers an additional time$";
  let m;
  if ((m = s.match(new RegExp(`^if a triggered ability of (.+?) triggers${again}`, "i")))) {
    const phrase = m[1].toLowerCase();
    if (phrase === "equipped creature" || phrase === "enchanted creature") return { host: true };
    const list = phrase.match(/^(.+?) or (another .+|.+ you control)$/);
    const parts = list && !/ you control$/.test(list[1]) ? [`${list[1]} you control`, list[2]] : [phrase];
    const sources = parts.map(part => {
      const noun = part.match(/^(a|an|another) (.+)$/);
      const spec = noun && h.parseTargetSpec(`target ${noun[2]}`);
      return spec && !spec.optional && HOSTS.has(spec.kind) && !spec.subtypes?.some(word => !h.isSubtype(word)) && (spec.ctrl === "you" || spec.kind === "myCreature") ? { ...spec, ...(noun[1] === "another" ? { another: true } : {}) } : null;
    });
    return sources.every(Boolean) ? { sources } : null;
  }
  if ((m = s.match(new RegExp(`^if (?:a |an )(creature|creature you control) (attacking|dying) causes a triggered ability of a permanent you control to trigger${again}`, "i")))) {
    return { cause: m[2].toLowerCase(), ...(/you control/i.test(m[1]) ? { mine: true } : {}) };
  }
  if (new RegExp(`^if you gaining life causes a triggered ability of a permanent you control to trigger${again}`, "i").test(s)) return { cause: "gain" };
  if (new RegExp(`^if a player drawing a card causes a triggered ability of a permanent you control to trigger${again}`, "i").test(s)) return { cause: "draw" };
  if (new RegExp(`^if a creature you control dealing combat damage to a player causes a triggered ability of a permanent you control to trigger${again}`, "i").test(s)) return { cause: "hit" };
  return null;
}

/** Ganze Regelzeilen; trägt sie in `result` ein und meldet, ob die Zeile verstanden wurde. */
export function moreLine(line, result, h) {
  const double = doubleRule(line, h);
  if (double) {
    result.triggerDouble = [...(result.triggerDouble ?? []), double];
    return true;
  }
  const flash = line.match(/^you may cast ~ as though it had flash if (.+?)\.?$/i);
  if (flash) {
    const pay = flash[1].match(/^you pay ((?:\{[^}]+\})+) more to cast it$/i);
    const cond = pay ? null : parseCondition(flash[1], phrase => h.parseTargetSpec(phrase));
    if (!cond) return false; // Aufpreis und Zielbedingungen brauchen eine Entscheidung beim Wirken
    result.flashIf = cond;
    return true;
  }
  if (/^if ~ is in your opening hand, you may begin the game with (?:it|~) on the battlefield\.?$/i.test(line)) {
    result.openingHand = true;
    return true;
  }
  return false;
}
