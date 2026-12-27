# Synergie-Score, Bracket und „Läuft rund“: exakte Berechnung

Zweck: Diese Datei beschreibt die Berechnungen so genau, dass eine KI sie erklären, nachrechnen oder nachbauen kann.
Maßgeblich ist der Code in `src/synergy/` (`tags.ts`, `rules.ts`, `combos.ts`, `graph.ts`, `score.ts`, `events.ts`, `utility.ts`, `bracket.ts`, `gameChangers.ts`, `manaProfile.ts`, `goldfish.ts`, `goldfishReport.ts`). Weicht er von diesem Text ab, gilt der Code.

## Kurzfassung für KI-Systeme

- **Synergie-Score** = ganze Zahl von 0 bis 100. Er misst, wie viele Karten eines Decks nachweisbar am selben Plan arbeiten. Er misst **nicht** Spielstärke, Siegquote oder Preis.
- **Bracket** = Stufe 2 bis 5 (nur Commander). Es entspricht der höchsten Stufe, die ein einzelnes Kartenmerkmal auslöst. Es ist **keine** Summe und **kein** Durchschnitt.
- **„Läuft rund“** = Anteil von 5.000 simulierten Spielen ohne Gegner, in denen das Deck ohne größere Probleme startet (nur Commander, Abschnitt 5). Es ist **keine** Siegchance.
- Score und Bracket sind voneinander unabhängig: Der Score fließt nicht ins Bracket ein und umgekehrt. Gemeinsam nutzen sie nur die erkannten Tags und Kombos.
- Alle Berechnungen sind deterministisch und kommen ohne KI und Spieldaten aus. Die Testspiele nutzen feste Zufallsfolgen. Gleiche Karten, gleiche Regeltexte und gleiche Game-Changer-Liste ergeben immer dasselbe Ergebnis.

Ablauf: `Deck → Karten zusammenfassen → Tags und Ereignisse → Kanten → Themen → Score` und `Deck → Merkmale zählen → Bracket`.

## 0. Eingabe

1. Betrachtet werden Hauptdeck und Kommandanten. Das Sideboard zählt nicht.
2. Karten mit gleichem Namen (nur Vorderseite, ohne Groß-/Kleinschreibung) werden zu **einem Knoten** mit `count`. Druckversionen spielen keine Rolle.
3. Standardländer (`isBasicLand`) sind Knoten ohne Tags. Sie zählen weder im Score noch im Bracket. Andere Länder zählen im Score nur, wenn sie zum Deckplan beitragen.
4. **Score und Bracket zählen Knoten, nicht Exemplare.** Vier Exemplare einer Karte sind eine Karte. Exemplare zählen nur in den deckweiten Konflikten (1.6) und bei der Grundversorgung (1.7).
5. Benötigt werden je Karte: Name, Typzeile, englischer Regeltext, Manabetrag, Farbidentität, bei Kreaturen die Stärke, Kommandant ja/nein.

## 1. Synergie-Score (Version 2)

### 1.1 Tags je Karte

Der Regeltext wird vorbereitet: Text in Klammern entfernen, eigenen Namen (bei „Name, Titel“ auch den Kurznamen) und Wendungen wie „this creature“ durch `~` ersetzen, alles kleinschreiben. Danach vergibt jede Regel aus Anhang A ihr Tag, wenn ihr Muster passt. Eine Karte kann beliebig viele Tags haben. Spielsteine, die ein anderer Spieler bekommt („its controller creates …“), zählen nicht.

Zusätzliche, abgeleitete Tags:

| Tag | Bedingung |
|---|---|
| `sac_outlet` | Karte kann eigene Permanents opfern, die keine Länder sind |
| `sac_fodder` | erzeugt Kreaturenspielsteine, stirbt gern oder kehrt als Kreatur zurück |
| `opp_sac` | lässt Gegner oder alle Spieler opfern |
| `death_payoff` | reagiert auf Sterben, Opfern oder Verlassen des Spiels |
| `dies_payoff` | wie `death_payoff`, aber nur bei Sterben |
| `high_value_target` | Kreatur mit Manabetrag ≥ 6, oder ≥ 5 und `etb_value` |
| `tribe:X` | Karte hat Kreaturentyp X, hat Changeling oder erzeugt X-Spielsteine. X muss als Typ im Deck vorkommen |
| `tribe_payoff:X` | X kommt im Regeltext vor, außerhalb von „create … token“ |
| `tribe_payoff:*` | Text enthält „chosen type“ oder „choose a creature type“ |
| `commander` | Karte ist Kommandant |
| `key_card` | Karte ist Kommandant oder Teil einer im Deck vollständigen Kombo aus Anhang B |

