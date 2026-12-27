# Konzept: Tempo und Konstanz

Stand: 27.12.2026. **Umgesetzt**; die gültige Berechnung steht in `SYNERGIE-UND-BRACKET.md`, Abschnitt 5. Die Zahlen in diesem Dokument stammen noch aus dem Prototyp.

Abweichungen vom Konzept:

- **7 statt 8 Züge**, weil alle Kennzahlen spätestens in Zug 7 enden.
- **Unterschiede zählen ab 1 statt 3 Prozentpunkten.** Original und geändertes Deck bekommen dieselben Hände. Ein einzelner Tausch ist dadurch auf etwa ±0,5 Punkte genau messbar.
- **Fetchländer suchen ein echtes Land aus dem Deck.** Im Prototyp gaben sie jede Farbe, Farbprobleme waren zu selten.
- **Zeile „Zu viele Länder“** zählt nur Hände, auf denen sonst fast nichts mehr ist. Sonst hätten Decks mit viel Kartenziehen zu Unrecht schlecht ausgesehen.
- **Kartenziehen** wirkt jetzt stärker, bleibt in 7 Zügen aber ein kleiner Faktor: ohne Ziehen −1,3 Mana und −1 Punkt bei „Läuft rund“.
- Auch in der Umsetzung sehen mehr Länder leicht besser aus (+2 Punkte bei 6 Ländern mehr). Die App empfiehlt deshalb keine Länderzahl.

Der Zufallsgenerator im Synergie-Prüfstand ist ersetzt. Der Trennwert bleibt bei 0,91.

## 1. Ergebnis

1. **Machbar.** 1.000 Testspiele dauern im Prototyp rund 90 Millisekunden, 5.000 unter einer halben Sekunde. Das geht im Browser, ohne Server und ohne laufende Kosten.
2. **Es misst etwas Neues.** Manaentwicklung, Farbprobleme und Kommandantenzug hängen kaum mit dem Synergie-Score zusammen (Korrelation −0,28 bis +0,20).
3. **Es findet echte Schwächen.** Precons laufen je nach Deck in 26 bis 85 % der Testspiele rund.
4. **Zwei naheliegende Kennzahlen taugen nichts:** der Anteil des genutzten Manas und jede einfache Empfehlung „mehr Länder“ (Abschnitt 4).

Empfehlung: ein eigener Wert „Läuft rund“ neben Synergie-Score und Bracket. Die drei Werte werden **nicht** zu einer Zahl verrechnet.

## 2. Was der Nutzer sieht

Neben Synergie-Score und Bracket steht eine dritte Kachel, zum Beispiel **„57 % Läuft rund“**. Ein Tipp darauf zeigt:

| Zeile | Beispiel | Precons (untere 10 % / Mitte / obere 10 %) |
|---|---|---|
| Starthand ohne Mulligan spielbar | 77 % | 72 / 77 / 80 % |
| Mindestens 4 Länder in Zug 4 | 83 % | 79 / 83 / 88 % |
| Kommandant pünktlich | 65 % | 49 / 70 / 82 % |
| Karte wegen falscher Farben nicht spielbar | 33 % | 13 / 35 / 54 % |
| Deckplan steht bis Zug 5 | 49 % | 10 / 54 / 83 % |
| Ausgegebenes Mana bis Zug 7 | 23,8 | 21,6 / 23,7 / 25,7 |

Darunter steht die größte Schwäche als Satz, etwa: „In jedem dritten Spiel fehlt dir eine Farbe, am häufigsten Weiß.“

**Im Simulationsmodus** zeigt die Kachel den Unterschied zum Original, wie heute beim Score. Damit ist sofort zu sehen, was ein Tausch bewirkt. Unterschiede unter 3 Prozentpunkten erscheinen als „kein klarer Unterschied“.

**„Läuft rund“** heißt, dass in einem Testspiel alle vier Punkte zutreffen:

- höchstens ein Mulligan (der erste ist in Commander kostenlos)
- mindestens 4 Mana verfügbar in Zug 5
- bis Zug 5 keine Karte, die nur an der Farbe scheitert
- höchstens ein Zug zwischen 2 und 7 ohne gespielte Karte

Precons erreichen 41 / 57 / 74 % (untere 10 % / Mitte / obere 10 %).

## 3. So wird gespielt

Kein Gegner, 8 Züge, eine Karte pro Zug.

1. **Starthand:** 7 Karten. Behalten bei 3 bis 5 Ländern oder bei 2 Ländern und einer Karte für höchstens 2 Mana. Sonst Mulligan, der erste ohne Kartenverlust.
2. **Land:** Zuerst zählt, welche Farbe fehlt, danach, ob das Land ungetappt kommt.
3. **Karten:** Bis Zug 4 zuerst Ramp, dann der Kommandant, dann die teuerste bezahlbare Karte. Karten aus dem Deckplan haben bei Gleichstand Vorrang.
4. **Mana:** Farben werden wirklich bezahlt. Mana-Artefakte zählen sofort, Mana-Kreaturen ab dem nächsten Zug.
5. **Deckplan steht:** Drei Karten des stärksten Themas sind gespielt. Das Thema kommt aus dem Synergie-Score.

Gleiches Deck, gleiches Ergebnis: Der Zufall startet immer mit einem festen Wert aus der Kartenliste. Vor jeder Änderung im Simulationsmodus gilt derselbe Startwert, damit Vergleiche fair bleiben.

