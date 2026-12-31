/**
 * Schaden: mehrere Empfänger, frei aufgeteilter Schaden, Verhinderung und Umleitung.
 *
 * Empfänger und Quellen heißen hier „Parteien“ und werden gleich beschrieben:
 * { k: "you" | "self" | "host" | "last" | "eachOpp" | "each" | "subject" | "defending" | "target" | "group" }.
 */
import { parseCondition, parseQuantity } from "./quantity.js";

const NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const numberOf = word => (/^\d+$/.test(word) ? Number(word) : NUMBERS[word] ?? null);
const COLORS = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const lower = text => text.trim().replace(/\.$/, "").toLowerCase();
const TAIL = " (?:they control|that player controls|you control|you don't control|your opponents control|an opponent controls)";

/** Gruppen „each creature and planeswalker they control“ → je Kartenart eine Partei. */
function groups(phrase, h) {
  let text = phrase.replace(/^(?:each|all) /, "");
  const other = /^other /.test(text);
  if (other) text = text.slice(6);
  const m = text.match(new RegExp(`^(.+?)(${TAIL})?$`));
  let tail = m[2] ?? "";
  const ctrl = / they control$/.test(tail) ? "opp" : / that player controls$/.test(tail) ? "subject" : /you don't control$/.test(tail) ? "opp" : null;
  if (ctrl) tail = "";
  const nouns = m[1].split(/,? (?:and\/or|and|or) (?:each )?|, (?:each )?/);
  const out = [];
  for (const noun of nouns) {
    const spec = h.groupSpec(`${noun}${tail}`);
    if (!spec || spec.optional || !["creature", "myCreature", "planeswalker", "permanent", "artifact", "land", "enchantment", "battle"].includes(spec.kind)) return null;
    const { ctrl: own, ...filter } = spec;
    if (filter.kind === "myCreature") filter.kind = "creature";
    const side = ctrl ?? (spec.kind === "myCreature" ? "you" : own ?? null);
    if (side && !["you", "opp", "subject"].includes(side)) return null;
    out.push({ k: "group", spec: filter, ...(side ? { side } : {}), ...(other ? { another: true } : {}) });
  }
  return out;
}

/** Eine Partei oder mehrere („you and creatures you control“); `null`, wenn etwas unverständlich ist. */
export function parties(phrase, specs, h) {
  const text = phrase.trim();
  const single = {
    you: { k: "you" }, "~": { k: "self" }, itself: { k: "self" }, "each opponent": { k: "eachOpp" }, "each of your opponents": { k: "eachOpp" }, "your opponents": { k: "eachOpp" },
    "each player": { k: "each" }, players: { k: "each" }, "that player": { k: "subject" }, "defending player": { k: "defending" }, "enchanted creature": { k: "host" }, "equipped creature": { k: "host" }, "enchanted permanent": { k: "host" }
  }[text];
  if (single) return [single];
  if (/^(?:it|that (?:creature|permanent)|them|those (?:creatures|permanents))$/.test(text)) return specs.length > 0 ? specs.map((_, t) => ({ k: "target", t })) : null;
  if (/^(?:another |up to one (?:other )?)?target /.test(text) || text === "any target" || text === "any other target") {
    if (/ and (?!\/or)/.test(text.replace(/and\/or/g, ""))) {
      const at = text.lastIndexOf(" and ");
      const [left, right] = [parties(text.slice(0, at), specs, h), parties(text.slice(at + 5), specs, h)];
      return left && right ? [...left, ...right] : null;
    }
    const t = h.addTarget(specs, text);
    return t === null || specs[t].kind === "spell" ? null : [{ k: "target", t }];
  }
  if (!/^you (?:and|or) /.test(text) && /^(?:each|all) |^(?:other )?(?:[a-z-]+ )*[a-z-]+s\b/.test(text)) {
    const mark = specs.length;
    const group = groups(text, h);
    if (group) return group;
    specs.length = mark;
  }
  for (const word of [", and ", " and ", ", "]) {
    for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + 1)) {
      const mark = specs.length;
      const left = parties(text.slice(0, at), specs, h);
      const right = left ? parties(text.slice(at + word.length), specs, h) : null;
      if (left && right) return [...left, ...right];
      specs.length = mark;
    }
  }
  return null;
}