`big_body` nutzt die aufgedruckte Stärke (≥ 4). Fehlt sie oder ist sie „*“, gilt ersatzweise Manabetrag ≥ 5.

### 1.2 Ereignisse: Sterben, Opfern, Verbannen

Diese Verbindungen entstehen nicht über Tags, sondern über Ereignisse (`events.ts`). Jede Karte kann Ereignisse **verursachen** und auf Ereignisse **reagieren**. Beide tragen dieselben Angaben:

- **Was:** `sac` (geopfert), `die` (stirbt bzw. kommt vom Spielfeld in den Friedhof), `leave` (verlässt das Spiel, auch durch Verbannen)
- **Wer:** eigene, gegnerische oder beliebige Permanents; bei `sac` zählt, wer opfert
- **Welche:** Kartentypen, nur Spielsteine, nur Nichtspielsteine, Untertypen (Zombie, Treasure …)

Eine Verbindung entsteht nur, wenn **alle** Angaben zusammenpassen. Dabei gilt: `sac` schließt `die` und `leave` ein, `die` schließt `leave` ein, umgekehrt nie.

| Verursacher | Regel | Gewicht |
|---|---|---:|
| eigenes Opfer-Outlet, auch Exploit, Devour, Emerge, Casualty, Bargain | `outlet-payoff` | 2 |
| eigene Karte oder eigener Spielstein, der gern stirbt | `fodder-payoff` | 1 |
| Karte opfert sich oder ihre Spielsteine selbst (Fetchland, Treasure, Evoke, Blitz) | `self-sac` | 0,75 |
| Gegner oder alle Spieler opfern, auch Annihilator | `edict-payoff` | 1,25 |
| gezieltes Zerstören, mindestens 2 Schaden, −X/−X (`die`) oder Verbannen (`leave`) eines gegnerischen Permanents | `kill-payoff` | 0,75 |
| Boardwipe: Zerstören, Schaden, −X/−X (`die`); Verbannen, Zurückschicken (`leave`) | `wipe-death` | 1 |
| Futter oder Artefakt-Spielstein passt nach Typ zu einem Opfer-Outlet | `fodder-outlet` | 1,5 |

Alle gehören zum Thema „Opfern und Sterben“. Beispiele:

- Swords to Plowshares löst Blood Artist **nicht** aus: Verbannen ist kein Sterben.
- Vindicate löst Blood Artist aus, Zulaport Cutthroat aber nicht: Dieser reagiert nur auf eigene Kreaturen.
- Soul Shatter löst Carmen, Cruel Skymarcher aus: „whenever **a player** sacrifices“.
- Bitterblossom löst Midnight Reaper nicht aus: Dieser verlangt Nichtspielsteine.

### 1.3 Weitere positive Kanten über Tags

Für jede Regel wird **jede** Karte mit einem Tag aus Spalte A mit **jeder anderen** Karte mit einem Tag aus Spalte B verbunden. A liefert oder löst aus, B belohnt.

Regeln mit dem Thema „lose“ sind in der Ansicht sichtbar, haben aber **keinen Einfluss auf den Score**.

