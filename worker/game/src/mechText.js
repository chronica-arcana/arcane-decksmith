/**
 * Kartenpaket 5, zweiter Teil: Sätze, Zeilen, Ereignisse und Bedingungen der Schlüsselwort-Mechaniken
 * (Aufdecken, Manifest, Cloak …). Die Wirkweisen aus Hand, Friedhof und Exil stehen in keywordText.js.
 *
 * Unbekanntes ergibt überall `null`/`false` – der Satz bleibt dann unverstanden.
 */
import { limitCondition } from "./limitText.js";
import { popularCondition } from "./popularText.js";
import { replaceCondition } from "./replaceText.js";
import { KEYWORDS } from "./cardFacts.js";
import { addAlt } from "./keywordText.js";
import { stapleAbilityCost } from "./stapleText.js";
import { extraCondition, extraLine, extraSentence } from "./extraText.js";
import { faceCondition, faceEvent, faceLine, faceSentence } from "./faceText.js";
import { parseCondition, parseQuantity } from "./quantity.js";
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

/** Werkzeuge für Bedingungen; cardText.js trägt sie beim Laden ein (Bedingungen haben keinen eigenen `h`-Parameter). */
const CONDITION_HELPERS = {};
export const setConditionHelpers = helpers => Object.assign(CONDITION_HELPERS, helpers);

