/**
 * Einzelabläufe (Kartenpaket 12): Karten, deren Text so nur ein- oder zweimal vorkommt. Jeder Eintrag erkennt seinen ganzen
 * Regeltext (`re`, Kartenname als „~“) und führt ihn in `run` aus; Rückfragen landen mit `s.ask(…, "schritt", daten)` in `steps`.
 * Daten eines Schritts müssen serialisierbar sein, weil der Spielstand zwischen Frage und Antwort gespeichert wird.
 */
import { MORE } from "./scriptsMore.js";

const NUM = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, ten: 10 };
const PERMANENT = ["artifact", "battle", "creature", "enchantment", "land", "planeswalker"];
const TYPES = [...PERMANENT, "instant", "sorcery"];
const YES = { yes: "Ja", no: "Nein" };
const SHARED = ["first strike", "flying", "deathtouch", "double strike", "haste", "hexproof", "indestructible", "lifelink", "menace", "reach", "skulk", "trample", "vigilance"];

const SCRIPTS = [
  ...MORE,
  {
    id: "scrollRack",
    re: /^exile any number of cards from your hand face down\. put that many cards from the top of your library into your hand\. then look at the exiled cards and put them on top of your library in any order\.?$/i,
    label: "Tausche beliebig viele Handkarten mit den obersten Karten deiner Bibliothek.",
    run: s => s.me.hand.length > 0 && s.ask([...s.me.hand], 0, Math.min(s.me.hand.length, s.me.library.length), "Welche Handkarten tauschst du? (zuerst Gewählte kommen oben)", "swap"),
    steps: {
      swap(s, ids) {
        s.pull("hand", ids);
        s.me.hand.push(...s.me.library.splice(Math.max(0, s.me.library.length - ids.length)).reverse());
        s.me.library.push(...[...ids].reverse());
        s.log(`${s.me.name} tauscht ${ids.length} Handkarten mit der Bibliothek (${s.name}).`);
      }
    }
  },
  {
    id: "sylvanLibrary",
    re: /^you may draw two additional cards\. if you do, choose two cards in your hand drawn this turn\. for each of those cards, pay 4 life or put the card on top of your library\.?$/i,
    label: "Ziehe zwei zusätzliche Karten; dann für zwei gezogene Karten je 4 Leben zahlen oder zurücklegen.",
    run: s => s.yes("Zwei zusätzliche Karten ziehen?", "draw"),
    steps: {
      draw(s, [answer]) {
        if (answer !== "yes") return;
        s.k.drawCards(s.game, s.ctx.controller, 2);
        const fresh = s.me.hand.filter(id => s.card(id).drawnTurn === s.game.turn.number);
        const n = Math.min(2, fresh.length);
        if (n > 0) s.ask(fresh, n, n, `Wähle ${n} in diesem Zug gezogene Karten (je 4 Leben zahlen oder zurücklegen).`, "pick");
      },
      pick: (s, ids) => s.ask(ids, 0, s.me.life >= 4 * ids.length ? ids.length : Math.floor(s.me.life / 4), "Für welche dieser Karten zahlst du je 4 Leben? Die übrigen kommen oben auf die Bibliothek.", "pay", { ids }),
      pay(s, kept, { ids }) {
        if (kept.length > 0) s.life(s.ctx.controller, -4 * kept.length);
        const back = ids.filter(id => !kept.includes(id));
        s.pull("hand", back);
        s.me.library.push(...back);
        s.log(`${s.me.name} behält ${kept.length} und legt ${back.length} Karten zurück (${s.name}).`);
      }
    }
  },
  {
    id: "bidding",
    re: /^each player chooses a creature type\. each player returns all creature cards of a type chosen this way from their graveyard to the battlefield\.?$/i,
    label: "Jeder Spieler wählt einen Kreaturentyp; alle Kreaturen dieser Typen kehren aus den Friedhöfen zurück.",
    run: s => s.again("next", { left: s.everyone(), words: [] }),
    steps: {
      next(s, _, { left, words }) {
        if (left.length === 0) {
          for (const who of s.everyone()) for (const id of [...s.game.players[who].graveyard]) {
            const def = s.def(id);
            if (def.types.creature && words.some(word => s.k.hasSubtype(def, word))) s.put(id, who);
          }
          return undefined;
        }
        const [who, ...rest] = left;
        const pool = new Map();
        for (const id of s.game.players[who].graveyard) if (s.def(id).types.creature) for (const word of String(s.def(id).typeLine).split("—")[1]?.trim().split(/\s+/) ?? []) pool.set(word, (pool.get(word) ?? 0) + 1);
        const options = [...pool].sort((a, b) => b[1] - a[1]).map(([word]) => word);
        if (options.length === 0) return s.again("next", { left: rest, words });
        return s.ask(options.map(word => `w:${word}`), 1, 1, "Wähle einen Kreaturentyp (aufgeführt sind die Typen deines Friedhofs).", "chosen", { left: rest, words }, { userId: who, kind: "yesno", labels: Object.fromEntries(options.map(word => [`w:${word}`, `${word} (${pool.get(word)})`])) });
      },
      chosen: (s, [word], { left, words }) => s.again("next", { left, words: [...words, word.slice(2).toLowerCase()] })
    }
  },
  {
    id: "splitSearch",
    re: /^search your library for (?:(three) cards|up to (four) cards with different names) and reveal them\. target opponent chooses (one|two of those cards)\. put (?:that card into your hand and the rest into your graveyard|the chosen cards into your graveyard and the rest into your hand)\. then shuffle\.?$/i,
    specs: () => [{ kind: "opponent" }],
    data: m => ({ n: NUM[(m[1] ?? m[2]).toLowerCase()], names: Boolean(m[2]), pick: /^one/i.test(m[3]) ? 1 : 2, hand: /^one/i.test(m[3]) }),
    label: "Suche Karten; ein Gegner teilt sie zwischen Hand und Friedhof auf.",
    run(s, { n, names }) {
      s.search(s.ctx.controller);
      const count = Math.min(n, s.me.library.length);
      return s.ask([...s.me.library], names ? 0 : count, count, names ? `Suche bis zu ${n} Karten mit verschiedenen Namen.` : `Suche ${n} Karten.`, "found", null, { differentNames: names });
    },
    steps: {
      found(s, ids, _, { pick }) {
        const n = Math.min(pick, ids.length);
        s.log(`${s.me.name} zeigt ${ids.map(id => s.nameOf(id)).join(", ") || "keine Karte"} vor (${s.name}).`);
        if (n > 0) s.ask(ids, n, n, pick === 1 ? "Welche Karte kommt auf die Hand? Der Rest geht in den Friedhof." : "Welche Karten kommen in den Friedhof? Der Rest geht auf die Hand.", "split", { ids }, { userId: s.ctx.targets[0] });
      },
      split(s, picked, { ids }, { hand }) {
        s.pull("library", ids);
        for (const id of ids) (picked.includes(id) === hand ? s.me.hand : s.me.graveyard).push(id);
        s.k.shuffle(s.me.library);
        s.log(`${s.game.players[s.ctx.targets[0]].name} wählt ${picked.map(id => s.nameOf(id)).join(", ")} (${s.name}).`);
      }
    }
  },
  {
    id: "symmetry",
    re: /^choose two target players\. each of them searches their library for a card, then shuffles and puts that card on top\.?$/i,
    specs: () => [{ kind: "player" }, { kind: "player", distinct: true }],
    label: "Zwei Spieler suchen je eine Karte und legen sie oben auf die Bibliothek.",
    run: s => s.again("next", { left: [...new Set(s.ctx.targets)].filter(id => s.game.players[id] && !s.game.players[id].eliminated) }),
    steps: {
      next(s, _, { left }) {
        if (left.length === 0) return undefined;
        const [who, ...rest] = left;
        s.search(who);
        const { library } = s.game.players[who];
        if (library.length === 0) return s.again("next", { left: rest });
        return s.ask([...library], 1, 1, "Wähle eine Karte; sie kommt oben auf deine Bibliothek.", "top", { who, left: rest }, { userId: who });
      },
      top(s, [id], { who, left }) {
        s.pull("library", [id], who);
        s.k.shuffle(s.game.players[who].library);
        s.game.players[who].library.push(id);
        return s.again("next", { left });
      }
    }
  },
  {
    id: "breach",
    re: /^each player mills ten cards\. for each player, choose a creature or planeswalker card in that player's graveyard\. put those cards onto the battlefield under your control\. then each creature you control becomes a phyrexian in addition to its other types\.?$/i,
    label: "Jeder millt zehn Karten; du bringst aus jedem Friedhof eine Kreatur oder einen Planeswalker ins Spiel.",
    run(s) {
      s.effects([{ type: "mill", who: { k: "each" }, n: 10 }]);
      return s.again("next", { left: s.everyone(), got: [] });
    },
    steps: {
      next(s, _, { left, got }) {
        if (left.length === 0) {
          for (const id of got) s.put(id, s.ctx.controller);
          for (const id of s.me.battlefield) if (s.def(id).types.creature) s.card(id).layers = [...(s.card(id).layers ?? []), { at: s.k.tick(s.game), tag: s.k.newId(s.game, "l"), until: "always", by: s.ctx.controller, shape: { subtypes: ["phyrexian"], keep: true } }];
          s.game.shapesUsed = true;
          s.k.refreshShapes(s.game);
          return undefined;
        }
        const [who, ...rest] = left;
        const options = s.game.players[who].graveyard.filter(id => s.def(id).types.creature || s.def(id).types.planeswalker);
        if (options.length === 0) return s.again("next", { left: rest, got });
        return s.ask(options, 1, 1, `Wähle eine Kreatur oder einen Planeswalker aus dem Friedhof von ${s.game.players[who].name}.`, "take", { left: rest, got });
      },
      take: (s, [id], { left, got }) => s.again("next", { left, got: [...got, id] })
    }
  },
  {
    id: "revealToLand",
    re: /^each opponent reveals cards from the top of their library until they reveal a land card, then puts those cards into their graveyard\.?$/i,
    label: "Jeder Gegner legt Karten bis zum ersten Land in den Friedhof.",
    run(s) {
      for (const who of s.foes()) {
        const { library, graveyard, name } = s.game.players[who];
        const gone = [];
        while (library.length > 0) {
          gone.push(library.pop());
          if (s.def(gone.at(-1)).types.land) break;
        }
        graveyard.push(...gone);
        s.log(`${name} legt ${gone.length} Karten in den Friedhof: ${gone.map(id => s.nameOf(id)).join(", ") || "–"} (${s.name}).`);
      }
    }
  },
  {
    id: "consultation",
    re: /^choose a card name\. exile the top six cards of your library, then reveal cards from the top of your library until you reveal a card with the chosen name\. put that card into your hand and exile all other cards revealed this way\.?$/i,
    label: "Nenne eine Karte; sechs Karten gehen ins Exil, dann wird bis zur genannten Karte aufgedeckt.",
    run(s) {
      const names = [...new Set(Object.values(s.game.cards).filter(card => (card.origOwner ?? card.owner) === s.ctx.controller && !card.token).map(card => s.def(card.id).name))].sort();
      return s.ask(names.map(name => `n:${name}`), 1, 1, "Nenne eine Karte (aus deinem Deck).", "named", null, { kind: "yesno", labels: Object.fromEntries(names.map(name => [`n:${name}`, name])) });
    },
    steps: {
      named(s, [pick]) {
        const name = pick.slice(2);
        const { library, exile, hand } = s.me;
        exile.push(...library.splice(Math.max(0, library.length - 6)));
        let found = false;
        let n = 0;
        while (library.length > 0 && !found) {
          const id = library.pop();
          found = s.def(id).name === name;
          (found ? hand : exile).push(id);
          n += 1;
        }
        s.log(`${s.me.name} nennt ${name}, deckt ${n} Karten auf und ${found ? "nimmt sie auf die Hand" : "findet sie nicht"} (${s.name}).`);
      }
    }
  },
  {
    id: "taintedPact",
    re: /^exile the top card of your library\. you may put that card into your hand unless it has the same name as another card exiled this way\. repeat this process until you put a card into your hand or you exile two cards with the same name, whichever comes first\.?$/i,
    label: "Schicke Karten von oben ins Exil, bis du eine nimmst oder ein Name doppelt ist.",
    run: s => s.again("next", { names: [] }),
    steps: {
      next(s, _, { names }) {
        const id = s.me.library.pop();
        if (!id) return undefined;
        s.me.exile.push(id);
        const name = s.nameOf(id);
        s.log(`${s.me.name} schickt ${name} ins Exil (${s.name}).`);
        if (names.includes(name)) return undefined;
        return s.yes(`${name} auf die Hand nehmen? Sonst geht es weiter.`, "take", { id, names: [...names, name] });
      },
      take(s, [answer], { id, names }) {
        if (answer !== "yes") return s.again("next", { names });
        s.pull("exile", [id]);
        s.me.hand.push(id);
        return undefined;
      }
    }
  },
  {
    id: "welder",
    re: /^choose target artifact a player controls and target artifact card in that player's graveyard\. if both targets are still legal as this ability resolves, that player simultaneously sacrifices the artifact and returns the artifact card to the battlefield\.?$/i,
    specs: () => [{ kind: "artifact" }, { kind: "gyFilter", zone: "any", filter: { anyTypes: ["artifact"] } }],
    label: "Tausche ein Artefakt im Spiel gegen eine Artefaktkarte im Friedhof desselben Spielers.",
    run(s) {
      const [gone, back] = s.ctx.targets;
      const card = s.card(gone);
      const who = card?.owner;
      if (!card || !s.k.onBattlefield(s.game, gone) || !s.game.players[who].graveyard.includes(back)) return s.log(`${s.name}: Die beiden Ziele gehören nicht zum selben Spieler.`);
      s.k.sacrifice(s.game, card);
      return s.put(back, who);
    }
  },
  {
    id: "offerDraw",
    re: /^each player may draw a card, then each player who drew a card this way gains 1 life\.?$/i,
    label: "Jeder Spieler darf eine Karte ziehen und erhält dann 1 Leben.",
    run: s => s.again("next", { left: s.everyone(), drew: [] }),
    steps: {
      next(s, _, { left, drew }) {
        if (left.length > 0) return s.yes("Eine Karte ziehen (und 1 Leben erhalten)?", "answer", { who: left[0], left: left.slice(1), drew }, left[0]);
        for (const who of drew) s.life(who, 1);
        return undefined;
      },
      answer(s, [reply], { who, left, drew }) {
        const drawn = reply === "yes" && s.k.drawCards(s.game, who, 1) > 0;
        return s.again("next", { left, drew: drawn ? [...drew, who] : drew });
      }
    }
  },
  {
    id: "drawToSeven",
    re: /^if you have fewer than (\w+) cards in hand, draw cards equal to the difference\.?$/i,
    data: m => NUM[m[1].toLowerCase()] && { n: NUM[m[1].toLowerCase()] },
    label: "Ziehe auf die genannte Handkartenzahl auf.",
    run: (s, { n }) => s.effects([{ type: "draw", who: { k: "you" }, n: Math.max(0, n - s.me.hand.length) }])
  },
  {
    id: "hellkite",
    re: /^destroy each nonland permanent with mana value x whose controller was dealt combat damage by ~ this turn\.?$/i,
    label: "Zerstört bleibende Karten mit Manawert X der in diesem Zug getroffenen Spieler.",
    run(s) {
      const hit = new Set((s.game.turn.combatHits ?? []).filter(entry => entry.source === s.ctx.source).map(entry => entry.player));
      const doomed = s.k.permanents(s.game).filter(card => hit.has(card.owner) && !s.def(card.id).types.land && (s.def(card.id).manaValue ?? 0) === (s.ctx.x ?? 0));
      for (const card of doomed) if (s.k.onBattlefield(s.game, card.id)) s.k.destroyCard(s.game, card);
      s.log(`${s.name} zerstört ${doomed.length} bleibende Karten mit Manawert ${s.ctx.x ?? 0}.`);
    }
  },
  {
    id: "sawInHalf",
    re: /^destroy target creature\. if that creature dies this way, its controller creates two tokens that are copies of that creature, except their power is half that creature's power and their toughness is half that creature's toughness\. round up each time\.?$/i,
    specs: () => [{ kind: "creature" }],
    label: "Zerstört eine Kreatur; ihr Kontrolleur erhält zwei Kopien mit halben Werten.",
    run(s) {
      const card = s.card(s.ctx.targets[0]);
      if (!card || !s.k.onBattlefield(s.game, card.id)) return;
      const { owner } = card;
      const half = value => Math.ceil(Math.max(0, value) / 2);
      const mods = { power: half(s.k.powerOf(s.game, card)), toughness: half(s.k.toughnessOf(s.game, card)) };
      const base = s.def(card.id);
      s.k.destroyCard(s.game, card);
      if (s.k.onBattlefield(s.game, card.id)) return;
      for (let i = 0; i < 2; i += 1) {
        const id = s.k.createCopyToken(s.game, owner, base, null, null, mods);
        if (id) s.k.enterBattlefield(s.game, s.card(id));
      }
      s.log(`${s.game.players[owner].name} erhält zwei halbe Kopien von ${base.name} (${s.name}).`);
    }
  },
  {
    id: "meren",
    re: /^choose target creature card in your graveyard\. if that card's mana value is less than or equal to the number of experience counters you have, return it to the battlefield\. otherwise, put it into your hand\.?$/i,
    specs: () => [{ kind: "gyFilter", zone: "you", filter: { anyTypes: ["creature"] } }],
    label: "Die Kreatur kehrt je nach Erfahrungsmarken aufs Schlachtfeld oder auf die Hand zurück.",
    run: s => s.effects([{ type: "reanimate", t: 0, to: (s.def(s.ctx.targets[0])?.manaValue ?? 0) <= (s.me.experience ?? 0) ? "battlefield" : "hand", counters: 0 }])
  },
  {
    id: "emeria",
    re: /^you may return target nonland permanent card from your graveyard to your hand\. if that land is a plains, you may return that nonland permanent card to the battlefield instead\.?$/i,
    specs: () => [{ kind: "gyFilter", zone: "you", filter: { anyTypes: PERMANENT.filter(type => type !== "land"), nonTypes: ["land"] } }],
    label: "Eine Karte kehrt auf die Hand zurück, bei einer Ebene wahlweise aufs Schlachtfeld.",
    run(s) {
      const plains = s.card(s.ctx.subjectCard) && s.k.hasSubtype(s.def(s.ctx.subjectCard), "plains");
      const options = [...(plains ? ["battlefield"] : []), "hand", "no"];
      return s.ask(options, 1, 1, `Wohin mit ${s.nameOf(s.ctx.targets[0])}?`, "go", null, { kind: "yesno", labels: { battlefield: "Aufs Schlachtfeld", hand: "Auf die Hand", no: "Liegen lassen" } });
    },
    steps: { go: (s, [to]) => to !== "no" && s.effects([{ type: "reanimate", t: 0, to, counters: 0 }]) }
  },
  {
    id: "traverse",
    re: /^search your library for up to x basic land cards, where x is the greatest power among creatures you control\. put those cards onto the battlefield tapped, then shuffle\.?$/i,
    label: "Suche so viele Standardländer, wie deine größte Kreatur stark ist.",
    run(s) {
      const x = Math.max(0, ...s.me.battlefield.filter(id => s.def(id).types.creature).map(id => s.k.powerOf(s.game, s.card(id))));
      return s.effects([{ type: "search", what: "basic land", to: "battlefield", tapped: true, count: x }]);
    }
  },
  {
    id: "openTheWay",
    re: /^(?:x can't be greater than the number of players in the game\. )?reveal cards from the top of your library until you reveal x land cards\. put those land cards onto the battlefield tapped and the rest on the bottom of your library in a random order\.?$/i,
    label: "Decke auf, bis X Länder erscheinen; sie kommen getappt ins Spiel.",
    run(s) {
      const x = Math.min(s.ctx.x ?? 0, s.everyone().length);
      const lands = [];
      const rest = [];
      while (lands.length < x && s.me.library.length > 0) {
        const id = s.me.library.pop();
        (s.def(id).types.land ? lands : rest).push(id);
      }
      for (const id of lands) s.put(id, s.ctx.controller, { tapped: true, loose: true });
      s.k.shuffle(rest);
      s.me.library.unshift(...rest);
      s.log(`${s.me.name} deckt ${lands.length + rest.length} Karten auf und bringt ${lands.length} Länder ins Spiel (${s.name}).`);
    }
  },
  {
    id: "replicatingRing",
    re: /^put a night counter on ~\. then if it has eight or more night counters on it, remove all of them and create eight colorless snow artifact tokens named replicated ring with "\{t\}: add one mana of any color\."?\.?"?$/i,
    label: "Lege eine Nachtmarke auf die Karte; bei acht entstehen acht Replicated Rings.",
    run(s) {
      const card = s.source;
      if (!card || !s.k.onBattlefield(s.game, card.id)) return;
      s.k.putCounters(s.game, card, "night", 1);
      if ((card.counters.night ?? 0) < 8) return;
      delete card.counters.night;
      const symbols = ["W", "U", "B", "R", "G"];
      for (let i = 0; i < 8; i += 1) s.k.createToken(s.game, s.ctx.controller, { name: "Replicated Ring", power: null, toughness: null, artifact: true, typeLine: "Token Snow Artifact", oracleText: "{T}: Add one mana of any color.", mana: [symbols] });
      s.log(`${s.me.name} erhält acht Replicated Rings (${s.name}).`);
    }
  },
  {
    id: "brudiclad",
    re: /^create a 2\/1 blue phyrexian myr artifact creature token\. then you may choose a token you control\. if you do, each other token you control becomes a copy of that token\.?$/i,
    label: "Erzeuge einen Myr; auf Wunsch werden alle anderen Spielsteine zu Kopien eines Spielsteins.",
    run(s) {
      s.effects([{ type: "token", n: 1, p: 2, th: 1, name: "Phyrexian Myr", artifact: true }]);
      const options = s.me.battlefield.filter(id => s.card(id).token);
      return options.length > 0 && s.ask(options, 0, 1, "Welcher Spielstein wird kopiert? (keiner = nichts)", "copy");
    },
    steps: {
      copy(s, [id]) {
        if (!id) return;
        const base = s.k.copyDef(s.def(id), {});
        for (const other of s.me.battlefield) {
          if (other === id || !s.card(other).token) continue;
          s.game.xdefs[`token:${other}`] = { ...base, typeLine: /^Token/.test(base.typeLine) ? base.typeLine : `Token ${base.typeLine}` };
          s.card(other).def = `token:${other}`;
        }
        s.k.refreshShapes(s.game);
        s.log(`Die Spielsteine von ${s.me.name} werden zu Kopien von ${base.name} (${s.name}).`);
      }
    }
  },
  {
    id: "odric",
    re: /^creatures you control gain first strike until end of turn if a creature you control has first strike\. the same is true for [a-z, ]+\.?$/i,
    label: "Deine Kreaturen teilen ihre Schlüsselwörter bis zum Zugende.",
    run(s) {
      const mine = s.me.battlefield.map(s.card).filter(card => s.def(card.id).types.creature);
      const kws = SHARED.filter(word => mine.some(card => s.k.hasKeyword(s.game, card, word)));
      if (kws.length === 0) return;
      for (const card of mine) s.effects([{ type: "grantTarget", t: 0, kws }], { targets: [card.id] });
    }
  },
  {
    id: "magicSurge",
    re: /^destroy target permanent an opponent controls\. its controller reveals cards from the top of their library until they reveal a permanent card that shares a card type with that permanent\. they put that card onto the battlefield and the rest on the bottom of their library in a random order\.?$/i,
    specs: () => [{ kind: "permanent", ctrl: "opp" }],
    label: "Zerstört ein Permanent; sein Kontrolleur bringt das nächste mit gleichem Kartentyp ins Spiel.",
    run(s) {
      const card = s.card(s.ctx.targets[0]);
      if (!card || !s.k.onBattlefield(s.game, card.id)) return;
      const types = TYPES.filter(type => s.def(card.id).types[type]);
      const { owner } = card;
      s.k.destroyCard(s.game, card);
      const { library, name } = s.game.players[owner];
      const rest = [];
      let found = null;
      while (library.length > 0 && !found) {
        const id = library.pop();
        if (PERMANENT.some(type => s.def(id).types[type]) && types.some(type => s.def(id).types[type])) found = id;
        else rest.push(id);
      }
      s.k.shuffle(rest);
      library.unshift(...rest);
      if (found) s.put(found, owner, { loose: true });
      s.log(`${name} deckt ${rest.length + (found ? 1 : 0)} Karten auf${found ? ` und bringt ${s.nameOf(found)} ins Spiel` : ""} (${s.name}).`);
    }
  },
  {
    id: "eladamri",
    re: /^reveal a card from your hand or the top card of your library\. if you reveal a creature card this way, put it onto the battlefield\.?$/i,
    label: "Zeige eine Handkarte oder die oberste Karte; eine Kreatur kommt ins Spiel.",
    run(s) {
      const options = [...s.me.hand, ...s.me.library.slice(-1)];
      return options.length > 0 && s.ask(options, 1, 1, "Welche Karte zeigst du vor? (die letzte liegt oben auf deiner Bibliothek)", "show");
    },
    steps: {
      show(s, [id]) {
        s.log(`${s.me.name} zeigt ${s.nameOf(id)} vor (${s.name}).`);
        if (s.def(id).types.creature) s.put(id, s.ctx.controller);
      }
    }
  },
  {
    id: "krasis",
    re: /^you gain half x life and draw half x cards\. round down each time\.?$/i,
    label: "Du erhältst X/2 Leben und ziehst X/2 Karten (abgerundet).",
    run(s) {
      const x = s.game.stack.find(item => item.cardId === s.ctx.source)?.x ?? s.ctx.x ?? 0;
      const n = Math.floor(x / 2);
      if (n > 0) s.effects([{ type: "life", who: { k: "you" }, n }, { type: "draw", who: { k: "you" }, n }]);
    }
  },
  {
    id: "spellskite",
    re: /^change a target of target spell or ability to ~\.?$/i,
    specs: () => [{ kind: "spellOrAbility", rare: "redirectable" }],
    label: "Lenkt ein Ziel des Zaubers oder der Fähigkeit auf diese Kreatur um, sofern erlaubt.",
    run(s) {
      const item = s.game.stack.find(entry => entry.sid === s.ctx.targets[0]);
      const at = item ? s.k.redirectSlot(s.game, item, s.ctx.source) : -1;
      if (at < 0) return s.log(`${s.name}: Dieses Ziel lässt sich nicht umlenken.`);
      item.targets = item.targets.map((id, index) => (index === at ? s.ctx.source : id));
      return s.log(`${s.name} lenkt ein Ziel auf sich um.`);
    }
  },
  {
    id: "courser",
    re: /^you may put a commander you own from the command zone onto the battlefield\. it gains haste\. return it to the command zone at the beginning of the next end step\.?$/i,
    label: "Dein Kommandant kommt bis zum nächsten Zugende mit Eile ins Spiel.",
    run: s => s.me.command.length > 0 && s.ask([...s.me.command], 0, 1, "Welchen Kommandanten bringst du bis zum Zugende ins Spiel?", "put"),
    steps: {
      put(s, [id]) {
        if (!id) return;
        s.put(id, s.ctx.controller);
        s.effects([{ type: "grantTarget", t: 0, kws: ["haste"] }], { targets: [id] });
        (s.game.later ??= []).push({ at: "end", effects: [{ type: "script", id: "courser", stage: "home", data: { id } }], ctx: { controller: s.ctx.controller, source: s.ctx.source, sourceName: s.name, targets: [] } });
      },
      home(s, _, { id }) {
        const card = s.card(id);
        if (!card || !s.k.onBattlefield(s.game, id)) return;
        s.k.leaveTo(s.game, card, "command");
        s.log(`${s.nameOf(id)} kehrt in die Kommandozone zurück (${s.name}).`);
      }
    }
  },
  {
    id: "battleAngels",
    re: /^draw a card if that player has more cards in hand than each other player\. then you create a treasure token if that player controls more lands than each other player\. then you gain 3 life if that player has more life than each other player\.?$/i,
    label: "Belohnungen, wenn der getroffene Spieler bei Handkarten, Ländern oder Leben vorn liegt.",
    run(s) {
      const who = s.ctx.subject;
      if (!s.game.players[who]) return;
      const most = measure => s.everyone().every(id => id === who || measure(s.game.players[id]) < measure(s.game.players[who]));
      if (most(player => player.hand.length)) s.effects([{ type: "draw", who: { k: "you" }, n: 1 }]);
      if (most(player => player.battlefield.filter(id => s.def(id).types.land).length)) s.effects(s.parse("Create a Treasure token."));
      if (most(player => player.life)) s.life(s.ctx.controller, 3);
    }
  },
  {
    id: "archdruid",
    re: /^search your library for a creature or land card and reveal it\. put it onto the battlefield tapped if it's a land card\. otherwise, put it into your hand\. then shuffle\.?$/i,
    label: "Suche eine Kreatur (Hand) oder ein Land (getappt ins Spiel).",
    run(s) {
      s.search(s.ctx.controller);
      const options = s.me.library.filter(id => s.def(id).types.creature || s.def(id).types.land);
      return options.length > 0 && s.ask(options, 0, 1, "Wähle eine Kreatur oder ein Land.", "found");
    },
    steps: {
      found(s, [id]) {
        if (!id) return;
        s.log(`${s.me.name} zeigt ${s.nameOf(id)} vor (${s.name}).`);
        if (s.def(id).types.land) s.put(id, s.ctx.controller, { tapped: true });
        else {
          s.pull("library", [id]);
          s.me.hand.push(id);
        }
      }
    }
  },
  {
    id: "attachAll",
    re: /^you may attach any number of auras and equipment you control to target permanent or player\.?$/i,
    specs: () => [{ kind: "permanent" }],
    label: "Lege beliebig viele deiner Auren und Ausrüstungen an das Ziel an.",
    run(s) {
      const [target] = s.ctx.targets;
      const host = s.card(target);
      if (!host) return false;
      const options = s.me.battlefield.filter(id => id !== target && s.card(id).attachedTo !== target && (s.k.hasSubtype(s.def(id), "equipment") ? s.def(target).types.creature : s.k.hasSubtype(s.def(id), "aura") && s.auraFits(id, target)));
      return options.length > 0 && s.ask(options, 0, options.length, `Was legst du an ${s.nameOf(target)} an?`, "attach", { target });
    },
    steps: {
      attach(s, ids, { target }) {
        for (const id of ids) s.card(id).attachedTo = target;
        if (ids.length > 0) s.log(`${s.me.name} legt ${ids.map(id => s.nameOf(id)).join(", ")} an ${s.nameOf(target)} an (${s.name}).`);
      }
    }
  },
  {
    id: "spotlight",
    re: /^each opponent chooses fame or fortune\. for each player who chose fame, gain control of a creature that player controls until end of turn\. untap those creatures and they gain haste until end of turn\. for each player who chose fortune, you draw a card and create a treasure token\.?$/i,
    label: "Jeder Gegner wählt: Du leihst dir eine seiner Kreaturen, oder du ziehst eine Karte und erhältst einen Schatz.",
    run: s => s.again("next", { left: s.foes(), fame: [] }),
    steps: {
      next(s, _, { left, fame }) {
        if (left.length > 0) return s.ask(["fame", "fortune"], 1, 1, "Ruhm (eine deiner Kreaturen wird bis zum Zugende übernommen) oder Reichtum (Karte und Schatz für den Wirkenden)?", "answer", { who: left[0], left: left.slice(1), fame }, { userId: left[0], kind: "yesno", labels: { fame: "Ruhm", fortune: "Reichtum" } });
        return s.again("steal", { left: fame });
      },
      answer(s, [pick], { who, left, fame }) {
        if (pick === "fortune") s.effects([{ type: "draw", who: { k: "you" }, n: 1 }, ...s.parse("Create a Treasure token.")]);
        return s.again("next", { left, fame: pick === "fame" ? [...fame, who] : fame });
      },
      steal(s, _, { left }) {
        if (left.length === 0) return undefined;
        const options = s.game.players[left[0]].battlefield.filter(id => s.def(id).types.creature);
        if (options.length === 0) return s.again("steal", { left: left.slice(1) });
        return s.ask(options, 1, 1, `Welche Kreatur von ${s.game.players[left[0]].name} übernimmst du?`, "take", { left: left.slice(1) });
      },
      take(s, [id], { left }) {
        const threaten = s.parse("Gain control of target creature until end of turn. Untap that creature. It gains haste until end of turn.");
        s.effects(threaten, { targets: [id] });
        return s.again("steal", { left });
      }
    }
  },
  {
    id: "gristInsects",
    re: /^create a 1\/1 black and green insect creature token, then mill a card\. if an insect card was milled this way, put a loyalty counter on ~ and repeat this process\.?$/i,
    label: "Erzeuge ein Insekt und mille eine Karte; bei einem Insekt noch einmal.",
    run(s) {
      for (let i = 0; i < 40; i += 1) {
        s.effects([{ type: "token", n: 1, p: 1, th: 1, name: "Insect" }]);
        s.ctx.milledIds = [];
        s.k.runEffects(s.game, [{ type: "mill", who: { k: "you" }, n: 1 }], s.ctx);
        if (!(s.ctx.milledIds ?? []).some(id => s.k.hasSubtype(s.def(id), "insect"))) return;
        if (s.source && s.k.onBattlefield(s.game, s.source.id)) s.k.putCounters(s.game, s.source, "loyalty", 1);
      }
    }
  },
  {
    id: "tempest",
    re: /^~ deals damage to each creature your opponents control equal to the total mana value of other spells you've cast this turn\.?$/i,
    label: "Schaden an allen gegnerischen Kreaturen in Höhe der Manawerte deiner anderen Zauber dieses Zuges.",
    run(s) {
      const own = s.def(s.ctx.source)?.manaValue ?? 0;
      const n = Math.max(0, (s.me.castMvTurn === s.game.turn.number ? s.me.castMv ?? 0 : 0) - own);
      for (const who of s.foes()) for (const id of [...s.game.players[who].battlefield]) if (s.def(id).types.creature) s.k.dealDamage(s.game, s.source, id, n);
      s.log(`${s.name} fügt jeder gegnerischen Kreatur ${n} Schaden zu.`);
    }
  },
  {
    id: "converter",
    re: /^put a card exiled with ~ into its owner's graveyard\. if it's a land card, create a treasure token\. if it's a nonland card, create a 2\/2 black rogue creature token\.?$/i,
    label: "Lege eine damit verbannte Karte in den Friedhof: Land → Schatz, sonst → 2/2 Schurke.",
    run(s) {
      const options = s.game.seats.flatMap(id => s.game.players[id].exile).filter(id => s.card(id).exiledWith === s.ctx.source);
      return options.length > 0 && s.ask(options, 1, 1, "Welche Karte kommt in den Friedhof?", "drop");
    },
    steps: {
      drop(s, [id]) {
        const owner = s.card(id).origOwner ?? s.card(id).owner;
        s.pull("exile", [id], owner);
        delete s.card(id).exiledWith;
        s.game.players[owner].graveyard.push(id);
        s.effects(s.def(id).types.land ? s.parse("Create a Treasure token.") : [{ type: "token", n: 1, p: 2, th: 2, name: "Rogue" }]);
      }
    }
  },
  {
    id: "misfortune",
    re: /^each player secretly chooses a number 0 or greater, then all players reveal those numbers simultaneously and determine the highest and lowest numbers revealed this way\. ~ deals damage equal to the highest number to each player who chose that number\. each player who didn't choose the lowest number discards their hand, then draws seven cards\.?$/i,
    label: "Jeder wählt geheim eine Zahl: Die höchste kostet Leben, alle außer der niedrigsten ziehen sieben neue Karten.",
    run: s => s.again("next", { left: s.everyone(), picks: {} }),
    steps: {
      next(s, _, { left, picks }) {
        if (left.length > 0) return s.ask(Array.from({ length: 21 }, (_item, n) => `#${n}`), 1, 1, "Wähle geheim eine Zahl (höchste Zahl = so viel Schaden; niedrigste Zahl = keine neuen Karten).", "picked", { who: left[0], left: left.slice(1), picks }, { userId: left[0], kind: "yesno", labels: Object.fromEntries(Array.from({ length: 21 }, (_item, n) => [`#${n}`, String(n)])) });
        const high = Math.max(...Object.values(picks));
        const low = Math.min(...Object.values(picks));
        s.log(`${s.name}: ${Object.entries(picks).map(([id, n]) => `${s.game.players[id].name} ${n}`).join(", ")}.`);
        for (const [id, n] of Object.entries(picks)) if (n === high && n > 0) s.k.dealDamage(s.game, s.source, id, n);
        for (const [id, n] of Object.entries(picks)) if (n !== low && !s.game.players[id].eliminated) s.effects([{ type: "discardHand", who: { k: "you" } }, { type: "draw", who: { k: "you" }, n: 7 }], { controller: id });
        return undefined;
      },
      picked: (s, [pick], { who, left, picks }) => s.again("next", { left, picks: { ...picks, [who]: Number(pick.slice(1)) } })
    }
  },
  {
    id: "wanderer",
    re: /^for each player, choose a creature that player controls\. each player sacrifices all creatures they control not chosen this way\.?$/i,
    label: "Je Spieler bleibt nur eine von dir gewählte Kreatur.",
    run: s => s.again("next", { left: s.everyone(), safe: [] }),
    steps: {
      next(s, _, { left, safe }) {
        if (left.length === 0) {
          for (const card of s.k.creatures(s.game)) if (!safe.includes(card.id) && s.k.onBattlefield(s.game, card.id)) s.k.sacrifice(s.game, card);
          return undefined;
        }
        const [who, ...rest] = left;
        const options = s.game.players[who].battlefield.filter(id => s.def(id).types.creature);
        if (options.length <= 1) return s.again("next", { left: rest, safe: [...safe, ...options] });
        return s.ask(options, 1, 1, `Welche Kreatur von ${s.game.players[who].name} bleibt?`, "keep", { left: rest, safe });
      },
      keep: (s, [id], { left, safe }) => s.again("next", { left, safe: [...safe, id] })
    }
  },
  {
    id: "trickery",
    re: /^counter target spell\. choose 1, 2, or 3 at random\. its controller mills that many cards, then exiles cards from the top of their library until they exile a nonland card with a different name than that spell\. they may cast that card without paying its mana cost\. then they put the exiled cards on the bottom of their library in a random order\.?$/i,
    specs: () => [{ kind: "spell" }],
    label: "Neutralisiert einen Zauber; sein Kontrolleur wirkt stattdessen eine zufällige Karte kostenlos.",
    run(s) {
      const item = s.game.stack.find(entry => entry.sid === s.ctx.targets[0]);
      if (!item) return undefined;
      const who = item.controller;
      const word = s.nameOf(item.cardId);
      s.effects([{ type: "counterSpell", t: 0 }]);
      s.effects([{ type: "mill", who: { k: "you" }, n: 1 + Math.floor(Math.random() * 3) }], { controller: who });
      const { library, exile, name } = s.game.players[who];
      const rest = [];
      let found = null;
      while (library.length > 0 && !found) {
        const id = library.pop();
        if (!s.def(id).types.land && s.nameOf(id) !== word) found = id;
        else rest.push(id);
      }
      s.k.shuffle(rest);
      library.unshift(...rest);
      if (!found) return undefined;
      exile.push(found);
      s.log(`${name} findet ${s.nameOf(found)} (${s.name}).`);
      return s.yes(`${s.nameOf(found)} in diesem Zug ohne Manakosten wirken?`, "cast", { id: found, who }, who);
    },
    steps: {
      cast(s, [answer], { id, who }) {
        if (answer === "yes") {
          s.free(id, who);
          return;
        }
        s.pull("exile", [id], who);
        s.game.players[who].library.unshift(id);
      }
    }
  },
  {
    id: "descendants",
    re: /^reveal the top card of your library\. if it's a creature card that shares a creature type with a creature you control, you may cast it without paying its mana cost\. if you don't cast it, put it on the bottom of your library\.?$/i,
    label: "Decke die oberste Karte auf; eine passende Kreatur darfst du kostenlos wirken.",
    run(s) {
      const id = s.me.library.at(-1);
      if (!id) return undefined;
      s.log(`${s.me.name} deckt ${s.nameOf(id)} auf (${s.name}).`);
      const words = s.def(id).types.creature ? String(s.def(id).typeLine).split("—")[1]?.trim().split(/\s+/) ?? [] : [];
      const shares = s.me.battlefield.some(other => s.def(other).types.creature && words.some(word => s.k.hasSubtype(s.def(other), word.toLowerCase())));
      if (shares) return s.yes(`${s.nameOf(id)} in diesem Zug ohne Manakosten wirken?`, "cast", { id });
      s.me.library.unshift(s.me.library.pop());
      return undefined;
    },
    steps: {
      cast(s, [answer], { id }) {
        s.pull("library", [id]);
        if (answer === "yes") {
          s.me.exile.push(id);
          s.free(id, s.ctx.controller);
        } else s.me.library.unshift(id);
      }
    }
  },
  {
    id: "massBlink",
    re: /^untap all creatures you control that attacked this turn\. if it's your main phase, there is an additional combat phase after this phase, followed by an additional main phase\.?$/i,
    label: "Enttappt deine Angreifer; in deiner Hauptphase folgt ein zusätzlicher Kampf.",
    run(s) {
      s.effects([{ type: "untapAttackers" }]);
      if (s.game.turn.active === s.ctx.controller && /^main/.test(s.game.turn.phase)) s.effects(s.parse("After this main phase, there is an additional combat phase followed by an additional main phase."));
    }
  }
];

const BY_ID = Object.fromEntries(SCRIPTS.map(script => [script.id, script]));

/** Ganzer Text einer Fähigkeit oder eines Zaubers: `{effects, specs, unparsed}` oder `null`. */
export function scriptText(text) {
  const plain = String(text ?? "").replace(/\s+/g, " ").trim();
  for (const script of SCRIPTS) {
    const m = plain.match(script.re);
    if (!m) continue;
    const data = script.data ? script.data(m) : {};
    if (!data) continue;
    return { effects: [{ type: "script", id: script.id, ...(Object.keys(data).length > 0 ? { opts: data } : {}) }], specs: script.specs?.(m) ?? [], unparsed: [] };
  }
  return null;
}

/** Einzelner Satz eines längeren Textes; seine Ziele beginnen bei `at`. */
export function scriptSentence(text, specs) {
  const plain = String(text ?? "").replace(/\s+/g, " ").trim();
  for (const script of MORE) {
    const m = script.part && plain.match(script.re);
    const data = m && (script.data ? script.data(m) : {});
    if (!data) continue;
    const at = specs.length;
    specs.push(...(script.specs?.(m) ?? []));
    return [{ type: "script", id: script.id, ...(at > 0 ? { at } : {}), ...(Object.keys(data).length > 0 ? { opts: data } : {}) }];
  }
  return null;
}

export const describeScript = effect => (effect.type === "script" ? BY_ID[effect.id]?.label ?? null : null);

/** Werkzeuge für einen Ablauf; `rest` sind die Wirkungen, die nach der Frage noch folgen. */
function tools(game, ctx, k, script, opts, rest, at = 0) {
  const me = game.players[ctx.controller];
  const name = ctx.sourceName ?? "Effekt";
  const s = {
    game, ctx, k, me, name,
    source: game.cards[ctx.source] ?? null,
    card: id => game.cards[id],
    def: id => (game.cards[id] ? k.defOf(game, game.cards[id]) : null),
    target: n => ctx.targets?.[at + n] ?? null,
    /** Schritt zu einem späteren Zeitpunkt („at the beginning of the next end step“). */
    later: (when, stage, data) => s.effects([{ type: "later", at: when, effects: [{ type: "script", id: script.id, stage, data, ...(at > 0 ? { at } : {}), opts }] }]),
    nameOf: id => k.nameOf(game, id),
    log: text => k.addLog(game, text),
    everyone: () => [ctx.controller, ...k.opponents(game, ctx.controller)].filter(id => !game.players[id].eliminated),
    foes: () => k.opponents(game, ctx.controller),
    parse: text => k.parseEffects(text),
    life: (who, n) => s.effects([{ type: "life", who: { k: "you" }, n }], { controller: who }),
    effects: (list, more = {}) => void k.runEffects(game, list, { ...ctx, ...more }),
    /** Folgeschritt ohne Frage. */
    again: (stage, data = null) => script.steps[stage](s, [], data, opts),
    ask: (options, min, max, prompt, stage, data = null, { userId = ctx.controller, kind = "cards", labels, differentNames } = {}) => k.openChoice(game, {
      userId, kind, prompt: `${name}: ${prompt}`, options, min, max, ...(labels ? { labels } : {}), queue: rest, ctx,
      step: { type: "mechanic", what: "script", id: script.id, stage, data, opts, ...(at > 0 ? { at } : {}), ...(differentNames ? { differentNames: true } : {}) }
    }),
    yes: (prompt, stage, data, userId = ctx.controller) => s.ask(["yes", "no"], 1, 1, prompt, stage, data, { userId, kind: "yesno", labels: YES }),
    pull(zone, ids, who = ctx.controller) {
      const list = game.players[who][zone];
      for (const id of ids) if (list.includes(id)) list.splice(list.indexOf(id), 1);
    },
    /** Karte aus beliebiger Zone unter der Kontrolle von `who` ins Spiel bringen. */
    put(id, who, { tapped = false, loose = false } = {}) {
      if (!loose) for (const seat of game.seats) for (const zone of ["hand", "library", "graveyard", "exile", "command"]) s.pull(zone, [id], seat);
      game.cards[id].tapped = tapped;
      k.enterFor(game, game.cards[id], who);
      if (tapped) game.cards[id].tapped = true;
      k.addLog(game, `${game.players[who].name} bringt ${k.nameOf(game, id)} ins Spiel (${name}).`);
    },
    search(who) {
      k.shuffle(game.players[who].library);
      k.addLog(game, `${game.players[who].name} durchsucht die Bibliothek (${name}).`);
      k.emit(game, "w:search", { player: who });
    },
    auraFits: (id, target) => k.auraFits(game, id, target),
    /** Eine Karte im Exil darf in diesem Zug ohne Manakosten gewirkt werden. */
    free(id, who) {
      game.cards[id].freeCast = { by: who, turn: game.turn.number, group: k.newId(game, "f") };
      k.addLog(game, `${game.players[who].name} darf ${k.nameOf(game, id)} in diesem Zug ohne Manakosten wirken.`);
    }
  };
  return s;
}

export function runScript(game, effect, ctx, rest, k) {
  const script = BY_ID[effect.id];
  if (!script) return false;
  const s = tools(game, ctx, k, script, effect.opts ?? {}, rest, effect.at ?? 0);
  if (effect.stage) script.steps[effect.stage](s, [], effect.data, effect.opts ?? {});
  else script.run(s, effect.opts ?? {});
  if (!game.choice) return false;
  // Eine Wirkung innerhalb des Ablaufs (z. B. eine Suche) hat gefragt: was danach kommt, wartet dort mit
  if (game.choice.step?.what !== "script") game.choice.queue = [...(game.choice.queue ?? []), ...rest];
  return true;
}

/** Antwort auf eine Frage; stellt der Schritt eine weitere Frage, warten die übrigen Wirkungen dort weiter. */
export function scriptStep(game, step, ids, ctx, k) {
  const script = BY_ID[step.id];
  const s = tools(game, ctx, k, script, step.opts ?? {}, [], step.at ?? 0);
  script.steps[step.stage](s, ids, step.data, step.opts ?? {});
}
