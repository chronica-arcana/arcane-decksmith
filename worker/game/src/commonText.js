/**
 * Häufige Formulierungen, die auf vielen Karten gleich vorkommen: Schlüsselwörter mit festem Regeltext (Exalted, Bushido, Echo …),
 * Sätze über Gruppen und verzauberte Kreaturen sowie einfache Dauereffekte.
 * Die Funktionen ergänzen cardText.js und bekommen dessen Parser als `h` (helpers); sie liefern `null`/`false`, wenn sie etwas nicht verstehen.
 */
import { REWRITES } from "./laterText.js";
import { ENTRY_KEYWORDS } from "./keywordText.js";
import { KEYWORDS } from "./cardFacts.js";
import { parseCondition } from "./quantity.js";

const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const numberOf = word => (/^\d+$/.test(word) ? Number(word) : NUMBERS[String(word).toLowerCase()] ?? null);
const COLORS = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const COST = "((?:\\{[^}]+\\})+)";
const YOU = { owner: "you", another: false };

/** „flying, trample, and haste“ → Liste bekannter Schlüsselwörter (`null`, wenn eines unbekannt ist). */
function keywordList(text) {
  const words = String(text ?? "").toLowerCase().split(/,\s*(?:and )?|\s+and\s+/).map(word => word.trim()).filter(Boolean);
  return words.every(word => KEYWORDS.includes(word)) ? words : null;
}

const trigger = (event, text, effects, summary, extra = {}) => ({ event, text, effects, specs: [], unparsed: [], summary, ...extra });