/** „dealt to X“, „dealt by Y“, „dealt to and dealt by Z“ hinter „Prevent all … damage that would be“. */
function shieldScope(text, specs, h) {
  let rest = text.trim();
  let m;
  if ((m = rest.match(/^dealt to and dealt by (.+)$/))) {
    const both = parties(m[1], specs, h);
    return both ? [{ to: both }, { by: both }] : null;
  }
  if ((m = rest.match(/^dealt to (.+) by (.+)$/))) {
    const mark = specs.length;
    const [to, by] = [parties(m[1], specs, h), sources(m[2], specs, h)];
    if (to && by) return [{ to, by }];
    specs.length = mark;
  }
  if ((m = rest.match(/^dealt by (.+)$/))) {
    const by = sources(m[1], specs, h);
    return by ? [{ by }] : null;
  }
  if ((m = rest.match(/^dealt to (.+)$/))) {
    const to = parties(m[1], specs, h);
    return to ? [{ to }] : null;
  }
  return rest === "dealt" ? [{}] : null;
}

/** Quellen: Kreaturen, Farben, „sources you don't control“, „creatures other than …“ */
function sources(phrase, specs, h) {
  if (/^sources (?:you don't|your opponents) control$/.test(phrase)) return [{ k: "source", side: "opp" }];
  const m = phrase.match(/^(white|blue|black|red|green)(?: (?:and|or|and\/or) (white|blue|black|red|green))? sources$/);
  if (m) return [{ k: "source", colors: [m[1], m[2]].filter(Boolean).map(word => COLORS[word]) }];
  return parties(phrase, specs, h);
}

const FOLLOW = [
  [/^put that many \+1\/\+1 counters on (?:it|~|him|her|that creature)$/, "plus"],
  [/^put a \+1\/\+1 counter on (?:it|~|that creature) for each 1 damage prevented this way$/, "plus"],
  [/^remove that many \+1\/\+1 counters from (?:it|~|that creature)$/, "minusMany"],
  [/^remove a \+1\/\+1 counter from (?:it|~|that creature)$/, "minusOne"],
  [/^put a -1\/-1 counter on (?:it|~|that creature) for each 1 damage prevented this way$/, "wither"],
  [/^mill twice that many cards$/, "millTwice"],
  [/^mill that many cards$/, "mill"],
  [/^you gain that much life$/, "life"]
];
const followOf = text => FOLLOW.find(([re]) => re.test(text))?.[1] ?? null;

/** Dauerhafte Verhinderung und Umleitung (Zeile eines Permanents). */
export function damageLine(line, result, h) {
  let text = lower(line).replace(/^[a-z][a-z' ]{2,30} — /, "");
  if (/this turn|until|target|"/.test(text)) return false;
  let cond = null;
  let m;
  if ((m = text.match(/^as long as (.+?), (prevent all .+)$/)) || ((m = text.match(/^(prevent all .+?) (?:as long as|during your turn)(?: (.+))?$/)) && (m = [m[0], m[2] ?? "it's your turn", m[1]]))) {
    cond = parseCondition(m[1], phrase => h.parseTargetSpec(phrase));
    if (!cond) return false;
    text = m[2];
  }
  const push = rule => {
    result.damageRules = [...(result.damageRules ?? []), { ...rule, ...(cond ? { cond } : {}) }];
    return true;
  };
  if (/^damage can't be prevented$/.test(text)) return push({ noPrevent: true });
  if ((m = text.match(/^(combat )?damage that would be dealt by (.+) can't be prevented$/))) {
    const by = sources(m[2], [], h);
    return by ? push({ noPrevent: true, by, ...(m[1] ? { combat: true } : {}) }) : false;
  }
  if ((m = text.match(/^prevent all (combat |noncombat )?damage that would be (.+)$/))) {
    const scopes = shieldScope(m[2], [], h);
    if (!scopes) return false;
    for (const scope of scopes) push({ ...scope, ...(m[1] ? { combat: m[1] === "combat " } : {}) });
    return true;
  }
  if ((m = text.match(/^all (combat |noncombat )?damage that would be dealt to (.+) is dealt to (~|enchanted creature|equipped creature) instead$/))) {
    const to = parties(m[2].replace("other permanents", "other permanents"), [], h);
    return to ? push({ to, redirect: m[3] === "~" ? "self" : "host", ...(m[1] ? { combat: m[1] === "combat " } : {}) }) : false;
  }
  if ((m = text.match(/^if (?:damage would be dealt to (.+?)|(.+?) would be dealt damage|a source would deal damage to (.+?))( while it has a \+1\/\+1 counter on it)?, prevent (that damage|all but 1 of that damage|(\d+) of that damage)(?:(?:\. | and |, )(.+))?$/))) {
    const to = parties((m[1] ?? m[2] ?? m[3]).replace(/^(?:another|an?) (.+)$/, (all, noun) => `${all.startsWith("another") ? "each other" : "each"} ${noun}`), [], h);
    const then = m[7] ? followOf(m[7]) : null;
    if (!to || (m[7] && !then)) return false;
    return push({ to, ...(m[4] ? { needs: "+1/+1" } : {}), ...(m[5].startsWith("all but") ? { leave: 1 } : m[6] ? { most: Number(m[6]) } : {}), ...(then ? { then } : {}) });
  }
  return false;
}

/** Schadenssätze in Zaubern und Fähigkeiten. */
export function damageSentence(sentence, specs, h) {
  let text = lower(sentence);
  const mark = specs.length;
  const fail = () => {
    specs.length = mark;
    return null;
  };
  let m;
  // Verhindern für diesen Zug
  if (/^(?:until your next turn, )?prevent all /.test(text)) {
    let until = null;
    if (/^until your next turn, /.test(text)) [until, text] = ["myTurn", text.slice(22)];
    if (/ this (?:turn|combat)\b/.test(text)) [until, text] = ["eot", text.replace(/ this (?:turn|combat)\b/, "")];
    m = text.match(/^prevent all (combat |noncombat )?damage (?:that would be (.+)|(target .+|~|it|that creature) would deal)$/);
    if (!until || !m) return fail();
    const by = m[3] ? parties(m[3], specs, h) : null;
    const scopes = m[3] ? (by ? [{ by }] : null) : shieldScope(m[2], specs, h);
    if (!scopes) return fail();
    return [{ type: "shield", rules: scopes.map(scope => ({ ...scope, ...(m[1] ? { combat: m[1] === "combat " } : {}) })), until }];
  }
  if (/^damage can't be prevented this turn$/.test(text)) return [{ type: "shield", rules: [{ noPrevent: true }], until: "eot" }];
  if ((m = text.match(/^prevent the next (\d+|x) damage that would be dealt to (.+) this turn$/))) {
    const to = parties(m[2], specs, h);
    return to?.length === 1 && ["you", "self", "target", "host"].includes(to[0].k) ? [{ type: "shieldNext", n: m[1] === "x" ? "X" : Number(m[1]), to: to[0] }] : fail();
  }
  if ((m = text.match(/^the next time (?:a|an) (?:(white|blue|black|red|green|artifact|creature|land|colorless) )?source of your choice would deal (combat )?damage to (you|any target|target .+?)(?: this turn)?, prevent that damage$/)) && / this turn/.test(text)) {
    const to = parties(m[3], specs, h);
    if (to?.length !== 1) return fail();
    return [{ type: "shieldSource", to: to[0], ...(COLORS[m[1]] ? { color: COLORS[m[1]] } : m[1] ? { cardType: m[1] } : {}), ...(m[2] ? { combat: true } : {}) }];
  }
  // Mengenangabe am Ende
  let xRef = null;
  if ((m = text.match(/^(.+?), where x is (.+)$/))) {
    const q = parseQuantity(m[2], phrase => h.parseTargetSpec(phrase));
    if (!q) return fail();
    [text, xRef] = [m[1], q];
  }
  // Frei aufgeteilt: je Schadenspunkt ein Ziel; dasselbe Ziel darf mehrere Punkte bekommen
  if ((m = text.match(/^(?:~|it) deals (\d+) damage divided as you choose among (any number of|one or two|one, two, or three|up to (?:two|three|four|five|six|seven|eight|nine|ten)) (target .+|targets)$/)) || (m = text.replace(/^you may (?=distribute)/, "").match(/^distribute (\w+) (?:\+1\/\+1|-1\/-1) counters among (any number of|one or two|one, two, or three|up to (?:two|three|four|five|six|seven|eight|nine|ten)) ((?:other )?target .+)$/))) {
    const n = numberOf(m[1]);
    const damage = !/^(?:you may )?distribute/.test(text);
    const most = m[2] === "any number of" ? Infinity : m[2] === "one or two" ? 2 : m[2] === "one, two, or three" ? 3 : numberOf(m[2].slice(6));
    if (!n || n > 10 || xRef) return fail();
    const noun = m[3] === "targets" ? "any target" : h.singularTargets(m[3]);
    for (let i = 0; i < n; i += 1) {
      if (h.addTarget(specs, noun) === null) return fail();
      const t = specs.length - 1;
      specs[t] = { ...specs[t], share: mark, ...(most < n ? { shareMost: most } : {}) };
    }
    return [{ type: "share", act: damage ? "damage" : "counters", ...(/-1\/-1 counters/.test(text) ? { kind: "-1/-1" } : {}), ts: specs.slice(mark).map((_, i) => mark + i) }];
  }
  // „deals N damage to A and M damage to B“, „deals N damage to each opponent and each creature they control“
  if ((m = text.match(/^(~|it|(?:another )?target creature you control|that creature) deals? (.+)$/))) {
    const deals = [];
    let from = null;
    if (/target/.test(m[1])) {
      const t = h.addTarget(specs, m[1]);
      if (t === null) return fail();
      from = t;
    } else if (m[1] === "that creature") {
      if (specs.length === 0) return fail();
      from = specs.length - 1;
    }
    let rest = m[2];
    if ((m = rest.match(/^damage equal to its power to (.+)$/)) && from !== null) {
      const to = parties(m[1].replace(/^another target/, "another target"), specs, h);
      return to ? [{ type: "damageTo", n: 0, powerOf: from, to }] : fail();
    }
    if (from !== null) return fail();
    while (rest) {
      m = rest.match(/^(\d+|x) damage to (.+?)(?:(?:,? and |, )(?=(?:\d+|x) damage to )(.+))?$/);
      if (!m) return fail();
      const each = m[2].match(/^each of (up to )?(one or two|two|three|four|five|six) (other )?(target .+)$|^each of (up to )?(two|three|four|five|six) (other )?targets$/);
      let to;
      if (each) {
        const word = each[2] ?? each[6];
        const count = word === "one or two" ? 2 : numberOf(word);
        const noun = each[4] ? h.singularTargets(each[4]) : "any target";
        const group = specs.length;
        to = [];
        for (let i = 0; i < count; i += 1) {
          if (h.addTarget(specs, noun) === null) return fail();
          const t = specs.length - 1;
          specs[t] = { ...specs[t], limitGroup: group, ...(each[1] || each[5] || (word === "one or two" && i > 0) ? { optional: true } : {}) };
          to.push({ k: "target", t });
        }
        // „other targets“: verschieden vom ersten Ziel des Satzes
        if ((each[3] || each[7]) && group > mark) for (let t = mark; t < specs.length; t += 1) specs[t] = { ...specs[t], limitGroup: mark };
      } else to = parties(m[2], specs, h);
      if (!to) return fail();
      deals.push({ type: "damageTo", n: m[1] === "x" ? "X" : Number(m[1]), to, ...(m[1] === "x" && xRef ? { xRef } : {}) });
      rest = m[3];
    }
    if (xRef && !deals.some(effect => effect.n === "X")) return fail();
    return deals;
  }
  return fail();
}

const PARTY_DE = { you: "dir", self: "dieser Karte", host: "der Trägerin", eachOpp: "jedem Gegner", each: "jedem Spieler", subject: "dem betroffenen Spieler", defending: "dem Verteidiger", target: "dem Ziel", group: "jeder passenden Karte", source: "den genannten Quellen" };
export function describeDamage(effect) {
  const to = list => [...new Set(list.map(party => PARTY_DE[party.k]))].join(" und ");
  switch (effect.type) {
    case "damageTo": return effect.powerOf !== undefined ? `Schaden in Höhe der Stärke an ${to(effect.to)}.` : `${effect.n} Schaden an ${to(effect.to)}.`;
    case "share": return effect.act === "damage" ? `Verteilt ${effect.ts.length} Schaden frei auf die Ziele.` : `Verteilt ${effect.ts.length} +1/+1-Marker frei auf die Ziele.`;
    case "shield": return effect.rules.some(rule => rule.noPrevent) ? "Schaden kann in diesem Zug nicht verhindert werden." : `Verhindert Schaden ${effect.until === "eot" ? "in diesem Zug" : "bis zu deinem nächsten Zug"}.`;
    case "shieldNext": return `Verhindert die nächsten ${effect.n} Schaden an ${to([effect.to])}.`;
    case "shieldSource": return `Verhindert den nächsten Schaden einer Quelle deiner Wahl an ${to([effect.to])}.`;
    default: return "";
  }
}
