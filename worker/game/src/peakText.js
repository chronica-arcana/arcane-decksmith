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
  if (/^an opponent is the monarch$/.test(t)) return peak("oppMonarch");
  if ((m = t.match(/^(?:it|that creature) had an? ([+-]1\/[+-]1 |[a-z]+ )?counter on it$/))) return peak("hadCounter", { counter: m[1]?.trim() ?? null });
  if ((m = t.match(/^(?:it|that creature) didn't have ([a-z ]+)$/)) && h_keyword(m[1])) return peak("hadNoKeyword", { word: m[1] });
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
  if (/^the amount of noncombat damage dealt to your opponents this turn$/.test(t)) return null;
  return null;
}

const MANA = { white: "W", blue: "U", black: "B", red: "R", green: "G", colorless: "C" };
const NUMBER = { twenty: 20, ten: 10, seven: 7, five: 5, three: 3, two: 2 };

/** Auslöser, die keine frühere Station kennt. */
export function peakTrigger(condition, h) {
  let m;
  const scope = owner => ({ owner, another: false });
  const again = text => h.triggerEvent("Whenever", text);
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
  if ((m = s.match(/^(you|each opponent|each player|that player|target player|target opponent) gets? (\w+) experience counters?$/)) || (m = s.match(/^()get (an|one|two|three) experience counters?$/))) {
    const who = m[1] ? whoOf(m[1], specs, h) : { k: "you" };
    return who && numOf(m[2]) ? [{ type: "poison", kind: "experience", who, n: numOf(m[2]) }] : fail();
  }
  if ((m = text.match(/^you ((?:return|create|destroy|exile|put|untap|tap) .+)$/i))) return again(m[1]);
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
    default: return null;
  }
}
