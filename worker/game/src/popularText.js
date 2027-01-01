/**
 * Kartenpaket 9: Einzeltexte der meistgespielten Karten, wo möglich als allgemeine Satzform.
 * `popularSentence` ist die letzte Station in cardText.js; `h.sentence` liest Teilsätze mit allen anderen Modulen.
 */
import { describePeak, peakSentence } from "./peakText.js";
import { describeFan, fanCondition, fanSentence } from "./fanText.js";

const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
export const countWord = word => (/^\d+$/.test(word) ? Number(word) : NUM[word] ?? null);
const KEYWORDS = ["flying", "trample", "haste", "vigilance", "deathtouch", "lifelink", "first strike", "double strike", "indestructible", "hexproof", "menace", "reach"];
/** Verben der dritten Person → Grundform. */
const PERSON = Object.assign(Object.create(null), {
  searches: "search", puts: "put", shuffles: "shuffle", sacrifices: "sacrifice", discards: "discard", draws: "draw", loses: "lose", gains: "gain", creates: "create", mills: "mill", exiles: "exile", returns: "return", reveals: "reveal", untaps: "untap", looks: "look", scries: "scry", surveils: "surveil", proliferates: "proliferate", adds: "add", gets: "get"
});
const VERBS = new Set(Object.values(PERSON));
const secondPerson = text => {
  const own = text.trim()
    .replace(/\bthey control\b/gi, "you control").replace(/\bthey own\b/gi, "you own").replace(/\btheir\b/gi, "your").replace(/ of your choice\b/gi, "")
    .replace(/(^|, (?:then )?(?:and )?|\band |\bthen )([a-z]+)\b/gi, (all, before, word) => (PERSON[word.toLowerCase()] ? `${before}${PERSON[word.toLowerCase()]}` : all));
  // „lose/gain/draw“ stehen sonst mit „you“ am Satzanfang
  const full = /^(?:lose|gain|get) /i.test(own) ? `you ${own}` : own;
  return full[0].toUpperCase() + full.slice(1);
};
const wordsOf = text => {
  const list = text.split(/, and |, | and /);
  return list.every(word => KEYWORDS.includes(word)) ? list : null;
};
const lower = text => String(text).trim().replace(/\.$/, "").replace(/\{[^}]*\}|[^{]+/g, part => (part.startsWith("{") ? part.toUpperCase() : part.toLowerCase()));

/** Kartenfilter aus „creature card“, „nonland permanent cards“, „Equipment“, „card“ … */
function filterOf(phrase, h) {
  const text = phrase.trim().replace(/\bcards\b/, "card").replace(/^(?:an?|any) /, "");
  if (text === "card") return {};
  if (!/ card(?: with |$)/.test(text)) return null;
  if (/\b(?:chosen|named|same|total|different|shares?|that|exiled|revealed|target|other|another)\b/.test(text)) return null;
  const parts = text.match(/^(.+?) card( with .+)?$/);
  const words = parts[1].split(/,? (?:and\/or|or|and) |[ ,]+/);
  if (!words.every(word => /^(?:non-?)?(?:creature|artifact|enchantment|land|planeswalker|instant|sorcery|battle|permanent|historic|legendary|nonlegendary|white|blue|black|red|green|basic|colorless)$/.test(word) || h.isSubtype(word.replace(/^non-/, "")))) return null;
  const basic = words.includes("basic");
  const colorless = words.includes("colorless");
  // „Hero or enchantment card“: das Hauptwort ist selbst ein Kartentyp, also gilt jede Seite für sich
  const sides = parts[1].split(/,? (?:and\/or|or) |, /);
  const isType = word => /^(?:creature|artifact|enchantment|land|planeswalker|instant|sorcery|battle)$/.test(word);
  if (sides.length > 1 && isType(sides.at(-1)) && sides.some(side => !isType(side) && h.isSubtype(side))) {
    const anyOf = sides.map(side => filterOf(`${side} card${parts[2] ?? ""}`, h));
    return anyOf.every(Boolean) ? { anyOf } : null;
  }
  const filter = h.parseCardFilter(`${parts[1].replace(/\b(?:basic|colorless) /g, "")} card${parts[2] ?? ""}`);
  if (!filter || (parts[2] && filter.mvMax === undefined && filter.mvMin === undefined && filter.powerMax === undefined && filter.powerMin === undefined)) return null;
  return { ...filter, ...(basic ? { basic: true } : {}), ...(colorless ? { colorless: true } : {}) };
}

