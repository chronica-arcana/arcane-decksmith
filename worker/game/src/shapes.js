/**
 * Abgeleitete Karten: Permanents, deren Typ, Farbe, Grundwerte oder Fähigkeiten andere Karten verändern
 * („Enchanted creature loses all abilities and is a 1/1 Frog“, „Lands you control are 2/2 creatures“ …).
 *
 * `deriveDef` legt die Veränderungen als neue Kartendefinition an. Danach gelten alle Regeln der Engine ohne
 * Sonderfälle: Auslöser, aktivierte Fähigkeiten, Mana, Kampf und Anzeige lesen dieselbe Definition.
 */
const LAND_COLORS = { plains: "W", island: "U", swamp: "B", mountain: "R", forest: "G" };
const CARD_WORDS = { artifact: "Artifact", creature: "Creature", enchantment: "Enchantment", land: "Land", planeswalker: "Planeswalker" };
const SUPERTYPES = /^(?:Legendary|Basic|Snow|World|Token)$/;
const cap = word => word.charAt(0).toUpperCase() + word.slice(1);
const EMPTY_RULES = { spell: null, triggers: [], activated: [], notes: [], statics: [] };

/** Vorhandene Manafähigkeit als Regel, damit weitere daneben stehen können. */
const ownMana = def => (def.rules?.manaAbilities?.length ? def.rules.manaAbilities : def.mana?.length ? [{ alts: [def.mana] }] : []);

/**
 * @param {object} base Definition ohne Veränderungen
 * @param {{shape?: object, lend?: object}[]} layers in der Reihenfolge ihres Entstehens
 */
export function deriveDef(base, layers) {
  let def = { ...base, types: { ...base.types } };
  // Regel 305.7: Wird ein Land zu einem Grundlandtyp (ohne „in addition“), verliert es seine Fähigkeiten
  const landOnly = shape => !shape.keep && !shape.types && shape.subtypes?.length > 0 && shape.subtypes.every(word => LAND_COLORS[word]);
  if (layers.some(({ shape }) => shape && (shape.loseAll || landOnly(shape)))) def = { ...def, keywords: [], rules: { ...EMPTY_RULES }, mana: null };
  for (const { shape } of layers) {
    if (!shape) continue;
    let [front, back = ""] = String(def.typeLine ?? "").split("—").map(part => part.trim());
    let words = front.split(/\s+/).filter(Boolean);
    let subs = back.split(/\s+/).filter(Boolean);
    if (shape.types) {
      const kept = shape.keep ? words : words.filter(word => SUPERTYPES.test(word));
      words = [...kept, ...shape.types.map(type => CARD_WORDS[type]).filter(word => !kept.includes(word))];
      if (!shape.keep) subs = [];
      for (const type of Object.keys(CARD_WORDS)) def.types[type] = shape.types.includes(type) || (Boolean(shape.keep) && Boolean(def.types[type]));
      if (!def.types.land) def.types.basicLand = false;
    }
    if (shape.subtypes) {
      const fresh = shape.subtypes.map(cap);
      if (!shape.keep && !shape.types) subs = [];
      subs = [...subs, ...fresh.filter(word => !subs.includes(word))];
      const colors = def.types.land ? shape.subtypes.map(word => LAND_COLORS[word]).filter(Boolean) : [];
      if (colors.length) def = { ...def, rules: { ...def.rules, manaAbilities: [...ownMana(def), ...colors.map(color => ({ alts: [[[color]]] }))] } };
    }
    if (shape.legendary && !words.includes("Legendary")) [words, def.types.legendary] = [["Legendary", ...words], true];
    for (const type of shape.notTypes ?? []) {
      words = words.filter(word => word.toLowerCase() !== type);
      def.types[type] = false;
    }
    if (shape.allTypes) def = { ...def, rules: { ...def.rules, changeling: true } };
    if (shape.name) def.name = shape.name;
    if (shape.colorless) def.paint = [];
    else if (shape.colors) def.paint = shape.keepColors ? [...new Set([...(def.paint ?? String(def.manaCost ?? "").match(/[WUBRG]/g) ?? []), ...shape.colors])] : shape.colors;
    if (shape.p !== undefined) {
      def = { ...def, power: shape.p, toughness: shape.th, powerText: String(shape.p), toughnessText: String(shape.th) };
      if (def.rules?.dynamicPT) def.rules = { ...def.rules, dynamicPT: undefined };
    }
    if (shape.thOnly !== undefined) def = { ...def, toughness: shape.thOnly, toughnessText: String(shape.thOnly) };
    def.typeLine = `${words.join(" ")}${subs.length ? ` — ${subs.join(" ")}` : ""}`;
  }
  for (const { lend } of layers) {
    if (!lend) continue;
    const rules = def.rules ?? EMPTY_RULES;
    const activated = [...(rules.activated ?? [])];
    for (const ability of lend.activated ?? []) activated.push({ ...ability, index: activated.length });
    if (lend.plus && def.power !== null) def = { ...def, power: def.power + lend.plus[0], toughness: def.toughness + lend.plus[1] };
    if (lend.keywords?.length) def = { ...def, keywords: [...(def.keywords ?? []), ...lend.keywords] };
    def = {
      ...def,
      rules: {
        ...rules,
        triggers: [...(rules.triggers ?? []), ...(lend.triggers ?? [])],
        activated,
        ...(lend.manaAbilities ? { manaAbilities: [...ownMana(def), ...lend.manaAbilities] } : {}),
        ...(lend.ward ? { ward: `${rules.ward ?? ""}${lend.ward}` } : {}),
        ...(lend.wardLife ? { wardLife: (rules.wardLife ?? 0) + lend.wardLife } : {}),
        ...(lend.toxic ? { toxic: (rules.toxic ?? 0) + lend.toxic } : {})
      }
    };
  }
  return def;
}

