/**
 * Einfache Manafähigkeiten („{T}: Add …“) vollständig lesen: mehrere Zeilen je Karte, Mengen, Nebenwirkungen, Beschränkungen.
 *
 * Ergebnis je Zeile: { alts: string[][][] | scale, damage, freeze, gain, spend, cond }
 * – `alts`: Alternativen; jede ist eine Liste von Mana-Einheiten, jede Einheit die Liste ihrer möglichen Farben
 * – `scale`: Menge, die erst im Spiel feststeht ({ q, opts, same })
 * Unverstandene Zusätze ergeben `null`: Die Karte gilt dann nicht als automatisiert.
 */
const ALL = ["W", "U", "B", "R", "G"];
const NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10 };
const symbolsOf = text => [...text.matchAll(/\{([WUBRGC])\}/g)].map(match => match[1]);
const SYMBOLS = "(?:\\{[WUBRGC]\\})+";

function parseAmount(text, helpers) {
  const special = { "one mana of the chosen color": "chosen", "one mana of any color in your commander's color identity": "identity", "one mana of any color that a land an opponent controls could produce": "oppLands", "one mana of any type that a land you control could produce": "myLands", "one mana of any color among legendary creatures and planeswalkers you control": "legendCreatures", "one mana of any color among legendary permanents you control": "legendPermanents" };
  if (special[text]) return { alts: [[[special[text]]]] };
  if (text === "one mana of any color") return { alts: [[ALL]] };
  let m;
  if ((m = text.match(/^(\w+) mana of any one color$/)) && NUMBERS[m[1]]) return { alts: ALL.map(color => Array(NUMBERS[m[1]]).fill([color])) };
  if ((m = text.match(/^(\w+) mana in any combination of (colors|\{[WUBRGC]\}(?:,? (?:and\/or )?\{[WUBRGC]\})*)$/)) && NUMBERS[m[1]]) return { alts: [Array(NUMBERS[m[1]]).fill(m[2] === "colors" ? ALL : symbolsOf(m[2]))] };
  if ((m = text.match(/^x mana (of any one color|in any combination of colors), where x is (.+)$/))) {
    const q = helpers.quantity(m[2]);
    return q ? { scale: { q, opts: ALL, same: m[1] === "of any one color" } } : null;
  }
  if ((m = text.match(/^\{([WUBRGC])\} for each (.+)$/))) {
    const q = helpers.forEach(m[2]);
    return q ? { scale: { q, opts: [m[1]] } } : null;
  }
  if ((m = text.match(/^an amount of \{([WUBRGC])\} equal to (.+)$/))) {
    const q = helpers.quantity(m[2]);
    return q ? { scale: { q, opts: [m[1]] } } : null;
  }
  const parts = text.split(/, or |, | or /);
  const alts = [];
  for (const part of parts) {
    if (new RegExp(`^${SYMBOLS}$`).test(part)) alts.push(symbolsOf(part).map(color => [color]));
    else if (special[part]) alts.push([[special[part]]]);
    else return null;
  }
  return alts.length > 0 ? { alts } : null;
}

/** „a Dragon spell or an Omen spell“, „instant, sorcery, Demon, and Spirit spells“, „spells from exile“: eine der Möglichkeiten genügt. */
function castWords(text, helpers) {
  if (/^spells$/.test(text)) return {};
  if (/^your commander$/.test(text)) return { commander: true };
  let m;
  if ((m = text.match(/^(?:spells|a spell) from (exile|your graveyard|a graveyard|anywhere other than your hand)$/))) return { from: { exile: "exile", "your graveyard": "graveyard", "a graveyard": "graveyard" }[m[1]] ?? "notHand" };
  if (/^spells with mana value (\d+) or greater or spells with \{x\} in their mana costs$/i.test(text)) return { anyOf: [{ mvMin: Number(text.match(/\d+/)[0]) }, { hasX: true }] };
  const list = text.replace(/ spells?(?= or |$)/g, "").split(/,? and\/or |,? or |,? and |, /).map(word => word.replace(/^an? /, "").trim());
  if (list.length < 2 && !/^(?:legendary|historic|[a-z]+)$/.test(list[0])) return null;
  const filters = list.map(word => helpers.castFilter(`${word} spell`));
  return filters.every(Boolean) ? (filters.length === 1 ? filters[0] : { anyOf: filters }) : null;
}

