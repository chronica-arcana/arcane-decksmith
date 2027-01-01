/**
 * Fertige Commander-Decks (Precons) als Bot-Gegner. Der Server holt die Liste selbst bei MTGJSON; der Client nennt nur den Dateinamen.
 * Die Karten müssen nicht in einer Sammlung liegen, deshalb gibt es diese Decks nur für Bots.
 */
const MTGJSON = "https://mtgjson.com/api/v5";
export const PRECON_PREFIX = "precon:";

/** `precon:<Dateiname>` → Dateiname, sonst `null`. Pfadtricks sind ausgeschlossen. */
export function preconFile(id) {
  if (typeof id !== "string" || !id.startsWith(PRECON_PREFIX)) return null;
  const name = id.slice(PRECON_PREFIX.length);
  return name.length <= 120 && !name.includes("..") && /^[\p{L}\p{N}_.'-]+$/u.test(name) ? name : null;
}

const text = (value, max) => String(value ?? "").slice(0, max);

/** Macht aus einer MTGJSON-Deckdatei dasselbe Format wie `validateDeckForRoom`; `null`, wenn es kein vollständiges Commander-Deck ist. */
export function preconSnapshot(payload, file) {
  const data = payload?.data;
  if (!data || data.type !== "Commander Deck") return null;
  const card = entry => {
    const id = entry?.identifiers?.scryfallId;
    const count = Math.floor(Number(entry?.count ?? 1));
    if (typeof id !== "string" || !entry.name || !(count > 0)) return null;
    return {
      id,
      oracleId: entry.identifiers.scryfallOracleId ?? null,
      name: text(entry.name, 200),
      count,
      typeLine: text(entry.type, 200),
      manaValue: Number(entry.manaValue) || 0,
      manaCost: text(entry.manaCost, 60),
      oracleText: text(entry.text, 1800),
      imageUri: `https://cards.scryfall.io/normal/front/${id[0]}/${id[1]}/${id}.jpg`
    };
  };
  const commanders = (data.commander ?? []).map(card);
  const rows = (data.mainBoard ?? []).map(card);
  if (commanders.includes(null) || rows.includes(null) || commanders.length < 1 || commanders.length > 2) return null;
  const main = new Map();
  for (const row of rows) {
    const known = main.get(row.id);
    if (known) known.count += row.count;
    else main.set(row.id, row);
  }
  const mainCount = rows.length === 0 ? 0 : [...main.values()].reduce((sum, row) => sum + row.count, 0);
  if (mainCount + commanders.length !== 100) return null;
  return {
    deckId: `${PRECON_PREFIX}${file}`,
    name: text(data.name, 80) || "Precon",
    format: "commander",
    commanders: commanders.map(entry => ({ ...entry, count: 1 })),
    main: [...main.values()],
    sideboard: [],
    mainCount,
    sideboardCount: 0,
    totalCards: 100
  };
}

/** Holt ein Precon. Liefert `{ ok, snapshot }` oder `{ ok: false, error }`. */
export async function fetchPrecon(file, { fetchImpl = fetch, base = MTGJSON, timeoutMs = 8000 } = {}) {
  try {
    const response = await fetchImpl(`${base}/decks/${encodeURIComponent(file)}.json`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) return { ok: false, error: "Das fertige Deck wurde nicht gefunden. Bitte wähle ein anderes." };
    const snapshot = preconSnapshot(await response.json(), file);
    return snapshot ? { ok: true, snapshot } : { ok: false, error: "Dieses fertige Deck ist kein vollständiges Commander-Deck. Bitte wähle ein anderes." };
  } catch {
    return { ok: false, error: "Die fertigen Decks sind gerade nicht erreichbar. Bitte später erneut versuchen oder ein eigenes Deck für den Bot wählen." };
  }
}
