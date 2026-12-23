/** Wiederkehrende Satzformen, die auf mehrseitigen Karten häufig sind, aber auch auf gewöhnlichen Karten stehen. */
const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const N = "(\\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten)";
const num = word => (/^\d+$/.test(word) ? Number(word) : NUMBERS[word]);
const singular = word => word.replace(/ves$/, "f").replace(/(?<!s)s$/, "");
const COLORED = /\b(?:white|blue|black|red|green|colorless|legendary|nonland|noncreature|basic|historic)\b/;

/** „instant, sorcery, or Faerie“ → „instant|sorcery|faerie“ (nur Typen und Untertypen). */
function cardKinds(text) {
  if (text === "card" || text === "") return "card";
  const words = text.replace(/ cards?$/, "").split(/,? (?:and\/or|and|or) |, /).map(word => word.trim());
  return words.every(word => /^[a-z]+$/.test(word) && !COLORED.test(word)) ? (words.length > 1 && words.includes("permanent") ? null : words.join("|")) : null;
}

/** Karten aus den gerade gemahlenen: „put a creature card from among them into your hand“. */
function fromMilled(text) {
  const m = text.match(new RegExp(`^(you may )?(?:put|return) (up to )?(?:(all|any number of) |${N} )(.*?)cards? (?:from among (?:them|the milled cards|the cards milled this way)|milled this way) (into your hand|to your hand|onto the battlefield|to the battlefield)$`));
  if (!m) return null;
  const what = cardKinds(m[5].trim());
  if (!what) return null;
  return { type: "lookTake", from: "milled", what, count: m[3] ? 99 : num(m[4]), optional: Boolean(m[1] || m[2] || m[3] === "any number of"), ...(/battlefield/.test(m[6]) ? { to: "battlefield" } : {}) };
}

const ROLES = "monster|cursed|royal|sorcerer|wicked|virtuous|young hero";

