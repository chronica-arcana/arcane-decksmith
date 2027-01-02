/**
 * Kartenpaket 11: Lücken unter den 5.000 meistgespielten Karten. Letzte Station nach gemText.js.
 * Wo möglich wird ein Satz in eine schon bekannte Form gebracht; neue Wirkungen stehen in peakEffects.js.
 */
import { lower } from "./popularText.js";
import { describeRare, rareCondition, rareLine, rareQuantity, rareSentence, rareTrigger } from "./rareText.js";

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

/** „You may cast that card for as long as it remains exiled, and mana of any type can be spent to cast that spell“. */
function playSentence(s) {
  let rest = s;
  const out = { type: "peakPlay" };
  const swap = (pattern, set) => {
    const cut = rest.replace(pattern, "");
    if (cut !== rest) Object.assign(out, set);
    rest = cut;
  };
  swap(/,? and (?:you may spend mana as though it were mana of any (?:color|type)|mana of any type can be spent) to cast (?:that spell|it|them|those spells|spells this way)$/, { any: true });
  swap(/,? for as long as (?:it|they|that card|those cards) remains? exiled$/, { until: "forever" });
  swap(/^for as long as (?:it|they|that card|those cards) remains? exiled, /, { until: "forever" });
  swap(/ until the end of your next turn$|^until the end of your next turn, /, { until: "next" });
  swap(/ until your next end step$|^until your next end step, /, { until: "endstep" });
  swap(/^until end of turn, | (?:until end of turn|this turn)$/, { until: "eot" });
  const m = rest.match(/^you may (play|cast) (?:that card|those cards|it|them|cards exiled this way|the exiled cards?)$/);
  if (!m || !out.until) return null;
  return [{ ...out, ...(m[1] === "cast" ? { castOnly: true } : {}) }];
}

/** „card you've drawn this turn“ → „cards you've drawn this turn“ */
const plural = phrase => phrase.replace(/^(\S*(?:card|creature|artifact|land|permanent|counter|opponent))\b/, "$1s");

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

