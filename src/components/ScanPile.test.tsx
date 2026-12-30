// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import ScanPile, { type PileCard } from "./ScanPile";

afterEach(cleanup);
const pile = (count: number): PileCard[] => Array.from({ length: count }, (_, i) => ({ key: i + 1, name: `Karte ${i + 1}`, price: 0.15 }));

describe("ScanPile", () => {
  it("zeigt ohne Karten nichts", () => {
    expect(render(<ScanPile cards={[]} newest={null} />).container.innerHTML).toBe("");
  });

  it("zeigt den Wert der obersten Karte und die Summe", () => {
    const { container } = render(<ScanPile cards={[...pile(2), { key: 3, name: "Teuer", price: 2.5 }]} newest={3} />);
    expect(container.querySelector(".scan-price")?.textContent).toMatch(/^2,50\s€$/);
    expect(screen.getByRole("img", { name: /3 gescannte Karten, zusammen 2,80\s€/ })).toBeTruthy();
  });

  it("begrenzt die Höhe und legt die neueste Karte nach oben", () => {
    const { container } = render(<ScanPile cards={pile(40)} newest={40} />);
    const layers = container.querySelectorAll(".scan-pile-slot");
    expect(layers).toHaveLength(14);
    expect(layers[13].textContent).toBe("Karte 40");
    expect(container.querySelector(".scan-pile-total strong")?.textContent).toBe("40");
  });

  it("nennt fehlende Preise statt 0 €", () => {
    const { container } = render(<ScanPile cards={[{ key: 1, name: "Neu" }]} newest={1} />);
    expect(container.querySelector(".scan-price")?.textContent).toBe("Kein Preis");
  });

  it("animiert nach Rückgängig nicht die Karte darunter", () => {
    const { container, rerender } = render(<ScanPile cards={pile(2)} newest={2} />);
    expect(container.querySelectorAll(".drops")).toHaveLength(1);
    rerender(<ScanPile cards={pile(1)} newest={null} />);
    expect(container.querySelector(".scan-price")).toBeNull();
    expect(container.querySelector(".drops")).toBeNull();
  });
});
