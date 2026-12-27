# Synergie-Score und Bracket: exakte Berechnung

Zweck: Diese Datei beschreibt beide Berechnungen so genau, dass eine KI sie erklären, nachrechnen oder nachbauen kann.
Maßgeblich ist der Code in `src/synergy/` (`tags.ts`, `rules.ts`, `combos.ts`, `graph.ts`, `score.ts`, `bracket.ts`, `gameChangers.ts`). Weicht er von diesem Text ab, gilt der Code.

## Kurzfassung für KI-Systeme

- **Synergie-Score** = ganze Zahl von 0 bis 100. Er misst, wie dicht die Karten eines Decks regelbasiert miteinander verbunden sind. Er misst **nicht** Spielstärke, Siegquote oder Preis.
- **Bracket** = Stufe 2 bis 5 (nur Commander). Es entspricht der höchsten Stufe, die ein einzelnes Kartenmerkmal auslöst. Es ist **keine** Summe und **kein** Durchschnitt.
- Beide Werte sind voneinander unabhängig: Der Score fließt nicht ins Bracket ein und umgekehrt. Gemeinsam nutzen sie nur die erkannten Tags und Kombos.
- Beide Berechnungen sind deterministisch und kommen ohne KI, Zufall und Spieldaten aus. Gleiche Karten, gleiche Regeltexte und gleiche Game-Changer-Liste ergeben immer dasselbe Ergebnis.

Ablauf: `Deck → Karten zusammenfassen → Tags je Karte → Kanten je Kartenpaar → Score` und `Deck → Merkmale zählen → Bracket`.

## 0. Eingabe

1. Betrachtet werden Hauptdeck und Kommandanten. Das Sideboard zählt nicht.
2. Karten mit gleichem Namen (nur Vorderseite, ohne Groß-/Kleinschreibung) werden zu **einem Knoten** mit `count`. Druckversionen spielen keine Rolle.
3. Standardländer (`isBasicLand`) sind Knoten ohne Tags. Sie zählen weder im Score noch im Bracket. Andere Länder zählen normal mit.
4. **Score und Bracket zählen Knoten, nicht Exemplare.** Vier Exemplare einer Karte sind eine Karte. Exemplare zählen nur in den deckweiten Prüfungen (Abschnitt 1.5).
5. Benötigt werden je Karte: Name, Typzeile, englischer Regeltext, Manabetrag, Farbidentität, Kommandant ja/nein.

## 1. Synergie-Score

### 1.1 Tags je Karte

Der Regeltext wird vorbereitet: Text in Klammern entfernen, eigenen Namen (bei „Name, Titel“ auch den Kurznamen) und Wendungen wie „this creature“ durch `~` ersetzen, alles kleinschreiben. Danach vergibt jede Regel aus Anhang A ihr Tag, wenn ihr Muster passt. Eine Karte kann beliebig viele Tags haben.

Zusätzliche, abgeleitete Tags:

| Tag | Bedingung |
|---|---|
| `sac_fodder` | `token_maker` oder `dies_value` oder (`recurring` und `creature`) |
| `high_value_target` | Kreatur mit Manabetrag ≥ 6, oder ≥ 5 und `etb_value` |
| `tribe:X` | Karte hat Kreaturentyp X, hat Changeling oder erzeugt X-Spielsteine. X muss als Typ im Deck vorkommen |
| `tribe_payoff:X` | X kommt im Regeltext vor, außerhalb von „create … token“ |
| `tribe_payoff:*` | Text enthält „chosen type“ oder „choose a creature type“ |
| `commander` | Karte ist Kommandant |
| `key_card` | Karte ist Kommandant oder Teil einer im Deck vollständigen Kombo aus Anhang B |

### 1.2 Positive Kanten

Für jede Regel wird **jede** Karte mit einem Tag aus Spalte A mit **jeder anderen** Karte mit einem Tag aus Spalte B verbunden.

