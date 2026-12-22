/**
 * Kartenpaket 5: Wirkung der Schlüsselwort-Mechaniken (Ring, Tempo, Klassen, Erd-/Luftbändigen, Brutkokons, Backup …).
 *
 * gameLogic.js ruft `runMechanic` für unbekannte Effekte, `mechanicStep` für Antworten auf deren Auswahlen sowie
 * `mechHolds`/`mechAmount` für Bedingungen und Mengen. Die Werkzeuge der Engine kommen als `k`, damit es keinen Ringbezug gibt.
 */
import { parseCardText } from "./cardText.js";
import { keywordsOf, manaSourceOf } from "./cardFacts.js";

const FOREVER = 1e9;

// ---------- Karten mit Stufen: Klassen, „Level up“, Max speed ----------
const stageDefs = new WeakMap();
/** Welche Stufe gilt gerade (Nummer in `rules.stages`; -1 = Grundtext)? */
function stageIndex(game, card, rules) {
  if (rules.stageBy === "speed") return (game.players?.[card.owner]?.speed ?? 0) >= 4 ? 0 : -1;
  const level = rules.stageBy === "class" ? card.classLevel ?? 1 : card.counters?.level ?? 0;
  return rules.stages.reduce((found, stage, index) => (level >= stage.min && level <= (stage.max ?? FOREVER) ? index : found), -1);
}
/** Kartendefinition der erreichten Stufe. */
export function stagedDef(game, card, base) {
  const { rules } = base;
  const index = stageIndex(game, card, rules);
  if (!stageDefs.has(base)) stageDefs.set(base, new Map());
  const known = stageDefs.get(base);
  if (!known.has(index)) {
    const stage = index === -1 ? { rules, text: rules.stageText } : rules.stages[index];
    const p = stage.p === undefined ? {} : { power: stage.p, toughness: stage.th, powerText: String(stage.p), toughnessText: String(stage.th) };
    known.set(index, {
      ...base, ...p, stage: index,
      keywords: keywordsOf({ oracleText: stage.text }),
      mana: manaSourceOf({ typeLine: base.typeLine, oracleText: stage.text, produced: [] })?.map(unit => [...unit]) ?? null,
      rules: { ...stage.rules, stages: rules.stages, stageBy: rules.stageBy, stageText: rules.stageText }
    });
  }
  return known.get(index);
}

// ---------- Der Ring ----------
const RING_TEXT = [
  "",
  "Whenever ~ attacks, draw a card, then discard a card.",
  "",
  "Whenever ~ deals combat damage to a player, each opponent loses 3 life."
];
let ringRules = null;
const ringTriggers = level => {
  ringRules ??= RING_TEXT.map(text => (text ? parseCardText({ name: "~", typeLine: "Creature", oracleText: text }).triggers : []));
  const sacrifice = { event: "blockedBy", text: "Der Ring", summary: "Der Blocker wird am Ende des Kampfes geopfert.", specs: [], unparsed: [], effects: [{ type: "sacrificeAfterCombat" }] };
  return [...(level >= 2 ? ringRules[1] : []), ...(level >= 3 ? [sacrifice] : []), ...(level >= 4 ? ringRules[3] : [])];
};
/** Ringträger eines Spielers (nur solange er ihn kontrolliert). */
export function ringBearer(game, userId) {
  const id = game.players[userId]?.ring?.bearer;
  return id && game.cards[id]?.owner === userId && game.players[userId].battlefield.includes(id) ? id : null;
}
function setBearer(game, userId, id, k) {
  const { ring } = game.players[userId];
  for (const card of Object.values(game.cards)) if (card.layers?.some(layer => layer.ring === userId)) card.layers = card.layers.filter(layer => layer.ring !== userId);
  ring.bearer = id;
  if (id) {
    const card = game.cards[id];
    card.layers = [...(card.layers ?? []), { at: k.tick(game), tag: `${k.newId(game, "l")}r${ring.level}`, ring: userId, until: "always", by: userId, shape: { legendary: true, keep: true }, lend: { keywords: ["skulk"], triggers: ringTriggers(ring.level) } }];
    game.shapesUsed = true;
    k.addLog(game, `${k.nameOf(game, id)} ist jetzt Ringträger von ${game.players[userId].name} (Stufe ${ring.level}).`);
  }
  k.refreshShapes(game);
  k.emit(game, "w:ring", { player: userId, card: id ? game.cards[id] : null });
}

/** Paar aus Soulbond: beide im Spiel, gleicher Beherrscher, gegenseitig. */
export function partnerOf(game, card) {
  const other = game.cards[card.pairedWith];
  return other && other.pairedWith === card.id && other.owner === card.owner && [card, other].every(one => game.players[one.owner].battlefield.includes(one.id)) ? other : null;
}

