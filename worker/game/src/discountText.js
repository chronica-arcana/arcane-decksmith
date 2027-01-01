/**
 * Kosten, die sich im Spiel ändern: Rabatte und Aufschläge auf Zauber und Fähigkeiten, farbige Anteile, verliehenes
 * Convoke/Improvise/Delve/Affinity und einmalige Rabatte auf „the next spell you cast this turn“.
 *
 * `result.costMods`    weitere Regeln für Zauber (Form wie in costText.js, zusätzlich `strip`, `plus`, `help` …)
 * `result.abilityMods` Regeln für Fähigkeiten: { amount | plus, kind?, group?, who?, zone?, aimed?, cond?, q?, floor? }
 * `ability.costRules`  Regeln einer Fähigkeit für sich selbst
 * Effekt `{ type: "costNow", mods, once?, until, who? }`
 */
import { parseForEach, parseQuantity } from "./quantity.js";
import { groupOf } from "./limitText.js";

const COST = "(?:\\{[^}]+\\})+";
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = word => (/^\d+$/.test(word) ? Number(word) : NUM[word] ?? null);
const push = (result, key, ...values) => {
  result[key] = [...(result[key] ?? []), ...values];
  return true;
};
const TYPES = ["creature", "artifact", "enchantment", "land", "instant", "sorcery", "planeswalker"];

/** „creature cards“, „noncreature, nonland“, „instant and sorcery“ → Kartenfilter für Friedhof und Exil. */
function cardKinds(phrase) {
  const words = phrase.trim().replace(/ cards?$/, "").trim();
  if (!words || words === "card" || words === "cards") return {};
  if (/^non[a-z]+(?:,? (?:and )?non[a-z]+)*$/.test(words)) {
    const non = words.split(/,? and |, | /).map(word => word.slice(3));
    return non.every(word => TYPES.includes(word)) ? { non } : null;
  }
  const any = words.split(/,? and |,? or |, /).map(word => word.replace(/^an? /, "").replace(/ card$/, ""));
  return any.every(word => TYPES.includes(word) || word === "historic") ? { any } : null;
}