/** Menge vorn: „a“, „up to two“, „any number of“ → { n, min0 } */
function amountOf(words) {
  const text = words.trim();
  if (text === "any number of") return { n: 99, free: true };
  const up = text.match(/^up to (\w+)$/);
  const n = up ? (up[1] === "x" ? "X" : countWord(up[1])) : text === "x" ? "X" : countWord(text);
  return n === null ? null : { n, free: Boolean(up) };
}
const MANY = "(an?|one|two|three|four|five|x|up to \\w+|any number of)";

/** Bedingungen, die erst mit Paket 9 dazukamen. */
export function popularCondition(raw) {
  const t = String(raw).toLowerCase().trim();
  let m;
  if ((m = t.match(/^(?:its|that creature's) (power|toughness|mana value) is (\d+) or (greater|less)$/))) return { kind: "popular", what: "itStat", stat: m[1] === "mana value" ? "mv" : m[1], n: Number(m[2]), op: m[3] === "greater" ? "gte" : "lte" };
  if (/^its power is greater than each other creature's power$/.test(t)) return { kind: "popular", what: "itStrongest" };
  if (/^(?:it|that creature) was attacking$/.test(t)) return { kind: "popular", what: "itAttacked" };
  if (/^(?:it|~) was a creature$/.test(t)) return { kind: "popular", what: "itWas", types: ["creature"], alive: true };
  if ((m = t.match(/^(?:it|that card) (?:was|is|'s) an? (creature|land|artifact|enchantment|instant or sorcery|permanent|nonland) card$/))) return { kind: "popular", what: "itWas", types: m[1].split(" or ") };
  if ((m = t.match(/^you control the (artifact|creature|permanent) with the greatest (mana value|power|toughness) or tied for the greatest (?:mana value|power|toughness)$/))) return { kind: "popular", what: "ownGreatest", type: m[1], stat: m[2] === "mana value" ? "mv" : m[2] };
  if (/^(?:a creature is destroyed|that creature dies|a permanent is destroyed) this way$/.test(t)) return { kind: "popular", what: "destroyedWay" };
  if ((m = t.match(/^you control (\w+) or more (artifact|creature|permanent)s with the same name as one another$/)) && countWord(m[1])) return { kind: "popular", what: "sameName", type: m[2], n: countWord(m[1]) };
  if ((m = t.match(/^you control (\w+) or more permanents you don't own$/)) && countWord(m[1])) return { kind: "popular", what: "borrowed", n: countWord(m[1]) };
  return fanCondition(t);
}

export function popularSentence(raw, specs, h) {
  const mark = specs.length;
  const found = topSentence(raw, specs, h);
  if (found) return found;
  specs.length = mark;
  const fan = fanSentence(raw, specs, h);
  if (fan) return fan;
  specs.length = mark;
  return peakSentence(raw, specs, h);
}

function topSentence(raw, specs, h) {
  const s = lower(raw);
  const mark = specs.length;
  const fail = () => {
    specs.length = mark;
    return null;
  };
  const again = text => h.sentence(text[0].toUpperCase() + text.slice(1), specs);
  let m;

  // ---------- „it“ ist die Karte selbst oder die auslösende Karte ----------
  if (s === "sacrifice it" && h.pronoun()?.it === "self") return [{ type: "selfAct", act: "sacrifice" }];
  if (s === "you may exile it" && specs.length === 0 && h.pronoun()?.died) return [{ type: "may", effects: [{ type: "selfAct", act: "exileGrave" }] }];
  if ((m = s.match(/^(you may )?exile it, then return (?:it|that card) to the battlefield under (?:its owner's|(your)) control$/)) && specs.length === 0 && h.pronoun() && !h.pronoun().died) {
    const blink = [{ type: "blinkIt", control: m[2] ? "you" : "owner" }];
    return m[1] ? [{ type: "may", effects: blink }] : blink;
  }

  // ---------- Bedingung am Satzende oder -anfang ----------
  if ((m = s.match(/^(.+?) if (.+)$/)) && !/\binstead\b|^if |\bas though\b|"/.test(s)) {
    const cond = popularCondition(m[2]);
    if (cond) {
      const effects = again(m[1]);
      return effects ? [{ type: "ifCond", cond, effects }] : fail();
    }
  }

  // ---------- Spielsteine ----------
  if ((m = s.match(/^(you )?create (.+?) tokens? that(?:'s| is| are|'re) (tapped and attacking|tapped|attacking)(?: that player)?$/)) && !/"/.test(s) && !/copy/.test(s)) {
    const words = raw.trim().replace(/\.$/, "").replace(/^you /i, "").replace(/ that(?:'s| is| are|'re) (?:tapped and attacking|tapped).*$/i, "").match(/^create (an?|x|\w+) (.+)$/i);
    const effects = words && m[3] !== "attacking" ? h.sentence(`Create ${/^an?$/i.test(words[1]) ? "a" : words[1]} ${m[3]} ${words[2]}`, specs) : null;
    if (effects) return effects;
    return fail();
  }
  if ((m = raw.trim().replace(/\.$/, "").match(/^(?:you )?create (.+)$/i)) && !/"/.test(raw) && / and (?:an?|one|two|three|four|five|x) /i.test(m[1])) {
    // „create a 2/2 … token and a Food token“
    const parts = m[1].split(/,? and (?=(?:an?|one|two|three|four|five|x) )|, (?=(?:an?|one|two|three|four|five|x) )/i);
    if (parts.length > 1 && parts.every(part => /\btokens?\b/i.test(part)) && !/ where x is /i.test(m[1])) {
      const out = parts.map(part => h.sentence(`Create ${part}`, specs));
      return out.every(list => list?.every(effect => ["token", "namedToken"].includes(effect.type))) ? out.flat() : fail();
    }
  }

  // ---------- Mana ----------
  if ((m = s.match(/^add (\w+) mana of any one color$/))) {
    const n = m[1] === "x" ? { kind: "popX", times: 1 } : countWord(m[1]);
    return n ? [{ type: "manaAny", n }] : null;
  }
  if ((m = s.match(/^add (\w+) mana in any combination of (colors|\{[WUBRGC]\}(?:,? (?:and\/or )?\{[WUBRGC]\})*)(?:, where x is (.+))?$/))) {
    const n = m[1] === "x" ? "X" : countWord(m[1]);
    const xRef = m[3] ? h.parseQuantity(m[3]) : null;
    if (!n || (m[3] && !xRef)) return null;
    return [{ type: "manaMix", n, colors: m[2] === "colors" ? ["W", "U", "B", "R", "G"] : [...m[2].matchAll(/\{(\w)\}/g)].map(x => x[1]), ...(xRef ? { xRef } : {}) }];
  }
  if ((m = s.match(/^add (\w+) (\{[WUBRGC]\})$/)) && countWord(m[1])) return again(`add ${m[2].repeat(countWord(m[1]))}`);
  if ((m = s.match(/^add (\{[WUBRGC]\}) for each (.+)$/))) {
    const q = h.forEach(m[2]);
    return q ? [{ type: "manaMix", n: "X", colors: [m[1][1]], xRef: q }] : null;
  }

  if ((m = s.match(/^add \{([WUBRGC])\} or \{([WUBRGC])\} for each (.+)$/))) {
    const q = h.forEach(m[3]);
    return q ? [{ type: "manaMix", n: "X", colors: [m[1], m[2]], xRef: q }] : null;
  }

  // ---------- Gruppen, auf die der vorige Satz wirkte ----------
  if ((m = s.match(/^(?:those creatures|they) gain ([a-z, ]+?) until end of turn$/)) && specs.length === 0 && wordsOf(m[1])) return [{ type: "grantLast", kws: wordsOf(m[1]), many: true }];
  if ((m = s.match(/^put (an?|two|three) (\+1\/\+1|-1\/-1) counters? on each of those creatures$/))) return [{ type: "groupCounters", n: countWord(m[1]), kind: m[2] }];
  if ((m = s.match(/^((?:[a-z]+, )+and [a-z]+|[a-z]+ and [a-z]+) you control get \+(\d)\/\+(\d) until end of turn$/))) {
    const words = m[1].split(/, and |, | and /).map(word => word.replace(/ves$/, "f").replace(/ies$/, "y").replace(/s$/, ""));
    return words.every(word => h.isSubtype(word)) ? [{ type: "pumpAll", p: Number(m[2]), th: Number(m[3]), spec: { subtypes: words } }] : null;
  }
  if ((m = s.match(/^regenerate target ((?:[a-z]+, )*(?:or )?[a-z]+(?: or [a-z]+)?)$/))) {
    const words = m[1].split(/, or |, | or /);
    if (!words.every(word => h.isSubtype(word))) return null;
    const t = h.addTarget(specs, "target creature");
    if (t === null) return fail();
    specs[t] = { ...specs[t], subtypes: words };
    return [{ type: "regenerate", t }];
  }

  // ---------- Oberste Karte ins Exil, dann spielen ----------
  if ((m = s.match(/^exile the top (?:(two|three|four|five) cards|card) of (that player's|each player's|each opponent's|defending player's) library$/))) {
    const who = { "that player's": { k: "subject" }, "each player's": { k: "each" }, "each opponent's": { k: "eachOpp" }, "defending player's": { k: "defending" } }[m[2]];
    return who.k === "subject" && (specs.length > 0 || !h.pronoun()) ? null : [{ type: "exileTops", who, n: m[1] ? countWord(m[1]) : 1 }];
  }
  if (/^(?:until end of turn, you may cast (?:that card|it)|you may cast (?:that card|it) this turn)$/.test(s) && specs.length === 0 && !h.pronoun()?.cast) return [{ type: "playExiled", next: false, castOnly: true }];
  if (/^you may cast any number of spells from among those cards without paying their mana costs$/.test(s)) return [{ type: "freeCastLast", each: true }];
  if (/^until end of turn, you may play that card without paying its mana cost$/.test(s)) return [{ type: "playExiled", next: false }, { type: "freeCastLast", each: true }];
  if (/^shuffle your library, then exile the top card$/.test(s)) return [{ type: "shuffleLib" }, { type: "exileTop", n: 1 }];
  if (/^each player who searched a library this way shuffles$/.test(s)) return []; // wer sucht, mischt sofort
  if ((m = s.match(/^for each opponent who searches a library this way, (.+)$/))) return again(`For each opponent who does, ${m[1]}`);
  if (/^search your library for an? .+ and put it onto the battlefield$/.test(s)) return again(raw.trim().replace(/\.$/, "").replace(/ and put it onto the battlefield$/i, ", put it onto the battlefield, then shuffle"));

  // ---------- Neutralisieren, Zerstören, Exilieren „this way“ ----------
  if (/^counter (?:that spell|it)$/.test(s) && specs.length === 0) return [{ type: "counterSubject" }];
  if ((m = s.match(/^for each (?:creature|permanent) exiled this way, its controller (creates .+)$/))) {
    const inner = h.parseEffectText(secondPerson(raw.trim().replace(/\.$/, "").slice(-m[1].length)));
    return inner.unparsed.length === 0 && inner.specs.length === 0 ? [{ type: "perExiled", effects: inner.effects }] : null;
  }
  if ((m = s.match(/^add (\{[WUBRGC]\}(?:\{[WUBRGC]\})*), then add \{([WUBRGC])\} for each card named ~ in each graveyard$/i))) {
    return [{ type: "mana", symbols: m[1].toUpperCase().match(/[WUBRGC]/g) }, { type: "manaPer", symbol: m[2].toUpperCase(), q: { kind: "namedInGraves" } }];
  }
  if ((m = s.match(/^return to your hand target (.+?) card in your graveyard with lesser mana value$/))) {
    const filter = filterOf(`${m[1]} card`, h);
    if (!filter) return null;
    specs.push({ kind: "gyFilter", zone: "you", filter, belowSubject: true });
    return [{ type: "reanimate", t: specs.length - 1, to: "hand", counters: 0 }];
  }
  if ((m = s.match(/^~ deals (\d+) damage to them$/)) && specs.length === 0) return again(`~ deals ${m[1]} damage to that player`);
  if (/^you may tap x untapped .+ you control$/.test(s)) {
    const spec = h.parseTargetSpec(`target ${s.match(/untapped (.+) you control$/)[1]}`);
    return spec && !spec.optional ? [{ type: "tapAnyX", spec }] : null;
  }
  if ((m = s.match(/^~ gets \+x\/\+0 until end of turn and deals x damage to the player or planeswalker it's attacking$/))) return [{ type: "pump", p: "X", th: 0, self: true }, { type: "damage", n: "X", to: { k: "defending" } }];
  if (/^each opponent chooses a permanent they control of each permanent type and sacrifices the rest$/.test(s)) return [{ type: "keepPerType" }];

  // ---------- Schutz für den Spieler ----------
  if ((m = s.match(/^you (and (?:permanents|creatures) you control )?gain (hexproof|shroud) until (end of turn|your next turn)$/))) {
    const more = m[1] ? again(`${m[1].slice(4).trim()} gain ${m[2]} until ${m[3]}`) : [];
    return more ? [{ type: "guardNow", what: m[2], until: m[3] === "end of turn" ? "eot" : "myTurn" }, ...more] : fail();
  }
  if (/ also (?:gains?|gets?|has|have) /.test(s)) return again(raw.trim().replace(/\.$/, "").replace(/ also /i, " "));

  // ---------- Bibliothek, Friedhof, Hand ----------
  if ((m = s.match(/^search your library and\/or graveyard for (an?|up to two) (.+?),? (?:reveal (?:it|them),? )?(?:and )?put (?:it|them) (onto the battlefield|into your hand)( tapped)?$/))) {
    const filter = filterOf(m[2], h);
    return filter ? [{ type: "searchTwo", filter, n: m[1] === "up to two" ? 2 : 1, to: /hand/.test(m[3]) ? "hand" : "battlefield", ...(m[4] ? { tapped: true } : {}) }] : null;
  }
  if (/^if you search your library this way, shuffle$/.test(s)) return [];
  if ((m = s.match(/^shuffle (your hand and graveyard|your hand|your graveyard|your graveyard and hand) into your library$/))) return [{ type: "tuckZones", zones: [...(/hand/.test(m[1]) ? ["hand"] : []), ...(/graveyard/.test(m[1]) ? ["graveyard"] : [])] }];
  if (/^you may cast (?:that card|it) this turn$/.test(s) && specs.length > 0 && /^gy/.test(specs.at(-1).kind)) return [{ type: "gyPermit", t: specs.length - 1 }];
  if ((m = s.match(/^(return|put) another (target .+? card(?: with .+?)?) from your graveyard (.+)$/))) {
    const effects = again(`${m[1]} ${m[2]} from your graveyard ${m[3]}`);
    if (!effects) return fail();
    for (let i = mark; i < specs.length; i += 1) {
      const { kind, mvMax, optional, ...more } = specs[i];
      if (kind !== "gyCreature") specs[i] = { ...specs[i], another: true };
      else if (Object.keys(more).length > 0) return fail();
      else specs[i] = { kind: "gyFilter", zone: "you", filter: { anyTypes: ["creature"], ...(mvMax !== undefined ? { mvMax } : {}) }, another: true, ...(optional ? { optional } : {}) };
    }
    return effects;
  }

  // ---------- Typen ----------
  if ((m = s.match(/^it's an? (enchantment|artifact|land)(?: \(it's not a creature\))?$/)) && specs.length === 0) return [{ type: "nowOnly", types: [m[1]] }];
  if (/^those creatures gain /.test(s) && (m = s.match(/^those creatures gain ([a-z, ]+?) until your next turn$/)) && m[1].split(/,? and |, /).every(word => KEYWORDS.includes(word))) return [{ type: "groupUntilNext", kws: m[1].split(/,? and |, /) }];

  // ---------- Kampf ----------
  if (/\bthere's an additional /.test(s)) return again(raw.trim().replace(/\.$/, "").replace(/there's an additional /i, "there is an additional "));
  if (/^at the beginning of that combat, untap all creatures you control$/.test(s)) return [{ type: "extraCombatUntap", all: true }];
  if (/^untap them$/.test(s)) return [{ type: "untapGroup" }];

  // ---------- „twice X“ ----------
  if ((m = s.match(/^create twice x (.+)$/))) {
    const effects = h.sentence(`Create X ${raw.trim().replace(/\.$/, "").replace(/^create twice x /i, "")}`, specs);
    return effects?.length === 1 && effects[0].n === "X" ? [{ ...effects[0], xRef: { kind: "popX", times: 2 } }] : fail();
  }

  // ---------- Opfern ----------
  if ((m = s.match(/^each (player|opponent) sacrifices all (.+?)(?: they control)?( that are one or more colors)?$/)) && !/ that | with /.test(m[2])) {
    const spec = h.groupSpec(m[2]);
    return spec && !spec.ctrl && !spec.optional ? [{ type: "sacAll", who: m[1] === "player" ? "each" : "opp", spec, ...(m[3] ? { colored: true } : {}) }] : null;
  }
  if ((m = s.match(/^each (?:player|opponent) who can't (.+)$/))) {
    const effects = again(secondPerson(m[1]));
    return effects && specs.length === mark ? [{ type: "whoCant", effects }] : fail();
  }

  // ---------- Handlungen anderer Spieler, aus deren Sicht gelesen ----------
  if ((m = s.match(/^(each player|each opponent|each other player|that player|its controller|that creature's controller|that permanent's controller|its owner|target player|target opponent|each of those players) (may )?([a-z]+) (.+)$/)) && PERSON[m[3]] !== undefined || (m && m[2] && VERBS.has(m[3]))) {
    const text = raw.trim().replace(/\.$/, "").slice(m[1].length + 1 + (m[2]?.length ?? 0));
    // „its controller loses 2 life and you gain 2 life“: Der zweite Teil gilt wieder dir.
    const yours = text.match(/^(.+?),? and (you (?:gain|lose|draw|create|may) .+)$/i);
    if (yours) {
      const first = h.sentence(`${raw.slice(0, raw.length - raw.trimStart().length + m[1].length)} ${m[2] ?? ""}${yours[1]}`, specs);
      const second = first && h.sentence(yours[2][0].toUpperCase() + yours[2].slice(1), specs);
      return second ? [...first, ...second] : fail();
    }
    if (/\b(?:you|your)\b/i.test(text)) return null; // Mengen aus deiner Sicht dürfen nicht für den anderen Spieler gezählt werden
    const own = secondPerson(text);
    if (/~|\btarget\b|\bthat (?:player|opponent)\b/i.test(own)) return null;
    const inner = h.parseEffectText(own);
    if (inner.unparsed.length > 0 || inner.specs.length > 0 || inner.effects.length === 0) return null;
    let who = { "each player": { k: "each" }, "each opponent": { k: "eachOpp" }, "each other player": { k: "eachOpp" } }[m[1]] ?? null;
    if (m[1].startsWith("target ")) {
      const t = h.addTarget(specs, m[1]);
      if (t === null) return fail();
      who = { k: "target", t };
    } else if (!who) {
      const last = specs.length - 1;
      const player = last >= 0 && ["player", "opponent"].includes(specs[last].kind);
      if (m[1] === "that player") who = player ? { k: "target", t: last } : specs.length === 0 && h.pronoun() ? { k: "subject" } : null;
      else if (m[1] !== "each of those players") who = last >= 0 && !player && !/^gy/.test(specs[last].kind) ? { k: "controllerOf", t: last } : specs.length === 0 && h.pronoun() ? { k: "itsController" } : null;
      if (!who) return fail();
      if (m[1] === "its owner") who = { ...who, owner: true };
    }
    // „Its controller sacrifices it at the beginning of the next end step“: „it“ ist das Ziel
    if (who.k === "controllerOf") inner.effects = inner.effects.map(item => (item.type === "delayedLast" ? { ...item, t: who.t } : item));
    return [{ type: "asEach", who, ...(m[2] ? { may: true } : {}), effects: inner.effects }];
  }

  // ---------- Von der Hand, aus dem Friedhof ----------
  if ((m = s.match(new RegExp(`^(you may )?put ${MANY} (.+?) from your hand onto the battlefield( tapped)?$`)))) {
    const [amount, filter] = [amountOf(m[2]), filterOf(m[3], h)];
    if (!amount || !filter || amount.n === "X") return null;
    return [{ type: "zonePick", from: "hand", to: "battlefield", filter, n: amount.n, ...(m[1] || amount.free ? { free: true } : {}), ...(m[4] ? { tapped: true } : {}) }];
  }
  if ((m = s.match(new RegExp(`^(you may )?(?:return|put) ${MANY} (.+?) from (your graveyard|among (?:the )?cards milled this way|among them) (?:to|onto|into) (your hand|the battlefield)( tapped)?$`))) && !/\btarget\b/.test(s)) {
    const [amount, filter] = [amountOf(m[2]), filterOf(m[3], h)];
    if (!amount || !filter) return null;
    return [{ type: "zonePick", from: m[4] === "your graveyard" ? "graveyard" : "them", to: /hand/.test(m[5]) ? "hand" : "battlefield", filter, n: amount.n, ...(m[1] || amount.free ? { free: true } : {}), ...(m[6] ? { tapped: true } : {}) }];
  }
  if ((m = s.match(new RegExp(`^you may reveal ${MANY} (.+?) from among them and put (?:it|them) (into your hand|onto the battlefield)$`)))) {
    const [amount, filter] = [amountOf(m[1]), filterOf(m[2], h)];
    return amount && filter ? [{ type: "zonePick", from: "them", to: /hand/.test(m[3]) ? "hand" : "battlefield", filter, n: amount.n, free: true }] : null;
  }
  if ((m = s.match(/^put (one|two) of (?:them|those cards) into your hand,? (?:and )?(?:the other|one) (into your graveyard|on the bottom of your library)$/))) return [{ type: "zonePick", from: "them", to: "hand", filter: {}, n: countWord(m[1]) }, { type: "lookRest", to: /graveyard/.test(m[2]) ? "graveyard" : "bottom" }];
  if (/^put one of (?:them|those cards) into your hand, (?:put )?one (?:of them )?on top of your library, and one (?:of them )?on the bottom of your library$/.test(s)) return [{ type: "zonePick", from: "them", to: "hand", filter: {}, n: 1 }, { type: "zonePick", from: "them", to: "bottom", filter: {}, n: 1 }];
  if (/^put one of (?:them|those cards) into your hand, put one of them on the bottom of your library, and exile one of them$/.test(s)) return [{ type: "zonePick", from: "them", to: "hand", filter: {}, n: 1 }, { type: "zonePick", from: "them", to: "bottom", filter: {}, n: 1 }, { type: "zonePick", from: "them", to: "exile", filter: {}, n: 1 }];
  if (/^reveal the top card of your library and put (?:that card|it) into your hand$/.test(s)) return [{ type: "revealDraw" }];

  // ---------- Leben ----------
  if ((m = s.match(/^((?:target|each) (?:opponent|player)|that player|its controller) (loses|gains) life equal to (.+)$/))) {
    const effects = again(`${m[1]} ${m[2]} x life, where x is ${m[3]}`);
    if (effects) return effects;
    const own = m[3] === "its power" || m[3] === "its toughness" || m[3] === "its mana value" ? { kind: "stat", ref: "it", stat: m[3] === "its mana value" ? "mv" : m[3].slice(4) } : null;
    if (!own || /target/.test(m[1])) {
      const t = own && /target/.test(m[1]) ? h.addTarget(specs, m[1]) : null;
      return t === null ? fail() : [{ type: "life", who: { k: "target", t }, n: "X", ...(m[2] === "loses" ? { negate: true } : {}), xRef: { ...own, ref: "subject" } }];
    }
    return fail();
  }

  // ---------- Marken ----------
  if ((m = s.match(/^put (.+? counters?) on (target .+?) other than ~$/))) return again(`put ${m[1]} on another ${m[2]}`);
  if ((m = s.match(/^put (an?|one|two|three) ([+-]1\/[+-]1) counters? on an? (creature|artifact|permanent) you control$/))) return [{ type: "popCounter", n: countWord(m[1]), kind: m[2], what: m[3] }];
  if ((m = s.match(/^put (an?|one|two|three) ([+-]1\/[+-]1|[a-z]+) counters? on each (.+)$/)) && !/target|counter/.test(m[3])) {
    const spec = h.parseTargetSpec(`target ${m[3].replace(/^other /, "another ").replace(/ and\/or /g, " or ")}`);
    if (spec && !["player", "opponent", "any", "spell"].includes(spec.kind) && !/^gy/.test(spec.kind)) return [{ type: "countersEach", n: countWord(m[1]), kind: m[2], spec: spec.kind === "myCreature" ? { ...spec, kind: "creature", ctrl: "you" } : spec }];
  }

  // ---------- Aufzählung: „sacrifice a creature, discard a card, and lose 3 life“ ----------
  if (/^[^,]+(?:, [^,]+)*,? and [^,]+$/.test(s) && /,/.test(s) && !/"|\b(?:if|then|where|choose|when)\b/.test(s)) {
    const parts = raw.trim().replace(/\.$/, "").split(/, and |, /);
    if (parts.length > 1 && parts.every(part => VERBS.has(part.split(" ")[0].toLowerCase()))) {
      const out = [];
      for (const part of parts) {
        const effects = h.sentence(part[0].toUpperCase() + part.slice(1), specs);
        if (!effects) return fail();
        out.push(...effects);
      }
      return out;
    }
  }

  // ---------- „and“-Ketten: beide Hälften müssen für sich verständlich sein ----------
  if ((m = s.match(/^(.+?),? then (.+)$/)) && !/then (?:draws|gains|loses|discards|mills|creates) /.test(s) && !/"|\bif\b|\bthis way\b/.test(s) && !/^(?:search|look|reveal)/.test(s)) {
    const text = raw.trim().replace(/\.$/, "");
    const at = text.toLowerCase().search(/,? then /);
    const [left, right] = [text.slice(0, at), text.slice(at).replace(/^,? then /i, "")];
    const first = h.sentence(left, specs);
    const second = first && h.sentence(right[0].toUpperCase() + right.slice(1), specs);
    if (second) return [...first, ...second];
    specs.length = mark;
  }
  return null;
}

/** Dauertexte, die eine ganze Zeile füllen. */
export function popularLine(line, result, h) {
  const s = lower(line);
  let m;
  const push = (key, item) => {
    result[key] = [...(result[key] ?? []), item];
    return true;
  };
  if (/^you may cast spells from your hand without paying their mana costs$/.test(s)) {
    result.freeHand = true;
    return true;
  }
  if ((m = s.match(/^when the (second|third|fourth|fifth|sixth|seventh|eighth|tenth|twelfth) (.+?) counter is put on ~, (.+)$/))) {
    const n = { second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, tenth: 10, twelfth: 12 }[m[1]];
    const inner = h.parseEffectText(line.trim().slice(line.trim().indexOf(" on ~, ") + 7));
    if (inner.unparsed.length > 0) return false;
    return push("triggers", { event: "nthCounter", counter: m[2], n, text: line, ...inner });
  }
  // „{T}: Add {C}. If ~ has a luck counter on it, instead add one mana of any color.“
  if ((m = line.trim().match(/^(\{T\}: Add [^.]+)\. If (.+?), (?:instead add|add) (.+?)( instead)?\.?$/i)) && (m[4] || /, instead add /i.test(line)) && !/that type|that color|spend/i.test(m[3])) {
    const cond = h.condition(m[2]);
    const [base, other] = [m[1], `{T}: Add ${m[3]}`].map(text => h.parseCard({ name: "~", typeLine: "Artifact", oracleText: `${text}.` }));
    if (cond && [base, other].every(part => part.manaAbilities?.length > 0 && part.notes.length === 0)) {
      result.manaAbilities = [...(result.manaAbilities ?? []), ...base.manaAbilities.map(item => ({ ...item, cond: { kind: "not", cond } })), ...other.manaAbilities.map(item => ({ ...item, cond }))];
      return true;
    }
  }
  if ((m = s.match(/^each creature( you control)? gets \+(\d)\/\+(\d) for each other creature (you control|on the battlefield) that shares (?:at least one|a) creature type with it$/))) {
    return push("statics", { scope: m[1] ? "you" : "all", spec: { kind: "creature" }, permanents: true, p: 0, th: 0, grants: [], perQ: { p: Number(m[2]), th: Number(m[3]), each: true, q: { kind: "sharedTypes", mine: m[4] === "you control" } } });
  }
  if (/^you may activate abilities of creatures you control as though those creatures had haste$/.test(s)) {
    result.readyAbilities = true;
    return true;
  }
  if ((m = s.match(/^lands you control enter untapped$/)) || (m = s.match(/^permanents you control enter untapped$/))) {
    result.entersUntapped = /^lands/.test(s) ? "land" : "permanent";
    return true;
  }
  if (/^~ is the chosen type in addition to its other types$/.test(s)) return push("shaping", { scope: "self", shape: { keep: true, chosenType: true } });
  if ((m = s.match(/^(creature|artifact|enchantment|instant|sorcery) and (creature|artifact|enchantment|instant|sorcery) spells you control can't be countered$/))) {
    result.spellsUncounterable = { anyTypes: [m[1], m[2]] };
    return true;
  }
  if ((m = s.match(/^(each (?:other )?creature you control|creatures you control|~) gets? \+(\d)\/\+(\d) for each time it has attacked this turn$/))) {
    return push("statics", { scope: m[1] === "~" ? "self" : /other/.test(m[1]) ? "youOther" : "you", permanents: true, ...(m[1] === "~" ? {} : { spec: { kind: "creature" } }), p: 0, th: 0, grants: [], perQ: { p: Number(m[2]), th: Number(m[3]), each: true, q: { kind: "attackedTimes" } } });
  }
  return false;
}

export function describePopular(effect) {
  const zones = { hand: "auf die Hand", battlefield: "aufs Schlachtfeld", bottom: "unter die Bibliothek", exile: "ins Exil" };
  switch (effect.type) {
    case "selfAct": return effect.act === "sacrifice" ? "Opfere diese Karte." : "Schicke die Karte ins Exil.";
    case "manaMix": return `Erhalte ${effect.n === "X" ? "X" : effect.n} Mana (${effect.colors.join("/")}).`;
    case "zonePick": return `Lege ${effect.free ? "bis zu " : ""}${effect.n === 99 ? "beliebig viele" : effect.n} passende Karte(n) ${zones[effect.to]}.`;
    case "revealDraw": return "Decke die oberste Karte auf und nimm sie auf die Hand.";
    case "guardNow": return "Du bist vorübergehend nicht als Ziel wählbar.";
    case "searchTwo": return "Durchsuche Bibliothek und Friedhof.";
    case "tuckZones": return "Mische Hand und/oder Friedhof in die Bibliothek.";
    case "nowOnly": return "Die Karte verliert ihre übrigen Kartentypen.";
    case "groupUntilNext": return `Die Gruppe erhält bis zu deinem nächsten Zug: ${effect.kws.join(", ")}.`;
    case "untapGroup": return "Enttappe sie.";
    case "sacAll": return "Alle passenden Permanents werden geopfert.";
    case "whoCant": return "Wer nicht konnte: " + effect.effects.map(describePopular).filter(Boolean).join(" ");
    case "asEach": return effect.may ? "Der betroffene Spieler darf handeln." : "Die betroffenen Spieler handeln der Reihe nach.";
    case "groupCounters": return `Lege je ${effect.n}× ${effect.kind} auf diese Kreaturen.`;
    case "counterSubject": return "Neutralisiere diesen Zauber.";
    case "perExiled": return "Je ins Exil geschicktem Permanent handelt dessen Beherrscher.";
    case "tapAnyX": return "Du darfst beliebig viele passende Karten tappen.";
    case "keepPerType": return "Jeder Gegner behält je Kartentyp ein Permanent und opfert den Rest.";
    case "repeatX": return `X-mal: ${effect.effects.map(describePopular).filter(Boolean).join(" ")}`;
    case "popCounter": return `Lege ${effect.n}× ${effect.kind} auf ein eigenes Permanent.`;
    default: return describeFan(effect) ?? describePeak(effect);
  }
}
export { filterOf, lower };