/** „Spend this mana only to cast creature spells or activate abilities of creatures.“ */
function parseSpend(text, helpers) {
  const spend = {};
  if (/^activate (?:abilities|an ability)$/.test(text)) return { ability: {} };
  // Kosten mit {X}, gleich ob Zauber oder Fähigkeit
  if (/^on costs that contain \{x\}$/i.test(text)) return { cast: { hasX: true }, ability: {}, costX: true };
  const parts = text.split(/,? (?:or|and)(?:\/or)? (?:to )?(?=activate |cast )/);
  for (const part of parts) {
    const cast = part.match(/^cast (.+)$/);
    if (/^activate (?:abilities|an ability)$/.test(part)) {
      spend.ability = {};
      continue;
    }
    const use = part.match(/^activate (?:abilities|an ability) of (.+?)(?: sources?)?( of the chosen type)?$/);
    if (cast) {
      const words = cast[1].replace(/ spells$/, " spell").replace(/^an? /, "");
      if (/^creature spell of the chosen type$/.test(words)) spend.cast = { anyTypes: ["creature"], chosenType: true };
      else spend.cast = castWords(cast[1], helpers) ?? helpers.castFilter(words);
      if (!spend.cast) return null;
    } else if (use) {
      const filter = use[2] ? { anyTypes: ["creature"], chosenType: true } : helpers.castFilter(`${use[1].replace(/^an? /, "").replace(/(?<!s)s$/, "")} spell`);
      if (!filter) return null;
      spend.ability = filter;
    } else return null;
  }
  return spend;
}

/**
 * @param {string} effectText Text hinter „{T}: “
 * @param {{ quantity: Function, forEach: Function, castFilter: Function, condition: Function }} helpers
 */
export function parseManaLine(effectText, helpers) {
  if (/^for each color among permanents you control, add one mana of that color\.?$/i.test(effectText)) return { eachColor: true };
  const [first, ...riders] = effectText.trim().replace(/\.$/, "").split(/\. /);
  const add = first.match(/^add (.+)$/i);
  if (!add) return null;
  const lowered = add[1].toLowerCase().replace(/\{([wubrgc])\}/g, (_, color) => `{${color.toUpperCase()}}`);
  const amount = parseAmount(lowered, helpers);
  if (!amount) return null;
  const out = { ...amount };
  for (const rider of riders) {
    const text = rider.toLowerCase().trim();
    let m;
    if (!text) continue;
    if ((m = text.match(/^~ deals (\d+) damage to you$/))) out.damage = Number(m[1]);
    else if ((m = text.match(/^you gain (\d+) life$/))) out.gain = Number(m[1]);
    else if (text === "~ doesn't untap during your next untap step") out.freeze = true;
    else if (/^when you next cast a creature spell this turn, that creature enters with (an|two|three) additional \+1\/\+1 counters? on it$/.test(text)) continue; // `manaRider`
    else if ((m = text.match(/^spend this mana only (?:to )?((?:cast|activate|on costs) .+)$/))) {
      // „…, and that spell can't be countered“: gilt für den Zauber, der damit bezahlt wird
      const sure = m[1].match(/^(.+?),? and that spell can't be countered$/);
      if (sure) out.rider = { sure: true };
      out.spend = parseSpend(sure ? sure[1] : m[1], helpers);
      if (!out.spend) return null;
    } else if ((m = text.match(/^if you control an urza's (mine|power-plant|tower) and an urza's (mine|power-plant|tower), add ((?:\{c\})+) instead$/))) {
      out.instead = { alts: [Array(m[3].length / 3).fill(["C"])], cond: { kind: "allOf", conds: [m[1], m[2]].map(word => ({ kind: "controls", n: 1, spec: { kind: "land", subtypes: [word] }, other: false })) } };
    } else if ((m = text.match(/^if (.+?), add (.+) instead$/))) {
      // „If you control a creature with power 4 or greater, add {G}{G} instead“: je nach Bedingung gilt die eine oder die andere Menge
      const cond = helpers.condition(m[1]);
      const more = cond ? parseAmount(m[2].replace(/\{([wubrgc])\}/g, (_, color) => `{${color.toUpperCase()}}`), helpers) : null;
      if (!more || out.cond || out.instead) return null;
      out.instead = { ...more, cond };
      out.cond = { kind: "not", cond };
    } else if (text === "when that mana is spent to cast a creature spell that shares a creature type with your commander, scry 1") out.rider = { kinScry: 1 };
    else if ((m = text.match(/^activate only if (.+)$/))) {
      out.cond = helpers.condition(m[1]);
      if (!out.cond) return null;
    } else return null;
  }
  return out;
}