/** Wählt automatisch Friedhofskarten mit genug Gesamtmanawert (so wenige wie möglich). */
export function pickEvidence(game, userId, n, defOf, not) {
  const pool = game.players[userId].graveyard.filter(id => id !== not).map(id => ({ id, mv: defOf(game, game.cards[id]).manaValue ?? 0 })).filter(item => item.mv > 0).sort((a, b) => b.mv - a.mv);
  const picked = [];
  let sum = 0;
  for (const item of pool) {
    if (sum >= n) break;
    // die kleinste Karte, die den Rest allein deckt, sonst die größte
    const last = pool.filter(other => !picked.includes(other.id) && other.mv >= n - sum).at(-1) ?? item;
    picked.push(last.id);
    sum += last.mv;
  }
  return sum >= n ? [...new Set(picked)] : null;
}

const upTo = (effect, game, ctx, k) => Math.max(0, effect.n === "X" ? (effect.xRef ? k.evalQuantity(game, ctx, effect.xRef) : ctx.x ?? 0) : effect.n);

/** Führt einen Effekt aus: `true` = Auswahl offen, `false` = fertig, `undefined` = unbekannt. */
export function runMechanic(game, effect, ctx, rest, k) {
  const controller = game.players[ctx.controller];
  const source = ctx.source ? game.cards[ctx.source] : null;
  const inPlay = card => Boolean(card) && k.onBattlefield(game, card.id);
  const target = effect.t !== undefined ? game.cards[ctx.targets[effect.t]] : effect.subject ? game.cards[ctx.subjectCard] : effect.self ? source : null;
  const name = ctx.sourceName ?? "";
  const ask = (options, prompt, what, more = {}) => k.openChoice(game, { userId: ctx.controller, kind: "cards", prompt, options, min: 1, max: 1, queue: rest, ctx, ...more, step: { type: "mechanic", what, ...more.step } });
  const say = text => k.addLog(game, text);

  switch (effect.type) {
    case "earthbend": {
      if (!inPlay(target)) return false;
      const n = upTo(effect, game, ctx, k);
      target.layers = [...(target.layers ?? []), { at: k.tick(game), tag: k.newId(game, "l"), until: "always", by: ctx.controller, shape: { types: ["creature"], keep: true, p: 0, th: 0 } }];
      target.keepKws = [...(target.keepKws ?? []), "haste"];
      target.earthbent = ctx.controller;
      game.shapesUsed = true;
      k.refreshShapes(game);
      k.putCounters(game, target, "+1/+1", n);
      say(`${k.nameOf(game, target.id)} wird erdgebändigt: 0/0-Kreatur mit Eile und ${n} +1/+1-Marker${n === 1 ? "" : "n"} (${name}).`);
      k.emit(game, "w:earthbend", { player: ctx.controller });
      return false;
    }
    case "earthReturn": {
      const card = game.cards[effect.id];
      const zone = card && ["graveyard", "exile"].find(key => game.players[card.owner][key].includes(card.id));
      if (!zone) return false;
      game.players[card.owner][zone].splice(game.players[card.owner][zone].indexOf(card.id), 1);
      card.tapped = true;
      k.enterFor(game, card, ctx.controller);
      say(`${k.nameOf(game, card.id)} kehrt getappt ins Spiel zurück (Erdbändigen).`);
      return false;
    }
    case "combatMana": {
      const n = upTo(effect, game, ctx, k);
      controller.pool.R += n;
      controller.combatMana = (controller.combatMana ?? 0) + n;
      say(`${controller.name} erhält ${n} rotes Mana bis zum Ende des Kampfes (${name}).`);
      return false;
    }
    case "airbend": {
      const before = new Set(game.seats.flatMap(seat => game.players[seat].exile));
      k.runEffects(game, effect.effects, { ...ctx, unparsed: [] });
      for (const seat of game.seats) for (const id of game.players[seat].exile) if (!before.has(id) && !k.defOf(game, game.cards[id]).types.land) Object.assign(game.cards[id], { playBy: seat, playUntil: FOREVER, playCost: "{2}" });
      return false;
    }
    case "ringTempt": {
      controller.ring = { level: Math.min(4, (controller.ring?.level ?? 0) + 1), times: (controller.ring?.times ?? 0) + 1, bearer: controller.ring?.bearer ?? null };
      say(`Der Ring führt ${controller.name} in Versuchung (Stufe ${controller.ring.level}).`);
      const options = controller.battlefield.filter(id => k.defOf(game, game.cards[id]).types.creature);
      if (options.length > 1) return ask(options, "Wähle deinen Ringträger.", "ring");
      setBearer(game, ctx.controller, options[0] ?? null, k);
      return false;
    }
    case "sacrificeAfterCombat":
      if (ctx.subjectCard) (game.afterCombat ??= []).push(ctx.subjectCard);
      return false;
    case "speedUp":
      return false;
    case "classLevel":
      if (!inPlay(source)) return false;
      source.classLevel = effect.n;
      k.refreshShapes(game);
      say(`${name} erreicht Stufe ${effect.n}.`);
      k.fireTriggers(game, source, "classLevel");
      return false;
    case "collect": {
      const picked = pickEvidence(game, ctx.controller, effect.n, k.defOf);
      ctx.didMay = Boolean(picked);
      if (!picked) return false;
      controller.graveyard = controller.graveyard.filter(id => !picked.includes(id));
      controller.exile.push(...picked);
      say(`${controller.name} sammelt Beweise: ${picked.map(id => k.nameOf(game, id)).join(", ")} (${name}).`);
      k.emit(game, "w:evidence", { player: ctx.controller });
      return false;
    }
    case "saddle": {
      const mount = effect.t === undefined ? source : target;
      if (!inPlay(mount)) return false;
      mount.saddledTurn = game.turn.number;
      say(`${k.nameOf(game, mount.id)} ist bis zum Zugende gesattelt.`);
      return false;
    }
    case "backup": {
      if (!inPlay(target) || target === source) return false;
      const { keywords, ...lend } = effect.lend;
      if (keywords?.length) target.tk = [...(target.tk ?? []), ...keywords];
      target.layers = [...(target.layers ?? []), { at: k.tick(game), tag: k.newId(game, "l"), until: "eot", by: ctx.controller, lend }];
      game.shapesUsed = true;
      k.refreshShapes(game);
      say(`${k.nameOf(game, target.id)} erhält die Fähigkeiten von ${name} bis zum Zugende (Backup).`);
      return false;
    }
    case "incubate": {
      const n = upTo(effect, game, ctx, k);
      const times = effect.times === "X" ? (effect.xRef ? k.evalQuantity(game, ctx, effect.xRef) : ctx.x ?? 0) : effect.times ?? 1;
      for (const userId of k.playersOf(game, effect.who, ctx)) {
        for (let i = 0; i < times; i += 1) {
          const id = k.createToken(game, userId, { name: "Incubator", power: null, toughness: null, artifact: true, typeLine: "Token Artifact — Incubator" });
          if (!id) break;
          game.xdefs[game.cards[id].def].rules = {
            spell: null, triggers: [], notes: [], statics: [],
            activated: [{ index: 0, text: "{2}: Umwandeln", summary: "Wird zur 0/0-Artefaktkreatur Phyrexian (Marker bleiben).", cost: { mana: "{2}", tap: false, sacrifice: false }, sorcery: false, specs: [], unparsed: [], effects: [{ type: "hatch", self: true }] }]
          };
          k.putCounters(game, game.cards[id], "+1/+1", effect.n === "X" && effect.times === "X" ? ctx.x ?? 0 : n);
        }
        say(`${game.players[userId].name} brütet ${n} aus (Incubator-Spielstein, ${name}).`);
      }
      return false;
    }
    case "hatch": {
      if (!inPlay(target)) return false;
      const def = game.xdefs[target.def];
      if (def?.name !== "Incubator") return false;
      game.xdefs[target.def] = { ...def, name: "Phyrexian", typeLine: "Token Artifact Creature — Phyrexian", types: { ...def.types, creature: true }, power: 0, toughness: 0, powerText: "0", toughnessText: "0", rules: { spell: null, triggers: [], activated: [], notes: [], statics: [] } };
      say("Ein Brutkokon wird zur Phyrexian-Kreatur.");
      k.emit(game, "w:transform", { card: target, player: target.owner });
      return false;
    }
    case "suspect":
    case "unsuspect":
      for (const card of effect.all ? k.creatures(game) : [target]) {
        if (!inPlay(card) || !k.defOf(game, card).types.creature || Boolean(card.suspected) === (effect.type === "suspect")) continue;
        if (effect.type === "suspect") card.suspected = true;
        else delete card.suspected;
        say(`${k.nameOf(game, card.id)} ist ${effect.type === "suspect" ? "jetzt verdächtig (Menace, kann nicht blocken)" : "nicht mehr verdächtig"}.`);
      }
      return false;
    case "enlist": {
      const options = controller.battlefield.filter(id => {
        const card = game.cards[id];
        return id !== source?.id && k.defOf(game, card).types.creature && !card.tapped && !k.isSick(game, card) && !game.combat?.attackers.some(entry => entry.id === id);
      });
      if (!inPlay(source) || options.length === 0) return false;
      return ask(options, `${name}: Enlist – Kreatur tappen und ihre Stärke dazuzählen? (keine wählen = nein)`, "enlist", { min: 0 });
    }
    case "champion": {
      const options = controller.battlefield.filter(id => id !== source?.id && k.matches(game, game.cards[id], effect.spec, source));
      if (!inPlay(source)) return false;
      if (options.length === 0) {
        k.sacrifice(game, source);
        return false;
      }
      return ask(options, `${name}: Champion – welche Karte geht ins Exil? (keine wählen = ${name} opfern)`, "champion", { min: 0 });
    }
    case "tribute": {
      const foes = k.opponents(game, ctx.controller);
      if (!inPlay(source) || foes.length === 0) return false;
      return k.openChoice(game, { userId: foes[0], kind: "yesno", prompt: `${name}: Tribut zahlen (${effect.n} +1/+1-Marker auf ${name})? Sonst tritt die Fähigkeit ein.`, options: ["yes", "no"], labels: { yes: "Tribut zahlen", no: "Nicht zahlen" }, min: 1, max: 1, queue: rest, ctx, step: { type: "mechanic", what: "tribute", n: effect.n } });
    }
    case "pair": {
      if (!inPlay(source) || partnerOf(game, source)) return false;
      const free = id => id !== source.id && k.defOf(game, game.cards[id]).types.creature && !partnerOf(game, game.cards[id]);
      const options = (effect.subject ? [ctx.subjectCard] : controller.battlefield).filter(id => controller.battlefield.includes(id) && free(id));
      return options.length === 0 ? false : ask(options, `${name}: Seelenbund – mit welcher Kreatur? (keine wählen = nein)`, "pair", { min: 0 });
    }
    case "increment": {
      const spent = game.stack.find(item => item.cardId === ctx.subjectCard)?.spentMana?.length ?? 0;
      if (inPlay(source) && spent > Math.min(k.powerOf(game, source), k.toughnessOf(game, source))) k.putCounters(game, source, "+1/+1", 1);
      return false;
    }
    case "cipher": {
      const options = controller.battlefield.filter(id => k.defOf(game, game.cards[id]).types.creature);
      if (options.length === 0 || !source) return false;
      return ask(options, `${name}: Cipher – auf welcher Kreatur verschlüsseln? (keine wählen = nein)`, "cipher", { min: 0 });
    }
    case "demonstrate": {
      const item = game.stack.find(entry => entry.cardId === source?.id && !entry.copy);
      if (!item) return false;
      return k.openChoice(game, { userId: ctx.controller, kind: "yesno", prompt: `${name}: Demonstrate – kopieren? Dann kopiert auch ein Gegner.`, options: ["yes", "no"], labels: { yes: "Kopieren", no: "Nein" }, min: 1, max: 1, queue: rest, ctx, step: { type: "mechanic", what: "demonstrate", sid: item.sid } });
    }
    case "discoverX":
      k.runEffects(game, [{ type: "discover", n: upTo(effect, game, ctx, k) }, ...rest], { ...ctx, ...(effect.who ? { controller: k.playersOf(game, effect.who, ctx)[0] ?? ctx.controller } : {}) });
      return true;
    default:
      return undefined;
  }
}