/** Regeln einer verdeckten Karte: 2/2 ohne Namen; ihr Besitzer darf sie für die Morph-Kosten (bzw. als Kreatur für ihre Manakosten) aufdecken. */
function downDef(base, kind) {
  const morph = base.rules?.morph;
  const ways = [
    ...(morph ? [{ mana: morph.mana, extra: morph.extra, mega: morph.mega }] : []),
    ...(kind !== "down" && base.types?.creature && base.manaCost ? [{ mana: base.manaCost }] : [])
  ];
  const activated = ways.map((way, index) => ({
    index, text: "Aufdecken", special: true, sorcery: false, specs: [], unparsed: [],
    cost: { mana: way.mana, tap: false, sacrifice: false, ...(way.extra ? { extra: way.extra } : {}) },
    effects: [{ type: "turnUp", ...(way.mega ? { mega: true } : {}) }], summary: `Aufdecken (${base.name})`
  }));
  return {
    name: "Verdeckte Kreatur", typeLine: "Creature", manaCost: "", manaValue: 0, imageUri: null, keywords: [], mana: null, paint: [],
    types: { creature: true }, power: 2, toughness: 2, powerText: "2", toughnessText: "2", loyalty: null, masked: true,
    rules: { ...EMPTY_RULES, activated, ...(kind === "cloak" || (kind === "down" && morph?.ward) ? { ward: "{2}" } : {}) }
  };
}
const pips = cost => (String(cost).match(/\{[^}]+\}/g) ?? []).reduce((sum, symbol) => sum + (Number(symbol.slice(1, -1)) || (/^\{(?:\d+|X)\}$/.test(symbol) ? 0 : 1)), 0);
const masks = new WeakMap();
/** Gestalt einer Karte auf dem Stapel und im Spiel: verdeckt ("down", "manifest", "cloak"), Prototyp ("proto") oder Aura ("bestow"). */
export function maskDef(base, kind) {
  if (!masks.has(base)) masks.set(base, {});
  const known = masks.get(base);
  if (known[kind]) return known[kind];
  let def;
  if (kind === "proto") {
    const { mana, p, th } = base.rules.proto;
    def = { ...base, manaCost: mana, manaValue: pips(mana), power: p, toughness: th, powerText: String(p), toughnessText: String(th) };
  } else if (kind === "bestow") {
    def = { ...base, types: { ...base.types, creature: false }, typeLine: `${/Legendary/.test(base.typeLine) ? "Legendary " : ""}Enchantment — Aura`, rules: { ...base.rules, aura: true, spell: { effects: [], specs: [{ kind: "creature" }], unparsed: [] } } };
  } else if (kind === "gear") {
    def = { ...base, types: { ...base.types, creature: false }, typeLine: String(base.typeLine).replace(/ Creature —.*$/, " — Equipment") };
  } else def = downDef(base, kind);
  return (known[kind] = def);
}
