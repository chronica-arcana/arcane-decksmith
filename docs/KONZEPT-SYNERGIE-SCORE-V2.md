# Konzept: Synergie-Score Version 2

Stand: 27.12.2026. **Umgesetzt**; die gültige Berechnung steht in `SYNERGIE-UND-BRACKET.md`. „Heute“ meint in diesem Dokument die erste Fassung.

Ergebnis der Umsetzung, gemessen mit `tools/synergy-benchmark.mjs` an 99 Precons, aus denen das Zufallsniveau nicht abgeleitet wurde: Trennwert **0,91** (Ziel 0,80), Median 58 gegen 33 bei Zufallsdecks.

Abweichungen vom Konzept:

- Das zweite Thema zählt nur halb. Sonst hätten reine Stammesdecks nie hoch punkten können.
- Themen mit nur ein, zwei Belohnungen zählen schwächer.
- „Eingebunden“ verlangt, dass eine Karte zum Plan gehört, den Kommandanten konkret unterstützt oder Teil einer Kombo ist. Eine Mindeststärke der Verbindung gibt es nicht.
- Landcycling gilt als Mana-Grundversorgung, nicht als Länder-Auslöser: Das Land kommt nur auf die Hand.
- Ghostly Prison und ähnliche Karten gehören zur Gruppe „Schutz und Verteidigung“.

## 1. Ergebnis

1. **Die gemeldeten blinden Flecken gibt es wirklich.** Gegnerisches Opfern und zerstörendes Removal werden mit passenden Payoffs nicht verbunden.
2. **Für das Carmen-Deck hilft die Removal-Regel weniger als gedacht.** Swords, Path, Despark, Anguished Unmaking und Return to Dust **verbannen**. Verbannte Kreaturen sterben nicht und lösen „whenever a creature dies“ nicht aus. Diese Karten blieben auch mit der neuen Regel isoliert.
3. **Es gibt ein größeres Problem als fehlende Regeln.** Der Score unterscheidet echte Decks kaum von zufällig gemischten Karten. Allgemeine Verbindungen wie „wirkt auf eine beliebige Kreatur“ zählen fast so viel wie ein echter Deckplan.

Empfehlung: erst die Regeln korrigieren, dann Grundkarten neutral stellen, dann den Score auf den erkannten Deckplan ausrichten.

## 2. Prüfung der Erkenntnisse

Geprüft mit den echten Kartentexten und dem heutigen Code. Die vollständige Carmen-Liste lag nicht vor, daher sind ihre 69 Punkte nicht nachgerechnet.

| Aussage | Ergebnis |
|---|---|
| Eine isolierte Karte kostet 65 / 80 ≈ 0,8 Punkte | Richtig, aber nur der direkte Teil. Ihr fehlen auch Dichte und Ketten, zusammen bis zu 115 / 80 ≈ 1,4 Punkte je Karte |
| Für Removal gibt es keine Regel | Richtig. Das Tag `removal` wird vergeben, aber von keiner Regel benutzt |
| Soul Shatter ist Removal | Es erhält nicht einmal dieses Tag, nur `spell` |
| Removal sollte „dies“-Payoffs auslösen | Nur bei Zerstören, tödlichem Schaden oder −X/−X, **nicht** bei Verbannen, Zurückschicken oder Kontern |
| Gegnerisches Opfern löst Carmen aus | Richtig („whenever **a player** sacrifices a **permanent**“) |
| Rite of Oblivion und Victimize passen auf kein Muster | Fast: Beide haben ein Friedhofs-Tag. Es fehlen „sacrifice a nonland permanent“ als Opferkosten und Victimize als Rückholung |
| Night's Whisper, War Room, Ghostly Prison | Richtig. Sie sind Grundversorgung oder Verteidigung und lösen im Plan nichts aus. Hier wäre eine neue Regel falsch, siehe 4.2 |
| 69 Punkte sind mäßig | Einordnung: 199 offizielle Commander-Precons liegen im Median bei 80, das untere Zehntel bei höchstens 68 |