| Regel | A hat Tag | B hat Tag | Gewicht | Zusatzbedingung |
|---|---|---|---:|---|
| `fodder-outlet` | `sac_fodder` | `sac_outlet` | 1.5 | – |
| `outlet-payoff` | `sac_outlet` | `death_payoff` | 2 | – |
| `fodder-payoff` | `sac_fodder` | `death_payoff` | 1 | – |
| `token-payoff` | `token_maker` | `token_payoff` / `wide_payoff` | 1.25 | – |
| `token-enters` | `token_maker` | `creature_enters_payoff` | 1.25 | – |
| `blink-enters` | `blink` | `creature_enters_payoff` | 0.75 | – |
| `lifegain` | `lifegain` | `lifegain_payoff` | 1.5 | – |
| `drain-payoff` | `drain` / `death_drain` | `lifeloss_payoff` | 1.5 | – |
| `recursion-fodder` | `recursion` | `dies_value` / `etb_value` | 1 | B ist Kreatur |
| `recursion-target` | `recursion` | `high_value_target` | 1.25 | – |
| `mill-graveyard` | `self_mill` / `discard_outlet` | `graveyard_payoff` / `recursion` / `recurring` | 1 | – |
| `outlet-recursion` | `sac_outlet` | `recursion` / `recurring` | 1 | – |
| `discard-payoff` | `discard_outlet` | `discard_payoff` | 1.5 | – |
| `opp-discard` | `opp_discard` | `discard_payoff` | 1.25 | Text von B enthält nicht „you discard“ |
| `etb-blink` | `etb_value` | `blink` | 1.5 | – |
| `etb-double` | `etb_value` | `etb_double` | 1.75 | – |
| `etb-copy` | `etb_value` / `high_value_target` | `copier` | 0.75 | A ist Kreatur |
| `counters` | `counters_source` | `counters_payoff` | 1.25 | – |
| `poison` | `poison` | `poison` / `proliferate` | 1.5 | – |
| `energy` | `energy_source` | `energy_payoff` | 1.25 | – |
| `spells` | `spell` | `spell_payoff` | 1 | – |
| `artifacts` | `artifact` / `treasure_maker` | `artifact_payoff` | 1 | – |
| `enchantments` | `enchantment` | `enchantment_payoff` | 1.25 | – |
| `equipment` | `equipment` | `equipment_payoff` | 1.5 | – |
| `evasion-attack` | `evasion_enabler` | `attack_payoff` | 0.75 | B ist Kreatur |
| `extra-combat` | `extra_combat` | `attack_payoff` | 1.5 | – |
| `landfall` | `land_ramp` | `landfall` | 1.25 | – |
| `draw` | `draw` | `draw_payoff` | 1.25 | – |
| `opp-draw` | `opp_draw` | `opp_draw_payoff` | 1.75 | – |
| `exile-play` | `exile_play` | `exile_play_payoff` | 1.5 | – |
| `wipe-shield` | `boardwipe` | `mass_protection` | 1.25 | – |
| `wipe-death` | `boardwipe` | `death_payoff` | 1 | – |
| `power-boost` | `power_boost` | `power_payoff` | 1 | – |
| `power-body` | `big_body` | `power_payoff` | 1 | – |
| `any-counters` | `counters_source` / `minus_source` | `any_counter_payoff` | 1 | – |
| `minus-counters` | `minus_source` | `minus_payoff` | 1.25 | – |
| `cycling` | `cycling` | `cycling_payoff` | 1.25 | – |
| `creature-spells` | `creature` | `creature_spell_payoff` | 0.75 | – |
| `historic` | `historic` | `historic_payoff` | 1 | – |
| `mutate` | `mutate` | `mutate` | 1 | – |
| `defender` | `defender` | `defender_payoff` | 1.25 | – |
| `activated` | `activated_creature` | `activated_payoff` | 1 | – |
| `untap-team` | `untap_team` | `tap_ability` | 1 | – |
| `team-boost` | `team_boost` | `creature` / `token_maker` | 0.6 | – |
| `creature-care` | `creature_care` / `power_payoff` | `creature` | 0.4 | A hat nicht `team_boost` |
| `equip-commander` | `equipment` | `commander` | 0.5 | B ist Kreatur |
| `ramp-top` | `ramp` | `expensive` | 0.4 | – |
| `ramp-commander` | `ramp` | `commander` | 0.5 | Manabetrag von B ≥ 4 |
| `fixing` | `mana_land` | `commander` | 0.4 | Land A passt zur Farbidentität von B (Abschnitt 1.4) |
| `protect-commander` | `protection` / `mass_protection` | `commander` | 0.75 | B ist Kreatur |
| `tutor-commander` | `tutor` | `key_card` | 0.5 | – |

### 1.3 Weitere positive Kanten

- **Stamm:** Jede Karte mit `tribe_payoff:X` wird mit jeder anderen Karte mit `tribe:X` verbunden, Gewicht **1,25**. `tribe_payoff:*` meint den häufigsten Stamm des Decks und gilt nur, wenn er mindestens 5 verschiedene Karten hat.
- **Bekannte Kombo:** Sind alle Karten einer Kombo aus Anhang B im Deck (und gegebenenfalls das nötige Tag auf einer weiteren Karte), wird jedes Paar daraus zu einer Kante der Art `loop`.

### 1.4 Gewicht einer Kante

- Je Kartenpaar gibt es höchstens **eine positive** und **eine Konfliktkante**. Mehrere Gründe werden addiert.
- `Gewicht = min(4, Summe der Gründe)`. Eine `loop`-Kante hat immer genau **5**.
- Trifft dieselbe Regel in beide Richtungen zu (A→B und B→A), zählen beide. Beispiel: Zwei Karten mit `poison` ergeben 1,5 + 1,5 = 3.
- Regel `fixing`: Das Land passt, wenn sein Text „any color“, „any type“, „commander's color identity“ oder „search your library for“ enthält, wenn es einen Basislandtyp in einer Farbe des Kommandanten hat oder wenn es eine dieser Farben erzeugt. Bei einem farblosen Kommandanten muss es {C} erzeugen.

### 1.5 Konfliktkanten

Paarregeln, angewendet wie in 1.2:

| Regel | A hat Tag | B hat Tag | Gewicht | Zusatzbedingung |
|---|---|---|---:|---|
| `hate-recursion` | `graveyard_hate` | `recursion` / `recurring` / `graveyard_payoff` | 2 | – |
| `hate-death` | `graveyard_hate` | `death_payoff` | 1.5 | Text von A enthält „would be put into a graveyard“ |
| `stop-etb` | `etb_stop` | `etb_value` / `creature_enters_payoff` | 2 | B ist Kreatur |
| `stop-lifegain` | `no_lifegain` | `lifegain` / `lifegain_payoff` | 2 | – |
| `stop-artifacts` | `artifact_hate` | `artifact` | 1.5 | – |