/** Mengen für „for each …“ / „where X is …“, die quantity.js nicht kennt. */
function tally(text, h, each) {
  const t = text.trim().toLowerCase().replace(/^the number of /, () => ((each = true), ""));
  const of = (what, more = {}) => ({ kind: "tally", what, ...more });
  let m;
  if (each) {
    if (/^creatures? in your party$/.test(t)) return { kind: "party" };
    if (/^basic land types? among lands you control$/.test(t)) return { kind: "domain" };
    if (/^differently named lands? you control$/.test(t)) return { kind: "distinctLands" };
    if (/^attacking creatures?$/.test(t)) return of("attackers");
    if (/^creatures? attacking you$/.test(t)) return of("attackers", { at: "you" });
    if (/^(?:opponents? you're attacking|players? being attacked)$/.test(t)) return of("attacked");
    if (/^creatures? you attacked with this turn$/.test(t)) return of("log", { key: "attacked" });
    if (/^creatures? that attacked this turn$/.test(t)) return of("log", { key: "attacked", any: true });
    if (/^permanents? sacrificed this turn$/.test(t)) return of("log", { key: "sacrificed", any: true });
    if (/^cards? you've cycled or discarded this turn$/.test(t)) return of("log", { key: "discarded" });
    if (/^opponents? who was dealt damage this turn$/.test(t)) return of("oppsDamaged");
    if (/^counters? among players and permanents$/.test(t)) return of("allCounters");
    if (/^cards? in your hand$/.test(t)) return { kind: "zone", zone: "hand" };
    if (/^creature types? among creatures you control$/.test(t)) return of("creatureTypes");
    if (/^times? you've cast a commander from the command zone this game$/.test(t)) return of("commanderCasts");
    if (/^times? it's been cast from the command zone this game$/.test(t)) return of("commanderCasts");
    if (/^spells? your opponents have cast this turn$/.test(t)) return of("casts", { who: "opp" });
    if (/^other spells? cast this turn$/.test(t)) return of("casts", { who: "all" });
    if (/^other spells? (?:that player has|you've) cast this turn$/.test(t)) return of("casts", { who: "you" });
    if ((m = t.match(/^(.+?) spells? you've cast this turn$/)) && cardKinds(m[1])) return of("casts", { who: "you", cards: cardKinds(m[1]) });
    if (/^cards? with the same name as that spell in your graveyard$/.test(t)) return of("sameName");
    if ((m = t.match(/^different mana values? among (.+?) in your graveyard$/)) && cardKinds(m[1])) return of("cards", { zones: ["graveyard"], cards: cardKinds(m[1]), distinct: "mv" });
    if (/^card types? among cards in your graveyard$/.test(t)) return { kind: "graveyardTypes" };
    if ((m = t.match(/^(.+?) (?:in your graveyard|you own in exile and in your graveyard)$/)) && cardKinds(m[1])) return of("cards", { zones: / exile /.test(t) ? ["graveyard", "exile"] : ["graveyard"], cards: cardKinds(m[1]) });
    if ((m = t.match(/^([a-z]+) you control and each \1 card in your graveyard$/)) ) return of("ownedType", { word: m[1] });
    if ((m = t.match(/^(\+1\/\+1) counters? on creatures you control$/))) return of("countersOn", { counter: m[1], type: "creature" });
    if ((m = t.match(/^(legendary creature) and planeswalkers? you control$/))) return of("group", { group: groupOf("legendary creatures you control", h), plus: groupOf("planeswalkers you control", h) });
    const group = groupOf(t, h) ?? groupOf(t.replace(/^(\w+)/, "$1s"), h);
    if (group) return of("group", { group });
  }
  if ((m = t.match(/^the greatest number of (.+?) an opponent controls$/))) {
    const group = groupOf(m[1], h);
    return group ? of("oppMost", { group }) : null;
  }
  if ((m = t.match(/^the (total|greatest) power (?:of|among) (.+)$/))) {
    const group = groupOf(m[2], h) ?? groupOf(m[2].replace(/^(.+) (you control) (with .+)$/, "$1 $3 $2"), h);
    return group ? of("power", { group, how: m[1] }) : null;
  }
  if (/^the (?:amount of )?life you lost this turn$/.test(t)) return of("lifeLost");
  if (/^~'s power$/.test(t)) return { kind: "stat", ref: "self", stat: "power" };
  return null;
}
const spec = h => phrase => h.parseTargetSpec(phrase);
const eachOf = (text, h) => parseForEach(text, spec(h)) ?? tally(text, h, true);
const whereOf = (text, h) => parseQuantity(text.replace(/ as this ability resolves$/, ""), spec(h)) ?? tally(text.replace(/ as this ability resolves$/, ""), h, false);

/** Bedingungen, die bei Kosten vorkommen. */
function condOf(text, h) {
  const known = h.condition(text);
  if (known) return known;
  const is = (what, more = {}) => ({ kind: "tallyIs", what, ...more });
  let m;
  const log = (key, n = 1, any = false) => ({ kind: "fact", fact: "turnLog", key, n, ...(any ? { any: true } : {}) });
  if ((m = text.match(/^(.+) or (a (?:spell|creature|permanent|nonland) .+)$/))) {
    const conds = [condOf(m[1], h), condOf(m[2], h)];
    if (conds.every(Boolean)) return { kind: "anyOf", conds };
  }
  if (/^a nonland permanent left the battlefield this turn$/.test(text)) return log("left:nonland", 1, true);
  if (/^a spell was warped this turn$/.test(text)) return log("warped", 1, true);
  if (/^a creature left the battlefield under your control this turn$/.test(text)) return log("left:creature");
  if (/^a creature card was put into your graveyard from anywhere this turn$/.test(text)) return log("buried:creature");
  if (/^a creature is attacking you$/.test(text)) return is("attackers", { at: "you", n: 1 });
  if (/^an opponent has no cards in hand$/.test(text)) return is("oppEmptyHand");
  if (/^evidence was collected$/.test(text)) return { kind: "kicked" };
  if (/^you control a human creature and a non-human creature$/.test(text)) return { kind: "allOf", conds: [{ kind: "tallyIs", what: "human", n: 1 }, { kind: "tallyIs", what: "nonhuman", n: 1 }] };
  if (/^a player's life total is less than or equal to half their starting life total$/.test(text)) return is("anyHalfLife");
  if ((m = text.match(/^you(?:'ve)? gained (\d+|[a-z]+) or more life this turn$/)) && num(m[1])) return { kind: "quantityAtLeast", n: num(m[1]), q: { kind: "lifeGained" } };
  if ((m = text.match(/^an opponent (?:has )?cast (\w+) or more spells this turn$/)) && num(m[1])) return { kind: "oppCastCount", n: num(m[1]) };
  if ((m = text.match(/^an opponent has drawn (\w+) or more cards this turn$/)) && num(m[1])) return is("oppDrew", { n: num(m[1]) });
  if ((m = text.match(/^there are (\w+) or more creature cards total in all graveyards$/)) && num(m[1])) return is("allGyCreatures", { n: num(m[1]) });
  if ((m = text.match(/^an opponent controls at least (\w+) more (creatures|lands) than you$/)) && num(m[1])) return is("oppMore", { n: num(m[1]), type: m[2].slice(0, -1) });
  if ((m = text.match(/^your opponents control (\w+) or more (.+)$/)) && num(m[1])) {
    const group = groupOf(`${m[2]} your opponents control`, h);
    return group ? is("group", { group, n: num(m[1]) }) : null;
  }
  if ((m = text.match(/^an opponent controls an? (.+)$/))) {
    const group = groupOf(`${m[1]}s your opponents control`, h) ?? groupOf(`${m[1]} an opponent controls`, h);
    return group ? is("group", { group, n: 1 }) : null;
  }
  return null;
}

const colored = cost => !/^\{\d+\}$/.test(cost);
/** Betrag „{2}“ als Zahl, farbige Kosten als Symbole: `strip` senkt, `plus` erhöht. */
const change = (cost, way, onlyColored = false) => {
  const up = cost.toUpperCase();
  if (!colored(up)) return { amount: Number(up.slice(1, -1)) * (way === "less" ? 1 : -1) };
  return way === "less" ? { amount: 0, strip: up, ...(onlyColored ? { onlyColored: true } : {}) } : { amount: 0, plus: up };
};

/** „for each …“, „where X is …“, „if …“, „during your turn“ am Ende eines Kostensatzes. */
function tail(text, h) {
  let rest = text.trim();
  let m;
  const out = {};
  if (!rest) return out;
  if ((m = rest.match(/^for each target$/))) return { perTarget: true };
  if ((m = rest.match(/^for each creature it targets$/))) return { perTarget: "creature" };
  if ((m = rest.match(/^for each (.+)$/))) {
    const q = eachOf(m[1], h);
    return q ? { q } : null;
  }
  if ((m = rest.match(/^,? ?where x is (.+)$/))) {
    const q = whereOf(m[1], h);
    return q ? { q } : null;
  }
  if (rest === "during your turn") return { cond: { kind: "yourTurn" } };
  if (rest === "during your end step") return { cond: { kind: "timing", step: "end", turn: "you" } };
  if ((m = rest.match(/^if it targets (.+)$/))) {
    const aimed = aims(m[1], h);
    return aimed ? { aimed } : null;
  }
  if ((m = rest.match(/^(?:if|as long as) (.+)$/))) {
    const cond = condOf(m[1], h);
    return cond ? { cond } : null;
  }
  return null;
}

/** „a creature you control“, „one or more commanders you control“, „~“, „a blue spell“ */
function aims(phrase, h) {
  const text = phrase.replace(/^one or more /, "").trim();
  if (text === "~") return [{ self: true }];
  if (text === "enchanted creature" || text === "equipped creature") return [{ host: true }];
  if (/^commanders you control$/.test(text)) return [{ commander: true }];
  if (/ spell$/.test(text)) {
    const words = text.replace(/^an? /, "").replace(/ spell$/, "");
    const filter = h.castFilter(`${/^[aeiou]/.test(words) ? "an" : "a"} ${words} spell`);
    return filter ? [{ spell: filter }] : null;
  }
  const card = h.parseTargetSpec(`target ${text.replace(/^an? /, "")}`);
  if (card?.kind?.startsWith("gy")) return [{ spec: card, zone: true }];
  const bare = text.replace(/^an? /, "");
  const split = bare.match(/^(attacking) or (tapped) creature$/);
  const group = split ? { specs: [{ kind: "creature", attacking: true }, { kind: "creature", tapped: true }] } : groupOf(bare, h);
  return group ? [{ group }] : null;
}

const HELP = /^(?:has|have) (convoke|improvise|delve|undaunted|affinity for .+)$/;
function helpOf(text, h) {
  const m = text.match(HELP);
  if (!m) return null;
  if (m[1] === "undaunted") return { amount: 1, q: { kind: "opponents" } };
  if (!m[1].startsWith("affinity")) return { amount: 0, help: m[1] };
  const what = m[1].slice(13);
  const group = groupOf(`${what} you control`, h);
  return group ? { amount: 1, q: { kind: "tally", what: "group", group } } : null;
}

/** Auf welche Zauber sich ein Satz bezieht: „instant and sorcery spells with mana value 5 or greater you cast from exile“ */
function spellsOf(text, h) {
  let rest = text.trim().replace(/^(?:each|a|an) /, "");
  const out = {};
  const more = {};
  const take = (re, set) => {
    const m = rest.match(re);
    if (!m) return;
    set(m);
    rest = rest.replace(re, " ").replace(/ {2,}/g, " ").trim();
  };
  take(/ this turn(?=$| that are )/, () => (out.now = true));
  take(/ a player casts\b/, () => (out.who = "all"));
  take(/ you cast but don't own\b/, () => Object.assign(out, { who: "you", foreign: true }));
  take(/ that target (.+)$/, m => (out.aimed = aims(m[1], h) ?? "?"));
  take(/ from (?:graveyards|your graveyard) or from exile\b/, () => (out.zones = ["graveyard", "exile"]));
  take(/ from exile\b/, () => (out.zones = ["exile"]));
  take(/ from (?:your graveyard|graveyards)\b/, () => (out.zones = ["graveyard"]));
  take(/ from your hand\b/, () => (out.zones = ["hand"]));
  take(/ your opponents cast\b/, () => (out.who = "opp"));
  take(/ enchanted player casts\b/, () => (out.who = "host"));
  take(/ (?:that player casts|target player casts|they cast)\b/, () => (out.who = "that"));
  take(/ you cast\b/, () => (out.who = "you"));
  take(/ of the chosen type\b/, () => (out.chosen = true));
  take(/ with mana value (\d+) or (greater|less)\b/, m => (more[m[2] === "greater" ? "mvMin" : "mvMax"] = Number(m[1])));
  take(/ with (flying|flash|mutate)\b/, m => (more.keyword = m[1]));
  take(/ with \{x\} in (?:its|their) mana costs?\b/, () => (more.hasX = true));
  take(/ with toughness greater than (?:its|their) power\b/, () => (more.tall = true));
  take(/ that share a creature type with ~/, () => (out.shares = "kin"));
  take(/ that are ([a-z]+) and\/or ([a-z]+)$/, m => (out.colors = [m[1], m[2]]));
  if (out.aimed === "?") return null;
  take(/^other /, () => (out.other = true));
  take(/^kicked /, () => (out.kicked = true));
  rest = rest.replace(/ spells and ([a-z]+ spells?)$/, " and $1").trim();
  const m = rest.match(/^(?:(.+) )?spells?$/);
  if (!m) return null;
  let words = m[1] ?? "";
  if (out.colors) words = out.colors.join(" or ");
  delete out.colors;
  if (/\bface-down\b/.test(words)) return null;
  words = words.replace(/, and |,? and\/or |, | and /g, " or ");
  const filter = words ? h.castFilter(`${/^[aeiou]/.test(words) ? "an" : "a"} ${words} spell`) : {};
  return filter ? { ...out, filter: { ...filter, ...more } } : null;
}

/** Ein Satz über die Kosten anderer Zauber → Regeln oder null. */
function spellMod(sentence, h) {
  let text = sentence;
  let m;
  const base = {};
  if ((m = text.match(/^(during your turn|during turns other than yours), (.+)$/))) [base.cond, text] = [{ kind: m[1] === "during your turn" ? "yourTurn" : "notYourTurn" }, m[2]];
  if ((m = text.match(/^as long as ~ is in the command zone or on the battlefield, (.+)$/))) [base.eminence, text] = [true, m[1]];
  if ((m = text.match(/^each (.*?spell) costs (\{\d+\}) more to cast except during its controller's turn$/))) [base.offTurn, text] = [true, `${m[1]}s cost ${m[2]} more to cast`];
  text = text.replace(/^(the first spell) you cast (with \{x\} in its mana cost) each turn/, "$1 $2 you cast each turn");
  if ((m = text.match(/^(?:the )?(first|next) ((?:.+? )?spell(?: with \{x\} in its mana cost| with flying)?) you cast (each turn|during each of your turns|this turn) (.+)$/))) {
    if (m[1] === "next" ? m[3] !== "this turn" : m[3] === "this turn") return null;
    if (m[1] === "first") base.first = true;
    else Object.assign(base, { once: true, now: true });
    if (/your turns/.test(m[3])) base.cond = { kind: "yourTurn" };
    text = `${m[2]} you cast ${m[4]}`;
  } else if ((m = text.match(/^(?:the )?next spell you cast this turn (.+)$/))) {
    Object.assign(base, { once: true, now: true });
    text = `spells you cast ${m[1]}`;
  }
  if ((m = text.match(/^your commander costs (\{\d+\}) (less|more) to cast(?: (for each .+))?$/))) {
    const end = tail(m[3] ?? "", h);
    return end ? { ...base, ...change(m[1], m[2]), ...end, who: "you", commander: true, filter: {} } : null;
  }
  const help = text.match(/^(.*?spells?.*?) ((?:has|have) (?:convoke|improvise|delve|undaunted|affinity for .+))$/);
  if (help) {
    const [spells, gives] = [spellsOf(help[1], h), helpOf(help[2], h)];
    return spells && gives ? { ...base, ...spells, ...gives } : null;
  }
  m = text.match(new RegExp(`^(.*?spells?.*?) costs? (${COST}) (less|more) to cast(,? .+)?$`));
  if (!m) return null;
  let end = (m[4] ?? "").trim().replace(/^, (?=where)/, "");
  if (/^this turn\b/.test(end)) [base.now, end] = [true, end.slice(9).trim().replace(/^, (?=where)/, "")];
  if (/^until your next turn\b/.test(end)) [base.until, end] = ["yourNext", end.slice(20).trim()];
  if (/^for each artifact its controller controls$/.test(end)) [base.byCaster, end] = [true, "for each artifact you control"];
  if (/^for each other spell that player has cast this turn$/.test(end)) base.byCaster = true;
  if (/^for each \+1\/\+1 counter on ~$/.test(end)) end = "for each +1/+1 counter on ~";
  const spells = spellsOf(m[1], h);
  const extra = tail(end, h);
  if (!spells || !extra) return null;
  const x = m[2] === "{x}";
  if (x !== Boolean(extra.q && /where x/.test(end))) return null;
  return { ...base, ...spells, ...change(x ? "{1}" : m[2], m[3]), ...extra };
}

/** Zusätze, die an einem Kostensatz hängen („… and can't be countered“). */
const RIDER = /^(.+ to cast) and can't be countered$/;

/** Dauerhafte Zeile. */
function spellLine(line, result, h) {
  let s = line;
  const only = / this effect reduces only the amount of colored mana you pay$/.test(s);
  if (only) s = s.replace(/\. this effect reduces only .+$/, "");
  const sure = s.match(RIDER);
  if (sure) s = sure[1];
  if (/\. /.test(s)) return false;
  const mod = spellMod(s, h);
  if (!mod || mod.now || mod.once || mod.until || mod.who === "that") return false;
  if (sure) {
    if (mod.who !== "you" || mod.aimed || mod.cond) return false;
    result.spellsUncounterable = mod.filter;
  }
  const { who = "all", ...rest } = mod;
  return push(result, "costMods", { ...rest, ...(only && rest.strip ? { onlyColored: true } : {}), ...(who === "you" ? {} : { who }) });
}

/** „This turn, spells you cast cost …“, „the next spell you cast this turn costs …“ als Effekt. */
export function costSentence(raw, h) {
  let s = raw.trim().replace(/\.$/, "").replace(/\{X\}/g, "{x}").toLowerCase();
  let m;
  let until = "eot";
  if ((m = s.match(/^until your next turn, (.+)$/))) [until, s] = ["yourNext", m[1]];
  if ((m = s.match(/^(.+?), (.+ spells you cast) this turn (.+)$/)) && /^until end of turn$/.test(m[1])) s = `${m[2]} this turn ${m[3]}`;
  if ((m = s.match(/^the next (.+? spell) and the next (.+? spell) you cast this turn (.+)$/))) {
    const both = [m[1], m[2]].map(words => spellMod(`the next ${words} you cast this turn ${m[3]}`, h));
    return both.every(Boolean) ? both.map(mod => ({ type: "costNow", mod, until })) : null;
  }
  const mod = spellMod(s, h);
  if (!mod || (!mod.now && !mod.until && until === "eot") || mod.eminence || mod.first) return null;
  if (mod.who === "that") {
    if (/target player/.test(s)) return null;
    return [{ type: "costNow", mod, until: mod.until ?? until, that: true }];
  }
  return [{ type: "costNow", mod, until: mod.until ?? until }];
}

const KINDS = { equip: "equip", cycling: "cycling", ninjutsu: "ninjutsu", boast: "boast", exhaust: "exhaust", "power-up": "powerUp", loyalty: "loyalty" };
/** Regeln für Fähigkeiten anderer Karten. */
function abilityLine(line, result, h) {
  let s = line;
  const out = {};
  let m;
  if (/\. this effect can't reduce the mana in that (?:cost|ability's activation cost) to less than one mana$/.test(s)) {
    out.floor = true;
    s = s.replace(/\. this effect can't reduce .+$/, "");
  }
  if ((m = s.match(/^(?:during your turn, )(.+)$/))) [out.cond, s] = [{ kind: "yourTurn" }, m[1]];
  else if ((m = s.match(/^as long as (.+?), (.*abilities .+)$/))) {
    const cond = condOf(m[1], h);
    if (!cond) return false;
    [out.cond, s] = [cond, m[2]];
  }
  if ((m = s.match(/^(equip|unlock|dash|blitz|buyback|warp) costs(?: you pay)? cost (\{\d+\}) less(?: (for each .+))?$/))) {
    const q = m[3]?.replace(/^for each time you've cast your commander /, "for each time you've cast a commander ");
    const end = tail(q ?? "", h);
    if (!end) return false;
    const mod = { ...out, ...change(m[2], "less"), ...end };
    return ["equip", "unlock"].includes(m[1]) ? push(result, "abilityMods", { ...mod, kind: m[1] }) : push(result, "wayMods", { ...mod, way: m[1] });
  }
  if ((m = s.match(/^plotting cards from your hand costs (\{\d+\}) less$/))) return push(result, "abilityMods", { ...change(m[1], "less"), kind: "plot" });
  if ((m = s.match(/^foretelling cards from your hand costs (\{\d+\}) less and can be done on any player's turn$/))) return push(result, "abilityMods", { ...change(m[1], "less"), kind: "foretell", anyTurn: true });
  m = s.match(new RegExp(`^(.+?) costs? (${COST}) (less|more) to activate(?: (unless they're mana abilities))?(,? .+)?$`));
  if (!m) return false;
  const [, who, cost, way, spare] = m;
  const end = (m[5] ?? "").trim().replace(/^, (?=where)/, "");
  const extra = tail(end, h);
  const x = cost === "{x}";
  if (!extra || x !== /^where x/.test(end)) return false;
  Object.assign(out, change(x ? "{1}" : cost, way), extra, spare ? { spareMana: true } : {});
  let text = who;
  if ((m = text.match(/^(.+?) that target (.+)$/))) {
    const aimed = aims(m[2], h);
    if (!aimed) return false;
    Object.assign(out, { aimed });
    text = m[1];
  }
  if (text === "activated abilities") return push(result, "abilityMods", { ...out, who: "all" });
  if (text === "abilities you activate" || text === "abilities you activate that aren't mana abilities") return push(result, "abilityMods", out);
  if (text === "abilities your opponents activate") return push(result, "abilityMods", { ...out, who: "opp" });
  if (text === "~'s equip ability" || text === "~'s equip abilities") return push(result, "abilityMods", { ...out, group: { self: true }, kind: "equip", who: "all" });
  if ((m = text.match(/^enchanted (?:creature|artifact|permanent)'s activated abilities$/)) || /^activated abilities of enchanted (?:creature|artifact|permanent)$/.test(text)) return push(result, "abilityMods", { ...out, group: { host: true }, who: "all" });
  if ((m = text.match(/^([a-z-]+) abilities you activate(?: of other ([a-z]+))?$/)) && KINDS[m[1]]) {
    const group = m[2] ? groupOf(`other ${m[2]}`, h) : null;
    if (m[2] && !group) return false;
    return push(result, "abilityMods", { ...out, kind: KINDS[m[1]], ...(group ? { group } : {}) });
  }
  if ((m = text.match(/^(?:activated|([a-z-]+)) abilities of (.+)$/)) && (!m[1] || KINDS[m[1]])) {
    const kind = m[1] ? { kind: KINDS[m[1]] } : {};
    const inGy = m[2].match(/^(.*?)cards in your graveyard$/);
    if (inGy) {
      const cards = cardKinds(inGy[1] || "cards");
      return cards ? push(result, "abilityMods", { ...out, ...kind, zone: "graveyard", cards }) : false;
    }
    const group = groupOf(m[2], h);
    return group ? push(result, "abilityMods", { ...out, ...kind, group, who: "all" }) : false;
  }
  return false;
}

/** Eigene Kosten der Karte, die costText.js nicht kennt. */
function ownLine(line, result, h) {
  let s = line.replace(/^(?:domain|void|those who came before) — /, "");
  let m;
  let cap = null;
  if ((m = s.match(/^(.+)\. this effect can't reduce the amount of mana ~ costs by more than \{(\d+)\}$/))) [cap, s] = [Number(m[2]), m[1]];
  if ((m = s.match(/^if your life total is less than your starting life total, ~ costs \{x\} less to cast, where x is the difference$/))) return push(result, "costRules", { amount: 1, q: { kind: "tally", what: "lifeGap" } });
  if ((m = s.match(/^during (your turn|turns other than yours), ~ costs (.+)$/))) s = `~ costs ${m[2]} ${m[1] === "your turn" ? "during your turn" : "if it's not your turn"}`;
  if ((m = s.match(/^if (.+?), ~ costs (.+? to cast)$/))) s = `~ costs ${m[2]} if ${m[1]}`;
  if ((m = s.match(new RegExp(`^~ costs (${COST}) less to cast if (.+?) and (${COST}) less to cast if (.+)$`)))) {
    const parts = [[m[1], m[2]], [m[3], m[4]]].map(([cost, cond]) => ({ ...change(cost, "less"), cond: condOf(cond, h) }));
    return parts.every(part => part.cond) ? push(result, "costRules", ...parts) : false;
  }
  if ((m = s.match(/^~ costs (\{\d+\}) less to cast if (.+?)\. it also costs (\{\d+\}) less to cast if (.+)$/))) {
    const parts = [[m[1], m[2]], [m[3], m[4]]].map(([cost, cond]) => ({ ...change(cost, "less"), cond: condOf(cond, h) }));
    return parts.every(part => part.cond) ? push(result, "costRules", ...parts) : false;
  }
  if ((m = s.match(/^~ costs (\d+) life more to cast for each target$/))) return Boolean((result.lifePerTarget = Number(m[1])));
  m = s.match(new RegExp(`^~ costs (${COST}) (less|more) to cast(,? .+)$`));
  if (!m) return false;
  const end = m[3].trim().replace(/^, (?=where)/, "");
  const extra = end === "if it's not your turn" ? { cond: { kind: "notYourTurn" } } : tail(end, h);
  const x = m[1] === "{x}";
  if (!extra || extra.perTarget || x !== /^where x/.test(end)) return false;
  return push(result, "costRules", { ...change(x ? "{1}" : m[1], m[2]), ...extra, ...(cap ? { cap } : {}) });
}

/** „Affinity for artifact creatures“, „Affinity for snow lands“ */
function affinityLine(line, result, h) {
  const m = line.match(/^affinity for (.+)$/);
  if (!m) return false;
  const group = groupOf(`${m[1]} you control`, h);
  return group ? push(result, "costRules", { amount: 1, q: { kind: "tally", what: "group", group } }) : false;
}

/** @param {{spell?: boolean}} options `spell`: Zeile eines Spontanzaubers oder einer Hexerei */
export function discountLine(line, result, h, { spell = false } = {}) {
  const s = line.trim().replace(/\.$/, "").toLowerCase();
  if (!/\bcosts?\b|\b(?:has|have) (?:convoke|improvise|delve|affinity|undaunted)|^affinity/.test(s)) return false;
  const both = s.match(/^(during your turn), (.+?) and ((?:equip )?abilities you(?:r opponents)? activate .+)$/);
  if (both && !spell) {
    const part = {};
    if (abilityLine(`${both[1]}, ${both[3]}`, part, h) && (spellLine(`${both[1]}, ${both[2]}`, result, h) || h.staticLine?.(`${both[1]}, ${both[2]}.`, result))) return push(result, "abilityMods", ...part.abilityMods);
    return false;
  }
  if (ownLine(s, result, h) || affinityLine(s, result, h)) return true;
  return !spell && (spellLine(s, result, h) || abilityLine(s, result, h));
}

export const describeCost = effect => (effect.type === "costNow" ? (effect.mod.help ? `Der nächste Zauber hat ${effect.mod.help}.` : `${effect.mod.once ? "Der nächste passende Zauber kostet" : "Passende Zauber kosten"} ${effect.mod.amount < 0 || effect.mod.plus ? "mehr" : "weniger"}.`) : undefined);

/** „This ability costs {1} less to activate …“ am Ende einer Fähigkeit → { text, costRule } */
export function ownAbilityCost(text, h) {
  const m = text.match(/^(.*?)\s*this ability costs ((?:\{[^}]+\})+) (less|more) to activate(,? .+?)?\.?((?: activate only .+)?)$/i);
  if (!m) return null;
  const end = (m[4] ?? "").trim().toLowerCase().replace(/^, (?=where)/, "");
  if (/^where x is the power of the creature it targets$/.test(end)) return { text: `${m[1]}${m[5]}`, costRule: { amount: 1, targetPower: true } };
  if (/^for each \+1\/\+1 counter on the creature it targets$/.test(end)) return { text: `${m[1]}${m[5]}`, costRule: { amount: 1, targetCounter: "+1/+1" } };
  const extra = tail(end, h);
  const x = /^\{x\}$/i.test(m[2]);
  if (!extra || extra.perTarget || x !== /^where x/.test(end)) return null;
  return { text: `${m[1]}${m[5]}`, costRule: { ...change(x ? "{1}" : m[2], m[3].toLowerCase()), ...extra } };
}