| Regel | A hat Tag | B hat Tag | Gewicht | Thema | Zusatzbedingung |
|---|---|---|---:|---|---|
| `token-payoff` | `token_maker` | `token_payoff` / `wide_payoff` | 1,25 | Spielsteine | – |
| `token-enters` | `token_maker` | `creature_enters_payoff` | 1,25 | Spielsteine | B reagiert auf eigene Spielsteine, also nicht nur auf „nontoken“ oder gegnerische Kreaturen |
| `blink-enters` | `blink` | `creature_enters_payoff` | 0,75 | Betreten des Spiels | – |
| `lifegain` | `lifegain` | `lifegain_payoff` | 1,5 | Lebenspunkte | – |
| `drain-payoff` | `drain` / `death_drain` | `lifeloss_payoff` | 1,5 | Lebenspunkte | – |
| `recursion-fodder` | `recursion` | `dies_value` / `etb_value` | 1 | Friedhof | B ist Kreatur, und A darf B zurückholen (Kartentyp, Manabetrag) |
| `recursion-target` | `recursion` | `high_value_target` | 1,25 | Friedhof | A darf B aufs Spielfeld zurückholen (Kartentyp, Manabetrag) |
| `mill-graveyard` | `self_mill` / `discard_outlet` | `graveyard_payoff` / `recursion` / `recurring` | 1 | Friedhof | – |
| `outlet-recursion` | `sac_outlet` | `recursion` / `recurring` | 1 | Friedhof | B holt Kreaturen zurück oder ist eine wiederkehrende Kreatur |
| `discard-payoff` | `discard_outlet` | `discard_payoff` | 1,5 | Abwerfen | – |
| `opp-discard` | `opp_discard` | `discard_payoff` | 1,25 | Abwerfen | Text von B enthält nicht „you discard“ |
| `etb-blink` | `etb_value` | `blink` | 1,5 | Betreten des Spiels | – |
| `etb-double` | `etb_value` | `etb_double` | 1,75 | Betreten des Spiels | – |
| `etb-copy` | `etb_value` / `high_value_target` | `copier` | 0,75 | Betreten des Spiels | A ist Kreatur |
| `counters` | `counters_source` | `counters_payoff` | 1,25 | Marker | – |
| `poison` | `poison` | `poison` / `proliferate` | 1,5 | Gift | – |
| `energy` | `energy_source` | `energy_payoff` | 1,25 | Energie | – |
| `spells` | `spell` | `spell_payoff` | 1 | Zaubersprüche | – |
| `artifacts` | `artifact` / `treasure_maker` | `artifact_payoff` | 1 | Artefakte | – |
| `enchantments` | `enchantment` | `enchantment_payoff` | 1,25 | Verzauberungen | – |
| `equipment` | `equipment` | `equipment_payoff` | 1,5 | Ausrüstung und Auren | – |
| `evasion-attack` | `evasion_enabler` | `attack_payoff` | 0,75 | Angriff | B ist Kreatur |
| `extra-combat` | `extra_combat` | `attack_payoff` | 1,5 | Angriff | – |
| `landfall` | `land_ramp` | `landfall` | 1,25 | Länder | – |
| `draw` | `draw` | `draw_payoff` | 1,25 | Kartenziehen | – |
| `opp-draw` | `opp_draw` | `opp_draw_payoff` | 1,75 | Kartenziehen | – |
| `exile-play` | `exile_play` | `exile_play_payoff` | 1,5 | Spielen aus dem Exil | – |
| `wipe-shield` | `boardwipe` | `mass_protection` | 1,25 | lose | – |
| `power-boost` | `power_boost` | `power_payoff` | 1 | Hohe Stärke | – |
| `power-body` | `big_body` | `power_payoff` | 1 | Hohe Stärke | – |
| `any-counters` | `counters_source` / `minus_source` | `any_counter_payoff` | 1 | Marker | – |
| `minus-counters` | `minus_source` | `minus_payoff` | 1,25 | Marker | – |
| `cycling` | `cycling` | `cycling_payoff` | 1,25 | Umwandlung | – |
| `creature-spells` | `creature` | `creature_spell_payoff` | 0,75 | Kreaturenzauber | – |
| `historic` | `historic` | `historic_payoff` | 1 | Historisch | – |
| `mutate` | `mutate` | `mutate` | 1 | Mutieren | – |
| `defender` | `defender` | `defender_payoff` | 1,25 | Verteidiger | – |
| `activated` | `activated_creature` | `activated_payoff` | 1 | Aktivierte Fähigkeiten | – |
| `untap-team` | `untap_team` | `tap_ability` | 1 | Aktivierte Fähigkeiten | – |
| `team-boost` | `team_boost` | `creature` / `token_maker` | 0,6 | lose | – |
| `creature-care` | `creature_care` / `power_payoff` | `creature` | 0,4 | lose | A hat nicht `team_boost` |
| `equip-commander` | `equipment` | `commander` | 0,5 | lose | B ist Kreatur |
| `ramp-top` | `ramp` | `expensive` | 0,4 | lose | – |
| `ramp-commander` | `ramp` | `commander` | 0,5 | lose | Manabetrag von B ≥ 4 |
| `fixing` | `mana_land` | `commander` | 0,4 | lose | Land A passt zur Farbidentität von B (Abschnitt 1.5) |
| `protect-commander` | `protection` / `mass_protection` | `commander` | 0,75 | lose | B ist Kreatur |
| `tutor-commander` | `tutor` | `key_card` | 0,5 | lose | – |

### 1.4 Stamm und bekannte Kombos