## 3. Messung am heutigen Score

Verglichen wurden 199 Precons mit Zufallsdecks: gleicher Kommandant, gleiche Farben, gleiche Anzahl je Kartenart, aber zufällige Karten. Der Trennwert gibt an, wie oft ein echtes Deck höher liegt als ein zufälliges (0,5 = Münzwurf, 1,0 = immer).

| Variante | Precons (Median) | Zufall (Median) | Trennwert |
|---|---:|---:|---:|
| Heutiger Score | 80 | 79 | 0,52 bis 0,55 |
| Nur Regelkorrekturen (Auswahl) | 80 | 80 | 0,55 |
| Regelkorrekturen + neutrale Grundkarten | 93 | 89 | 0,66 |
| Kennzahl „Deckplan“ (4.3), noch ohne Regelkorrekturen | – | – | **0,84** |

Ursache: Etwa die Hälfte aller Verbindungen stammt aus vier Quellen: Kreaturentypen (15,5 %), „beliebige eigene Kreatur“ (13,9 %), Mana für teure Karten (10,8 %) und Team-Boni (9,3 %). Schon eine Verbindung mit Gewicht 0,4 gilt als voll vernetzt.

Am häufigsten isoliert sind heute: Removal und Konter 15 %, sonstige Permanents 11 %, sonstige Zauber 9 %, Kartenziehen 8 %, Länder 7 %. Kreaturen sind praktisch nie isoliert.

## 4. Vorschlag

### 4.1 Regeln nach MTG-Mechanik korrigieren

Heute gibt es ein Sammel-Tag `death_payoff`. In MTG sind das verschiedene Ereignisse. Künftig beschreibt jede Karte, welches **Ereignis** sie erzeugt und auf welches sie reagiert:

- **Was passiert:** stirbt, wird geopfert, wird verbannt, verlässt das Spiel, tritt ein
- **Wessen Karte:** eigene, gegnerische, beliebige
- **Welche Karte:** Kreatur, Artefakt, beliebiges Permanent; mit oder ohne Spielsteine
- **Wer handelt:** du, ein Gegner, beliebiger Spieler

Eine Verbindung entsteht nur, wenn alle Angaben zusammenpassen:

| Auslöser | „a creature dies“ | „creature you control dies“ | „you sacrifice“ | „a player sacrifices“ (Carmen) |
|---|:-:|:-:|:-:|:-:|
| Eigenes Opfer-Outlet | ja | ja | ja | ja |
| Eigene Kreatur stirbt im Kampf | ja | ja | nein | nein |
| Gegner opfert (Soul Shatter) | ja | nein | nein | ja |
| Jeder Spieler opfert (Fleshbag Marauder) | ja | ja | ja | ja |
| Removal zerstört gegnerische Kreatur | ja | nein | nein | nein |
| Removal verbannt | nein | nein | nein | nein |
| Schatz, Hinweis, Nahrung opfern | nein | nein | ja, wenn auch Artefakte zählen | ja |

**Falsche Verbindungen, die heute entstehen**

| Thema | Befund | Korrektur |
|---|---|---|
| Opfer-Payoffs ohne „dies“ | 82 von 490 Payoffs, auch Carmen, gelten schon als bedient, wenn eine Kreatur nur stirbt | Opferung verlangen |
| Nur Nichtspielsteine | 61 Payoffs wie Midnight Reaper oder Grim Haruspex werden mit Spielsteinerzeugern verbunden | Spielsteine ausschließen |
| Nur gegnerische Kreaturen | 33 Payoffs wie Massacre Wurm; reine Fälle werden mit eigenem Opferfutter verbunden | Besitzer prüfen |
| Boardwipes ohne Tod | 85 von 565 verbannen oder schicken nur zurück (Farewell, Evacuation), gelten aber als Todesauslöser | nur Zerstören, Schaden, −X/−X, Opfern |
| Rückholung mit Bedingung | 149 Karten mit Manabetrag-Grenze (Sun Titan) und 228 nur für Nichtkreaturen (Archaeomancer) werden mit unpassenden Zielen verbunden | Kartentyp und Manabetrag prüfen |
| „Hohe Stärke“ | Kreaturen ab Manabetrag 5 gelten als stark; 1.669 von 4.920 haben Stärke unter 4 | echte Stärke verwenden |

