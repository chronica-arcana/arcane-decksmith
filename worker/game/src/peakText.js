/**
 * Kartenpaket 11: Lücken unter den 5.000 meistgespielten Karten. Letzte Station nach gemText.js.
 * Wo möglich wird ein Satz in eine schon bekannte Form gebracht; neue Wirkungen stehen in peakEffects.js.
 */
import { lower } from "./popularText.js";

const clean = raw => raw.trim().replace(/\.$/, "");
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, x: "X" };
const numOf = word => (/^\d+$/.test(word) ? Number(word) : NUM[word] ?? null);
const COUNTER = "(?:[+-]\\d/[+-]\\d|[a-z]+(?: strike)?)";
/** Verben, mit denen ein zweiter Teilsatz beginnen darf („you lose 1 life and create a 1/1 blue and black …“). */
const VERB = "(?:you (?:gain|lose|draw|create|may)|create|draw|put|gain|lose|return|destroy|exile|untap|tap|sacrifice|discard|mill|search|scry|surveil|proliferate|add|attach|goad|each (?:opponent|player)|it (?:gains|deals|fights)|that (?:player|creature)|~ (?:deals|gets|gains))";

const WHO = {
  you: { k: "you" }, "each opponent": { k: "eachOpp" }, "your opponents": { k: "eachOpp" }, "each player": { k: "each" }, players: { k: "each" }, "that player": null, "target player": "player", "target opponent": "opponent"
};
/** Spieler am Satzanfang → `who`; legt das Ziel an, wenn nötig. */
function whoOf(text, specs, h) {
  if (/^target /.test(text)) {
    specs.push({ kind: text.slice(7) });
    return { k: "target", t: specs.length - 1 };
  }
  if (text !== "that player") return WHO[text] ?? null;
  const last = specs.length - 1;
  if (last >= 0 && ["player", "opponent"].includes(specs[last].kind)) return { k: "target", t: last };
  return specs.length === 0 && h.pronoun() ? { k: "subject" } : null;
}

/** Karten im Friedhof: „creature and planeswalker cards with mana value X or less“, „creature cards of the chosen type“. */
function pileFilter(text, h) {
  let rest = text.trim();
  const more = {};
  let m;
  if ((m = rest.match(/^(.+?) of the chosen type$/))) [rest, more.chosenType] = [m[1], true];
  if ((m = rest.match(/^(.+?) with (?:different names)$/))) [rest, more.distinct] = [m[1], true];
  if ((m = rest.match(/^(.+?) with (?:total )?mana value x or less$/))) [rest, more.mvX] = [m[1], true];
  const words = rest.replace(/ cards?$/, "");
  if (words === rest) return null;
  const types = words.split(/,? (?:and\/or|and|or) |, /);
  if (types.every(word => /^(?:creature|artifact|enchantment|land|planeswalker|instant|sorcery|battle)$/.test(word))) return { filter: { anyTypes: types }, ...more };
  if (words === "permanent") return { filter: { permanent: true }, ...more };
  const filter = h.parseCardFilter?.(`${words} card`) ?? null;
  return filter ? { filter, ...more } : null;
}

