/**
 * Kartenpaket 10, zweiter Teil: allgemeine Satzformen („another target …“, „that player controls“, Massenzerstörung mit Ausnahmen)
 * und Einzeltexte beliebter Karten. Letzte Station nach fanText.js; `gemSentence` legt Ziele nur an, wenn der ganze Satz verstanden ist.
 */
import { lower } from "./popularText.js";

const clean = raw => raw.trim().replace(/\.$/, "");
const FIELD = new Set(["creature", "myCreature", "artifact", "enchantment", "land", "planeswalker", "permanent", "artifactOrEnchantment"]);
const TYPE = "(?:artifact|creature|enchantment|land|planeswalker|battle|permanent)s?";

/** Gruppe „artifacts and creatures with mana value X or less“, „creatures that aren't enchanted“ … → Liste von Zielangaben (eine davon muss passen). */
function groupsOf(phrase, h) {
  const list = [];
  for (const part of phrase.split(/,? and all (?=other |[a-z])/)) {
    let rest = part.trim();
    const more = {};
    let m;
    if ((m = rest.match(/^other (.+)$/))) [rest, more.another] = [m[1], true];
    if ((m = rest.match(/^(.+?) that (?:aren't|isn't|'s not|are not) (enchanted|legendary|historic|modified)(.*)$/))) {
      rest = m[1] + m[3];
      more[{ enchanted: "enchanted", legendary: "legendary", historic: "historicNot", modified: "modifiedNot" }[m[2]]] = ["enchanted", "legendary"].includes(m[2]) ? false : true;
    }
    if ((m = rest.match(/^(.+?) without an? ([+-]1\/[+-]1|[a-z]+) counter on (?:it|them)(.*)$/))) [rest, more.noCounter] = [m[1] + m[3], m[2]];
    if ((m = rest.match(/^(.+?),? except for (?:(tokens|lands|commanders)|([a-z, ]+))$/))) {
      if (m[2]) more[{ tokens: "token", lands: "nonTypes", commanders: "commanderNot" }[m[2]]] = { tokens: false, lands: ["land"], commanders: true }[m[2]];
      else {
        const words = m[3].split(/,? and |, /).map(h.singular);
        if (!words.every(h.isSubtype)) return null;
        more.nonSubtypes = words;
      }
      rest = m[1];
    }
    // „artifacts, creatures, and enchantments <Zusatz>“: der Zusatz gilt für alle
    const union = rest.match(new RegExp(`^(${TYPE}(?:, ${TYPE})*,? (?:and|or|and/or) ${TYPE})( .+)?$`));
    const heads = union ? union[1].split(/,? (?:and\/or|and|or) |, /).map(word => `${word}${union[2] ?? ""}`) : [rest];
    for (const head of heads) {
      const spec = h.groupSpec(head);
      if (!spec || !FIELD.has(spec.kind) || spec.optional || (spec.subtypes && !spec.subtypes.every(h.isSubtype))) return null;
      if ((more.nonTypes && spec.nonTypes) || (more.nonSubtypes && spec.nonSubtypes)) return null;
      list.push({ ...spec, ...more });
    }
  }
  return list;
}

/** Bedingungen. */
export function gemCondition(raw) {
  const t = String(raw).toLowerCase().trim();
  const gem = (what, more = {}) => ({ kind: "gem", what, ...more });
  let m;
  if ((m = t.match(/^you have exactly (\w+) cards in (?:your )?hand$/))) return { thirteen: gem("handIs", { n: 13 }), seven: gem("handIs", { n: 7 }) }[m[1]] ?? null;
  if (/^a player lost (\d+) or more life this turn$/.test(t)) return gem("anyLost", { n: Number(t.match(/\d+/)[0]) });
  if (/^~ was cast from your hand and you've cast another spell named ~ this game$/.test(t)) return gem("secondApproach");
  return null;
}

/** Ganze Zeilen; neue Zeile(n), `true` (erledigt) oder `null`. */
export function gemEarly(line, result, h) {
  const s = lower(line);
  let m;
  if (/^each player may play an additional land on each of their turns$/.test(s)) return (result.extraLandAll = 1) && true;
  // Von der obersten Bibliothekskarte spielen: weitere Filter und „pay life equal to its mana value“
  if ((m = s.match(/^(?:as long as (.+?), )?you may (?:play lands and )?(?:cast (.+? )?spells|(play cards)) from the top of your library(?:\. if you cast a spell this way, (pay life equal to its mana value rather than pay its mana cost|you may cast it as though it had flash))?$/))) {
    const attached = m[1] === "~ is attached to a creature";
    const cond = m[1] && !attached ? h.condition(m[1]) : null;
    if (m[1] && !attached && !cond) return null;
    const words = (m[2] ?? "").trim();
    const filter = words ? h.castFilter(`${words.replace(/ and /g, " or ")} spell`) : {};
    if (!filter) return null;
    if (/^(?:creature|artifact|enchantment|[a-z]+)$/.test(words) && words && !/^(?:non[a-z]+|historic|legendary)$/.test(words)) return null; // schon bekannt
    result.topPlay = { lands: /play lands and|play cards/.test(s), cast: { filter }, ...(attached ? { whileAttached: true } : {}), ...(cond ? { cond } : {}), ...(/^pay life/.test(m[4] ?? "") ? { payLife: true } : {}), ...(/flash/.test(m[4] ?? "") ? { flash: true } : {}) };
    return true;
  }
  if ((m = s.match(/^you may play lands and cast (.+?) spells with mana value (\d+) or greater from the top of your library$/)) || (m = s.match(/^you may play lands and cast ()spells with mana value (\d+) or greater from the top of your library$/))) {
    const filter = m[1] ? h.castFilter(`${m[1]} spell`) : {};
    if (!filter) return null;
    result.topPlay = { lands: true, cast: { filter: { ...filter, mvMin: Number(m[2]) } } };
    return true;
  }
  if (/^you may play historic lands and cast historic spells from the top of your library$/.test(s)) return (result.topPlay = { lands: true, landFilter: { historic: true }, cast: { filter: { historic: true } } }) && true;
  // „If … causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time“
  if ((m = s.match(/^if (.+?) causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time$/))) {
    const rule = causeOf(m[1], h);
    if (rule) return Boolean((result.triggerDouble ??= []).push(rule));
  }
  if (/^as long as ~ is equipped, if a triggered ability of ~ or an equipment attached to it triggers, that ability triggers an additional time$/.test(s)) return Boolean((result.triggerDouble ??= []).push({ kit: true }));
  return null;
}

function causeOf(text, h) {
  let m;
  if (/^you casting or copying an instant or sorcery spell$/.test(text)) return { cause: "cast", mine: true, spell: { anyTypes: ["instant", "sorcery"] } };
  if (!(m = text.match(/^an? (.+?)( you control)? (entering|entering or leaving)(?: the battlefield)?$/))) return null;
  const parts = m[1].split(/ or (?:an? )?/);
  const specs = parts.map(part => h.parseTargetSpec(`target ${part}`));
  if (!specs.every(spec => spec && FIELD.has(spec.kind) && !spec.ctrl && (!spec.subtypes || spec.subtypes.every(h.isSubtype)))) return null;
  return { cause: m[3] === "entering" ? "enter" : "move", specs, ...(m[2] ? { mine: true } : {}) };
}

export function gemSentence(raw, specs, h) {
  const s = lower(raw);
  const text = clean(raw);
  const mark = specs.length;
  const fail = () => {
    specs.length = mark;
    return null;
  };
  let m;

  // ---------- Ziele ----------
  // „another target X“ in Sätzen, die nur „target X“ kennen
  if (mark === 0 && (/\banother target \b/i.test(text) || /\bup to one other target \b/i.test(text)) && (text.match(/\btarget\b/gi) ?? []).length === 1) {
    const again = h.sentence(text.replace(/\banother target /i, "target ").replace(/\bup to one other target /i, "up to one target "), specs);
    if (specs[0]?.kind === "nonland") specs[0] = { ...specs[0], kind: "permanent", nonTypes: ["land"] };
    if (again && specs.length === 1 && again.some(effect => effect.type !== "noop") && (FIELD.has(specs[0].kind) || specs[0].kind === "gyFilter")) {
      specs[0] = { ...specs[0], another: true };
      return again;
    }
    fail();
  }
  // „target X that player controls“: der Spieler, der den Auslöser verursacht hat
  if (mark === 0 && !perPlayer && h.pronoun() && /\btarget [^,.]+? that player controls\b/i.test(text) && (text.match(/\btarget\b/gi) ?? []).length === 1) {
    const again = h.sentence(text.replace(/ that player controls\b/i, " an opponent controls"), specs);
    if (again && specs.length === 1 && FIELD.has(specs[0].kind) && specs[0].ctrl === "opp") {
      specs[0] = { ...specs[0], ctrl: "subject" };
      return again;
    }
    fail();
  }
  // „destroy it“ nach einem Auslöser über eine fremde Karte
  if (mark === 0 && h.pronoun() && (/^destroy it$/.test(s) || /^return it to its owner's hand$/.test(s) || /^exile it$/.test(s))) return h.sentence(text.replace(/\bit\b/i, "that creature"), specs);
  if (/^sacrifice the creature at the beginning of the next end step$/.test(s)) return h.sentence("Sacrifice it at the beginning of the next end step", specs);

  // „~ becomes a 4/4 Illusion creature with flying in addition to its other types“, „… with all creature types“
  if ((m = text.match(/^(~ becomes an? \S+\/\S+ .+?)( in addition to its other (?:creature )?types| with all creature types) until end of turn$/i))) {
    const [effect, ...more] = h.sentence(`${m[1]} until end of turn`, specs) ?? [];
    if (effect?.type !== "alter" || more.length > 0 || !effect.pred.shape) return fail();
    return [{ ...effect, pred: { ...effect.pred, shape: { ...effect.pred.shape, keep: true, ...(/all creature/i.test(m[2]) ? { allTypes: true } : {}) } } }];
  }

  // ---------- Massenwirkungen ----------
  if ((m = s.match(/^(destroy|exile) (?:all|each) (.+)$/)) || (m = s.match(/^(return) (?:all|each) (.+?) to (?:its|their) owners?'s?'? hands?( except for .+)?$/))) {
    let phrase = `${m[2]}${m[3] ?? ""}`;
    let than = null;
    let who = null;
    let c;
    if ((c = phrase.match(/^(.+?) with power (greater|less) than (target creature's|that creature's|~'s) power$/))) {
      phrase = c[1];
      let t = null;
      if (c[3] === "target creature's") {
        specs.push({ kind: "creature" });
        t = mark;
      } else if (c[3] === "that creature's") t = mark > 0 ? mark - 1 : undefined;
      if (t === undefined) return null;
      than = { op: c[2], ...(t === null ? { self: true } : { t }) };
    }
    if ((c = phrase.match(/^(.+?) (?:target (player|opponent) controls|(that player) controls)$/))) {
      phrase = c[1];
      if (c[2]) {
        specs.push({ kind: c[2] });
        who = { k: "target", t: mark };
      } else if (mark > 0 && ["player", "opponent"].includes(specs[mark - 1].kind)) who = { k: "target", t: mark - 1 };
      else if (h.pronoun()) who = { k: "subject" };
      else return null;
    }
    if (/\b(?:target|that|those|this way|chosen|named|same)\b/.test(phrase.replace(/that (?:aren't|isn't|entered this turn)/g, ""))) return fail();
    const list = groupsOf(phrase, h);
    if (!list) return fail();
    return [{ type: "massAct", act: m[1], specs: list, ...(than ? { than } : {}), ...(who ? { who } : {}) }];
  }
  if ((m = s.match(/^put (x|an?|two|three) ([+-]1\/[+-]1|[a-z]+) counters? on (?:each|all) (.+?)(?:, where x is (.+))?$/)) && (m[1] === "x" || !m[4])) {
    const list = /\b(?:target|those|this way|choice)\b/.test(m[3]) ? null : groupsOf(m[3], h);
    const xRef = m[4] ? h.parseQuantity(m[4], phrase => h.parseTargetSpec(phrase)) : null;
    if (!list || (m[4] && (!xRef || xRef.ref === "it" || /\b(?:that|its)\b/.test(m[4])))) return null; // „equal to that creature's toughness“ gilt je Kreatur
    return [{ type: "massCounters", n: m[1] === "x" ? "X" : { a: 1, an: 1, two: 2, three: 3 }[m[1]], kind: m[2], specs: list, ...(xRef ? { xRef } : {}) }];
  }

  // ---------- Rückblende ----------
  if ((m = s.match(/^(?:until end of turn, )?((?:up to one )?target .+? card (?:in|from) your graveyard) gains flashback(?: until end of turn)?$/))) {
    const t = h.addTarget(specs, m[1].replace(" in your", " from your"));
    return t === null ? fail() : [{ type: "gyPermit", t, exileAfter: true }];
  }
  if ((m = s.match(/^each (instant and sorcery|instant or sorcery) card in your graveyard gains flashback until end of turn$/))) return [{ type: "gyPermitAll", filter: { anyTypes: ["instant", "sorcery"] } }];
  if (/^the flashback cost is equal to (?:its|that card's|the card's) mana cost$/.test(s)) return [{ type: "noop" }];

  // ---------- Einzelne Karten ----------
  if ((m = s.match(/^after this (?:main )?phase, there are (two|three) additional combat phases$/))) return [{ type: "extraPhase", steps: Array({ two: 2, three: 3 }[m[1]]).fill("combat") }];
  if (/^at the beginning of each combat this turn, untap all creatures that attacked this turn$/.test(s)) return [{ type: "untapEachCombat" }];
  if (/^each opponent loses life equal to the (?:amount of )?life (?:they|that player) lost this turn$/.test(s)) return [{ type: "loseLost", who: { k: "eachOpp" } }];
  if ((m = s.match(/^target (opponent|player) loses life equal to the (?:amount of )?life (?:they|that player) lost this turn$/))) {
    specs.push({ kind: m[1] });
    return [{ type: "loseLost", who: { k: "target", t: mark } }];
  }
  if (/^you gain life equal to the (?:amount of )?life you(?:'ve)? lost this turn$/.test(s)) return [{ type: "loseLost", who: { k: "you" }, gain: true }];
  if ((m = s.match(/^~ deals damage to each player equal to half that player's life total, rounded (up|down)$/))) return [{ type: "halfHit", round: m[1] }];
  if ((m = s.match(/^another target creature you control gains protection from colorless or from the color of your choice until end of turn$/))) {
    specs.push({ kind: "creature", ctrl: "you", another: true });
    return [{ type: "protectAll", t: mark, colorless: true }];
  }
  if (/^that creature gains protection from colorless or from the color of your choice until end of turn$/.test(s) && mark > 0) return [{ type: "protectAll", t: mark - 1, colorless: true }];
  return null;
}

/** Sätze, die nur zusammen einen Sinn ergeben, vor dem Zerlegen in eine Form bringen. */
let perPlayer = false; // „for each opponent, … that player controls“: der Spieler steht im Satz, nicht im Auslöser
export function gemJoin(text) {
  perPlayer = /\bfor each (?:opponent|player),/i.test(text);
  return text
    .replace(/put a number of ([+-]1\/[+-]1) counters on each (.+?) equal to that creature's (power|toughness)/i, (all, kind, group, stat) => `Put ${kind} counters by own ${stat.toLowerCase()} on each ${group}`)
    .replace(/reveal the top (three|four|five|six) cards of your library\. an opponent separates those cards into two piles\. put one pile into your hand and the other into your graveyard/i, (all, n) => `Pile split the top ${n.toLowerCase()}`)
    .replace(/, you win the game\. otherwise, put ~ into its owner's library seventh from the top and you gain 7 life/i, ", you win the game. Otherwise, approach again");
}
export function gemWhole(s, h) {
  let m;
  if ((m = s.match(/^pile split the top (three|four|five|six)$/))) return [{ type: "piles", n: { three: 3, four: 4, five: 5, six: 6 }[m[1]] }, { type: "pileTake" }];
  if ((m = s.match(/^put ([+-]1\/[+-]1) counters by own (power|toughness) on each (.+)$/))) {
    const list = groupsOf(m[3], h);
    return list && [{ type: "massCounters", own: m[2], kind: m[1], specs: list }];
  }
  if (/^approach again$/.test(s)) return [{ type: "approachAgain" }];
  return null;
}

export function describeGem(effect) {
  const noun = { destroy: "Zerstöre", exile: "Exiliere", return: "Nimm auf die Hand der Besitzer zurück:" };
  switch (effect.type) {
    case "massAct": return `${noun[effect.act]} alle passenden bleibenden Karten.`;
    case "massCounters": return effect.own ? `Jede passende Kreatur erhält ${effect.kind}-Marker in Höhe ihrer ${effect.own === "power" ? "Stärke" : "Widerstandskraft"}.` : `Lege ${effect.n} ${effect.kind}-Marker auf jede passende Karte.`;
    case "gyPermitAll": return "Spontanzauber und Hexereien in deinem Friedhof erhalten bis zum Zugende Rückblende.";
    case "untapEachCombat": return "Zu Beginn jedes Kampfes in diesem Zug enttappen alle Kreaturen, die angegriffen haben.";
    case "loseLost": return effect.gain ? "Du erhältst so viel Leben, wie du in diesem Zug verloren hast." : "Der Lebensverlust dieses Zuges wiederholt sich.";
    case "halfHit": return "Schaden an jedem Spieler in Höhe des halben Lebens.";
    case "piles": return `Decke ${effect.n} Karten auf; ein Gegner teilt sie in zwei Stapel, einer kommt auf deine Hand, der andere in den Friedhof.`;
    case "pileTake": return null;
    case "approachAgain": return "Die Karte kommt an die siebte Stelle deiner Bibliothek und du erhältst 7 Leben.";
    default: return null;
  }
}