- **Stamm:** Jede Karte mit `tribe_payoff:X` wird mit jeder anderen Karte mit `tribe:X` verbunden, Gewicht **1,25**. Jeder Kreaturentyp ist ein eigenes Thema. `tribe_payoff:*` meint den häufigsten Stamm des Decks und gilt nur, wenn er mindestens 5 verschiedene Karten hat.
- **Bekannte Kombo:** Sind alle Karten einer Kombo aus Anhang B im Deck (und gegebenenfalls das nötige Tag auf einer weiteren Karte), wird jedes Paar daraus zu einer Kante der Art `loop`.

### 1.5 Gewicht einer Kante

- Je Kartenpaar gibt es höchstens **eine positive** und **eine Konfliktkante**. Mehrere Gründe werden addiert, höchstens bis 4. Eine `loop`-Kante hat immer genau 5.
- **Das Gewicht positiver Kanten bestimmt nur Darstellung und Reihenfolge.** Für den Score zählt, ob eine Verbindung mit Thema besteht. Bei Konflikten geht das Gewicht in den Abzug ein.
- Regel `fixing`: Das Land passt, wenn sein Text „any color“, „any type“, „commander's color identity“ oder „search your library for“ enthält, wenn es einen Basislandtyp in einer Farbe des Kommandanten hat oder wenn es eine dieser Farben erzeugt. Bei einem farblosen Kommandanten muss es {C} erzeugen.

### 1.6 Konfliktkanten

| Regel | A hat Tag | B hat Tag | Gewicht | Art | Zusatzbedingung |
|---|---|---|---:|---|---|
| `hate-recursion` | `graveyard_hate` | `recursion` / `recurring` / `graveyard_payoff` | 2 | Konflikt | – |
| `hate-death` | `graveyard_hate` | `dies_payoff` | 1,5 | Konflikt | Text von A enthält „would be put into a graveyard“ |
| `stop-etb` | `etb_stop` | `etb_value` / `creature_enters_payoff` | 2 | Konflikt | B ist Kreatur |
| `stop-lifegain` | `no_lifegain` | `lifegain` / `lifegain_payoff` | 2 | Konflikt | – |
| `stop-artifacts` | `artifact_hate` | `artifact` | 1,5 | Konflikt | – |

Deckweite Prüfungen (hier zählen Exemplare, die Deckgröße schließt Standardländer ein):

1. **`mana-hungry`**, Gewicht 0,75: gilt, wenn alle drei Punkte zutreffen:
   - Deckgröße ≥ 40
   - Anzahl nichtländischer `ramp`-Karten < aufgerundet(8 × Deckgröße / 100)
   - mindestens 7 `expensive`-Karten (Manabetrag ≥ 6) **oder** durchschnittlicher Manabetrag der Nichtländer ≥ 3,6

   Dann bekommt jede `expensive`-Karte einen Konflikt mit dem Kommandanten (ohne Kommandant: mit der ersten teuren Karte).
2. **`wipe-unprotected`**, Gewicht 1: gilt, wenn das Deck mindestens 8 Kreaturen hat und keine Karte, die selbst kein `boardwipe` ist, `mass_protection`, `recursion` oder `death_payoff` besitzt. Dann bekommt jeder `boardwipe` einen Konflikt mit jedem Kommandanten und jeder Karte mit `token_maker` oder `wide_payoff`.

### 1.7 Grundversorgung

Fast jedes Deck braucht Entfernung, Mana, Karten und Schutz. Solche Karten sind **neutral**, wenn sie nicht zum Deckplan beitragen: Sie fehlen dann in Zähler und Nenner.

| Gruppe (Prüfreihenfolge) | Tags | Richtwert je 100 Karten |
|---|---|---:|
| Entfernung, Konter, Boardwipes | `removal`, `boardwipe`, `opp_sac` | 14 |
| Mana | `ramp`, `land_ramp`, `landcycling` | 14 |
| Karten ziehen und suchen | `draw`, `tutor` | 12 |
| Schutz und Verteidigung | `protection`, `mass_protection`, `pillow` | 6 |

- Jede Karte gehört zur ersten passenden Gruppe. Der Richtwert wird auf die Deckgröße umgerechnet und gerundet, mindestens 1.
- Was über dem Richtwert liegt, zählt als normale Karte ohne Beitrag.
- Länder ohne Beitrag zum Plan sind immer neutral. Kommandanten sind nie neutral.

### 1.8 Deckplan und Formel