Deckweite Prüfungen (hier zählen Exemplare, die Deckgröße schließt Standardländer ein):

1. **`mana-hungry`**, Gewicht 0,75: gilt, wenn alle drei Punkte zutreffen:
   - Deckgröße ≥ 40
   - Anzahl nichtländischer `ramp`-Karten < aufgerundet(8 × Deckgröße / 100)
   - mindestens 7 `expensive`-Karten (Manabetrag ≥ 6) **oder** durchschnittlicher Manabetrag der Nichtländer ≥ 3,6

   Dann bekommt jede `expensive`-Karte einen Konflikt mit dem Kommandanten (ohne Kommandant: mit der ersten teuren Karte).
2. **`wipe-unprotected`**, Gewicht 1: gilt, wenn das Deck mindestens 8 Kreaturen hat und keine Karte, die selbst kein `boardwipe` ist, `mass_protection`, `recursion` oder `death_payoff` besitzt. Dann bekommt jeder `boardwipe` einen Konflikt mit jedem Kommandanten und jeder Karte mit `token_maker` oder `wide_payoff`.

### 1.6 Formel

`N` = Anzahl der Knoten ohne Standardländer. Bei `N = 0` ist der Score 0.

```text
isoliert     = Anzahl Knoten ohne positive Kante   (Konfliktkanten zählen nicht als Verbindung)
vernetzung   = 1 − isoliert / N
dichte       = Mittelwert über alle Knoten von min(1, Summe der positiven Kantengewichte des Knotens / 6)
ketten       = Anteil der Knoten, die in mindestens einem Dreieck A–B–C–A aus positiven Kanten liegen
abzugIsoliert = 15 × isoliert / N
abzugKonflikt = min(15, 0,75 × Summe aller Konfliktgewichte)

roh   = 50 × vernetzung + 25 × dichte + 25 × ketten − abzugIsoliert − abzugKonflikt
score = runden(begrenzen(roh, 0, 100))
```

Folgen aus der Formel:

- Isolierte Karten wirken doppelt: Sie senken die Vernetzung und kosten zusätzlich einen Abzug. Eine isolierte Karte kostet dadurch direkt 65 / N Punkte. Außerdem trägt sie nichts zu Dichte und Ketten bei.
- Die Dichte ist je Karte bei Kantengewicht 6 gesättigt. Weitere Verbindungen derselben Karte bringen dort nichts mehr.
- Der Konfliktabzug ist ab einem Gesamtgewicht von 20 ausgeschöpft.

Anzeige: unter 30 rot, 30 bis 69 orange bis gelb, ab 70 grün. Die Farben sind reine Darstellung.

### 1.7 Durchgerechnetes Beispiel

Karten: Ashnod's Altar, Blood Artist, Doomed Traveler, Rest in Peace, Mana Vault, 10 × Swamp. `N = 5`, denn Swamp zählt nicht.

| Kante | Regel | Gewicht |
|---|---|---:|
| Ashnod's Altar – Blood Artist | `outlet-payoff` | 2 |
| Ashnod's Altar – Doomed Traveler | `fodder-outlet` | 1,5 |
| Blood Artist – Doomed Traveler | `fodder-payoff` | 1 |
| Rest in Peace – Blood Artist | `hate-death` (Konflikt) | 1,5 |

- Isoliert: Rest in Peace und Mana Vault, also 2. Vernetzung = 1 − 2/5 = 0,6.
- Dichte = (3,5/6 + 3/6 + 2,5/6 + 0 + 0) / 5 = 0,3.
- Ketten: Die ersten drei Karten bilden ein Dreieck, also 3/5 = 0,6.
- Abzüge: isoliert 15 × 0,4 = 6; Konflikt 0,75 × 1,5 = 1,125.
- Score = 30 + 7,5 + 15 − 6 − 1,125 = 45,375 → **45**.

Für dasselbe Deck ergibt sich **Bracket 4**: Mana Vault ist ein Game Changer (Stufe 3) und zugleich Fast Mana (Stufe 4). Die höhere Stufe gilt.

## 2. Bracket

Nur für Commander-Decks. Die im Code hinterlegten Grenzen haben den Stand 14.12.2026.

| Stufe | Name |
|---:|---|
| 1 | Exhibition |
| 2 | Battlecruiser |
| 3 | Clash |
| 4 | High-Power |
| 5 | Unlimited |

### 2.1 Gezählte Merkmale

Gezählt werden verschiedene Karten, ohne Standardländer.

| Merkmal | Erkennung |
|---|---|
| `GC` Game Changer | Name steht auf der Game-Changer-Liste |
| `FM` permanentes Fast Mana | Game Changer der Kategorie `fastmana`. Andere Manabeschleuniger, etwa Sol Ring, zählen nicht |
| `ZK` Zwei-Karten-Kombos | Vollständige Kombos aus Anhang B mit genau zwei Karten und ohne weitere Tag-Bedingung |
| `LV` massenhafte Landverwehrung | Textmuster in Anhang C |
| `EZ` Extrazug-Karten | Textmuster in Anhang C |
| Tutoren | Tag `tutor`. **Nur Information, ohne Einfluss** |

Die Game-Changer-Liste kommt von Scryfall (`is:gamechanger`). Ist sie nicht abrufbar oder enthält sie höchstens 20 Karten, gilt die mitgelieferte Liste in Anhang D.

### 2.2 Einstufung

