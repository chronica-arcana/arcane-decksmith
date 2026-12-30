import { describe, expect, it } from "vitest";
import { NameIndex, readingSimilarity } from "./nameIndex";

const index = new NameIndex(["Lightning Bolt", "Lightning Helix", "Blightning", "Maha, Its Feathers Night", "Fire // Ice", "Dragon Egg", "Dragon Eggs"]);

describe("Namenssuche", () => {
  it("findet Namen trotz Lesefehlern und mitgelesener Ränder", () => {
    expect(index.find("Lightning Bolt")).toEqual({ name: "Lightning Bolt", score: 1 });
    expect(index.find("_ightning Bolt |")?.name).toBe("Lightning Bolt");
    expect(index.find("[ Maha, Its Feathers Night 3¢")?.name).toBe("Maha, Its Feathers Night");
  });

  it("kennt die Vorderseite zweigeteilter Karten", () => {
    expect(new NameIndex(["Delver of Secrets // Insectile Aberration"]).find("Delver of Secrets")?.name).toBe("Delver of Secrets");
  });

  it("rät nicht bei unlesbarem oder mehrdeutigem Text", () => {
    expect(index.find("EE SEEPREE")).toBeNull();
    expect(index.find("")).toBeNull();
    expect(new NameIndex(["Goblin King", "Goblin Ring"]).find("Goblin ing")).toBeNull();
  });

  it("wertet Überzähliges am Rand milder als falsche Buchstaben", () => {
    expect(readingSimilarity("x Lightning Bolt 2", "Lightning Bolt")).toBeGreaterThan(readingSimilarity("Lighxning Bo2t", "Lightning Bolt"));
  });
});
