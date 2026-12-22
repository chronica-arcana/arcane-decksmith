/**
 * Weitere Bedingungen („as long as …“, „if …“, „only if …“) neben den Grundformen in quantity.js.
 *
 * `broadCondition` übersetzt den Satzteil, `factHolds` wertet ihn aus. Unbekanntes ergibt `null` – der Satz bleibt
 * dann unverstanden. Ereignisse des Zugs („a creature died under your control this turn“) stehen im Zugprotokoll,
 * das die Engine mit `noteTurn` führt.
 */
const COUNT = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20 };
const countOf = word => (/^\d+$/.test(word) ? Number(word) : COUNT[word] ?? null);
const fact = (name, extra = {}) => ({ kind: "fact", fact: name, ...extra });
const HOW_MANY = "(\\w+) or (more|fewer|less)";
const atLeast = (q, n) => ({ kind: "quantityAtLeast", n, q });

/** „N or more“ / „N or fewer“ als Vergleich mit einer Menge. */
const compare = (q, word, side) => {
  const n = countOf(word);
  if (n === null) return null;
  return side === "more" ? atLeast(q, n) : { kind: "fact", fact: "atMost", n, q };
};

/** @returns {object|null} Bedingung für `evalCondition` */
export function broadCondition(text, { parseCondition, parseQuantity, parseSpec, singular }) {
  const t = text.trim().toLowerCase().replace(/^and (?:only )?if /, "");
  let m;
  const spec = phrase => parseSpec(`target ${singular(phrase)}`);

  if (/^(?:~'s|this spell's|its) additional cost was paid$/.test(t) || /^an? [a-z]+ was beheld$/.test(t)) return { kind: "kicked" };
  // Zugprotokoll
  if (/^a creature died this turn$/.test(t)) return atLeast({ kind: "diedThisTurn" }, 1);
  if ((m = t.match(/^(\w+) or more creatures died this turn$/))) return compare({ kind: "diedThisTurn" }, m[1], "more");
  if (/^a creature died under your control this turn$/.test(t)) return fact("turnLog", { key: "creatureDied", n: 1 });
  if (/^(?:a permanent (?:you controlled )?left the battlefield(?: under your control)? this turn)$/.test(t)) return fact("turnLog", { key: "left", n: 1, any: !/you/.test(t) });
  if ((m = t.match(/^(an?|\w+ or more) (artifact|creature|land|enchantment|planeswalker|permanent|nonland permanent)s?(?: that)? entered(?: the battlefield)? under your control this turn$/)) || (m = t.match(/^you had (an?|\w+ or more) (artifact|creature|land|enchantment|planeswalker)s? enter(?: the battlefield)? under your control this turn$/))) {
    const n = countOf(m[1].split(" ")[0]);
    return n ? fact("turnLog", { key: `entered:${m[2]}`, n }) : null;
  }
  if (/^you descended this turn$/.test(t)) return fact("turnLog", { key: "descended", n: 1 });
  if (/^you(?:'ve)? committed a crime this turn$/.test(t)) return fact("crime");
  if (/^you(?:'ve)? (?:sacrificed|sacrifice) a permanent this turn$/.test(t)) return fact("turnLog", { key: "sacrificed", n: 1 });
  if (/^you(?:'ve)? discarded a card this turn$/.test(t)) return fact("turnLog", { key: "discarded", n: 1 });
  if ((m = t.match(/^you(?:'ve)? drawn (\w+) or more cards this turn$/))) return compare({ kind: "drawnThisTurn" }, m[1], "more");
  if ((m = t.match(/^you(?:'ve)? cast (?:another|an?) (?:([a-z ]+?) )?spell this turn$/))) {
    const other = /cast another/.test(t);
    const kinds = m[1] ? m[1].split(/ or (?:an? )?/) : [];
    if (!kinds.every(kind => ["creature", "noncreature", "instant", "sorcery", "artifact", "enchantment"].includes(kind))) return null;
    return fact("castKinds", { kinds, ...(other ? { other: true } : {}) });
  }
  if (/^you haven't cast a spell from your hand this turn$/.test(t)) return null;
  if ((m = t.match(/^this is the (first|second|third|fourth) time this ability has resolved this turn$/))) return fact("resolved", { n: { first: 1, second: 2, third: 3, fourth: 4 }[m[1]] });

  // Ausgegebenes Mana und X
  if ((m = t.match(/^((?:\{[wubrgc]\})+) (?:was|were) spent to cast (~|it|that spell)$/))) return fact("spent", { of: m[2] === "that spell" ? "subject" : "self", colors: m[1].toUpperCase().match(/[WUBRGC]/g) });
  if ((m = t.match(/^(?:at least )?(\w+)( or more)? (?:(white|blue|black|red|green|colorless) )?mana (?:was|were) spent to cast (~|it|that spell)$/)) && (m[1] === "no" || (countOf(m[1]) && (m[2] || /^at least/.test(t))))) {
    const n = m[1] === "no" ? 0 : countOf(m[1]);
    const color = { white: "W", blue: "U", black: "B", red: "R", green: "G", colorless: "C" }[m[3]];
    return fact("spent", { of: m[4] === "that spell" ? "subject" : m[4] === "it" ? "subjectOrSelf" : "self", ...(color ? { colors: Array(n).fill(color) } : { n }) });
  }
  if ((m = t.match(/^x is (\w+) or (more|less|greater)$/)) && countOf(m[1])) return fact("x", { n: countOf(m[1]), less: m[2] === "less" });
  if (/^~ attacks the most life$/.test(t)) return fact("attacksMostLife");
  if (/^an opponent lost life this turn$/.test(t)) return fact("oppLostLife");
  if (/^you attacked this turn$/.test(t)) return fact("attacked");
  if ((m = t.match(/^an opponent controls (\w+) or more (.+)$/)) && countOf(m[1])) {
    const what = spec(m[2]);
    return what && !what.ctrl && !what.optional ? fact("oppControls", { n: countOf(m[1]), spec: what }) : null;
  }
  if ((m = t.match(/^you(?:'ve)? sacrificed an? (artifact|creature|food|clue|treasure|land|enchantment|blood) this turn$/))) return fact("turnLog", { key: `sacrificed:${m[1]}`, n: 1 });
  if ((m = t.match(/^(a|\w+ or more) cards? left your graveyard this turn$/))) return fact("turnLog", { key: "leftGy", n: countOf(m[1].split(" ")[0]) });
  // Eigene Zonen
  if ((m = t.match(/^you have (?:exactly )?(\w+) cards in (?:your )?hand$/)) && countOf(m[1])) return { kind: "allOf", conds: ["more", "less"].map(side => compare({ kind: "zone", zone: "hand" }, m[1], side)) };
  if ((m = t.match(new RegExp(`^you have ${HOW_MANY} cards in (?:your )?hand$`)))) return compare({ kind: "zone", zone: "hand" }, m[1], m[2]);
  if ((m = t.match(/^there (?:are|is) (\w+) or more (.+?) cards in your graveyard$/)) || (m = t.match(/^there's (an?) (.+?) card in your graveyard$/)) || (m = t.match(/^there is (an?) (.+?) card in your graveyard$/))) {
    const n = countOf(m[1]);
    const words = m[2].replace(/ and\/or | and /g, " or ").split(" or ");
    const known = words.every(word => /^[a-z]+$/.test(word) && !["more", "other", "nonland", "historic", "colorless", "multicolored"].includes(word));
    return n && known ? fact("graveyardOf", { n, words }) : null;
  }
  if ((m = t.match(/^there are (\w+) or more (?:different )?mana values among cards in your graveyard$/)) && countOf(m[1])) return fact("graveyardMvs", { n: countOf(m[1]) });
  if (/^your library has no cards in it$/.test(t)) return fact("emptyLibrary");
  if (/^you have the city's blessing$/.test(t)) return fact("blessing");
  if (/^you're not the monarch$/.test(t)) return fact("notMonarch");
  if (/^you have an? (?:~|commander) on the battlefield$/.test(t)) return { kind: "commander" };

  // Vergleiche mit anderen Spielern
  if (/^you have more cards in hand than each opponent$/.test(t)) return fact("versus", { stat: "hand", mode: "mostOfAll" });
  if (/^you have more life than (each|an) opponent$/.test(t)) return fact("versus", { stat: "life", mode: /each/.test(t) ? "mostOfAll" : "someLess" });
  if ((m = t.match(/^an opponent (?:has|controls) more (life|cards in hand|creatures|lands) than you$/))) return fact("versus", { stat: { life: "life", "cards in hand": "hand", creatures: "creature", lands: "land" }[m[1]], mode: "someMore" });
  if ((m = t.match(/^an opponent has (\w+) or more poison counters$/)) && countOf(m[1])) return fact("oppPoison", { n: countOf(m[1]) });
  if ((m = t.match(/^you have at least (\d+) life more than your starting life total$/))) return fact("lifeOverStart", { n: Number(m[1]) });
  if ((m = t.match(/^your life total is (?:greater than|greater than or equal to) your starting life total$/))) return fact("lifeOverStart", { n: /equal/.test(t) ? 0 : 1 });
  if ((m = t.match(/^your life total is (?:less than|less than or equal to) half your starting life total$/))) return fact("lifeHalf", { orEqual: /equal/.test(t) });

  // Die Karte selbst
  if (/^you control ~$/.test(t) || /^~ is on the battlefield$/.test(t) || /^~ remains on the battlefield$/.test(t)) return fact("selfHere", { mine: /you control/.test(t) });
  if ((m = t.match(/^~ is (equipped|enchanted|monstrous|renowned|your commander|blocked|blocking|tapped|untapped|an enchantment|a creature|an artifact)$/))) return m[1] === "untapped" ? fact("selfIs", { what: "tapped", not: true }) : fact("selfIs", { what: m[1].replace(/^an? /, "") });
  if ((m = t.match(/^~ isn't (an enchantment|a creature|an artifact)$/))) return fact("selfIs", { what: m[1].replace(/^an? /, ""), not: true });
  if (/^~ entered(?: the battlefield)? this turn$/.test(t)) return fact("selfEntered");
  if (/^~ (?:didn't enter|came under your control before)(?: the battlefield)? this turn$/.test(t)) return fact("selfEntered", { not: true });
  if (/^(?:~|it) was cast from (?:a|your) graveyard$/.test(t)) return fact("castFromGy");
  if ((m = t.match(/^(?:~|there) (?:has|are) (?:(no|\w+ or more|an?) )([a-z]+|[+-]\d+\/[+-]\d+) counters?(?: on (?:it|~))?$/)) && (/^~ has/.test(t) || / on ~$/.test(t))) {
    const n = m[1] === "no" ? 0 : countOf(m[1].split(" ")[0]);
    if (n === null || ["more", "fewer"].includes(m[2])) return null;
    return fact("selfCounter", { counter: m[2], n, ...(n === 0 ? { none: true } : {}) });
  }
  if ((m = t.match(/^~ has (\w+) or more counters on it$/)) && countOf(m[1])) return fact("selfCounter", { counter: "any", n: countOf(m[1]) });
  if (/^~ has a counter on it$/.test(t)) return fact("selfCounter", { counter: "any", n: 1 });

  // Bleibende Karten
  if (/^you control the creature with the greatest power or tied for the greatest power$/.test(t)) return fact("biggest");
  if (/^no creatures are on the battlefield$/.test(t)) return { kind: "fact", fact: "atMost", n: 0, q: { kind: "count", spec: { kind: "creature" }, who: "all" } };
  if (/^you control an artifact and an enchantment$/.test(t)) return { kind: "allOf", conds: ["artifact", "enchantment"].map(kind => ({ kind: "controls", n: 1, spec: { kind } })) };
  if ((m = t.match(/^you control (?:another (.+)|(\w+) or more other (.+))$/))) {
    const what = spec(m[1] ?? m[3]);
    const n = m[1] ? 1 : countOf(m[2]);
    return what && n && !what.optional ? { kind: "controls", n, spec: what, other: true } : null;
  }
  if ((m = t.match(/^creatures you control have total toughness (\d+) or greater$/))) return fact("totalToughness", { n: Number(m[1]) });
  if ((m = t.match(/^(?:equipped|enchanted) (?:creature|permanent) is (?:an? )?(.+)$/))) {
    const what = spec(/^(?:creature|artifact|land|enchantment|permanent|legendary|white|blue|black|red|green|equipment|vehicle)$/.test(m[1]) || !/ /.test(m[1]) ? (/^(?:legendary|white|blue|black|red|green)$/.test(m[1]) ? `${m[1]} permanent` : m[1]) : m[1]);
    return what && !what.ctrl ? fact("hostIs", { spec: what }) : null;
  }
  // „the number of X is N or greater“ und „X is N or more“ über die Mengen
  if ((m = t.match(/^(the number of .+?|your devotion to .+?|your life total) is (\w+) or (greater|more|less|fewer)$/))) {
    const q = parseQuantity(m[1], parseSpec);
    return q ? compare(q, m[2], /greater|more/.test(m[3]) ? "more" : "less") : null;
  }

  // Verknüpfungen zuletzt: beide Teile müssen für sich verständlich sein
  for (const [word, kind] of [[" and ", "allOf"], [" or if ", "anyOf"], [" or ", "anyOf"]]) {
    for (let at = t.indexOf(word); at !== -1; at = t.indexOf(word, at + 1)) {
      const [left, right] = [t.slice(0, at), t.slice(at + word.length)];
      if (!/^(?:you|~|there|an? |it's|if |your|creatures|no )/.test(right)) continue;
      const conds = [left, right.replace(/^if /, "")].map(part => parseCondition(part, parseSpec));
      if (conds.every(Boolean)) return { kind, conds };
    }
  }
  return null;
}

/**
 * Wertet eine Bedingung aus `broadCondition` aus. `k` liefert die Werkzeuge der Engine.
 * @returns {boolean}
 */
export function factHolds(game, ctx, cond, k) {
  const me = game.players[ctx.controller];
  const source = ctx.source ? game.cards[ctx.source] : null;
  const here = Boolean(source) && k.onBattlefield(game, source.id);
  const others = k.alive(game).filter(id => id !== ctx.controller).map(id => game.players[id]);
  const log = uid => (game.turnLog?.turn === game.turn.number ? game.turnLog[uid] ?? {} : {});
  const statOf = (player, stat) => stat === "life" ? player.life : stat === "hand" ? player.hand.length : player.battlefield.filter(id => k.defOf(game, game.cards[id]).types[stat]).length;
  switch (cond.fact) {
    case "turnLog": return (cond.any ? game.seats.reduce((sum, id) => sum + (log(id)[cond.key] ?? 0), 0) : log(ctx.controller)[cond.key] ?? 0) >= cond.n;
    case "oppTurn": return game.turn.active !== ctx.controller;
    case "oppLostLife": return k.alive(game).some(id => id !== ctx.controller && k.lifeLost(game, id) > 0);
    case "attacked": return Boolean(log(ctx.controller).attacked);
    case "oppControls": return others.some(player => player.battlefield.filter(id => k.fitsSpec(game, id, cond.spec, ctx.controller, source)).length >= cond.n);
    case "atMost": return k.evalQuantity(game, ctx, cond.q) <= cond.n;
    case "crime": return me.crimeTurn === game.turn.number;
    case "castKinds": {
      if (me.castDefs?.turn !== game.turn.number) return false;
      const defs = me.castDefs.ids.filter(id => game.cards[id] && !(cond.other && id === ctx.source)).map(id => k.defOf(game, game.cards[id]));
      return defs.some(def => cond.kinds.length === 0 || cond.kinds.some(kind => (kind === "noncreature" ? !def.types.creature : def.types[kind])));
    }
    case "resolved": return (ctx.timesResolved ?? 1) === cond.n;
    case "graveyardOf": return me.graveyard.filter(id => { const def = k.defOf(game, game.cards[id]); return cond.words.some(word => (word === "permanent" ? !def.types.instant && !def.types.sorcery : def.types[word] ?? k.hasSubtype(def, word))); }).length >= cond.n;
    case "graveyardMvs": return new Set(me.graveyard.map(id => k.defOf(game, game.cards[id]).manaValue ?? 0)).size >= cond.n;
    case "emptyLibrary": return me.library.length === 0;
    case "blessing": return Boolean(me.blessing);
    case "notMonarch": return game.monarch !== ctx.controller;
    case "versus": {
      const mine = statOf(me, cond.stat);
      if (cond.mode === "mostOfAll") return others.every(player => mine > statOf(player, cond.stat));
      return others.some(player => (cond.mode === "someMore" ? statOf(player, cond.stat) > mine : statOf(player, cond.stat) < mine));
    }
    case "oppPoison": return others.some(player => (player.poison ?? 0) >= cond.n);
    case "lifeOverStart": return me.life >= (game.startLife ?? 20) + cond.n;
    case "lifeHalf": return cond.orEqual ? me.life * 2 <= (game.startLife ?? 20) : me.life * 2 < (game.startLife ?? 20);
    case "selfHere": return here && (!cond.mine || source.owner === ctx.controller);
    case "selfEntered": return here && k.enteredThisTurn(game, source) !== Boolean(cond.not);
    case "castFromGy": return source?.castZone === "graveyard" || Boolean(ctx.flashback);
    case "x": return cond.less ? (ctx.x ?? 0) <= cond.n : (ctx.x ?? source?.enterX ?? 0) >= cond.n;
    case "spent": {
      const spell = ctx.subjectCard ? game.stack.find(item => item.cardId === ctx.subjectCard && !item.copy) : null;
      const other = cond.of === "subject" || (cond.of === "subjectOrSelf" && ctx.subjectCard);
      const spent = other ? spell?.spentMana ?? game.cards[ctx.subjectCard]?.spentMana ?? [] : ctx.castInfo?.spentMana ?? source?.spentMana ?? [];
      return cond.colors ? k.couldSpend(spent, cond.colors) : cond.n === 0 ? spent.length === 0 : spent.length >= cond.n;
    }
    case "attacksMostLife": {
      const entry = game.combat?.attackers.find(attacker => attacker.id === ctx.source);
      return Boolean(entry && game.players[entry.target]) && k.alive(game).every(id => game.players[id].life <= game.players[entry.target].life);
    }
    case "selfIs": {
      if (!here) return false;
      const def = k.defOf(game, source);
      const gear = type => Object.values(game.cards).some(other => other.attachedTo === source.id && k.onBattlefield(game, other.id) && k.hasSubtype(k.defOf(game, other), type));
      const value = cond.what === "equipped" ? gear("equipment")
        : cond.what === "enchanted" ? gear("aura")
        : cond.what === "your commander" ? Boolean(source.cmd)
        : cond.what === "blocked" ? Boolean(game.combat?.blocks?.some(block => block.attacker === source.id))
        : cond.what === "blocking" ? Boolean(game.combat?.blocks?.some(block => block.blocker === source.id))
        : cond.what === "tapped" ? Boolean(source.tapped)
        : ["monstrous", "renowned"].includes(cond.what) ? Boolean(source[cond.what])
        : Boolean(def.types[cond.what]);
      return value !== Boolean(cond.not);
    }
    case "selfCounter": {
      const kinds = (here ? source.counters : source?.lastCounters) ?? {};
      const n = cond.counter === "any" ? Object.values(kinds).reduce((sum, value) => sum + value, 0) : kinds[cond.counter] ?? 0;
      return cond.none ? n === 0 : n >= cond.n;
    }
    case "biggest": {
      const powers = game.seats.flatMap(id => game.players[id].battlefield.map(card => game.cards[card])).filter(card => k.defOf(game, card).types.creature).map(card => [card.owner, k.powerOf(game, card)]);
      const top = Math.max(...powers.map(([, power]) => power));
      return powers.some(([owner, power]) => owner === ctx.controller && power === top);
    }
    case "totalToughness": return me.battlefield.map(id => game.cards[id]).filter(card => k.defOf(game, card).types.creature).reduce((sum, card) => sum + k.toughnessOf(game, card), 0) >= cond.n;
    case "hostIs": {
      const host = source?.attachedTo ? game.cards[source.attachedTo] : null;
      return Boolean(host) && k.fitsSpec(game, host.id, cond.spec, ctx.controller, source);
    }
    default: return false;
  }
}