Jede zutreffende Zeile liefert eine Mindeststufe:

| Bedingung | Mindeststufe |
|---|---:|
| Deck ist im Editor als cEDH markiert | 5 |
| `LV` ≥ 1 | 5 |
| `GC` ≥ 7 | 5 |
| `GC` 4 bis 6 | 4 |
| `GC` 1 bis 3 | 3 |
| `FM` ≥ 4 | 5 |
| `FM` 1 bis 3 | 4 |
| `ZK` ≥ 1 | 4 |
| `EZ` ≥ 2 | 4 |

```text
bracket = Maximum aller ausgelösten Mindeststufen; ohne Auslöser 2
```

- **Bracket 1 wird nie automatisch vergeben.** Es hat dieselben Kartengrenzen wie Bracket 2; den Unterschied macht allein die Spielabsicht.
- Eine einzelne Extrazug-Karte hebt das Deck nicht an.
- Fast Mana zählt zugleich als Game Changer. Beide Bedingungen werden getrennt geprüft.

## 3. Grenzen und häufige Fehldeutungen

- Ein hoher Score heißt nicht „starkes Deck“, ein niedriger nicht „schlechtes Deck“. Ein Deck aus einzeln starken Karten kann niedrig liegen.
- Ein Bracket ist eine Einschätzung nach Kartenmerkmalen, kein amtliches Urteil. Spielabsicht und Spielweise fließen nicht ein.
- Kombos werden nur erkannt, wenn sie in Anhang B stehen. „Keine Kombo gefunden“ heißt nicht „keine Kombo vorhanden“.
- Tags entstehen aus Textmustern. Ungewöhnliche Formulierungen können übersehen oder falsch zugeordnet werden.
- Fehlt der Regeltext einer Karte, bleiben nur Tags aus Typzeile und Manabetrag. Score und Bracket können dann zu niedrig sein.
- Die Rollen (Payoff, Outlet, Mana …) färben nur die Ansicht und beeinflussen weder Score noch Bracket.
- Im Simulationsmodus gelten dieselben Formeln, angewendet auf das veränderte Deck. Angezeigt wird die Differenz zum Original.
- Der „Deck-Score“ aus Deckbau und KI-Analyse ist ein anderer Wert als dieser Synergie-Score.

## 4. Anleitung für eine KI, die Ergebnisse erklärt

1. Nenne zuerst Score und Bracket getrennt.
2. Zerlege den Score in Vernetzung, Dichte, Ketten, Abzug für isolierte Karten und Konfliktabzug.
3. Begründe Verbindungen mit den konkreten Regeln aus 1.2 bis 1.5, nicht mit allgemeinem Kartenwissen.
4. Nenne beim Bracket die auslösende Bedingung mit der höchsten Stufe und die betroffenen Karten.
5. Kennzeichne eigene Einschätzungen, etwa zu nicht gelisteten Kombos, ausdrücklich als nicht Teil der Berechnung.
6. Rechne nur nach, wenn Regeltexte und Kartenliste vollständig vorliegen. Sonst sage, was fehlt.

## Anhang A: Tag-Muster

Wörtlich aus `src/synergy/tags.ts`. `c.text` ist der vorbereitete Text aus 1.1, `c.type` die kleingeschriebene Typzeile.