const h_keyword = word => /^(?:decayed|flying|trample|haste|menace|deathtouch|lifelink|vigilance|undying|persist)$/.test(word);
export function peakCondition(raw) {
  const t = String(raw).toLowerCase().trim();
  const peak = (what, more = {}) => ({ kind: "peak", what, ...more });
  let m;
  if ((m = t.match(/^you have (\d+) or more life$/))) return peak("life", { n: Number(m[1]) });
  if (/^(?:it|that creature)'s not a token$|^(?:it|that creature) (?:isn't|wasn't) a token$/.test(t)) return peak("notToken");
  if ((m = t.match(/^(?:~|it) has fewer than (\w+) ([+-]1\/[+-]1|[a-z]+) counters on it$/)) && numOf(m[1])) return peak("fewerCounters", { n: numOf(m[1]), counter: m[2] });
  if (/^you've drawn more than one card this turn$/.test(t)) return peak("drawnMore", { n: 1 });
  if (/^that player has no cards in hand$/.test(t)) return peak("theirHandEmpty");
  if ((m = t.match(/^there are (\w+) or more cards in your graveyard$/)) && numOf(m[1])) return peak("yardSize", { n: numOf(m[1]) });
  if (/^~ attacked this turn$/.test(t)) return { kind: "selfAttacked" };
  if (/^you control a creature with the greatest power among creatures on the battlefield$/.test(t)) return peak("greatest");
  if (/^(?:it|he|she) was cast$/.test(t)) return { kind: "wasCast" };
  if (/^(?:it's not their turn|it isn't their turn|it isn't that player's turn|it's not that player's turn)$/.test(t)) return peak("notTheirTurn");
  if (/^you gained and lost life this turn$/.test(t)) return peak("gainedAndLost");
  if (/^you didn't lose life this turn$/.test(t)) return peak("lostNone");
  if (/^you (?:lost life|'ve lost life) this turn$/.test(t)) return peak("lostSome");
  if (/^you controlled that (?:permanent|creature)$/.test(t)) return peak("controlledIt");
  if (/^~ entered this turn$/.test(t)) return peak("freshSelf");
  if (/^(?:it|that creature) wasn't cast$/.test(t)) return peak("notCast");
  if (/^an opponent is the monarch$/.test(t)) return peak("oppMonarch");
  if ((m = t.match(/^(?:it|that creature) had an? ([+-]1\/[+-]1 |[a-z]+ )?counter on it$/))) return peak("hadCounter", { counter: m[1]?.trim() ?? null });
  if ((m = t.match(/^(?:it|that creature) didn't have ([a-z ]+)$/)) && h_keyword(m[1])) return peak("hadNoKeyword", { word: m[1] });
  if (/^its toughness was less than 1$/.test(t)) return peak("toughnessBelow", { n: 1 });
  if (/^(?:the discarded card wasn't|it wasn't) a land card$/.test(t)) return { kind: "discardedType", type: "land", non: true };
  return rareCondition(t);
}

/** Mengen: „1 plus …“, „… minus one“, Friedhöfe der Gegner, in diesem Zug erzeugte Spielsteine. */
export function peakQuantity(t, parseSpec, again) {
  let m;
  if ((m = t.match(/^(\d+|one|two|three) plus (.+)$/))) {
    const inner = again(m[2]);
    return inner && { kind: "peak", what: "sum", parts: [inner], plus: numOf(m[1]) };
  }
  if ((m = t.match(/^the number of (other )?attacking ([a-z]+)s$/)) && (m[2] === "creature" || parseSpec(`target ${m[2]}`)?.subtypes)) return { kind: "count", spec: { kind: "creature", attacking: true, ...(m[1] ? { another: true } : {}), ...(m[2] === "creature" ? {} : { subtypes: [m[2]] }) }, who: "any" };
  if (/^the number of nontoken creatures that died this turn$/.test(t)) return { kind: "diedThisTurn", nontoken: true };
  if ((m = t.match(/^the number of colors among (other )?(.+?) you control$/))) {
    const spec = parseSpec(`target ${m[2].replace(/s$/, "")}`);
    return spec && !spec.ctrl ? { kind: "peak", what: "colorsOf", spec: { ...spec, ctrl: "you" }, ...(m[1] ? { other: true } : {}) } : null;
  }
  if ((m = t.match(/^the number of (other )?([a-z]+s(?:, [a-z]+s)*,? and [a-z]+s) you control$/))) {
    const words = m[2].split(/,? and |, /).map(word => word.replace(/s$/, ""));
    const spec = parseSpec(`target ${words[0]}`);
    if (!spec?.subtypes || words.some(word => !parseSpec(`target ${word}`)?.subtypes)) return null;
    return { kind: "count", spec: { kind: "permanent", subtypes: words, ...(m[1] ? { another: true } : {}) }, who: "you" };
  }
  if (/^the (?:greatest )?mana value (?:of a commander you own on the battlefield or in the command zone|among your commanders)$/.test(t)) return { kind: "peak", what: "commanderMv" };
  if ((m = t.match(/^the number of (?:creature|land|nonland) cards (?:put into (?:your|a|their) graveyards? this way|milled this way)$/))) return { kind: "peak", what: "milledOf", type: t.match(/of (\w+) cards/)[1] };
  if ((m = t.match(/^(the number of .+) plus (the number of .+)$/))) {
    const parts = [again(m[1]), again(m[2])];
    return parts.every(Boolean) ? { kind: "peak", what: "sum", parts, plus: 0 } : null;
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
  return rareQuantity(t, parseSpec);
}

const MANA = { white: "W", blue: "U", black: "B", red: "R", green: "G", colorless: "C" };
const NUMBER = { twenty: 20, ten: 10, seven: 7, five: 5, three: 3, two: 2 };

/** Auslöser, die keine frühere Station kennt. */
export function peakTrigger(condition, h) {
  let m;
  const scope = owner => ({ owner, another: false });
  const again = text => h.triggerEvent("Whenever", text);
  if (/^the beginning of each opponent's draw step$/.test(condition)) return { event: "drawStep", scope: { owner: "opp", another: false } };
  if (/^you cast a spell during combat$/.test(condition)) return { ...again("you cast a spell"), needs: { kind: "peak", what: "inCombat" } };
  if ((m = condition.match(/^(.+ dies|.+ is put into a graveyard from the battlefield|one or more .*cards (?:are put into your graveyard from anywhere|leave your graveyard)) during your turn$/))) {
    const found = again(m[1]);
    if (!found || found.needs || found.cond) return null;
    return { ...found, [found.event.startsWith("w:") ? "cond" : "needs"]: { kind: "yourTurn" } };
  }
  if ((m = condition.match(/^an? ([+-]1\/[+-]1) counter is put on (a|another) creature( you control)?$/))) return { event: "countersPut", counterKind: m[1], each: true, scope: { owner: m[3] ? "you" : "any", another: m[2] === "another", creatureType: "creature" } };
  if ((m = condition.match(/^one or more ([+-]1\/[+-]1) counters are put on another non-([a-z]+) creature you control$/)) && h.isSubtype(m[2])) return { event: "countersPut", counterKind: m[1], scope: { owner: "you", another: true, spec: { kind: "creature", nonSubtypes: [m[2]] } } };
  if ((m = condition.match(/^one or more ([a-z]+) or ([a-z]+) creatures you control deal combat damage to a player$/)) && h.isSubtype(m[1]) && h.isSubtype(m[2])) return again(`one or more ${m[1]}s or ${m[2]}s you control deal combat damage to a player`);
  if ((m = condition.match(/^(a|another) creature you control that's enchanted or equipped attacks$/))) return { event: "creatureAttacks", scope: { owner: "you", another: m[1] === "another", spec: { kind: "creature", peak: { gear: true } } } };
  if ((m = condition.match(/^(an opponent|a player) commits a crime$/))) return { event: "w:crime", who: m[1] === "an opponent" ? "opp" : "any" };
  if ((m = condition.match(/^a player attacks with (\w+) or more creatures$/)) && numOf(m[1])) return { event: "youAttack", minAttackers: numOf(m[1]), scope: scope("any") };
  if ((m = condition.match(/^(.+?) is exiled from the battlefield$/))) return again(`${m[1]} is put into exile from the battlefield`);
  if ((m = condition.match(/^(one or more other|another|a) (creatures?|artifacts?|permanents?) you control leaves? the battlefield without dying$/))) {
    const found = again(`${m[1] === "a" ? "a" : "another"} ${h.singular(m[2])} you control leaves the battlefield`);
    return found?.event === "w:leaves" ? { ...found, notTo: "graveyard", ...(m[1].startsWith("one") ? { batch: true } : {}) } : null;
  }
  if ((m = condition.match(/^an opponent activates an ability of (?:an? )(.+?)( that isn't a mana ability)?$/))) {
    const types = m[1].split(/ or (?:an? )?/);
    return types.every(type => /^(?:creature|artifact|land|planeswalker|enchantment)$/.test(type)) ? { event: "w:ability", who: "opp", only: { types } } : null;
  }
  if (/^you create one or more creature tokens$/.test(condition)) return { event: "tokenCreated", batch: true, scope: scope("you"), only: { types: ["creature"] } };
  if (/^a goaded creature attacks$/.test(condition)) return { event: "w:attacks", sub: { spec: { kind: "creature" } }, only: { goaded: true } };
  return rareTrigger(condition, h);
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
  if ((m = s.match(/^you don't lose unspent (white|blue|black|red|green|colorless) mana as steps and phases end$/))) {
    result.keepMana = [...(result.keepMana ?? []), MANA[m[1]]];
    return true;
  }
  if ((m = s.match(/^your maximum hand size is (\w+)$/)) && NUMBER[m[1]]) {
    result.handMax = NUMBER[m[1]];
    return true;
  }
  if ((m = s.match(/^(each opponent's|your|each player's) maximum hand size is (reduced|increased) by (\w+)$/)) && NUMBER[m[3]]) {
    result.handShift = { who: { "each opponent's": "opp", your: "you", "each player's": "any" }[m[1]], n: NUMBER[m[3]] * (m[2] === "reduced" ? -1 : 1) };
    return true;
  }
  if ((m = s.match(/^all lands are (plains|islands|swamps|mountains|forests) in addition to their other types$/))) {
    result.shaping = [...(result.shaping ?? []), { scope: "all", spec: { kind: "land" }, shape: { keep: true, subtypes: [m[1] === "plains" ? "plains" : m[1].slice(0, -1)] } }];
    return true;
  }
  if ((m = s.match(/^lands you control are (plains|islands|swamps|mountains|forests) in addition to their other types$/))) {
    result.shaping = [...(result.shaping ?? []), { scope: "you", spec: { kind: "land" }, shape: { keep: true, subtypes: [m[1] === "plains" ? "plains" : m[1].slice(0, -1)] } }];
    return true;
  }
  if (/^if you control (two|three) or more other lands, ~ enters tapped$/.test(s)) return [`~ enters tapped unless you control ${/two/.test(s) ? "one" : "two"} or fewer other lands.`];
  if ((m = line.trim().match(/^((?:other |legendary |attacking |equipped |enchanted )?[a-z]+(?: creatures)? you control|(?:equipped|enchanted) creature) gets? \+x\/\+(x|0), where x is the number of ([a-z]+(?: [a-z]+)?) (you control|in your graveyard|in your hand)\.?$/i))) {
    const words = m[3].split(" ");
    const noun = [...words.slice(0, -1), h.singular(words.at(-1))].join(" ");
    return [`${m[1]} ${/creature$/i.test(m[1]) ? "gets" : "get"} +1/+${m[2].toLowerCase() === "x" ? 1 : 0} for each ${noun} ${m[4]}.`];
  }
  // „(Creature) spells you cast (with mana value 6 or greater) have cascade“
  if ((m = s.match(/^(the first )?(?:(.+?) )?spells? you cast(?: with mana value (\d+) or greater)?( from exile)?( each turn)? (?:have|has) cascade$/)) && Boolean(m[1]) === Boolean(m[5])) {
    const word = m[2];
    const types = word?.split(/ and | or /) ?? [];
    if (types.every(type => /^(?:creature|artifact|enchantment|instant|sorcery)$/.test(type))) {
      result.castCascade = [...(result.castCascade ?? []), { ...(types.length ? { types } : {}), ...(m[3] ? { min: Number(m[3]) } : {}), ...(m[4] ? { zone: "exile" } : {}), ...(m[1] ? { first: true } : {}) }];
      return true;
    }
  }
  if ((m = line.trim().match(/^double all damage ((?!that |creatures you control with).+?) would deal\.?$/i))) return [`If ${m[1].replace(/^sources you control of/, "a source you control of").replace(/^sources/, "a source")} would deal damage, it deals double that damage instead.`];
  if ((m = line.trim().match(/^~ enters tapped with (.+? counters? on it)\.?$/i))) return ["~ enters tapped.", `~ enters with ${m[1]}.`];
  if ((m = line.trim().match(/^(as long as [^,]+, )?~ and ([a-z ]+?) you control (have|get|gain) (.+)$/i)) && !/^other /i.test(m[2])) {
    const verb = { have: "has", get: "gets", gain: "gains" }[m[3].toLowerCase()];
    const start = m[1] ?? "";
    return [`${start}~ ${verb} ${m[4]}`, `${start}${start ? "other" : "Other"} ${m[2]} you control ${m[3]} ${m[4]}`];
  }
  if ((m = line.trim().match(/^~ has ([a-z ]+) as long as (it|~) (.+?)\.?$/i))) return [`As long as ~ ${m[3]}, ~ has ${m[1]}.`];
  if ((m = line.trim().match(/^~ gets \+1\/\+1 for each color among (.+?) you control\.?$/i)) && m[1] !== "permanents") return [`~ gets +X/+X, where X is the number of colors among ${m[1]} you control.`];
  if (/^creatures you control can't have -1\/-1 counters put on them$/.test(s)) return (result.noMinus = true);
  if (/^instant and sorcery spells you cast have storm$/.test(s)) return (result.castStorm = true);
  if (/^equipped creature gets \+3\/\+3 and has protection from each color that's not in your commander's color identity$/.test(s)) {
    result.statics = [...(result.statics ?? []), { scope: "host", permanents: true, p: 3, th: 3, grants: ["protection:notIdentity"] }];
    return true;
  }
  if ((m = line.trim().match(/^(if you would put one or more counters on a (?:permanent|creature or planeswalker you control)) or (player|on yourself), put (twice that many|that many plus one) of each of those kinds of counters on that permanent or player instead\.?$/i))) {
    result.playerCounters = [...(result.playerCounters ?? []), { by: "you", ...(m[2] === "on yourself" ? { to: "you" } : {}), ...(/twice/.test(m[3]) ? { mult: 2 } : { plus: 1 }) }];
    return [`${m[1]}, put ${m[3]} of each of those kinds of counters on that permanent instead.`];
  }
  if (/^if you would get one or more counters, you get that many plus one of each of those kinds of counters instead$/.test(s)) {
    result.playerCounters = [...(result.playerCounters ?? []), { to: "you", plus: 1 }];
    return true;
  }
  if ((m = s.match(/^((?:[a-z]+|colorless|instant and sorcery|artifact|creature|enchantment)) spells you cast( from your hand)?(?: with mana value (\d+) or greater)? have "?(cascade(?:, cascade)?)\.?"?$/))) {
    const typed = m[1].split(" and ");
    const rule = m[1] === "colorless" ? { colorless: true } : typed.every(word => ["instant", "sorcery", "artifact", "creature", "enchantment"].includes(word)) ? { types: typed } : h.isSubtype(m[1]) ? { subtype: m[1] } : null;
    if (!rule) return null;
    const entry = { ...rule, ...(m[3] ? { min: Number(m[3]) } : {}), ...(m[2] ? { zone: "hand" } : {}) };
    result.castCascade = [...(result.castCascade ?? []), entry, ...(m[4].includes(",") ? [entry] : [])];
    return true;
  }
  if (/^a deck can have (?:up to \w+|any number of) cards named ~$/.test(s)) return true; // Regel für den Deckbau
  if ((m = line.trim().match(/^[\d,]+ [A-Z][a-z]+ — (.+)$/))) return [m[1]]; // „10,000 Needles — …“
  if (/^you may spend mana as though it were mana of any (?:color|type)$/.test(s)) return (result.anyMana = "you");
  if (/^auras attached to permanents you control have (?:umbra|totem) armor$/.test(s)) return (result.umbraAll = true);
  if (/^players may spend mana as though it were mana of any color$/.test(s)) return (result.anyMana = "all");
  if (/^spells(?: and abilities)? can't be countered$/.test(s)) return (result.nothingCountered = /abilities/.test(s) ? "all" : "spells");
  if (/^enchanted player can't gain life$/.test(s)) return (result.noGain = "enchanted");
  if ((m = line.trim().match(/^((?:equipped|enchanted) creature|~) gets? \+x\/\+(x|0), where x is the number of ([a-z]+) counters on ~\.?$/i))) return [`${m[1]} gets +1/+${m[2].toLowerCase() === "x" ? 1 : 0} for each ${m[3]} counter on ~.`];
  if ((m = line.trim().match(/^~ and enchanted creature each get (\+\d\/\+\d) for each (.+?) you control and (\+\d\/\+\d) for each (.+?) you control\.?$/i))) return ["~", "Enchanted creature"].flatMap(who => [`${who} gets ${m[1]} for each ${m[2]} you control.`, `${who} gets ${m[3]} for each ${m[4]} you control.`]);
  if ((m = s.match(/^when (?:~|it) has (\w+) or more ([a-z]+) counters on it, (.+)$/)) && numOf(m[1])) {
    const inner = h.parseEffectText(m[3].replace(/\b(sacrifice|exile|untap|tap) it\b/, "$1 ~"));
    if (inner.unparsed.length || inner.specs.length) return null;
    result.reaches = [...(result.reaches ?? []), { counter: m[2], n: numOf(m[1]), effects: inner.effects }];
    return true;
  }
  if ((m = s.match(/^when you control (\w+) or more ([a-z]+), sacrifice ~$/)) && numOf(m[1]) && h.isSubtype(h.singular(m[2]))) {
    result.reaches = [...(result.reaches ?? []), { subtype: h.singular(m[2]), n: numOf(m[1]), effects: [{ type: "sacrificeSelf" }] }];
    return true;
  }
  if ((m = line.trim().match(/^when ~ enters (?:and when|or) you sacrifice (?:it|~), (.+)$/i))) return [`When ~ enters, ${m[1]}`, `When you sacrifice ~, ${m[1]}`];
  if (/^you can't lose the game and your opponents can't win the game$/.test(s)) return (result.cantLose = true);
  if ((m = s.match(/^you may (?:cast (.+) spells without paying their mana costs|pay \{0\} rather than pay the mana cost for (.+) spells you cast)$/))) {
    const words = (m[1] ?? m[2]).replace(/ creature$/, "").split(/ and | or /);
    if (words.every(word => /^(?:creature|artifact|enchantment|instant|sorcery)$/.test(word) || h.isSubtype(word))) {
      result.freeHand = { words };
      return true;
    }
  }
  if ((m = s.match(/^creatures your opponents control have base toughness (\d+)$/))) {
    result.shaping = [...(result.shaping ?? []), { scope: "opp", spec: { kind: "creature" }, shape: { thOnly: Number(m[1]) } }];
    return true;
  }
  // „Creatures you control also get +1/+0 … as long as you control six or more creatures“
  if ((m = line.trim().match(/^((?:other )?creatures you control) (?:also )?((?:get|have) [^."]+) (as long as [^."]+?)\.?$/i))) return [`${m[3][0].toUpperCase()}${m[3].slice(1)}, ${m[1].toLowerCase()} ${m[2]}.`];
  // „As long as …, ~ gets +2/+2 and other creatures you control get +2/+2 and have trample“
  if ((m = line.trim().match(/^(as long as .+?), (~ (?:gets|has) .+?) and (other creatures you control (?:get|have) .+)$/i))) return [`${m[1]}, ${m[2]}.`, `${m[1]}, ${m[3]}`];
  // „Each land and Ally you control has „…““
  if ((m = line.trim().match(/^each ([a-z]+) and ([a-z]+) you control has (".+")\.?$/i))) return [m[1], m[2]].map(word => `${word[0].toUpperCase()}${word.slice(1).replace(/y$/, "ie")}s you control have ${m[3]}`);
  // „… lose flying and can't have or gain flying“: das Verlieren gilt ohnehin nach allen Zuweisungen
  if ((m = line.trim().match(/^(creatures your opponents control lose ([a-z ]+?)) and can't have or gain \2\.?$/i))) return [`${m[1]}.`];
  if ((m = line.match(/^(.*?)Sacrifice an? ([A-Z][a-z]+) and an? ([A-Z][a-z]+): (.+)$/)) && !/"/.test(m[1])) return [`${m[1]}Sacrifice a ${m[2]}, Sacrifice a ${m[3]}: ${m[4]}`];
  if ((m = s.match(/^each other ([a-z]+) you control enters with an additional ([+-]1\/[+-]1) counter on it for each (.+) you already control$/)) && h.singular(m[3]) === m[1]) return [`Each other ${m[1]} you control enters with a number of additional ${m[2]} counters on it equal to the number of ${m[1]}s you control.`];
  // „Skeletons you control and other Zombies you control get +1/+1 and have deathtouch“: zwei Gruppen, eine Wirkung
  if ((m = line.trim().match(/^((?:other )?[a-z]+(?: creatures)? you control) and ((?:other )?[a-z]+(?: creatures)? you control) ((?:get|have|gain) .+)$/i)) && !/"/.test(line)) {
    const word = text => text.toLowerCase().replace(/^other | creatures|(?: you control)$/g, "").replace(/ you control$/, "").trim();
    if ([m[1], m[2]].every(text => h.isSubtype(h.singular(word(text))))) return [`${m[1]} ${m[3]}`, `${m[2][0].toUpperCase()}${m[2].slice(1)} ${m[3]}`];
  }
  return rareLine(line, result, h);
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
  if ((m = s.match(/^(you|each opponent|each player|that player|target player|target opponent) gets? (\w+) experience counters?$/)) || (m = s.match(/^()get (an|one|two|three) experience counters?$/))) {
    const who = m[1] ? whoOf(m[1], specs, h) : { k: "you" };
    return who && numOf(m[2]) ? [{ type: "poison", kind: "experience", who, n: numOf(m[2]) }] : fail();
  }
  if ((m = text.match(/^you ((?:return|create|destroy|exile|put|untap|tap) .+)$/i))) return again(m[1]);
  if ((m = text.match(/^each player who controls an? (\w+)(?: or an? (\w+)| or (\w+))? (creates .+)$/i))) {
    const types = [m[1], m[2] ?? m[3]].filter(Boolean).map(word => word.toLowerCase());
    const inner = types.every(type => ["artifact", "creature", "enchantment", "planeswalker", "land"].includes(type)) && h.sentence(`Create${m[4].slice(7)}`, specs);
    return inner && specs.length === mark ? [{ type: "eachWho", types, effects: inner }] : fail();
  }
  if ((m = text.match(/^if you (win|lose) the flip, (.+)$/i))) {
    const inner = h.sentence(m[2], specs);
    return inner ? [{ type: "ifCond", cond: { kind: "peak", what: "coin", won: m[1].toLowerCase() === "win" }, effects: inner }] : fail();
  }
  if ((m = text.match(/^(.+?) unless there are (\w+) or more cards in your graveyard$/i)) && numOf(m[2].toLowerCase())) {
    const inner = h.sentence(m[1].replace(/^then /i, ""), specs);
    return inner ? [{ type: "ifCond", cond: { kind: "not", cond: { kind: "peak", what: "yardSize", n: numOf(m[2].toLowerCase()) } }, effects: inner }] : fail();
  }
  if ((m = s.match(/^exchange (your|target opponent's|target player's) life total with ~'s toughness$/))) {
    const who = m[1] === "your" ? { k: "you" } : whoOf(m[1].replace(/'s$/, ""), specs, h);
    return who ? [{ type: "swapLife", who }] : fail();
  }
  if ((m = s.match(/^put an? -0\/-1 counter on ~$/))) return [{ type: "counters", n: 1, kind: "-0/-1", self: true }];
  if ((m = text.match(/^(if there are no [a-z]+ counters on (?:~|it)), (sacrifice|exile) it$/i))) return again(`${m[1]}, ${m[2]} ~`);
  if (h.manaRider) {
    const rider = h.manaRider(text);
    if (rider) return [{ type: "manaRider", rider }];
  }
  if ((m = text.match(/^(target opponent|each opponent) gets (an emblem with .+)$/i))) {
    const made = h.emblem(`You get ${m[2]}`);
    const who = made && whoOf(m[1].toLowerCase(), specs, h);
    return who ? [{ ...made[0], who }] : fail();
  }
  // benannte Token mit eigenem Regeltext
  if ((m = text.match(/^create (an?|two|three) (tapped )?((?:colorless|white|blue|black|red|green|legendary|and|,| )*)(equipment )?artifact tokens? named ([A-Z][\w' ]+?) with "(.+)"(?: and (equip \{\d+\}))?$/i))) {
    const def = { name: m[5], typeLine: `Token Artifact${m[4] ? " — Equipment" : ""}`, oracleText: [m[6].replace(/\bthis (?:artifact|token|equipment)\b/gi, "~").replace(/'([^']*\{[^']*)'/g, '"$1"'), m[7] ? m[7][0].toUpperCase() + m[7].slice(1) : null].filter(Boolean).join("\n") };
    return h.understood(def) ? [{ type: "madeToken", n: numOf(m[1]), def, ...(m[2] ? { tapped: true } : {}) }] : fail();
  }
  if ((m = text.match(/^create ([A-Z][\w' ,-]+?), a (tapped )?legendary (?:(\d+)\/(\d+) )?((?:white|blue|black|red|green|colorless|and|,| )+)([A-Z][\w' ]+?) (artifact )?creature token(?: with (.+))?$/i))) {
    const own = m[8] ?? "";
    const quoted = own.match(/"(.+)"/)?.[1];
    const plain = own.replace(/,? ?(?:and )?"(.+)"/, "").split(/, and |, | and /).filter(Boolean);
    const sized = m[3] !== undefined ? [Number(m[3]), Number(m[4])] : /power and toughness are each equal/.test(quoted ?? "") ? [0, 0] : null;
    if (!sized) return fail();
    const short = m[1].split(",")[0];
    const words = plain.map(word => word[0].toUpperCase() + word.slice(1));
    const def = {
      name: m[1], power: sized[0], toughness: sized[1], legendary: true, artifact: Boolean(m[7]),
      typeLine: `Token Legendary ${m[7] ? "Artifact " : ""}Creature — ${m[6]}`,
      keywords: plain.map(word => word.toLowerCase()).filter(word => h.isKeyword(word)),
      oracleText: [words.join(", "), quoted?.split(short).join("~").replace(/\bthis (?:creature|token)\b/gi, "~")].filter(Boolean).join("\n")
    };
    return h.understood(def) ? [{ type: "madeToken", n: 1, def, ...(m[2] ? { tapped: true } : {}) }] : fail();
  }
  if ((m = s.match(/^create (an?|two|three|that many) (tapped )?(junk|mutagen) tokens?$/))) return m[1] === "that many" ? fail() : [{ type: "namedToken", n: numOf(m[1]), name: m[3][0].toUpperCase() + m[3].slice(1), ...(m[2] ? { tapped: true } : {}) }];
  // „… at the beginning of the next end step“ am Satzende
  if ((m = s.match(/^return (?:it|that card) to (?:its owner's (hand)|the battlefield under (its owner's|your) control)(?: with an additional \+1\/\+1 counter on it)?( at the beginning of the next end step)?$/)) && specs.length === 0 && h.pronoun()?.died) {
    const back = { type: "deadBack", to: m[1] ? "hand" : "battlefield", ...(m[2] === "your" ? { mine: true } : {}), ...(/additional/.test(s) ? { counters: 1 } : {}) };
    return m[3] ? [{ type: "later", at: "end", effects: [back] }] : [back];
  }
  if ((m = text.match(/^(return ~ to .+) at the beginning of the next end step$/i))) {
    const effects = h.sentence(m[1], specs);
    return effects && specs.length === mark ? [{ type: "later", at: "end", effects }] : fail();
  }
  if ((m = s.match(/^you may pay x life, where x is (.+)$/))) {
    const q = m[1] === "its power" ? { kind: "stat", ref: "it", stat: "power" } : m[1] === "~'s power" ? { kind: "stat", ref: "self", stat: "power" } : h.parseQuantity(m[1], phrase => h.parseTargetSpec(phrase));
    return q ? [{ type: "payLifeX", q }] : fail();
  }
  if ((m = s.match(/^exile all (.+?) cards from (target player's|target opponent's|that player's) graveyard$/))) {
    const filter = pileFilter(`${m[1]} cards`, h);
    const who = filter && whoOf(m[2].replace(/'s$/, ""), specs, h);
    return who && Object.keys(filter).length === 1 ? [{ type: "graveExile", who, filter: filter.filter }] : fail();
  }
  if ((m = s.match(/^return all (.+?) cards from all graveyards to the battlefield under their owners' control$/))) {
    const filter = pileFilter(`${m[1]} cards`, h);
    return filter && Object.keys(filter).length === 1 ? [{ type: "graveRise", filter: filter.filter }] : fail();
  }
  if (/^exile all opponents' graveyards$/.test(s)) return again("Exile each opponent's graveyard");
  if ((m = text.match(/^(.+?) gains your choice of ([a-z ]+) or ([a-z ]+) until end of turn$/i))) {
    const first = h.sentence(`${m[1]} gains ${m[2]} until end of turn`, specs);
    const used = specs.length;
    const second = first && h.sentence(`${m[1]} gains ${m[3]} until end of turn`, specs);
    if (!second || first.length !== 1 || second.length !== 1) return fail();
    specs.length = used;
    return [{ type: "either", options: [{ effects: first }, { effects: [{ ...second[0], ...(first[0].t !== undefined ? { t: first[0].t } : {}) }] }] }];
  }
  if ((m = s.match(/^counter that spell or ability unless its controller pays (\{\d+\})$/))) return [{ type: "toll", who: { k: "subject" }, options: [{ extras: [], mana: m[1] }], effects: [{ type: "counterAimed" }] }];
  if ((m = s.match(/^remove (target .+?) from combat$/))) {
    const t = h.addTarget(specs, m[1].replace("attacking or blocking", "attacking or blocking"));
    return t === null ? fail() : [{ type: "tapEach", t, act: "free" }];
  }
  if (/^goad each creature that player controls$/.test(s)) return [{ type: "goad", eachOfSubject: true }];
  if ((m = s.match(/^(destroy|exile) target creature (?:with|that has) no counters on it$/))) {
    const effects = again(`${m[1]} target creature`);
    if (!effects) return fail();
    specs[specs.length - 1] = { ...specs[specs.length - 1], peak: { bare: true } };
    return effects;
  }
  if ((m = s.match(/^you gain life equal to the (power|toughness) of (target .+)$/))) {
    const t = h.addTarget(specs, m[2]);
    return t === null ? fail() : [{ type: "life", who: { k: "you" }, n: "X", xRef: { kind: "stat", ref: "it", stat: m[1] } }];
  }
  if ((m = text.match(/^(.+? gets?) \+(1|0)\/\+(1|0) until end of turn for each (.+)$/i)) || (m = text.match(/^until end of turn, (.+? gets?) \+(1|0)\/\+(1|0) for each (.+)$/i))) {
    const many = m[4].match(/^(other attacking )?(.+?)( you control)?$/);
    if (/ on (?:it|them)|this way/.test(m[4])) return fail();
    const plural = many[1] ? `${m[4]}s` : m[4].replace(/^(other |another )?([^ ]+(?: [^ ]+)??)( you control| on the battlefield| in your hand| in your graveyard|$)/, (_, other, word, tail) => `${other ?? ""}${word.replace(/y$/, "ie").replace(/s$/, "s")}${word.endsWith("s") ? "" : "s"}${tail}`);
    return plural ? again(`${m[1]} +${m[2] === "1" ? "X" : "0"}/+${m[3] === "1" ? "X" : "0"} until end of turn, where X is the number of ${plural}`) : fail();
  }
  if ((m = s.match(/^investigate (twice|three times|x times, where x is .+|once for each .+)$/))) {
    if (!/^(?:x|once)/.test(m[1])) return [{ type: "namedToken", n: m[1] === "twice" ? 2 : 3, name: "Clue" }];
    return again(m[1].startsWith("x") ? `Create x Clue tokens, ${m[1].slice(9)}` : `Create a Clue token ${m[1].slice(5)}`);
  }
  if ((m = text.match(/^put all ([\w ,]+?) cards (?:revealed this way|from among them) (into your hand|onto the battlefield) and the rest (into your graveyard|on the bottom of your library(?: in (?:any|a random) order)?)$/i))) {
    const filter = pileFilter(`${m[1].toLowerCase()} cards`, h);
    return filter ? [{ type: "peakTake", ...filter, all: true, to: /hand/.test(m[2]) ? "hand" : "battlefield" }, { type: "lookRest", to: /graveyard/.test(m[3]) ? "graveyard" : "bottom" }] : fail();
  }
  if (/^target player becomes the monarch$/.test(s)) {
    const who = whoOf("target player", specs, h);
    return who ? [{ type: "asEach", who, effects: [{ type: "monarch" }] }] : fail();
  }
  if ((m = s.match(/^double the number of each kind of counter on (up to two )?(target .+)$/))) {
    const group = specs.length;
    return Array.from({ length: m[1] ? 2 : 1 }, () => {
      const t = h.addTarget(specs, m[2].replace(/^target creatures and\/or artifacts/, "target artifact or creature"));
      if (t !== null && m[1]) specs[t] = { ...specs[t], optional: true, limitGroup: group };
      return t;
    }).reduce((list, t) => (list && t !== null ? [...list, { type: "doubleCounters", t, kinds: true }] : null), []) ?? fail();
  }
  if ((m = text.match(/^(return all creatures to their owners' hands) except for (.+)$/i))) {
    const words = m[2].split(/,? and |, /).map(word => h.singular(word.toLowerCase()));
    const effects = words.every(word => h.isSubtype(word)) && again(m[1]);
    return effects?.length === 1 ? [{ ...effects[0], except: words }] : fail();
  }
  if ((m = text.match(/^you and that player each draw (a card|that many cards|two cards)$/i))) {
    const parts = [`Draw ${m[1]}`, `That player draws ${m[1]}`].map(part => h.sentence(part, specs));
    return parts.every(Boolean) ? parts.flat() : fail();
  }
  if (/^put that many \+1\/\+1 counters on it$/.test(s) && h.pronoun()?.much && h.pronoun().it === "subject") return [{ type: "countersLast", n: "X", kind: "+1/+1", xRef: { kind: "eventAmount" } }];
  if ((m = s.match(/^each player chooses (two|three|four|five|six) (lands|creatures) they control, then sacrifices the rest$/))) return [{ type: "keepN", who: { k: "each" }, n: numOf(m[1]), what: m[2].replace(/s$/, ""), exact: true }];
  if ((m = s.match(/^until end of turn, whenever a player taps an? (plains|island|swamp|mountain|forest) for mana, that player adds an additional \{([WUBRG])\}$/i))) return [{ type: "tide", land: m[1], color: m[2].toUpperCase() }];
  if (/^double the amount of each type of unspent mana you have$/.test(s)) return [{ type: "doublePool" }];
  if ((m = s.match(/^target player takes (an|two) extra turns? after this one$/))) {
    const who = whoOf("target player", specs, h);
    return who ? [{ type: "asEach", who, effects: Array.from({ length: m[1] === "two" ? 2 : 1 }, () => ({ type: "extraTurn" })) }] : fail();
  }
  if (/^at the beginning of that turn's end step, you lose the game$/.test(s)) return [{ type: "doom" }];
  if ((m = text.match(/^(exile .*?target .+?, then return it to the battlefield) tapped (under its owner's control)$/i))) {
    const effects = again(`${m[1]} ${m[2]}`);
    return effects?.length === 1 && effects[0].type === "flicker" ? [{ ...effects[0], tapped: true }] : fail();
  }
  if ((m = s.match(/^regenerate (target (?:artifact|permanent)(?: you control)?)$/))) {
    const t = h.addTarget(specs, m[1]);
    return t === null ? fail() : [{ type: "regenerate", t }];
  }
  if ((m = text.match(/^(put target .+? card from a graveyard onto the battlefield) under its owner's control$/i))) {
    const effects = again(`${m[1]} under your control`);
    return effects?.length === 1 && effects[0].type === "reanimate" ? [{ ...effects[0], ownerControl: true }] : fail();
  }
  if ((m = s.match(/^discard (two|three) cards at random$/))) return Array.from({ length: numOf(m[1]) }, () => ({ type: "discardRandom" }));
  if (/^each opponent loses all counters$/.test(s)) return [{ type: "cleanse" }];
  if ((m = s.match(/^draw cards equal to the (power|toughness|mana value) of (target .+)$/))) {
    const t = h.addTarget(specs, m[2]);
    return t === null ? fail() : [{ type: "draw", who: { k: "you" }, n: "X", xRef: { kind: "stat", ref: "it", stat: m[1] === "mana value" ? "mv" : m[1] } }];
  }
  if ((m = text.match(/^you gain (\w+) life, draw (\w+) cards, then (.+)$/i))) {
    const parts = [`You gain ${m[1]} life`, `Draw ${m[2]} cards`, m[3][0].toUpperCase() + m[3].slice(1)].map(part => h.sentence(part, specs));
    return parts.every(Boolean) ? parts.flat() : fail();
  }
  if ((m = s.match(/^put (?:up to (\w+)|any number of) permanent cards from your hand onto the battlefield$/))) return [{ type: "handDrop", max: m[1] ? numOf(m[1]) : 99 }];
  if ((m = s.match(/^return (three|four|five|six) target (nonland permanents|creatures) to their owners' hands$/))) {
    const out = [];
    for (let i = 0; i < numOf(m[1]); i += 1) {
      const t = h.addTarget(specs, `target ${m[2] === "creatures" ? "creature" : "nonland permanent"}`);
      if (t === null) return fail();
      specs[t] = { ...specs[t], limitGroup: mark };
      out.push({ type: "bounce", t });
    }
    return out;
  }
  if ((m = s.match(/^put (target .+) into its owner's library (second|third|fourth) from the top$/))) {
    const t = h.addTarget(specs, m[1]);
    return t === null ? fail() : [{ type: "tuck", t, pos: "top" }, { type: "sink", t, n: { second: 1, third: 2, fourth: 3 }[m[2]] }];
  }
  if (/^(?:then )?put (?:all cards revealed this way that weren't put onto the battlefield|the rest) into your graveyard$/.test(s)) return [{ type: "lookRest", to: "graveyard" }];
  if (/^then shuffle the rest into your library$/.test(s)) return [{ type: "lookRest", to: "bottom" }, { type: "shuffleLib" }];
  if ((m = text.match(/^(put any number of .+? cards from among them onto the battlefield) and the rest into your hand$/i))) {
    const effects = again(m[1]);
    return effects ? [...effects, { type: "peakTake", filter: {}, all: true, to: "hand" }] : fail();
  }
  if ((m = s.match(/^look at the top (\w+) cards of (that player's|target opponent's) library, exile one of them face down, then put the rest into their graveyard$/)) && numOf(m[1])) {
    const who = whoOf(m[2].replace(/'s$/, ""), specs, h);
    return who ? [{ type: "peakSteal", who, n: numOf(m[1]), rest: "graveyard" }] : fail();
  }
  if ((m = text.match(/^that player (may search their library for .+)$/i)) && specs.length > 0) return again(`Its controller ${m[1]}`);
  if ((m = text.match(/^you add ((?:\{[wubrgc]\})+) and (draw .+)$/i))) {
    const parts = [`Add ${m[1]}`, m[2][0].toUpperCase() + m[2].slice(1)].map(part => h.sentence(part, specs));
    return parts.every(Boolean) ? parts.flat() : fail();
  }
  if ((m = text.match(/^you gain (\w+) life and get ((?:\{e\})+)$/i))) {
    const parts = [`You gain ${m[1]} life`, `You get ${m[2].toUpperCase()}`].map(part => h.sentence(part, specs));
    return parts.every(Boolean) ? parts.flat() : fail();
  }
  if (/^if you can't, sacrifice ~$/.test(s)) return [{ type: "elseSacrifice" }];
  if (/^you may repeat this process any number of times$/.test(s)) return [{ type: "repeatAll" }];
  if (/^then if an opponent controls more lands than you, repeat this process once$/.test(s)) return null;
  if ((m = text.match(/^(.+) for each permanent put into a graveyard this way(.*)$/i))) return again(`${m[1]} for each permanent destroyed this way${m[2]}`);
  if ((m = text.match(/^for each permanent put into a graveyard this way, (.+)$/i))) return again(`For each permanent destroyed this way, ${m[1]}`);
  if ((m = text.match(/^add x mana of any one color, where x is (.+)$/i))) {
    const q = h.parseQuantity(m[1].toLowerCase(), phrase => h.parseTargetSpec(phrase));
    return q ? [{ type: "manaAny", n: q }] : fail();
  }
  if ((m = text.match(/^(target .+?|enchanted creature|~) gets ([+-][\dx]+\/[+-][\dx]+) or ([+-][\dx]+\/[+-][\dx]+) until end of turn(, where x is .+)?$/i))) {
    const first = h.sentence(`${m[1]} gets ${m[2]} until end of turn${m[4] ?? ""}`, specs);
    const used = specs.length;
    const second = first && h.sentence(`${m[1]} gets ${m[3]} until end of turn${m[4] ?? ""}`, specs);
    if (!second || first.length !== 1 || second.length !== 1) return fail();
    specs.length = used;
    return [{ type: "either", options: [{ effects: first }, { effects: [{ ...second[0], ...(first[0].t !== undefined ? { t: first[0].t } : {}) }] }] }];
  }
  if ((m = text.match(/^(untap it) and (all .+ you control)$/i))) {
    const parts = [m[1], `Untap ${m[2]}`].map(part => h.sentence(part, specs));
    return parts.every(Boolean) ? parts.flat() : fail();
  }
  if ((m = s.match(/^([a-z]+) and ([a-z]+) you control gain ([a-z ]+) until end of turn$/)) && [m[1], m[2]].every(word => h.isSubtype(h.singular(word)))) {
    const parts = [m[1], m[2]].map(word => h.sentence(`${word[0].toUpperCase()}${word.slice(1)} you control gain ${m[3]} until end of turn`, specs));
    return parts.every(Boolean) ? parts.flat() : fail();
  }
  if ((m = text.match(/^equipment you control (gain .+)$/i))) {
    const effects = again(`Auras you control ${m[1]}`);
    return effects?.length === 1 && effects[0].group ? [{ ...effects[0], group: { scope: "you", spec: { kind: "artifact", subtypes: ["equipment"] } } }] : fail();
  }
  if ((m = text.match(/^counter target spell with mana value x or less, where x is (the number of .+)$/i))) {
    const q = h.parseQuantity(m[1].toLowerCase(), phrase => h.parseTargetSpec(phrase));
    const effects = q && again("Counter target spell");
    return effects?.length === 1 ? [{ type: "ifCond", cond: { kind: "peak", what: "spellMv", t: effects[0].t, q }, effects }] : fail();
  }
  if (/^return an? (instant or sorcery|creature|artifact) card at random from your graveyard to your hand$/.test(s)) return [{ type: "randomBack", types: s.match(/an? ([a-z ]+?) card/)[1].split(" or ") }];
  if ((m = s.match(/^sacrifice an? (food|treasure|clue|blood) token$/))) return again(`Sacrifice a ${m[1]}`);
  if ((m = text.match(/^(create (?:an?|two|three|that many|x) )((?:tapped )?)(?!\S*\/)([a-z ]+? creature tokens?(?: with [a-z, ]+?)?(?: and| with) "~'s power and toughness are each equal to .+")$/i))) return again(`${m[1]}${m[2]}0/0 ${m[3]}`);
  if ((m = text.match(/^(put an? \+1\/\+1 counter on target .+?), then (double the number of \+1\/\+1 counters on) that creature$/i))) {
    const effects = again(m[1]);
    return effects?.length === 1 && effects[0].t !== undefined ? [...effects, { type: "doubleCounters", t: effects[0].t }] : fail();
  }
  if ((m = text.match(/^create an x\/(\d+) (.+), where x is (.+)$/i))) {
    const effects = again(`Create a 1/${m[1]} ${m[2]}`);
    const q = h.parseQuantity(m[3].toLowerCase(), phrase => h.parseTargetSpec(phrase));
    return effects?.length === 1 && effects[0].type === "token" && q ? [{ ...effects[0], p: "X", xRef: q }] : fail();
  }
  if ((m = text.match(/^(if it's an? .+ card, put it onto the battlefield) tapped$/i))) {
    const effects = again(m[1]);
    return effects?.length === 1 && effects[0].type === "revealIf" ? [{ ...effects[0], tapped: true }] : fail();
  }
  if (/^put x \+1\/\+1 counters on it, where x is its (?:power|toughness|mana value)$/.test(s)) return again(text.replace(/ on it, /i, " on that creature, "));
  if (/^put x \+1\/\+1 counters on it$/.test(s) && specs.length === 0) return [{ type: "countersLast", n: "X", kind: "+1/+1", orSelf: true }];
  if ((m = text.match(/^~ deals (\w+) damage to it$/i)) && specs.length === 0) return again(`~ deals ${m[1]} damage to that creature`);
  if ((m = text.match(/^(search your library for (?:any number of|up to (?:one|two|three)) .+?cards?) with total mana value (\d+) or less(.+)$/i))) {
    const effects = again(`${m[1]}${m[3]}`);
    return effects?.[0]?.type === "search" ? effects.map((effect, k) => (k === 0 ? { ...effect, sum: Number(m[2]) } : effect)) : fail();
  }
  if (/^search your library for two cards$/.test(s)) return [{ type: "search", what: "card", to: "hand", count: 1, label: "auf die Hand" }];
  if (/^put one into your hand and the other into your graveyard$/.test(s)) return [{ type: "search", what: "card", to: "graveyard", count: 1, label: "in den Friedhof" }];
  if ((m = text.match(/^((?:return|put) target .+? cards? (?:from your graveyard|from a graveyard) (?:to|onto) the battlefield(?: under your control)?) with an? ([a-z+\-/0-9 ]+?) counter on it$/i)) || (m = text.match(/^(return up to one target .+? card from your graveyard to the battlefield) with an? ([a-z+\-/0-9 ]+?) counter on (?:it|~)$/i))) {
    const effects = again(m[1]);
    return effects ? [...effects, { type: "countersLast", n: 1, kind: m[2] }] : null;
  }
  if ((m = text.match(/^put (target .+? card from an opponent's graveyard) onto the battlefield under your control$/i))) {
    const t = h.addTarget(specs, m[1]);
    return t === null ? fail() : [{ type: "reanimate", t, to: "battlefield", counters: 0, anyGraveyard: true }];
  }
  if ((m = s.match(/^search (target opponent's|that player's) library for an? (.+) card and put (?:that card|it) onto the battlefield under your control$/))) {
    const filter = pileFilter(`${m[2]} cards`, h)?.filter;
    const who = whoOf(m[1].replace(/'s$/, ""), specs, h);
    return filter && who ? [{ type: "peakSteal", who, n: 999, filter, to: "battlefield" }] : fail();
  }
  if (/^until end of turn, you may play lands and cast spells from your graveyard$/.test(s)) return [{ type: "gyOpen" }];
  if (/^(?:then )?discard a card at random$/.test(s)) return [{ type: "discardRandom" }];
  if ((m = text.match(/^(search your library for .+), (?:then )?shuffle, then (discard .+)$/i))) {
    const effects = h.sentence(`${m[1]}, then shuffle`, specs);
    const after = effects && h.sentence(m[2][0].toUpperCase() + m[2].slice(1), specs);
    return after ? [...effects, ...after] : fail();
  }
  if ((m = s.match(/^double the power( and toughness)? of each ([a-z]+) you control until end of turn$/)) && m[2] !== "creature" && h.isSubtype(m[2])) return [{ type: "doubleStats", all: true, subtype: m[2], ...(m[1] ? { both: true } : {}) }];
  if ((m = s.match(/^(creature |artifact |instant and sorcery )?spells you cast this turn can't be countered$/))) return [{ type: "sureTurn", ...(m[1] ? { types: m[1].trim().split(" and ") } : {}) }];
  if ((m = text.match(/^(put an? .+? counter on each .+?) and (an? .+? counter on each .+)$/i))) {
    const parts = [h.sentence(m[1], specs), h.sentence(`Put ${m[2]}`, specs)];
    return parts.every(Boolean) ? parts.flat() : fail();
  }
  if ((m = s.match(/^put (an?|two) \+1\/\+1 counters? on each (artifact )?creature and(?:\/or)? vehicle you control$/))) {
    const first = again(`Put ${m[1]} +1/+1 counter${m[1] === "two" ? "s" : ""} on each ${m[2] ?? ""}creature you control`);
    return first?.length === 1 && first[0].type === "countersEach" ? [...first, { ...first[0], spec: { kind: "permanent", ctrl: "you", subtypes: ["vehicle"], nonTypes: ["creature"] } }] : fail();
  }
  if ((m = text.match(/^(create x .+ tokens?.*), where x is that (?:enchantment|artifact|creature|permanent|card|land|planeswalker)'s (mana value|power|toughness)$/i))) return again(`${m[1]}, where X is its ${m[2]}`);
  if ((m = s.match(/^double (your|target player's|target opponent's|each player's) life total$/)) && m[1] !== "your") {
    const who = whoOf(m[1].replace(/'s$/, ""), specs, h);
    return who ? [{ type: "lifeSet", who, how: "double" }] : fail();
  }
  if ((m = s.match(/^(your|target player's|target opponent's|each player's) life total becomes (\d+|equal to your starting life total|half your starting life total, rounded up)$/))) {
    const who = m[1] === "your" ? { k: "you" } : whoOf(m[1].replace(/'s$/, ""), specs, h);
    return who ? [{ type: "lifeSet", who, how: /^\d/.test(m[2]) ? Number(m[2]) : m[2].startsWith("half") ? "half" : "start" }] : fail();
  }
  if ((m = text.match(/^(destroy|exile) (target (?:creature|permanent|nonland permanent)) if it has mana value (\d+) or less$/i))) {
    const effects = again(`${m[1]} ${m[2]}`);
    return effects?.length === 1 && effects[0].t !== undefined ? [{ type: "ifCond", cond: { kind: "peak", what: "targetMv", t: effects[0].t, n: Number(m[3]) }, effects }] : fail();
  }
  if ((m = s.match(/^you may play up to (two|three) additional lands this turn$/))) return Array.from({ length: numOf(m[1]) }, () => ({ type: "extraLandTurn" }));
  if (/^you and that player each gain that much life$/.test(s)) {
    const parts = ["You gain that much life", "That player gains that much life"].map(part => h.sentence(part, specs));
    return parts.every(Boolean) ? parts.flat() : fail();
  }
  if ((m = text.match(/^you gain life and draw cards equal to (.+)$/i))) {
    const parts = [`You gain life equal to ${m[1]}`, `Draw cards equal to ${m[1]}`].map(part => h.sentence(part, specs));
    return parts.every(Boolean) ? parts.flat() : fail();
  }
  if ((m = s.match(/^(untap|tap) target (creature|permanent|artifact) that has an activated ability with \{t\} in its cost$/))) {
    const effects = again(`${m[1]} target ${m[2]}`);
    if (effects) specs[specs.length - 1] = { ...specs.at(-1), peak: { tapper: true } };
    return effects;
  }
  if ((m = text.match(/^then (.+) unless (there are .+)$/i))) return again(`${m[1]} unless ${m[2]}`);
  if (/^at the beginning of your next end step, (?:exile|sacrifice) (?:it|that creature)$/.test(s)) return [{ type: "delayedLast", what: /sacrifice/.test(s) ? "sacrifice" : "exile", mine: true }];
  if (/^end the turn$/.test(s)) return [{ type: "endTurn" }];
  if ((m = s.match(/^(players|your opponents|each opponent|target player|target opponent|that player|damage can't be prevented this turn and players) can't gain life this turn$/)) && WHO[m[1]] !== undefined) {
    const who = whoOf(m[1], specs, h);
    return who ? [{ type: "noGainTurn", who }] : fail();
  }
  if ((m = s.match(/^(each opponent|each player|you|target player|target opponent|that player) (mills?|loses?|gains?) (?:twice|two times) x (cards|life)$/))) {
    const effects = again(`${m[1]} ${m[2]} X ${m[3]}`);
    return effects?.length === 1 && effects[0].n === "X" ? [{ ...effects[0], xRef: { kind: "popX", times: 2 } }] : fail();
  }
  if ((m = s.match(/^((?:that player|each player|you|target player) draws?) (\w+) additional cards?$/))) return again(`${m[1]} ${m[2]} cards`);

  if ((m = s.match(/^they lose half their life, rounded (up|down)$/))) return again(`That player loses half their life, rounded ${m[1]}`);
  if ((m = text.match(/^((?:target|each|that) (?:player|opponent) loses) life equal to (.+)$/i))) return again(`${m[1]} X life, where X is ${m[2]}`);
  if (/^you gain life equal to the damage dealt this way$/.test(s)) return [{ type: "life", who: { k: "you" }, n: "X", xRef: { kind: "peak", what: "dealt" } }];
  if (/^you add (?:\{[wubrgc]\})+$/.test(s)) return again(text.slice(4));
  if (/^put x ([a-z]+) counters on ~$/.test(s)) return [{ type: "counters", n: "X", kind: s.match(/^put x ([a-z]+)/)[1], self: true }];
  if ((m = text.match(/^until end of turn, ((?:target|each|creatures|~|other) .*\b(?:gets?|gains?|have|has)\b.+)$/i)) && !/end of turn|"/i.test(m[1])) return again(`${m[1]} until end of turn`);
  if ((m = text.match(/^((?:up to one )?target .+?) gains ([a-z ,]+?) and gets \+1\/\+0 until end of turn for each (.+)$/i)) || (m = text.match(/^((?:up to one )?target .+?) gains ([a-z ,]+?) and gets \+1\/\+0 for each (.+) until end of turn$/i))) return again(`${m[1]} gains ${m[2]} and gets +X/+0 until end of turn, where X is the number of ${plural(m[3])}`);
  if ((m = text.match(/^(target .+? gets [+-]\d\/[+-]\d) for each (.+) until end of turn$/i))) return again(`${m[1]} until end of turn for each ${m[2]}`);
  if ((m = s.match(/^double the power of (target .+?) until end of turn$/))) return again(`${m[1]} gets +X/+0 until end of turn, where X is its power`);
  if (/^until your next turn, you may cast (sorcery|creature|artifact|enchantment) spells as though they had flash$/.test(s)) return [{ type: "flashUntil", words: [s.split(" ")[7]] }];
  if (/^you can't lose the game this turn and your opponents can't win the game this turn$/.test(s)) return [{ type: "cantLoseTurn", who: { k: "you" } }];

  // ---------- Karten und Permanents aussuchen ----------
  if ((m = s.match(new RegExp(`^put (an?|one|two|three) (${COUNTER}) counters? on an? (creature|artifact|permanent|planeswalker) you control$`)))) return [{ type: "popCounter", n: numOf(m[1]), kind: m[2], what: m[3] }];
  if ((m = s.match(/^return another (creature|artifact|permanent|enchantment) you control to its owner's hand$/))) return [{ type: "bounceOwn", what: m[1], another: true }];
  if ((m = s.match(/^exile (an?|two|three) ((?:[a-z]+ )?cards?) from your graveyard$/))) {
    const filter = m[2].startsWith("card") ? {} : pileFilter(m[2].replace(/ cards?$/, " cards"), h)?.filter;
    return filter ? [{ type: "exilePile", n: numOf(m[1]), filter }] : null;
  }
  if ((m = s.match(/^reveal cards from the top of your library until you reveal (?:an? )(basic land|nonland|land|creature|artifact|instant or sorcery) card$/)) && m[1] === "basic land") return [{ type: "digUntil", what: m[1] }];
  if (/^put that card into your hand and (?:the rest|all other cards revealed this way) into your graveyard$/.test(s)) return [{ type: "digRest", waste: true }];
  if ((m = text.match(/^otherwise, put that card into your hand$/i))) return again("Otherwise, put it into your hand");
  if ((m = s.match(/^return each creature (your opponents control|you don't control|you control) (with (?:power|toughness) (?:\d+|x) or (?:less|greater)) to its owner's hand$/))) return again(`Return each creature ${m[2]} ${m[1]} to its owner's hand`);
  if ((m = s.match(/^return all creatures to their owners' hands except for (.+)$/))) {
    const words = m[1].split(/,? and |, /).map(h.singular);
    return words.every(word => h.isSubtype(word)) ? [{ type: "massAct", act: "return", specs: [{ kind: "creature", nonSubtypes: words }] }] : null;
  }
  if ((m = s.match(/^return each nonland permanent that's not historic to its owner's hand$/))) return [{ type: "massAct", act: "return", specs: [{ kind: "permanent", nonTypes: ["land"], peak: { historic: false } }] }];
  if ((m = text.match(/^(.*\b(?:target|each|all) (?:[a-z]+ )?permanents?(?: with mana value (?:\d+|x) or less)?) that(?:'s| are) one or more colors(.*)$/i))) {
    const effects = again(`${m[1]}${m[2]}`);
    if (!effects) return null;
    const marks = [...specs.slice(mark), ...effects.flatMap(effect => [effect.spec, ...(effect.specs ?? [])].filter(Boolean))];
    if (marks.length === 0) return fail();
    for (let i = mark; i < specs.length; i += 1) specs[i] = { ...specs[i], peak: { colored: true } };
    return effects.map(effect => ({ ...effect, ...(effect.spec ? { spec: { ...effect.spec, peak: { colored: true } } } : {}), ...(effect.specs ? { specs: effect.specs.map(spec => ({ ...spec, peak: { colored: true } })) } : {}) }));
  }
  if (/^return (?:choose )?two target creatures controlled by different players to their owners' hands$/.test(s)) {
    const effects = again("Return two target creatures to their owners' hands");
    if (effects) for (let i = mark; i < specs.length; i += 1) specs[i] = { ...specs[i], distinctControllers: true, limitGroup: mark };
    return effects;
  }
  if ((m = s.match(/^for each (nontoken )?(creature|permanent|artifact|enchantment) destroyed this way, you create a (tapped )?(treasure|food|clue|blood) token$/))) return [{ type: "namedToken", n: 1, name: m[4][0].toUpperCase() + m[4].slice(1), ...(m[3] ? { tapped: true } : {}), perQ: { kind: "peak", what: "destroyed", ...(m[1] ? { nontoken: true } : {}) } }];
  if ((m = s.match(/^(creatures|permanents|artifacts|nonland permanents) you control phase out$/))) return again(`All ${m[1]} you control phase out`);
  if ((m = s.match(/^auras, equipment, and modified creatures you control gain ([a-z ]+) until end of turn$/))) {
    const parts = ["Auras", "Equipment", "Modified creatures"].map(word => h.sentence(`${word} you control gain ${m[1]} until end of turn`, specs));
    return parts.every(Boolean) ? parts.flat() : fail();
  }
  if ((m = s.match(/^remove (a|one|up to (?:one|two|three|four|five)|all) counters? from (target .+)$/))) {
    const t = h.addTarget(specs, m[2]);
    return t === null ? fail() : [{ type: "stripCounters", t, max: m[1] === "all" ? 99 : numOf(m[1].replace("up to ", "")), ...(m[1].startsWith("up to") ? { upTo: true } : {}) }];
  }

  // ---------- Exil: Karten nehmen und daraus spielen ----------
  const play = playSentence(s);
  if (play) return play;
  if ((m = s.match(/^exile the top (?:(\w+) cards|card) of (that player's|target opponent's|target player's|defending player's|each opponent's|each player's|their) library( face down)?$/)) || (m = s.match(/^exile the top (?:(x) cards|card) of (target opponent's) library( face down)?$/))) {
    const who = m[2] === "defending player's" ? { k: "defending" } : whoOf(m[2] === "their" ? "that player" : m[2].replace(/'s$/, ""), specs, h);
    const n = m[1] ? numOf(m[1]) : 1;
    return who && n ? [{ type: "peakExileTop", who, n, ...(m[3] ? { veil: true } : {}) }] : fail();
  }
  if ((m = s.match(/^(target opponent|target player|that player|each opponent|each player) exiles the top (?:(\w+) cards|card) of their library( face down)?$/))) {
    const who = whoOf(m[1], specs, h);
    const n = m[2] ? numOf(m[2]) : 1;
    return who && n ? [{ type: "peakExileTop", who, n, ...(m[3] ? { veil: true } : {}) }] : fail();
  }
  if ((m = s.match(/^look at the top (?:(\w+) cards|card) of (target opponent's|that player's) library(?:,|, then| and) exile (?:one of them|it|that card)( face down)?(?:, then put the rest on the bottom of that library in a random order)?$/))) {
    const who = whoOf(m[2].replace(/'s$/, ""), specs, h);
    return who ? [{ type: "peakSteal", who, n: m[1] ? numOf(m[1]) : 1 }] : fail();
  }
  if ((m = s.match(/^search (target opponent's|that player's|your) library for an? (?:(.+) )?card(?: and|,) exile it( face down)?(, then shuffle)?$/))) {
    const filter = m[2] ? pileFilter(`${m[2]} cards`, h)?.filter : {};
    const who = m[1] === "your" ? { k: "you" } : whoOf(m[1].replace(/'s$/, ""), specs, h);
    return filter && who ? [{ type: "peakSteal", who, n: 999, filter }] : fail();
  }
  if (/^then that player shuffles$|^that player shuffles$/.test(s)) return [{ type: "shuffleTheirs" }];

  // ---------- Oberste Karten ----------
  if ((m = s.match(/^(?:reveal|look at) the top (x|that many|\w+) cards of your library$/)) || (m = s.match(/^(?:reveal|look at) (that many) cards from the top of your library$/))) {
    if (m[1] === "that many") return [{ type: "lookTop", n: "X", xRef: { kind: "eventAmount" } }];
    return numOf(m[1]) ? [{ type: "lookTop", n: numOf(m[1]) }] : null;
  }
  if ((m = s.match(/^(you may )?put (all|any number of|an?|one|up to (?:one|two|three)) (.+?) from among (?:them|those cards) (onto the battlefield|into your hand)( tapped)?(?: and (?:put )?the rest (on the bottom of your library in (?:a random|any) order|into your graveyard))?$/))) {
    const found = pileFilter(/^cards?$/.test(m[3]) ? "permanent cards" : m[3].replace(/ card$/, " cards"), h);
    if (!found || found.distinct || found.chosenType) return null;
    const count = m[2] === "all" ? { all: true } : { max: m[2] === "any number of" ? 99 : numOf(m[2].replace("up to ", "")) };
    return [{ type: "peakTake", ...found, ...count, ...(m[1] || /^any|^up/.test(m[2]) ? { optional: true } : {}), to: m[4] === "into your hand" ? "hand" : "battlefield", ...(m[5] ? { tapped: true } : {}) }, ...(m[6] ? [{ type: "lookRest", to: /graveyard/.test(m[6]) ? "graveyard" : "bottom" }] : [])];
  }
  if ((m = s.match(/^put (one|two) of (?:those cards|them) into your hand and the rest (on the bottom of your library in (?:a random|any) order|into your graveyard)$/))) return [{ type: "peakTake", filter: {}, max: numOf(m[1]), to: "hand" }, { type: "lookRest", to: /graveyard/.test(m[2]) ? "graveyard" : "bottom" }];

  // ---------- Friedhof verlegen ----------
  if ((m = s.match(/^(shuffle|put) (any number of|up to \w+) target (.*?cards?) from your graveyard (into your library|on the bottom of your library(?: in any order)?)$/)) && (m[1] === "shuffle") === (m[4] === "into your library")) {
    const filter = /^cards?$/.test(m[3]) ? {} : pileFilter(m[3], h)?.filter;
    return filter ? [{ type: "graveMove", filter, max: m[2] === "any number of" ? 99 : numOf(m[2].slice(6)), to: m[1] === "shuffle" ? "shuffle" : "bottom", mine: true }] : null;
  }
  if ((m = s.match(/^exile (up to (\w+)|any number of) target (.*?cards?) from (graveyards|an opponent's graveyard|a single graveyard|a graveyard)$/))) {
    const filter = /^cards?$/.test(m[3]) ? {} : pileFilter(m[3], h)?.filter;
    return filter ? [{ type: "graveMove", filter, max: m[2] ? numOf(m[2]) : 99, to: "exile", ...(/opponent/.test(m[4]) ? { opp: true } : {}), ...(/single/.test(m[4]) ? { single: true } : {}) }] : null;
  }
  if ((m = s.match(/^each (player|opponent) chooses an? (creature(?: or planeswalker)?|nonland permanent|artifact|land) they control, then sacrifices the rest$/)) && m[2] !== "nonland permanent") return [{ type: "keepN", who: { k: m[1] === "player" ? "each" : "eachOpp" }, n: 1, what: m[2].replace(" or ", "|") }];
  if ((m = s.match(/^take (two|three) extra turns after this one$/))) return Array.from({ length: numOf(m[1]) }, () => ({ type: "extraTurn" }));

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
  return rareSentence(raw, specs, h);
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
    if (["ifDid", "peakPlay", "playExiled"].includes(effect.type) || /Last$/.test(effect.type)) {
      const prior = [...before, ...whole.slice(0, Math.max(0, whole.indexOf(effect)))].at(-1);
      if (prior?.type === "emblem" && prior.turn) return false; // „If you do“ gehört in den Auslöser, nicht dahinter
    }
    if (effect.type === "elseSacrifice") return [...before, ...whole.slice(0, whole.indexOf(effect))].at(-1)?.type === "sacrificeOwn";
    if (effect.type === "repeatAll") {
      if (effect.effects) return true;
      const loop = [...before, ...whole.slice(0, whole.indexOf(effect))];
      if (loop.length === 0) return false;
      effect.effects = loop.map(item => ({ ...item }));
      return true;
    }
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
    case "eachWho": return "Jeder Spieler mit so einer Karte bekommt den Effekt.";
    case "swapLife": return "Tausche Lebenspunkte und Widerstandskraft.";
    case "manaRider": return "Der damit bezahlte Zauber bekommt einen Vorteil.";
    case "madeToken": return `Erzeugt ${effect.n}× ${effect.def.name}.`;
    case "deadBack": return effect.to === "hand" ? "Die Karte kommt auf die Hand ihres Besitzers zurück." : "Die Karte kehrt aufs Schlachtfeld zurück.";
    case "payLifeX": return "Du darfst Leben bezahlen.";
    case "graveExile": return "Passende Karten aus dem Friedhof kommen ins Exil.";
    case "graveRise": return "Passende Karten kehren aus allen Friedhöfen aufs Schlachtfeld zurück.";
    case "tokensForGone": return "Ein Token je zerstörter Karte für deren Beherrscher.";
    case "tide": return `Bis zum Zugende: Jedes für Mana getappte ${effect.land} ergibt ein zusätzliches Mana.`;
    case "doublePool": return "Verdoppelt dein ungenutztes Mana.";
    case "doom": return "Am Ende des nächsten Zuges verlierst du das Spiel.";
    case "cleanse": return "Jeder Gegner verliert alle Marken.";
    case "handDrop": return "Lege bleibende Karten aus der Hand aufs Schlachtfeld.";
    case "sink": return "Die Karte kommt tiefer in die Bibliothek.";
    case "elseSacrifice": return "Sonst wird diese Karte geopfert.";
    case "repeatAll": return "Der Vorgang darf wiederholt werden.";
    case "randomBack": return "Nimm eine zufällige passende Karte aus dem Friedhof auf die Hand.";
    case "discardRandom": return "Wirf eine zufällige Karte ab.";
    case "lifeSet": return "Setzt den Lebenspunktestand neu.";
    case "gyOpen": return "Bis zum Zugende darfst du Karten aus deinem Friedhof spielen.";
    case "endTurn": return "Beendet den Zug.";
    case "sureTurn": return "Deine Zaubersprüche können in diesem Zug nicht neutralisiert werden.";
    case "poison": return effect.kind ? `${effect.n}× Erfahrung.` : `${effect.n} Giftmarke${effect.n === 1 ? "" : "n"}.`;
    case "noGainTurn": return "In diesem Zug ist kein Lebensgewinn möglich.";
    case "regenAll": return "Regeneriert alle passenden Kreaturen.";
    case "pumpKinds": return `Kreaturen anderer Typen erhalten ${effect.p}/${effect.th} bis zum Zugende.`;
    case "eachCounters": return `Lege ${effect.n} ${effect.kind}-Marke(n) auf jede davon.`;
    case "pileBack": return `Hole ${effect.all ? "alle passenden" : "passende"} Karten aus deinem Friedhof ${effect.to === "hand" ? "auf die Hand" : "aufs Schlachtfeld"} zurück.`;
    case "selfShuffle": return "Mische diese Karte in die Bibliothek.";
    case "selfDeep": return `Lege diese Karte an die ${effect.n}. Stelle der Bibliothek.`;
    case "peakPlay": return `Diese Karten darfst du ${effect.until === "forever" ? "spielen, solange sie im Exil liegen" : effect.until === "next" ? "bis zum Ende deines nächsten Zuges spielen" : effect.until === "endstep" ? "bis zu deinem nächsten Endsegment spielen" : "in diesem Zug spielen"}${effect.any ? " (Mana beliebiger Farbe)" : ""}.`;
    case "peakExileTop": return `Schicke die oberste(n) ${effect.n} Karte(n) der Bibliothek ins Exil.`;
    case "peakSteal": return "Suche eine Karte aus und schicke sie ins Exil.";
    case "peakTake": return `Nimm passende Karten davon ${effect.to === "hand" ? "auf die Hand" : "aufs Schlachtfeld"}.`;
    case "graveMove": return effect.to === "exile" ? "Schicke Karten aus Friedhöfen ins Exil." : "Lege Karten aus deinem Friedhof in die Bibliothek.";
    case "flashUntil": return "Bis zu deinem nächsten Zug darfst du solche Zauber wie mit Aufblitzen wirken.";
    case "cantLoseTurn": return "Du kannst in diesem Zug nicht verlieren.";
    case "exilePile": return `Schicke ${effect.n} passende Karte(n) aus deinem Friedhof ins Exil.`;
    case "stripCounters": return "Entferne Marken vom Ziel.";
    default: return describeRare(effect);
  }
}

/** „Whenever a creature dies this turn, …“: gilt wie ein Emblem bis zum Zugende. `undefined`: Der Satz ist kein solcher Auslöser. */
export function turnWatch(raw, h) {
  const text = clean(raw);
  const m = text.match(/^whenever (.+?) this turn, (.+)$/i) || text.match(/^until end of turn, whenever (.+?), (.+)$/i);
  if (!m || /\b(?:that|those|target|chosen)\b|player taps/i.test(m[1]) || /\btarget\b/i.test(m[2])) return undefined;
  const made = h.emblem(`You get an emblem with "Whenever ${m[1]}, ${m[2].replace(/"/g, "'")}."`);
  return made ? [{ ...made[0], turn: true }] : undefined;
}
