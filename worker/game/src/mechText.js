/**
 * Kartenpaket 5, zweiter Teil: Sätze, Zeilen, Ereignisse und Bedingungen der Schlüsselwort-Mechaniken
 * (Aufdecken, Manifest, Cloak …). Die Wirkweisen aus Hand, Friedhof und Exil stehen in keywordText.js.
 *
 * Unbekanntes ergibt überall `null`/`false` – der Satz bleibt dann unverstanden.
 */
import { KEYWORDS } from "./cardFacts.js";
import { addAlt } from "./keywordText.js";
import { watchSubject } from "./watchEvents.js";

const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const numberOf = word => (/^\d+$/.test(word) ? Number(word) : NUMBERS[word] ?? null);

/** Wer handelt? Nutzt den vorhandenen Satz „<Wer> draws a card“, damit alle Bezüge gleich gelesen werden. */
function actor(words, specs, h) {
  if (!words || words === "you") return { k: "you" };
  const probe = h.parseSentence(`${words} draws a card`, specs);
  return probe?.length === 1 && probe[0].type === "draw" ? probe[0].who : null;
}

const attachTail = /(?:, then attach ~ to (?:it|that creature)| and attach ~ to it)$/;

/** @returns {Array<object>|null} */
export function mechSentence(raw, specs, h) {
  const s = raw.trim().replace(/\.$/, "");
  let lower = s.toLowerCase();
  let m;

  // Manifest, Manifest dread, Cloak
  if (/\b(?:manifest|cloak)s? /.test(lower)) {
    const attach = attachTail.test(lower) ? [{ type: "attachToLast" }] : [];
    lower = lower.replace(attachTail, "");
    if ((m = lower.match(/^(?:(.+?) )?manifests? dread(?: (twice|x times))?$/))) {
      const who = actor(m[1], specs, h);
      return who && [{ type: "manifestDread", who, n: m[2] === "twice" ? 2 : m[2] ? "X" : 1 }, ...attach];
    }
    if ((m = lower.match(/^(?:(.+?) )?(manifest|cloak)s? the top (?:(\w+) cards?|card) of (your|that player's|their|its controller's|an opponent's) library$/))) {
      const n = m[3] ? numberOf(m[3]) : 1;
      const mine = !m[1] || m[1] === "you";
      const other = m[4] === "that player's";
      const who = mine ? { k: "you" } : actor(m[1], specs, h);
      if (!n || !who || (mine && !["your", "that player's"].includes(m[4])) || (!mine && m[4] !== "their")) return null;
      return [{ type: "manifest", how: m[2], who, n, ...(other ? { from: { k: "subject" } } : {}) }, ...attach];
    }
    if ((m = lower.match(/^(manifest|cloak) (?:a|one|two) cards? from your hand$/))) return [{ type: "manifestHand", how: m[1], n: /two/.test(lower) ? 2 : 1 }];
    return null;
  }
  if ((m = lower.match(/^(?:you )?earthbend (\d+|x)(?:, then (untap that land|earthbend (\d+)))?$/))) {
    const land = () => h.addTarget(specs, "target land you control");
    const t = land();
    const first = { type: "earthbend", t, n: m[1] === "x" ? "X" : Number(m[1]) };
    return [first, ...(m[3] ? [{ type: "earthbend", t: land(), n: Number(m[3]) }] : m[2] ? [{ type: "untap", t }] : [])];
  }
  if ((m = s.match(/^(you may )?airbend (.+)$/i))) {
    const effects = h.parseSentence(`Exile ${m[2]}`, specs);
    if (!effects?.length || !effects.every(effect => /^exile/.test(effect.type) || (effect.type === "withCard" && effect.effects.every(inner => /^exile/.test(inner.type))))) return null;
    const bend = { type: "airbend", effects };
    return [m[1] ? { type: "may", effects: [bend] } : bend];
  }
  if (lower === "the ring tempts you") return [{ type: "ringTempt" }];
  if (lower === "learn") return h.parseEffectText("You may discard a card. If you do, draw a card.").effects;
  if (/^(?:start your engines|increase your speed)/.test(lower)) return null;
  if ((m = lower.match(/^(?:(.+?) )?incubates? (\d+|x)(?: (twice|x times))?$/))) {
    const who = actor(m[1], specs, h);
    return who && [{ type: "incubate", who, n: m[2] === "x" ? "X" : Number(m[2]), ...(m[3] ? { times: m[3] === "twice" ? 2 : "X" } : {}) }];
  }
  if ((m = lower.match(/^transform (up to one )?target incubator token you control$/))) {
    const t = h.addTarget(specs, "target artifact you control");
    Object.assign(specs[t], { subtypes: ["incubator"], ...(m[1] ? { optional: true } : {}) });
    return [{ type: "hatch", t }];
  }
  if (/\bsuspect/.test(lower)) {
    if (/^suspect (?:it|~|that creature)$/.test(lower)) return lower.endsWith("~") || (lower.endsWith("it") && h.pronoun()?.it === "self") ? [{ type: "suspect", self: true }] : h.pronoun()?.that === "subject" || h.pronoun()?.it === "subject" ? [{ type: "suspect", subject: true }] : specs.length === 1 ? [{ type: "suspect", t: 0 }] : null;
    if (/^(?:it's|~ is|that creature is) no longer suspected$/.test(lower)) return specs.length === 1 ? [{ type: "unsuspect", t: 0 }] : [{ type: "unsuspect", self: true }];
    if (lower === "all suspected creatures are no longer suspected") return [{ type: "unsuspect", all: true }];
    if ((m = lower.match(/^suspect ((?:up to one )?(?:other )?target creature.*)$/))) {
      const probe = h.parseSentence(`Tap ${m[1]}`, specs);
      return probe?.length === 1 && probe[0].type === "tap" ? [{ type: "suspect", t: probe[0].t }] : null;
    }
    return null;
  }
  if ((m = lower.match(/^exile ~ with (\w+) time counters on it$/)) && numberOf(m[1])) return [{ type: "suspendSelf", n: numberOf(m[1]) }];
  if ((m = lower.match(/^(you may )?collect evidence (\d+)$/))) {
    const collect = { type: "collect", n: Number(m[2]) };
    return [m[1] ? { type: "may", effects: [collect] } : collect];
  }
  if (/^it gets? [+-]\S+ and gains? /.test(lower)) {
    const it = h.pronoun()?.it;
    return it === "self" ? h.parseSentence(s.replace(/^it/i, "~"), specs) : it === "subject" ? h.parseSentence(s.replace(/^it/i, "That creature"), specs) : null;
  }
  if (/^(?:it|~) becomes saddled until end of turn$/.test(lower) && h.pronoun()?.it !== "subject") return [{ type: "saddle", self: true }];
  if (lower === "target mount you control becomes saddled until end of turn") {
    const t = h.addTarget(specs, "target creature you control");
    specs[t].subtypes = ["mount"];
    return [{ type: "saddle", t }];
  }
  if (lower === "cipher") return [{ type: "cipher" }];
  if ((m = lower.match(/^(?:(.+?) )?discovers? x$/))) {
    const who = actor(m[1], specs, h);
    return who && [{ type: "discoverX", n: "X", ...(m[1] ? { who } : {}) }];
  }
  if (/^turn (~|target face-down creature(?: you control)?|target creature) face up$/.test(lower)) return null;
  return null;
}

/** Eigene Zeilen bleibender Karten. */
export function mechLine(line, result, h) {
  const s = line.trim().replace(/\.$/, "");
  let m;
  // „As ~ is turned face up, put five +1/+1 counters on it“: ohne Stapel, direkt beim Aufdecken
  if ((m = s.match(/^As ~ is turned face up, (.+)$/i))) {
    const parsed = h.parseEffectText(m[1].replace(/\bon it$/, "on ~"));
    if (parsed.unparsed.length > 0 || parsed.specs.length > 0) return false;
    result.asTurnedUp = parsed.effects;
    return true;
  }
  if ((m = s.match(/^Firebending X, where X is (.+)$/i))) {
    const xRef = h.parseQuantity(m[1], phrase => h.parseTargetSpec(phrase));
    if (!xRef) return false;
    result.triggers.push({ event: "attacks", text: s, specs: [], unparsed: [], effects: [{ type: "combatMana", n: "X", xRef }], summary: "Feuerbändigen X: rotes Mana bis zum Ende des Kampfes." });
    return true;
  }
  if ((m = s.match(/^Champion an? (.+)$/i))) {
    const spec = h.parseTargetSpec(`target ${m[1].toLowerCase()}`);
    if (!spec) return false;
    result.triggers.push({ event: "etb", text: s, specs: [], unparsed: [], effects: [{ type: "champion", spec }], summary: "Champion: eine andere passende Karte ins Exil, sonst opfern." });
    return true;
  }
  if ((m = s.match(/^As long as ~ is paired with another creature, (?:each of those creatures|both creatures) (?:gets? \+(\d+)\/\+(\d+)(?: and )?)?(?:(?:has|have) (.+))?$/i)) && (m[1] || m[3])) {
    const lend = {};
    if (m[1]) lend.plus = [Number(m[1]), Number(m[2])];
    if (m[3]?.includes('"')) {
      const quoted = m[3].match(/^"([^"]+)"$/);
      const own = quoted ? h.lendOf(quoted[1]) : null;
      if (!own) return false;
      Object.assign(lend, { triggers: own.triggers, activated: own.activated, ...(own.manaAbilities ? { manaAbilities: own.manaAbilities } : {}), keywords: own.kws ?? [] });
    } else if (m[3]) {
      lend.keywords = m[3].toLowerCase().split(/, (?:and )?| and /);
      if (!lend.keywords.every(word => KEYWORDS.includes(word))) return false;
    }
    result.shaping = [...(result.shaping ?? []), { scope: "pair", lend }];
    return true;
  }
  if ((m = s.match(/^As an additional cost to cast ~, collect evidence (\d+)$/i))) {
    result.additionalCost = [...(result.additionalCost ?? []), { kind: "evidence", n: Number(m[1]) }];
    return true;
  }
  if (/^~ (?:saddles Mounts and )?crews Vehicles as though its power were (\d+) greater$/i.test(s)) {
    result.crewPlus = Number(s.match(/(\d+) greater/)[1]);
    return true;
  }
  if (/^~ (?:saddles Mounts and )?crews Vehicles using its toughness rather than its power$/i.test(s)) {
    result.crewToughness = true;
    return true;
  }
  if ((m = s.match(/^As an additional cost to cast ~, you may collect evidence (\d+)$/i))) {
    addAlt(result, { addMana: "", extras: [{ kind: "evidence", n: Number(m[1]) }], kick: true, label: `Beweise sammeln ${m[1]}` });
    return true;
  }
  if (/^Bargain$/i.test(s)) {
    addAlt(result, { addMana: "", extras: [{ kind: "sacrifice", n: 1, what: "permanent", bargain: true }], kick: true, label: "Bargain: Artefakt, Verzauberung oder Spielstein opfern" });
    return true;
  }
  if ((m = s.match(/^Teamwork (\d+)$/i))) {
    addAlt(result, { addMana: "", extras: [{ kind: "team", n: Number(m[1]) }], kick: true, label: `Teamwork ${m[1]}: Kreaturen mit Gesamtstärke ${m[1]} tappen` });
    return true;
  }
  if ((m = s.match(/^Dredge (\d+)$/i))) {
    result.activated.push({
      index: result.activated.length, text: s, zone: "graveyard", special: true, sorcery: false, cost: { mana: "", tap: false, sacrifice: false }, specs: [], unparsed: [],
      effects: [{ type: "dredge", n: Number(m[1]) }], summary: `Dredge ${m[1]}: das nächste Ziehen ersetzen (nochmals wählen = aufheben).`
    });
    return true;
  }
  if (/^Demonstrate$/i.test(s)) {
    result.triggers.push({ event: "selfCast", text: s, specs: [], unparsed: [], effects: [{ type: "demonstrate" }], summary: "Demonstrate: kopieren, dann kopiert auch ein Gegner." });
    return true;
  }
  return false;
}

/** Schlüsselwortzeilen, die auch auf Spontanzaubern und Hexereien stehen. */
export const mechSpellLine = (line, result, h) =>
  /^(?:Bargain|Teamwork \d+|Dredge \d+|Demonstrate|As an additional cost to cast ~, (?:you may )?collect evidence \d+)\.?$/i.test(line.trim()) && mechLine(line, result, h);

/** „gains firebending 2“, „with firebending 1“ → verliehene Fähigkeit in Anführungszeichen. */
export const mechRewrite = line => line.replace(/\b(gains?|with|has|have) firebending (\d+)/gi, '$1 "Firebending $2"');

/** Auslösebedingung → Ereignis oder `null`. */
export function mechEvent(condition, h) {
  let m;
  if ((m = condition.match(/^(.+?) (?:is|are) turned face up$/))) {
    if (m[1] === "~") return { event: "turnedUp" };
    const sub = watchSubject(m[1], h);
    if (!sub) return null;
    const { many, ...rest } = sub;
    return { event: "w:turnedUp", sub: rest, ...(many ? { batch: true } : {}) };
  }
  if (condition === "you collect evidence") return { event: "w:evidence", who: "you" };
  if (condition === "the ring tempts you") return { event: "w:ring", who: "you" };
  if (/^~ becomes level \d$/.test(condition)) return { event: "classLevel" };
  if ((m = condition.match(/^(.+?) is suspected$/))) return null;
  return null;
}

/** Bedingung → { kind } oder `null`. */
export function mechCondition(text) {
  const t = text.trim().toLowerCase();
  if (t === "the gift was promised") return { kind: "gifted" };
  if (t === "the gift wasn't promised") return { kind: "not", cond: { kind: "gifted" } };
  if (t === "you have max speed") return { kind: "maxSpeed" };
  if (t === "you don't have max speed") return { kind: "not", cond: { kind: "maxSpeed" } };
  if (t === "saddled" || t === "~ is saddled") return { kind: "saddled" };
  if (t === "~ isn't saddled") return { kind: "not", cond: { kind: "saddled" } };
  if (t === "~ is suspected") return { kind: "suspected" };
  if (t === "it's suspected" || t === "that creature is suspected") return { kind: "suspected", it: true };
  if (t === "it's not suspected") return { kind: "not", cond: { kind: "suspected" } };
  if (t === "you chose a creature other than ~ as your ring-bearer") return { kind: "ringOther" };
  if (t === "~ is your ring-bearer") return { kind: "isBearer" };
  if (t === "you control a ring-bearer" || t === "you have a ring-bearer") return { kind: "hasBearer" };
  const tempted = t.match(/^the ring has tempted you (\w+) or more times(?: this game)?$/);
  if (tempted && numberOf(tempted[1])) return { kind: "ringTimes", n: numberOf(tempted[1]) };
  if (t === "tribute wasn't paid") return { kind: "tributeUnpaid" };
  if (t === "evidence was collected" || /^(?:it|~) was bargained$/.test(t) || /^it's bargained$/.test(t) || t === "~ was cast using teamwork") return { kind: "kicked" };
  if (t === "evidence wasn't collected" || t === "~ wasn't bargained") return { kind: "not", cond: { kind: "kicked" } };
  return null;
}

/** Mengen: „your speed“, „your Ring-bearer's power“. */
export function mechQuantity(text) {
  if (text === "your speed") return { kind: "speed" };
  if (text === "your ring-bearer's power") return { kind: "bearerPower" };
  return null;
}