`G` = gewertete Karten: alle Knoten außer Standardländern und neutralen Karten.

```text
je Thema T:
  karten(T)   = gewertete Karten mit mindestens einer Kante des Themas zu einer anderen gewerteten Karte
  anteil      = |karten(T)| / |G|
  überhang    = max(0, (anteil − zufall(T)) / (1 − zufall(T)))
  auslöser    = Karten, die in einer Kante auf Seite A stehen;  belohnungen = Karten auf Seite B (beides möglich)
  balance     = min(1, min(|auslöser|, |belohnungen|) / |karten(T)| / 0,25)
  rang        = überhang × (0,5 + 0,5 × balance)

thema1 = Thema mit dem höchsten Rang
thema2 = nächstes Thema, dessen Karten zu weniger als 80 % schon in thema1 stecken

stärke         = min(1, (rang1 + 0,5 × rang2) / 1,4) ^ 1,5
einbindung     = Anteil der gewerteten Karten, die zu thema1 oder thema2 gehören, Kommandant sind,
                 mit einem Kommandanten eine Kante mit Thema haben oder Teil einer bekannten Kombo sind
zusammenspiel  = Mittel der balance beider Themen, gewichtet mit ihrem Rang (ohne Thema 0)
abzugKonflikt  = min(15, 0,75 × Summe aller Konfliktgewichte)

score = runden(begrenzen(55 × stärke + 25 × einbindung + 20 × zusammenspiel − abzugKonflikt, 0, 100))
```

Reihenfolge: Zuerst werden die Themen gesucht. Dabei ist nur Grundversorgung ohne jede Kante mit Thema neutral. Nach der Wahl der zwei Themen wird die Grundversorgung neu bestimmt (neutral ist, was nicht zur Einbindung zählt), und alle Werte werden mit dem neuen `G` berechnet.

`zufall(T)` ist der Anteil, den ein Thema in zufällig gemischten Decks erreicht:

| Thema | Anteil |
|---|---:|
| Opfern und Sterben | 0,31 |
| Friedhof | 0,28 |
| Zaubersprüche | 0,23 |
| Spielsteine | 0,23 |
| Kreaturenzauber | 0,21 |
| Artefakte | 0,21 |
| Hohe Stärke | 0,17 |
| Angriff | 0,13 |
| Betreten des Spiels | 0,12 |
| Marker | 0,11 |
| je Kreaturentyp | 0,10 |
| Historisch | 0,09 |
| Kartenziehen | 0,06 |
| Verzauberungen | 0,05 |
| Lebenspunkte | 0,05 |
| Ausrüstung und Auren | 0,03 |
| Länder | 0,03 |
| Aktivierte Fähigkeiten | 0,02 |
| Gift | 0,01 |
| Abwerfen | 0,01 |
| Umwandlung | 0,00 |
| Energie | 0,00 |
| Spielen aus dem Exil | 0,00 |
| Verteidiger | 0,00 |
| Mutieren | 0,00 |

Einordnung: 199 offizielle Commander-Precons liegen im Median bei 58, die mittleren 80 % zwischen etwa 35 und 70. Zufällig gemischte Decks mit gleichem Kommandanten liegen im Median bei 33. Anzeige: unter 30 rot, 30 bis 69 orange bis gelb, ab 70 grün.

### 1.9 Durchgerechnetes Beispiel

Karten: Ashnod's Altar, Blood Artist, Doomed Traveler, Rest in Peace, Swords to Plowshares, Grizzly Bears, 14 × Swamp, zusammen 20 Karten ohne Kommandant.

| Kante | Regel | Gewicht |
|---|---|---:|
| Ashnod's Altar – Blood Artist | `outlet-payoff` | 2 |
| Doomed Traveler – Ashnod's Altar | `fodder-outlet` | 1,5 |
| Doomed Traveler – Blood Artist | `fodder-payoff` | 1 |
| Rest in Peace – Blood Artist | `hate-death` (Konflikt) | 1,5 |

- Swords ist neutral (Richtwert 14 % von 20, gerundet 3). Also `G` = 5.
- Thema „Opfern und Sterben“: 3 von 5 Karten, Anteil 0,6. Überhang = (0,6 − 0,31) / 0,69 = 0,420.
- Auslöser: Altar, Traveler. Belohnungen: Artist, Altar. Balance = min(1, 2/3 / 0,25) = 1, Rang = 0,420.
- Stärke = (0,420 / 1,4)^1,5 = 0,164. Einbindung = 3/5 = 0,6. Zusammenspiel = 1. Abzug = 1,125.
- Score = 9,05 + 15 + 20 − 1,125 = 42,9 → **43**.

