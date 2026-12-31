// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FullscreenButton from "./FullscreenButton";

const define = (target: object, key: string, value: unknown) => Object.defineProperty(target, key, { value, configurable: true });

describe("Vollbild am Spieltisch", () => {
  const agent = navigator.userAgent;
  let current: Element | null = null;
  const enter = vi.fn(async () => {
    current = document.documentElement;
    document.dispatchEvent(new Event("fullscreenchange"));
  });
  const leave = vi.fn(async () => {
    current = null;
    document.dispatchEvent(new Event("fullscreenchange"));
  });

  beforeEach(() => {
    current = null;
    define(document, "fullscreenEnabled", true);
    Object.defineProperty(document, "fullscreenElement", { get: () => current, configurable: true });
    define(document, "exitFullscreen", leave);
    define(document.documentElement, "requestFullscreen", enter);
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    define(navigator, "userAgent", agent);
    define(navigator, "standalone", undefined);
  });

  it("schaltet das Vollbild an und wieder aus", async () => {
    render(<FullscreenButton />);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Vollbild" })));
    expect(enter).toHaveBeenCalledOnce();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Vollbild beenden" })));
    expect(leave).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Vollbild" })).toBeTruthy();
  });

  it("endet beim Verlassen des Raums", async () => {
    const { unmount } = render(<FullscreenButton />);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Vollbild" })));
    unmount();
    expect(leave).toHaveBeenCalledOnce();
  });

  it("erklärt auf dem iPhone den Weg über den Home-Bildschirm", () => {
    define(navigator, "userAgent", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)");
    const { container } = render(<div className="room"><header><FullscreenButton /></header></div>);
    fireEvent.click(screen.getByRole("button", { name: "Vollbild" }));
    expect(enter).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("Zum Home-Bildschirm");
    expect(dialog.closest("header")).toBeNull();
    expect(container.contains(dialog)).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Verstanden" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("fehlt, wenn die Seite schon vom Home-Bildschirm läuft oder der Browser es nicht kann", () => {
    define(navigator, "standalone", true);
    render(<FullscreenButton />);
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
    define(navigator, "standalone", undefined);
    define(document, "fullscreenEnabled", false);
    render(<FullscreenButton />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
