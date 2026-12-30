import { describe, expect, it, vi } from "vitest";
import type { ScryfallCard, ScryfallSet } from "../scryfall";
import { CardIdentifier, cleanTitle, type IdentifierSources } from "./identifier";
import { NameIndex } from "./nameIndex";

const card = (name: string, set: string, number: string) => ({ id: `${set}-${number}`, name, set, collector_number: number }) as ScryfallCard;
const sets = ["m10", "2x2", "blb", "dsk"].map(code => ({ code })) as ScryfallSet[];
const bolts = [card("Lightning Bolt", "m10", "146"), card("Lightning Bolt", "2x2", "117"), card("Lightning Bolt", "2x2", "386")];
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

function setup(overrides: Partial<IdentifierSources> = {}) {
  const names = new NameIndex(["Lightning Bolt", "Shock", "Cracked Skull", "Maha, Its Feathers Night"]);
  const sources: IdentifierSources = {
    names: () => names,
    sets: () => sets,
    exact: vi.fn(async (set: string, number: string) => bolts.find(item => item.set === set && item.collector_number === number) ?? null),
    printedName: vi.fn(async () => null),
    printings: vi.fn(async (name: string) => ({ cards: name === "Lightning Bolt" ? bolts : [], complete: true })),
    translate: vi.fn(async () => null),
    ...overrides
  };
  return { sources, identifier: new CardIdentifier(sources, () => undefined) };
}

describe("Karte aus Name, Set-Kürzel und Nummer bestimmen", () => {
  it("erkennt die Druckversion schon nach einem Bild", async () => {
    const { identifier } = setup();
    identifier.observe("Lightning Bolt", "117/331 U\n2X2 • EN");
    await tick();
    expect(identifier.result()).toEqual({ status: "found", card: bolts[1] });
  });

  it("gleicht ein falsch gelesenes Zeichen der Nummer über den Namen aus", async () => {
    const { identifier } = setup();
    identifier.observe("Lightning Bolt", "U 0111\n2X2 • EN");
    await tick();
    expect(identifier.result()).toEqual({ status: "found", card: bolts[1] });
  });

  it("legt sich nicht fest, solange nur der Name bekannt ist, und nennt die Versionen", async () => {
    const { identifier } = setup();
    identifier.observe("Lightning Bolt", "");
    identifier.observe("Lightning Bolt", "");
    await tick();
    expect(identifier.result()).toMatchObject({ status: "searching", name: "Lightning Bolt", printings: bolts });
  });

  it("nimmt eine nur einmal gedruckte Karte allein über den Namen", async () => {
    const maha = card("Maha, Its Feathers Night", "blb", "100");
    const { identifier } = setup({ printings: async () => ({ cards: [maha], complete: true }) });
    identifier.observe("Maha, Its Feathers Night 3", "");
    await tick();
    expect(identifier.result().status).toBe("searching");
    identifier.observe("Maha, Its Feathers Night", "");
    expect(identifier.result()).toEqual({ status: "found", card: maha });
  });

  it("verwirft Set und Nummer, die nicht zum Namen passen", async () => {
    const other = card("Shock", "m10", "155");
    const { identifier } = setup({ exact: async () => other });
    identifier.observe("Lightning Bolt", "155/249 C\nM10 • EN");
    await tick();
    expect(identifier.result()).not.toMatchObject({ card: other });
  });

  it("erkennt deutsche Karten am aufgedruckten Namen", async () => {
    const skull = card("Cracked Skull", "dsk", "88");
    const { identifier, sources } = setup({ exact: async () => skull, printedName: vi.fn(async () => "Gebrochener Schädel") });
    identifier.observe("[ Gebrochener Schidel V", "C 0088\nDSK • DE");
    await tick();
    expect(sources.printedName).toHaveBeenCalledWith("dsk", "88", "de");
    expect(identifier.result()).toEqual({ status: "found", card: skull });
  });

  it("vergisst beim Kartenwechsel auch noch laufende Abfragen", async () => {
    const { identifier } = setup();
    identifier.observe("Lightning Bolt", "117/331 U\n2X2 • EN");
    identifier.reset();
    await tick();
    expect(identifier.result()).toMatchObject({ status: "searching", printings: [] });
  });

  it("fragt dieselbe Karte nicht mehrfach ab", async () => {
    const { identifier, sources } = setup({ exact: vi.fn(async () => null) });
    for (let i = 0; i < 4; i += 1) identifier.observe("Lightning Bolt", "999/331 U\n2X2 • EN");
    await tick();
    identifier.observe("Lightning Bolt", "999/331 U\n2X2 • EN");
    expect(sources.exact).toHaveBeenCalledTimes(1);
    expect(sources.printings).toHaveBeenCalledTimes(1);
  });

  it("säubert Titel für die Übersetzung", () => {
    expect(cleanTitle("( Sturmjägertalent 2 ¢")).toBe("Sturmjägertalent");
    expect(cleanTitle("[ Luftschiff-Freibeuter 3 u")).toBe("Luftschiff-Freibeuter");
  });
});
