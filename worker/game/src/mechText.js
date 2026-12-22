/**
 * Kartenpaket 5, zweiter Teil: Sätze, Zeilen, Ereignisse und Bedingungen der Schlüsselwort-Mechaniken
 * (Aufdecken, Manifest, Cloak …). Die Wirkweisen aus Hand, Friedhof und Exil stehen in keywordText.js.
 *
 * Unbekanntes ergibt überall `null`/`false` – der Satz bleibt dann unverstanden.
 */
import { watchSubject } from "./watchEvents.js";

const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const numberOf = word => (/^\d+$/.test(word) ? Number(word) : NUMBERS[word] ?? null);

/** Wer handelt? Nutzt den vorhandenen Satz „<Wer> draws a card“, damit alle Bezüge gleich gelesen werden. */
function actor(words, specs, h) {
  if (!words || words === "you") return { k: "you" };
  const probe = h.parseSentence(`${words} draws a card`, specs);
  return probe?.length === 1 && probe[0].type === "draw" ? probe[0].who : null;
}

const attachTail = /(?:, then attach ~ to (?:it|that creature)| and attach ~ to it)$/;

/** @returns {Array<object>|null} */
export function mechSentence(raw, specs, h) {
  const s = raw.trim().replace(/\.$/, "");
  let lower = s.toLowerCase();
  let m;

  // Manifest, Manifest dread, Cloak
  if (/\b(?:manifest|cloak)s? /.test(lower)) {
    const attach = attachTail.test(lower) ? [{ type: "attachToLast" }] : [];
    lower = lower.replace(attachTail, "");
    if ((m = lower.match(/^(?:(.+?) )?manifests? dread(?: (twice|x times))?$/))) {
      const who = actor(m[1], specs, h);
      return who && [{ type: "manifestDread", who, n: m[2] === "twice" ? 2 : m[2] ? "X" : 1 }, ...attach];
    }
    if ((m = lower.match(/^(?:(.+?) )?(manifest|cloak)s? the top (?:(\w+) cards?|card) of (your|that player's|their|its controller's|an opponent's) library$/))) {
      const n = m[3] ? numberOf(m[3]) : 1;
      const mine = !m[1] || m[1] === "you";
      const other = m[4] === "that player's";
      const who = mine ? { k: "you" } : actor(m[1], specs, h);
      if (!n || !who || (mine && !["your", "that player's"].includes(m[4])) || (!mine && m[4] !== "their")) return null;
      return [{ type: "manifest", how: m[2], who, n, ...(other ? { from: { k: "subject" } } : {}) }, ...attach];
    }
    if ((m = lower.match(/^(manifest|cloak) (?:a|one|two) cards? from your hand$/))) return [{ type: "manifestHand", how: m[1], n: /two/.test(lower) ? 2 : 1 }];
    return null;
  }
  if (/^turn (~|target face-down creature(?: you control)?|target creature) face up$/.test(lower)) return null;
  return null;
}

/** Eigene Zeilen bleibender Karten. */
export function mechLine(line, result, h) {
  const s = line.trim().replace(/\.$/, "");
  let m;
  // „As ~ is turned face up, put five +1/+1 counters on it“: ohne Stapel, direkt beim Aufdecken
  if ((m = s.match(/^As ~ is turned face up, (.+)$/i))) {
    const parsed = h.parseEffectText(m[1].replace(/\bon it$/, "on ~"));
    if (parsed.unparsed.length > 0 || parsed.specs.length > 0) return false;
    result.asTurnedUp = parsed.effects;
    return true;
  }
  return false;
}

/** Auslösebedingung → Ereignis oder `null`. */
export function mechEvent(condition, h) {
  let m;
  if ((m = condition.match(/^(.+?) (?:is|are) turned face up$/))) {
    if (m[1] === "~") return { event: "turnedUp" };
    const sub = watchSubject(m[1], h);
    if (!sub) return null;
    const { many, ...rest } = sub;
    return { event: "w:turnedUp", sub: rest, ...(many ? { batch: true } : {}) };
  }
  return null;
}

/** Bedingung → { kind } oder `null`. */
export function mechCondition(text) {
  const t = text.trim().toLowerCase();
  if (t === "the gift was promised") return { kind: "gifted" };
  if (t === "the gift wasn't promised") return { kind: "not", cond: { kind: "gifted" } };
  return null;
}