export function extraSentence(lower, s, specs, h) {
  let m;
  const mark = specs.length;
  const undo = () => {
    specs.length = mark;
    return null;
  };
  // „Then if there are three or more bore counters on it, remove those counters and transform it“
  if ((m = lower.match(new RegExp(`^(?:then )?if (?:there are|~ has|it has) ${N} or more ([a-z]+|\\+1/\\+1) counters on (?:it|~), (you may )?remove (?:those counters|them|all of them)(?: and |, )transform (?:it|~)(?:, and (.+))?$`)))) {
    const more = m[4] ? h.parseSentence(m[4], specs) : [];
    if (!more) return undo();
    const effects = [{ type: "dropCounters", counter: m[2] }, { type: "transform" }, ...more];
    return [{ type: "ifCond", cond: { kind: "selfCounters", counter: m[2], n: num(m[1]) }, effects: m[3] ? [{ type: "may", effects }] : effects }];
  }
  if ((m = lower.match(/^remove all (?:([a-z]+|[+-]1\/[+-]1) )?counters from (~|it|(?:up to one )?(?:other |another )?target .+)$/))) {
    if (/^(?:~|it)$/.test(m[2])) return m[2] === "it" && specs.length > 0 ? null : [{ type: "dropCounters", ...(m[1] ? { counter: m[1] } : {}) }];
    const t = targetOf(m[2], specs, h);
    return t === null ? undo() : [{ type: "dropCounters", t, ...(m[1] ? { counter: m[1] } : {}) }];
  }
  // Verzögert: „… at the beginning of the next end step / upkeep“
  if ((m = s.match(/^(transform ~|return (?:~|it) to the battlefield transformed .+?|flip ~) at the beginning of the next (end step|upkeep)$/i))) {
    const inner = h.parseSentence(m[1], specs);
    return inner ? [{ type: "later", at: m[2].toLowerCase() === "upkeep" ? "upkeep" : "end", effects: inner }] : undo();
  }
  if ((m = lower.match(new RegExp(`^mill ${N} cards?, then ((?:you may )?(?:put|return) .+)$`)))) {
    const take = fromMilled(m[2]);
    return take ? [{ type: "mill", who: { k: "you" }, n: num(m[1]) }, take] : null;
  }
  if (/milled this way|the milled cards/.test(lower)) {
    const take = fromMilled(lower);
    if (take) return [take];
  }
  if ((m = lower.match(new RegExp(`^(?:you may )?untap up to ${N} (creatures?|lands?|artifacts?|permanents?) you control$`)))) return [{ type: "untapPick", n: num(m[1]), what: singular(m[2]) }];
  if ((m = s.match(/^((?:un)?tap) each (.+?) you control$/i))) return h.parseSentence(`${m[1]} all ${m[2].replace(/^(creature|land|artifact|permanent)$/i, "$1s")} you control`, specs) ?? undo();
  if ((m = s.match(/^(target (?:player|opponent)) creates (.+)$/i))) {
    const t = h.addTarget(specs, m[1].toLowerCase());
    const made = t === null ? null : h.parseSentence(`Create ${m[2]}`, specs);
    return made?.every(effect => effect.type === "token" && !effect.forWho && typeof effect.n === "number") ? made.map(effect => ({ ...effect, forWho: { k: "target", t } })) : undo();
  }
  if ((m = lower.match(new RegExp(`^create an? (${ROLES}) role token attached to (~|it|that creature|(?:up to one )?(?:another )?target .+)$`)))) {
    if (m[2] === "~") return [{ type: "role", role: m[1] }];
    if (!m[2].includes("target ")) return specs.length === 1 ? [{ type: "role", role: m[1], t: 0 }] : null;
    const t = targetOf(m[2], specs, h);
    return t === null ? undo() : [{ type: "role", role: m[1], t }];
  }
  if ((m = lower.match(/^return all (creature|artifact|enchantment|land|permanent) cards with (power|mana value) (\d+) or less from your graveyard to (your hand|the battlefield)$/))) {
    return [{ type: "gyAll", what: m[1], stat: m[2] === "power" ? "power" : "manaValue", max: Number(m[3]), to: m[4] === "your hand" ? "hand" : "battlefield" }];
  }
  if ((m = lower.match(/^(you may have )?(?:it|~) fights? (.*target .+)$/)) && (!m[1] || h.pronoun()?.it === "self" || /~/.test(lower))) {
    const attacker = specs.length === 1 && !m[1] && /^it /.test(lower) ? { a: 0 } : specs.length === 0 ? { selfA: true } : null;
    const b = attacker ? targetOf(m[2], specs, h) : null;
    if (b === null) return undo();
    const fight = { type: "fight", ...attacker, b };
    return [m[1] ? { type: "may", effects: [fight] } : fight];
  }
  // „You gain 2 life for each creature you control“
  if ((m = s.match(/^(.+?) (loses?|gains?) (\d+) life for each (.+)$/i)) && !/^(?:if|when|then|you may)\b/i.test(m[1])) {
    const q = h.parseQuantity(`the number of ${plural(m[4])}`, phrase => h.parseTargetSpec(phrase));
    const n = Number(m[3]);
    const base = q && n > 0 ? h.parseSentence(`${m[1]} ${m[2]} 1 life`, specs) : null;
    if (base?.length === 1 && base[0].type === "life" && Math.abs(base[0].n ?? base[0].delta ?? 0) === 1) {
      const key = base[0].n !== undefined ? "n" : "delta";
      return [{ type: "times", q, effects: [{ ...base[0], [key]: base[0][key] * n }] }];
    }
    return undo();
  }
  return null;
}

const plural = text => text.replace(/^((?:(?:other|artifact|legendary|nontoken|tapped|untapped|attacking) )*)([A-Za-z]+)/, (_, before, noun) => `${before}${noun}${/s$/.test(noun) ? "" : "s"}`);

function targetOf(phrase, specs, h) {
  const optional = phrase.startsWith("up to one ");
  const t = h.addTarget(specs, phrase.replace(/^up to one (?:other )?/, all => (/other/.test(all) ? "another " : "")).replace(/^other target/, "another target"));
  if (t !== null && optional) specs[t] = { ...specs[t], optional: true };
  return t;
}