Für ein Commander-Deck mit diesen Karten ergibt sich **Bracket 2**, weil kein Merkmal aus Abschnitt 2 auslöst.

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

- Ein hoher Score heißt nicht „starkes Deck“, ein niedriger nicht „schlechtes Deck“. Ein Deck aus einzeln starken Karten ohne gemeinsamen Plan liegt absichtlich niedrig.
- Werte der ersten Fassung (Precon-Median 80) sind nicht mit Version 2 vergleichbar. Alte Simulationsstände sind mit „alte Berechnung“ gekennzeichnet.
- „Neutral“ heißt nicht „überflüssig“, sondern: zählt weder für noch gegen den Score.
- Ein Bracket ist eine Einschätzung nach Kartenmerkmalen, kein amtliches Urteil. Spielabsicht und Spielweise fließen nicht ein.
- Kombos werden nur erkannt, wenn sie in Anhang B stehen. „Keine Kombo gefunden“ heißt nicht „keine Kombo vorhanden“.
- Tags und Ereignisse entstehen aus Textmustern. Ungewöhnliche Formulierungen können übersehen oder falsch zugeordnet werden. Zusatzbedingungen wie „with power 4 or greater“ werden bei Ereignissen nicht geprüft.
- Fehlt der Regeltext einer Karte, bleiben nur Tags aus Typzeile und Manabetrag. Score und Bracket können dann zu niedrig sein.
- Die Rollen (Payoff, Outlet, Mana …) färben nur die Ansicht und beeinflussen weder Score noch Bracket.
- Im Simulationsmodus gelten dieselben Formeln, angewendet auf das veränderte Deck. Angezeigt wird die Differenz zum Original.
- Der „Deck-Score“ aus Deckbau und KI-Analyse ist ein anderer Wert als dieser Synergie-Score.

## 4. Anleitung für eine KI, die Ergebnisse erklärt

1. Nenne zuerst Score und Bracket getrennt.
2. Nenne den erkannten Deckplan und zerlege den Score in Stärke, Einbindung, Zusammenspiel und Konfliktabzug.
3. Begründe Verbindungen mit den konkreten Regeln aus 1.2 bis 1.6, nicht mit allgemeinem Kartenwissen.
4. Nenne beim Bracket die auslösende Bedingung mit der höchsten Stufe und die betroffenen Karten.
5. Kennzeichne eigene Einschätzungen, etwa zu nicht gelisteten Kombos, ausdrücklich als nicht Teil der Berechnung.
6. Rechne nur nach, wenn Regeltexte und Kartenliste vollständig vorliegen. Sonst sage, was fehlt.

## 5. „Läuft rund“: Tempo und Konstanz

Nur für Commander-Decks mit mindestens 60 Karten (ohne Kommandant), mindestens einem Land und höchstens 5 % Karten ohne Regeltext. Sonst gibt es keinen Wert.

### 5.1 Was aus dem Kartentext gelesen wird (`manaProfile.ts`)

- **Kosten:** aus dem Manasymbol. X zählt 2, Phyrexianisches Mana 0, Hybridmana jede der beiden Farben. Kostensenkung und Alternativkosten fehlen.
- **Länder:** Farben, Ertrag, getappt oder nicht (auch „unless …“), Bouncelands, Fetchländer, gewählte Farbe.
- **Ramp:** Mana-Artefakte, Mana-Kreaturen (ab dem nächsten Zug), Landverzauberungen, Landsuche, zusätzliche Landabwürfe, sofort erzeugte Treasures, Landcycling. Aktivierungskosten werden vom Ertrag abgezogen.
- **Kartenziehen:** einmalig (Zaubersprüche, „when ~ enters“, Suchen einer Karte auf die Hand), je Zug („at the beginning of …“, Loyalitätsfähigkeiten) und als Fähigkeit gegen Mana. Sonstige Auslöser („whenever …“) zählen pauschal als eine Karte alle zwei Züge.
- Doppelseitige Karten mit Land auf der Rückseite werden als Land gespielt, wenn sonst eines fehlt.

Eine Stichprobe von 200 Karten aus Precons war zu rund 97 % richtig erkannt.

### 5.2 Spielablauf (`goldfish.ts`)

