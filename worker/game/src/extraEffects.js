/** Wirkungen zu extraText.js; `undefined`, wenn nicht zuständig. */
const ROLES = {
  monster: ["Monster Role", "Enchanted creature gets +1/+1 and has trample."],
  cursed: ["Cursed Role", "Enchanted creature has base power and toughness 1/1."],
  royal: ["Royal Role", "Enchanted creature gets +1/+1 and has ward {1}."],
  sorcerer: ["Sorcerer Role", "Enchanted creature gets +1/+1 and has \"Whenever this creature attacks, scry 1.\""],
  wicked: ["Wicked Role", "Enchanted creature gets +1/+1.\nWhen this Aura is put into a graveyard from the battlefield, each opponent loses 1 life."],
  virtuous: ["Virtuous Role", "Enchanted creature gets +1/+1 for each enchantment you control."],
  "young hero": ["Young Hero Role", "Enchanted creature has \"Whenever this creature attacks, if its toughness is 3 or less, put a +1/+1 counter on it.\""]
};
export const ROLE_TEXTS = ROLES;

export function runExtra(game, effect, ctx, rest, k) {
  const source = ctx.source ? game.cards[ctx.source] : null;
  const card = effect.t === undefined ? source : game.cards[ctx.targets?.[effect.t]];
  const player = game.players[ctx.controller];
  switch (effect.type) {
    case "dropCounters": {
      if (!card || !k.onBattlefield(game, card.id)) return false;
      for (const kind of effect.counter ? [effect.counter] : Object.keys(card.counters)) delete card.counters[kind];
      k.addLog(game, `${k.nameOf(game, card.id)} verliert ${effect.counter ? `alle ${effect.counter}-Marker` : "alle Marker"}.`);
      return false;
    }
    case "times":
      return k.runEffects(game, effect.effects.map(inner => {
        const n = k.evalQuantity(game, ctx, effect.q);
        const key = inner.n !== undefined ? "n" : "delta";
        return { ...inner, [key]: inner[key] * n };
      }).filter(inner => (inner.n ?? inner.delta) !== 0), ctx);
    case "untapPick": {
      const options = player.battlefield.filter(id => game.cards[id].tapped && (effect.what === "permanent" || k.defOf(game, game.cards[id]).types[effect.what]));
      if (options.length === 0) return false;
      if (options.length <= effect.n && effect.what === "land") {
        for (const id of options) game.cards[id].tapped = false;
        k.addLog(game, `${player.name} enttappt: ${options.map(id => k.nameOf(game, id)).join(", ")}.`);
        return false;
      }
      return k.openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${ctx.sourceName ?? "Effekt"}: Wähle bis zu ${effect.n} zum Enttappen.`, options, min: 0, max: Math.min(effect.n, options.length), queue: rest, ctx, step: { type: "mechanic", what: "untapPick" } });
    }
    case "gyAll": {
      const hits = player.graveyard.filter(id => {
        const def = k.defOf(game, game.cards[id]);
        return (effect.what === "permanent" ? !def.types.instant && !def.types.sorcery : def.types[effect.what]) && (def[effect.stat] ?? 0) <= effect.max;
      });
      player.graveyard = player.graveyard.filter(id => !hits.includes(id));
      for (const id of hits) {
        if (effect.to === "hand") player.hand.push(id);
        else k.enterFor(game, game.cards[id], ctx.controller);
      }
      k.addLog(game, `${player.name} holt zurück: ${hits.map(id => k.nameOf(game, id)).join(", ") || "nichts"}.`);
      return false;
    }
    case "role": {
      if (!card || !k.onBattlefield(game, card.id)) return false;
      const [name, oracleText] = ROLES[effect.role];
      const id = k.createToken(game, ctx.controller, { name, power: null, toughness: null, typeLine: "Token Enchantment — Aura Role", oracleText });
      if (!id) return false;
      const token = game.cards[id];
      game.xdefs[token.def].types.enchantment = true;
      token.attachedTo = card.id;
      k.refreshShapes(game);
      // Je Spieler bleibt nur die neueste Rolle an einer Kreatur
      for (const other of Object.values(game.cards)) {
        if (other.id !== id && other.attachedTo === card.id && other.owner === ctx.controller && k.onBattlefield(game, other.id) && /\bRole\b/.test(k.defOf(game, other).typeLine ?? "")) k.leaveTo(game, other, "graveyard");
      }
      k.addLog(game, `${name} hängt an ${k.nameOf(game, card.id)}.`);
      return false;
    }
    default: return undefined;
  }
}

export function extraHolds(game, ctx, cond, k) {
  if (cond.kind === "selfKeyword") return Boolean(game.cards[ctx.source] && k.hasKeyword(game, game.cards[ctx.source], cond.word));
  if (cond.kind === "allLifeAtMost") return game.seats.every(id => game.players[id].eliminated || game.players[id].life <= cond.n);
  if (cond.kind !== "handAtMost") return undefined;
  return game.seats.some(id => !game.players[id].eliminated && !(cond.who === "opp" && id === ctx.controller) && game.players[id].hand.length <= cond.n);
}