**Fehlende Verbindungen**

| Thema | Befund | Korrektur |
|---|---|---|
| Gegner opfert | rund 240 Karten ohne passendes Tag | neues Ereignis, Gewicht 1,25 |
| Zerstörendes Removal | keine Verbindung | mit „a creature dies“ und „creature an opponent controls dies“, Gewicht 0,75 |
| Opfern beliebiger Permanents | Rite of Oblivion, Krark-Clan Ironworks; Schätze für Carmen oder Mayhem Devil | Outlets und Futter nach Kartentyp |
| Reanimation | Animate Dead, Victimize, Meren, Rise of the Dark Realms und Patriarch's Bidding fehlen | Muster ergänzen |
| Schlüsselwörter | siehe unten | feste Tabelle statt Textsuche |

Bei Schlüsselwörtern steht die Wirkung oft nur im Erinnerungstext. Den entfernt das Tool absichtlich, damit nichts doppelt zählt. Dadurch fehlen:

| Schlüsselwörter | Karten | Bedeutung |
|---|---:|---|
| Exploit, Devour, Emerge, Casualty, Bargain | 96 | opfern eigene Permanents |
| Myriad, Mobilize, Squad, Living Weapon, Incubate, Offspring | 120 | erzeugen Spielsteine |
| Disturb, Jump-start, Aftermath, Harmonize | 75 | nutzen den Friedhof |
| Connive | 50 | zieht und wirft ab |
| Evoke, Blitz | 40 | eigene Kreatur wird geopfert |
| Extort | 15 | Lebensentzug und Lebensgewinn |
| Landcycling | 96 | sucht Länder |

Die Zahlen beruhen auf Textsuchen über alle Commander-legalen Karten und sind Größenordnungen, keine geprüften Listen.

### 4.2 Grundkarten neutral stellen

Removal, Kartenziehen, Mana, Schutz und Länder braucht fast jedes Deck. Sie sind kein Synergiefehler. Ihnen eine künstliche Verbindung zu geben, würde den Score nur aufblähen.

Vorschlag:

- Eine Grundkarte **ohne** Synergie zählt weder positiv noch negativ. Sie verlässt den Nenner.
- Eine Grundkarte **mit** Synergie zählt normal mit, etwa Vindicate neben Blood Artist.
- Das gilt nur bis zu einem Richtwert, damit ein Deck nur aus Grundkarten keinen hohen Score bekommt. Startwerte bei 100 Karten: 14 Removal/Konter/Wipes, 12 Kartenziehen, 14 Mana, 6 Schutz. Was darüber liegt, zählt wie heute.
- In der Ansicht heißen diese Karten „Grundversorgung“ statt „isoliert“.

Im Carmen-Deck wären damit Swords, Path, Despark, Anguished Unmaking, Return to Dust, Night's Whisper und War Room neutral. Ghostly Prison braucht eine eigene Gruppe „Verteidigung“ oder bleibt ohne Verbindung.

### 4.3 Den Deckplan messen

Der Score soll beantworten: *Wie viele Karten arbeiten am selben Plan?*

1. Verbindungen nach Themen gruppieren, zum Beispiel Opfern, Spielsteine, Friedhof, Marker oder ein Kreaturentyp.
2. Je Thema messen, wie viele Karten beteiligt sind, und den Anteil abziehen, der bei zufälligen Karten ohnehin entsteht.
3. Die zwei stärksten Themen bilden den Deckplan.

