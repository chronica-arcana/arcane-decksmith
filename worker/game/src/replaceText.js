/**
 * Kartenpaket 7: Ersatzeffekte („If … would …, … instead“).
 *
 * Dauerhafte Regeln stehen in `rules.replace` (Liste), „this turn“-Regeln legt der Effekt { type: "turnReplace", rule } an.
 * Regelform: { on, … } mit on = damage | die | graveyard | draw | gain | lose | counter | token | mill | dice | coin | lifeFloor.
 */
const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, ten: 10 };
const num = word => (/^\d+$/.test(word) ? Number(word) : NUMBERS[word] ?? null);
const NAMED = "treasure|food|clue|blood|map|gold|powerstone";
const quoteSafe = text => text.split(/("[^"]*")/).map((part, i) => (i % 2 ? part : part.toLowerCase())).join("");
const many = word => ({ twice: 2, double: 2, triple: 3, "three times": 3 }[word]);

/** Quelle des Schadens: „a red source you control“, „a creature you control with a +1/+1 counter on it“, „~“. */
function damageSource(phrase, h) {
  if (phrase === "~") return { self: true };
  if (/^(?:enchanted|equipped) creature$/.test(phrase)) return { host: true };
  const m = phrase.match(/^(an?|another|any) (.+)$/);
  if (!m) return null;
  const out = m[1] === "another" ? { another: true } : {};
  let rest = m[2];
  let c;
  if ((c = rest.match(/^(.*?)(?:source|spell)( you control| an opponent controls)?( with an odd mana value)?$/)) || (c = rest.match(/^((?:.+ )?(?:instant or sorcery) )spell( you control)?()$/))) {
    if (c[2]) out.ctrl = c[2] === " you control" ? "you" : "opp";
    if (c[3]) out.odd = true;
    const words = c[1].trim();
    if (words) {
      const filter = h.castFilter(`${words} spell`);
      if (!filter) return null;
      out.filter = filter;
    }
    if (/spell/.test(rest)) out.spell = true;
    return out;
  }
  if ((c = rest.match(/^(.+?) that entered this turn$/))) {
    out.entered = true;
    rest = c[1];
  }
  const spec = h.parseTargetSpec(`target ${rest}`);
  if (!spec || ["player", "opponent", "any", "spell"].includes(spec.kind)) return null;
  return { ...out, spec };
}

const VICTIMS = [
  [/^an opponent or a permanent an opponent controls$/, { opp: true }],
  [/^(?:a permanent or player|a player or permanent)$/, {}],
  [/^(?:an opponent|a player or planeswalker an opponent controls)$/, { opp: true, player: true }],
  [/^(?:a player|a player or battle)$/, { player: true }],
  [/^(?:you|you or a permanent you control)$/, { mine: true }],
  [/^enchanted player$/, { hostPlayer: true }],
  [/^enchanted player or a permanent enchanted player controls$/, { hostPlayer: true, all: true }],
  [/^(?:equipped|enchanted) creature$/, { host: true }],
  [/^~$/, { self: true }]
];
function victimOf(phrase, h) {
  if (!phrase) return {};
  const known = VICTIMS.find(([re]) => re.test(phrase));
  if (known) return known[1];
  const spec = h.parseTargetSpec(`target ${phrase.replace(/^an? /, "")}`);
  return spec && !["player", "opponent", "any", "spell"].includes(spec.kind) ? { spec } : null;
}

/** Zusätzlicher Spielstein: „an additional Food token“, „a 1/1 white Soldier creature token“ */
function tokenOf(phrase, h) {
  const named = phrase.match(new RegExp(`^an? (?:additional )?(${NAMED}) token$`));
  const text = named ? `Create a ${named[1][0].toUpperCase()}${named[1].slice(1)} token` : `Create ${phrase.replace(/^an additional /, "a ").replace(/\b(white|blue|black|red|green|colorless) ([a-z]+)/g, (_, color, word) => `${color} ${word[0].toUpperCase()}${word.slice(1)}`)}`;
  const parsed = h.parseEffectText(text);
  return parsed.unparsed.length + parsed.specs.length === 0 && parsed.effects.length === 1 && ["token", "namedToken"].includes(parsed.effects[0].type) ? parsed.effects : null;
}

/** Liest eine Ersatzregel; `turn` steht für „this turn“. */
export function readReplacement(raw, h) {
  let s = quoteSafe(raw.trim().replace(/\.$/, "")).replace(/^[a-z][a-z' ]{2,30} — (?=if )/, "");
  let m;
  let turn = false;
  if (/ this turn(?=,| )/.test(s) && /^(?:if|until)/.test(s) && !/that entered this turn|dealt damage by ~ this turn/.test(s)) {
    turn = true;
    s = s.replace(/ this turn(?=,| )/, "");
  }
  if ((m = s.match(/^until end of turn, (if .+)$/))) [s, turn] = [m[1], true];
  const done = rule => ({ rule, turn });

  // Schaden vervielfachen oder erhöhen
  if ((m = s.match(/^if (.+?) would deal (combat |noncombat )?damage(?: to (.+?))?, (?:instead )?it deals (?:(double|triple|twice|three times) that(?: much)? damage|that much damage plus (\d+|an amount of damage equal to .+?|x, where x is .+?))(?: to (?:that|equipped|enchanted) [a-z ]+?)?(?: instead)?$/))) {
    const from = damageSource(m[1], h);
    const to = victimOf(m[3], h);
    if (!from || !to || !/instead/.test(s)) return null;
    const rule = { on: "damage", from, to, ...(m[2] ? { combat: m[2] === "combat " } : {}), mult: m[4] ? many(m[4]) : 1 };
    if (m[5]) {
      if (/^\d+$/.test(m[5])) rule.plus = Number(m[5]);
      else {
        rule.plusQ = h.parseQuantity(m[5].replace(/^an amount of damage equal to |^x, where x is /, ""), phrase => h.parseTargetSpec(phrase));
        if (!rule.plusQ) return null;
      }
    }
    return done(rule);
  }
  if ((m = s.match(/^if damage would be dealt to ~, put that many \+1\/\+1 counters on it instead$/))) return done({ on: "damage", from: {}, to: { self: true }, become: "counters" });
  if ((m = s.match(/^if (.+?) would deal (combat |noncombat )?damage to (.+?), put that many -1\/-1 counters on that creature instead$/))) {
    const [from, to] = [damageSource(m[1], h), victimOf(m[3], h)];
    return from && to?.spec ? done({ on: "damage", from, to, ...(m[2] ? { combat: m[2] === "combat " } : {}), become: "minus" }) : null;
  }
  if ((m = s.match(/^(?:if (.+?), )?damage that would reduce your life total to less than 1 reduces it to 1 instead$/))) {
    const cond = m[1] ? h.condition(m[1]) : null;
    return m[1] && !cond ? null : done({ on: "lifeFloor", ...(cond ? { cond } : {}) });
  }

  // Sterben und Friedhof
  if ((m = s.match(/^if (~|an? .+?|another .+?) would (?:die|be put into a graveyard from the battlefield), (?:exile it instead|instead exile (?:it|that card))(?:(?:\. when you do, | and )(.+))?$/))) {
    const rule = { on: "die", to: "exile" };
    if (m[1] === "~") rule.self = true;
    else {
      let phrase = m[1].replace(/^(?:an?|another) /, "");
      if (/^another /.test(m[1])) rule.another = true;
      const hit = phrase.match(/^(.+?) dealt damage by ~ this turn$/);
      if (hit) [phrase, rule.hitBySelf] = [hit[1], true];
      const spec = h.parseTargetSpec(`target ${phrase}`);
      if (!spec || ["player", "opponent", "any", "spell"].includes(spec.kind)) return null;
      rule.spec = spec;
    }
    if (m[2]) {
      if (/\bthat creature's\b|\bits\b/.test(m[2])) return null;
      const parsed = h.parseEffectText(raw.trim().slice(-(m[2].length + 1)).replace(/^\W/, ""));
      if (parsed.unparsed.length + parsed.specs.length > 0) return null;
      rule.effects = parsed.effects;
    }
    return done(rule);
  }
  if ((m = s.match(/^if ~ would be put into a graveyard from anywhere, (?:reveal ~ and shuffle it into its owner's library|(exile it)) instead$/))) return done({ on: "graveyard", self: true, to: m[1] ? "exile" : "library" });
  if ((m = s.match(/^if a card(?: or token)? would be put into (a|an opponent's|your) graveyard from anywhere, exile (?:it|that card) instead$/))) return done({ on: "graveyard", who: { a: "any", "an opponent's": "opp", your: "you" }[m[1]], to: "exile" });

  // Ziehen, Leben, Millen
  if ((m = s.match(/^if (you|an opponent|a player) would draw a card, (?:that player |they |you )?draws? (two|three|four) cards instead$/))) return done({ on: "draw", who: WHO[m[1]], n: num(m[2]) });
  if ((m = s.match(/^if an opponent would draw a card except the first one they draw in each of their draw steps, (?:instead )?(?:(that player skips that draw and you draw a card)|you create a treasure token)(?: instead)?$/)) && /instead/.test(s)) return done({ on: "skim", ...(m[1] ? { draw: 1 } : { effects: h.parseEffectText("Create a Treasure token").effects }) });
  if (/^if an opponent would draw two or more cards, instead you and that player each draw a card$/.test(s)) return done({ on: "shareDraw" });
  if (/^if a nontoken creature would enter and it wasn't cast, exile it instead$/.test(s)) return done({ on: "enter" });
  if (/^if one or more tokens would be created, twice that many of those tokens are created instead$/.test(s)) return done({ on: "tokenTwice" });
  if (/^if a spell or ability an opponent controls causes you to discard ~, put it onto the battlefield instead of putting it into your graveyard$/.test(s)) return done({ on: "discardSelf", self: true });
  if ((m = s.match(/^(?:as long as (.+?), )?if you would draw one or more cards, you draw that many cards plus one instead$/))) {
    const cond = m[1] ? h.condition(m[1]) : null;
    return m[1] && !cond ? null : done({ on: "draw", who: "you", plus: 1, ...(cond ? { cond } : {}) });
  }
  if ((m = s.match(/^if (an opponent|a player|you) would gain life, (?:that player|they|you) (?:(loses that much life)|gains? no life) instead$/))) return done({ on: "gain", who: WHO[m[1]], to: m[2] ? "lose" : "none" });
  if ((m = s.match(/^if (an opponent|a player) would lose life( during your turn)?, (?:they|that player) loses? twice that much life instead$/))) return done({ on: "lose", who: WHO[m[1]], mult: 2, ...(m[2] ? { mine: true } : {}) });
  if ((m = s.match(/^if (an opponent|a player|you) would mill one or more cards, (?:they|that player|you) mills? (?:twice that many cards|that many cards plus (\w+)) instead$/))) return done({ on: "mill", who: WHO[m[1]], mult: m[2] ? 1 : 2, plus: m[2] ? num(m[2]) : 0 });

  // Marker
  if ((m = s.match(/^if (?:one or more|an effect would put one or more) (?:([+-]1\/[+-]1) )?counters would be put on (.+?), (?:(twice that many|that many plus one|that many)(?: of each of those kinds of| [+-]1\/[+-]1| of those)? ?counters?(?: (minus one))? are put on (?:it|that .+?) instead)$/)) ||
      (m = s.match(/^if you would put one or more ()counters on (.+?), put (twice that many|that many plus one) of each of those kinds of counters on that .+? instead$/))) {
    if (m[3] === "that many" && !m[4]) return null;
    const rule = { on: "counter", kind: m[1] || "any", ...(m[3].startsWith("twice") ? { mult: 2 } : { plus: m[4] ? -1 : 1 }) };
    if (/^if you would/.test(s)) rule.byYou = true;
    const what = m[2].replace(/your team controls/, "you control");
    if (what === "~") return done({ ...rule, self: true });
    if (/yourself/.test(what)) return null; // Marker auf Spielern (Energie, Erfahrung) laufen nicht über diese Stelle
    const specs = specsOf(what, h);
    return specs ? done({ ...rule, specs }) : null;
  }

  // Zusätzliche Spielsteine
  if ((m = s.match(/^if (?:one or more (creature |artifact )?tokens would be created under your control, those tokens plus (.+?) are created instead|you would create one or more (creature |artifact |treasure |food |clue |blood )?tokens, instead create those tokens plus (.+))$/))) {
    const plus = tokenOf((m[2] ?? m[4]).replace(/^that many /, "a "), h);
    const what = (m[1] ?? m[3] ?? "").trim();
    return plus && !/^that many/.test(m[2] ?? m[4]) ? done({ on: "token", ...(/^(?:creature|artifact)$/.test(what) ? { what } : what ? { name: what } : {}), effects: plus }) : null;
  }
  if ((m = s.match(new RegExp(`^if you would create an? (${NAMED}) token, instead create an? \\1 token and (an? .+ token)$`)))) {
    const plus = tokenOf(m[2], h);
    return plus ? done({ on: "token", name: m[1], effects: plus }) : null;
  }
  // Würfel und Münzen
  if (/^if you would roll one or more dice, instead roll that many dice plus one and ignore the lowest roll$/.test(s)) return done({ on: "dice" });
  if (/^if you would flip a coin, instead flip two coins and ignore one$/.test(s)) return done({ on: "coin" });
  return null;
}

const WHO = { you: "you", "an opponent": "opp", "a player": "any" };

/** „a creature, Spacecraft, or Planet you control“ → Liste einzelner Angaben */
function specsOf(phrase, h) {
  const m = phrase.match(/^(an?|another) (.+?)( you control| an opponent controls)?$/);
  if (!m) return null;
  const nouns = m[2].split(/,? or (?:an? )?|, /);
  const specs = nouns.map(noun => noun === "planet" ? { kind: "land", subtypes: ["planet"], ...(m[3] ? { ctrl: m[3] === " you control" ? "you" : "opp" } : {}) } : h.parseTargetSpec(`${m[1] === "another" ? "another " : ""}target ${noun}${m[3] ?? ""}`));
  return specs.every(spec => spec && !["player", "opponent", "any", "spell"].includes(spec.kind)) ? specs : null;
}

/** Eintritt nur gegen einen Preis: „If ~ would enter, sacrifice a Swamp instead. If you do, put ~ onto the battlefield. If you don't, …“ */
function entryPrice(s, h) {
  const m = s.match(/^if ~ would enter, (?:sacrifice (an?|two|three) (untapped )?(.+?)|you may discard (an?) (.+?) card) instead\. if you do, put ~ onto the battlefield\. if you don't, put it into its owner's graveyard$/);
  if (!m) return null;
  if (m[4]) {
    const filter = h.castFilter(`${m[5]} spell`);
    return filter ? { discard: filter, n: 1 } : null;
  }
  const spec = h.groupSpec(num(m[1]) === 1 ? `${m[3]}s` : m[3]) ?? h.parseTargetSpec(`target ${m[3]}`);
  return spec ? { spec: { ...spec, ...(m[2] ? { tapped: false } : {}) }, n: num(m[1]) } : null;
}

export function replaceLine(line, result, h) {
  if (!/\b(?:instead|reduces it to 1)\b/i.test(line)) return false;
  const price = entryPrice(line.trim().replace(/\.$/, "").toLowerCase(), h);
  if (price) {
    result.entryPrice = price;
    return true;
  }
  const read = readReplacement(line, h);
  if (!read || read.turn) return false;
  result.replace = [...(result.replace ?? []), read.rule];
  return true;
}

export function replaceSentence(raw, specs, h) {
  if (/^excess damage is dealt to that creature's controller instead\.?$/i.test(raw.trim())) return [{ type: "excess" }];
  if (/^if (?:it|that creature|that card) would leave the battlefield, exile it instead of putting it anywhere else\.?$/i.test(raw.trim())) return [{ type: "leash" }];
  if (!/\binstead\b/i.test(raw)) return null;
  const read = readReplacement(raw, h);
  return read?.turn && !read.rule.self && !read.rule.from?.self ? [{ type: "turnReplace", rule: read.rule }] : null;
}

/** Wirkung, die sich auf den vorigen Satz stützt: „it deals 4 damage“, „counter that spell“, „create X of those tokens“ … */
export function amendLast(text, last) {
  const s = text.trim().replace(/\.$/, "").toLowerCase();
  let m;
  if ((m = s.match(/^(?:~|it) deals (\d+|x) damage(?: to (?:it|that (?:creature|permanent|player)|that permanent or player))?$/))) {
    const hits = last.filter(effect => effect.type === "damage");
    if (hits.length !== 1 || last.length !== 1) return null;
    const { xRef: _x, ...rest } = hits[0];
    return [{ ...rest, n: m[1] === "x" ? "X" : Number(m[1]) }];
  }
  if ((m = s.match(/^counter that spell(?: unless its controller pays (\{[^ ]+\}))?$/))) {
    const { unlessPay: _u, unlessQ: _q, unlessPer: _p, unlessBase: _b, ...rest } = last.find(effect => effect.type === "counterSpell") ?? {};
    return rest.type && last.length === 1 ? [{ ...rest, ...(m[1] ? { unlessPay: m[1].toUpperCase() } : {}) }] : null;
  }
  if ((m = s.match(/^(?:that player|each of those players) mills (\w+) cards$/)) && last.length === 1 && last[0].type === "mill" && num(m[1])) return [{ ...last[0], n: num(m[1]) }];
  if ((m = s.match(/^exile the top (\w+) cards$/)) && last.length === 1 && last[0].type === "impulse" && num(m[1])) return [{ ...last[0], n: num(m[1]) }];
  if (last.length !== 1) return null;
  const [only] = last;
  if ((m = s.match(/^(?:exile|look at) the top (\w+) cards(?: of your library)?$/)) && ["exileTop", "lookTop"].includes(only.type) && num(m[1])) return [{ ...only, n: num(m[1]) }];
  if (/^copy that spell twice$/.test(s) && ["copySpell", "copyStack"].includes(only.type)) return [{ ...only, n: 2 }];
  if (/^create x of those tokens$/.test(s) && ["token", "copyOf"].includes(only.type)) return [{ ...only, n: "X" }];
  if ((m = s.match(/^(?:you may )?(?:put|return) (?:that|the) (?:nonland |creature |permanent )*card (?:on)?to the battlefield( tapped)?$/)) && only.to === "hand" && ["reanimate", "search"].includes(only.type)) return [{ ...only, to: "battlefield", ...(m[1] ? { tapped: true } : {}) }];
  return null;
}

/** Bedingungen in „If …, … instead“-Sätzen, die an der vorigen Wirkung oder am Wirken der Karte hängen. */
export function replaceCondition(t, h) {
  let m;
  if (t === "you have a full party") return { kind: "quantityAtLeast", q: { kind: "party" }, n: 4 };
  if ((m = t.match(/^(?:~'s|its|her|his) (madness|sneak|spectacle|freerunning|emerge|mayhem|surge|prowl|dash|blitz|warp|overload|evoke) cost was paid(?: this turn)?$/))) return { kind: "altPaid", what: m[1] };
  if (/^(?:~|it) was cast from a graveyard$/.test(t)) return { kind: "castFromGrave" };
  if (/^(?:~|it) (?:wasn't cast from your hand|was cast from anywhere other than your hand)$/.test(t)) return { kind: "not", cond: { kind: "castFromHand" } };
  if (t === "you played a land this turn") return { kind: "playedLand" };
  if (t === "~ was foretold") return { kind: "altPaid", what: "foretell" };
  if ((m = t.match(/^its controller has (three) or more poison counters$/))) return { kind: "targetPoison", n: 3 };
  if ((m = t.match(/^you control an? ([a-z]+) planeswalker$/)) && h.isSubtype(m[1])) return { kind: "controls", n: 1, spec: { kind: "planeswalker", subtypes: [m[1]] }, other: false };
  if ((m = t.match(/^(?:it's|that (?:creature|land|permanent|target|token|artifact) (?:is|was)|(?:the|that) creature (?:is|was)) (an? )?(?:another )?([a-z,/ -]+)$/)) && !/\b(?:turn|your|you|attacking|blocking|tapped|untapped|suspected|paired|goaded|equipped|enchanted|modified|saddled|monstrous|renowned|exerted|crewed|token)\b/.test(m[2])) {
    const another = /\banother [a-z]+$/.test(t);
    const parts = m[2].split(/,? (?:and\/or|or|and) (?:an? )?|, /);
    const specs = parts.map(part => (/^(?:white|blue|black|red|green|colorless|legendary|artifact|enchantment|land|creature|planeswalker)$/.test(part) || h.isSubtype(part) ? h.parseTargetSpec(`target ${part}${/^(?:artifact|enchantment|land|creature|planeswalker)$/.test(part) || h.isSubtype(part) ? "" : " permanent"}`) : h.parseTargetSpec(`target ${part}`)));
    return specs.every(Boolean) ? { kind: "refFits", specs: another ? specs.map(spec => ({ ...spec, another })) : specs, ...(/^that land/.test(t) ? { subject: true } : {}) } : null;
  }
  if ((m = t.match(/^(?:that|the) creature has (flying|trample|haste|toxic|defender|first strike|lifelink|deathtouch)$/))) return m[1] === "toxic" ? null : { kind: "refFits", specs: [{ kind: "creature", keyword: m[1] }] };
  if ((m = t.match(/^the sacrificed creature(?:'s (power|toughness)| had (power|toughness)) (?:was )?(\d+) or greater$/))) return { kind: "sacrificedStat", of: m[1] ?? m[2], n: Number(m[3]) };
  if ((m = t.match(/^the sacrificed creature was (?:an? )?([a-z]+)$/)) && (m[1] === "legendary" || h.isSubtype(m[1]))) return { kind: "sacrificedWas", word: m[1] };
  if ((m = t.match(/^the creature had power (\d+) or greater$/))) return { kind: "diedPower", n: Number(m[1]) };
  if ((m = t.match(/^that spell's mana value is (\d+) or greater$/))) return { kind: "subjectMv", n: Number(m[1]) };
  if ((m = t.match(/^a graveyard has (twenty|\d+) or more cards in it$/))) return { kind: "graveyardSize", who: "any", n: m[1] === "twenty" ? 20 : Number(m[1]) };
  if ((m = t.match(/^an opponent has (eight|\d+) or more cards in their graveyard$/))) return { kind: "graveyardSize", who: "opp", n: m[1] === "eight" ? 8 : Number(m[1]) };
  if ((m = t.match(/^you control an? (white|blue|black|red|green) permanent and an? (white|blue|black|red|green) permanent$/))) {
    const letter = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
    return { kind: "allOf", conds: [m[1], m[2]].map(word => ({ kind: "controls", n: 1, spec: { kind: "permanent", colors: [letter[word]] }, other: false })) };
  }
  if ((m = t.match(/^you have exactly (\d+) life$/))) return { kind: "exactLife", n: Number(m[1]) };
  return null;
}

const DE = { damage: "Schaden wird erhöht", die: "Kreaturen gehen ins Exil, statt zu sterben", graveyard: "Karten gehen ins Exil statt in den Friedhof", draw: "Es werden mehr Karten gezogen", gain: "Lebensgewinn wird ersetzt", lose: "Lebensverlust wird verdoppelt", counter: "Es werden mehr Marker gelegt", token: "Zusätzliche Spielsteine", mill: "Es wird mehr gemillt" };
export const describeReplace = effect => (effect.type === "leash" ? "Würde sie das Schlachtfeld verlassen, geht sie ins Exil." : effect.type === "excess" ? "Überschüssiger Schaden trifft den Beherrscher." : effect.type === "turnReplace" ? `${DE[effect.rule.on] ?? "Ersatzeffekt"} (bis zum Zugende).` : null);