export function peakCondition(raw) {
  const t = String(raw).toLowerCase().trim();
  const peak = (what, more = {}) => ({ kind: "peak", what, ...more });
  let m;
  if ((m = t.match(/^you have (\d+) or more life$/))) return peak("life", { n: Number(m[1]) });
  if (/^(?:it|that creature)'s not a token$|^(?:it|that creature) (?:isn't|wasn't) a token$/.test(t)) return peak("notToken");
  if ((m = t.match(/^(?:~|it) has fewer than (\w+) ([+-]1\/[+-]1|[a-z]+) counters on it$/)) && numOf(m[1])) return peak("fewerCounters", { n: numOf(m[1]), counter: m[2] });
  if (/^you've drawn more than one card this turn$/.test(t)) return peak("drawnMore", { n: 1 });
  if (/^that player has no cards in hand$/.test(t)) return peak("theirHandEmpty");
  if (/^its toughness was less than 1$/.test(t)) return peak("toughnessBelow", { n: 1 });
  if (/^(?:the discarded card wasn't|it wasn't) a land card$/.test(t)) return { kind: "discardedType", type: "land", non: true };
  return null;
}

/** Mengen: „1 plus …“, „… minus one“, Friedhöfe der Gegner, in diesem Zug erzeugte Spielsteine. */
export function peakQuantity(t, parseSpec, again) {
  let m;
  if ((m = t.match(/^(\d+|one|two|three) plus (.+)$/))) {
    const inner = again(m[2]);
    return inner && { kind: "peak", what: "sum", parts: [inner], plus: numOf(m[1]) };
  }
  if ((m = t.match(/^(.+) (plus|minus) (one|two|three|\d+)$/))) {
    const inner = again(m[1]);
    return inner && { kind: "peak", what: "sum", parts: [inner], plus: numOf(m[3]) * (m[2] === "minus" ? -1 : 1) };
  }
  if ((m = t.match(/^the number of (.+? you control) and (?:each )?(.+? in your graveyard)$/))) {
    const parts = [again(`the number of ${m[1]}`), again(`the number of ${m[2]}`) ?? again(`the number of ${m[2].replace(/ card /, " cards ")}`)];
    return parts.every(Boolean) ? { kind: "peak", what: "sum", parts, plus: 0 } : null;
  }
  if (/^the number of card types among cards in your opponents' graveyards$/.test(t)) return { kind: "peak", what: "oppGraveTypes" };
  if (/^the number of tokens you created this turn$/.test(t)) return { kind: "peak", what: "tokensMade" };
  if ((m = t.match(/^the number of (untapped |tapped )?(creatures|artifacts|lands|permanents) (?:target opponent|defending player|they|that player) controls?$/))) return { kind: "peak", what: "theirs", type: m[2].slice(0, -1), ...(m[1] ? { tapped: m[1] === "tapped " } : {}) };
  if ((m = t.match(/^the number of (white|blue|black|red|green) (creature |artifact |instant |sorcery )?cards? in your graveyard$/))) return { kind: "peak", what: "graveColor", color: { white: "W", blue: "U", black: "B", red: "R", green: "G" }[m[1]], ...(m[2] ? { type: m[2].trim() } : {}) };
  if (/^the amount of noncombat damage dealt to your opponents this turn$/.test(t)) return null;
  return null;
}

/** Ganze Zeilen; `true` (erledigt), neue Zeile(n) oder `null`. */
export function peakEarly(line, result, h) {
  const s = lower(line);
  let m;
  if ((m = s.match(/^(players|your opponents|you) can't gain life$/))) {
    result.noGain = { players: "any", "your opponents": "opp", you: "you" }[m[1]];
    return true;
  }
  if (/^players have no maximum hand size$/.test(s)) return (result.noHandLimitAll = true);
  // „Skeletons you control and other Zombies you control get +1/+1 and have deathtouch“: zwei Gruppen, eine Wirkung
  if ((m = line.trim().match(/^((?:other )?[a-z]+(?: creatures)? you control) and ((?:other )?[a-z]+(?: creatures)? you control) ((?:get|have|gain) .+)$/i)) && !/"/.test(line)) {
    const word = text => text.toLowerCase().replace(/^other | creatures|(?: you control)$/g, "").replace(/ you control$/, "").trim();
    if ([m[1], m[2]].every(text => h.isSubtype(h.singular(word(text))))) return [`${m[1]} ${m[3]}`, `${m[2][0].toUpperCase()}${m[2].slice(1)} ${m[3]}`];
  }
  return null;
}

export function peakSentence(raw, specs, h) {
  const s = lower(raw);
  const text = clean(raw);
  const mark = specs.length;
  const fail = () => {
    specs.length = mark;
    return null;
  };
  const again = (next, keep = false) => {
    const found = h.sentence(next[0].toUpperCase() + next.slice(1), specs);
    return found ?? (keep ? null : fail());
  };
  let m;

  // ---------- Spieler ----------
  if ((m = s.match(/^(you|each opponent|each player|that player|target player|target opponent) (?:gets?|receives?) (\w+) poison counters?$/)) || (m = s.match(/^()get (an?|one|two|three) poison counters?$/))) {
    const who = m[1] ? whoOf(m[1], specs, h) : { k: "you" };
    return who && numOf(m[2]) ? [{ type: "poison", who, n: numOf(m[2]) }] : fail();
  }
  if ((m = s.match(/^(players|your opponents|each opponent|target player|target opponent|that player|damage can't be prevented this turn and players) can't gain life this turn$/)) && WHO[m[1]] !== undefined) {
    const who = whoOf(m[1], specs, h);
    return who ? [{ type: "noGainTurn", who }] : fail();
  }
  if ((m = s.match(/^(each opponent|each player|you|target player|target opponent|that player) (mills?|loses?|gains?) (?:twice|two times) x (cards|life)$/))) {
    const effects = again(`${m[1]} ${m[2]} X ${m[3]}`);
    return effects?.length === 1 && effects[0].n === "X" ? [{ ...effects[0], xRef: { kind: "popX", times: 2 } }] : fail();
  }
  if ((m = s.match(/^((?:that player|each player|you|target player) draws?) (\w+) additional cards?$/))) return again(`${m[1]} ${m[2]} cards`);

  // ---------- Gruppen ----------
  if ((m = s.match(/^regenerate (?:each|all) (.+)$/))) {
    const spec = h.groupSpec(m[1]);
    return spec && ["creature", "myCreature"].includes(spec.kind) && !spec.optional ? [{ type: "regenAll", spec: spec.kind === "myCreature" ? { ...spec, kind: "creature", ctrl: "you" } : spec }] : null;
  }
  if ((m = s.match(/^creatures that aren't of the chosen type get ([+-]\d+)\/([+-]\d+) until end of turn$/))) return [{ type: "pumpKinds", p: Number(m[1]), th: Number(m[2]), not: true }];
  if ((m = s.match(new RegExp(`^put (an?|one|two|three) (${COUNTER}) counters? on each of (?:them|those (?:creatures|permanents|tokens))$`)))) return [{ type: "eachCounters", n: numOf(m[1]), kind: m[2] }];

  // ---------- Marken: „put a +1/+1 counter, a reach counter, and a deathtouch counter on target creature“ ----------
  if ((m = s.match(new RegExp(`^put ((?:an?|one|two|three) ${COUNTER} counters?(?:(?:,? and |, )(?:an?|one|two|three) ${COUNTER} counters?)+) on (.+)$`)))) {
    const parts = m[1].trim().split(/,? and |, /).filter(Boolean);
    const out = [];
    for (const [index, part] of parts.entries()) {
      const effects = h.sentence(`Put ${part} on ${m[2]}`, specs);
      if (!effects || effects.length !== 1 || effects[0].type !== "counters") return fail();
      // alle Marken liegen auf demselben Ziel
      out.push(index > 0 && out[0].t !== undefined ? { type: "counters", n: effects[0].n, kind: effects[0].kind, t: out[0].t } : effects[0]);
    }
    if (out[0].t !== undefined) specs.length = Math.max(mark, out[0].t + 1);
    return out;
  }

  // ---------- Mehrere Ziele in einem Satz ----------
  if ((m = s.match(/^(destroy|exile|tap|untap) ((?:up to one )?target .+?),? and ((?:up to one )?target .+)$/)) && !/\btarget\b.*\btarget\b.*\btarget\b/.test(s)) {
    const first = h.sentence(`${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}`, specs);
    const middle = specs.length;
    const second = first && h.sentence(`${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[3]}`, specs);
    return second && middle === mark + 1 && specs.length === mark + 2 ? [...first, ...second] : fail();
  }

  // ---------- Friedhof ----------
  if ((m = s.match(/^return all (.+?) from your graveyard to (the battlefield|your hand)( tapped)?$/))) {
    const found = pileFilter(m[1], h);
    return found && !found.distinct ? [{ type: "pileBack", ...found, to: m[2] === "your hand" ? "hand" : "battlefield", all: true, ...(m[3] ? { tapped: true } : {}) }] : null;
  }
  if ((m = s.match(/^return any number of (.+?) from your graveyard to (the battlefield|your hand)( tapped)?$/)) && !/target/.test(m[1])) {
    const found = pileFilter(m[1], h);
    return found ? [{ type: "pileBack", ...found, to: m[2] === "your hand" ? "hand" : "battlefield", ...(m[3] ? { tapped: true } : {}) }] : null;
  }
  if ((m = s.match(/^return (up to (?:one|two|three)|any number of) (?:target )?(.+?) with total mana value (\d+|x) or less from your graveyard to the battlefield( tapped)?$/))) {
    const found = pileFilter(m[2], h);
    return found ? [{ type: "pileBack", ...found, to: "battlefield", sum: m[3] === "x" ? "X" : Number(m[3]), ...(m[1].startsWith("up to") ? { max: numOf(m[1].slice(6)) } : {}), ...(m[4] ? { tapped: true } : {}) }] : null;
  }
  if (/^shuffle ~ and your graveyard into (?:their owner's|your) library$/.test(s)) return [{ type: "tuckZones", zones: ["graveyard"] }, { type: "selfShuffle" }];
  if ((m = s.match(/^(?:you may )?put (?:it|~) into (?:its owner's|your) library (second|third|fourth|fifth|seventh) from the top$/))) return [{ type: "selfDeep", n: { second: 2, third: 3, fourth: 4, fifth: 5, seventh: 7 }[m[1]], ...(/^you may/.test(s) ? { may: true } : {}) }];

  // ---------- Spielsteine ----------
  // Der Eigenname eines Spielsteins ist nur Zierde, wenn er den Typ enthält: „a 0/1 red Kobold creature token named Kobolds of ~“
  if ((m = text.match(/^((?:you )?create .+? tokens?(?: with [^"]+?)?) named [^"]+$/i)) && /\d\/\d/.test(m[1])) return again(m[1]);

  // ---------- Zwei Teilsätze mit „and“ dazwischen, das nicht zu einer Aufzählung gehört ----------
  if (!/"|^(?:if|when|whenever|choose|for each|you may|search|look|reveal|until) /i.test(text) && !/, where x is /i.test(text)) {
    for (const found of text.matchAll(new RegExp(`,? and (?:then )?(?=${VERB}\\b)`, "gi"))) {
      const [left, right] = [text.slice(0, found.index), text.slice(found.index + found[0].length)];
      // „target player draws two cards and loses 2 life“ bleibt bei den eigenen Regeln: hier nur Verben in deiner Sicht
      if (/^(?:each|that|target|its) /i.test(left) && !/^(?:you|each|~|that|it) /i.test(right)) continue;
      const first = h.sentence(left[0].toUpperCase() + left.slice(1), specs);
      // „that creature“ wäre bei mehreren Zielen mehrdeutig
      if (first && /^(?:it|that creature)\b/i.test(right) && specs.length > mark + 1) return fail();
      if (first && specs.length > mark && /\bon each of (?:them|those)\b/i.test(right)) return fail();
      if (first && mark > 0 && /^(?:it|that creature)\b/i.test(right)) return fail();
      const second = first && h.sentence(right[0].toUpperCase() + right.slice(1), specs);
      if (second) return [...first, ...second];
      specs.length = mark;
    }
  }
  return null;
}

const flat = list => list.flatMap(effect => [effect, ...(Array.isArray(effect.effects) ? flat(effect.effects) : [])]);
const KEEPS_GROUP = new Set(["tapEach", "tapSet", "countersEach", "countersAll", "pumpAll", "control", "goad", "alter", "pileBack"]);
/**
 * „Put a stun counter on each of them“: bindet die Marken an das, worüber der Satz davor sprach.
 * `false`, wenn nicht erkennbar ist, wer gemeint ist; die Karte gilt dann als nicht verstanden.
 */
export function bindEach(before, whole) {
  const seen = flat(before);
  const walk = list => list.every(effect => {
    if (effect.type === "eachCounters") {
      const last = seen.filter(entry => entry.type !== "eachCounters").at(-1);
      if (!last) return false;
      if (typeof last.t === "number") {
        effect.ts = [];
        for (let i = seen.length - 1; i >= 0 && seen[i].type === last.type && typeof seen[i].t === "number"; i -= 1) effect.ts.unshift(seen[i].t);
      } else if (["token", "copyOf", "tokenX"].includes(last.type)) effect.made = true;
      else if (KEEPS_GROUP.has(last.type)) {
        if (last.type === "pumpAll") last.group = true;
      } else return false;
    }
    // „each player … they control“: jeder zählt das Eigene
    if (effect.type === "damage" && ["each", "eachOpp"].includes(effect.to?.k) && effect.xRef?.what === "theirs") {
      const { to, xRef, ...hit } = effect;
      for (const key of Object.keys(effect)) delete effect[key];
      Object.assign(effect, { type: "asEach", who: to, effects: [{ ...hit, to: { k: "you" }, xRef: { ...xRef, own: true } }] });
    }
    if (Array.isArray(effect.effects) && effect.type !== "asEach" && !walk(effect.effects)) return false;
    seen.push(effect);
    return true;
  });
  return walk(whole);
}

export function describePeak(effect) {
  switch (effect.type) {
    case "poison": return `${effect.n} Giftmarke${effect.n === 1 ? "" : "n"}.`;
    case "noGainTurn": return "In diesem Zug ist kein Lebensgewinn möglich.";
    case "regenAll": return "Regeneriert alle passenden Kreaturen.";
    case "pumpKinds": return `Kreaturen anderer Typen erhalten ${effect.p}/${effect.th} bis zum Zugende.`;
    case "eachCounters": return `Lege ${effect.n} ${effect.kind}-Marke(n) auf jede davon.`;
    case "pileBack": return `Hole ${effect.all ? "alle passenden" : "passende"} Karten aus deinem Friedhof ${effect.to === "hand" ? "auf die Hand" : "aufs Schlachtfeld"} zurück.`;
    case "selfShuffle": return "Mische diese Karte in die Bibliothek.";
    case "selfDeep": return `Lege diese Karte an die ${effect.n}. Stelle der Bibliothek.`;
    default: return null;
  }
}