/** Schlüsselwort-Zeilen → Regeln. Jeder Eintrag: [Muster, (Treffer, Ergebnis, Hilfen) → true/false]. */
const KEYWORD_RULES = [
  ...REWRITES,
  ...ENTRY_KEYWORDS,
  [/^exalted$/i, (m, result) => result.triggers.push(trigger("attacksAlone", "Exalted", [{ type: "pumpLast", p: 1, th: 1 }], "Exalted: Die allein angreifende Kreatur erhält +1/+1 bis zum Zugende.", { scope: YOU }))],
  [/^bushido (\d+)$/i, (m, result) => {
    for (const event of ["blocks", "becomesBlocked"]) result.triggers.push(trigger(event, `Bushido ${m[1]}`, [{ type: "pump", self: true, p: Number(m[1]), th: Number(m[1]) }], `Bushido: +${m[1]}/+${m[1]} bis zum Zugende.`));
  }],
  [/^flanking$/i, (m, result) => {
    result.selfGrants = [...(result.selfGrants ?? []), "flanking"];
    result.triggers.push(trigger("blockedBy", "Flanking", [{ type: "flank" }], "Flanking: Der Blocker ohne Flanking erhält -1/-1 bis zum Zugende."));
  }],
  [/^rampage (\d+)$/i, (m, result) => result.triggers.push(trigger("becomesBlocked", `Rampage ${m[1]}`, [{ type: "rampage", n: Number(m[1]) }], `Rampage: +${m[1]}/+${m[1]} für jeden Blocker nach dem ersten.`))],
  [/^mentor$/i, (m, result) => result.triggers.push({ ...trigger("attacks", "Mentor", [{ type: "counters", n: 1, kind: "+1/+1", t: 0 }], "Mentor: Lege einen +1/+1-Marker auf eine angreifende Kreatur mit geringerer Stärke."), specs: [{ kind: "creature", attacking: true, weaker: true }] })],
  [/^training$/i, (m, result) => result.triggers.push(trigger("attacks", "Training", [{ type: "ifCond", cond: { kind: "strongerAttacker" }, effects: [{ type: "counters", n: 1, kind: "+1/+1", self: true }] }], "Training: Greift eine stärkere Kreatur mit an, erhält diese Karte einen +1/+1-Marker."))],
  [/^renown (\d+)$/i, (m, result) => result.triggers.push(trigger("dealsCombatDamage", `Renown ${m[1]}`, [{ type: "renown", n: Number(m[1]) }], `Renown: beim ersten Kampfschaden an einem Spieler ${m[1]} +1/+1-Marker.`))],
  [/^modular (\d+)$/i, (m, result) => {
    result.entersWithCounters = { n: Number(m[1]), kind: "+1/+1" };
    result.triggers.push({ ...trigger("dies", `Modular ${m[1]}`, [{ type: "may", effects: [{ type: "counters", n: "X", xRef: { kind: "ownLastCounters", counter: "+1/+1" }, kind: "+1/+1", t: 0 }] }], "Modular: Du darfst ihre +1/+1-Marker auf eine Artefaktkreatur legen."), specs: [{ kind: "creature", types: ["artifact"] }] });
  }],
  [/^(fading|vanishing) (\d+)$/i, (m, result) => {
    const kind = m[1].toLowerCase() === "fading" ? "fade" : "time";
    result.entersWithCounters = { n: Number(m[2]), kind };
    result.triggers.push(trigger("upkeep", m[0], [{ type: "fadeTick", kind }], kind === "fade" ? "Fading: Entferne einen Marker; geht das nicht, opfere die Karte." : "Vanishing: Entferne einen Zeitmarker; war es der letzte, opfere die Karte.", { scope: YOU }));
  }],
  [new RegExp(`^echo ${COST}$`, "i"), (m, result) => result.triggers.push(trigger("upkeep", "Echo", [{ type: "echo", cost: m[1] }], `Echo: Zahle in deiner nächsten Versorgung ${m[1]}, sonst opfere die Karte.`, { scope: YOU }))],
  [new RegExp(`^cumulative upkeep ${COST}$`, "i"), (m, result) => result.triggers.push(trigger("upkeep", "Cumulative upkeep", [{ type: "cumulative", cost: m[1] }], `Kumulative Versorgung: Lege einen Altersmarker auf die Karte und zahle ${m[1]} je Marker, sonst opfere sie.`, { scope: YOU }))],
  [/^cascade$/i, (m, result) => {
    result.cascade = (result.cascade ?? 0) + 1;
  }],
  [/^decayed$/i, (m, result) => {
    result.decayed = true;
    return ["~ can't block.", "Whenever ~ attacks, sacrifice it at end of combat."];
  }],
  [/^riot$/i, (m, result) => result.triggers.push(trigger("etb", "Riot", [{ type: "either", options: [{ effects: [{ type: "counters", n: 1, kind: "+1/+1", self: true }] }, { effects: [{ type: "keepGrant", kws: ["haste"] }] }] }], "Riot: +1/+1-Marker oder Eile."))],
  [/^unleash$/i, (m, result) => {
    result.triggers.push(trigger("etb", "Unleash", [{ type: "may", effects: [{ type: "counters", n: 1, kind: "+1/+1", self: true }] }], "Unleash: Du darfst einen +1/+1-Marker auf die Karte legen; damit kann sie nicht blocken."));
    result.condGrants = [...(result.condGrants ?? []), { cond: { kind: "selfCounters", counter: "+1/+1", n: 1 }, kws: ["cant-block"] }];
  }],
  [/^bloodthirst (\d+)$/i, (m, result) => {
    result.enterCountersIf = [...(result.enterCountersIf ?? []), { cond: { kind: "oppDamaged" }, n: Number(m[1]), kind: "+1/+1" }];
  }],
  [/^soulshift (\d+)$/i, m => `When ~ dies, you may return target Spirit card with mana value ${m[1]} or less from your graveyard to your hand.`],
  [/^afterlife (\d+)$/i, m => `When ~ dies, create ${m[1] === "1" ? "a" : m[1]} 1/1 white and black Spirit creature token${m[1] === "1" ? "" : "s"} with flying.`],
  [/^fabricate (\d+)$/i, m => `When ~ enters, put ${m[1] === "1" ? "a" : m[1]} +1/+1 counter${m[1] === "1" ? "" : "s"} on ~ or create ${m[1] === "1" ? "a" : m[1]} 1/1 colorless Servo artifact creature token${m[1] === "1" ? "" : "s"}.`],
  [/^extort$/i, () => "Whenever you cast a spell, you may pay {W/B}. If you do, each opponent loses 1 life and you gain that much life."],
  [/^mobilize (\d+)$/i, m => `Whenever ~ attacks, create ${m[1] === "1" ? "a" : m[1]} tapped and attacking 1/1 red Warrior creature token${m[1] === "1" ? "" : "s"}. Sacrifice ${m[1] === "1" ? "it" : "them"} at the beginning of the next end step.`]
];

