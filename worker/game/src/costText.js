/**
 * Kosten und Werte, die von der Spiellage abhängen: Zusatzkosten mit Auswahl, Kostensenkungen, Marken beim Betreten,
 * Stärke „gleich der Anzahl …“, Angriffs- und Blockbedingungen sowie Embleme.
 * Alle Funktionen tragen in `result` ein und liefern `false`, wenn etwas unverstanden bleibt.
 */
import { parseCondition, parseForEach, parseQuantity } from "./quantity.js";

const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const numberOf = word => (/^\d+$/.test(word) ? Number(word) : NUMBERS[word] ?? null);
const COST = "(?:\\{[^}]+\\})+";
const lowered = line => line.trim().replace(/\.$/, "").toLowerCase().replace(/\{([wubrgcxs/0-9p]+)\}/g, whole => whole.toUpperCase()).replace(/^[a-z][a-z' ]{2,30} — /, "");
const conditionOf = (text, h) => parseCondition(text, phrase => h.parseTargetSpec(phrase));
const quantityOf = (text, h) => parseQuantity(text, phrase => h.parseTargetSpec(phrase));
const eachOf = (text, h) => parseForEach(text, phrase => h.parseTargetSpec(phrase));
const add = (result, key, value) => {
  result[key] = [...(result[key] ?? []), value];
  return true;
};

/** Filter für „a Dragon“, „a colorless creature“, „an instant or sorcery“; `null`, wenn unbekannt. */
const cardFilter = (words, h) => (words ? h.castFilter(`${words} spell`) : {});

/** Anzahl in Kosten; „X“ wählt man beim Wirken. */
const countOf = word => (word === "x" ? "X" : numberOf(word));

/** Ein Bestandteil einer Zusatzkosten-Angabe → { extras } oder { addMana }. */
function costPart(text, h) {
  let m;
  if (text === "discard a card at random") return { extras: [{ kind: "discardRandom", n: 1 }] };
  if ((m = text.match(new RegExp(`^pay (${COST})$`)))) return /X|S/.test(m[1]) ? null : { addMana: m[1], extras: [] };
  if ((m = text.match(/^pay (\d+) life$/))) return { extras: [{ kind: "life", n: Number(m[1]) }] };
  if ((m = text.match(/^discard (\w+) (?:(.+?) )?cards?$/)) && countOf(m[1])) {
    const filter = cardFilter(m[2], h);
    return filter ? { extras: [{ kind: "discard", n: countOf(m[1]), ...(m[2] ? { filter } : {}) }] } : null;
  }
  if ((m = text.match(/^exile (\w+) (?:(.+?) )?cards? from your (graveyard|hand)$/)) && countOf(m[1])) {
    const filter = cardFilter(m[2], h);
    return filter ? { extras: [{ kind: m[3] === "hand" ? "exileHand" : "exileGrave", n: countOf(m[1]), ...(m[2] ? { filter } : {}) }] } : null;
  }
  if ((m = text.match(/^reveal an? (.+?) card from your hand$/))) {
    const filter = cardFilter(m[1], h);
    return filter ? { extras: [{ kind: "reveal", n: 1, filter }] } : null;
  }
  if ((m = text.match(/^behold an? (.+)$/)) && !/ and /.test(m[1])) {
    const filter = cardFilter(m[1], h);
    return filter ? { extras: [{ kind: "behold", n: 1, filter }] } : null;
  }
  if ((m = text.match(/^blight (\d+)$/))) return { extras: [{ kind: "blight", n: 1, amount: Number(m[1]), what: "creature" }] };
  if (/^put a -1\/-1 counter on a creature you control$/.test(text)) return { extras: [{ kind: "blight", n: 1, amount: 1, what: "creature" }] };
  if ((m = text.match(/^(sacrifice|exile|tap|return) (\w+) (?:untapped )?(.+?)(?: you control)?(?: to (?:its|their) owner's hand)?$/)) && countOf(m[2])) {
    if (/ that | with mana value x|graveyard|hand|library/.test(m[3]) || (m[1] !== "sacrifice" && !/ you control/.test(text))) return null;
    const words = m[3].replace(/,? and\/or |,? and (?=[a-z]+s$)/g, " or ").replace(/, /g, " or ").split(" or ");
    // „artifacts, creatures, and/or lands“: jede Art einzeln, sonst als Ganzes
    const specs = words.map(word => h.groupSpec(word));
    if (specs.some(spec => !spec || !["creature", "myCreature", "artifact", "land", "enchantment", "planeswalker", "permanent"].includes(spec.kind))) return null;
    return { extras: [{ kind: { sacrifice: "sacrifice", exile: "exileOwn", tap: "tap", return: "return" }[m[1]], n: countOf(m[2]), what: "permanent", ...(specs.length === 1 ? { spec: specs[0] } : { specs }) }] };
  }
  return null;
}
const LABEL = text => `mit Zusatzkosten: ${text}`;

/** „As an additional cost to cast ~, sacrifice a creature or pay {3}{B}“ */
function additionalCost(s, result, h) {
  const m = s.match(/^as an additional cost to cast ~, (you may )?(.+)$/);
  if (!m || result.additionalCost) return false;
  if (m[1]) {
    // freiwillig: eigene Wirkweise; „if ~'s additional cost was paid“ fragt dasselbe Merkmal ab wie Kicker
    const part = costPart(m[2], h);
    return part ? add(result, "altCosts", { mana: "", addMana: part.addMana ?? "", extras: part.extras, kick: true, label: LABEL(m[2]) }) : false;
  }
  const whole = costPart(m[2], h);
  let options = whole ? [m[2]] : null;
  if (!whole) {
    // „sacrifice a creature or enchantment or pay {2}“: nur vor einem Verb trennen
    options = m[2].split(/,? or (?=(?:pay|sacrifice|discard|reveal|behold|blight|exile|tap|return) )|, (?=(?:pay|sacrifice|discard|reveal|behold|blight|exile|tap|return) )/);
    if (options.length === 1) {
      const both = m[2].split(/ and (?=(?:sacrifice|discard|pay|exile|tap|return) )/).map(text => costPart(text, h));
      if (both.length < 2 || !both.every(part => part && !part.addMana)) return false;
      result.additionalCost = both.flatMap(part => part.extras);
      return true;
    }
  }
  const parts = options.map(text => ({ text, part: costPart(text, h) }));
  if (!parts.every(({ part }) => part)) return false;
  // Grundform ist eine Möglichkeit ohne Mana, die übrigen stehen als eigene Wirkweisen im Menü
  parts.sort((x, y) => Number(Boolean(x.part.addMana)) - Number(Boolean(y.part.addMana)));
  if (parts[0].part.addMana) return false;
  result.additionalCost = parts[0].part.extras;
  for (const { text, part } of parts.slice(1)) add(result, "altCosts", { mana: "", addMana: part.addMana ?? "", extras: part.extras, instead: true, label: LABEL(text) });
  return true;
}

/** Kosten der Karte selbst. */
function ownCost(s, result, h) {
  let m;
  if ((m = s.match(/^if (.+?), ~ costs \{(\d+)\} (less|more) to cast$/)) || ((m = s.match(/^~ costs \{(\d+)\} (less|more) to cast (?:if|as long as) (.+)$/)) && (m = [m[0], m[3], m[1], m[2]]))) {
    const amount = Number(m[2]) * (m[3] === "less" ? 1 : -1);
    const target = m[1].match(/^it targets (an? .+|you)$/);
    if (target) {
      const spec = h.parseTargetSpec(`target ${target[1].replace(/^an? /, "")}`);
      return spec ? add(result, "costRules", { amount, targets: spec }) : false;
    }
    const cond = conditionOf(m[1], h);
    return cond ? add(result, "costRules", { amount, cond }) : false;
  }
  if ((m = s.match(/^~ costs \{(\d+)\} less to cast during your turn$/))) return add(result, "costRules", { amount: Number(m[1]), cond: { kind: "yourTurn" } });
  if ((m = s.match(/^~ costs \{(\d+)\} (less|more) to cast for each (.+)$/)) && !/ this way$| beyond the first$/.test(m[3])) {
    const q = eachOf(m[3], h);
    return q ? add(result, "costRules", { amount: Number(m[1]) * (m[2] === "less" ? 1 : -1), q }) : false;
  }
  if ((m = s.match(/^~ costs \{X\} less to cast, where x is (.+)$/))) {
    const q = quantityOf(m[1], h);
    return q ? add(result, "costRules", { amount: 1, q }) : false;
  }
  if ((m = s.match(new RegExp(`^~ costs (${COST}) more to cast for each target beyond the first$`)))) return Boolean((result.costPerTarget = m[1]));
  return false;
}

/** Kosten anderer Zauber, mit Bedingung, Zone, Anzahl oder Ziel. */
function otherCosts(s, result, h) {
  let text = s;
  let cond = null;
  let m;
  if ((m = text.match(/^(during your turn|during turns other than yours), (.+)$/))) [cond, text] = [{ kind: m[1] === "during your turn" ? "yourTurn" : "notYourTurn" }, m[2]];
  else if ((m = text.match(/^as long as (.+?), ((?:.+ )?spells? .+)$/)) || ((m = text.match(/^(.+ to cast) as long as (.+)$/)) && (m = [m[0], m[2], m[1]]))) {
    cond = conditionOf(m[1], h);
    if (!cond) return false;
    text = m[2];
  }
  let first = false;
  if ((m = text.match(/^the first (.+?) you cast each turn costs (.+)$/))) [first, text] = [true, `each ${m[1]} you cast costs ${m[2]}`];
  let q = null;
  if ((m = text.match(/^(.+ to cast) for each (.+)$/))) {
    q = eachOf(m[2], h);
    if (!q) return false;
    text = m[1];
  } else if ((m = text.match(/^(.+ cost) \{X\} (less to cast), where x is (.+)$/))) {
    q = quantityOf(m[3], h);
    if (!q) return false;
    text = `${m[1]} {1} ${m[2]}`;
  }
  m = text.match(/^(?:each )?(?:(.+?) )?spells?( with (?:power|toughness|mana value|flying)[a-z0-9 ]*?)?( you cast| your opponents cast)?( with (?:power|mana value) \d+ or (?:greater|less)| with flying)?( from your graveyard| from exile| from anywhere other than your hand)?( during your turn)?( that target .+?)? costs? \{(\d+)\} (less|more) to cast$/);
  if (!m) return false;
  if (m[6] && cond) return false;
  if (m[6]) cond = { kind: "yourTurn" };
  const word = `${m[1] ?? ""}`.replace(/, and /g, " or ").replace(/, /g, " or ").replace(/ and\/or | and /g, " or ");
  let filter = word ? h.castFilter(`${word} spell`) : {};
  if (!filter) return false;
  const limit = `${m[2] ?? ""}${m[4] ?? ""}`;
  if (limit) {
    const n = limit.match(/^ with (power|mana value) (\d+) or (greater|less)$/);
    if (!n && limit !== " with flying") return false;
    filter = { ...filter, ...(n ? { [`${n[1] === "power" ? "power" : "mv"}${n[3] === "greater" ? "Min" : "Max"}`]: Number(n[2]) } : { keyword: "flying" }) };
  }
  const targets = m[7] ? m[7].slice(13).trim().split(/ or (?=an? |you$)|^(?=you or )/).filter(Boolean) : null;
  const aimed = targets?.flatMap(phrase => phrase.replace(/^you or /, "you|").split("|")).map(phrase => (phrase === "you" ? { you: true } : phrase === "~" ? { self: true } : /^an? .+ you control$/.test(phrase) ? h.parseTargetSpec(`target ${phrase.replace(/^an? /, "")}`) : null));
  if (aimed && !aimed.every(Boolean)) return false;
  return add(result, "costMods", {
    amount: Number(m[8]) * (m[9] === "less" ? 1 : -1), filter, ...(m[3] === " you cast" ? {} : { who: m[3] ? "opp" : "all" }),
    ...(m[5] ? { zones: { " from your graveyard": ["graveyard"], " from exile": ["exile"], " from anywhere other than your hand": ["graveyard", "exile", "command", "library"] }[m[5]] } : {}),
    ...(first ? { first: true } : {}), ...(cond ? { cond } : {}), ...(q ? { q } : {}), ...(aimed ? { aimed } : {})
  });
}

const COUNTER = "[+-]\\d\\/[+-]\\d|[a-z]+(?: strike)?";
/** Marken beim Betreten: mehrere Sorten, „for each …“, nur unter einer Bedingung; auch für andere eigene Kreaturen. */
function entering(s, result, h) {
  let m;
  const text = s.replace(/ on (?:him|her)\b/g, " on it");
  if ((m = text.match(/^(?:as long as (.+?), )?each (other )?(.+?) you control enters with (?:an additional|(two|three) additional|a number of additional|an additional x|x additional) (\+1\/\+1|loyalty) counters? on it(?: for each (.+)| equal to (.+)|, where x is (.+))?$/))) {
    const spec = h.parseTargetSpec(`target ${m[3]}`);
    const cond = m[1] ? conditionOf(m[1], h) : null;
    const q = m[6] ? eachOf(m[6], h) : m[7] ?? m[8] ? quantityOf(m[7] ?? m[8], h) : null;
    if (!spec || spec.ctrl || (m[1] && !cond) || ((m[6] ?? m[7] ?? m[8]) && !q)) return false;
    return add(result, "enterBonus", { n: m[4] ? numberOf(m[4]) : 1, kind: m[5], spec, ...(m[2] ? { other: true } : {}), ...(cond ? { cond } : {}), ...(q ? { q } : {}) });
  }
  let cond = null;
  let body = text;
  if ((m = text.match(/^(~ enters with .+?) (?:if|as long as) (.+)$/))) {
    cond = conditionOf(m[2], h);
    if (!cond) return false;
    body = m[1];
  }
  if ((m = body.match(new RegExp(`^~ enters with (\\w+) (${COUNTER}) counters? on it(?: for each (.+))?$`))) && numberOf(m[1])) {
    const q = m[3] ? eachOf(m[3], h) : null;
    if (m[3] && !q) return false;
    return add(result, "enterCountersIf", { n: numberOf(m[1]), kind: m[2], ...(cond ? { cond } : {}), ...(q ? { q } : {}) });
  }
  if (cond) return false;
  if ((m = body.match(new RegExp(`^~ enters with (twice )?x (${COUNTER}) counters on it(?:, where x is (.+))?$`)))) {
    const q = m[3] ? quantityOf(m[3], h) : null;
    if (m[3] && !q) return false;
    return add(result, "enterCountersIf", { n: m[1] ? 2 : 1, kind: m[2], ...(q ? { q } : { x: true }) });
  }
  if ((m = body.match(new RegExp(`^~ enters with a number of (${COUNTER}) counters on it equal to (.+)$`)))) {
    const q = quantityOf(m[2], h);
    return q ? add(result, "enterCountersIf", { n: 1, kind: m[1], q }) : false;
  }
  if ((m = body.match(/^~ enters with (an? .+ counter(?:, an? .+ counter)*,? and an? .+ counter) on it$/))) {
    const kinds = m[1].split(/,? and |, /).map(part => part.match(new RegExp(`^an? (${COUNTER}) counter$`))?.[1]);
    if (!kinds.every(Boolean)) return false;
    for (const kind of kinds) add(result, "enterCountersIf", { n: 1, kind });
    return true;
  }
  return false;
}

/** „~'s power is equal to … [and its toughness is equal to that number plus 1]“ */
function dynamicSize(s, result, h) {
  const m = s.match(/^~'s (power and toughness are each|power is|toughness is) equal to (.+?)( and its toughness is equal to that number plus (\d+))?$/);
  if (!m || (m[3] && m[1] !== "power is")) return false;
  const q = quantityOf(m[2], h);
  if (!q) return false;
  result.dynamicPT = { q, ...(m[3] ? { thPlus: Number(m[4]) } : m[1] === "power is" ? { powerOnly: true } : m[1] === "toughness is" ? { toughnessOnly: true } : {}) };
  return true;
}

/** „~ can't attack or block unless …“, „~ can't attack alone“ */
function combatBans(s, result, h) {
  let m;
  if ((m = s.match(/^~ can't (attack|block|attack or block) alone$/))) return Boolean((result.selfGrants = [...(result.selfGrants ?? []), ...m[1].split(" or ").map(word => `no-${word}-alone`)]));
  if ((m = s.match(/^~ can't (attack|block|attack or block|be blocked) (unless|if|as long as) (.+)$/))) {
    if (/^(?:defending player|you pay|it's|a creature with greater)/.test(m[3])) return false;
    const cond = conditionOf(m[3], h);
    if (!cond) return false;
    const kws = m[1] === "be blocked" ? ["unblockable"] : m[1].split(" or ").map(word => `cant-${word}`);
    return add(result, "condGrants", { cond: m[2] === "unless" ? { kind: "not", cond } : cond, kws });
  }
  if ((m = s.match(/^~ can't block creatures with power (\d+) or (greater|less)$/))) return Boolean((result.selfGrants = [...(result.selfGrants ?? []), `block-${m[2] === "greater" ? "max" : "min"}-power:${Number(m[1]) + (m[2] === "greater" ? -1 : 1)}`]));
  return false;
}

/** Kosten- und Wertezeilen; `spell`: Zeile eines Spontanzaubers/einer Hexerei. */
export function costLine(line, result, h, { spell = false } = {}) {
  const s = lowered(line);
  if (additionalCost(s, result, h) || ownCost(s, result, h)) return true;
  if (spell) return false;
  return otherCosts(s, result, h) || entering(s, result, h) || dynamicSize(s, result, h) || combatBans(s, result, h);
}

/** „You get an emblem with "…" [and "…"]“: Der Text muss vollständig verstanden sein. */
export function emblemSentence(sentence, h) {
  const m = sentence.trim().replace(/\.$/, "").match(/^you get an emblem with ("[^"]+"(?:(?:,? and |, )"[^"]+")*)$/i);
  if (!m) return null;
  const oracleText = [...m[1].matchAll(/"([^"]+)"/g)].map(([, text]) => text.replace(/\bthis emblem\b/gi, "~").replace(/'([^']*\{[^']*)'/g, '"$1"').replace(/^./, c => c.toUpperCase())).join("\n");
  const rules = h.parseCard({ name: "Emblem", typeLine: "Emblem", oracleText });
  const open = [...rules.notes, ...rules.triggers.flatMap(item => item.unparsed), ...rules.activated.flatMap(item => item.unparsed)];
  return open.length === 0 && !rules.spell?.effects?.length ? [{ type: "emblem", oracleText }] : null;
}
