/** Fehlertolerante Suche im Namensverzeichnis: läuft komplett im Gerät, ohne Anfrage je Karte. */

export type NameMatch = { name: string; score: number };

export function comparable(value: string): string {
  return value.replace(/ß/g, "ss").replace(/æ/gi, "ae").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Ähnlichkeit (0…1) zwischen gelesenem Text und Namen. Überzählige Zeichen am
 * Anfang und Ende kosten wenig: Dort liest die Texterkennung oft Rahmen und Manasymbole mit.
 */
export function readingSimilarity(reading: string, name: string): number {
  const a = comparable(name);
  const b = comparable(reading);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const EXTRA = 0.25;
  const FREE = 6;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => (i <= FREE ? i * EXTRA : FREE * EXTRA + i - FREE));
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  let distance = Infinity;
  for (let j = 0; j <= b.length; j += 1) {
    const rest = b.length - j;
    distance = Math.min(distance, previous[j] + (rest <= FREE ? rest * EXTRA : FREE * EXTRA + rest - FREE));
  }
  return Math.max(0, 1 - distance / a.length);
}

const grams = (text: string): string[] => {
  const result = new Set<string>();
  for (let i = 0; i + 3 <= text.length; i += 1) result.add(text.slice(i, i + 3));
  return [...result];
};

export class NameIndex {
  private readonly names: string[] = [];
  private readonly sizes: number[] = [];
  private readonly postings = new Map<string, number[]>();

  constructor(names: string[]) {
    for (const full of names) {
      // Zweigeteilte Karten zeigen nur den Namen ihrer Vorderseite im Titel
      for (const face of new Set([full.split(" // ")[0], ...full.split(" // ")])) {
        const keys = grams(comparable(face));
        if (keys.length === 0) continue;
        const id = this.names.push(face) - 1;
        this.sizes.push(keys.length);
        for (const key of keys) {
          const list = this.postings.get(key);
          if (list) list.push(id);
          else this.postings.set(key, [id]);
        }
      }
    }
  }

  /** Bester Treffer; `null`, wenn nichts ausreichend ähnlich ist oder zwei Namen gleich gut passen. */
  find(reading: string, minimum = 0.78): NameMatch | null {
    const keys = grams(comparable(reading));
    if (keys.length === 0) return null;
    const hits = new Map<number, number>();
    for (const key of keys) for (const id of this.postings.get(key) ?? []) hits.set(id, (hits.get(id) ?? 0) + 1);
    const likely = [...hits]
      .map(([id, count]) => ({ id, value: (2 * count) / (keys.length + this.sizes[id]) + count / this.sizes[id] }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 40);
    let best: NameMatch | null = null;
    let second = 0;
    for (const { id } of likely) {
      const name = this.names[id];
      const score = readingSimilarity(reading, name);
      if (!best || score > best.score) {
        if (best && best.name !== name) second = best.score;
        best = { name, score };
      } else if (name !== best.name && score > second) second = score;
    }
    return best && best.score >= minimum && best.score - second > 0.02 ? best : null;
  }
}
