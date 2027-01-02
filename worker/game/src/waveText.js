/**
 * Kartenpakete 13–20, zweiter Teil: Wahlmöglichkeiten („your choice of“), gleichnamige Karten, Zugprotokoll, Zusatzkosten mit X.
 * Letzte Station hinter familyText.js; Wirkungen, Bedingungen und Mengen stehen in waveEffects.js.
 */
import { addAlt } from "./keywordText.js";
import { lower } from "./popularText.js";

const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
const numOf = word => (/^\d+$/.test(word) ? Number(word) : NUM[word] ?? null);
const LETTERS = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const COLORS = Object.keys(LETTERS);
const COLOR_DE = { white: "Weiß", blue: "Blau", black: "Schwarz", red: "Rot", green: "Grün" };
const COLOR = "(?:white|blue|black|red|green)";
const up = text => text[0].toUpperCase() + text.slice(1);
const fam = (what, more = {}) => ({ kind: "fam", what, ...more });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- Zeilen umschreiben ----------
export function waveRewrite(line) {
  let text = line;
  const swap = (from, to) => { text = text.replace(from, to); };
  swap(/\b(enchanted creature) can't be the target of spells or abilities your opponents control\b/i, "$1 has hexproof");
  swap(/\b(target creature) can't be the target of spells or abilities your opponents control this turn\b/i, "$1 gains hexproof until end of turn");
  swap(/\bif ~ is an enchantment, it becomes\b/i, "if ~ is an enchantment, ~ becomes");
  swap(/\b(~|it) also deals\b/g, "$1 deals");
  swap(/(from among them) and put that card into your hand/i, "$1 and put it into your hand");
  swap(/(from among them) and put (?:those|the revealed) cards into your hand/i, "$1 and put them into your hand");
  swap(/^(.*?)Choose ((?:up to \w+ )?target .+? cards? in (?:your graveyard|graveyards) that were put there from the battlefield this turn)\. Return (?:them|it) to the battlefield( tapped)?\./i, "$1Return $2 to the battlefield$3.");
  swap(/^(Whenever (?:~ or )?equipped creature deals combat damage to a player, you may sacrifice) it\b/i, "$1 that creature");
  // „if ~ is in your graveyard, …, return it to your hand“
  if (/\bif ~ is in your graveyard\b/i.test(text)) {
    swap(/\breturn (?:it|~) to (your hand|the battlefield)\b/gi, "return ~ from your graveyard to $1");
    swap(/\bput ~ onto the battlefield\b/gi, "return ~ from your graveyard to the battlefield");
  }
  // Marken als Kosten: „Remove any number of storage counters from ~: Add {B} for each storage counter removed this way“
  const paid = text.match(/\bRemove (any number of|all) ([a-z]+|[+-]\d\/[+-]\d) counters from ~: .*\bremoved this way/i);
  if (paid) {
    const kind = paid[2].replace(/[+/]/g, "\\$&");
    swap(/\bRemove any number of (\S+ counters from ~:)/i, "Remove X $1");
    swap(new RegExp(`\\bAdd (\\{[WUBRGC]\\}), then add an additional \\1 for each ${kind} counter removed this way`, "i"), "Add $1. Add $1 for each counter paid for this");
    swap(new RegExp(`\\bfor each (?:${kind} )?counter removed this way`, "ig"), "for each counter paid for this");
    swap(new RegExp(`\\bthe number of (?:${kind} )?counters removed this way`, "ig"), "the number of counters paid for this");
  }
  return text;
}

// ---------- Kosten ----------
/** Kostenteile vor dem Doppelpunkt, die niemand kennt. */
export function waveCost(part) {
  const s = part.toLowerCase();
  const m = s.match(/^remove all ([a-z]+|[+-]\d\/[+-]\d) counters from ~$/);
  if (m) return { extra: { kind: "removeCounter", counter: m[1], n: "all" } };
  if (s === "return ~ to its owner's hand") return { bounceSelf: true };
  return null;
}

/** Bezahlteile statt der Manakosten: „discard an Island card and another card“, „sacrifice four Eldrazi Spawn“. */
function altPart(part, h) {
  let m;
  if ((m = part.match(/^discard an? ([a-z]+) card$/)) && (h.isSubtype(m[1]) || /^(?:plains|island|swamp|mountain|forest)$/.test(m[1]))) return { kind: "discard", n: 1, filter: { subtypes: [m[1]] } };
  if (/^(?:discard )?another card$/.test(part)) return { kind: "discard", n: 1 };
  if ((m = part.match(/^sacrifice (four|five|six) (.+)$/))) {
    const spec = h.groupSpec(m[2]) ?? (m[2] === "eldrazi spawn" ? { kind: "permanent", subtypes: ["spawn"] } : null);
    return spec ? { kind: "sacrifice", n: numOf(m[1]), what: "permanent", spec } : null;
  }
  if ((m = part.match(/^exile an? ([a-z]+) card from your graveyard$/))) {
    const filter = h.castFilter(`a ${m[1]} spell`) ?? h.castFilter(`${m[1]} spell`);
    return filter ? { kind: "exileGrave", n: 1, filter } : null;
  }
  return null;
}

export function waveLine(line, result, h) {
  const s = lower(line);
  let m;
  if ((m = s.match(/^if (.+?), rather than pay ~'s mana cost, you may have (an opponent|each other player) gain (\d+) life$/))) {
    const cond = h.condition(m[1]);
    if (!cond) return null;
    addAlt(result, { mana: "", extras: [{ kind: "foeLife", n: Number(m[3]), ...(m[2] === "an opponent" ? {} : { all: true }) }], cond, label: `${m[2] === "an opponent" ? "Ein Gegner erhält" : "Alle anderen erhalten"} ${m[3]} Leben` });
    return true;
  }
  if ((m = s.match(/^you may (.+?) rather than pay ~'s mana cost$/))) {
    const out = { mana: "", extras: [] };
    for (const part of m[1].split(" and ")) {
      const mana = part.match(/^(?:pay )?((?:\{[^}]+\})+)$/);
      const extra = mana ? null : altPart(part, h);
      if (!mana && !extra) return null;
      if (mana) out.mana += mana[1].toUpperCase();
      else out.extras.push(extra);
    }
    addAlt(result, { ...out, label: up(m[1]) });
    return true;
  }
  return null;
}

// ---------- Bedingungen ----------
const single = (words, h) => words.replace(/^(?:an?|another|other) /, "").split(/ or /).map(word => h.singular(word)).join(" or ");
const cameSpec = (words, h) => {
  const spec = h.parseTargetSpec(`target ${single(words, h)}`);
  return spec && !spec.ctrl && !spec.optional && !/^gy|player|opponent|spell|any$/.test(spec.kind) ? spec : null;
};

export function waveCondition(t, h) {
  let m;
  if (t === "~ is in your graveyard") return { kind: "fam", what: "selfInGrave" };
  if (t === "~ is in your graveyard or on the battlefield") return { kind: "fam", what: "graveOrPlay" };
  if ((m = t.match(/^(.+?) entered the battlefield under your control this turn$/))) {
    const many = m[1].match(/^(two|three|four) or more (.+)$/);
    const spec = cameSpec(many ? many[2] : m[1], h);
    return spec && (many || /^an?(?:other)? /.test(m[1])) ? fam("came", { spec, n: many ? numOf(many[1]) : 1, ...(/^another /.test(m[1]) ? { another: true } : {}) }) : null;
  }
  if (/^a nonland permanent left the battlefield this turn or a spell was warped this turn$/.test(t)) return fam("void");
  if ((m = t.match(/^there are (\w+) or more mana values among cards in your graveyard$/)) && numOf(m[1])) return fam("graveValues", { n: numOf(m[1]) });
  if ((m = t.match(/^you attacked with creatures with total power (\d+) or greater this combat$/))) return fam("packPower", { n: Number(m[1]) });
  if ((m = t.match(/^(exactly one|\w+ or more) creatures? (?:is|are) attacking$/)) && (m[1] === "exactly one" || numOf(m[1].split(" ")[0]))) return fam("attackCount", m[1] === "exactly one" ? { n: 1, exact: true } : { n: numOf(m[1].split(" ")[0]) });
  if ((m = t.match(/^(an? .*creature(?: with [a-z]+)?) is attacking$/))) {
    const spec = h.parseTargetSpec(`target ${m[1].replace(/^an? /, "")}`);
    return spec ? fam("attackCount", { n: 1, spec }) : null;
  }
  if ((m = t.match(new RegExp(`^an opponent (?:cast|has cast) an? (${COLOR}) spell this turn$`)))) return { kind: "oppCastColor", colors: [LETTERS[m[1]]] };
  if (/^an opponent gained life this turn$/.test(t)) return fam("foeGained");
  if ((m = t.match(/^an opponent drew (\w+) or more cards this turn$/)) && numOf(m[1])) return fam("foeDrew", { n: numOf(m[1]) });
  if ((m = t.match(/^an opponent had (\w+) or more cards put into their graveyard from anywhere this turn$/)) && numOf(m[1])) return fam("foeLog", { key: "buried", n: numOf(m[1]) });
  if ((m = t.match(new RegExp(`^an opponent had (an?|\\w+ or more) (${COLOR} )?(creature|artifact|land)s? enter the battlefield under their control this turn$`)))) {
    const n = numOf(m[1].split(" ")[0]);
    return n && (!m[2] || m[3] === "creature") ? fam("foeLog", { key: m[2] ? `entered:creature:${LETTERS[m[2].trim()]}` : `entered:${m[3]}`, n }) : null;
  }
  return null;
}

// ---------- Mengen ----------
export function waveQuantity(t, h) {
  let m;
  if (/^the number of counters? paid for this$/.test(t)) return fam("x");
  if (/^the number of times? you've cast (?:your|a) commander from the command zone this game$/.test(t)) return { kind: "commanderCasts" };
  if ((m = t.match(/^the number of (.+?) that entered the battlefield under your control this turn$/))) {
    const spec = cameSpec(m[1], h);
    return spec ? fam("came", { spec, ...(/^other /.test(m[1]) ? { another: true } : {}) }) : null;
  }
  if (/^the number of (?:different )?mana values? among cards in your graveyard$/.test(t)) return fam("graveValues");
  if (/^the number of different mana values? among nonland cards in your graveyard$/.test(t)) return fam("graveValues", { nonland: true });
  if (/^the number of different mana values? among nonland permanents you control$/.test(t)) return fam("boardValues");
  return null;
}

// ---------- Auslöser ----------
export function waveTrigger(condition, h) {
  const again = text => h.triggerEvent("Whenever", text);
  let m;
  if ((m = condition.match(/^(.+) during (your turn|an opponent's turn|each opponent's turn)$/))) {
    const found = again(m[1]);
    if (!found) return null;
    const turn = m[2] === "your turn" ? { kind: "yourTurn" } : { kind: "not", cond: { kind: "yourTurn" } };
    const list = (found.multi ?? [found]).map(event => {
      const key = event.event.startsWith("w:") ? "cond" : "needs";
      return { ...event, [key]: event[key] ? { kind: "allOf", conds: [event[key], turn] } : turn };
    });
    return found.multi ? { ...found, multi: list } : list[0];
  }
  if (condition === "you gain or lose life") {
    const both = [again("you gain life"), again("you lose life")];
    return both.every(Boolean) ? { multi: both } : null;
  }
  if (condition === "a card leaves your graveyard") return { event: "gyLeave", each: true };
  if ((m = condition.match(/^one or more ([a-z]+)(?: and\/or ([a-z]+))? cards leave your graveyard$/))) {
    const types = [m[1], m[2]].filter(Boolean);
    return types.every(type => /^(?:artifact|creature|enchantment|land|instant|sorcery|planeswalker)$/.test(type)) ? { event: "gyLeave", types } : null;
  }
  return null;
}

// ---------- Sätze ----------
/** Mehrere Fassungen desselben Satzes, aus denen beim Verrechnen eine gewählt wird; alle müssen dieselben Ziele haben. */
function choice(list, specs, h) {
  const mark = specs.length;
  let shared = null;
  const options = [];
  for (const [label, text] of list) {
    const trial = specs.slice(0, mark);
    const effects = h.parseSentence(up(text), trial);
    if (!effects || (shared && !same(shared, trial)) || /"n":"X"/.test(JSON.stringify(effects))) return null;
    shared ??= trial;
    options.push({ label, effects });
  }
  specs.push(...shared.slice(mark));
  return [{ type: "waveChoice", options }];
}

const subsets = list => list.reduce((all, item) => [...all, ...all.map(part => [...part, item])], [[]]).filter(part => part.length > 0).sort((a, b) => a.length - b.length);

export function waveSentence(raw, specs, h) {
  const text = raw.trim().replace(/\.$/, "");
  const s = lower(raw);
  const mark = specs.length;
  const fail = () => {
    specs.length = mark;
    return null;
  };
  const chain = (...parts) => {
    const out = [];
    for (const part of parts) {
      const found = h.parseSentence(up(part), specs);
      if (!found) return fail();
      out.push(...found);
    }
    return out;
  };
  let m;

  // „…, then attach ~ to it“ nach einem Spielstein
  if ((m = text.match(/^(create .+? tokens?(?: with [a-z ,]+)?|create a token that's a copy of [^.]+?), then attach ~ to it$/i))) {
    const made = h.parseSentence(up(m[1]), specs);
    return made ? [...made, { type: "attachToLast" }] : fail();
  }

  // ---------- Wahl ----------
  if ((m = s.match(/^(.*?)\byour choice of (.+)$/)) && !/\bif\b/.test(m[1])) {
    const body = m[2].match(/^(.+?),? or (.+)$/);
    if (body) {
      const first = body[1].split(/, /);
      const [, last, tail] = body[2].match(/^(.+?)( until end of turn| counters? on .+)?$/);
      const bare = word => word.replace(/^an? /, "").replace(/ counter$/, "");
      const words = [...first, last];
      if (words.length >= 2 && words.length <= 8) {
        const counters = /^ counters? on/.test(tail ?? "");
        const tokens = /^(?:.*\b)?create $/.test(m[1]) && words.every(word => / tokens?$/.test(word));
        const keywords = /\b(?:gains?|loses?|have|has) $/.test(m[1]);
        if (counters || tokens || keywords) return choice(words.map(word => [up(bare(word)), `${m[1]}${counters ? `${/^[aeiou]/.test(bare(word)) ? "an" : "a"} ${bare(word)}` : word}${tail ?? ""}`]), specs, h);
      }
    }
  }
  if ((m = s.match(/^(.*?) becomes? the color or colors of your choice( until end of turn)?$/))) {
    const one = h.parseSentence(up(`${m[1]} becomes white${m[2] ?? ""}`), specs);
    if (!one || !JSON.stringify(one).includes('"colors":["W"]')) return fail();
    // eine Fassung je Farbkombination
    return [{ type: "waveChoice", options: subsets(COLORS).map(list => ({
      label: list.map(color => COLOR_DE[color]).join(" + "),
      effects: JSON.parse(JSON.stringify(one).replace('"colors":["W"]', `"colors":${JSON.stringify(list.map(color => LETTERS[color]))}`))
    })) }];
  }
  if (/\b(?:the|a) color of your choice\b/.test(s) && !/from colorless or/.test(s)) {
    const shape = color => s
      .replace(/\b(creatures|permanents|enchantments|artifacts|lands)( [a-z ]+?)? of the color of your choice\b/, (_, noun, tail = "") => `${color} ${noun}${tail}`)
      .replace(/protection from artifacts or from the color of your choice/, `protection from ${color}`)
      .replace(/\b(?:the|a) color of your choice\b/g, color)
      .replace(/\bfrom that color\b/g, `from ${color}`);
    const list = COLORS.map(color => [COLOR_DE[color], shape(color)]);
    const other = s.match(/protection from artifacts or from the color of your choice/);
    if (other) list.unshift(["Artefakte", s.replace(other[0], "protection from artifacts")]);
    return choice(list, specs, h);
  }
  if ((m = s.match(/^(~|it|enchanted creature|target .+?) becomes? the creature type of your choice( in addition to its other types)?( until end of turn)?$/))) {
    let who = null;
    if (m[1] === "enchanted creature") who = { host: true };
    else if (/^target /.test(m[1])) {
      const t = h.addTarget(specs, m[1]);
      if (t === null) return fail();
      who = { t };
    } else if (m[1] === "~" || mark === 0) who = { self: true };
    return who ? [{ type: "chooseTypeNow" }, { type: "waveKin", ...who, ...(m[2] ? { keep: true } : {}), until: m[3] ? "eot" : "forever" }] : null;
  }
  if (/\bcreatures of the creature type of your choice\b/.test(s)) {
    if ((m = s.match(/^(destroy|exile) all creatures of the creature type of your choice$/))) return [{ type: "chooseTypeNow" }, { type: "massAct", act: m[1], specs: [{ kind: "creature", chosenType: true }] }];
    if (/\btarget\b/.test(s)) return null;
    return chain("Choose a creature type", s.replace("creatures of the creature type of your choice", "creatures of the chosen type"));
  }

  // ---------- Gleichnamige ----------
  if ((m = s.match(/^(.*?\btarget .+?),? and (?:all|each) other (.+?) with the same name as (?:it|that [a-z]+)( to their owners' hands| to its owner's hand)?(| gets? .+| gains? .+)$/))) {
    const spec = h.parseTargetSpec(`target ${single(m[2], h)}`);
    const effects = spec && h.parseSentence(up(`${m[1]}${m[3] ? " to its owner's hand" : ""}${m[4].replace(/^ get /, " gets ").replace(/^ gain /, " gains ").replace(/ and gain /, " and gains ")}`), specs);
    if (effects && specs.length === mark + 1) return [{ type: "waveEcho", t: mark, spec, effects }];
    specs.length = mark;
  }
  if ((m = s.match(/^search (?:its (?:controller|owner)|that (?:player|spell's controller))'?s? graveyard, hand, and library for (all|any number of) cards with the same name as that [a-z]+ and exile them$/)) && mark === 1) return [{ type: "waveHunt", t: 0, ...(m[1] === "all" ? {} : { free: true }) }];

  // ---------- Verwandtschaft ----------
  if (/^if it shares a creature type with ~, you may reveal it$/.test(s)) return [{ type: "waveKinship" }];

  // ---------- „put there from the battlefield this turn“ ----------
  if ((m = s.match(/^return (up to (\w+) )?target (.+?) cards? in your graveyard that (?:was|were) put there from the battlefield this turn to (the battlefield|your hand)( tapped)?$/)) || (m = s.match(/^return to (?=(?:the battlefield|your hand) target)()()?(?:the battlefield|your hand) target (.+?) card in your graveyard that was put there from the battlefield this turn()()$/))) {
    const filter = h.parseCardFilter(`${m[3]} card`);
    const n = m[2] ? numOf(m[2]) : 1;
    if (!filter || !n) return null;
    const to = (m[4] || s).includes("your hand") && !/ to the battlefield/.test(s) ? "hand" : "battlefield";
    const out = [];
    for (let i = 0; i < n; i += 1) {
      specs.push({ kind: "gyFilter", zone: "you", filter, diedThisTurn: true, ...(m[1] ? { optional: true } : {}), ...(n > 1 ? { limitGroup: mark } : {}) });
      out.push({ type: "reanimate", t: mark + i, to, counters: 0, ...(m[5] ? { tapped: true } : {}) });
    }
    return out;
  }
  if ((m = s.match(/^(return|put|exile) (?:(?:to|onto) (your hand|the battlefield)( under your control)? )?all ((?:.+? )?)cards in (your graveyard|all graveyards) that were put there from the battlefield this turn$/)) && (m[1] === "exile") === !m[2]) {
    const words = m[4].trim();
    const filter = words ? h.parseCardFilter(`${words.replace(/,? and /, " or ").replace(/, /g, " or ")} card`) : {};
    return filter ? [{ type: "waveRisen", filter, to: m[2] === "your hand" ? "hand" : m[2] ? "battlefield" : "exile", ...(m[5] === "all graveyards" ? { all: true } : {}) }] : null;
  }

  // ---------- Verteidiger ----------
  if ((m = s.match(/^(.+?) and can attack this turn as though it didn't have defender$/))) return chain(m[1], "~ can attack this turn as though it didn't have defender");
  if (/^it can attack this turn as though it didn't have defender$/.test(s) && mark === 0) return chain("~ can attack this turn as though it didn't have defender");
  if ((m = s.match(/^(target .+?) can attack this turn as though it didn't have defender$/))) {
    const t = h.addTarget(specs, m[1]);
    return t === null ? fail() : [{ type: "grantTarget", t, kws: ["ignore-defender"] }];
  }

  // ---------- Verschiedenes ----------
  if (s === "sacrifice that creature") return [{ type: "waveSacrifice" }];
  if (s === "you may sacrifice that creature") return [{ type: "may", effects: [{ type: "waveSacrifice" }] }];
  if ((m = s.match(new RegExp(`^return an? (nonland|${COLOR}|${COLOR} or ${COLOR}) (creature|permanent) you control to its owner's hand$`)))) {
    const spec = h.parseTargetSpec(`target ${m[1]} ${m[2]}`);
    return spec ? [{ type: "bounceOwn", what: m[2], spec }] : null;
  }
  if (/^target noncreature artifact becomes an artifact creature with power and toughness each equal to its mana value until end of turn$/.test(s)) {
    specs.push({ kind: "artifact", nonTypes: ["creature"] });
    return [{ type: "waveAnimate", t: specs.length - 1 }];
  }
  if ((m = s.match(/^you may put an? (.+?) card and\/or an? (.+?) card from among them into your hand$/))) return chain(`You may put a ${m[1]} card from among them into your hand`, `You may put a ${m[2]} card from among them into your hand`);
  return null;
}