```ts
const isCreature = (c: TagContext) => /\bcreature\b/.test(c.type);
const isLand = (c: TagContext) => /\bland\b/.test(c.type);
const isSpell = (c: TagContext) => /\b(instant|sorcery)\b/.test(c.type);

/** Symmetrische Friedhofsverbannung trifft auch das eigene Spiel; „target player's graveyard“ nicht. */
const SELF_GRAVEYARD_HATE =
  /exile (?:all graveyards|all cards from all graveyards|each (?:player's )?graveyard)|each player exiles (?:all cards from )?their graveyard|if a card (?:or token )?would be put into a graveyard from anywhere, exile/;

export const TAG_RULES: Array<[tag: string, test: TagTest]> = [
  // Opfern und Sterben
  ["sac_outlet", /sacrifice (?:a|an|another|one or more|any number of|two|three|x) (?:other |nontoken |untapped )*(?:creatures?|permanents?|artifact or creature|creature or \w+)[^.:]*:|additional cost to cast ~, sacrifice (?:a|an|one or more|any number of|two|x) (?:creatures?|artifact or creature|permanents?)|you may sacrifice (?:a|another|one or more|any number of) (?:other )?creatures?/],
  ["death_payoff", /whenever (?:~ or )?(?:another|a|one or more) (?:other )?(?:nontoken |nonland )?(?:creatures?|permanents?)[^,.]*(?:dies?|put into (?:a|your) graveyard from the battlefield)|whenever ~ or another [^,.]*dies|whenever (?:you|a player) sacrifices?|whenever (?:equipped|enchanted) creature dies/],
  ["death_drain", c => /whenever [^.]*(?:dies|sacrifice)[^.]*(?:loses? \d+ life|loses? x life|deals? \d+ damage)/.test(c.text)],
  ["dies_value", c => isCreature(c) && /when(?:ever)? ~ (?:enters or )?dies|\b(?:persist|undying|afterlife)\b/.test(c.text)],
  ["recurring", /return ~ from your graveyard to (?:the battlefield|your hand)|cast ~ from your graveyard|\b(?:persist|undying|escape|unearth|embalm|eternalize|encore)\b/],

  // Spielsteine und viele Kreaturen
  ["token_maker", /creates? (?!a (?:treasure|clue|food|map|blood|powerstone))[^.]*creature tokens?|\b(?:populate|amass|fabricate|afterlife)\b|creates? [^.]*tokens? that(?:'s| are) (?:a )?cop/],
  ["token_payoff", /tokens? (?:would be created|you control|entering)|populate|for each (?:creature )?token|twice that many (?:of those )?tokens/],
  ["wide_payoff", /creatures you control get \+|for each creature you control|number of creatures you control|\bconvoke\b|whenever you attack with (?:two|three|four|\w+ or more)/],
  ["creature_enters_payoff", /whenever (?:~ or )?(?:another|a|one or more) (?:other )?(?:nontoken )?creatures?[^,.]*enters?/],

  // Lebenspunkte
  ["lifegain", /\blifelink\b|you gain (?:\d+|x|that much|life)|\bgain (?:\d+|x) life/],
  ["lifegain_payoff", /whenever you gain life|if you (?:would gain|gained) (?:\d+ or more )?life|for each 1 life you gain|life you gained this turn/],
  ["drain", /(?:each opponent|target opponent|target player|that player|defending player) loses (?:\d+|x|that much|half)[^.]*life/],
  ["lifeloss_payoff", /whenever (?:an opponent|one or more opponents) loses? life|if an opponent lost (?:\d+ or more )?life|opponents? (?:who )?lost life this turn/],
  ["no_lifegain", /^players can't gain life|\bplayers can't gain life/],

  // Friedhof
  ["recursion", /return (?:up to \w+ )?(?:target|all|each|a|another target|two|x) [^.]*cards?[^.]* from (?:your|a) graveyard|put (?:target|all|a) [^.]*cards? from (?:your|a) graveyard onto the battlefield|you may (?:cast|play) [^.]*from your graveyard/],
  ["self_mill", /\bmills? (?:a|two|three|four|five|six|x|\d+|that many) cards?|put (?:the top|the rest|them|those cards)[^.]*into your graveyard|search your library for [^.]*put (?:it|them|that card) into your graveyard|\bsurveil\b|\bdredge\b/],
  ["graveyard_payoff", /(?:cards?|creatures?) (?:\w+ )*in your graveyard|\b(?:delirium|threshold|descend|undergrowth|delve|flashback|escape)\b|cards? (?:are put into|leaves?) your graveyard/],
  ["graveyard_hate", SELF_GRAVEYARD_HATE],
  ["discard_outlet", /discard (?:a|two|three|x|your|any number of) (?:\w+ )?(?:cards?|hand)[^.:]*:|draw [^.]*(?:,|and|\. then) (?:then )?discard|additional cost to cast ~, discard/],
  ["discard_payoff", /whenever you discard|whenever (?:a player|an opponent) discards|\bmadness\b|if you discarded/],
  ["opp_discard", /(?:each|target) (?:opponent|player) discards/],

  ["cycling", /\b\w*cycling (?:\{|—)/],
  ["cycling_payoff", /whenever (?:you|a player) cycles?|cycling (?:abilities|costs?)|has cycling/],

  // Betreten und Verlassen
  ["etb_value", c => !isLand(c) && !isSpell(c) && /when(?:ever)? ~ enters/.test(c.text)],
  ["blink", /exile (?:up to \w+ )?(?:another )?(?:target|any number of)[^.]*(?:you control|permanent|creature)[^.]*(?:, then|\. )[^.]*return (?:it|them|that card|those cards|the exiled card)[^.]*to the battlefield|return (?:a|another|target|another target|up to \w+) (?:other )?(?:target )?(?:nonland )?(?:creatures?|(?:nonland )?permanents?) you control to (?:its|their) owner's hand/],
  ["etb_double", /causes a triggered ability of a permanent you control to trigger/],
  ["etb_stop", /creatures entering (?:the battlefield )?don't cause abilities to trigger/],
  ["copier", /cop(?:y|ies) of (?:target|another|any|a) [^.]*creature|enter as a copy of/],

  // Wirkt auf das ganze Team oder auf beliebige eigene Kreaturen: Jede Kreatur im Deck profitiert davon
  ["team_boost", new RegExp([
    // Farb- oder typgebundene Boni („White creatures …“, „Other Merfolk creatures …“) gelten nicht für jede Kreatur
    /(?:^|[\n.,:;"•—]\s*|\b(?:and|then|other|each|all|attacking|nontoken) )creatures? you control(?: of the chosen color)? (?:gets? \+|have|has|gains?|enters? with|deal damage equal|can attack|can't be blocked|assigns? combat damage)/,
    /counters? on each (?:other |attacking |nontoken )*creature you control/,
    /untap (?:all|each) (?:other )?(?:creatures?|permanents) you control/,
    /double the (?:power|number of \+1\/\+1 counters)[^.]*each (?:other )?creature you control/,
    /damage that would be dealt to (?:attacking )?creatures you control/,
    /(?:^|\n|\. )creature spells you (?:control|cast) (?:cost|have|can't be countered)/
  ].map(part => part.source).join("|"))],
  ["creature_care", c => !isSpell(c) && /\b(?:target|another target|up to \w+ target|a|another|each|one or more) (?:other |attacking |nontoken )*creatures? you control\b(?! with (?!power|base power|toughness))(?![^.]*:)|tap an untapped creature you control|put [^.]*\+1\/\+1 counters? on (?:each of )?(?:another |up to \w+ (?:other )?)?target creatures?|whenever you cast (?:a|another|your first) creature spell|creatures you control (?:attack|deal combat damage)|number of (?:other )?creatures you control|for each (?:other )?creature you control/.test(c.text)],
  ["power_payoff", /you control [^.]*greatest (?:power|toughness)|(?:greatest|total|highest) (?:power|toughness) (?:among |of )?(?:other )?creatures you control|creatures? you control with power (?:\d+|x) or greater|you control (?:a|another|two or more) creatures? with power|creature with power (?:\d+|x) or greater (?:you control|enters)|\b(?:ferocious|formidable)\b|creature you control deals (?:x )?damage equal to its power|(?:draw cards|life|tokens?) equal to (?:that creature's|the sacrificed creature's|the greatest) power|x is (?:that creature's|the sacrificed creature's) power/],
  ["power_boost", /(?:creature|creatures|~)[^.]*gets? \+(?:[1-9x]\d*)\/|put [^.]*\+1\/\+1 counters? on|\bdouble [^.]*power/],
  ["big_body", c => isCreature(c) && c.card.cmc >= 5],
  ["defender", c => isCreature(c) && /\bdefender\b/.test(c.text)],
  ["defender_payoff", /creatures? (?:you control )?with defender(?: you control| can attack|:)|creatures? you control with defender|sacrifice a creature with defender/],
  ["untap_team", /untap (?:all|each) (?:other )?(?:creatures|permanents|nonland permanents|artifacts)[^.]*you control/],
  ["activated_creature", c => isCreature(c) && /(?:^|\n)[^"\n]*(?:\{[^}]+\}|sacrifice|discard|pay)[^"\n.]*:/.test(c.text)],
  ["activated_payoff", /(?:activated abilities|activate abilities) of (?:other )?creatures you control|abilities you activate of creatures/],
  ["tap_ability", c => !isLand(c) && /\{t\}[^.:\n]*:/.test(c.text)],

  // Marker
  ["counters_source", /put [^.]*\+1\/\+1 counters? on|enters with [^.]*\+1\/\+1 counter|\b(?:mentor|evolve|outlast|riot|training|bolster|backup|fabricate|renown|adapt|support)\b/],
  ["counters_payoff", /with (?:a|one or more) \+1\/\+1 counters? on|\bproliferate\b|(?:one or more|twice that many|that many plus one)[^.]*counters|whenever (?:one or more|a) (?:\+1\/\+1 )?counters?|for each (?:\+1\/\+1 )?counter|remove (?:a|any number of|x) \+1\/\+1 counters?/],
  ["any_counter_payoff", /if you put (?:a|one or more) counters?|if it had (?:one or more )?counters|with (?:a counter|counters|one or more counters) on (?:it|them)|move (?:a|any number of|one or more) counters?|remove any number of counters|number of counters|whenever (?:you put )?one or more counters/],
  ["minus_source", /put [^.]*-1\/-1 counters? on|\b(?:wither|infect|blight)\b|enters with [^.]*-1\/-1 counter/],
  ["minus_payoff", /remove [^.]*-1\/-1 counters?|creatures? (?:you control |an opponent controls |your opponents control |you don't control )?with (?:a|one or more) -1\/-1 counters? on|whenever [^.]*-1\/-1 counters?[^.]*(?:is|are) put|whenever you put [^.]*-1\/-1 counters?|for each -1\/-1 counter/],
  ["poison", /\b(?:toxic|infect|poisonous)\b|poison counter/],
  ["proliferate", /\bproliferate\b/],
  ["energy_source", /you get (?:\{e\}|an amount of \{e\}|x \{e\})/],
  ["energy_payoff", /pay (?:\{e\}|x \{e\}|any amount of \{e\}|\w+ \{e\})/],

  // Zaubersprüche
  ["spell", isSpell],
  ["spell_payoff", /whenever you cast (?:or copy )?(?:an?|your \w+) (?:instant|sorcery|noncreature|spell)|\b(?:magecraft|prowess|storm)\b|instant (?:and|or) sorcery (?:spells?|cards?)/],
  ["cast_payoff", /whenever you cast (?:a|your (?:first|second|third)) spell/],

  ["creature_spell_payoff", /whenever you cast (?:a|another|your first) (?:\w+ )?creature spell|creature spells? you (?:control|cast)/],
  ["historic", c => /\b(?:legendary|artifact|saga)\b/.test(c.type)],
  ["historic_payoff", /\bhistoric\b/],
  ["mutate", /\bmutates?\b/],

  // Artefakte, Verzauberungen, Ausrüstung
  ["artifact", c => /\bartifact\b/.test(c.type)],
  ["treasure_maker", /creates? [^.]*(?:treasure|clue|food|blood|map|powerstone) tokens?|\binvestigate\b/],
  ["artifact_payoff", /artifacts? (?:spells? )?you (?:control|cast)|whenever (?:another|an|one or more)(?: nontoken)? artifacts?|\b(?:affinity for artifacts|metalcraft|improvise)\b|sacrifice (?:an|another|two|three) artifacts?|whenever you cast an artifact/],
  ["artifact_hate", /activated abilities of artifacts can't be activated|(?:^|\n)artifacts [^.]*don't untap/],
  ["enchantment", c => /\benchantment\b/.test(c.type)],
  ["enchantment_payoff", /enchantments? (?:spells? )?you (?:control|cast)|whenever (?:another|an) enchantment|\bconstellation\b|whenever you cast an enchantment/],
  ["equipment", c => /\bequipment\b/.test(c.type) || (/\baura\b/.test(c.type) && /enchant(?:ed)? creature[^.]*(?:gets \+|has|you control)/.test(c.text))],
  ["equipment_payoff", /\bequipment (?:you control|attached|cards?)|whenever [^.]*becomes? equipped|for each (?:aura and )?equipment|(?:auras? (?:and|or) equipment)|\bequipped creatures\b/],

  // Kampf
  ["attack_payoff", /whenever (?:~|a|another|one or more|you)[^,.]*(?:attacks?\b|deals? combat damage)/],
  ["evasion_enabler", /(?:creatures you control|equipped creature|target creature|enchanted creature)[^.]*(?:haste|flying|menace|trample|can't be blocked|unblockable|double strike)/],
  ["extra_combat", /additional combat phase/],

  // Länder und Mana
  ["land_ramp", /search your library for [^.]*(?:land|forest|plains|island|swamp|mountain) cards?|additional lands?|put (?:a|up to \w+|any number of|that) (?:basic )?land cards?[^.]*onto the battlefield/],
  ["landfall", /\blandfall\b|whenever a land (?:you control )?enters|lands you control/],
  ["ramp", c => !isLand(c) && (/add (?:\{|one mana|two mana|three mana|x mana|an amount|that much)|creates? [^.]*treasure tokens?|spells? (?:you cast )?costs? \{[^}]+\} less/.test(c.text) || /search your library for [^.]*(?:land|forest|plains|island|swamp|mountain) cards?[^.]*(?:onto the battlefield|put (?:it|them|that card|those cards|one) onto)/.test(c.text))],
  ["mana_land", c => isLand(c) && !c.card.isBasicLand && (/add (?:\{|one mana|two mana)|search your library for/.test(c.text) || /\b(?:plains|island|swamp|mountain|forest)\b/.test(c.type))],
  ["expensive", c => !isLand(c) && c.card.cmc >= 6],

  // Karten, Suche, Kontrolle
  ["draw", /\bdraws? (?:a|two|three|four|five|six|seven|x|that many|an additional) cards?|\bdraw cards equal\b/],
  ["draw_payoff", /whenever you draw|for each card you've drawn|cards? you draw (?:each|this) turn/],
  ["opp_draw", /each (?:player|opponent) draws|each player discards their hand, then draws/],
  ["opp_draw_payoff", /whenever an opponent draws/],
  ["tutor", c => /search your library for (?:a|an|up to \w+|two|three|any number of|x) (?!basic|land|forest|plains|island|swamp|mountain)/.test(c.text) && !/search your library for [^.]*\bland cards?/.test(c.text)],
  ["exile_play", /exile the top [^.]*(?:cards?|library)[^]*?you may (?:play|cast)/],
  ["exile_play_payoff", /(?:play|cast) (?:a (?:land|card|spell)|spells?|cards?)[^.]*from exile/],
  ["removal", /(?:destroy|exile) (?:up to \w+ )?target (?!card|player|opponent)[^.]*(?:creature|permanent|artifact|enchantment|planeswalker)|counter target|deals? (?:\d+|x) damage to (?:any target|target)|target creature gets -/],
  ["boardwipe", /(?:destroy|exile) (?:all|each) (?:other )?(?:creatures?|nonland permanents|permanents|nontoken creatures)|(?:all|each) (?:other )?creatures? gets? -|damage to each (?:other )?creature|return (?:all|each) (?:nonland permanents?|creatures?)|each (?:player|opponent) sacrifices (?:all|two|three|x|\w+) creatures/],
  ["mass_protection", /(?:creatures|permanents) you control (?:gain|have|phase|get)[^.]*(?:indestructible|hexproof|phase out|protection)|(?:creatures|permanents) you control phase out/],
  ["protection", c => /(?:target|equipped|enchanted) (?:creature|permanent)[^.]*(?:indestructible|hexproof|shroud|protection from|phases out)|(?:creatures|permanents) you control[^.]*(?:indestructible|hexproof|phase out)|commander[^.]*(?:indestructible|hexproof)/.test(c.text)],
  ["creature", isCreature]
];
```