/** Ersetzt Schlüsselwort-Zeilen durch ihre Regeln; übrig bleiben die Zeilen, die der normale Parser liest. */
export function expandKeywords(lines, result) {
  const matches = part => KEYWORD_RULES.some(([pattern]) => pattern.test(part));
  const out = [];
  for (const line of lines) {
    const parts = line.split(/,\s*/).map(part => part.trim());
    // „Flying, exalted“: gemischte Schlüsselwortzeile auftrennen
    const mixed = parts.length > 1 && parts.some(matches) && parts.every(part => matches(part) || keywordList(part));
    const plain = mixed ? parts.filter(part => !matches(part)) : [];
    if (plain.length > 0) out.push(plain.join(", "));
    for (const part of mixed ? parts.filter(matches) : [line]) {
      const rule = KEYWORD_RULES.find(([pattern]) => pattern.test(part));
      if (!rule) {
        out.push(part);
        continue;
      }
      const text = rule[1](part.match(rule[0]), result);
      if (typeof text === "string") out.push(text);
      else if (Array.isArray(text)) out.push(...text);
    }
  }
  // „create two … creature tokens. They have "Sacrifice this token: Add {C}."“ → Fähigkeit gehört zum Spielstein
  return out.map(line => line.replace(/(creature tokens?)( with [a-z ]+)?\. (?:It has|They have) "/g, (all, noun, kw) => `${noun}${kw ? `${kw} and` : ""} with "`));
}

/** Auslösebedingungen, die viele Karten teilen. */
export function commonEvent(condition) {
  let m;
  if (condition === "~ becomes blocked") return { event: "becomesBlocked" };
  if (condition === "a creature you control attacks alone") return { event: "attacksAlone", scope: YOU };
  if (condition === "~ deals damage") return { event: "dealsDamage" };
  if ((m = condition.match(/^~ becomes the target of a (spell or ability|spell)( an opponent controls)?$/))) return { event: "becomesTarget", ...(m[1] === "spell" ? { spellOnly: true } : {}), ...(m[2] ? { by: "opp" } : {}) };
  if (condition === "you cast a spell that targets ~") return { event: "becomesTarget", spellOnly: true, by: "you" };
  return null;
}

/** Sätze, die der Hauptparser nicht kennt. */
export function commonSentence(raw, specs, h) {
  const s = raw.trim().replace(/\.$/, "");
  const lower = s.toLowerCase().replace(/^it deals/, "~ deals");
  const last = specs.length - 1;
  let m;

  // „Enchanted creature gets …“, „destroy enchanted creature“: wie ein Ziel lesen, das die Aura/Ausrüstung schon hat
  if (/\b(?:enchanted|equipped) (?:creature|permanent|land|artifact)\b/.test(lower) && (lower.match(/\b(?:enchanted|equipped) /g) ?? []).length === 1) {
    const own = [];
    const inner = h.parseSentence(s.replace(/\b(?:enchanted|equipped) (creature|permanent|land|artifact)\b/i, "target $1"), own);
    return inner && own.length === 1 && !own[0].another ? [{ type: "withCard", host: true, effects: inner }] : null;
  }

  // „X gets +N/+N [and gains …] until end of turn [and can't be blocked this turn]“
  if ((m = lower.match(/^(.+?) gets? ([+-]\d+)\/([+-]\d+)(?: and gains? ([a-z ,]+?))? until end of turn( and can't be blocked this turn)?$/))) {
    const kws = keywordList(m[4]);
    if (!kws) return null;
    return boost(m[1], Number(m[2]), Number(m[3]), [...kws, ...(m[5] ? ["unblockable"] : [])], specs, h);
  }
  if ((m = lower.match(/^(.+?) gains? ([a-z ,]+?) until end of turn$/))) {
    const kws = keywordList(m[2]);
    return kws?.length ? boost(m[1], 0, 0, kws, specs, h) : null;
  }
  if ((m = lower.match(/^(.+?) can't (be blocked|block) this turn$/))) return boost(m[1], 0, 0, [m[2] === "block" ? "cant-block" : "unblockable"], specs, h);
  if (lower === "~ can attack this turn as though it didn't have defender") return [{ type: "selfGrant", kws: ["ignore-defender"] }];

  // Schaden an Gruppen
  if ((m = lower.match(/^~ deals (\d+|x) damage to each (.+?)(?: and each (player|opponent))?$/))) {
    const spec = h.parseTargetSpec(`target ${m[2].replace(/^other /, "")}`);
    if (!spec) return null;
    const n = m[1] === "x" ? "X" : Number(m[1]);
    return [{ type: "groupAct", act: "damage", n, spec: { ...spec, ...(/^other /.test(m[2]) ? { another: true } : {}) } }, ...(m[3] ? [{ type: "damage", n, to: { k: m[3] === "player" ? "each" : "eachOpp" } }] : [])];
  }
  if ((m = lower.match(/^(destroy|exile) each (.+)$/))) {
    const spec = h.parseTargetSpec(`target ${m[2].replace(/^other /, "")}`);
    return spec ? [{ type: "groupAct", act: m[1], spec: { ...spec, ...(/^other /.test(m[2]) ? { another: true } : {}) } }] : null;
  }
  if (/^if (?:that creature|that permanent|that creature or planeswalker|a creature dealt damage this way|a permanent dealt damage this way|it) would die this turn, exile it instead$/.test(lower)) return [{ type: "exileIfDies", ...(last >= 0 ? { t: last } : {}) }];

  // „Its controller loses 3 life / draws a card / mills three cards“ (der Hauptparser schreibt „that creature's controller“ genauso)
  if ((m = lower.match(/^(its|that [a-z]+'s) controller (loses|gains|draws|mills|discards) (\w+) (life|cards?)$/)) && last >= 0) {
    const n = numberOf(m[3]);
    if (n === null || (m[4] === "life") !== /^(loses|gains)$/.test(m[2])) return null;
    const who = { k: "controllerOf", t: last };
    return [m[2] === "loses" ? { type: "life", who, n: -n } : m[2] === "gains" ? { type: "life", who, n } : { type: { draws: "draw", mills: "mill", discards: "discard" }[m[2]], who, n }];
  }
  if ((m = lower.match(/^~ deals (\d+) damage to that (?:land|creature|permanent|artifact|enchantment)'s controller$/))) return [{ type: "damage", n: Number(m[1]), to: last >= 0 ? { k: "controllerOf", t: last } : { k: "subject" } }];
  if (/^if that spell is countered this way, exile it instead of putting it into its owner's graveyard$/.test(lower)) return [{ type: "counterTo", to: "exile" }];

  if ((m = lower.match(/^amass (?:(zombie|orc|goblin|sliver)s? )?(\d+|x)$/))) return [{ type: "amass", subtype: (m[1] ?? "zombie").replace(/^./, letter => letter.toUpperCase()), n: m[2] === "x" ? "X" : Number(m[2]) }];
  if (lower === "populate") return [{ type: "populate" }];
  if ((m = lower.match(/^bolster (\d+|x)$/))) return [{ type: "bolster", n: m[1] === "x" ? "X" : Number(m[1]) }];
  if (/^(?:it|~) connives$/.test(lower)) return [{ type: "conniveOf", ...(lower.startsWith("it") && last >= 0 ? { t: last } : { self: true }) }];
  if ((m = lower.match(/^(target .+?) connives$/))) {
    const t = h.addTarget(specs, m[1]);
    return t === null ? null : [{ type: "conniveOf", t }];
  }
  if ((m = lower.match(/^switch (~|target creature)'s power and toughness until end of turn$/))) {
    const t = m[1] === "~" ? null : h.addTarget(specs, m[1]);
    return [{ type: "switchPT", ...(t === null ? { self: true } : { t }) }];
  }
  if ((m = lower.match(/^put (target .+?) on top of its owner's library$/))) {
    const t = h.addTarget(specs, m[1]);
    return t === null || !specs[t] || /^gy/.test(specs[t].kind) || /spell/i.test(specs[t].kind) ? null : [{ type: "tuck", t, pos: "top" }];
  }
  if (/^(?:those creatures|those permanents|they) don't untap during (?:their|its) controllers?(?:'s|') next untap steps?$/.test(lower) && last >= 0) {
    const group = specs[last].limitGroup;
    const targets = specs.map((spec, i) => i).filter(i => (group === undefined ? i === last : specs[i].limitGroup === group));
    return targets.map(t => ({ type: "freeze", t }));
  }
  if ((m = lower.match(/^(you shuffle|shuffle|target player shuffles|target opponent shuffles) (?:their|your) graveyard into (?:their|your) library$/))) {
    if (!m[1].startsWith("target")) return [{ type: "gyShuffle", who: { k: "you" } }];
    const t = h.addTarget(specs, m[1].replace(/ shuffles$/, ""));
    return t === null ? null : [{ type: "gyShuffle", who: { k: "target", t } }];
  }
  if ((m = lower.match(/^create (a|one|two|three|four|five) tapped (treasure|food|clue|blood|lander|map|gold|powerstone) tokens?$/))) return [{ type: "namedToken", n: numberOf(m[1]), name: m[2][0].toUpperCase() + m[2].slice(1), tapped: true }];
  // „put two +1/+1 counters on ~ or create two … tokens“: Wahl zwischen zwei Wirkungen
  if ((m = s.match(/^(put .+?) or (create .+)$/i))) {
    const mark = specs.length;
    const options = [m[1], m[2]].map(text => h.parseSentence(text, specs));
    if (options.every(Boolean) && specs.length === mark) return [{ type: "either", options: options.map(effects => ({ effects })) }];
    specs.length = mark;
  }
  return null;
}

/** Stärke/Schlüsselwörter bis zum Zugende für „~“, „it“, ein Ziel oder eine Gruppe. */
function boost(subject, p, th, kws, specs, h) {
  const pump = p !== 0 || th !== 0;
  if (subject === "~") return [...(pump ? [{ type: "pump", self: true, p, th }] : []), ...(kws.length ? [{ type: "selfGrant", kws }] : [])];
  if (/^(?:another |up to one (?:other )?)?target /.test(subject)) {
    const t = h.addTarget(specs, subject);
    if (t === null || !["creature", "myCreature", "permanent"].includes(specs[t].kind)) return null;
    return [...(pump ? [{ type: "pump", t, p, th }] : []), ...(kws.length ? [{ type: "grantTarget", t, kws }] : [])];
  }
  const other = /^other /.test(subject);
  const spec = /^(?:other )?(?:.+ )?(?:creatures|[a-z]+s)\b/.test(subject) ? h.groupSpec(subject.replace(/^other /, "")) : null;
  if (!spec || !["creature", "myCreature"].includes(spec.kind)) return null;
  const { ctrl, ...filter } = spec;
  const scope = spec.kind === "myCreature" || ctrl === "you" ? "you" : ctrl === "opp" ? "opp" : "all";
  delete filter.kind;
  if (other) filter.another = true;
  return [{ type: "pumpAll", scope, p, th, kws, spec: filter }];
}

/** Dauereffekt-Zeilen, die viele Karten teilen; `true`, wenn die Zeile verarbeitet wurde. */
export function commonLine(line, result, h) {
  const lower = line.toLowerCase().replace(/\.$/, "").replace(/^[a-z][a-z' ]{2,30} — /, "");
  const grant = word => {
    result.selfGrants = [...(result.selfGrants ?? []), word];
    return true;
  };
  let m;
  if (lower === "~ doesn't untap during your untap step") return grant("no-untap");
  if (/^enchanted (?:creature|permanent|artifact|land) doesn't untap during its controller's untap step$/.test(lower)) return (result.hostNoUntap = true);
  if (lower === "~ can block only creatures with flying") return grant("block-only-flying");
  if (lower === "~ can't be blocked by more than one creature") return grant("one-blocker");
  if ((m = lower.match(/^~ can't be blocked( except)? by (.+)$/))) {
    const parts = m[2].split(/ (?:or|and\/or) /).map(part => h.groupSpec(part));
    if (!parts.every(spec => spec && ["creature", "permanent"].includes(spec.kind) && !spec.ctrl)) return false;
    result.blockRules = [...(result.blockRules ?? []), { only: Boolean(m[1]), specs: parts }];
    return true;
  }
  if ((m = lower.match(/^~ can't attack unless defending player controls (an? .+)$/))) {
    const spec = h.parseTargetSpec(`target ${m[1].replace(/^an? /, "")}`);
    if (!spec || spec.ctrl) return false;
    result.attackNeeds = spec;
    return true;
  }
  if (/^you control enchanted (?:creature|permanent|artifact|land|planeswalker)$/.test(lower) && result.aura !== false) return (result.controlHost = true);
  if ((m = lower.match(/^untap (~|all (.+)) during each other player's untap step$/))) {
    const spec = m[1] === "~" ? "self" : h.groupSpec(m[2]);
    if (!spec || (spec !== "self" && spec.ctrl !== "you")) return false;
    result.untapOthers = spec;
    return true;
  }
  if ((m = lower.match(/^all ([a-z]+?)s?(?: creatures)? (?:get ([+-]\d+)\/([+-]\d+))?(?: and )?(?:have ([a-z ,]+))?$/)) && (m[2] || m[4]) && h.isSubtype(m[1])) {
    const grants = keywordList(m[4]);
    if (!grants) return false;
    result.statics.push({ scope: "all", subtype: m[1], p: Number(m[2] ?? 0), th: Number(m[3] ?? 0), grants });
    return true;
  }
  if ((m = lower.match(/^as long as your devotion to ([a-z]+)(?: and ([a-z]+))? is less than ([a-z]+), ~ isn't a creature$/))) {
    const colors = [m[1], m[2]].filter(Boolean).map(word => COLORS[word]);
    const n = numberOf(m[3]);
    if (!colors.every(Boolean) || !n) return false;
    result.devotionCreature = { colors, n };
    return true;
  }
  if ((m = lower.match(/^if ~ was kicked, it enters with ([a-z]+) \+1\/\+1 counters? on it(?: and with ([a-z ,]+))?$/))) {
    const n = numberOf(m[1]);
    if (!n || m[2]) return false;
    result.enterCountersIf = [...(result.enterCountersIf ?? []), { cond: { kind: "kicked" }, n, kind: "+1/+1" }];
    return true;
  }
  if ((m = lower.match(/^if ~ was kicked with its (\S+) kicker, it enters with ([a-z]+) \+1\/\+1 counters? on it$/))) {
    result.enterCountersIf = [...(result.enterCountersIf ?? []), { cond: { kind: "fam", what: "kickedWith", cost: m[1] }, n: numberOf(m[2].replace(/^an?$/, "one")), kind: "+1/+1" }];
    return true;
  }
  // „~ gets +3/+3 [and has trample] as long as …“ / „As long as …, ~ gets … / creatures you control get …“
  const tail = lower.match(/^(~|.+? you control) (gets? .+?|(?:has|have) .+?) as long as (.+)$/) ?? (m = lower.match(/^as long as (.+?), (~|it|.+? you control) (gets? .+|(?:has|have) .+)$/));
  if (tail) {
    if (tail === m && m[2] === "it" && !/^~|^you\b|^it's /.test(m[1])) return false; // „As long as enchanted creature is red, it gets …“ (siehe broadText.js)
    const [subject, body, condText] = tail === m ? [m[2] === "it" ? "~" : m[2], m[3], m[1]] : [tail[1], tail[2], tail[3]];
    const cond = parseCondition(condText, phrase => h.parseTargetSpec(phrase));
    const bonus = body.match(/^(?:gets? ([+-]\d+)\/([+-]\d+))?(?:(?: and )?(?:has|have) ([a-z ,]+))?$/);
    const grants = bonus ? keywordList(bonus[3]) : null;
    if (!cond || !grants || (!bonus[1] && grants.length === 0)) return false;
    const values = { cond, p: Number(bonus[1] ?? 0), th: Number(bonus[2] ?? 0), grants };
    if (subject === "~") {
      result.statics.push({ scope: "self", ...values });
      return true;
    }
    const other = /^other /.test(subject);
    const spec = h.groupSpec(subject.replace(/^other /, ""));
    if (!spec || !["creature", "myCreature"].includes(spec.kind)) return false;
    const { ...filter } = spec;
    delete filter.kind;
    delete filter.ctrl;
    result.statics.push({ scope: other ? "youOther" : "you", spec: filter, ...values });
    return true;
  }
  return false;
}