Diese Kennzahl trennte im Test mit 0,84 deutlich besser als jede Variante des heutigen Scores.

Vorgeschlagene Zusammensetzung (Startwerte, noch **nicht** erprobt):

| Teil | Punkte | Inhalt |
|---|---:|---|
| Deckplan | 55 | Stärke der zwei größten Themen über dem Zufallsniveau |
| Einbindung | 25 | Anteil der Karten mit mindestens einer konkreten Verbindung (Gewicht ≥ 1) zum Plan oder Kommandanten |
| Zusammenspiel | 20 | Verhältnis von Auslösern zu Payoffs, zum Beispiel genug Opferfutter je Outlet |
| Konflikte | bis −15 | wie heute |

Lose Verbindungen („beliebige Kreatur“, „Mana für teure Karte“) bleiben sichtbar, geben aber keine Punkte mehr.

### 4.4 Verständliche Ausgabe

Statt nur einer Zahl zeigt das Tool: erkannter Plan („Opfern und Lebensentzug, 27 Karten“), Grundversorgung im Vergleich zum Richtwert, schwächste Stelle und Karten ohne Beitrag. Dadurch wird auch klar, dass ein niedriger Score kein schwaches Deck bedeutet.

## 5. Umsetzung in Schritten

| Schritt | Inhalt | Wirkung |
|---|---|---|
| 1 | Prüfstand: Precons gegen Zufallsdecks als wiederholbare Messung | jede Änderung wird messbar |
| 2 | Ereignisse, Schlüsselwort-Tabelle und Korrekturen aus 4.1 | Verbindungen stimmen mit den MTG-Regeln überein; der Score ändert sich wenig |
| 3 | Neutrale Grundkarten aus 4.2 | faire Behandlung von Removal und Kartenziehen |
| 4 | Deckplan-Score aus 4.3 mit neuer Eichung | der Score wird aussagekräftig |
| 5 | Anzeige aus 4.4 und Dokumentation | Ergebnis ist nachvollziehbar |

Abnahme:

- Trennwert mindestens 0,80 auf Decks, die nicht zur Eichung benutzt wurden.
- Feste Regeltests, unter anderem: Swords löst Blood Artist nicht aus, Vindicate schon; Soul Shatter löst Carmen aus; Spielsteine lösen Midnight Reaper nicht aus.
- Prüfung an mehreren echten Nutzerdecks, darunter Carmen.

Das Bracket bleibt unverändert.

## 6. Risiken und Grenzen

- Precons sind nicht optimal gebaut. Sie taugen als „hat einen Plan“, nicht als Maß für perfekte Synergie.
- Die Zufallsdecks bestehen aus Precon-Karten. Mit beliebigen Karten könnte die Trennung anders ausfallen.
- Die Messung mit Regelkorrekturen nutzte einen groben Entwurf, nicht alle Punkte aus 4.1.
- Decks mit vielen kleinen Themen („Goodstuff“) würden niedriger bewertet. Das ist gewollt, sollte aber erklärt werden.
- Alte und neue Werte sind nicht vergleichbar. Bei gespeicherten Simulationsständen steht noch der alte Score; er sollte beim Laden neu berechnet oder als „alt“ markiert werden.

## 7. Offene Entscheidungen

1. **Umfang:** nur Regeln und neutrale Grundkarten (Schritte 1 bis 3) oder auch der neue Deckplan-Score (1 bis 5)? Empfehlung: 1 bis 5.
2. **Skala:** Wo soll ein durchschnittliches Precon liegen? Empfehlung: etwa 55, damit nach oben Platz für abgestimmte Decks bleibt. Heute sind es 80.
3. **Richtwerte** der Grundversorgung: fest wie in 4.2 oder je Deck einstellbar? Empfehlung: zunächst fest.