/** Antwort auf eine Auswahl aus `runMechanic`. */
export function mechanicStep(game, step, ids, userId, ctx, k) {
  const source = ctx.source ? game.cards[ctx.source] : null;
  const player = game.players[userId];
  const [id] = ids;
  const picked = game.cards[id];
  switch (step.what) {
    case "ring": return setBearer(game, userId, id, k);
    case "enlist":
      if (!picked) return undefined;
      k.tapCard(game, picked);
      source.tp = (source.tp ?? 0) + Math.max(0, k.powerOf(game, picked));
      k.addLog(game, `${k.nameOf(game, source.id)} wirbt ${k.nameOf(game, id)} an (Enlist).`);
      return undefined;
    case "champion":
      if (!picked) return k.sacrifice(game, source);
      k.leaveTo(game, picked, "exile");
      if (game.cards[id]) source.exiledIds = [...(source.exiledIds ?? []), id];
      k.addLog(game, `${k.nameOf(game, source.id)} tritt für ${game.cards[id] ? k.nameOf(game, id) : "einen Spielstein"} an (Champion).`);
      return undefined;
    case "tribute":
      if (id === "yes") {
        source.tributePaid = true;
        k.putCounters(game, source, "+1/+1", step.n);
      }
      k.addLog(game, `${player.name} zahlt ${id === "yes" ? "" : "keinen "}Tribut.`);
      return undefined;
    case "pair":
      if (!picked) return undefined;
      picked.pairedWith = source.id;
      source.pairedWith = id;
      k.refreshShapes(game);
      k.addLog(game, `${k.nameOf(game, source.id)} und ${k.nameOf(game, id)} sind verbunden (Seelenbund).`);
      return undefined;
    case "cipher": {
      if (!picked) return undefined;
      const { effects, specs, unparsed } = k.defOf(game, source).rules.spell;
      const own = effects.filter(effect => effect.type !== "cipher");
      const title = k.nameOf(game, source.id);
      picked.layers = [...(picked.layers ?? []), {
        at: k.tick(game), tag: k.newId(game, "l"), until: "always", by: userId,
        lend: { triggers: [{ event: "dealsCombatDamage", text: `Cipher: ${title}`, summary: `Du darfst eine Kopie von ${title} kostenlos wirken.`, specs, unparsed, effects: specs.length > 0 ? own : [{ type: "may", effects: own }] }] }
      }];
      game.shapesUsed = true;
      const home = game.players[source.origOwner ?? source.owner];
      if (home.graveyard.includes(source.id)) {
        home.graveyard.splice(home.graveyard.indexOf(source.id), 1);
        home.exile.push(source.id);
      }
      k.refreshShapes(game);
      k.addLog(game, `${title} ist auf ${k.nameOf(game, id)} verschlüsselt (Cipher).`);
      return undefined;
    }
    case "demonstrate": {
      if (id !== "yes") return undefined;
      const item = game.stack.find(entry => entry.sid === step.sid);
      const [foe] = k.opponents(game, userId);
      for (const by of [foe, userId]) if (item && by) k.queueCopies(game, by, item, 1, k.nameOf(game, item.cardId));
      return undefined;
    }
    default: return undefined;
  }
}

