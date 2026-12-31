/**
 * Kartenpaket 8: Tappen und Enttappen („Untap another target creature“, „Untap those lands“, „… don't untap during … next untap step“,
 * „skips their next untap step“, „You may choose not to untap ~ …“).
 *
 * Effekte: { type: "tapSet", act, who, then } mit act = untap | tap | freeze | free (aus dem Kampf nehmen) und
 * who = { t } | { ts } | { self } | { last } | { host } | { group, of }; { type: "skipUntap", who }.
 */
import { groupOf, pronounRef, targetsOf } from "./limitText.js";

const COUNT = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, x: "X" };
const LAST = /^(?:it|them|they|that (?:creature|land|permanent|artifact|token|vehicle)|those (?:creatures|lands|permanents|artifacts|tokens)|each of those (?:creatures|permanents|lands)|each of them)$/;
const STEP = / during (?:its|their|your|that player's|the player's) (?:(?:controllers?|owner)(?:'s|') )?next (two )?untap steps?$/;

/** Wen meint die Beschreibung? Liefert eine Liste von `who`. */
function whoOf(phrase, specs, h) {
  const text = phrase.trim().replace(/ of (?:their|your) choice$/, "");
  let m;
  if (text === "~") return [{ self: true }];
  if (/^(?:enchanted|equipped) (?:creature|permanent|land|artifact)$/.test(text)) return [{ host: true }];
  if (LAST.test(text)) {
    const cards = specs.some(spec => !["player", "opponent", "any"].includes(spec.kind) && !/spell|^gy/i.test(spec.kind));
    return cards ? targetsOf(specs, /^(?:them|they|those|each)/.test(text)).map(t => ({ t })) : [pronounRef(text, h)];
  }
  if (/\btarget\b/.test(text) && !/^(?:all|each) |^creatures |^lands |^artifacts /.test(text)) {
    const parts = text.split(/ and (?=(?:up to one )?(?:another )?target )/);
    const list = parts.map(part => h.addTarget(specs, part));
    list.forEach((t, i) => {
      if (t !== null && t > 0 && /^(?:up to one )?another /.test(parts[i])) specs[t] = { ...specs[t], notSame: t - 1 }; // „another target permanent“: nicht dasselbe wie zuvor
    });
    return list.every(t => t !== null && !["player", "opponent", "any"].includes(specs[t].kind) && !/spell|^gy/i.test(specs[t].kind)) ? list.map(t => ({ t })) : null;
  }
  const list = [];
  let body = text.replace(/^(?:all|each) (?:of )?/, "");
  if ((m = body.match(/^(.+?) (target player|target opponent|that player|defending player|they|the active player) controls?$/)) && !/^other/.test(m[1])) {
    const group = groupOf(m[1].replace(/ and /g, " or "), h);
    if (!group || group.specs.some(spec => spec.ctrl)) return null;
    let of = m[2] === "defending player" ? { k: "defending" } : m[2] === "the active player" ? { k: "active" } : { k: "subject" };
    if (/^target/.test(m[2])) {
      const t = h.addTarget(specs, m[2]);
      if (t === null) return null;
      of = { k: "target", t };
    } else if (/^(?:that|they)/.test(m[2]) && specs.length > 0) of = { k: "of", t: specs.length - 1 };
    return [{ group, of }];
  }
  if (!/^(?:all|each) /.test(text) && !/^(?:creatures|lands|artifacts|permanents|snow|nonland)\b/.test(text)) return null;
  if (/ that attacked this turn$/.test(body)) return null;
  // „all Forests and all green creatures“, „~ and all Samurai you control“
  for (const part of body.split(/ and (?=all |each )/)) {
    body = part.replace(/^(?:all|each) /, "");
    const group = groupOf(body.replace(/ and\/or /g, " or ").replace(/(?<=[a-z]) and (?=[a-z]+(?:s| you control)\b)/g, " or "), h);
    if (!group) return null;
    list.push({ group });
  }
  return list;
}

const effectsFor = (list, act, more = {}) => list.map(who => ({ type: "tapSet", act, who, ...more }));