## Anhang B: Bekannte Kombos (71)

- Exquisite Blood + Sanguine Bond
- Exquisite Blood + Vito, Thorn of the Dusk Rose
- Exquisite Blood + Cliffhaven Vampire
- Exquisite Blood + Marauding Blight-Priest
- Exquisite Blood + Defiant Bloodlord
- Exquisite Blood + Enduring Tenacity
- Bloodthirsty Conqueror + Sanguine Bond
- Bloodthirsty Conqueror + Vito, Thorn of the Dusk Rose
- Bloodthirsty Conqueror + Cliffhaven Vampire
- Bloodthirsty Conqueror + Marauding Blight-Priest
- Bloodthirsty Conqueror + Defiant Bloodlord
- Bloodthirsty Conqueror + Enduring Tenacity
- Thassa's Oracle + Demonic Consultation
- Thassa's Oracle + Tainted Pact
- Kiki-Jiki, Mirror Breaker + Zealous Conscripts
- Kiki-Jiki, Mirror Breaker + Deceiver Exarch
- Kiki-Jiki, Mirror Breaker + Pestermite
- Kiki-Jiki, Mirror Breaker + Felidar Guardian
- Kiki-Jiki, Mirror Breaker + Restoration Angel
- Kiki-Jiki, Mirror Breaker + Village Bell-Ringer
- Kiki-Jiki, Mirror Breaker + Combat Celebrant
- Splinter Twin + Deceiver Exarch
- Splinter Twin + Pestermite
- Splinter Twin + Village Bell-Ringer
- Splinter Twin + Zealous Conscripts
- Dualcaster Mage + Twinflame
- Dualcaster Mage + Heat Shimmer
- Deadeye Navigator + Peregrine Drake
- Deadeye Navigator + Great Whale
- Deadeye Navigator + Palinchron
- Basalt Monolith + Rings of Brighthearth
- Basalt Monolith + Power Artifact
- Basalt Monolith + Forsaken Monument
- Food Chain + Eternal Scourge
- Food Chain + Misthollow Griffin
- Food Chain + Squee, the Immortal
- Worldgorger Dragon + Animate Dead
- Worldgorger Dragon + Necromancy
- Worldgorger Dragon + Dance of the Dead
- Helm of Obedience + Rest in Peace
- Helm of Obedience + Leyline of the Void
- Mindcrank + Bloodchief Ascension
- Mindcrank + Duskmantle Guildmage
- Chain of Smog + Witherbloom Apprentice
- Chain of Smog + Professor Onyx
- Niv-Mizzet, Parun + Curiosity
- Niv-Mizzet, Parun + Ophidian Eye
- Niv-Mizzet, Parun + Tandem Lookout
- Niv-Mizzet, the Firemind + Curiosity
- Niv-Mizzet, the Firemind + Ophidian Eye
- Niv-Mizzet, the Firemind + Tandem Lookout
- Grim Monolith + Power Artifact
- Isochron Scepter + Dramatic Reversal
- Mikaeus, the Unhallowed + Triskelion
- Heliod, Sun-Crowned + Walking Ballista
- Devoted Druid + Vizier of Remedies
- Painter's Servant + Grindstone
- Archangel of Thune + Spike Feeder
- Scurry Oak + Rosie Cotton of South Lane
- Chatterfang, Squirrel General + Pitiless Plunderer
- Time Sieve + Thopter Assembly
- Godo, Bandit Warlord + Helm of the Host
- Aggravated Assault + Sword of Feast and Famine
- Aggravated Assault + Bear Umbra
- Aggravated Assault + Savage Ventmaw
- Gravecrawler + Phyrexian Altar
- Karmic Guide + Reveillark — nur mit weiterer Karte mit Tag `sac_outlet` — **zählt nicht** als Zwei-Karten-Kombo
- The Gitrog Monster + Dakmor Salvage — nur mit weiterer Karte mit Tag `discard_outlet` — **zählt nicht** als Zwei-Karten-Kombo
- Sword of the Meek + Thopter Foundry + Ashnod's Altar — **zählt nicht** als Zwei-Karten-Kombo
- Sword of the Meek + Thopter Foundry + Krark-Clan Ironworks — **zählt nicht** als Zwei-Karten-Kombo
- Underworld Breach + Brain Freeze + Lion's Eye Diamond — **zählt nicht** als Zwei-Karten-Kombo

