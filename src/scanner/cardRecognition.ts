import { normalizeCollectorNumber } from "../printingMatch";
import type { ScryfallCard, ScryfallSet } from "../scryfall";

export type ScannerMetadata = {
  raw: string;
  setCode?: string;
  collectorNumber?: string;
  language?: string;
  /** Gelesenes, aber unbekanntes Set-Kürzel (meist ein falsch gelesenes Zeichen). */
  setGuess?: string;
};

const LANGUAGE_CODES = new Set([
  "EN", "DE", "FR", "IT", "ES", "PT", "JA", "KO", "RU", "ZHS", "ZHT", "PHY", "HE", "LA", "GR", "AR"
]);

export function normalizeOcrText(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\p{L}\p{N}\-/'&,:. ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const RARITY_LETTERS = new Set(["C", "U", "R", "M", "L", "S", "T", "P", "D"]);

function cleanCollectorNumber(value: string): string {
  return value.replace(/^([A-Z]-?)?0+(?=\d)/, "$1").toLowerCase();
}

function isYear(value: string): boolean {
  return /^(?:19|20)\d{2}$/.test(value);
}

/**
 * Sucht die Collector Number nur in typischen Metadatenzeilen:
 * "123/281 R", "0123/0281", "R 0123" oder "A-69/277".
 * Jahreszahlen ("2021/…", "© 2021") werden nie als Nummer gewertet.
 */
function findCollectorNumber(line: string): { value: string; weak: boolean } | undefined {
  const slash = line.match(/(?:^|\s)([A-Z]?-?\d{1,4}[A-Z]?)\s*\/\s*(\d{1,4})(?:\s+([A-Z]))?(?=\s|$)/);
  if (slash) {
    const digits = slash[1].replace(/[^0-9]/g, "");
    if (!isYear(digits) && !isYear(slash[2])) {
      // "4/7" kann auch Stärke/Widerstand sein: ohne Seltenheitsbuchstaben,
      // führende Nullen oder dreistellige Gesamtzahl nur mit Set-Kontext werten.
      const weak = !slash[3] && slash[2].length < 3 && !/^0/.test(digits) && !/[A-Z]/.test(slash[1]);
      return { value: cleanCollectorNumber(slash[1]), weak };
    }
  }

  // „50/274“ ohne lesbaren Schrägstrich („50274“): Gesamtzahlen haben fast immer drei Stellen
  const joined = line.match(/(?:^|\s)(\d{2,3})[17]?(\d{3})$/);
  if (joined && line.length - joined[0].length > 3 && !/^(?:19|20)/.test(joined[0].trim())) return { value: cleanCollectorNumber(joined[1]), weak: true };

  // Neueres Format ohne Gesamtzahl: Seltenheitsbuchstabe + Nummer.
  // Der Abstand dazwischen geht beim Lesen gelegentlich verloren.
  const rarity = line.match(/(?:^|\s)([A-Z])\s+([A-Z]?-?\d{3,4}[A-Z]?)(?=\s|$)/) ?? line.match(/^([A-Z])(\d{4})(?=\s|$)/);
  const alone = line.match(/^(0\d{3})(?:\s+[A-Z]{1,2})?$/);
  // Ziffern im neuen Format, als ähnliche Buchstaben gelesen: „U 00S0“
  const blurred = line.match(/^[A-Z]{1,2}\s+([0O][0-9OQDILSBZG]{3})(?=\s|$)/);
  if (blurred && !rarity) return { value: cleanCollectorNumber(lookalike(blurred[1])), weak: false };
  if (alone) return { value: cleanCollectorNumber(alone[1]), weak: false };
  if (rarity && RARITY_LETTERS.has(rarity[1]) && !isYear(rarity[2])) {
    return { value: cleanCollectorNumber(rarity[2]), weak: false };
  }

  return undefined;
}

const LOOKALIKES: Record<string, string> = { O: "0", Q: "0", D: "0", I: "1", L: "1", S: "5", B: "8", Z: "2", G: "6" };
const lookalike = (text: string) => text.replace(/[OQDILSBZG]/g, letter => LOOKALIKES[letter]);

type SetCodes = { exact: Set<string>; similar: Map<string, string | undefined> };
const setCodeCache = new WeakMap<ScryfallSet[], SetCodes>();

function setCodesOf(sets: ScryfallSet[]): SetCodes {
  let codes = setCodeCache.get(sets);
  if (!codes) {
    codes = { exact: new Set(sets.map(set => set.code.toUpperCase())), similar: new Map() };
    // Mehrdeutige Verwechslungen zählen nicht
    for (const code of codes.exact) codes.similar.set(lookalike(code), codes.similar.has(lookalike(code)) ? undefined : code);
    setCodeCache.set(sets, codes);
  }
  return codes;
}

type MetadataCandidate = ScannerMetadata & { weak: boolean; strongSet: boolean };

/**
 * Liest Set-Code, Collector Number und Sprache aus dem OCR-Text.
 *
 * Im Vollbild enthält der Regeltext häufig Wörter, die zufällig Set-Codes
 * (ONE, ALL, WAR, ICE) oder Sprachcodes (IT, EN, DE, LA, ES) sind. Deshalb
 * werden Set und Sprache nur aus der Metadatenzeile gelesen, also der Zeile
 * mit der Collector Number oder der direkt benachbarten Zeile
 * (z. B. "123/281 R" + "ONE • EN").
 */
export function parseScannerMetadata(
  rawText: string,
  sets: ScryfallSet[]
): ScannerMetadata {
  const lines = rawText
    .split(/\r?\n/)
    .map(line => normalizeOcrText(line).toUpperCase())
    .filter(Boolean);
  const raw = lines.join(" ");
  const knownSets = setCodesOf(sets);
  const candidates: MetadataCandidate[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const found = findCollectorNumber(lines[index]);
    if (!found) continue;

    const metadataLines = [lines[index], lines[index + 1], lines[index - 1]]
      .filter((line): line is string => Boolean(line));

    let setCode: string | undefined;
    let language: string | undefined;

    for (const line of metadataLines) {
      const tokens = line.split(/\s+/).map(token => token.replace(/[^A-Z0-9]/g, "")).filter(Boolean);
      for (let position = 0; position < tokens.length; position += 1) {
        const next = tokens[position + 1];
        const exact = knownSets.exact.has(tokens[position]);
        // Verwechselte Zeichen (O/0, S/5 …) nur vor einem Sprachkürzel ausgleichen
        const token = exact ? tokens[position] : next && LANGUAGE_CODES.has(next) ? knownSets.similar.get(lookalike(tokens[position])) : undefined;
        if (!token) continue;
        // Bevorzugt "SET • SPRACHE"; sonst nur ein Set-Code in der Nummernzeile selbst.
        if (next && LANGUAGE_CODES.has(next)) {
          setCode = token.toLowerCase();
          language = next.toLowerCase();
          break;
        }
        if (line === lines[index] && !setCode) {
          setCode = token.toLowerCase();
        }
      }
      if (language) break;
    }

    // Das Kürzel steht immer am Anfang der Zeile unter der Nummer, auch wenn die Sprache unleserlich ist
    const below = (lines[index + 1] ?? "").split(/\s+/).map(token => token.replace(/[^A-Z0-9]/g, "")).find(Boolean);
    if (!setCode && below && knownSets.exact.has(below) && !/^\d+$/.test(below)) setCode = below.toLowerCase();
    const setGuess = !setCode && below && /^[A-Z0-9]{3,4}$/.test(below) ? below.toLowerCase() : undefined;

    candidates.push({
      raw,
      collectorNumber: found.value,
      setCode,
      language,
      setGuess,
      weak: found.weak,
      strongSet: Boolean(language)
    });
  }

  const best =
    candidates.find(candidate => candidate.strongSet) ??
    candidates.find(candidate => !candidate.weak) ??
    candidates[0];

  if (!best) {
    // Nummer unleserlich: „SET • SPRACHE“ am Zeilenanfang hilft trotzdem weiter
    for (const line of lines) {
      const [set, language] = line.split(/\s+/).map(token => token.replace(/[^A-Z0-9]/g, "")).filter(Boolean);
      if (set && language && knownSets.exact.has(set) && LANGUAGE_CODES.has(language)) return { raw, setCode: set.toLowerCase(), language: language.toLowerCase() };
    }
    return { raw };
  }
  return {
    raw,
    collectorNumber: best.collectorNumber,
    ...(best.setCode ? { setCode: best.setCode } : {}),
    ...(best.language ? { language: best.language } : {}),
    ...(best.setGuess ? { setGuess: best.setGuess } : {})
  };
}

const oneOff = (a: string, b: string): boolean => {
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 2) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  let j = 0;
  while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j += 1;
  return Math.max(a.length, b.length) - i - j <= 1;
};