export function extraLine(line, result, h) {
  const s = line.trim().replace(/\.$/, "");
  let m;
  // „Other Wolves and Werewolves you control get +1/+1 and have trample“
  if ((m = s.match(/^(?:(Other) ([A-Z][a-z]+) and ([A-Z][a-z]+)(?: creatures)? you control|Each (other) creature you control that's an? ([A-Z][a-z]+) or an? ([A-Z][a-z]+)) (?:gets? ([+-]\d+)\/([+-]\d+))?(?: and )?(?:ha(?:ve|s) ([a-z, ]+))?$/))) {
    const grants = (m[9] ?? "").split(/, and |, | and /).map(word => word.trim()).filter(Boolean);
    if (!m[7] && grants.length === 0) return false;
    if (!grants.every(word => KEYWORDS.has(word))) return false;
    result.statics.push({ scope: "youOther", anyOf: [m[2] ?? m[5], m[3] ?? m[6]].map(word => singular(word.toLowerCase())), p: Number(m[7] ?? 0), th: Number(m[8] ?? 0), grants });
    return true;
  }
  // „Creature spells you cast have convoke“
  if ((m = s.match(/^(.+?) spells you cast have (convoke|improvise)$/i))) {
    const filter = h.castFilter(`${/^[aeiou]/i.test(m[1]) ? "an" : "a"} ${m[1].toLowerCase()} spell`) ?? h.castFilter(m[1].toLowerCase());
    if (!filter) return false;
    (result.spellHelp ??= []).push({ filter, help: m[2].toLowerCase() });
    return true;
  }
  return false;
}
const KEYWORDS = new Set(["trample", "flying", "haste", "vigilance", "lifelink", "deathtouch", "menace", "first strike", "double strike", "hexproof", "indestructible", "reach", "ward"].filter(word => word !== "ward"));

/** Vergleiche mit Mengen: „you have seven or more cards in your graveyard“, „that creature has toughness 6 or greater“. */
export function extraCondition(t, parseQuantity) {
  let m;
  const least = (q, n) => (q ? { kind: "quantityAtLeast", q, n } : null);
  if ((m = t.match(new RegExp(`^(?:you have|there are) ${N} or more (.*cards? in (?:your graveyard|your hand|all graveyards))$`)))) return least(parseQuantity(`the number of ${m[2]}`), num(m[1]));
  if ((m = t.match(new RegExp(`^you have ${N} or more cards in hand$`)))) return least(parseQuantity("the number of cards in your hand"), num(m[1]));
  if ((m = t.match(/^its toughness is (\d+) or less$/))) return { kind: "not", cond: least(parseQuantity("its toughness"), Number(m[1]) + 1) };
  if ((m = t.match(/^(?:that creature|it) has (power|toughness) (\d+) or greater$/))) return least(parseQuantity(`that creature's ${m[1]}`), Number(m[2]));
  if ((m = t.match(new RegExp(`^that creature has ${N} or more ([+-]1/[+-]1|[a-z]+) counters on it$`)))) return least(parseQuantity(`the number of ${m[2]} counters on that creature`), num(m[1]));
  if ((m = t.match(new RegExp(`^(?:there are|it has|~ has) ${N} or more ([+-]1/[+-]1|[a-z]+) counters on (?:it|~)$`)))) return { kind: "selfCounters", counter: m[2], n: num(m[1]) };
  if ((m = t.match(/^(?:there are|it has|~ has) no ([a-z]+) counters on (?:it|~)$/)) || (m = t.match(/^~ has no ([a-z]+) counters on it$/))) return { kind: "not", cond: { kind: "selfCounters", counter: m[1], n: 1 } };
  if ((m = t.match(/^an? (creature|land|artifact|enchantment|instant|sorcery)(?: or (sorcery|creature|land|artifact))? card was milled this way$/))) {
    const conds = [m[1], m[2]].filter(Boolean).map(type => ({ kind: "milledType", type }));
    return conds.length === 1 ? conds[0] : { kind: "anyOf", conds };
  }
  if ((m = t.match(/^you have (\d+) or more life$/))) return least(parseQuantity("your life total"), Number(m[1]));
  if ((m = t.match(new RegExp(`^~ has ${N} or fewer ([a-z]+) counters on (?:it|him|her|~)$`)))) return { kind: "not", cond: { kind: "selfCounters", counter: m[2], n: num(m[1]) + 1 } };
  if ((m = t.match(/^~ has (flying|first strike|trample|vigilance|haste|lifelink|deathtouch)$/))) return { kind: "selfKeyword", word: m[1] };
  if ((m = t.match(/^each player has (\d+) or less life$/))) return { kind: "allLifeAtMost", n: Number(m[1]) };
  if ((m = t.match(new RegExp(`^(a player|an opponent) has ${N} or fewer cards in hand$`)))) return { kind: "handAtMost", who: m[1] === "a player" ? "any" : "opp", n: num(m[2]) };
  return null;
}