## 4. Was der Prototyp gezeigt hat

Durchschnittliche Veränderung bei 40 Precons, in Prozentpunkten, Mana absolut:

| Änderung am Deck | Läuft rund | Mulligan | Kommandant pünktlich | Mana bis Zug 7 |
|---|---:|---:|---:|---:|
| 6 Länder weniger | −7 | +11 | −7 | −0,9 |
| 3 Länder weniger | −3 | +5 | −3 | −0,4 |
| 3 Länder mehr | +3 | −3 | +3 | +0,3 |
| 6 Länder mehr | +5 | −6 | +6 | +0,3 |
| Kein Ramp | −7 | 0 | −14 | −4,6 |
| Nichtstandardländer nur farblos | −39 | 0 | −30 | −6,3 |

Daraus folgt:

- **Die Richtung stimmt überall.** Farbprobleme wiegen am schwersten, fehlendes Ramp verzögert vor allem den Kommandanten.
- **Mehr Länder sehen immer besser aus.** Der Prototyp endet nach Zug 8 und bestraft Länder statt Zaubersprüchen kaum. Deshalb darf die App daraus **keine Länderzahl empfehlen**. Sie braucht zusätzlich eine Zeile „zu viele Länder“ (im Schnitt +5 Punkte bei 6 Ländern mehr).
- **„Anteil des genutzten Manas“ entfällt.** Er ändert sich bei 6 Ländern weniger nur um 0,6 Punkte und steigt sogar, wenn Ramp fehlt.
- **Kartenziehen wird unterschätzt.** Ohne Ziehen ändert sich fast nichts, weil der Prototyp nur einmaliges Ziehen kennt und früh endet. Wiederholtes Ziehen muss die Umsetzung können.
- **„Deckplan steht“ überschneidet sich mit dem Synergie-Score** (Korrelation 0,65). Es bleibt als Zeile, geht aber nicht in „Läuft rund“ ein.

**Genauigkeit:** Bei 5.000 Spielen lagen zwölf Wiederholungen je nach Kennzahl 1 bis 2 Prozentpunkte auseinander, bei 500 Spielen 4 bis 6. Empfohlen sind 5.000 Spiele.

## 5. Grenzen

- **Keine Siegchance.** Gegner, Removal, Konter und Politik fehlen. Die App sagt das direkt unter dem Wert.
- Langsame Decks mit teuren Karten schneiden schlechter ab, auch wenn das Absicht ist. Deshalb gibt es keine Ampelfarben, sondern den Vergleich mit Precons.
- Bedingungen auf Karten werden vereinfacht: X-Kosten, Alternativkosten, Kostensenkung und Länder, die nur manchmal getappt kommen.
- Karten ohne bekannten Regeltext zählen nur mit Kosten und Typ. Fehlen mehr als 5 % der Texte, erscheint ein Hinweis statt eines Werts.

## 6. Umsetzung in Schritten

| Schritt | Inhalt | Fertig, wenn |
|---|---|---|
| 1 | Karten lesen: Farben und getappte Länder, Mana-Artefakte, Mana-Kreaturen, Landsuche, einmaliges und wiederholtes Ziehen (`src/synergy/manaProfile.ts`) | Stichprobe von 200 Karten geprüft, mindestens 95 % richtig |
| 2 | Spielablauf und Kennzahlen (`src/synergy/goldfish.ts`), ohne Oberfläche | Tests mit bekannten Decks. Wahrscheinlichkeit für Länder auf der Starthand stimmt mit der exakten Formel überein |
| 3 | Berechnung im Hintergrund (Web Worker), damit die 3D-Ansicht flüssig bleibt | Am Handy unter 2 Sekunden |
| 4 | Dritte Kachel, Einzelwerte, Schwächster Punkt, Vergleich im Simulationsmodus | In Desktop- und Handygröße geprüft |
| 5 | Prüfstand mit 199 Precons, Dokumentation | Alle Richtungen aus Abschnitt 4 bestätigt |

Regeln und Einstufung von Synergie-Score und Bracket bleiben unverändert. Der Spiel-Worker und die Datenbank sind nicht betroffen.

**Später möglich:** echte Siegquoten aus den Online-Spielen, immer mit Anzahl der Spiele und erst ab einer Mindestmenge. Das braucht eine Speicherung der Ergebnisse und gehört in ein eigenes Konzept.

## 7. Nebenbefund am Prüfstand

Der Zufallsgenerator in `tools/synergy-benchmark.mjs` wiederholt sich nach 10.466 Zahlen. Für eine Simulation mit Millionen Zufallszahlen ist er unbrauchbar, sie bekommt deshalb einen anderen. Das Ergebnis des Synergie-Scores bleibt gültig: Mit einem einwandfreien Generator liegt der Trennwert in vier Messungen bei 0,90 bis 0,93 (dokumentiert: 0,91). Vorschlag: den Generator im Prüfstand in Schritt 5 ersetzen.

## 8. Entscheidungen

| Frage | Empfehlung |
|---|---|
| Eine gemeinsame Gesamtnote? | Nein, drei getrennte Werte |
| Nur Commander? | Ja, zuerst. 60-Karten-Decks brauchen andere Mulligan-Regeln und Vergleichswerte |
| Automatisch oder auf Knopfdruck? | Automatisch, sobald die Ansicht steht |
| Name der Kachel | „Läuft rund“ |
