/**
 * Suchen in der Bibliothek: beliebige Kartenfilter, berechnete Manabeträge, verschiedene Namen und geteilte Ablage.
 */
import { parseQuantity } from "./quantity.js";

const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const TYPES = ["creature", "artifact", "enchantment", "land", "planeswalker", "instant", "sorcery", "battle"];
const COLORS = { white: "W", blue: "U", black: "B", red: "R", green: "G" };

/** „basic land“, „colorless creature“, „Dinosaur“ → Filter; `null`, wenn ein Wort unbekannt ist. */
function nounFilter(text, h) {
  const filter = {};
  const push = (key, value) => (filter[key] = [...(filter[key] ?? []), value]);
  for (const word of text.replace(/,/g, " ").split(/\s+/).filter(Boolean)) {
    const single = word.replace(/s$/, "");
    if (TYPES.includes(single)) push("allTypes", single);
    else if (word === "basic") filter.basic = true;
    else if (word === "nonbasic") filter.basic = false;
    else if (word === "snow" || word === "colorless" || word === "multicolored" || word === "permanent" || word === "historic") filter[word] = true;
    else if (word === "legendary") filter.legendary = true;
    else if (word === "nonlegendary") filter.legendary = false;
    else if (COLORS[word]) push("colors", COLORS[word]);
    else if (TYPES.includes(word.replace(/^non-?/, "")) && /^non/.test(word)) push("nonTypes", word.replace(/^non-?/, ""));
    else if (/^non-[a-z]+$/.test(word) && h.isSubtype(word.slice(4))) push("nonSubtypes", word.slice(4));
    else if (h.isSubtype(word) || ["plains", "island", "swamp", "mountain", "forest", "gate", "desert", "cave", "town", "locus", "sphere", "lair"].includes(word)) push("subtypes", word);
    else return null;
  }
  return filter;
}

/** Kartenbeschreibung ohne Artikel: „creature or land card with mana value 3 or less“ → { filter, checks } */
export function cardPhrase(text, h) {
  let rest = text.trim();
  const limits = {};
  const checks = [];
  let m;
  const quantity = words => parseQuantity(words, phrase => h.parseTargetSpec(phrase));
  if ((m = rest.match(/^(.*?cards?) (?:named (.+))$/))) {
    if (/,| and | with /.test(m[2]) && !/^[a-z' -]+(?:, [a-z' -]+)?$/.test(m[2])) return null;
    [rest, limits.named] = [m[1], m[2]];
  }
  while ((m = rest.match(/^(.*?cards?.*?) (?:with|and) (mana value|power|toughness) (.+?)$/))) {
    const key = { "mana value": "mv", power: "power", toughness: "toughness" }[m[2]];
    let n;
    if ((n = m[3].match(/^(\d+)$/))) Object.assign(limits, { [`${key}Min`]: Number(n[1]), [`${key}Max`]: Number(n[1]) });
    else if ((n = m[3].match(/^(\d+|x) or (less|greater)$/))) {
      if (n[1] === "x") checks.push({ stat: key, op: n[2] === "less" ? "lte" : "gte", q: "X" });
      else limits[`${key}${n[2] === "less" ? "Max" : "Min"}`] = Number(n[1]);
    } else if (m[3] === "x") checks.push({ stat: key, op: "eq", q: "X" });
    else if ((n = m[3].match(/^(less than or equal to|greater than or equal to|equal to|less than|greater than) (.+)$/))) {
      const q = quantity(n[2]);
      if (!q) return null;
      checks.push({ stat: key, op: { "less than or equal to": "lte", "greater than or equal to": "gte", "equal to": "eq", "less than": "lt", "greater than": "gt" }[n[1]], q });
    } else return null;
    rest = m[1];
  }
  if ((m = rest.match(/^(.*cards?) with (flying|flash|haste|trample|lifelink|deathtouch|vigilance|defender|cycling|{x} in its mana cost)$/))) {
    if (m[2] === "cycling" || m[2].startsWith("{")) return null;
    [rest, limits.keyword] = [m[1], m[2]];
  }
  const parts = rest.split(/,? and\/or (?:an? )?|,? or (?:an? )?|, (?:an? )?/).map(part => part.replace(/ ?\bcards?$/, "").trim());
  if (!/\bcards?$/.test(rest)) return null;
  // „basic land card or Cave card“: jeder Teil für sich; „artifact or creature card“ ebenso
  const filters = parts.map(part => nounFilter(part, h));
  if (!filters.every(Boolean)) return null;
  // „creature or artifact card with …“: Grenzen gelten für alle Teile – bei „basic Plains card or a creature card with …“ nur für den letzten
  const whole = filters.length > 1 && /cards? or |cards? and\/or /.test(rest) && Object.keys(limits).length > 0;
  const base = filters.length === 1 ? filters[0] : { anyOf: whole ? filters.map((filter, i) => (i === filters.length - 1 ? { ...filter, ...limits } : filter)) : filters };
  return { filter: whole ? base : { ...base, ...limits }, checks };
}

/** „Search your library for …, put …, then shuffle.“ */
export function searchSentence(sentence, h) {
  let s = sentence.trim().replace(/\.$/, "").toLowerCase();
  let m;
  let xRef = null;
  if ((m = s.match(/^(.+?), where x is ([^,]+?)((?:, .+)?)$/))) {
    xRef = parseQuantity(m[2], phrase => h.parseTargetSpec(phrase));
    if (!xRef) return null;
    s = `${m[1]}${m[3]}`;
  }
  m = s.match(/^search your library for (up to x|up to that many|any number of|up to \w+|\w+) (.+?),? (?:reveal (?:it|them|that card|those cards),? )?(?:and )?((?:put|shuffle,? and put|then shuffle and put) .+)$/);
  if (!m) return null;
  const word = m[1];
  const count = word === "up to x" ? "X" : word === "any number of" ? 99 : word === "up to that many" ? null : NUMBERS[word.replace("up to ", "")];
  if (!count) return null;
  let phrase = m[2];
  const different = / with different names$/.test(phrase);
  if (different) phrase = phrase.replace(/ with different names$/, "");
  const card = cardPhrase(phrase, h);
  if (!card || (xRef && count !== "X" && !card.checks.some(check => check.q === "X"))) return null;
  if (xRef) card.checks = card.checks.map(check => (check.q === "X" ? { ...check, q: xRef } : check));
  const place = m[3].replace(/\b(?:it|them|that card|those cards|the card)\b/, "it");
  const effect = { type: "search", what: "card", filter: card.filter, label: phrase, count, upTo: true, tapped: / tapped/.test(place), ...(card.checks.length ? { checks: card.checks } : {}), ...(different ? { differentNames: true } : {}), ...(count === "X" && xRef ? { xRef } : {}) };
  if ((m = place.match(/^put it (into your hand|into your graveyard|onto the battlefield(?: tapped)?)(?: with (an|two|three) additional \+1\/\+1 counters? on it)?(?:,? then shuffle| and shuffle)?$/))) {
    return [{ ...effect, to: /hand/.test(m[1]) ? "hand" : /graveyard/.test(m[1]) ? "graveyard" : "battlefield", ...(m[2] ? { plus: NUMBERS[m[2]] } : {}) }];
  }
  if (/^(?:then shuffle|shuffle,?) and put it on top(?: of your library)?(?: in any order)?$/.test(place)) return [{ ...effect, to: "top" }];
  if (/^put one onto the battlefield tapped and (?:the other|the rest) into your hand(?:,? then shuffle)?$/.test(place)) return [{ ...effect, to: "split" }];
  return null;
}
