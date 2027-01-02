/**
 * Kartenpakete 13–20: Satzfamilien. Viele Karten sagen dasselbe mit anderen Worten; hier werden solche Sätze auf Formen
 * zurückgeführt, die das Spiel schon kennt. Letzte Station hinter rareText.js. Wirkungen und Filter stehen in familyEffects.js.
 */
import { lower } from "./popularText.js";
import { waveSentence } from "./waveText.js";

const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50 };
const numOf = word => (/^\d+$/.test(word) ? Number(word) : NUM[word] ?? null);
const LETTERS = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const COLOR = "(?:white|blue|black|red|green)";
const up = text => text[0].toUpperCase() + text.slice(1);
const fam = (what, more = {}) => ({ kind: "fam", what, ...more });

let helpers = null;
/** Die Helfer des Kartenlesers; gesetzt, sobald sie gebaut sind (die Module laden sich gegenseitig). */
export const setFamilyHelpers = h => { helpers = h; };
export const familyHelpers = () => helpers;

// ---------- Zielangaben ----------
const KIN = { aura: "enchantment" };
const COUNTERS = /^(.+?) with (?:an?|one or more) ([a-z]+|[+-]\d\/[+-]\d) counters? on (?:it|them)$/;
/** Zusätze, die `parseTargetSpec` nicht kennt: abtrennen, den Rest lesen lassen, Bedingung anhängen. */
export function familySpec(phrase, parse) {
  const t = phrase.trim().toLowerCase();
  if (!/^(?:another )?target /.test(t)) return null;
  const more = (rest, extra, want) => {
    const spec = parse(rest.trim());
    if (!spec || spec.optional) return null;
    return { ...spec, ...extra, ...(want ? { fam: [...(spec.fam ?? []), want] } : {}) };
  };
  let m;
  // Kontrolleur steht mal vor, mal nach der Bedingung: hinten lesen
  if ((m = t.match(/^(.+?) (you control|an opponent controls|you don't control|your opponents control|defending player controls|that player controls) ((?:that|with|other than) .+)$/))) return parse(`${m[1]} ${m[3]} ${m[2]}`);
  const tail = t.match(/^(.+?)( (?:you control|an opponent controls|you don't control|your opponents control|defending player controls))$/);
  const own = tail?.[2] ?? "";
  const body = tail ? tail[1] : t;
  const on = (rest, extra, want) => more(`${rest}${own}`, extra, want);
  if ((m = body.match(new RegExp(`^(.+?) that(?:'s| is| are|'re) (?:both )?(${COLOR}) (or|and) (${COLOR})$`)))) return on(m[1], m[3] === "or" ? { colors: [LETTERS[m[2]], LETTERS[m[4]]] } : {}, m[3] === "and" ? { allColors: [LETTERS[m[2]], LETTERS[m[4]]] } : null);
  if ((m = body.match(new RegExp(`^(.+?) that(?:'s| is| are|'re) (${COLOR})$`)))) return on(m[1], { colors: [LETTERS[m[2]]] });
  if ((m = body.match(new RegExp(`^((?:another )?target )(.*?)(${COLOR}) (?:or|and|and/or) (${COLOR}) (.+)$`)))) return on(`${m[1]}${m[2]}${m[5]}`, { colors: [LETTERS[m[3]], LETTERS[m[4]]] });
  if ((m = body.match(/^(.+?) that(?:'s| is| are|'re) (attacking|blocking|tapped|untapped|legendary|enchanted|equipped|modified|attacking or blocking)$/))) return parse(m[1].replace(/^((?:another )?target )/, `$1${m[2]} `) + own);
  if ((m = body.match(/^(.+?) that(?:'s| is) attacking alone$/))) return on(m[1], { attacking: true }, { alone: true });
  if ((m = body.match(/^(.+?) that(?:'s| is| are|'re) (?:an? )?(artifact|enchantment|land|creature|planeswalker) or (?:an? )?(artifact|enchantment|land|creature|planeswalker)s?$/))) return on(m[1], { anyTypes: [m[2], m[3]] });
  if ((m = body.match(/^((?:another )?target )commander$/))) return on(`${m[1]}permanent`, { commander: true });
  if ((m = body.match(/^(.+?) that(?:'s| is| are|'re) (?:an? )?(artifact|enchantment|land|creature|token)s?$/))) return on(m[1], m[2] === "token" ? { token: true } : { types: [m[2]] });
  if ((m = body.match(/^(.+?) that(?:'s| is| are|'re) (?:an? )?([a-z]+?)s? (?:or|and\/or) (?:an? )?([a-z]+?)s?$/)) && [m[2], m[3]].every(word => helpers.isSubtype(word))) return on(m[1], { subtypes: [m[2], m[3]] });
  if ((m = body.match(/^(.+?) that(?:'s| is| are|'re) (?:an? )?([a-z]+?)s?$/)) && helpers.isSubtype(m[2])) return on(m[1], { subtypes: [m[2]] });
  if ((m = body.match(/^(.+?) that (?:isn't|aren't) (?:an? )?([a-z]+?)s?$/))) {
    if (LETTERS[m[2]]) return on(m[1], { nonColors: [LETTERS[m[2]]] });
    if (/^(?:artifact|enchantment|land|creature|planeswalker)$/.test(m[2])) return on(m[1], { nonTypes: [m[2]] });
    if (m[2] === "enchanted") return on(m[1], { enchanted: false });
    if (m[2] === "legendary") return on(m[1], { legendary: false });
    if (helpers.isSubtype(m[2])) return on(m[1], { nonSubtypes: [m[2]] });
  }
  if ((m = body.match(/^(.+?) other than (?:~|it)$/))) return on(m[1], { another: true });
  if ((m = body.match(/^(.+?) other than enchanted creature$/))) return on(m[1], {}, { notHost: true });
  if ((m = body.match(/^(.+?) (?:that (?:attacked|has attacked)) this turn$/))) return on(m[1], {}, { attacked: true });
  if ((m = body.match(/^(.+?) that blocked this turn$/))) return on(m[1], {}, { blocked: true });
  if ((m = body.match(/^(.+?) that (?:dealt|has dealt) damage this turn$/))) return on(m[1], {}, { dealt: true });
  if ((m = body.match(/^(.+?) (?:dealt damage this turn|that (?:has been|have been|were|was) dealt damage this turn)$/))) return on(m[1], { damaged: true });
  if ((m = body.match(/^(.+?) (?:you own|that you own)$/))) return on(m[1], { owned: true });
  if ((m = body.match(/^(.+?) blocking (?:or blocked by|or being blocked by) (?:~|it)$/))) return on(m[1], {}, { facing: "both" });
  if ((m = body.match(/^(.+?) blocking (?:~|it)$/))) return on(m[1], {}, { facing: "blocker" });
  if ((m = body.match(/^(.+?) (?:blocked by ~|(?:it's|~ is) blocking)$/))) return on(m[1], {}, { facing: "attacker" });
  if ((m = body.match(/^(.+?) with (?:a|one or more) counters? on (?:it|them)$/))) return on(m[1], { counter: "any" });
  if ((m = body.match(COUNTERS))) return on(m[1], { counter: m[2] });
  if ((m = body.match(/^(.+?) without (?:an?|any) ([a-z]+|[+-]\d\/[+-]\d) counters? on (?:it|them)$/)) || (m = body.match(/^(.+?) that (?:doesn't|don't) have an? ([a-z]+|[+-]\d\/[+-]\d) counter on (?:it|them)$/))) return on(m[1], {}, { noCounter: m[2] });
  if ((m = body.match(/^(.+?) with (?:the )?(?:toughness|greater toughness) greater than (?:its|their) power$/))) return on(m[1], {}, { stout: true });
  if ((m = body.match(/^(.+?) with power equal to (?:its|their) toughness$/))) return on(m[1], {}, { square: true });
  if ((m = body.match(/^(.+?) with (?:the greatest|greatest) (power|toughness) among creatures (on the battlefield|your opponents control|you control)$/))) return on(m[1], {}, { greatest: m[2], among: m[3].startsWith("on") ? "all" : m[3].startsWith("you ") ? "you" : "opp" });
  if ((m = body.match(/^(.+?) with (base )?power and toughness (\d+)\/(\d+)$/)) || (m = body.match(/^((?:another )?target) ()(\d+)\/(\d+) creature$/))) return on(/creature/.test(m[1]) ? m[1] : `${m[1]} creature`, {}, { size: [Number(m[3]), Number(m[4])], ...(m[2] ? { base: true } : {}) });
  if ((m = body.match(/^(.+?) with (power|toughness|mana value) (\d+)$/))) return on(m[1], {}, { exact: m[2] === "mana value" ? "mv" : m[2], n: Number(m[3]) });
  if ((m = body.match(/^(.+?) with (power|toughness|mana value) less than (?:~|it)'s (power|toughness|mana value)$/))) return on(m[1], {}, { below: m[2] === "mana value" ? "mv" : m[2], than: m[3] === "mana value" ? "mv" : m[3] });
  if ((m = body.match(/^(.+?) with the same name as ~$/))) return on(m[1], {}, { sameNameAsSource: true });
  if ((m = body.match(/^(.+?) named ~$/))) return on(m[1], {}, { sameNameAsSource: true });
  if ((m = body.match(/^(.+?) (with|without) ([a-z ]+)$/)) && /creature|permanent|^(?:another )?target [a-z]+$/.test(m[1])) {
    const words = m[3].split(/ (or|and) /);
    const list = words.filter((_, i) => i % 2 === 0);
    if (list.every(word => helpers.isKeyword(word))) return on(m[1], {}, { [m[2] === "with" ? (words[1] === "and" ? "allKeywords" : "anyKeyword") : "noneKeyword"]: list });
  }
  if ((m = body.match(/^((?:another )?target )(unblocked|blocked|face-down|face-up|commander|suspected|goaded|renowned|outlaw|paired) (.+)$/))) return on(`${m[1]}${m[3]}`, m[2] === "commander" ? { commander: true } : {}, m[2] === "commander" ? null : { state: m[2] });
  if ((m = body.match(/^((?:another )?target )(attacking|blocking), (attacking|blocking),? or (tapped|untapped) creature$/))) return on(`${m[1]}creature`, {}, { anyState: [m[2], m[3], m[4]] });
  if ((m = body.match(/^((?:another )?target )(attacking|blocking|tapped) or (tapped|blocked|enchanted|equipped|attacking|blocking) creature$/))) return on(`${m[1]}creature`, {}, { anyState: [m[2], m[3]] });
  if ((m = body.match(/^((?:another )?target )([a-z]+)$/)) && KIN[m[2]]) return on(`${m[1]}${KIN[m[2]]}`, { subtypes: [m[2]] });
  return null;
}

// ---------- Bedingungen ----------
const COND_WORDS = /^(.+?) (?:is|are) (an? )?(.+)$/;
export function familyCondition(raw) {
  const t = String(raw).toLowerCase().trim();
  const h = helpers;
  if (!h) return null;
  const spec = phrase => {
    const found = h.parseTargetSpec(`target ${h.singular(phrase)}`);
    return found?.subtypes?.some(word => !h.isSubtype(word)) ? null : found;
  };
  const again = text => h.condition(text);
  const not = cond => cond && { kind: "fam", what: "not", cond };
  const count = (phrase, who, n, op = "gte") => {
    const what = spec(phrase);
    return n !== null && what && !what.optional ? fam("count", { spec: what, who, n, op }) : null;
  };
  let m;
  if ((m = t.match(/^(?:it|~) was kicked with its ((?:\{[^}]+\})+) kicker$/))) return fam("kickedWith", { cost: m[1] });
  if (/^(?:it|~) was kicked twice$/.test(t)) return { kind: "quantityAtLeast", q: fam("kicks"), n: 2 };
  if (/^~ hasn't dealt damage yet$/.test(t)) return fam("freshBlade");
  if (/^~ is enchanted or equipped$/.test(t)) return fam("geared");
  if (/^~ is modified$|^it's modified$/.test(t)) return fam("selfState", { state: "modified" });
  if ((m = t.match(/^(~|it) (?:is|'s) (attacking|blocking|attacking or blocking|paired with another creature|suspected|goaded|face down|saddled|renowned)$/)) || (m = t.match(/^(it)'s (attacking|blocking|equipped|enchanted|renowned|tapped|untapped)$/))) return fam(m[1] === "~" ? "selfState" : "itState", { state: m[2] });
  if ((m = t.match(/^~ (?:is|'s) an? ([a-z]+)$/)) && h.isSubtype(m[1])) return fam("selfFits", { spec: { kind: "permanent", subtypes: [m[1]] } });
  if ((m = t.match(/^~ isn't an? ([a-z]+)$/)) && h.isSubtype(m[1])) return not(fam("selfFits", { spec: { kind: "permanent", subtypes: [m[1]] } }));
  if ((m = t.match(/^~ (has|doesn't have) ([a-z ]+)$/)) && h.isKeyword(m[2])) return m[1] === "has" ? fam("selfFits", { spec: { kind: "permanent", fam: [{ anyKeyword: [m[2]] }] } }) : not(fam("selfFits", { spec: { kind: "permanent", fam: [{ anyKeyword: [m[2]] }] } }));
  if ((m = t.match(/^~'s (power|toughness) is (\d+) or (greater|more|less)$/)) || (m = t.match(/^(?:her|his|their) (power|toughness) is (\d+) or (greater|more|less)$/))) return fam("selfFits", { spec: { kind: "creature", stat: { of: m[1], op: m[3] === "less" ? "lte" : "gte", n: Number(m[2]) } } });
  if ((m = t.match(/^(?:enchanted|equipped) creature's (power|toughness) is (\d+) or (greater|less)$/))) return { kind: "fact", fact: "hostIs", spec: { kind: "creature", stat: { of: m[1], op: m[3] === "less" ? "lte" : "gte", n: Number(m[2]) } } };
  if ((m = t.match(/^enchanted land is (untapped|tapped)$/))) return { kind: "fact", fact: "hostIs", spec: { kind: "land", tapped: m[1] === "tapped" } };
  if ((m = t.match(/^enchanted land is a basic (plains|island|swamp|mountain|forest)$/))) return { kind: "fact", fact: "hostIs", spec: { kind: "land", basic: true, subtypes: [m[1]] } };
  if (/^~ is attached to a creature$/.test(t)) return { kind: "fact", fact: "hostIs", spec: { kind: "creature" } };
  if (/^~ didn't attack this turn$/.test(t)) return not({ kind: "selfAttacked" });
  if (/^~ attacked or blocked this (?:turn|combat)$|^it attacked or blocked this turn$/.test(t)) return fam("foughtThisTurn", t.startsWith("it") ? { it: true } : {});
  if (/^~ (?:dealt|has dealt) damage to an opponent this turn$/.test(t)) return fam("hitOpponent");
  if ((m = t.match(/^(?:it|that creature|that permanent) (?:is|was) (attacking|blocking|equipped|enchanted|renowned|tapped|untapped|modified|suspected|goaded|saddled|face down|attacking or blocking)$/))) return fam("itState", { state: m[1] });
  if ((m = t.match(/^(?:it|that creature) (?:is|was) enchanted or equipped$/))) return { kind: "anyOf", conds: ["enchanted", "equipped"].map(state => fam("itState", { state })) };
  if ((m = t.match(/^(?:it|that creature|that permanent)(?:'s| is| was) historic$/))) return fam("itFits", { spec: { kind: "permanent", historic: true } });
  if (/^that creature is attacking$|^that creature is blocking$/.test(t)) return fam("itState", { state: t.split(" ").at(-1) });
  // Mehrzahl und Verneinung
  if ((m = t.match(/^you control exactly (\w+) (.+)$/)) && numOf(m[1]) !== null) return count(m[2], "you", numOf(m[1]), "eq");
  if ((m = t.match(/^you control (\w+) or fewer (.+)$/)) && numOf(m[1]) !== null) return count(m[2], "you", numOf(m[1]), "lte");
  if ((m = t.match(/^you control (?:no|fewer than one) other (.+)$/))) return fam("count", { spec: { ...(spec(m[1]) ?? {}), another: true }, who: "you", n: 0, op: "lte", bad: !spec(m[1]) }).bad ? null : fam("count", { spec: { ...spec(m[1]), another: true }, who: "you", n: 0, op: "lte" });
  if ((m = t.match(/^you (?:control no|don't control an?|don't control any) (.+)$/))) return count(m[1], "you", 0, "lte");
  if ((m = t.match(/^(no opponent|your opponents) controls? (?:an? |no )(.+)$/))) return count(m[2], "opp", 0, "lte");
  if ((m = t.match(/^an opponent controls (?:an? )(.+)$/))) return count(m[1], "opp", 1);
  if ((m = t.match(/^(?:any|a) player controls an? (.+)$/))) return count(m[1], "all", 1);
  if ((m = t.match(/^there (?:is|are) (?:an? |(\w+) or more )(?:other )?(.+?)(?: on the battlefield)?$/)) && / on the battlefield$/.test(t)) return count(m[2], "all", m[1] ? numOf(m[1]) : 1);
  if ((m = t.match(/^there are no (.+?) on the battlefield$/))) return count(m[1], "all", 0, "lte");
  if ((m = t.match(/^(defending player|that player|an opponent) controls? (no|an?|\w+ or more|\w+ or fewer) (.+)$/))) {
    const word = m[2].split(" ")[0];
    return count(m[3], m[1].startsWith("def") ? "defending" : m[1].startsWith("that") ? "subject" : "opp", word === "no" ? 0 : numOf(word), word === "no" || /fewer/.test(m[2]) ? "lte" : "gte");
  }
  if ((m = t.match(/^you control an? (.+?) or (?:an? )?(.+)$/))) {
    const whole = count(`${m[1]} or ${m[2]}`, "you", 1);
    if (whole) return whole;
    const both = [count(m[1], "you", 1), count(m[2], "you", 1)];
    if (both.every(Boolean)) return { kind: "anyOf", conds: both };
    return null;
  }
  if ((m = t.match(/^you control (an?|\w+ or more) (.+)$/))) return count(m[2], "you", numOf(m[1].split(" ")[0]));
  if ((m = t.match(/^your team controls another (.+)$/))) return again(`you control another ${m[1]}`);
  // Spieler und Zug
  if (/^(?:there is no monarch|no player is the monarch)$/.test(t)) return fam("noMonarch");
  if (/^that player is the monarch$/.test(t)) return fam("subjectMonarch");
  if ((m = t.match(/^that player has (\w+) or (fewer|more) cards in (?:their )?hand$/)) && numOf(m[1])) return fam("subjectHand", { n: numOf(m[1]), op: m[2] === "more" ? "gte" : "lte" });
  if (/^that player has more cards in hand than you$/.test(t)) return fam("subjectHand", { op: "gt", n: null });
  if ((m = t.match(/^(?:an opponent|a player) has (no|\w+ or fewer|\w+ or more) cards in (?:their )?hand$/))) return fam("someHand", { who: t.startsWith("an") ? "opp" : "all", n: m[1] === "no" ? 0 : numOf(m[1].split(" ")[0]) ?? 99, op: /more/.test(m[1]) ? "gte" : "lte" });
  if (/^you (?:haven't cast a spell|didn't cast a spell)(?: this turn)$/.test(t)) return fam("casts", { n: 0, op: "lte" });
  if (/^no creatures attacked this turn$/.test(t)) return not(fam("anyoneAttacked"));
  if (/^you didn't attack with a creature this turn$|^you didn't attack this turn$/.test(t)) return not({ kind: "fact", fact: "attacked" });
  if (/^you gained or lost life this turn$/.test(t)) return fam("lifeMoved");
  if ((m = t.match(/^an opponent (?:cast|has cast) an? (white|blue|black|red|green) spell this turn$/))) return null;
  if (/^a library has (\w+) or fewer cards in it$/.test(t)) return fam("library", { n: numOf(t.split(" ")[3]) ?? 0 });
  if (/^you control more creatures than (?:attacking player|each opponent|defending player|that player)$/.test(t)) return fam("moreCreatures", { than: /each/.test(t) ? "each" : /defending/.test(t) ? "defending" : "active" });
  if (/^(?:it|that creature|that permanent)(?:'s| is| was| has| had) /.test(t)) {
    const body = t.replace(/^(?:it|that creature|that permanent)(?:'s| is| was) (?:an? )?/, "").replace(/^(?:it|that creature|that permanent) (?:has|had) /, "with ");
    const kind = /permanent/.test(t) ? "permanent" : "creature";
    let what = null;
    if (/^with /.test(body)) what = spec(`permanent ${body}`);
    else if (new RegExp(`^${COLOR}$`).test(body)) what = spec(`${body} permanent`);
    else if (new RegExp(`^${COLOR} or ${COLOR}$`).test(body)) what = spec(`${body} permanent`);
    else if (!/\bcard\b|\bspell\b/.test(body) && /^[a-z -]+$/.test(body)) what = spec(body);
    if (what && !what.ctrl) return fam("itFits", { spec: kind === "permanent" || what.kind !== "creature" ? what : what });
  }
  if ((m = t.match(/^(?:that creature's|its|that permanent's) (power|toughness|mana value) (?:is|was) (\d+) or (greater|less|more)$/))) return fam("itFits", { spec: { kind: "permanent", ...(m[1] === "mana value" ? { mv: { op: m[3] === "less" ? "lte" : "gte", n: Number(m[2]) } } : { stat: { of: m[1], op: m[3] === "less" ? "lte" : "gte", n: Number(m[2]) } }) } });
  if (COND_WORDS.test("")) return null;
  return null;
}

// ---------- Mengen ----------
export function familyQuantity(t, parseSpec) {
  const h = helpers;
  if (!h) return null;
  const q = (what, more = {}) => ({ kind: "fam", what, ...more });
  const again = text => h.parseQuantity(text, parseSpec);
  let m;
  if (/^the number of basic land types? among lands you control$/.test(t)) return { kind: "domain" };
  if ((m = t.match(/^the number of times? (?:it|~) was kicked$/))) return q("kicks");
  if (/^the number of creatures? blocking (?:it|~|that creature)$/.test(t)) return q("blockers", { ref: /~/.test(t) ? "self" : "it" });
  if (/^the number of creatures? blocking (?:it|~) beyond the first$/.test(t)) return q("blockers", { ref: "self", minus: 1 });
  if (/^the number of creatures? in your party$/.test(t)) return { kind: "party" };
  if (/^the number of (?:of )?its colors$/.test(t)) return q("colorsOfIt");
  if (/^the number of (?:of )?(?:that spell's colors|colors that spell is)$/.test(t)) return q("colorsOfIt");
  if (/^the amount of mana spent to cast (?:~|it|that spell)$/.test(t)) return { kind: "fan", what: "spentOnIt", ...(/spell$/.test(t) ? {} : { own: true }) };
  if ((m = t.match(/^the total number of cards in all players' hands$/))) return q("allHands");
  if (/^the number of cards in (?:each|all) players?'s? hands?$/.test(t)) return q("allHands");
  if ((m = t.match(/^(\d+|one|two|three|seven|20) minus the number of cards in (?:their|that player's) hand$/)) && numOf(m[1])) return q("minusHand", { n: numOf(m[1]) });
  if ((m = t.match(/^(\d+|one|two|three|four) plus (the (?:total )?(?:number|greatest|amount|total|sacrificed|mana value) .+)$/)) && numOf(m[1])) {
    const inner = again(m[2]);
    return inner ? q("plus", { n: numOf(m[1]), q: inner }) : null;
  }
  if ((m = t.match(/^(the number of .+?) plus (the number of .+)$/))) {
    const both = [again(m[1]), again(m[2])];
    return both.every(Boolean) ? q("sum", { qs: both }) : null;
  }
  if (/^(?:the number of )cards? named ~ in all graveyards$|^the number of cards? named ~ in each graveyard$/.test(t)) return q("namedAllGraves");
  if ((m = t.match(/^the number of cards? named ([^~]+?) in (?:all|each) graveyards?$/))) return q("namedAllGraves", { name: m[1] });
  if (/^the number of (?:other )?(?:creatures?|permanents?) (?:you control )?named ~(?: you control)?$/.test(t)) return q("namedOwn", { other: /other/.test(t) });
  if (/^the number of (?:other )?(?:creatures?|permanents?)(?: on the battlefield)? named ~(?: on the battlefield)?$/.test(t)) return q("namedAll", { other: /other/.test(t) });
  if ((m = t.match(/^the number of (?:lands?) you control named (.+)$/))) return q("namedLand", { name: m[1] });
  if (/^the number of creature types among (?:non-[a-z]+ )?creatures you control$/.test(t)) return null;
  if (/^the number of different powers? among creatures you control$/.test(t)) return q("powersAmong");
  if (/^the (?:greatest|highest) mana value among cards in your graveyard$/.test(t)) return q("graveTop");
  if (/^your starting life total$/.test(t)) return q("startLife");
  if (/^the (?:total )?number of (?:instant and sorcery|instant and\/or sorcery) cards you own in exile and in your graveyard$/.test(t)) return q("spellsGone");
  if (/^the number of colors? among permanents you control$/.test(t)) return { kind: "colorsAmong" };
  if (/^the number of (?:players|player) being attacked$/.test(t)) return q("playersAttacked");
  if ((m = t.match(/^the number of (?:players|player)$/))) return q("players");
  if (/^the number of other opponents?$/.test(t)) return q("otherOpponents");
  if (/^the number of opponents? who (?:was|were) dealt damage this turn$/.test(t)) return q("opponentsHurt");
  if (/^the number of opponents? who controls? (?:fewer|more) creatures than you$/.test(t)) return q("opponentsBy", { more: /more/.test(t) });
  if ((m = t.match(/^the number of graveyards? with (\w+) or more cards in (?:it|them)$/)) && numOf(m[1])) return q("fullGraves", { n: numOf(m[1]) });
  if (/^the number of cards? in your library$/.test(t)) return q("library");
  if (/^the number of (?:noncreature, nonland) cards? in your graveyard$/.test(t)) return q("graveNon", { types: ["creature", "land"] });
  if (/^the number of attacking creatures?$/.test(t)) return { kind: "attacking" };
  if (/^the number of creatures? attacking you$/.test(t)) return { kind: "fan", what: "attackingYou" };
  if (/^the number of spells? cast this turn$|^the number of other spells? cast this turn$/.test(t)) return q("allCasts", { minus: /other/.test(t) ? 1 : 0 });
  if ((m = t.match(/^the number of cards? your opponents own in exile$/))) return q("theirExile");
  if ((m = t.match(/^the number of (.+?) (?:target (player|opponent)|that (?:player|creature's controller)|they) controls?$/)) && !/target/.test(t)) {
    const spec = h.groupSpec(m[1]);
    return spec ? q("subjectCount", { spec }) : null;
  }
  if ((m = t.match(/^(?:the )?greatest number of creatures you control that have a creature type in common$/))) return q("kinMost");
  if ((m = t.match(/^the number of (.+?) on the battlefield$/))) {
    const spec = h.groupSpec(m[1].replace(/^other /, ""));
    return spec ? { kind: "count", spec: { ...spec, ...(/^other /.test(m[1]) ? { another: true } : {}) }, who: "all" } : null;
  }
  if ((m = t.match(/^the number of (.+)$/)) && / you control\b/.test(m[1])) {
    const spec = h.groupSpec(m[1].replace(/^other /, ""));
    return spec ? { kind: "count", spec: { ...spec, ...(/^other /.test(m[1]) ? { another: true } : {}) }, who: "you" } : null;
  }
  return null;
}

// ---------- Auslöser ----------
export function familyTrigger(condition, h) {
  const again = text => h.triggerEvent("Whenever", text);
  let m;
  if ((m = condition.match(new RegExp(`^you cast a spell that's both (${COLOR}) and (${COLOR})$`)))) {
    const found = again("you cast a spell");
    return found && { ...found, needs: fam("subjectColors", { all: [LETTERS[m[1]], LETTERS[m[2]]] }) };
  }
  if ((m = condition.match(new RegExp(`^you cast a spell that's ((?:${COLOR}, )*)(?:or )?(${COLOR})(?:,? or (${COLOR}))?$`)))) {
    const found = again("you cast a spell");
    return found && { ...found, needs: fam("subjectColors", { any: [...m[1].split(", ").filter(Boolean), m[2], m[3]].filter(Boolean).map(word => LETTERS[word]) }) };
  }
  if (/^you cast a creature spell that has an adventure$/.test(condition)) {
    const found = again("you cast a creature spell");
    return found && { ...found, needs: fam("subjectAdventure") };
  }
  if (/^you cast a spell you don't own$/.test(condition)) {
    const found = again("you cast a spell");
    return found && { ...found, needs: fam("subjectForeign") };
  }
  if ((m = condition.match(/^you attack with your commander$/))) return again("your commander attacks");
  return null;
}

// ---------- Ganze Zeilen ----------
export function familyLine(line, result, h) {
  const raw = line.trim();
  const text = raw.replace(/\.$/, "");
  const s = lower(line);
  let m;
  if ((m = raw.match(new RegExp(`^whenever you cast an? (${COLOR}) spell or an? (plains|island|swamp|mountain|forest) you control enters, (.+)$`, "i")))) return [`Whenever you cast a ${m[1]} spell, ${m[3]}`, `Whenever a ${m[2]} you control enters, ${m[3]}`];
  if (/^you may have ~ assign its combat damage as though it weren't blocked$/.test(s)) return [`Whenever ~ becomes blocked, you may have ~ assign its combat damage this turn as though it weren't blocked.`];
  if ((m = text.match(/^if ~ was kicked with its (\S+) kicker, it enters with (.+? \+1\/\+1 counters?) on it and with (.+)$/i))) return [`If ~ was kicked with its ${m[1]} kicker, it enters with ${m[2]} on it.`, `As long as ~ was kicked with its ${m[1]} kicker, ~ has ${m[3]}${/"$/.test(m[3]) ? "" : "."}`];
  // „As long as X, ~ gets … . Otherwise, it gets …“
  if ((m = text.match(/^(enchanted creature (?:gets|has) .+?) as long as (it's .+?)\. otherwise, it (gets .+)$/i))) return [`${m[1]} as long as enchanted creature is${m[2].slice(4)}.`, `Enchanted creature ${m[3]} as long as enchanted creature isn't${m[2].slice(4)}.`];
  if ((m = text.match(/^((?:each|all) .+?) that's an? ([a-z]+) or an? ([a-z]+) (gets?|ha(?:s|ve)) (.+)$/i)) && /you control$/i.test(m[1]) && h.isSubtype(m[2].toLowerCase())) return [`${up(m[2])}s and ${up(m[3])}s you control ${m[4] === "gets" ? "get" : "have"} ${m[5]}.`];
  return null;
}

// ---------- Sätze ----------
const ODD = /(?<![\d/])[+-](?:\d+)\/[+-](?:\d+) counters?\b/i;
/** `kind: "+1/+1"` in allen verschachtelten Wirkungen austauschen. */
const swapKind = (value, kind) => (Array.isArray(value) ? value.map(item => swapKind(item, kind)) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, (key === "kind" || key === "counter") && item === "+1/+1" ? kind : swapKind(item, kind)])) : value);

const active = new Set(); // andere Leser drehen Sätze zurück („… until end of turn“ → „Until end of turn, …“): kein Kreisverkehr
export function familySentence(raw, specs, h) {
  const key = lower(raw);
  if (active.has(key)) return null;
  active.add(key);
  try {
    const mark = specs.length;
    const found = readSentence(raw, specs, h);
    if (found) return found;
    specs.length = mark;
    return waveSentence(raw, specs, h);
  } finally {
    active.delete(key);
  }
}

function readSentence(raw, specs, h) {
  const text = raw.trim().replace(/\.$/, "");
  const s = lower(raw);
  const mark = specs.length;
  const fail = () => {
    specs.length = mark;
    return null;
  };
  const again = next => h.parseSentence(up(next), specs) ?? fail();
  /** Mehrere Sätze nacheinander; nur wenn alle verstanden sind. */
  const chain = (...parts) => {
    const out = [];
    for (const part of parts) {
      const found = h.parseSentence(up(part), specs);
      if (!found) return fail();
      out.push(...found);
    }
    return out;
  };
  /** „one or two targets“: das erste Ziel ist Pflicht. */
  const atLeastOne = found => {
    if (found && specs[mark]) {
      specs[mark] = { ...specs[mark] };
      delete specs[mark].optional;
    }
    return found;
  };
  let m;

  // ---------- Marken wie +0/+1, +1/+2, +2/+2 ----------
  const odd = text.match(ODD)?.[0].split(" ")[0];
  if (odd && !/^[+-]1\/[+-]1$/.test(odd) && !/^-0\/-1$/.test(odd) && !/[+-]1\/[+-]1 counter/.test(text)) {
    const found = again(text.replaceAll(odd, "+1/+1"));
    return found && /"\+1\/\+1"/.test(JSON.stringify(found)) ? swapKind(found, odd) : fail();
  }

  // ---------- „Until end of turn, …“ vorn ----------
  if ((m = text.match(/^until end of turn, (.+)$/i)) && !/^(?:when|whenever|if|you may|for each|damage|any time|you can|each player|that player can't)\b/i.test(m[1])) {
    const body = m[1];
    const end = " until end of turn";
    // Eine angehängte Fähigkeit in Anführungszeichen bleibt am Satzende
    const where = body.match(/^(.+?)(, where x is .+)$/i);
    const direct = h.parseSentence(up(where ? `${where[1]}${end}${where[2]}` : `${body}${end}`), specs);
    if (direct) return direct;
    specs.length = mark;
    if (!/"/.test(body)) {
      const both = body.match(/^(.+? (?:gets?|gains?|has|have|loses?|becomes?) .+?),? and ((?:(?:all |each )?other |another |up to one |target |creatures |each |all )?.+? (?:gets?|gains?|has|have|loses?|becomes?|is|are) .+)$/i);
      if (both) {
        const found = chain(`${both[1]}${end}`, `${both[2]}${end}`);
        if (found) return found;
      }
      // „gets +1/+1 for each … and gains reach“
      if ((m = body.match(/^(.+?) (gets? .+?) and (gains? .+|ha(?:s|ve) .+)$/i))) {
        const found = chain(`${m[1]} ${m[2]}${end}`, `${/^(?:target|up to|another target)/i.test(m[1]) ? "It" : m[1]} ${m[3]}${end}`);
        if (found) return found;
      }
    } else if ((m = body.match(/^(.+?) (gets? [^"]+?),? and (gains? .+)$/i))) {
      const found = chain(`${m[1]} ${m[2]}${end}`, `${/^(?:target|up to|another target)/i.test(m[1]) ? "It" : m[1]} ${m[3]}${end}`);
      if (found) return found;
    }
    return fail();
  }
  if ((m = text.match(/^(target .+?) gets ([+-]\d+\/[+-]\d+) until end of turn for each (.+?) and gains ([a-z ,]+?)(?: until end of turn)?$/i))) return chain(`${m[1]} gets ${m[2]} until end of turn for each ${m[3]}`, `It gains ${m[4]} until end of turn`);
  if ((m = s.match(/^(.+?) has base (power|toughness) (\d+)(?: and gains ([a-z ,]+))? until end of turn$/)) && !/and toughness/.test(s)) {
    const t = /^~$|^it$/.test(m[1]) ? "self" : h.addTarget(specs, m[1]);
    if (t === null) return fail();
    const out = [{ type: "famBase", ...(t === "self" ? { self: true } : { t }), stat: m[2], n: Number(m[3]) }];
    if (!m[4]) return out;
    const gains = h.parseSentence(`${t === "self" ? "~" : "It"} gains ${m[4]} until end of turn`, specs);
    return gains ? [...out, ...gains] : fail();
  }

  // ---------- Schaden ----------
  if ((m = s.match(/^~ deals (\d+|x) damage to (any target|target .+?)(?:,)? and (\d+|x) damage to (.+)$/)) || (m = s.match(/^~ deals (\d+|x) damage to (.+?) and (\d+|x) damage to (.+)$/))) {
    const where = m[4].match(/^(.+?)(, where x is .+)$/);
    const second = where ? where[1] : m[4];
    const tail = where?.[2] ?? "";
    const aim = second.replace(/^any other target$/, "another any target").replace(/^its controller$/, "that creature's controller");
    return chain(`~ deals ${m[1]} damage to ${m[2]}${m[1] === "x" ? tail : ""}`, `~ deals ${m[3]} damage to ${aim}${m[3] === "x" ? tail : ""}`);
  }
  if ((m = s.match(/^~ deals (\d+|x) damage to (any target|target .+?), (\d+) damage to another target(.*?), and (\d+) damage to a third target(?:.*?)$/))) return chain(`~ deals ${m[1]} damage to ${m[2]}`, `~ deals ${m[3]} damage to ${m[4] ? `another target${m[4]}` : "another any target"}`, `~ deals ${m[5]} damage to ${m[4] ? `another target${m[4]}` : "another any target"}`);
  if ((m = s.match(/^(~ deals (?:\d+|x) damage) to (?:another any target|any other target)$/))) {
    const found = h.parseSentence(`${m[1]} to any target`, specs);
    if (!found || specs.length !== mark + 1) return fail();
    if (mark > 0) specs[mark] = { ...specs[mark], notSame: [...Array(mark).keys()] };
    return found;
  }
  if ((m = s.match(/^(.+? deals? (?:\d+|x) damage) to the player or planeswalker (?:it's|~ is|he's|she's) attacking$/))) return again(`${m[1]} to defending player`);
  if ((m = s.match(/^(.+? deals? (\d+|x) damage) to the player or planeswalker that creature is attacking$/))) return [{ type: "famHitDefender", n: m[2] === "x" ? "X" : Number(m[2]), of: "subject" }];
  if ((m = s.match(/^(.+? deals? (?:\d+|x) damage) to target (player|opponent) or planeswalker and each creature (?:that player or that planeswalker's controller controls|they control)$/))) {
    specs.push({ kind: m[2] === "opponent" ? "opponentOrPlaneswalker" : "playerOrPlaneswalker" });
    const n = m[1].match(/(\d+|x) damage$/)[1];
    return [{ type: "famSweep", t: specs.length - 1, n: n === "x" ? "X" : Number(n), types: ["creature"] }];
  }
  if ((m = s.match(/^~ deals (\d+|x) damage to target player and each creature and planeswalker they control$/))) {
    specs.push({ kind: "player" });
    return [{ type: "famSweep", t: specs.length - 1, n: m[1] === "x" ? "X" : Number(m[1]), types: ["creature", "planeswalker"] }];
  }
  if ((m = s.match(/^(~|it) deals (\d+|x) damage to each (.*?)creature target (player|opponent) controls$/))) {
    const spec = h.parseTargetSpec(`target ${m[3]}creature`);
    if (!spec) return null;
    specs.push({ kind: m[4] });
    return [{ type: "famSweep", t: specs.length - 1, n: m[2] === "x" ? "X" : Number(m[2]), spec, spareOwner: true }];
  }
  if ((m = s.match(/^~ deals (\d+|x) damage to each other player$/))) return again(`~ deals ${m[1]} damage to each opponent`);
  if ((m = s.match(/^~ deals (\d+) damage to each of one or two (target.*)$/))) return atLeastOne(again(`~ deals ${m[1]} damage to each of up to two ${m[2]}`));
  if ((m = s.match(/^~ deals (\d+|x) damage to (?:that spell's|that spell or ability's|target spell's) controller$/))) {
    if (/target spell's/.test(s)) specs.push({ kind: "spell" });
    return [{ type: "famHitController", n: m[1] === "x" ? "X" : Number(m[1]), ...(/target spell's/.test(s) ? { t: specs.length - 1 } : {}) }];
  }
  if ((m = s.match(/^~ deals (\d+|x) damage to enchanted (?:creature|artifact|land|permanent|enchantment)'s controller$/))) return [{ type: "famHitHostOwner", n: m[1] === "x" ? "X" : Number(m[1]) }];
  if ((m = s.match(/^~ deals x damage divided as you choose among any number of (target.+?s)(?: as you cast ~)?(, where x is .+)?$/))) {
    const one = m[1] === "targets" ? "any target" : m[1].replace(/^target /, "");
    const spec = one === "any target" ? { kind: "any" } : h.groupSpec(one);
    if (!spec || spec.optional) return null;
    const found = m[2] ? h.parseQuantity(m[2].slice(", where x is ".length).replace(/ as you cast ~$/, ""), phrase => h.parseTargetSpec(phrase)) : null;
    if (m[2] && !found) return null;
    const at = specs.length;
    for (let i = 0; i < 6; i += 1) specs.push({ ...spec, optional: true, limitGroup: at });
    return [{ type: "famSplit", ts: [0, 1, 2, 3, 4, 5].map(i => at + i), n: "X", ...(found ? { xRef: found } : {}) }];
  }
  if ((m = s.match(/^~ deals damage to (.+?) equal to (.+)$/))) {
    const found = h.parseSentence(`~ deals X damage to ${m[1]}, where X is ${m[2]}`, specs);
    if (found) return found;
    specs.length = mark;
  }

  // ---------- Kampf und Biss ----------
  if (/^(?:you may )?have (?:it|~) assign its combat damage this turn as though it weren't blocked$/.test(s)) return [{ type: "famSlip", ...(s.startsWith("you") ? { may: true } : {}) }];
  if ((m = s.match(/^(target .+?) deals damage equal to twice its power to (target .+)$/)) || (m = s.match(/^(target .+?) deals damage equal to its power to (target .+)$/))) {
    const from = h.addTarget(specs, m[1]);
    const to = from === null ? null : h.addTarget(specs, m[2]);
    return to === null ? fail() : [{ type: "bite", from, to, ...(/twice/.test(s) ? { times: 2 } : {}) }];
  }
  if ((m = s.match(/^((?:another )?target .+?) fights ((?:another |up to one (?:other )?)?target .+)$/))) {
    const a = h.addTarget(specs, m[1]);
    const b = a === null ? null : h.addTarget(specs, m[2]);
    return b === null ? fail() : [{ type: "fight", a, b }];
  }
  if ((m = s.match(/^all creatures able to block (?:it|that creature|target creature|~) (?:this turn )?do so(?: this turn)?$/)) && (mark > 0 || /target|~/.test(s))) return [{ type: "famLure", ...(/~/.test(s) ? { self: true } : /target creature/.test(s) ? { t: specs.push({ kind: "creature" }) - 1 } : { t: 0 }) }];

  // ---------- Marken ----------
  if ((m = text.match(/^put (.+? counters?) on (.+?),? and (an? .+? counter|two .+? counters) on (.+)$/i)) && !/ and /i.test(m[1])) return chain(`Put ${m[1]} on ${m[2]}`, `Put ${m[3]} on ${m[4]}`);
  if ((m = s.match(/^(put an? .+? counter on) each of one or two (target .+)$/))) return atLeastOne(again(`${m[1]} each of up to two ${m[2]}`));
  if ((m = s.match(/^put an? ([+-]1\/[+-]1) counter on (target .+?), two \1 counters on another target .+?, and three \1 counters on a third target .+$/))) return chain(`Put a ${m[1]} counter on ${m[2]}`, `Put two ${m[1]} counters on another ${m[2]}`, `Put three ${m[1]} counters on another ${m[2]}`);

  // ---------- Leben und Karten je … ----------
  if ((m = text.match(/^(.+?) (gains|draws) (\d+ life|an? cards?), then \2 (.+ for each .+)$/i))) return chain(`${m[1]} ${m[2]} ${m[3]}`, `${/^target/i.test(m[1]) ? "That player" : m[1]} ${m[2]} ${m[4]}`);
  if ((m = s.match(/^(you gain|target player gains|each opponent loses|you lose|target opponent loses|that player loses|you draw|draw|you mill|target player draws) (\d+|an?|two|three|four) (life|cards?) for each (.+)$/))) {
    const n = numOf(m[2]);
    const q = h.parseQuantity(`the number of ${m[4]}`, phrase => h.parseTargetSpec(phrase));
    const target = m[4].match(/^(.+?) target (player|opponent) controls$/);
    const spec = target ? h.groupSpec(target[1]) : null;
    const inner = (q || spec) && h.parseSentence(up(`${m[1]} ${m[3] === "life" ? "X life" : "X cards"}`), specs);
    if (!inner || inner.length !== 1) return fail();
    if (q) return [{ ...inner[0], xRef: n === 1 ? q : { ...q, mult: (q.mult ?? 1) * n } }];
    specs.push({ kind: target[2] });
    return [{ ...inner[0], xRef: { kind: "fam", what: "targetCount", spec, t: specs.length - 1, ...(n > 1 ? { mult: n } : {}) } }];
  }

  // „Return up to one target artifact card and up to one target enchantment card from your graveyard to …“
  if ((m = text.match(/^return ((?:up to one )?target .+? cards?)((?:, up to one target [a-z ,]+? cards?)*),? and (up to one target .+? cards?) from your graveyard (to (?:your hand|the battlefield)(?: tapped)?)(?:, then (discard a card))?$/i))) {
    const out = [];
    for (const part of [m[1], ...m[2].split(", ").filter(Boolean), m[3]]) {
      const at = h.addTarget(specs, `${part.toLowerCase().replace(/cards$/, "card")} from your graveyard`);
      if (at === null) return fail();
      out.push({ type: "reanimate", t: at, to: /hand/.test(m[4]) ? "hand" : "battlefield", counters: 0, ...(/tapped/.test(m[4]) ? { tapped: true } : {}) });
    }
    return m[5] ? [...out, { type: "discard", who: { k: "you" }, n: 1 }] : out;
  }
  if ((m = text.match(/^return target (.+? card) or (.+? card) from your graveyard (to your hand|to the battlefield)$/i))) {
    const filters = [m[1], m[2]].map(part => h.parseCardFilter?.(part));
    if (!filters.every(filter => filter && !filter.subtypes?.some(word => !h.isSubtype(word) && word !== "ugin"))) return null;
    specs.push({ kind: "gyFilter", zone: "you", filter: { anyOf: filters } });
    return [{ type: "reanimate", t: specs.length - 1, to: /hand/.test(m[3]) ? "hand" : "battlefield", counters: 0 }];
  }
  // ---------- Bibliothek und Friedhof nach Namen ----------
  if ((m = text.match(/^you may search your library and\/or graveyard for (?:a card named (.+?)|an? (.+?) card), reveal it, (?:and|then) put it into your hand$/i))) {
    const filter = m[2] ? h.parseCardFilter?.(`${m[2]} card`) ?? null : null;
    return m[1] || filter ? [{ type: "famFetch", ...(m[1] ? { name: m[1].toLowerCase() } : { filter }), zones: ["library", "graveyard"], to: "hand" }] : null;
  }
  if (/^if you search your library this way, shuffle$/.test(s)) return [{ type: "famNothing" }];
  if ((m = s.match(/^(?:the owner of (target .+?)|(target .+?)'s owner) puts? it on (?:their choice of )?the top or bottom of their library$/))) {
    const t = h.addTarget(specs, m[1] ?? m[2]);
    return t === null ? fail() : [{ type: "famTuck", t, where: "ends" }];
  }
  if ((m = s.match(/^(?:the owner of (target .+?)|(target .+?)'s owner) puts? it into their library (second|third) from the top or on the bottom$/))) {
    const t = h.addTarget(specs, m[1] ?? m[2]);
    return t === null ? fail() : [{ type: "famTuck", t, where: m[3] === "second" ? "second" : "third" }];
  }
  if ((m = s.match(/^(?:the owner of (target .+?)|(target .+?)'s owner) shuffles? it into their library(?:, then draws (a|two|three) cards?)?$/))) {
    const t = h.addTarget(specs, m[1] ?? m[2]);
    return t === null ? fail() : [{ type: "famTuck", t, where: "shuffle", ...(m[3] ? { draw: numOf(m[3]) } : {}) }];
  }
  if ((m = s.match(/^exile target (?:([a-z ]+?) )?card from (?:an opponent's|target opponent's) graveyard$/))) {
    const filter = m[1] ? h.parseCardFilter?.(`${m[1]} card`) ?? null : {};
    if (!filter) return null;
    specs.push({ kind: "gyFilter", zone: "opp", filter });
    return h.parseSentence("Exile that card", specs) ?? fail();
  }
  if ((m = s.match(/^(?:you may )?put a card an opponent owns from exile into that player's graveyard$/))) return [{ type: "famProcess", ...(s.startsWith("you may") ? { may: true } : {}) }];
  if ((m = s.match(/^(you may (?:put|reveal)) an? (.+?) card and\/or an? (.+?) card from among them(?: and put (?:them|the revealed cards|those cards))? (into your hand|onto the battlefield( tapped)?)$/))) return chain(`${m[1]} a ${m[2]} card from among them${/reveal/.test(m[1]) ? " and put it" : ""} ${m[4]}`, `${m[1]} a ${m[3]} card from among them${/reveal/.test(m[1]) ? " and put it" : ""} ${m[4]}`);

  // ---------- Länder umwandeln ----------
  if ((m = s.match(/^(target land(?: you control)?) becomes the basic land type of your choice until end of turn$/))) {
    const t = h.addTarget(specs, m[1]);
    return t === null ? fail() : [{ type: "famLandType", t }];
  }
  // ---------- „if … instead“ am Ende eines Satzes mit „gets“ ----------
  if ((m = text.match(/^(target .+? gets [+-]\d+\/[+-]\d+ until end of turn) if (its .+|it's .+|it has .+)$/i))) {
    const cond = h.condition(m[2]);
    const t = h.addTarget(specs, m[1].match(/^(target .+?) gets/i)[1]);
    const size = m[1].match(/gets ([+-]\d+)\/([+-]\d+)/);
    return cond && t !== null ? [{ type: "ifCond", cond, effects: [{ type: "pump", t, p: Number(size[1]), th: Number(size[2]) }] }] : fail();
  }
  return null;
}