/**
 * Findet die Druckversion einer bekannten Karte anhand von Set-Kürzel und
 * Nummer. Weil nur wenige Druckversionen infrage kommen, stört ein einzelnes
 * falsch gelesenes Zeichen nicht. Mehrdeutiges bleibt offen (`null`).
 */
export function matchPrinting(printings: ScryfallCard[], readings: ScannerMetadata[]): ScryfallCard | null {
  const seenSets = new Set(readings.map(reading => reading.setCode).filter(Boolean));
  const timesRead = (number: string) => readings.filter(reading => reading.collectorNumber && normalizeCollectorNumber(reading.collectorNumber) === number).length;
  let best: ScryfallCard | null = null;
  let bestScore = 0;
  let second = 0;
  for (const card of printings) {
    const set = card.set.toLowerCase();
    const number = normalizeCollectorNumber(card.collector_number);
    const onlyInSet = printings.filter(other => other.set === card.set).length === 1;
    let score = 0;
    for (const { setCode, setGuess, collectorNumber } of readings) {
      const guessed = Boolean(setGuess && oneOff(setGuess, set));
      const bySet = setCode ? (setCode === set ? 1 : -0.5) : guessed ? 0.4 : seenSets.size > 0 ? (seenSets.has(set) ? 0.4 : -0.5) : 0;
      const read = collectorNumber ? normalizeCollectorNumber(collectorNumber) : "";
      // Ohne Hinweis auf das Set zählt eine Nummer erst nach zweimaligem Lesen,
      // und ähnliche Nummern („17“ und „117“) bleiben mehrdeutig
      const alone = !setCode && !guessed && seenSets.size === 0;
      const byNumber = !read || (alone && timesRead(read) < 2) ? 0 : read === number ? 1 : oneOff(read, number) ? (alone ? 0.7 : 0.5) : 0;
      if (byNumber > 0) score = Math.max(score, byNumber + bySet);
      // Nummer unleserlich, aber im gelesenen Set gibt es die Karte nur einmal
      else if (setCode === set && onlyInSet) score = Math.max(score, 1);
    }
    if (score > bestScore) {
      second = bestScore;
      best = card;
      bestScore = score;
    } else second = Math.max(second, score);
  }
  return best && bestScore >= 0.85 && bestScore - second >= 0.39 ? best : null;
}
