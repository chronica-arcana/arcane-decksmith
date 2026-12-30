import { describe, expect, it } from "vitest";
import { matchPrinting, parseScannerMetadata } from "./cardRecognition";
import type { ScryfallCard, ScryfallSet } from "../scryfall";

const sets = ["ONE", "ALL", "WAR", "ICE", "VOW", "MKM"].map(code => ({ code: code.toLowerCase(), name: code }) as ScryfallSet);

describe("parseScannerMetadata", () => {
  it("liest Set, Nummer und Sprache aus der Metadatenzeile", () => {
    const text = [
      "Elesh Norn, Mother of Machines",
      "Legendary Creature — Phyrexian Praetor",
      "Vigilance",
      "4/7",
      "0010/0271 M",
      "ONE • EN Martina Fačková"
    ].join("\n");
    expect(parseScannerMetadata(text, sets)).toMatchObject({ setCode: "one", collectorNumber: "10", language: "en" });
  });

  it("ignoriert Set- und Sprachcodes im Regeltext", () => {
    const text = [
      "Lightning Helix",
      "Lightning Helix deals 3 damage to any target and you gain 3 life. ALL IT DOES IS WAR ON ICE",
      "LA ES DE"
    ].join("\n");
    const result = parseScannerMetadata(text, sets);
    expect(result.setCode).toBeUndefined();
    expect(result.language).toBeUndefined();
    expect(result.collectorNumber).toBeUndefined();
  });

  it("wertet Jahreszahlen nicht als Collector Number", () => {
    const text = ["TM & © 2021/2022 Wizards of the Coast", "ONE • EN"].join("\n");
    expect(parseScannerMetadata(text, sets).collectorNumber).toBeUndefined();
  });

  it("erkennt das neuere Format mit Seltenheitsbuchstaben", () => {
    const text = ["Some Card", "R 0123", "MKM • DE Artist"].join("\n");
    expect(parseScannerMetadata(text, sets)).toMatchObject({ setCode: "mkm", collectorNumber: "123", language: "de" });
  });

  it("erkennt A-Nummern", () => {
    const text = ["A-Mischievous Catgeist", "A-69/277 U", "VOW • EN"].join("\n");
    expect(parseScannerMetadata(text, sets)).toMatchObject({ setCode: "vow", collectorNumber: "a-69" });
  });

  it("4/7 (Stärke/Widerstand) zählt nicht ohne Metadatenkontext als Set", () => {
    const text = ["Some Creature", "War Elemental", "4/7"].join("\n");
    const result = parseScannerMetadata(text, sets);
    expect(result.setCode).toBeUndefined();
  });

  it("gleicht verwechselte Zeichen in Kürzel und Nummer aus", () => {
    expect(parseScannerMetadata("U 00S0\n0NE • DE", sets)).toMatchObject({ setCode: "one", collectorNumber: "50", language: "de" });
  });

  it("liest die Nummer älterer Karten auch ohne Schrägstrich", () => {
    expect(parseScannerMetadata("Wizards of the Coast 50274", sets).collectorNumber).toBe("50");
  });

  it("merkt sich ein unbekanntes Kürzel als Vermutung", () => {
    expect(parseScannerMetadata("U 0123\nM8M", sets)).toMatchObject({ collectorNumber: "123", setGuess: "m8m" });
  });
});

describe("matchPrinting", () => {
  const card = (set: string, number: string) => ({ id: `${set}${number}`, set, collector_number: number }) as ScryfallCard;
  const cards = [card("one", "10"), card("mkm", "120"), card("mkm", "320"), card("vow", "77")];

  it("braucht bei passender Nummer und passendem Set nur eine Lesung", () => {
    expect(matchPrinting(cards, [{ raw: "", setCode: "mkm", collectorNumber: "120" }])).toBe(cards[1]);
  });

  it("nutzt das Set allein nur, wenn die Karte dort einmal vorkommt", () => {
    expect(matchPrinting(cards, [{ raw: "", setCode: "vow" }])).toBe(cards[3]);
    expect(matchPrinting(cards, [{ raw: "", setCode: "mkm" }])).toBeNull();
  });

  it("verwechselt ohne Set-Kürzel keine ähnlichen Nummern", () => {
    const bolts = [card("2x2", "117"), card("2x2", "386"), card("pd2", "17"), card("m10", "146")];
    const number = (collectorNumber: string, setCode?: string) => ({ raw: "", collectorNumber, setCode });
    expect(matchPrinting(bolts, [number("17"), number("17")])).toBeNull();
    expect(matchPrinting(bolts, [{ raw: "", setCode: "2x2" }, number("17")])).toBe(bolts[0]);
    expect(matchPrinting(bolts, [number("146")])).toBeNull();
    expect(matchPrinting(bolts, [number("146"), number("146")])).toBe(bolts[3]);
  });

  it("lässt Mehrdeutiges offen", () => {
    expect(matchPrinting(cards, [{ raw: "", setCode: "mkm", collectorNumber: "220" }])).toBeNull();
    expect(matchPrinting(cards, [])).toBeNull();
  });
});