export function tapSentence(raw, specs, h) {
  if (/"/.test(raw)) return null;
  const s = raw.trim().replace(/\.$/, "").replace(/^[A-Z][A-Za-z' ]{2,30} — /, "").toLowerCase();
  if (!/\b(?:tap|untaps?)\b/.test(s)) return null;
  const mark = specs.length;
  const fail = () => {
    specs.length = mark;
    return null;
  };
  let m;
  // Nächstes Enttappsegment überspringen
  if ((m = s.match(/^(you|each opponent|that player|target player|target opponent|each player) skips? (?:their|your) next untap step$/))) {
    if (!/^target/.test(m[1])) return [{ type: "skipUntap", who: { you: { k: "you" }, "each opponent": { k: "eachOpp" }, "that player": { k: specs.length > 0 ? "of" : "subject", ...(specs.length > 0 ? { t: specs.length - 1 } : {}) }, "each player": { k: "all" } }[m[1]] }];
    const t = h.addTarget(specs, m[1]);
    return t === null ? fail() : [{ type: "skipUntap", who: { k: "target", t } }];
  }
  // „… doesn't untap during its controller's next untap step“
  if (/ (?:don't|doesn't) untap during /.test(s) && STEP.test(s)) {
    const subject = s.replace(STEP, "").replace(/ (?:don't|doesn't) untap$/, "");
    if (/ during | untap /.test(subject)) return fail();
    const parts = subject.split(/ and (?=each )/);
    const list = parts.flatMap(part => whoOf(part, specs, h) ?? [null]);
    return list.every(Boolean) ? effectsFor(list, "freeze", / next two untap/.test(s) ? { times: 2 } : {}) : fail();
  }
  if ((m = s.match(/^(creatures|lands) don't untap during (target (?:player|opponent))'s next untap step$/))) {
    const t = h.addTarget(specs, m[2]);
    return t === null ? fail() : effectsFor([{ group: groupOf(m[1], h), of: { k: "target", t } }], "freeze");
  }
  if ((m = s.match(/^during that player's next untap step, (creatures|lands) they control don't untap$/)) && specs.length > 0) return effectsFor([{ group: groupOf(m[1], h), of: { k: "of", t: specs.length - 1 } }], "freeze");
  // Tappen oder enttappen nach Wahl
  if ((m = s.match(/^(you may )?tap or untap (.+)$/))) {
    const list = /\btarget\b/.test(m[2]) || LAST.test(m[2]) ? whoOf(m[2], specs, h) : null;
    return list?.every(who => who.t !== undefined || who.last) ? list.map(who => ({ type: "tapSet", act: "either", who, ...(m[1] ? { may: true } : {}) })) : fail();
  }
  if ((m = s.match(/^(?:you )?(?:may )?untap up to (\w+) (lands?|creatures?|artifacts?|permanents?)$/)) && COUNT[m[1]]) return [{ type: "tapPick", n: COUNT[m[1]], what: m[2].replace(/s$/, "") }];
  if ((m = s.match(/^(?:you )?(?:may )?untap an? (.+? you control)$/))) {
    const group = groupOf(`${m[1].replace(/ you control$/, "")}s you control`, h) ?? groupOf(m[1], h);
    return group ? [{ type: "tapPick", n: 1, exact: true, group }] : fail();
  }
  // „untap each creature you control and goad them“ / „untap it and remove it from combat“
  if ((m = s.match(/^(you may )?(untap|tap) (.+?)(?:,? (and|then) (remove (?:it|that creature|them) from combat|goad (?:it|them)|tap .+|untap .+))?$/))) {
    if (/ or | they | during /.test(m[3].replace(/ (?:creature|artifact|enchantment|land|green|blue|red|white|black)s? or /g, " "))) return fail();
    if (/^up to (?:two|three|four|five|six|seven|x) (?:lands|creatures|artifacts|permanents)$|^an? /.test(m[3])) return fail();
    const list = whoOf(m[3], specs, h);
    if (!list) return fail();
    const out = effectsFor(list, m[2]);
    if (m[5]?.startsWith("remove")) out.push(...effectsFor(list, "free"));
    else if (m[5]?.startsWith("goad")) out.push(...effectsFor(list, "goad"));
    else if (m[5]) {
      const more = tapSentence(m[5], specs, h);
      if (!more) return fail();
      out.push(...more);
    }
    return m[1] ? [{ type: "may", effects: out }] : out;
  }
  if ((m = s.match(/^remove (.+?) from combat(?: and (untap) (?:it|them))?$/))) {
    const list = whoOf(m[1], specs, h);
    return list ? [...effectsFor(list, "free"), ...(m[2] ? effectsFor(list, "untap") : [])] : fail();
  }
  if ((m = s.match(/^that player untaps an? (.+?) they control$/))) {
    const group = groupOf(m[1], h) ?? groupOf(`${m[1]}s`, h);
    return group ? [{ type: "tapPick", n: 1, exact: true, group, by: "subject" }] : fail();
  }
  if ((m = s.match(/^target player untaps (all .+?) they control$/))) {
    const t = h.addTarget(specs, "target player");
    const list = t === null ? null : whoOf(m[1], specs, h);
    return list ? effectsFor(list.map(who => ({ ...who, of: { k: "target", t } })), "untap") : fail();
  }
  return null;
}

/** Dauerhafte Zeilen rund ums Enttappen. */
export function tapLine(line, result, h) {
  const s = line.trim().replace(/\.$/, "").toLowerCase();
  let m;
  if (s === "you may choose not to untap ~ during your untap step") return (result.mayStay = true);
  if (s === "~ enters tapped and doesn't untap during your untap step") {
    result.entersTapped = true;
    result.limits = [...(result.limits ?? []), { on: "untap", who: { self: true } }];
    return true;
  }
  if ((m = s.match(/^(?:as long as (.+?), )?untap (all|each) (.+?) during each (?:other player|opponent)'s untap step$/))) {
    const cond = m[1] ? h.condition(m[1]) : null;
    const parts = m[3].match(/ on (?:it|them)$/) ? [m[3]] : m[3].replace(/ you control$/, "").split(/,? and\/or |,? and /).map(part => (part === "green" ? "green creatures" : part)).map(part => `${part} you control`);
    const groups = parts.map(part => groupOf(part, h));
    if ((m[1] && !cond) || !groups.every(group => group && group.specs.every(spec => spec.ctrl === "you"))) return false;
    result.limits = [...(result.limits ?? []), ...groups.map(group => ({ on: "untapToo", who: group, ...(cond ? { cond } : {}) }))];
    return true;
  }
  return false;
}
