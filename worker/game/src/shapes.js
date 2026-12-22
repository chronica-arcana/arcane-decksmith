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
    def.typeLine = `${words.join(" ")}${subs.length ? ` — ${subs.join(" ")}` : ""}`;
  }
  for (const { lend } of layers) {
    if (!lend) continue;
    const rules = def.rules ?? EMPTY_RULES;
    const activated = [...(rules.activated ?? [])];
    for (const ability of lend.activated ?? []) activated.push({ ...ability, index: activated.length });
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
