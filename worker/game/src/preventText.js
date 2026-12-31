/**
 * Schadensverhütung und -umleitung über damageText.js hinaus: weitere Quellen und Empfänger, Teilbeträge („prevent 2 of that
 * damage“), frei gewählte Quellen, Umleitung auf andere, Verdoppeln/Verringern und Folgen („You gain life equal to the damage
 * prevented this way“). Regeln haben die Form von damageText.js mit zusätzlich
 * { most, leave, half, mostQ, maxHit, redirect: "self"|"host"|"srcCtrl"|"ids", scale: { mult, plus, half }, follow: [{ effects, specs, of? }] }.
 */
import { attachQuantity, parseQuantity, usesX } from "./quantity.js";
import { groupOf } from "./limitText.js";
import { parties } from "./damageText.js";

const COLORS = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const COLOR = "(?:white|blue|black|red|green)";
const TYPES = ["artifact", "creature", "enchantment", "land", "planeswalker"];
const lower = text => text.trim().replace(/\.$/, "").toLowerCase();
const plural = word => (/s$/.test(word) ? word : `${word}s`);

/** Quellenbeschreibung: „a red source you control“, „non-Human sources“, „spells“, „creatures it's blocking“ … */
function origin(phrase, specs, h) {
  let text = phrase.trim().replace(/^(?:a|an|any|all) /, "");
  const out = {};
  let m;
  if ((m = text.match(/^(.+?) (you control|you don't control|an opponent controls|your opponents control|target opponent controls)$/)) && /\b(?:sources?|spells?)\b/.test(m[1])) {
    if (m[2] === "target opponent controls") return null;
    [text, out.side] = [m[1], m[2] === "you control" ? "you" : "opp"];
  }
  if (/^sources?$/.test(text)) return [{ k: "origin", ...out }];
  if ((m = text.match(new RegExp(`^(${COLOR})(?: sources?)?(?: (?:and|or|and/or) (${COLOR}))? sources?$`)))) return [{ k: "origin", ...out, colors: [m[1], m[2]].filter(Boolean).map(word => COLORS[word]) }];
  if (/^colorless sources?$/.test(text)) return [{ k: "origin", ...out, colorless: true }];
  if (/^sources? of the chosen color$/.test(text)) return [{ k: "origin", ...out, chosenColor: true }];
  if (/^creatures? of the chosen type$/.test(text)) return [{ k: "origin", ...out, types: ["creature"], chosenType: true }];
  if ((m = text.match(/^non-([a-z]+) sources?$/)) && h.isSubtype(m[1])) return [{ k: "origin", ...out, notSub: m[1] }];
  if ((m = text.match(/^([a-z]+) sources?$/)) && TYPES.includes(m[1])) return [{ k: "origin", ...out, types: [m[1]] }];
  if (/^spells?$/.test(text)) return [{ k: "origin", ...out, spell: true }];
  if (/^spells? that targets? (?:it|~)$/.test(text)) return [{ k: "origin", ...out, spell: true, atTarget: true }];
  if ((m = text.match(new RegExp(`^(?:(${COLOR}) )?instant (?:and|or) sorcery spells?( of the chosen color)?$`)))) return [{ k: "origin", ...out, spell: true, types: ["instant", "sorcery"], ...(m[1] ? { colors: [COLORS[m[1]]] } : {}), ...(m[2] ? { chosenColor: true } : {}) }];
  if (/^creatures? (?:it's|~ is) blocking$/.test(text)) return [{ k: "facing", way: "blocked" }];
  if (/^creatures? blocking (?:it|~)$/.test(text)) return [{ k: "facing", way: "blocker" }];
  if (/^other creatures$/.test(text)) return [{ k: "grp", group: { specs: [{ kind: "creature", another: true }] } }];
  if ((m = text.match(/^creatures other than (.+)$/))) {
    if (/^target /.test(m[1])) {
      const t = h.addTarget(specs, m[1]);
      return t === null ? null : [{ k: "grp", group: { specs: [{ kind: "creature" }] }, butTarget: t }];
    }
    const words = m[1].split(/ and |, /).map(word => (h.singular ?? (x => x))(word));
    return words.every(word => h.isSubtype(word)) ? [{ k: "grp", group: { specs: [{ kind: "creature" }] }, butSub: words }] : null;
  }
  if ((m = text.match(/^(.+?) or (.+)$/)) && /\bspell\b/.test(m[1])) {
    const both = [origin(m[1], specs, h), origin(m[2], specs, h)];
    return both.every(Boolean) ? both.flat() : null;
  }
  if (/^target .*\bspell$/.test(text)) {
    const t = h.addTarget(specs, text);
    return t === null ? null : [{ k: "target", t }];
  }
  if (/^(?:target|up to one target|~$|it$|that creature$|enchanted creature$|equipped creature$)/.test(text)) return parties(text, specs, h);
  const group = groupOf(text, h) ?? groupOf(text.replace(/^([a-z-]+(?: [a-z-]+)*?)(?= with | you control| your |$)/, word => plural(word)), h);
  return group ? [{ k: "grp", group }] : null;
}

/** Empfänger: Spieler, Karten und Gruppen; „a permanent or player“ = alles. */
function whom(phrase, specs, h) {
  const text = phrase.trim();
  if (/^(?:a permanent or player|a player or permanent)$/.test(text)) return [];
  if (/^(?:a player|players|one or more players)$/.test(text)) return [{ k: "each" }];
  if (/^an opponent$/.test(text)) return [{ k: "eachOpp" }];
  if (/^an opponent or a permanent an opponent controls$/.test(text)) return [{ k: "eachOpp" }, { k: "grp", group: { specs: [{ kind: "permanent", ctrl: "opp" }] } }];
  if ((m0 = text.match(/^you (?:or|and) (.+)$/))) {
    const rest = whom(m0[1], specs, h);
    return rest?.length ? [{ k: "you" }, ...rest] : null;
  }
  if (/^(?:each creature and each player|each player and each creature)$/.test(text)) return [{ k: "each" }, { k: "grp", group: { specs: [{ kind: "creature" }] } }];
  if (/^(?:a|an|another|each) /.test(text) && !/ or (?:a|an) /.test(text)) {
    const bare = text.replace(/^(?:a|an|each) /, "").replace(/^another /, "other ").replace(/^each other /, "other ");
    const group = groupOf(bare.replace(/^((?:other )?[a-z-]+(?: [a-z-]+)*?)(?= with | you control| your | an opponent|$)/, word => plural(word)), h) ?? groupOf(bare, h);
    if (group) return [{ k: "grp", group }];
  }
  const known = parties(text, specs, h);
  if (known) return known;
  const group = groupOf(text, h);
  return group ? [{ k: "grp", group }] : null;
}
let m0;

/** „deals 2 damage“-Folgen: „you gain life equal to the damage prevented this way“ → Effekte mit der verhinderten Menge als X. */
function follow(sentence, specs, h, own = true) {
  let text = lower(sentence);
  let of = null;
  let when = false;
  let m;
  if ((m = text.match(/^(?:if|whenever|when) damage(?: from (a creature|a noncreature|an? (?:red|blue|black|white|green)) ?(?:source)?)? is prevented this way, (.+)$/))) {
    when = /^when /.test(text);
    if (m[1]) of = m[1].replace(/^an? /, "");
    text = m[2];
  } else if ((m = text.match(/^for each 1 damage prevented this way, (.+)$/))) {
    text = m[1].replace(/^create an? /, "create that many ").replace(/^put an? (\S+) counter/, "put that many $1 counters");
    if (text === m[1]) return null;
    if (/^create /.test(text)) text = text.replace(/ token( |$)/, " tokens$1");
  }
  text = text
    .replace(/^(.+?), rounded down$/, "$1")
    .replace(/ equal to the (?:amount of )?damage prevented this way/, "")
    .replace(/^(you gain|its controller gains) life$/, "$1 that much life")
    .replace(/^(?:the source|that source)'s controller draws cards$/, "that player draws that many cards")
    .replace(/^create an? (.+?) token(.*?) for each 1 damage prevented this way$/, "create that many $1 tokens$2")
    .replace(/^put an? (\S+) counter on (.+?) for each 1 damage prevented this way$/, "put that many $1 counters on $2")
    .replace(/^exile cards from the top of your library$/, "exile the top that many cards of your library")
    .replace(/\b(?:that|the) source's controller\b/g, "that player")
    .replace(/\bthat source\b/g, "it");
  if (/prevented this way/.test(text)) return null;
  const mark = specs.length;
  const list = when ? [] : specs;
  if (!own && !when && /target/.test(text)) return null;
  const parse = part => {
    const amount = /\bthat (?:much|many)\b/.test(part);
    const inner = h.parseSentence(amount ? part.replace(/\bthat (?:much|many)\b/, "X") : part, list);
    if (!inner || (amount && !usesX(inner)) || (!amount && usesX(inner))) return null;
    return amount ? attachQuantity(inner, { kind: "eventAmount" }) : inner;
  };
  const effects = parse(text) ?? text.split(/ and (?=you |put |remove |each |that |exile )/).reduce((sum, part) => {
    const next = sum && parse(part);
    return next ? [...sum, ...next] : null;
  }, []);
  if (!effects?.length) {
    specs.length = mark;
    return null;
  }
  // der Satz wurde kleingeschrieben: Spielsteine bekommen ihren Namen zurück
  for (const effect of effects) if (effect.type === "token" && effect.name) effect.name = effect.name.replace(/(^| )[a-z]/g, c => c.toUpperCase());
  return { effects, specs: list === specs ? [] : list, ...(of ? { of } : {}) };
}

/** Was mit dem Schaden geschieht: verhindern (ganz/teilweise), umleiten, verändern. */
function action(text, specs, h) {
  let m;
  if (/^(?:prevent that damage|that damage is prevented)$/.test(text)) return {};
  if ((m = text.match(/^prevent all but (\d+) of that damage$/))) return { leave: Number(m[1]) };
  if ((m = text.match(/^(?:you may )?prevent (\d+) (?:of that damage|damage that spell would deal to that permanent or player)$/))) return { most: Number(m[1]) };
  if ((m = text.match(/^(?:you may )?prevent x of that damage, where x is (.+)$/))) {
    const q = parseQuantity(m[1], phrase => h.parseTargetSpec(phrase));
    return q ? { mostQ: q } : null;
  }
  if ((m = text.match(/^prevent half that damage, rounded (up|down)$/))) return { half: m[1] };
  if ((m = text.match(/^(?:it|that source|that spell|that creature|~) deals (double|triple) that damage(?: to .+)? instead$/))) return { scale: { mult: m[1] === "double" ? 2 : 3 } };
  if ((m = text.match(/^(?:it|that source) deals (double|triple) that damage(?: to .+)?$/))) return { scale: { mult: m[1] === "double" ? 2 : 3 } };
  if ((m = text.match(/^it deals that much damage (plus|minus) (\d+)(?: to .+)? instead$/))) return { scale: { plus: Number(m[2]) * (m[1] === "plus" ? 1 : -1) } };
  if (/^it deals half that damage, rounded down,(?: to .+)? instead$/.test(text)) return { scale: { half: true } };
  if ((m = text.match(/^(?:that damage is dealt to|(?:it|that source|that spell) deals that damage to) (.+?)(?: instead)?$/)) && / instead$/.test(text)) {
    if (m[1] === "~") return { redirect: "self" };
    if (/^(?:its controller|that source's controller|that spell's controller)$/.test(m[1])) return { redirect: "srcCtrl" };
    const to = m[1] === "you" ? [{ k: "you" }] : /^target /.test(m[1]) ? parties(m[1], specs, h) : null;
    return to?.length === 1 ? { redirect: "ids", redirectTo: to } : null;
  }
  return null;
}

const kindOf = word => (word ? { combat: word.trim() === "combat" } : {});

/** Dauerhafte Zeile: „If a source would deal damage to you, prevent 1 of that damage.“ */
export function preventLine(line, result, h) {
  let text = lower(line).replace(/^[a-z][a-z' ]{2,30} — (?=if|prevent)/, "");
  if (/this turn|until|"/.test(text)) return false;
  let cond = null;
  let m;
  if ((m = text.match(/^(?:as long as (.+?)|(during your turn)), ((?:if|prevent) .+)$/))) {
    cond = m[2] ? { kind: "yourTurn" } : /^you control a permanent of each color$/.test(m[1]) ? { kind: "quantityAtLeast", n: 5, q: { kind: "colorsAmong" } } : h.condition(m[1]);
    if (!cond) return false;
    text = m[3];
  }
  const add = (rule, follows = []) => {
    result.damageRules = [...(result.damageRules ?? []), { ...rule, ...(cond ? { cond } : {}), ...(follows.length ? { follow: follows } : {}) }];
    return true;
  };
  if ((m = text.match(/^(combat )?damage can't be prevented$/))) return add({ noPrevent: true, ...kindOf(m[1]) });
  if ((m = text.match(/^prevent all (combat |noncombat )?damage (.+)$/))) {
    const rules = scope(m[2], [], h);
    return rules ? rules.every(rule => add({ ...rule, ...kindOf(m[1]) })) : false;
  }
  // Folgesatz abtrennen
  let extra = null;
  if ((m = text.match(/^(if .+?)\. (.+)$/))) [text, extra] = [m[1], m[2]];
  if (!/^if /.test(text)) return false;
  let and = null;
  if ((m = text.match(/^(.+?, prevent (?:that damage|\d+ of that damage)),? and (.+)$/))) [text, and] = [m[1], m[2]];
  m = text.match(/^if (?:(combat |noncombat )?damage would be dealt to (.+?)|(.+?) would deal (\d+ or less )?(combat |noncombat )?damage to (.+?))( while it has a \+1\/\+1 counter on it)?, ((?:prevent|you may prevent|it deals|that source deals|that damage|that spell|that creature) .+)$/) ?? text.match(/^if (?:(combat |noncombat )?damage would be dealt()|(.+?) would deal (\d+ or less )?(combat |noncombat )?damage())(), ((?:prevent|it deals|that source deals|that damage) .+)$/);
  if (!m) return false;
  const to = m[2] || m[6] ? whom(m[2] ?? m[6], [], h) : [];
  const by = m[3] ? (m[3] === "~" ? [{ k: "self" }] : origin(m[3], [], h)) : [{ k: "any" }];
  const act = action(m[8], [], h);
  if (!to || !by || !act || act.redirectTo) return false;
  if (/^you may/.test(m[8])) {
    if (!(to.length === 1 && to[0].k === "each")) return false;
    to[0] = { k: "you" }; // freiwillig: nur zu deinem eigenen Schutz
  }
  const follows = [];
  const names = to.length === 1 && to[0].k === "self";
  for (const part of [and, extra].filter(Boolean)) {
    const found = follow(names ? part.replace(/\b(?:it|him|her)\b/g, "~") : part, [], h, false);
    if (!found) return false;
    follows.push(found);
  }
  if (follows.length > 0 && (act.scale || act.redirect)) return false;
  return add({
    ...(to.length ? { to } : {}), ...(by[0].k === "any" || (by[0].k === "origin" && Object.keys(by[0]).length === 1) ? {} : { by }),
    ...kindOf(m[1] ?? m[5]), ...(m[4] ? { maxHit: Number(m[4].match(/\d+/)[0]) } : {}), ...(m[7] ? { needs: "+1/+1" } : {}), ...act
  }, follows);
}

/** „that would be dealt to A by B“, „B would deal to A“ → Regeln */
function scope(phrase, specs, h) {
  let text = phrase.trim();
  const mark = specs.length;
  let m;
  const fail = () => {
    specs.length = mark;
    return null;
  };
  if ((m = text.match(/^that would be dealt to and dealt by (.+)$/))) {
    const both = whom(m[1], specs, h);
    return both ? [{ to: both }, { by: both }] : fail();
  }
  if (!(m = text.match(/^that would be dealt(?: to (.+?))?(?: by (.+))?$/))) {
    m = text.match(/^(?:that )?(.+?) would deal(?: to (.+))?$/);
    if (!m) return null;
    m = [m[0], m[2], m[1]];
  }
  const to = m[1] ? whom(m[1], specs, h) : [];
  let by = null;
  if (m[2]) {
    const parts = m[2].match(/^(.+? sources|.+? creatures) and (.+? sources|.+? creatures)$/);
    by = parts ? [origin(parts[1], specs, h), origin(parts[2], specs, h)] : [origin(m[2], specs, h)];
    by = by.every(Boolean) ? by.flat() : null;
  }
  return to && (by || !m[2]) ? [{ ...(to.length ? { to } : {}), ...(by ? { by } : {}) }] : fail();
}

/** Wahl einer Quelle: „a black or red source of your choice“, „an unblocked creature of your choice“ → Filter */
function choice(phrase) {
  const text = phrase.replace(/^(?:a|an) /, "");
  let m;
  if ((m = text.match(new RegExp(`^(?:(${COLOR})(?: or (${COLOR}))? )?source of your choice$`)))) return m[1] ? { colors: [m[1], m[2]].filter(Boolean).map(word => COLORS[word]) } : {};
  if (/^source of your choice of the chosen color$/.test(text)) return { chosenColor: true };
  if ((m = text.match(/^(artifact|creature|land|colorless) source of your choice$/))) return m[1] === "colorless" ? { colorless: true } : { types: [m[1]] };
  if (/^unblocked creature of your choice$/.test(text)) return { types: ["creature"], unblocked: true };
  if ((m = text.match(/^creature of your choice with ([a-z]+)$/))) return { types: ["creature"], keyword: m[1] };
  if (/^creature of your choice$/.test(text)) return { types: ["creature"] };
  return null;
}

/** Sätze in Zaubern und Fähigkeiten. */
export function preventSentence(sentence, specs, h) {
  let text = lower(sentence);
  const mark = specs.length;
  const fail = () => {
    specs.length = mark;
    return null;
  };
  let m;
  // „… and the damage can't be prevented“
  if ((m = text.match(/^(?:if (.+?), )?(?:~ can't be countered and )?the damage can't be prevented$/))) {
    const cond = m[1] ? h.condition(m[1]) : null;
    return m[1] && !cond ? null : [{ type: "sureDamage", ...(cond ? { cond } : {}), ...(/can't be countered/.test(text) ? { uncounterable: true } : {}) }];
  }
  if ((m = sentence.trim().match(/^(.+?deals? .+?) and the damage can't be prevented\.?$/i))) {
    const inner = h.parseSentence(m[1], specs);
    return inner ? [{ type: "sureDamage" }, ...inner] : fail();
  }
  // Folgen einer vorigen Verhinderung
  if (/prevented this way/.test(text)) {
    const found = follow(sentence, specs, h);
    return found ? [{ type: "shieldFollow", follow: found }] : fail();
  }
  let until = null;
  if (/^until your next turn, /.test(text)) [until, text] = ["myTurn", text.slice(22)];
  else if (/ for as long as ~ remains on the battlefield$/.test(text)) [until, text] = ["here", text.replace(/ for as long as .+$/, "")];
  else if (/ this (?:turn|combat)\b/.test(text)) [until, text] = ["eot", text.replace(/ this (?:turn|combat)\b/, "")];
  if (!until) return null;
  // „you and/or permanents you control“, „by a source of your choice“ vor dem Verb
  text = text.replace(/\byou and\/or /g, "you and ");
  if ((m = text.match(/^prevent the next (\d+|x) (combat )?damage that would be dealt to (.+?)( by a source of your choice)?$/))) {
    if (m[2] || m[4]) return null;
    const share = m[3].match(/^any number of targets, divided as you choose$/);
    if (share) {
      const n = Number(m[1]);
      if (!n || n > 10) return null;
      for (let i = 0; i < n; i += 1) {
        if (h.addTarget(specs, "any target") === null) return fail();
        specs[specs.length - 1] = { ...specs.at(-1), share: mark };
      }
      return [{ type: "share", act: "shield", ts: specs.slice(mark).map((_, i) => mark + i) }];
    }
    // Ein gemeinsamer Vorrat für mehrere Empfänger („you and permanents you control“) ist etwas anderes als „each …“
    const to = whom(m[3], specs, h);
    if (to && !/^each /.test(m[3]) && (to.length > 1 || !["you", "self", "host", "target"].includes(to[0]?.k))) return fail();
    return to?.length ? to.map(party => ({ type: "shieldNext", n: m[1] === "x" ? "X" : Number(m[1]), to: party })) : fail();
  }
  if ((m = text.match(/^prevent all (combat |noncombat )?damage (.+)$/))) {
    // Quelle deiner Wahl
    const pick = m[2].match(/^(?:that would be dealt(?: to (.+?))? by (.+? of your choice.*)|(.+? of your choice.*?) would deal(?: to (.+))?)$/);
    if (pick) {
      const [filter, to] = [choice(pick[2] ?? pick[3]), pick[1] ?? pick[4]];
      const target = to ? whom(to, specs, h) : [];
      return filter && target ? [{ type: "shieldPick", filter, rule: { ...(target.length ? { to: target } : {}), ...kindOf(m[1]) }, until }] : fail();
    }
    const rules = scope(m[2], specs, h);
    return rules ? [{ type: "shield", rules: rules.map(rule => ({ ...rule, ...kindOf(m[1]) })), until }] : fail();
  }
  if ((m = text.match(/^the next time (.+?) would deal (combat |noncombat )?damage(?: to (.+?))?, (.+)$/))) {
    const filter = choice(m[1]);
    const to = m[3] ? whom(m[3], specs, h) : [];
    const by = filter ? [] : /^(?:~|it)$/.test(m[1]) ? parties(m[1], specs, h) : origin(m[1], specs, h);
    const act = action(m[4].replace(/^instead (.+)$/, "$1 instead"), specs, h);
    if (!to || !by || !act) return fail();
    const rule = { ...(to.length ? { to } : {}), ...(by.length ? { by } : {}), ...kindOf(m[2]), ...act };
    return filter ? [{ type: "shieldPick", filter, rule, until, once: true }] : [{ type: "shield", rules: [rule], until, once: true }];
  }
  if ((m = text.match(/^if (.+?) would deal (combat |noncombat )?damage to (.+?), (.+)$/))) {
    const [by, to, act] = [origin(m[1], specs, h), whom(m[3], specs, h), action(m[4], specs, h)];
    if (!by || !to || !act) return fail();
    return [{ type: "shield", rules: [{ ...(to.length ? { to } : {}), by, ...kindOf(m[2]), ...act }], until }];
  }
  return fail();
}

/** Folgesätze an die Verhinderung davor hängen; „can't be prevented“ gilt für den ganzen Text. */
export function joinShield(effects, parsed) {
  const step = parsed[0];
  if (step?.type === "sureDamage" && parsed.length === 1) {
    effects.unshift(step);
    return true;
  }
  if (step?.type === "ifCond" && step.effects.length === 1 && step.effects[0].type === "sureDamage" && !step.negate) {
    effects.unshift({ ...step.effects[0], cond: step.cond });
    return true;
  }
  if (step?.type !== "shieldFollow") return null;
  const last = effects.findLast(effect => ["shield", "shieldPick", "shieldNext", "shieldSource"].includes(effect.type));
  if (!last) return false;
  last.follow = [...(last.follow ?? []), step.follow];
  return true;
}
export const describePrevent = effect => ({
  shieldPick: effect.once ? "Der nächste Schaden einer Quelle deiner Wahl wird verhindert oder umgeleitet." : "Verhindert den Schaden einer Quelle deiner Wahl.",
  sureDamage: "Der Schaden kann nicht verhindert werden."
})[effect.type];