/** Bedingungen der Mechaniken; `undefined`, wenn nicht zuständig. */
export function mechHolds(game, ctx, cond, k) {
  const me = game.players[ctx.controller];
  const source = ctx.source ? game.cards[ctx.source] : null;
  const it = ctx.subjectCard ? game.cards[ctx.subjectCard] : null;
  switch (cond.kind) {
    case "maxSpeed": return (me.speed ?? 0) >= 4;
    case "saddled": return source?.saddledTurn === game.turn.number;
    case "suspected": return Boolean((cond.it ? it ?? game.cards[ctx.targets?.[0]] : source)?.suspected);
    case "ringOther": return Boolean(ringBearer(game, ctx.controller)) && ringBearer(game, ctx.controller) !== ctx.source;
    case "isBearer": return ringBearer(game, ctx.controller) === ctx.source;
    case "hasBearer": return Boolean(ringBearer(game, ctx.controller));
    case "ringTimes": return (me.ring?.times ?? 0) >= cond.n;
    case "tributeUnpaid": return !source?.tributePaid;
    case "classIs": return (source?.classLevel ?? 1) === cond.n;
    case "impending": return Boolean(source?.impending && source.counters.time > 0);
    default: return undefined;
  }
}

/** Mengen der Mechaniken; `undefined`, wenn nicht zuständig. */
export function mechAmount(game, ctx, q, k) {
  const me = game.players[ctx.controller];
  if (q.kind === "speed") return me.speed ?? 0;
  if (q.kind === "bearerPower") {
    const id = ringBearer(game, ctx.controller);
    return id ? Math.max(0, k.powerOf(game, game.cards[id])) : 0;
  }
  return undefined;
}

/** Tempo: „Start your engines!“ setzt es auf 1, je eigenem Zug steigt es einmal, wenn ein Gegner Leben verliert (höchstens 4). */
export function startEngines(game, k) {
  for (const userId of game.seats) {
    const player = game.players[userId];
    if (player.speed || !player.battlefield.some(id => k.defOf(game, game.cards[id]).rules?.engines)) continue;
    player.speed = 1;
    k.addLog(game, `${player.name} startet die Motoren (Tempo 1).`);
  }
}
export function raiseSpeed(game, loser, k) {
  const { active, number } = game.turn;
  const player = game.players[active];
  if (loser === active || !player?.speed || player.speed >= 4 || player.speedTurn === number) return;
  player.speed += 1;
  player.speedTurn = number;
  k.addLog(game, `${player.name} beschleunigt auf Tempo ${player.speed}${player.speed === 4 ? " (Höchsttempo)" : ""}.`);
  if (player.speed === 4) k.refreshShapes(game);
}
