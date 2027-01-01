/**
 * Kartenpaket 10: X/X-Spielsteine, „half …“, Ward mit anderen Kosten, Handkarten ins Spiel, „you own“ und
 * Einzeltexte der meistgespielten Karten. Wird von popularText.js als letzte Station gefragt.
 */
import { parseQuantity } from "./quantity.js";
import { parseToll } from "./laterText.js";
import { countWord, filterOf, lower } from "./popularText.js";
import { peakCondition, peakEarly, peakTrigger } from "./peakText.js";
import { describeGem, gemCondition, gemEarly, gemSentence, gemWhole } from "./gemText.js";

const COUNT = "(an?|one|two|three|four|five|six|x)";
const clean = raw => raw.trim().replace(/\.$/, "");
const up = text => text[0].toUpperCase() + text.slice(1);

/** Handelnde Person am Satzanfang → `who`; Ziele werden dabei angelegt. */
function whoOf(words, specs, h) {
  if (words === "you") return { k: "you" };
  if (words === "each player") return { k: "each" };
  if (words === "each opponent") return { k: "eachOpp" };
  if (words === "defending player") return { k: "defending" };
  if (/^target (?:player|opponent)$/.test(words)) {
    const t = h.addTarget(specs, words);
    return t === null ? null : { k: "target", t };
  }
  if (words === "that player") {
    const last = specs.length - 1;
    if (last >= 0) return ["player", "opponent"].includes(specs[last].kind) ? { k: "target", t: last } : null;
    return h.pronoun() ? { k: "subject" } : null;
  }
  return null;
}
const WHO = "(you|each player|each opponent|defending player|that player|target player|target opponent)";
const quantity = (text, h) => h.parseQuantity(text, phrase => h.parseTargetSpec(phrase)) ?? fanQuantity(text);

function fanQuantity(text) {
  const t = text.toLowerCase().trim();
  let m;
  if (t === "the mana value of the exiled card" || t === "the exiled card's mana value") return { kind: "fan", what: "exiledWithMv" };
  if (t === "the number of creatures attacking you") return { kind: "fan", what: "attackingYou" };
  if (/^the amount of mana spent to cast that spell$/.test(t)) return { kind: "fan", what: "spentOnIt" };
  if ((m = t.match(/^(?:its|that creature's|that permanent's|that card's|that spell's) (power|toughness|mana value)$/))) return { kind: "stat", ref: "subject", stat: m[1] === "mana value" ? "mv" : m[1] };
  if ((m = t.match(/^half x, rounded (up|down)$/))) return { kind: "popX", times: 1, half: m[1] };
  return null;
}