1. 7 Karten. Behalten bei 3 bis 5 Ländern oder bei 2 Ländern und einer Karte für höchstens 2 Mana, spätestens nach 3 Mulligans. Der erste Mulligan ist kostenlos, jeder weitere kostet eine Karte.
2. 7 Züge, jeder mit einer gezogenen Karte (auch der erste).
3. Land: bevorzugt die am dringendsten fehlende Farbe. Ein getapptes Land kommt, wenn das Mana diesen Zug ohnehin nicht gebraucht wird.
4. Ausspielen, solange etwas bezahlbar ist: bis Zug 4 zuerst Ramp, dann der Kommandant, dann die teuerste Karte. Karten des Deckplans und Kartenziehen gewinnen bei Gleichstand. Farben werden wirklich bezahlt.
5. Übriges Mana geht in wiederholbares Kartenziehen.

Removal, Konter und Boardwipes werden wie andere Karten ausgespielt, haben aber keine Wirkung. Es gibt 5.000 Spiele mit festen Zufallsfolgen. Im Simulationsmodus übernehmen getauschte Karten den Platz der alten, beide Decks sehen also dieselben Hände.

### 5.3 Kennzahlen

„Läuft rund“ ist der Anteil der Spiele mit **allen** vier Eigenschaften: höchstens ein Mulligan, mindestens 4 Mana verfügbar in Zug 5, bis Zug 5 keine Karte, die nur an der Farbe scheitert, höchstens ein Zug zwischen 2 und 7 ohne Aktion.

| Kennzahl | Bedeutung | Precons: untere 10 % / Mitte / obere 10 % |
|---|---|---|
| Läuft rund | siehe oben | 41 / 60 / 78 % |
| Starthand ohne Mulligan spielbar | erste Hand behalten | 71 / 76 / 80 % |
| Mindestens 4 Länder in Zug 4 | auch durch Ramp ins Spiel gebrachte; ein Bounceland zählt als zwei | 80 / 84 / 90 % |
| Kommandant pünktlich | spätestens im Zug seines Manabetrags; entfällt über 7 Mana | 49 / 71 / 83 % |
| Karte scheitert an der Farbe | mindestens einmal bis Zug 7, Mana hätte gereicht | 10 / 32 / 53 % |
| Zu viele Länder auf der Hand | nach Zug 7 mindestens 2 Länder und höchstens eine andere Karte | 4 / 7 / 10 % |
| Deckplan steht bis Zug 5 | drei Karten des stärksten Themas (1.8) gespielt | 7 / 49 / 81 % |
| Ausgegebenes Mana bis Zug 7 | Durchschnitt | 22,4 / 24,3 / 26,3 |

Der Hinweis nennt die Kennzahl, die am weitesten hinter der Mitte der Precons liegt, wenn sie mindestens drei Viertel des Abstands zu den schwächsten 10 % erreicht.

### 5.4 Deutung

- Keine Siegchance: Gegner und ihre Antworten fehlen.
- Langsame Decks schneiden schlechter ab, auch wenn das Absicht ist.
- Keine Länderzahl daraus ableiten: 7 Züge zeigen den Nachteil zu vieler Länder nur teilweise.
- Unterschiede im Simulationsmodus unter 1 Prozentpunkt werden nicht angezeigt, sie liegen in der Messungenauigkeit.

## Anhang A: Tag-Muster

Wörtlich aus `src/synergy/tags.ts`. `c.text` ist der vorbereitete Text aus 1.1, `c.own` derselbe Text ohne Spielsteine für andere Spieler, `c.type` die kleingeschriebene Typzeile. `RECURS`, `TOKEN_KEYWORD` und `recursionTargets` stehen in `src/synergy/events.ts`.

