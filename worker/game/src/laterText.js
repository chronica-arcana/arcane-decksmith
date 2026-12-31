/**
 * Verzögerte Wirkungen („At the beginning of the next end step, …“, „When you next cast …“), „… unless <Kosten>“,
 * Sätze über den verteidigenden Spieler und Schlüsselwörter, die sich als normale Regeln schreiben lassen.
 */
import { parseCondition, parseQuantity, unboundX } from "./quantity.js";

const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifty: 50 };
const numberOf = word => (/^\d+$/.test(word) ? Number(word) : NUMBERS[word] ?? null);
const COST = "(?:\\{[^}]+\\})+";
const WHO = { "that player": { k: "subject" }, "each opponent": { k: "eachOpp" }, "each player": { k: "each" }, "defending player": { k: "defending" } };

/** Ersetzt in einem Effekt jeden Verweis auf eine Spielergruppe. */
export function swapWho(value, from, to) {
  if (Array.isArray(value)) return value.map(item => swapWho(item, from, to));
  if (!value || typeof value !== "object") return value;
  if (value.k === from) return { ...to };
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === "lend" ? item : swapWho(item, from, to)]));
}

/** „sacrifice a creature“, „discard two cards or pay 3 life“, „pay {2}“ → Liste möglicher Zahlungen */
export function parseToll(text, h) {
  const options = [];
  for (const raw of text.replace(/ of (?:their|your) choice/g, "").split(/ or (?=(?:sacrifices?|discards?|pays?|returns?|taps?|exiles?)\b)/)) {
    const part = raw.trim().replace(/^(sacrifice|discard|pay|return|tap|exile)s /, "$1 ").replace(/ they control/g, " you control").replace(/their/g, "your");
    let m;
    if ((m = part.match(new RegExp(`^pay (${COST})$`, "i")))) {
      if (/\{(?:x|e|tk)\}/i.test(m[1])) return null;
      options.push({ mana: m[1].toUpperCase(), extras: [] });
    } else if ((m = part.match(/^pay (\d+) life$/))) options.push({ extras: [{ kind: "life", n: Number(m[1]) }] });
    else if ((m = part.match(/^discard (an?|one|two|three) (?:([a-z ]+?) )?cards?$/))) {
      const filter = m[2] ? (m[2] === "basic land" ? { basic: true } : m[2] === "nonland" ? { nonTypes: ["land"] } : h.castFilter(`${m[2]} spell`)) : null;
      const single = ["creature", "land", "artifact", "enchantment", "instant", "sorcery"].includes(m[2]);
      if (m[2] && !single) {
        if (!filter || filter.basic !== undefined) return null;
        options.push({ extras: [{ kind: "discard", n: numberOf(m[1]), filter }] });
      } else options.push({ extras: [{ kind: "discard", n: numberOf(m[1]), ...(m[2] ? { what: m[2] } : {}) }] });
    } else if ((m = part.match(/^(sacrifice|tap|return) (an?|another|one|two|three|four) (untapped |other )?(.+?)( you control)?(?: to (?:its|your|their) owner's hand)?$/))) {
      if (m[1] === "return" && !/owner's hand$/.test(part)) return null;
      let words = m[4];
      const untapped = / ?\buntapped\b ?/.test(`${m[3] ?? ""}${words}`);
      words = words.replace(/\buntapped /, "");
      const spec = h.groupSpec(words);
      if (!spec || spec.ctrl || spec.optional || (m[1] === "tap" && !untapped)) return null;
      options.push({ extras: [{ kind: m[1], n: m[2] === "another" ? 1 : numberOf(m[2]), what: "permanent", spec: { ...spec, ...(untapped && m[1] === "return" ? { tapped: false } : {}) }, ...(m[2] === "another" || m[3] === "other " ? { other: true } : {}) }] });
    } else return null;
  }
  return options.length ? options : null;
}

/** Verschiebt jeden Verweis auf das Ziel `from` nach `to` (auch in verschachtelten Effekten). */
function moveTarget(value, from, to) {
  if (Array.isArray(value)) return value.map(item => moveTarget(item, from, to));
  if (!value || typeof value !== "object" || value.type === "withCard") return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, ["t", "a", "b", "from", "to", "powerOf", "forTargetController"].includes(key) && item === from ? to : key === "lend" ? item : moveTarget(item, from, to)]));
}
const mentions = (value, t) => JSON.stringify(value) !== JSON.stringify(moveTarget(value, t, -99));

const PLURAL_VERBS = "gain|get|have|deal|become|lose|mill|draw|discard|sacrifice|exile|scry|phase|fight|create|put|untap|return";
/** „any number of target …“, „each of up to two target …“, „two target …“: Satz für ein Ziel lesen und je Ziel wiederholen. */
export function manyTargets(s, specs, h) {
  const m = s.match(/^(.*?)(?:each of )?(any number of|up to (?:two|three|four|five|six|x)|x|two|three|four)( other)? target (.+)$/i);
  if (!m || /\btarget\b/i.test(m[1]) || /\btarget\b/i.test(m[4]) || /divided|distribute|total|different|among|choose|same|single|exchange/i.test(s)) return null;
  const word = m[2].toLowerCase();
  const byX = /x$/.test(word);
  if (byX && /where x|x or less|x or greater/i.test(s)) return null;
  const optional = byX || /^(?:any|up)/.test(word);
  const count = word.startsWith("any") ? 10 : byX ? 5 : numberOf(word.replace("up to ", ""));
  let rest = m[4].replace(/ and\/or /g, " or ");
  const cut = rest.search(/ (?:each|to (?:its|their)|until|gains?|gets?|you control|your opponents control|an opponent controls|with|from|can't|don't|on|into|onto|under|phase|lose|mill|draw|discard|sacrifice|have|become|,)\b|, /i);
  const noun = cut === -1 ? rest : rest.slice(0, cut);
  const single = noun.split(/( or |, )/).map(part => (/^(?: or |, )$/.test(part) ? part : h.singular(part))).join("");
  if (single === noun) return null;
  let tail = cut === -1 ? "" : rest.slice(cut);
  tail = tail.replace(/^ each /i, " ").replace(/ each (?=gets?|gains?)/i, " ").replace(/\btheir owners' (hand|librar)(?:s|ies)\b/gi, (all, zone) => `its owner's ${zone === "librar" ? "library" : "hand"}`).replace(/\btheir owners?'s? /gi, "its owner's ").replace(/\bthose cards\b/gi, "that card").replace(/\bthose creatures\b/gi, "that creature").replace(/\btheir (?=controllers?')/gi, "its ").replace(/\bthem\b/gi, "it").replace(/\bdon't\b/g, "doesn't");
  if (/^(?:$|.*, )$/.test(m[1])) tail = tail.replace(new RegExp(`\\b(${PLURAL_VERBS})\\b`, "gi"), verb => (verb === "have" ? "has" : `${verb}s`));
  const mark = specs.length;
  const inner = h.parseSentence(`${m[1].replace(/\beach of $/i, "")}${m[3] ? "another " : ""}target ${single}${tail}`, specs);
  if (!inner || specs.length !== mark + 1 || specs[mark].limitGroup !== undefined || !inner.some(effect => mentions(effect, mark))) {
    specs.length = mark;
    return null;
  }
  specs[mark] = { ...specs[mark], limitGroup: mark, ...(byX ? { limitQ: "X" } : {}), ...(optional ? { optional: true } : {}) };
  const out = inner.filter(effect => mentions(effect, mark));
  const once = inner.filter(effect => !mentions(effect, mark));
  const all = [...out];
  for (let i = 1; i < count; i += 1) {
    specs.push({ ...specs[mark] });
    all.push(...out.map(effect => moveTarget(effect, mark, mark + i)));
  }
  return [...all, ...once];
}

/** „If you would …“ ausgenommen: Sätze mit Verzögerung, Zahlung oder verteidigendem Spieler. */
export function laterSentence(raw, specs, h) {
  const s = raw.trim().replace(/\.$/, "").replace(/^then /i, "");
  const lower = s.toLowerCase();
  let m;
  // „destroy that creature“, „tap it“: die auslösende Karte (oder die Karte selbst) wie ein Ziel behandeln, ohne zu zielen
  const refers = specs.length === 0 ? h.pronoun?.() : null;
  if (refers && !/\btarget\b/i.test(s)) {
    const that = refers.that && /\bthat (creature|permanent|artifact|land)\b(?!'s)/i.test(s);
    const it = !that && refers.it && /^(?:you may )?(?:destroy|exile|tap|untap|goad) it\b/i.test(s);
    const who = that ? refers.that : refers.it;
    const noun = that ? /\bthat (creature|permanent|artifact|land)\b/i : it ? /\bit\b/i : null;
    if (noun) {
      const own = [];
      const inner = h.parseSentence(s.replace(noun, (all, kind) => `target ${kind ?? "permanent"}`).replace(/ at end of combat$/i, ""), own);
      if (inner && own.length === 1 && !own[0].another && !unboundX(inner)) {
        const effect = { type: "withCard", who, effects: inner };
        return [/ at end of combat$/i.test(s) ? { type: "later", at: "combatEnd", effects: [effect] } : effect];
      }
    }
  }
  const many = manyTargets(s, specs, h);
  if (many) return many;
  if ((m = lower.match(/^(target .+? you control|~) fights (another target .+|up to one (?:other )?target .+)$/))) {
    const a = m[1] === "~" ? null : h.addTarget(specs, m[1]);
    const b = h.addTarget(specs, m[2].replace("another target", "target"));
    if (b === null || (m[1] !== "~" && a === null)) return null;
    if (a !== null) specs[b] = { ...specs[b], notSame: a };
    return [{ type: "fight", ...(a === null ? { selfA: true, b } : { a, b }) }];
  }
  if ((m = lower.match(/^counter (target .*?spell) that targets (.+)$/))) {
    const t = h.addTarget(specs, m[1]);
    const aim = m[2] === "you" ? { you: true } : h.parseTargetSpec(`target ${m[2].replace(/^(?:an? |one or more )/, "").replace(/ or you$/, "")}`);
    if (t === null || !aim || !/spell/i.test(specs[t].kind)) return null;
    specs[t] = { ...specs[t], aims: aim, ...(/ or you$/.test(m[2]) ? { aimsYou: true } : {}) };
    return [{ type: "counterSpell", t }];
  }

  // „Create two tokens that are copies of …“
  if ((m = s.match(/^create (two|three|four|five|x|that many) (tapped )?tokens that are copies of (.+)$/i)) && !/^that/i.test(m[1])) {
    const one = m[3].replace(/, except (?:they're|the tokens are|the tokens aren't|they aren't)/i, all => (/aren't/.test(all) ? ", except the token isn't" : ", except it's")).replace(/\bthey have\b/i, "it has").replace(/ in addition to their other/i, " in addition to its other");
    const inner = h.parseSentence(`create a ${m[2] ?? ""}token that's a copy of ${one}`, specs);
    return inner?.length === 1 && inner[0].type === "copyOf" ? [{ ...inner[0], n: /^x$/i.test(m[1]) ? "X" : numberOf(m[1].toLowerCase()) }] : null;
  }

  // „At the beginning of the next end step, X“
  if ((m = s.match(/^at the beginning of (the next end step|your next end step|the next turn's upkeep|the next upkeep|your next upkeep|your next main phase|your next first main phase|the next combat|the next cleanup step), (.+)$/i))) {
    const when = m[1].toLowerCase();
    if (/cleanup|combat/.test(when)) return null;
    if (when === "the next end step") {
      // „sacrifice it“: dafür gibt es schon eigene Vermerke auf der Karte
      const mark = specs.length;
      const known = h.parseSentence(`${m[2]} at the beginning of the next end step`, specs);
      if (known) return known;
      specs.length = mark;
    }
    if (/\btarget\b/i.test(m[2]) || /those cards|each of them|exiled/i.test(m[2])) return null; // Ziele würden erst dann gewählt
    const inner = h.parseSentence(m[2], specs);
    if (!inner || unboundX(inner)) return null;
    return [{ type: "later", at: /end step/.test(when) ? "end" : /upkeep/.test(when) ? "upkeep" : "main", ...(/^your/.test(when) ? { mine: true } : {}), effects: inner }];
  }
  // „When you next cast an instant or sorcery spell this turn, copy it“
  if ((m = lower.match(/^when you next cast (?:an? )(.+? )?spell(?: with mana value (\d+) or (less|greater))? this turn, (.+)$/))) {
    const filter = m[1] ? h.castFilter(`${m[1].trim()} spell`) : {};
    if (!filter) return null;
    const cast = { filter, ...(m[2] ? { [m[3] === "less" ? "mvMax" : "mvMin"]: Number(m[2]) } : {}) };
    const copy = m[4].match(/^(?:you may )?copy (?:it|that spell)(?: (twice|x times))?(?:(?: and|\.) you may choose new targets for the cop(?:y|ies))?$/);
if (copy) return [{ type: "later", at: "cast", cast, effects: [{ type: "copySpell", subject: true, n: copy[1] === "twice" ? 2 : copy[1] ? "X" : 1 }] }];
    const plus = m[4].match(/^that creature enters with (an|two|three) additional \+1\/\+1 counters? on it$/);
    if (plus) return [{ type: "later", at: "cast", cast, now: true, effects: [{ type: "spellPlus", n: NUMBERS[plus[1]] }] }];
    if (/^you may choose|^copy|that spell|that creature|\bit\b|lesser/.test(m[4])) return null;
    const mark = specs.length;
    const inner = h.parseSentence(s.slice(s.length - m[4].length), specs);
    if (inner && specs.length === mark && !unboundX(inner)) return [{ type: "later", at: "cast", cast, effects: inner }];
    specs.length = mark;
    return null;
  }

  // „X unless you attacked this turn“ / „X unless that player sacrifices a creature“
  if ((m = s.match(/^(.+?) unless (you|they|that player|any player|(?:its|that [a-z]+'s) controller) (.+)$/i)) && !/^(?:counter|~ (?:can't|doesn't)|you may|for each|if )/i.test(s)) {
    const mark = specs.length;
    const [who, rest] = [m[2].toLowerCase(), m[3].toLowerCase()];
    if (who === "any player") return null;
    const toll = parseToll(rest, h);
    if (!toll) {
      const cond = who === "you" ? parseCondition(`you ${rest}`, phrase => h.parseTargetSpec(phrase)) : null;
      const inner = cond ? h.parseSentence(m[1], specs) : null;
      if (inner) return [{ type: "ifCond", cond: { kind: "not", cond }, effects: inner }];
      specs.length = mark;
      return null;
    }
    // Wer zahlt: „each opponent loses 3 life unless that player …“ fragt jeden Gegner für sich
    const each = m[1].match(/^(each opponent|each player|that player|target opponent|target player|defending player) /i);
    if (who === "you") {
      const inner = h.parseSentence(m[1].replace(/^sacrifice it$/i, "sacrifice ~"), specs);
      return inner && !unboundX(inner) ? [{ type: "toll", who: { k: "you" }, options: toll, effects: inner }] : ((specs.length = mark), null);
    }
    let payer = null;
    let text = m[1];
    if (/controller$/.test(who)) {
      const inner = h.parseSentence(text, specs);
      if (!inner || specs.length === 0 || unboundX(inner)) return ((specs.length = mark), null);
      return [{ type: "toll", who: { k: "controllerOf", t: specs.length - 1 }, options: toll, effects: inner }];
    }
    if (each) {
      if (/^target/i.test(each[1])) {
        const t = h.addTarget(specs, each[1].toLowerCase());
        if (t === null) return null;
        payer = { k: "target", t };
      } else payer = WHO[each[1].toLowerCase()];
      text = `that player ${m[1].slice(each[0].length)}`;
    } else if ((m = text.match(/^(.+ deals? .+ damage to )(that player|each opponent|target opponent|target player)$/i))) {
      if (/^target/i.test(m[2])) {
        const t = h.addTarget(specs, m[2].toLowerCase());
        if (t === null) return null;
        payer = { k: "target", t };
      } else payer = WHO[m[2].toLowerCase()];
      text = `${m[1]}that player`;
    } else return null;
    const own = [];
    const inner = h.parseSentence(text, own);
    if (!inner || own.length || unboundX(inner)) return ((specs.length = mark), null);
    return [{ type: "toll", who: payer, options: toll, effects: inner }];
  }

  if (/^for each opponent other than defending player, you may create a token that's a copy of ~ that's tapped and attacking that player(?: or a planeswalker they control)?$/.test(lower)) return [{ type: "myriad" }];
  if (lower === "exile the tokens at end of combat") return [{ type: "later", at: "combatEnd", effects: [{ type: "exileLast" }] }];
  if ((m = s.match(/^((?:destroy|exile|sacrifice|return) .+) at end of combat$/i)) && !/target/i.test(m[1])) {
    const inner = h.parseSentence(m[1], specs);
    return inner && !unboundX(inner) ? [{ type: "later", at: "combatEnd", effects: inner }] : null;
  }

  // „Defending player loses 3 life“: wie „that player“, nur mit dem Angegriffenen
  if (/^defending player /.test(lower) || / defending player$/.test(lower)) {
    const own = [];
    const inner = h.parseSentence(s.replace(/defending player/i, all => (all[0] === "D" ? "That player" : "that player")), own);
    return inner && own.length === 0 && JSON.stringify(inner).includes('"subject"') ? swapWho(inner, "subject", { k: "defending" }) : null;
  }
  if ((m = lower.match(/^(that player|each opponent|each player|target player|target opponent|you)? ?exiles? the top (?:(\w+) cards?|card) of (?:their|your) library$/)) && m[1] && m[1] !== "you") {
    const n = m[2] ? numberOf(m[2]) : 1;
    if (!n) return null;
    if (!m[1].startsWith("target")) return [{ type: "exileTops", who: WHO[m[1]], n }];
    const t = h.addTarget(specs, m[1]);
    return t === null ? null : [{ type: "exileTops", who: { k: "target", t }, n }];
  }

  // Zauber mit berechneter Steuer neutralisieren
  if ((m = lower.match(/^counter (target .+?|that spell|that spell or ability) unless its controller pays (?:\{(\d+)\} plus an additional )?\{(\d+|x)\}(?: for each (.+)|, where x is (.+))?$/)) && (m[4] || m[5])) {
    const q = m[4] ? h.parseQuantity(`the number of ${m[4]}`, phrase => h.parseTargetSpec(phrase)) : m[5] ? parseQuantity(m[5], phrase => h.parseTargetSpec(phrase)) : null;
    if ((m[4] || m[5]) && !q) return null;
    if (m[1].startsWith("that")) return null;
    const t = h.addTarget(specs, m[1]);
    return t === null ? null : [{ type: "counterSpell", t, unlessPay: "{0}", unlessQ: q, unlessPer: m[4] ? Number(m[3]) : 1, unlessBase: Number(m[2] ?? 0) }];
  }
  if ((m = lower.match(/^you may move (an?|one) \+1\/\+1 counter from ~ onto (?:it|that creature)$/))) return [{ type: "may", effects: [{ type: "giveCounter" }] }];
  return null;
}

/** Schlüsselwörter, die sich mit normalem Regeltext ausschreiben lassen: [Muster, Ersatzzeile]. */
export const REWRITES = [
  [new RegExp(`^reinforce (\\d+) ?[—-] ?(${COST})$`, "i"), m => `${m[2]}, Discard ~: Put ${m[1] === "1" ? "a" : ["", "", "two", "three", "four", "five"][m[1]]} +1/+1 counter${m[1] === "1" ? "" : "s"} on target creature.`],
  [new RegExp(`^scavenge (${COST})$`, "i"), m => `${m[1]}, Exile ~ from your graveyard: Put X +1/+1 counters on target creature, where X is ~'s power. Activate only as a sorcery.`],
  [new RegExp(`^outlast (${COST})$`, "i"), m => `${m[1]}, {T}: Put a +1/+1 counter on ~. Activate only as a sorcery.`],
  [new RegExp(`^transmute (${COST})$`, "i"), m => `${m[1]}, Discard ~: Search your library for a card with mana value equal to ~'s mana value, reveal it, put it into your hand, then shuffle. Activate only as a sorcery.`],
  [/^afflict (\d+)$/i, m => `Whenever ~ becomes blocked, defending player loses ${m[1]} life.`],
  [/^ingest$/i, () => "Whenever ~ deals combat damage to a player, that player exiles the top card of their library."],
  [/^annihilator (\d+)$/i, m => `Whenever ~ attacks, defending player sacrifices ${["", "a permanent", "two permanents", "three permanents", "four permanents", "five permanents", "six permanents"][m[1]]} of their choice.`],
  [/^exploit$/i, (m, result) => {
    result.triggers.push({ event: "etb", text: "Exploit", summary: "Exploit: Du darfst eine Kreatur opfern.", specs: [], unparsed: [], effects: [{ type: "may", effects: [{ type: "sacrifice", who: { k: "you" }, what: "creature" }] }, { type: "ifDid", effects: [{ type: "fireSelf", event: "exploits" }] }] });
  }],
  [/^graft (\d+)$/i, m => [`~ enters with ${m[1] === "1" ? "a" : ["", "", "two", "three", "four", "five", "six"][m[1]]} +1/+1 counter${m[1] === "1" ? "" : "s"} on it.`, "Whenever another creature enters, you may move a +1/+1 counter from ~ onto it."]],
  [new RegExp(`^offspring (${COST})$`, "i"), m => [`Kicker ${m[1]}`, "When ~ enters, if ~ was kicked, create a token that's a copy of ~, except it's 1/1."]],
  [/^devour (?:(land|food|artifact) )?(\d+)$/i, (m, result) => {
    result.devour = { what: (m[1] ?? "creature").toLowerCase(), n: Number(m[2]) };
  }],
  [/^sunburst$/i, () => "~ enters with a +1/+1 counter on it for each color of mana spent to cast it."],
  [/^ravenous$/i, () => ["~ enters with X +1/+1 counters on it.", "When ~ enters, if X is 5 or more, draw a card."]],
  [/^dethrone$/i, () => "Whenever ~ attacks the player with the most life or tied for most life, put a +1/+1 counter on ~."],
  [/^myriad$/i, () => "Whenever ~ attacks, for each opponent other than defending player, you may create a token that's a copy of ~ that's tapped and attacking that player. Exile the tokens at end of combat."]
];

const flag = (result, key, value = true) => {
  result[key] = value;
  return true;
};

/** Weitere Bestandteile von Aktivierungskosten; `null`, wenn unbekannt. */
export function laterCost(part, h) {
  const s = part.toLowerCase();
  let m;
  if ((m = s.match(/^remove (\w+) ([a-z]+|[+-]\d+\/[+-]\d+) counters from ~$/)) && numberOf(m[1]) && m[2] !== "or") return [{ kind: "removeCounter", counter: m[2], n: numberOf(m[1]) }];
  if ((m = s.match(/^remove an? (?:([a-z]+|[+-]\d+\/[+-]\d+) )?counter from an? (creature|artifact|permanent|land|planeswalker) you control$/))) return [{ kind: "removeAnyCounter", n: 1, ...(m[1] ? { counter: m[1] } : {}), ...(m[2] === "permanent" ? {} : { among: m[2] }) }];
  if ((m = s.match(/^discard (an?|two|three) cards? at random$/))) return [{ kind: "discardRandom", n: numberOf(m[1]) }];
  if (s === "exert ~") return [{ kind: "exertSelf", n: 1 }];
  if ((m = s.match(/^put (an?|one|two|three) (-1\/-1|\+1\/\+1|[a-z]+) counters? on ~$/))) return [{ kind: "ownCounter", n: numberOf(m[1]), counter: m[2] }];
  if ((m = s.match(/^untap (an?|two|three|four|five|fifteen) (tapped )(.+?)( you control| an opponent controls)$/))) {
    const spec = h.groupSpec(m[3]);
    if (!spec || spec.ctrl || spec.optional || m[4] !== " you control") return null;
    return [{ kind: "untap", n: m[1] === "fifteen" ? 15 : numberOf(m[1]), what: "permanent", spec }];
  }
  if (/^(?:discard|sacrifice|tap|return) /.test(s)) {
    if (/ you control$/.test(s) !== /^(?:tap|return)/.test(s) && !/owner's hand$/.test(s)) return null;
    const toll = parseToll(s, h);
    return toll?.length === 1 ? toll[0].extras : null;
  }
  return null;
}

/** Dauerhafte Zeilen, die noch niemand liest. */
export function laterLine(line, result, h) {
  const s = line.trim().replace(/\.$/, "").toLowerCase();
  let m;
  if (s === "you have hexproof" || s === "you have shroud") return flag(result, "playerGuard", s.slice(9));
  if (s === "skip your draw step") return flag(result, "skipDraw");
  if ((m = s.match(new RegExp(`^foretell (${COST})$`)))) return flag(result, "foretell", m[1].toUpperCase());
  if ((m = s.match(/^~ can't be the target of (white|blue|black|red|green|nongreen|nonblack|nonwhite|nonblue|nonred) spells(?: or abilities from \1 sources)?$/)) && !m[1].startsWith("non")) return false;
  if (s === "all creatures able to block ~ do so") return flag(result, "lure");
  if ((m = s.match(/^~ can't be blocked as long as defending player controls (an? .+)$/))) {
    const spec = h.parseTargetSpec(`target ${m[1].replace(/^an? /, "")}`);
    return spec && !spec.ctrl ? flag(result, "unblockableIf", spec) : false;
  }
  if ((m = s.match(/^~ enters with your choice of an? ([a-z +/0-9-]+?) counter or an? ([a-z +/0-9-]+?) counter on it$/))) {
    result.triggers.push({ event: "etb", text: line, summary: `Lege einen ${m[1]}- oder ${m[2]}-Marker auf die Karte.`, specs: [], unparsed: [], effects: [{ type: "either", options: [m[1], m[2]].map(kind => ({ effects: [{ type: "counters", n: 1, kind, self: true }] })) }] });
    return true;
  }
  return false;
}