/** Bedingungen. */
export function fanCondition(raw) {
  const t = String(raw).toLowerCase().trim();
  const fan = (what, more = {}) => ({ kind: "fan", what, ...more });
  let m;
  if ((m = t.match(/^that player controls more (creatures|lands|artifacts|permanents) than you$/))) return fan("theyMore", { type: m[1].slice(0, -1) });
  if ((m = t.match(/^you control no creatures with ([a-z]+)$/)) && m[1] === "decayed") return fan("noneDecayed");
  if ((m = t.match(/^you've gained (\d+) or more life this turn$/))) return { kind: "gainedLife", n: Number(m[1]) };
  if (/^you've gained life this turn$/.test(t)) return { kind: "gainedLife", n: 1 };
  if (/^the amount of mana spent to cast (?:that spell|it) is greater than ~'s power$/.test(t)) return fan("spentAbovePower");
  if (/^it's attacking the player with the most life or tied for most life$/.test(t)) return { kind: "fact", fact: "attacksMostLife" };
  if (/^~ is attached to a creature you control$/.test(t)) return fan("onMyCreature");
  if (/^it's your combat phase$/.test(t)) return fan("myCombat");
  if (/^it wasn't put onto the battlefield with this ability$/.test(t)) return fan("notPutByMe");
  if ((m = t.match(/^two or more of those creatures are attacking you(?: and\/or planeswalkers you control)?$/))) return fan("twoAtMe", / planeswalkers/.test(t) ? { walkers: true } : {});
  if ((m = t.match(/^(?:it|that permanent|that card)('s| is|'s not| isn't) an? (artifact creature|creature|artifact|land|enchantment)$/))) return fan("itIs", { types: m[2].split(" "), ...(/not|n't/.test(m[1]) ? { negate: true } : {}) });
  if ((m = t.match(/^you put an? ([a-z]+) onto the battlefield this way$/))) return fan("putKin", { word: m[1] });
  if (/^(?:it|that creature) had (?:one or more )?counters on it$/.test(t)) return fan("hadCounters");
  if (/^you didn't create a token this way$/.test(t)) return fan("nothingDone");
  if (/^~ has (?:one or more )?counters on it$/.test(t)) return fan("hasCounters");
  return gemCondition(t) ?? peakCondition(t);
}

/** Auslöser, die eine zusätzliche Prüfung (`only`) brauchen. */
export function fanTrigger(condition, h) {
  let m;
  const scope = who => ({ owner: who, another: false });
  if ((m = condition.match(/^(an opponent|a player|you) discards? an? (.+?) card$/))) {
    const words = m[2].replace(/, /g, " ");
    const nots = words.split(" ").every(word => /^non(?:creature|land|artifact|enchantment)$/.test(word));
    const filter = nots ? { nonTypes: words.split(" ").map(word => word.slice(3)) } : filterOf(`${m[2]} card`, h);
    return filter ? { event: "youDiscard", scope: scope({ "an opponent": "opp", "a player": "any", you: "you" }[m[1]]), only: { filter } } : null;
  }
  if (condition === "you play another land") return { event: "landPlayed", scope: { owner: "you", another: true } };
  if ((m = condition.match(/^an opponent casts a noncreature spell with mana value less than ~'s power$/))) return { event: "castSpell", castFilter: { nonTypes: ["creature"] }, scope: scope("opp"), only: { mvBelowPower: true } };
  if ((m = condition.match(/^you attack with one or more non-([a-z]+) creatures$/)) && h.isSubtype(m[1])) return { event: "youAttack", attackerSpec: { nonSubtypes: [m[1]] }, scope: scope("you") };
  return peakTrigger(condition, h);
}

/** Ganze Zeilen vor allen anderen Regeln: neue Zeile(n), `true` (erledigt) oder `null`. */
/** „a legendary Soldier in addition to …“ → Formänderung; `null`, wenn ein Wort unbekannt ist. */
function typedAs(phrase, h) {
  const words = phrase.toLowerCase().replace(/^an? /, "").replace(/ in addition to .+$/, "").split(" ");
  const legendary = words[0] === "legendary";
  if (legendary) words.shift();
  const types = words.filter(word => /^(?:artifact|enchantment|creature|land)$/.test(word));
  const subtypes = words.filter(word => !types.includes(word));
  if (words.length === 0 || !subtypes.every(word => h.isSubtype(word))) return null;
  return { keep: true, ...(types.length ? { types } : {}), ...(subtypes.length ? { subtypes } : {}), ...(legendary ? { legendary: true } : {}) };
}

export function fanEarly(line, result, h) {
  const s = lower(line);
  let m;
  if ((m = line.trim().match(/^ward\s*[—–-]\s*(?!pay \d+ life\.?$)(?:pay (?=\{))?(.+?)\.?$/i)) && !/^\{[^}]+\}$/.test(m[1])) {
    const options = parseToll(lower(m[1]).replace(/\blegendary artifact or legendary creature\b/, "legendary artifact or creature"), h);
    if (!options) return null;
    result.triggers.push({ event: "becomesTarget", by: "opp", text: line, summary: "Ward: Der Zauber oder die Fähigkeit wird neutralisiert, es sei denn, der Gegner zahlt dafür.", effects: [{ type: "toll", who: { k: "subject" }, options, effects: [{ type: "counterAimed" }] }], specs: [], unparsed: [] });
    return true;
  }
  if ((m = s.match(/^as ~ enters(?: the battlefield)?, choose ((?:artifact|creature|enchantment|instant|land|planeswalker|sorcery)(?:,? (?:or )?(?:artifact|creature|enchantment|instant|land|planeswalker|sorcery))+)$/))) {
    result.chooseType = m[1].split(/,? or |, /);
    return true;
  }
  if ((m = line.trim().match(/^(.+?): put ~ from your hand onto the battlefield\.?$/i))) {
    const cost = h.parseAbilityCost(m[1]);
    if (!cost || cost.tap || cost.sacrifice) return null;
    result.activated.push({ index: result.activated.length, text: line, zone: "hand", cost, sorcery: false, specs: [], unparsed: [], effects: [{ type: "selfFromHand" }], summary: "Lege diese Karte aus deiner Hand aufs Schlachtfeld." });
    return true;
  }
  // Auren, die ihren Träger verwandeln: in die schon bekannten Einzelsätze zerlegen
  if ((m = line.trim().match(/^(enchanted (?:creature|permanent)) is an? (.+?) with base power and toughness (\d+)\/(\d+) and has ([a-z, ]+?), and it loses all other abilities, card types, and creature types\.?$/i))) {
    return [`${m[1]} loses all abilities and is ${/^[aeiou]/i.test(m[2]) ? "an" : "a"} ${m[2]} with base power and toughness ${m[3]}/${m[4]}.`, `${m[1]} has ${m[5]}.`];
  }
  if ((m = line.trim().match(/^(enchanted (?:creature|permanent)) is a colorless land with ("\{T\}: Add \{C\}\.?") and loses all other card types and abilities\.?$/i))) {
    return [`${m[1]} loses all abilities and is a colorless land.`, `${m[1]} has "{T}: Add {C}."`];
  }
  // „…, and is a Knight in addition to its other types“: eigene Zeile, sonst ginge der Typ verloren
  if ((m = line.trim().match(/^((?:enchanted|equipped) (?:creature|permanent)) (.+?),? and is (an? [^,.]+? in addition to its other (?:creature )?types)\.?$/i)) && typedAs(m[3], h)) return [`${m[1]} ${m[2]}.`, `${m[1]} is ${m[3]}.`];
  if ((m = line.trim().match(/^(?:enchanted|equipped) (?:creature|permanent) is (an? [^,.]+? in addition to its other (?:creature )?types)\.?$/i))) {
    const shape = typedAs(m[1], h);
    if (shape) {
      (result.shaping ??= []).push({ scope: "host", shape });
      return true;
    }
  }
  if ((m = s.match(/^you, planeswalkers you control, and (other )?creatures you control have hexproof$/))) return ["You have hexproof.", "Planeswalkers you control have hexproof.", `${m[1] ? "Other creatures" : "Creatures"} you control have hexproof.`];
  return gemEarly(line, result, h) ?? peakEarly(line, result, h);
}

export function fanSentence(raw, specs, h) {
  const s = lower(raw);
  const text = clean(raw);
  const mark = specs.length;
  const fail = () => {
    specs.length = mark;
    return null;
  };
  let m;

  // „less than or equal to Q“ ist „X or less, where X is Q“
  if ((m = text.match(/^(.+?) with (mana value|power|toughness) (less than or )?equal to (?!x\b)(.+?)( from (?:your hand|among them|your graveyard)\b.*)$/i)) && !/where x/i.test(text)) {
    const again = h.sentence(`${m[1]} with ${m[2]} X${m[3] ? " or less" : ""}${m[5]}, where X is ${m[4]}`, specs);
    if (again) return again;
    fail();
  }

  // ---------- X/X-Spielsteine ----------
  if ((m = text.match(new RegExp(`^(?:(that player|its controller|the exiled card's owner|target player|target opponent|you) )?creates? ${COUNT} (?:(tapped and attacking|tapped) )?x/x (.+?)(?:, where x is (.+))?$`, "i")))) {
    const base = h.sentence(`Create a ${m[3] ? `${m[3]} ` : ""}1/1 ${m[4]}`, specs);
    const n = m[2].toLowerCase() === "x" ? "X" : countWord(m[2].toLowerCase());
    const xRef = m[5] ? (/^the mana value of the exiled card$/i.test(m[5]) ? fanQuantity(m[5].toLowerCase()) : quantity(m[5].toLowerCase(), h)) : null;
    if (base?.length !== 1 || base[0].type !== "token" || base[0].n !== 1 || base[0].forWho || specs.length !== mark || !n || (m[5] && !xRef)) return fail();
    const who = m[1]?.toLowerCase();
    let actor = null;
    if (who === "the exiled card's owner") actor = { k: "exiledOwner" };
    else if (who === "its controller") actor = specs.length > 0 ? { k: "controllerOf", t: specs.length - 1 } : null;
    else if (who && who !== "you") actor = whoOf(who, specs, h);
    if (who && who !== "you" && !actor) return fail();
    return [{ type: "tokenX", n, token: base[0], ...(xRef ? { xRef } : {}), ...(actor ? { forWho: actor } : {}) }];
  }
  // „… with flying that are attacking / for each … / named … / at the beginning of the next end step“
  if ((m = text.match(/^((?:you )?create \S+ .+? creature tokens? with [a-z ,]+?) (that(?:'s| are|'re) (?:tapped and attacking|attacking|tapped)|for each (.+)|named ([A-Z][^,.]+?)|at the beginning of the next end step)$/i))) {
    let base = h.sentence(m[1], specs);
    if (base?.length !== 1 || base[0].type !== "token" || specs.length !== mark) return fail();
    [base] = base;
    if (m[3]) {
      const q = base.n === 1 ? h.forEach(m[3].toLowerCase()) ?? h.parseQuantity(`the number of ${m[3].toLowerCase().replace(/^basic land type /, "basic land types ")}`, phrase => h.parseTargetSpec(phrase)) : null;
      return q ? [{ ...base, n: "X", xRef: q }] : null;
    }
    if (m[4]) {
      const named = m[4].match(/^(.+?)( that(?:'s| are) (?:tapped and )?attacking)?$/);
      return [{ ...base, named: named[1], ...(named[2] ? { attacking: true, ...(/tapped/.test(named[2]) ? { tapped: true } : {}) } : {}) }];
    }
    if (/^at the/i.test(m[2])) return [{ type: "later", at: "end", effects: [base] }];
    return [{ ...base, ...(/tapped/.test(m[2]) ? { tapped: true } : {}), ...(/attacking/.test(m[2]) ? { attacking: true } : {}) }];
  }
  // „create X 1/2 …, where X is the number of creatures attacking you“ und andere neue Mengen
  if ((m = text.match(/^(.+), where x is (.+)$/i)) && /\bx\b/i.test(m[1])) {
    const q = fanQuantity(m[2]);
    const inner = q ? h.sentence(m[1], specs) : null;
    if (inner?.length === 1 && inner[0].n === "X" && !inner[0].xRef) return [{ ...inner[0], xRef: q }];
    fail();
  }

  // ---------- „half“ ----------
  if ((m = s.match(new RegExp(`^${WHO} (mills?|loses?) half (?:their|your) (library|life), rounded (up|down)$`))) && /^mill/.test(m[2]) === (m[3] === "library")) {
    const who = whoOf(m[1], specs, h);
    return who ? [{ type: "halfOf", who, what: m[3], round: m[4] }] : fail();
  }
  if ((m = s.match(new RegExp(`^${WHO} draws? cards equal to half the number of cards in (?:their|your) library and loses? half (?:their|your) life$`)))) {
    const who = whoOf(m[1], specs, h);
    return who ? [{ type: "halfOf", who, what: "draw", round: "up" }, { type: "halfOf", who, what: "life", round: "up" }] : fail();
  }
  if (s === "round up each time") return [];
  if ((m = s.match(/^(draw|you draw|gain|you gain) half x (cards|life), rounded (up|down)$/))) {
    const xRef = { kind: "popX", times: 1, half: m[3] };
    return [m[2] === "cards" ? { type: "draw", who: { k: "you" }, n: "X", xRef } : { type: "life", who: { k: "you" }, n: "X", xRef }];
  }

  // ---------- Connive X ----------
  if ((m = s.match(/^(target .+?|it|he|she|they|~) connives?(?: (x|\d+|two|three)(?:, where x is (.+))?)?$/))) {
    const self = !m[1].startsWith("target");
    const t = self ? null : h.addTarget(specs, m[1]);
    const n = !m[2] ? 1 : m[2] === "x" ? "X" : countWord(m[2]);
    const xRef = m[3] ? quantity(m[3], h) : null;
    if ((!self && t === null) || !n || (m[3] && !xRef) || (self && specs.length > 0)) return fail();
    return [{ type: "conniveX", ...(self ? { self: true } : { t }), n, ...(xRef ? { xRef } : {}) }];
  }

  // ---------- Opfern ----------
  if ((m = s.match(new RegExp(`^${WHO} sacrifices? an? (.+?) with the greatest (mana value|power) among (.+?) they control$`)))) {
    const who = whoOf(m[1], specs, h);
    const spec = who && h.parseTargetSpec(`target ${m[2]}`);
    return spec && !spec.optional && !spec.ctrl ? [{ type: "sacrifice", who, what: "permanent", spec, n: 1, greatest: m[3] === "power" ? true : "mv" }] : fail();
  }
  if ((m = s.match(/^sacrifice any number of (.+)$/)) && !/target|other than/.test(m[1])) {
    const spec = h.groupSpec(m[1]);
    return spec && !spec.ctrl && !spec.optional ? [{ type: "sacAny", spec }] : null;
  }
  if ((m = text.match(/^(search your library for up to) that many (.+)$/i))) {
    const effects = h.sentence(`${m[1]} X ${m[2]}`, specs);
    return effects?.map(effect => (effect.count === "X" ? { ...effect, thatMany: true } : effect)) ?? fail();
  }

  // ---------- „you own“ ----------
  if (/\btarget [^.,]*? you own\b/.test(s) && !/ card| exiled/.test(s)) {
    const effects = h.sentence(text.replace(/( you own)\b/i, ""), specs);
    if (!effects || specs.length === mark) return fail();
    if (specs.slice(mark).some(spec => ["player", "opponent", "any", "spell", "ability"].includes(spec.kind) || /^gy/.test(spec.kind))) return fail();
    for (let i = mark; i < specs.length; i += 1) specs[i] = { ...specs[i], owned: true };
    return effects;
  }

  // ---------- Handkarte aufs Schlachtfeld ----------
  if ((m = s.match(/^(you may )?put (an?|up to \w+) (.+?) from your hand onto the battlefield( tapped)?( and attacking(?: that (?:opponent|player))?)?(?:, where x is (.+))?$/)) && !/\bcards? with .*(?:equal or lesser|lesser)/.test(m[3])) {
    const x = /mana value x(?: or less)?$/.test(m[3]) ? (/or less$/.test(m[3]) ? "mvMaxQ" : "mvEqQ") : null;
    const q = m[6] ? quantity(m[6], h) : null;
    const words = m[3].replace(/ with mana value x(?: or less)?$/, "");
    const list = words.match(/^((?:[a-z]+, )*(?:or )?[a-z]+(?: or [a-z]+)?) (creature|artifact|permanent) cards?$/);
    const kinds = list?.[1].split(/, or |, | or /);
    // „an Angel, Demon, or Dragon creature card“: Untertypen und Kartentyp gelten zugleich
    const filter = kinds?.length > 1 && kinds.every(word => h.isSubtype(word)) ? { anyTypes: [list[2]], subtypes: kinds } : filterOf(words, h);
    const n = m[2].startsWith("up to ") ? countWord(m[2].slice(6)) : 1;
    if (!filter || !n || Boolean(x) !== Boolean(m[6]) || (m[6] && !q)) return fail();
    return [{ type: "handIn", filter, n, free: Boolean(m[1]) || m[2].startsWith("up"), ...(x ? { [x]: q } : {}), ...(m[4] ? { tapped: true } : {}), ...(m[5] ? { attacking: true } : {}) }];
  }
  if (/^you may put a permanent card with equal or lesser mana value from your hand onto the battlefield$/.test(s) && h.pronoun()) return [{ type: "handIn", filter: {}, n: 1, free: true, mvMaxQ: { kind: "stat", ref: "subject", stat: "mv" }, mark: true }];
  if ((m = s.match(/^you may (?:reveal|put) an? (.+?) with mana value x or less from among them (?:and put it )?onto the battlefield, where x is (.+)$/)) || (m = s.match(/^you may reveal an? (.+?) with mana value less than or equal to (.+?) from among them and put it onto the battlefield$/))) {
    const [filter, q] = [filterOf(m[1], h), quantity(m[2], h)];
    return filter && q ? [{ type: "zonePick", from: "them", to: "battlefield", filter, mvMaxQ: q, n: 1, free: true }] : fail();
  }
  if (/^put the rest on the bottom in a random order$/.test(s)) return h.sentence("Put the rest on the bottom of your library in a random order", specs);

  // ---------- Bibliothek, Friedhof ----------
  if (/^(?:you )?look at the top card of target (?:player|opponent)'s library$/.test(s)) {
    const t = h.addTarget(specs, /opponent/.test(s) ? "target opponent" : "target player");
    return t === null ? fail() : [{ type: "peekTop", t }];
  }
  if ((m = s.match(new RegExp(`^${WHO} puts? all (?:the )?cards from (?:their|your) graveyard on the bottom of (?:their|your) library in a random order$`)))) {
    const who = whoOf(m[1], specs, h);
    return who ? [{ type: "gyUnder", who }] : fail();
  }
  if ((m = s.match(/^return it to the battlefield( tapped)? under its owner's control at the beginning of the next end step$/)) && specs.length === 0) return [{ type: "later", at: "end", effects: [{ type: "backIn", ...(m[1] ? { tapped: true } : {}) }] }];
  if (/^exile the top card of your library face down$/.test(s)) return [{ type: "exileTop", n: 1 }, { type: "veil" }];
  if (/^put that card into your hand at the beginning of your next end step$/.test(s) && specs.length === 0) return [{ type: "later", at: "end", mine: true, effects: [{ type: "exiledToHand" }] }];
  if (/^exile that card from your graveyard$/.test(s) && h.pronoun()) return [{ type: "subjectAway" }];
  if (/^(?:you have|there is) no maximum hand size for the rest of the game$/.test(s)) return [{ type: "openHand" }];

  if ((m = text.match(/^put (target .+? card) (from (?:a|your) graveyard) onto the battlefield( tapped)?( under your control)?$/i))) return h.sentence(`Return ${m[1]} ${m[2]} to the battlefield${m[3] ?? ""}${m[4] ?? ""}`, specs) ?? fail();
  if ((m = s.match(/^put an? (.*?)card from among (?:those cards|the milled cards|them) into your hand$/))) {
    const filter = filterOf(`${m[1]}card`, h);
    return filter ? [{ type: "zonePick", from: "them", to: "hand", filter, n: 1 }] : null;
  }
  if ((m = s.match(/^put that many ([a-z]+) counters on ~$/))) return [{ type: "thatManyOn", kind: m[1] }];

  // ---------- Leben zahlen ----------
  if ((m = s.match(/^you may pay ((?:\{[^}]+\})+) and (\d+) life$/)) && !/\{x\}/i.test(m[1])) return [{ type: "payBoth", cost: m[1].toUpperCase(), life: Number(m[2]) }];
  if (/^you may pay \{x\}, where x is less than or equal to the amount of life you gained$/i.test(s)) return [{ type: "payUpTo" }];

  // ---------- „it“: die auslösende Karte ----------
  if (/^they may tap that permanent$/.test(s) && h.pronoun()) return [{ type: "asEach", who: { k: "itsController" }, may: true, effects: [{ type: "tapIt" }] }];
  if ((m = text.match(/^if they don't, (you .+)$/i))) {
    const effects = h.sentence(up(m[1]), specs);
    return effects && specs.length === mark ? [{ type: "repeatPerMay", effects }] : fail();
  }
  if (/^(?:you may )?attach that equipment to target creature you control$/.test(s) && h.pronoun()) {
    const t = h.addTarget(specs, "target creature you control");
    if (t === null) return fail();
    const effects = [{ type: "hookIt", t }];
    return s.startsWith("you may") ? [{ type: "may", effects }] : effects;
  }
  if (/^put those counters on ~$/.test(s) && specs.length === 0) return [{ type: "takeCounters" }];
  if (/^(?:you may )?move all counters from ~ onto target creature$/.test(s)) {
    const t = h.addTarget(specs, "target creature");
    if (t === null) return fail();
    const effects = [{ type: "passCounters", t }];
    return s.startsWith("you may") ? [{ type: "may", effects }] : effects;
  }
  // „Whenever that creature deals combat damage … this turn, X“: bis zum Zugende verliehene Fähigkeit
  if ((m = text.match(/^whenever that creature deals combat damage to a player(?: or planeswalker)? this turn, (.+)$/i)) && specs.length > 0) {
    const t = specs.length - 1;
    const lend = ["creature", "myCreature"].includes(specs[t].kind) ? h.lendOf(`Whenever ~ deals combat damage to a player, ${m[1]}.`) : null;
    return lend ? [{ type: "alter", t, pred: { p: 0, th: 0, kws: [], lend }, until: "eot" }] : null;
  }

  // ---------- Neutralisieren ----------
  if ((m = s.match(/^counter target (spell or ability|spell|spell, activated ability, or triggered ability) that targets you or (an? .+ you control)$/))) {
    const aims = h.parseTargetSpec(`target ${m[2].replace(/^an? /, "")}`);
    if (!aims || aims.optional) return null;
    specs.push({ kind: m[1] === "spell" ? "spell" : "spellOrAbility", aims, aimsYou: true });
    return [{ type: "counterSpell", t: specs.length - 1 }];
  }
  if (/^counter target spell or ability$/.test(s)) {
    specs.push({ kind: "spellOrAbility" });
    return [{ type: "counterSpell", t: specs.length - 1 }];
  }

  // ---------- Kreaturen ----------
  if ((m = text.match(/^(until end of turn, creatures you control have base power and toughness x\/x) and gain all creature types$/i))) {
    const [effect, ...more] = h.sentence(m[1], specs) ?? [];
    return effect?.type === "alter" && more.length === 0 ? [{ ...effect, pred: { ...effect.pred, shape: { ...effect.pred.shape, allTypes: true, keep: true } } }] : fail();
  }
  if ((m = text.match(/^two target creatures you control that share a creature type (.+)$/i))) {
    const effects = h.sentence(`Two target creatures you control ${m[1]}`, specs);
    if (!effects || specs.length !== mark + 2) return fail();
    specs[mark + 1] = { ...specs[mark + 1], rel: { to: mark, kind: "kin" }, notSame: mark };
    return effects;
  }
  if ((m = s.match(/^choose up to (one|two|three) creatures, then destroy the rest$/))) return [{ type: "spareSome", n: countWord(m[1]) }];
  if ((m = text.match(/^choose any number of target creatures you control$/i))) {
    for (let i = 0; i < 10; i += 1) {
      specs.push({ kind: "myCreature", optional: true, limitGroup: mark });
    }
    return [{ type: "noop" }];
  }
  if ((m = text.match(/^for each of them, create a token that's a copy of that creature(, except .+)?$/i)) && specs.length > 1 && specs.every(spec => spec.kind === "myCreature" && spec.optional)) {
    const all = specs.splice(0);
    const probe = [];
    const effects = h.sentence(`Create a token that's a copy of target creature you control${m[1] ?? ""}`, probe);
    specs.push(...all);
    if (effects?.length !== 1 || effects[0].source?.k !== "target") return null;
    return all.map((_, t) => ({ ...effects[0], source: { k: "target", t } }));
  }

  // ---------- Aufzählung mit „you …“-Teil: „shuffle …, draw X cards, …, and you have no maximum …“ ----------
  if ((m = text.match(/^(sacrifice ~), (search your library for .+)$/i))) {
    const effects = [m[1], m[2]].map(part => h.sentence(up(part), specs));
    return effects.every(Boolean) ? effects.flat() : fail();
  }
  if ((m = text.match(/^((?:[^,]+, )+[^,]+), and (you .+)$/i)) && !/"|\b(?:if|then|where|choose|when|for each)\b/i.test(text)) {
    const out = [];
    for (const part of [...m[1].split(", "), m[2]]) {
      const effects = h.sentence(up(part), specs);
      if (!effects) return fail();
      out.push(...effects);
    }
    return out;
  }
  fail();
  return gemWhole(s, h) ?? gemSentence(raw, specs, h);
}

export function describeFan(effect) {
  switch (effect.type) {
    case "tokenX": return `Erzeuge ${effect.n === "X" ? "X" : effect.n} ${effect.token.name}-Spielstein(e) X/X.`;
    case "halfOf": return `${{ library: "Die Hälfte der Bibliothek millen", life: "Die Hälfte des Lebens verlieren", draw: "Karten in Höhe der halben Bibliothek ziehen" }[effect.what]} (${effect.round === "up" ? "aufgerundet" : "abgerundet"}).`;
    case "conniveX": return `Connive${effect.n === 1 ? "" : ` ${effect.n}`}: ziehen, abwerfen, je Nichtland ein +1/+1-Marker.`;
    case "sacAny": return "Opfere beliebig viele passende Permanents.";
    case "handIn": return "Lege eine passende Karte aus deiner Hand aufs Schlachtfeld.";
    case "peekTop": return "Sieh dir die oberste Karte der Bibliothek an.";
    case "gyUnder": return "Der Friedhof kommt in zufälliger Reihenfolge unter die Bibliothek.";
    case "backIn": return "Die exilierte Karte kehrt aufs Schlachtfeld zurück.";
    case "exiledToHand": return "Die exilierte Karte kommt auf die Hand.";
    case "subjectAway": return "Die abgeworfene Karte geht ins Exil.";
    case "openHand": return "Kein Handkartenlimit für den Rest des Spiels.";
    case "payBoth": return `Du darfst ${effect.cost} und ${effect.life} Leben zahlen.`;
    case "payUpTo": return "Du darfst {X} zahlen, höchstens so viel, wie du Leben erhalten hast.";
    case "thatManyOn": return `Lege ebenso viele ${effect.kind}-Marker auf diese Karte.`;
    case "tapIt": return "Tappe dieses Permanent.";
    case "hookIt": return "Hänge die Ausrüstung an die Kreatur.";
    case "takeCounters": return "Die Marker wandern auf diese Karte.";
    case "passCounters": return "Alle Marker dieser Karte wandern auf die Kreatur.";
    case "spareSome": return `Wähle bis zu ${effect.n} Kreaturen und zerstöre die übrigen.`;
    case "counterAimed": return "Der Zauber oder die Fähigkeit wird neutralisiert.";
    case "selfFromHand": return "Lege diese Karte aus der Hand aufs Schlachtfeld.";
    default: return describeGem(effect);
  }
}
