import { getSession } from "./auth";

/** Adresse des KI-Workers, konfigurierbar über VITE_AI_WORKER_URL (Standard: bestehender Cloudflare Worker). */
export const AI_WORKER_URL =
  import.meta.env.VITE_AI_WORKER_URL?.trim() ||
  "https://arcane-decksmith-ai.arcane-decksmith-api.workers.dev";

/** Schickt eine Anfrage an einen JSON-Endpunkt des KI-Workers; Fehler kommen als lesbarer deutscher Text. */
export async function postAiWorker(path: string, body: unknown): Promise<unknown> {
  const session = await getSession();
  if (!session) throw new Error("Bitte melde dich an, um die KI zu nutzen.");
  let response: Response;
  try {
    response = await fetch(`${AI_WORKER_URL.replace(/\/+$/, "")}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.accessToken}` },
      body: JSON.stringify(body)
    });
  } catch {
    throw new Error("Der KI-Dienst ist nicht erreichbar. Bitte prüfe deine Internetverbindung.");
  }
  const data = (await response.json().catch(() => ({}))) as { error?: unknown };
  if (response.ok) return data;
  if (response.status === 404) throw new Error("Der KI-Dienst kennt diese Funktion noch nicht. Der KI-Worker muss aktualisiert werden.");
  throw new Error(typeof data.error === "string" ? data.error : `Die KI-Anfrage ist fehlgeschlagen (${response.status}).`);
}
