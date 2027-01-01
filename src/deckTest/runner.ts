import type { SimResult } from "../../worker/game/src/simulate.js";
import type { WorkerReply, WorkerRequest } from "./deckTest.worker";
import type { Setup } from "./prepare";

export type Results = { a: Map<number, SimResult>; b: Map<number, SimResult> };
type WorkerLike = Pick<Worker, "postMessage" | "terminate"> & { onmessage: Worker["onmessage"]; onerror: Worker["onerror"] };

const createWorker = (): WorkerLike => new Worker(new URL("./deckTest.worker.ts", import.meta.url), { type: "module" });

/** Ein Kern bleibt für die Oberfläche frei; mehr als 6 Threads bringen auf üblichen Geräten nichts mehr. */
export const threadCount = (cores: number | undefined) => Math.max(1, Math.min(6, (cores ?? 2) - 1));

/**
 * Spielt `games` Partien (mit Vergleichsdeck je zwei mit derselben Startzahl) auf mehrere Threads verteilt.
 * `onProgress` bekommt laufend den Zwischenstand. Rückgabe: Abbruch.
 */
export function runTest(
  setup: Setup,
  games: number,
  { onProgress, onDone, onError, threads = threadCount(navigator.hardwareConcurrency), create = createWorker }: {
    onProgress: (results: Results, done: number, total: number) => void;
    onDone: () => void;
    onError: (message: string) => void;
    threads?: number;
    create?: () => WorkerLike;
  }
): () => void {
  const versions: ("a" | "b")[] = setup.other ? ["a", "b"] : ["a"];
  const total = games * versions.length;
  const results: Results = { a: new Map(), b: new Map() };
  let next = 0;
  let done = 0;
  let stopped = false;
  const workers: WorkerLike[] = [];
  const stop = () => {
    stopped = true;
    for (const worker of workers) worker.terminate();
  };
  const feed = (worker: WorkerLike) => {
    if (next >= total) return;
    const index = next;
    next += 1;
    worker.postMessage({ type: "play", seed: Math.floor(index / versions.length) + 1, version: versions[index % versions.length] } satisfies WorkerRequest);
  };
  for (let i = 0; i < Math.min(threads, total); i += 1) {
    const worker = create();
    workers.push(worker);
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      if (stopped) return;
      const { seed, version, result } = event.data;
      results[version].set(seed, result);
      done += 1;
      onProgress(results, done, total);
      if (done === total) {
        stop();
        onDone();
      } else feed(worker);
    };
    worker.onerror = () => {
      if (stopped) return;
      stop();
      onError("Der Test konnte nicht ausgeführt werden. Bitte die Seite neu laden und erneut versuchen.");
    };
    worker.postMessage({ type: "setup", setup } satisfies WorkerRequest);
    feed(worker);
  }
  return stop;
}