/** @returns {Array<object>|null} */
export function mechSentence(raw, specs, h) {
  const s = raw.trim().replace(/\.$/, "");
  let lower = s.toLowerCase();
  let m;
  const face = faceSentence(lower, specs, h) ?? extraSentence(lower, s, specs, h);
  if (face) return face;

  // Würfeltabelle (siehe foldTables)
  if ((m = s.match(/^(?:you )?roll (?:a|(\w+)) d(\d+)(?: and (add|subtract) (.+?))?(?: ⟦(.+)⟧)?$/i)) && (!m[1] || /^a$/i.test(m[1]))) {
    const effect = { type: "roll", sides: Number(m[2]) };
    if (m[4]) {
      effect.plus = h.parseQuantity(m[4], phrase => h.parseTargetSpec(phrase));
      if (!effect.plus) return null;
      if (/subtract/i.test(m[3])) effect.minus = true;
    }
    if (m[5]) {
      effect.rows = readTable(m[5], specs, h);
      if (!effect.rows) return null;
    }
    return [effect];
  }
  // Verlies, Initiative, Clash, Abstimmungen
  if ((m = s.match(/^put x ([a-z]+|\+1\/\+1) counters on ~, where x is the result$/i))) return [{ type: "counters", kind: m[1].toLowerCase(), n: "X", self: true, xRef: { kind: "rolled" } }];
  if (lower === "venture into the dungeon") return [{ type: "venture" }];
  if (/^(?:you )?take the initiative$/.test(lower)) return [{ type: "initiative" }];
  if (/^(?:you )?clash with an opponent$/.test(lower)) return [{ type: "clash" }];
  if ((m = lower.match(/^(?:.+? — )?(?:starting with you, )?each player (?:secretly )?votes for (.+?)(?:, then those votes are revealed)?$/)) && /^[a-z' ]+(?:, [a-z' ]+)*,? or [a-z' ]+$/.test(m[1]) && !/\b(?:an?|another|target|player|card)\b/.test(m[1])) {
    return [{ type: "vote", options: m[1].split(/, (?:or )?| or /) }];
  }
  if ((m = s.match(/^for each ([a-z' ]+?) vote, (.+)$/i))) {
    const parsed = h.parseEffectText(m[2]);
    return parsed.unparsed.length + parsed.specs.length > 0 ? null : [{ type: "perVote", option: m[1].toLowerCase(), effects: parsed.effects }];
  }
  if ((m = s.match(/^(.+?) for each ([a-z']+) vote(?: and (.+?) for each ([a-z']+) vote)?$/i))) {
    const parts = [[m[1], m[2]], ...(m[3] ? [[m[3], m[4]]] : [])].map(([text, option]) => ({ option: option.toLowerCase(), parsed: h.parseEffectText(text) }));
    return parts.some(({ parsed }) => parsed.unparsed.length + parsed.specs.length > 0) ? null : parts.map(({ option, parsed }) => ({ type: "perVote", option, effects: parsed.effects }));
  }
  if ((m = lower.match(/^(you may )?cast an? (?:(.+?) )?spell (.*?)without paying its mana cost$/)) && /\bfrom your hand /.test(m[3])) {
    const rest = m[3].replace("from your hand ", "").trim();
    const filter = m[2] ? h.castFilter(`${m[2]} spell`) : null;
    if (m[2] && !filter) return null;
    const most = rest.match(/^with mana value (?:(\d+|x) or less|less than or equal to (.+))$/);
    const q = most?.[2] ? (most[2] === "that damage" ? { kind: "eventAmount" } : h.parseQuantity(most[2], phrase => h.parseTargetSpec(phrase))) : null;
    if ((rest && !most) || (most?.[2] && !q)) return null;
    return [{ type: "handFree", ...(filter ? { filter } : {}), ...(most?.[1] ? { n: most[1] === "x" ? "X" : Number(most[1]) } : q ? { n: "X", xRef: q } : {}) }];
  }
  // Blocken müssen
  if ((m = lower.match(/^(?:up to one )?(?:other )?target creature(?: defending player controls| an opponent controls)? blocks (?:(~|it) )?this (?:turn|combat) if able$/))) {
    const probe = h.parseSentence(`Tap ${lower.replace(/ blocks .*$/, "")}`, specs);
    return probe?.length === 1 && probe[0].type === "tap" ? [{ type: "mustBlock", t: probe[0].t, ...(m[1] ? { me: true } : {}) }] : null;
  }
  if (/^that creature blocks ~ this (?:turn|combat) if able$/.test(lower)) return specs.length === 1 ? [{ type: "mustBlock", t: 0, me: true }] : null;
  if (lower === "sacrifice it unless it escaped") return [{ type: "ifCond", cond: { kind: "not", cond: { kind: "escaped" } }, effects: [{ type: "sacrificeSelf" }] }];
  if ((m = lower.match(/^(you may )?forage$/))) return [m[1] ? { type: "may", effects: [{ type: "forage" }] } : { type: "forage" }];
  // Phasing
  if ((m = lower.match(/^(any number of|up to (?:one|two|three|four|five)) ((?:other )?target .+?) phases? out$/))) {
    const probe = h.parseSentence(`Exile ${m[1] === "any number of" ? "up to five" : m[1]} ${m[2]}`, specs);
    return probe?.length && probe.every(effect => effect.type === "exile" && effect.t !== undefined) ? probe.map(({ t }) => ({ type: "phaseOut", t })) : null;
  }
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
  if ((m = lower.match(/^turn (target facedown (?:attacking )?creature(?: you control| an opponent controls)?) face up$/))) {
    const attacking = m[1].includes("attacking ");
    const t = h.addTarget(specs, m[1].replace("attacking ", ""));
    if (t === null) return null;
    if (attacking) specs[t] = { ...specs[t], attacking: true };
    return [{ type: "turnUpTarget", t }];
  }
  if (lower === "turn ~ face down") return [{ type: "turnDown" }];
  return null;
}

/** Zeilen einer Würfeltabelle: `null`, wenn eine nicht verstanden wird. */
function readTable(code, specs, h) {
  const list = code.split("%0A").map(decodeURIComponent);
  const first = list[0]?.replace(/^[^|]+\| /, "").match(/^create an? (.+?)\.?$/i)?.[1];
  const rows = [];
  for (const line of list) {
    const m = line.match(/^(\d+)(?:[—–-](\d+)|(\+)| or less)? \| (.+)$/);
    if (!m) return null;
    const min = / or less \|/.test(line) ? -99 : Number(m[1]);
    const max = min === -99 ? Number(m[1]) : m[3] ? 999 : Number(m[2] ?? m[1]);
    const text = m[4].replace(/^[A-Z][^.—|]{2,30} — /, "").replace(/ of (?:those tokens|them)(?=\.|$)/, first ? ` ${first}s`.replace(/\btoken\b(?=.*s$)/, "token").replace(/ss$/, "s") : "$&");
    const parsed = h.parseEffectText(text);
    if (parsed.unparsed.length === 0 && parsed.specs.length === 0) {
      rows.push({ min, max, effects: parsed.effects });
      continue;
    }
    const effects = [];
    const size = specs.length;
    for (const sentence of text.split(/(?<=\.)\s+|, then | and (?=you |put )/)) {
      const part = h.parseSentence(sentence.replace(/^it\b/i, "That creature").replace(/ it$/, " that creature"), specs);
      if (!part || specs.length > size) return null;
      effects.push(...part);
    }
    rows.push({ min, max, effects });
  }
  return rows;
}
/** Tabellenzeilen („1—9 | …“) hängen verschlüsselt am Würfelsatz davor, damit ein Satz ein Satz bleibt. */
export function foldTables(lines) {
  if (!lines.some(line => /^\d+[^|]{0,9} \| /.test(line))) return lines;
  const out = [];
  for (const line of lines) {
    const at = out.length - 1;
    if (/^\d+(?:[—–-]\d+|\+| or less)? \| /.test(line) && at >= 0 && /\broll a d\d+/i.test(out[at])) {
      const row = encodeURIComponent(line).replace(/\./g, "%2E").replace(/'/g, "%27");
      out[at] = /⟧/.test(out[at]) ? out[at].replace("⟧", `%0A${row}⟧`) : out[at].replace(/(\broll a d\d+(?: and (?:add|subtract) [^.]+?)?)(?=\.|$)/i, `$1 ⟦${row}⟧`);
    } else out.push(line);
  }
  return out;
}
export const unfoldTables = text => text.replace(/⟦(.+?)⟧/g, (_, code) => `(${code.split("%0A").map(decodeURIComponent).join(" / ")})`);

/** Eigene Zeilen bleibender Karten. */
export function mechLine(line, result, h) {
  const s = line.trim().replace(/\.$/, "");
  let m;
  if (faceLine(line, result, h) || extraLine(line, result, h)) return true;
  // „As ~ is turned face up, put five +1/+1 counters on it“: ohne Stapel, direkt beim Aufdecken
  if ((m = s.match(/^(?:Mega)?Morph—(?:Reveal an? (.+) card in your hand|(Return .+ to their owner's hand|Sacrifice .+))$/i))) {
    const colors = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
    let extra = m[1] && colors[m[1].toLowerCase()] ? { kind: "reveal", n: 1, filter: { colors: [colors[m[1].toLowerCase()]] } } : null;
    const word = m[2]?.match(/^Return (two|three) (.+?)s you control to their owner's hand$/i);
    if (word) {
      const spec = h.groupSpec(word[2]);
      if (spec) extra = { kind: "return", n: numberOf(word[1].toLowerCase()), spec };
    } else if (m[2]) extra = stapleAbilityCost(m[2], h)?.extra ?? null;
    if (!extra) return false;
    result.morph = { mana: "", extra: [extra] };
    addAlt(result, { mana: "{3}", face: "down", label: "Verdeckt als 2/2 wirken (Morph) {3}" });
    return true;
  }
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
  if ((m = s.match(/^~ escapes with (an?|\w+) (\+1\/\+1|[a-z]+) counters? on it$/i)) && numberOf(m[1].toLowerCase().replace(/^an?$/, "one"))) {
    result.enterCountersIf = [...(result.enterCountersIf ?? []), { kind: m[2].toLowerCase(), n: numberOf(m[1].toLowerCase().replace(/^an?$/, "one")), cond: { kind: "escaped" } }];
    return true;
  }
  if (/^Phasing$/i.test(s)) {
    result.phasing = true;
    return true;
  }
  if ((m = s.match(/^Amplify (\d+)$/i))) {
    result.enterCountersIf = [...(result.enterCountersIf ?? []), { kind: "+1/+1", n: Number(m[1]), q: { kind: "amplify" } }];
    return true;
  }
  if (/^Provoke$/i.test(s)) {
    result.triggers.push({ event: "attacks", text: s, unparsed: [], specs: [{ kind: "creature", ctrl: "opp", defending: true, optional: true }], effects: [{ type: "untap", t: 0 }, { type: "mustBlock", t: 0, me: true }], summary: "Provoke: Zielkreatur enttappen, sie muss diese Kreatur blocken, wenn möglich." });
    return true;
  }
  if ((m = s.match(/^You may cast ~ as though it had flash if you pay ((?:\{[^}]+\})+) more to cast it$/i))) {
    addAlt(result, { addMana: m[1], extras: [], timing: "flash", label: `Blitz (${m[1]} mehr)` });
    return true;
  }
  if (/^You may cast ~ as though it had flash\. If you cast it any time a sorcery couldn't have been cast, the controller of the permanent it becomes sacrifices it at the beginning of the next cleanup step$/i.test(s)) {
    addAlt(result, { addMana: "", extras: [], timing: "flash", after: "fleeting", label: "Blitz (am Zugende opfern)" });
    return true;
  }
  if ((m = s.match(/^(?:.+? — )?(?:If|As long as) (.+), you may cast ~ as though it had flash$/i) ?? s.match(/^You may cast ~ as though it had flash if (.+)$/i)) && !result.flashIf) {
    const cond = parseCondition(m[1], phrase => h.parseTargetSpec(phrase));
    if (!cond) return false;
    result.flashIf = cond;
    return true;
  }
  if ((m = s.match(/^Splice onto (Arcane|instant or sorcery) ((?:\{[^}]+\})+)$/i))) {
    result.splice = { onto: m[1].toLowerCase(), mana: m[2] };
    return true;
  }
  if ((m = s.match(/^Kicker ((?:\{[^}]+\})+) and\/or ((?:\{[^}]+\})+)$/i))) {
    for (const list of [[m[1]], [m[2]], [m[1], m[2]]]) addAlt(result, { addMana: list.join(""), kick: true, kickWith: list.map(cost => cost.toLowerCase()), label: `Kicker ${list.join(" und ")}` });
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
  /^(?:Bargain|Splice onto .+|You may cast ~ as though it had flash.*|.+, you may cast ~ as though it had flash|Teamwork \d+|Dredge \d+|Demonstrate|As an additional cost to cast ~, (?:you may )?collect evidence \d+)\.?$/i.test(line.trim()) && mechLine(line, result, h);

/** „gains firebending 2“, „with firebending 1“ → verliehene Fähigkeit in Anführungszeichen. */
export function mechRewrite(line) {
  const text = line.replace(/\b(gains?|with|has|have) firebending (\d+)/gi, '$1 "Firebending $2"').replace(/\b(creature|permanent)( you control)? is turned face up, if it's a creature, /i, "creature$2 is turned face up, ");
  // Verdeckte Karten gelten intern als Untertyp „Facedown“ (siehe hasSubtype)
  return /look at|dies\b|creature spell/i.test(text) ? text : text.replace(/\bface-down (creatures?|permanents?|(?:attacking|blocking) creatures?)\b/gi, (_, noun) => `Facedown ${noun.toLowerCase().replace("permanent", "creature")}`);
}

/** Auslösebedingung → Ereignis oder `null`. */
export function mechEvent(condition, h) {
  let m;
  const face = faceEvent(condition);
  if (face) return face;
  if ((m = condition.match(/^(.+?) (?:is|are) turned face up$/))) {
    if (m[1] === "~") return { event: "turnedUp" };
    const sub = watchSubject(m[1].replace(/\bfacedown (?=creature)/i, ""), h); // beim Auslösen liegt die Karte schon offen
    if (!sub) return null;
    const { many, ...rest } = sub;
    return { event: "w:turnedUp", sub: rest, ...(many ? { batch: true } : {}) };
  }
  if (condition === "you clash") return { event: "w:clash", who: "you" };
  if (condition === "you win a clash") return { event: "w:clashWon", who: "you" };
  if (condition === "you forage") return { event: "w:forage", who: "you" };
  if (condition === "players finish voting") return { event: "w:voted" };
  if (condition === "~ phases in" || condition === "~ phases out") return { event: condition === "~ phases in" ? "phasesIn" : "phasesOut" };
  if (/^an? opponent is attacked$/.test(condition)) return { event: "w:wasAttacked", who: "opp" };
  if (condition === "you collect evidence") return { event: "w:evidence", who: "you" };
  if (condition === "the ring tempts you") return { event: "w:ring", who: "you" };
  if (/^~ becomes level \d$/.test(condition)) return { event: "classLevel" };
  if ((m = condition.match(/^(.+?) is suspected$/))) return null;
  return null;
}

/** Bedingung → { kind } oder `null`. */
export function mechCondition(text) {
  let m;
  const t = text.trim().toLowerCase();
  const face = faceCondition(t) ?? extraCondition(t, text => parseQuantity(text, () => null)) ?? replaceCondition(t, CONDITION_HELPERS) ?? limitCondition(t, CONDITION_HELPERS) ?? popularCondition(t);
  if (face) return face;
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
  if (/^you(?:'ve| have) completed a dungeon$/.test(t)) return { kind: "dungeonDone" };
  if ((m = t.match(/^you haven't completed (.+)$/))) return { kind: "not", cond: { kind: "dungeonDone", ...(m[1] === "a dungeon" ? {} : { name: m[1] }) } };
  if (t === "you have the initiative") return { kind: "hasInitiative" };
  if (t === "you win" || t === "you won") return { kind: "clashWon" };
  if (t === "~ escaped" || t === "it escaped") return { kind: "escaped" };
  if ((m = t.match(/^([a-z' ]+?) gets more votes( or the vote is tied)?$/))) return { kind: "voteMost", option: m[1], tie: Boolean(m[2]) };
  if ((m = t.match(/^the result is (\d+)(?: or (less|more|greater|higher))?$/))) return { kind: "rolledIs", n: Number(m[1]), way: m[2] === "less" ? "max" : m[2] ? "min" : "is" };
  if (t === "tribute wasn't paid") return { kind: "tributeUnpaid" };
  if (t === "evidence was collected" || /^(?:it|~) was bargained$/.test(t) || /^it's bargained$/.test(t) || t === "~ was cast using teamwork") return { kind: "kicked" };
  if (t === "evidence wasn't collected" || t === "~ wasn't bargained") return { kind: "not", cond: { kind: "kicked" } };
  return null;
}

/** Mengen: „your speed“, „your Ring-bearer's power“. */
export function mechQuantity(text) {
  if (text === "the result") return { kind: "rolled" };
  const votes = text.match(/^the number of ([a-z']+) votes$/);
  if (votes) return { kind: "votes", option: votes[1] };
  if (text === "your speed") return { kind: "speed" };
  if (text === "your ring-bearer's power") return { kind: "bearerPower" };
  return null;
}