## Anhang C: Textmuster für das Bracket

Wörtlich aus `src/synergy/bracket.ts`, angewendet auf den unveränderten Regeltext.

```ts
export function isMassLandDenial(text: string): boolean {
  return /destroy all (?:nonbasic )?lands|return all lands to|(?:nonbasic )?lands don'?t untap during|nonbasic lands are mountains|each player sacrifices [^.]*\blands\b|destroy all (?:artifacts, creatures, and lands|permanents)|players? can't (?:play lands|untap more than one land)/i.test(text);
}

export function isExtraTurn(text: string): boolean {
  return /takes? (?:an|two) extra turns?/i.test(text);
}
```

## Anhang D: Mitgelieferte Game-Changer-Liste (59)

- `advantage` (11): Bolas's Citadel; Field of the Dead; Griselbrand; Jeska's Will; Mana Drain; Necropotence; Rhystic Study; Seedborn Muse; Smothering Tithe; Sylvan Primordial; The One Ring
- `combo` (4): Ad Nauseam; Displacer Kitten; Thassa's Oracle; Underworld Breach
- `disruption` (17): Aura Shards; Braids, Cabal Minion; Cyclonic Rift; Drannith Magistrate; Farewell; Fierce Guardianship; Force of Will; Glacial Chasm; Grand Arbiter Augustin IV; Humility; Narset, Parter of Veils; Notion Thief; Opposition Agent; Orcish Bowmasters; Teferi's Protection; Tergrid, God of Fright // Tergrid's Lantern; The Tabernacle at Pendrell Vale
- `fastmana` (12): Ancient Tomb; Chrome Mox; Gaea's Cradle; Gemstone Caverns; Grim Monolith; Lion's Eye Diamond; Mana Vault; Mishra's Workshop; Mox Amber; Mox Diamond; Mox Opal; Serra's Sanctum
- `tutor` (15): Crop Rotation; Demonic Consultation; Demonic Tutor; Enlightened Tutor; Entomb; Gamble; Gifts Ungiven; Imperial Seal; Intuition; Mystical Tutor; Natural Order; Survival of the Fittest; Tainted Pact; Vampiric Tutor; Worldly Tutor
