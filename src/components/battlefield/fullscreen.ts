import { useEffect, useState } from "react";

/** Ältere iPads kennen nur die Fassung mit Vorsilbe. */
type PrefixedDocument = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void; webkitFullscreenEnabled?: boolean };
type PrefixedElement = HTMLElement & { webkitRequestFullscreen?: () => void };

const activeElement = () => document.fullscreenElement ?? (document as PrefixedDocument).webkitFullscreenElement ?? null;

/** Vom Home-Bildschirm gestartet: Die Leisten des Browsers fehlen dann schon. */
const isInstalled = () =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true ||
  (typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches);

/**
 * Welche Art Vollbild geht hier? `api`: Der Browser kann es selbst. `install`: Safari auf dem iPhone lässt es für Webseiten
 * nicht zu, dort hilft nur der Home-Bildschirm. `none`: schon ohne Leisten oder gar nicht möglich.
 */
export function fullscreenMode(): "api" | "install" | "none" {
  if (isInstalled()) return "none";
  if (/iPhone|iPod/.test(navigator.userAgent)) return "install";
  return document.fullscreenEnabled || (document as PrefixedDocument).webkitFullscreenEnabled ? "api" : "none";
}

export async function enterFullscreen(): Promise<void> {
  const root = document.documentElement as PrefixedElement;
  try {
    if (root.requestFullscreen) await root.requestFullscreen({ navigationUI: "hide" });
    else root.webkitRequestFullscreen?.();
    // Querformat festhalten, wo der Browser das kann (Android)
    await (screen.orientation as ScreenOrientation & { lock?: (to: string) => Promise<void> })?.lock?.("landscape");
  } catch {
    // Abgelehnt oder Sperre nicht möglich: Der Tisch bleibt trotzdem spielbar
  }
}

export async function leaveFullscreen(): Promise<void> {
  if (!activeElement()) return;
  try {
    if (document.exitFullscreen) await document.exitFullscreen();
    else (document as PrefixedDocument).webkitExitFullscreen?.();
  } catch {
    // war schon beendet
  }
}

/** Läuft gerade Vollbild? Folgt auch dem Beenden per Wischen oder Esc. */
export function useFullscreen(): boolean {
  const [on, setOn] = useState(() => Boolean(activeElement()));
  useEffect(() => {
    const update = () => setOn(Boolean(activeElement()));
    document.addEventListener("fullscreenchange", update);
    document.addEventListener("webkitfullscreenchange", update);
    return () => {
      document.removeEventListener("fullscreenchange", update);
      document.removeEventListener("webkitfullscreenchange", update);
    };
  }, []);
  return on;
}