```ts
const isCreature = (c: TagContext) => /\bcreature\b/.test(c.type);
const isLand = (c: TagContext) => /\bland\b/.test(c.type);
const isSpell = (c: TagContext) => /\b(instant|sorcery)\b/.test(c.type);

/** Symmetrische Friedhofsverbannung trifft auch das eigene Spiel; „target player's graveyard“ nicht. */
const SELF_GRAVEYARD_HATE =
  /exile (?:all graveyards|all cards from all graveyards|each (?:player's )?graveyard)|each player exiles (?:all cards from )?their graveyard|if a card (?:or token )?would be put into a graveyard from anywhere, exile/;

export const TAG_RULES: Array<[tag: string, test: TagTest]> = [
  // Opfern und Sterben
  ["death_drain", c => /whenever [^.]*(?:dies|sacrifice)[^.]*(?:loses? \d+ life|loses? x life|deals? \d+ damage)/.test(c.text)],
  ["dies_value", c => isCreature(c) && /when(?:ever)? ~ (?:enters or )?dies|\b(?:persist|undying|afterlife)\b/.test(c.text)],
  ["recurring", RECURS],

  // Spielsteine und viele Kreaturen
  ["token_maker", c => /creates? (?!a (?:treasure|clue|food|map|blood|powerstone))[^.]*creature tokens?|creates? [^.]*tokens? that(?:'s| are) (?:a )?cop/.test(c.own) || TOKEN_KEYWORD.test(c.own)],
  ["token_payoff", /tokens? (?:would be created|you control|entering)|populate|for each (?:creature )?token|twice that many (?:of those )?tokens/],
  ["wide_payoff", /creatures you control get \+|for each creature you control|number of creatures you control|\bconvoke\b|whenever you attack with (?:two|three|four|\w+ or more)/],
  ["creature_enters_payoff", /whenever (?:~ or )?(?:another|a|one or more) (?:other )?(?:nontoken )?creatures?[^,.]*enters?/],

  // Lebenspunkte
  ["lifegain", /\b(?:lifelink|extort)\b|you gain (?:\d+|x|that much|life)|\bgain (?:\d+|x) life/],
  ["lifegain_payoff", /whenever you gain life|if you (?:would gain|gained) (?:\d+ or more )?life|for each 1 life you gain|life you gained this turn/],
  ["drain", /\bextort\b|(?:each opponent|target opponent|target player|that player|defending player) loses (?:\d+|x|that much|half)[^.]*life/],
  ["lifeloss_payoff", /whenever (?:an opponent|one or more opponents) loses? life|if an opponent lost (?:\d+ or more )?life|opponents? (?:who )?lost life this turn/],
  ["no_lifegain", /^players can't gain life|\bplayers can't gain life/],

  // Friedhof
  ["recursion", c => recursionTargets(c.text).length > 0],
  ["self_mill", /\bmills? (?:a|two|three|four|five|six|x|\d+|that many) cards?|put (?:the top|the rest|them|those cards)[^.]*into your graveyard|search your library for [^.]*put (?:it|them|that card) into your graveyard|\bsurveil\b|\bdredge\b/],
  ["graveyard_payoff", /(?:cards?|creatures?) (?:\w+ )*in your graveyard|\b(?:delirium|threshold|descend|undergrowth|delve|flashback|escape)\b|cards? (?:are put into|leaves?) your graveyard/],
  ["graveyard_hate", SELF_GRAVEYARD_HATE],
  ["discard_outlet", /discard (?:a|two|three|x|your|any number of) (?:\w+ )?(?:cards?|hand)[^.:]*:|draw [^.]*(?:,|and|\. then) (?:then )?discard|\bconnives?\b|additional cost to cast ~, discard/],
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
  ["big_body", c => isCreature(c) && (c.card.power === undefined ? c.card.cmc >= 5 : c.card.power >= 4)],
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
  ["treasure_maker", c => /creates? [^.]*(?:treasure|clue|food|blood|map|powerstone) tokens?|\binvestigate\b/.test(c.own)],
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
  ["land_ramp", /search your library for [^.]*(?:land|forest|plains|island|swamp|mountain) cards?[^.]*(?:battlefield|put (?:it|them|that card|those cards|one) onto)|additional lands?|put (?:a|up to \w+|any number of|that) (?:basic )?land cards?[^.]*onto the battlefield/],
  ["landfall", /\blandfall\b|whenever a land (?:you control )?enters|lands you control/],
  ["ramp", c => !isLand(c) && (/add (?:\{|one mana|two mana|three mana|x mana|an amount|that much)|creates? [^.]*treasure tokens?|spells? (?:you cast )?costs? \{[^}]+\} less/.test(c.own) || /search your library for [^.]*(?:land|forest|plains|island|swamp|mountain) cards?[^.]*(?:onto the battlefield|put (?:it|them|that card|those cards|one) onto)/.test(c.text))],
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
  // Grundversorgung ohne eigene Synergieregel (siehe utility.ts)
  ["landcycling", /\b(?:land|plains|island|swamp|mountain|forest)cycling\b/],
  ["pillow", /can't attack you(?: or [^.]*)? unless|prevent all combat damage|creatures can't attack you\b/],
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
