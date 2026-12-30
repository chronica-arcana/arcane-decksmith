import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { availableFinishes, euroPriceFor, getCardByFuzzyName, getCardBySetAndCollectorNumber, getCardNames, getPaperPrintings, getPrintedName, getSets, imageFor, type ScryfallCard, type ScryfallSet } from "../scryfall";
import { openBackCamera, setTorch, stopCamera, supportsTorch } from "../scanner/camera";
import { difference, shrink, type GrayImage, type Rect } from "../scanner/cardGeometry";
import { FrameGrabber, guideFor, stripsFor } from "../scanner/frameReader";
import { CardIdentifier } from "../scanner/identifier";
import { NameIndex } from "../scanner/nameIndex";
import { loadCardReader, releaseCardReader, type CardReader } from "../scanner/ocr";
import type { CardFinish } from "../types";
import ScanPile from "./ScanPile";
import "./scanner.css";
import { useDialogA11y } from "./useDialogA11y";

type CardScannerProps = {
  onClose: () => void;
  /** Ein Exemplar mehr (1) oder weniger (-1) in der Sammlung. */
  onScan: (card: ScryfallCard, finish: CardFinish, delta: 1 | -1) => Promise<unknown>;
};

type Scanned = { key: number; card: ScryfallCard; finish: CardFinish };
type Progress = { name?: string; setCode?: string; collectorNumber?: string };

/** So lange wartet der Scanner auf Set und Nummer, bevor er die Versionen zur Auswahl zeigt. */
const CHOICE_AFTER_MS = 1800;
const TIP_AFTER_MS = 6000;
/** Unterschied zum Bild der erkannten Karte, ab dem eine neue Karte erwartet wird. */
const NEW_SCENE = 13;
const MOVING = 9;

const pause = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms));
const smallImage = (card: ScryfallCard) => card.image_uris?.small ?? card.card_faces?.[0]?.image_uris?.small ?? imageFor(card);

function finishFor(card: ScryfallCard, wanted: CardFinish): CardFinish {
  const options = availableFinishes(card);
  return options.length === 0 || options.includes(wanted) ? wanted : options[0];
}

export default function CardScanner({ onClose, onScan }: CardScannerProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const guideRef = useRef<Rect | null>(null);
  useDialogA11y(dialogRef, onClose);

  const [guide, setGuide] = useState<Rect | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [progress, setProgress] = useState<Progress>({});
  const [choices, setChoices] = useState<ScryfallCard[]>([]);
  const [scanned, setScanned] = useState<Scanned[]>([]);
  /** Zuletzt abgelegte Karte; nur sie wird im Stapel animiert. */
  const [newest, setNewest] = useState<number | null>(null);
  const [recognized, setRecognized] = useState(false);
  const [showTip, setShowTip] = useState(false);
  const [finish, setFinish] = useState<CardFinish>("nonfoil");
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  const nextKey = useRef(1);
  const finishRef = useRef(finish);
  const onScanRef = useRef(onScan);
  /** Vom Scan-Ablauf gesetzt: hält an, bis eine andere Karte im Bild liegt. */
  const holdRef = useRef<() => void>(() => undefined);
  const lastCardRef = useRef<string | null>(null);
  useEffect(() => {
    finishRef.current = finish;
    onScanRef.current = onScan;
  });

  const add = useCallback((card: ScryfallCard, wanted: CardFinish) => {
    const entry: Scanned = { key: nextKey.current++, card, finish: finishFor(card, wanted) };
    lastCardRef.current = card.id;
    setScanned(current => [...current, entry]);
    setNewest(entry.key);
    setNotice("");
    setChoices([]);
    setProgress({ name: card.name, setCode: card.set, collectorNumber: card.collector_number });
    setRecognized(true);
    navigator.vibrate?.(45);
    // Gespeichert wird im Hintergrund: Die nächste Karte muss darauf nicht warten
    onScanRef.current(card, entry.finish, 1).catch(cause => {
      console.error("Gescannte Karte nicht gespeichert:", cause);
      setScanned(current => current.filter(item => item.key !== entry.key));
      setNewest(current => (current === entry.key ? null : current));
      if (lastCardRef.current === card.id) lastCardRef.current = null;
      setNotice(`${card.name} wurde nicht gespeichert. Bitte noch einmal scannen.`);
    });
  }, []);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const measure = () => {
      const { clientWidth, clientHeight } = video;
      if (!clientWidth || !clientHeight) return;
      const next = guideFor(clientWidth, clientHeight, 64, Math.min(250, clientHeight * 0.32));
      guideRef.current = next;
      setGuide(next);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(video);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let active = true;
    let sets: ScryfallSet[] = [];
    let names: NameIndex | null = null;
    let reader: CardReader | null = null;
    const grabber = new FrameGrabber();

    // Zustand der gerade betrachteten Karte
    let current: GrayImage | null = null;
    let held: GrayImage | null = null;
    let scene: GrayImage | null = null;
    let attempt = 0;
    let since = performance.now();
    let nameSince = 0;

    const startOver = () => {
      identifier.reset();
      since = performance.now();
      nameSince = 0;
      setProgress({});
      setChoices([]);
      setRecognized(false);
      setShowTip(false);
    };

    const evaluate = () => {
      if (!active || held) return;
      const result = identifier.result();
      if (result.status === "found") {
        holdRef.current();
        if (result.card.id === lastCardRef.current) {
          setProgress({ name: result.card.name, setCode: result.card.set, collectorNumber: result.card.collector_number });
          setRecognized(true);
          setNotice("Dieselbe Karte wie eben. Für ein weiteres Exemplar auf +1 tippen.");
        } else add(result.card, finishRef.current);
        return;
      }
      const { name, setCode, collectorNumber, printings } = result;
      setProgress(before => (before.name === name && before.setCode === setCode && before.collectorNumber === collectorNumber ? before : { name, setCode, collectorNumber }));
      const now = performance.now();
      if (name && !nameSince) nameSince = now;
      if (nameSince && now - nameSince > CHOICE_AFTER_MS && printings.length > 0) {
        // Gelesenes Set zuerst
        const sorted = [...printings].sort((a, b) => Number(b.set === setCode) - Number(a.set === setCode));
        setChoices(before => (before.length === sorted.length && before[0]?.id === sorted[0].id ? before : sorted));
      }
      setShowTip(!name && now - since > TIP_AFTER_MS);
    };

    const identifier = new CardIdentifier({
      names: () => names,
      sets: () => sets,
      exact: getCardBySetAndCollectorNumber,
      printedName: getPrintedName,
      printings: getPaperPrintings,
      translate: async reading => (await getCardByFuzzyName(reading))?.name ?? null
    }, evaluate);

    holdRef.current = () => {
      held = current;
      attempt = 0;
      identifier.reset();
    };

    const scan = async () => {
      let previous: GrayImage | null = null;
      let skipped = 0;
      let changed = 0;
      while (active) {
        const video = videoRef.current;
        const frame = video && guideRef.current && !document.hidden && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA ? grabber.grab(video, guideRef.current) : null;
        if (!frame || !reader) {
          await pause(120);
          continue;
        }
        current = shrink(frame.image, 28, 38);
        const motion: number = previous ? difference(current, previous) : 0;
        previous = current;

        if (held) {
          changed = difference(current, held) > NEW_SCENE ? changed + 1 : 0;
          if (changed >= 2) {
            held = null;
            scene = null;
            changed = 0;
            startOver();
          } else await pause(70);
          continue;
        }
        // Während der Bewegung ist die Schrift verwischt; kurz auf Ruhe warten, aber nicht endlos
        if (motion > MOVING && skipped < 6) {
          skipped += 1;
          await pause(45);
          continue;
        }
        skipped = 0;
        if (scene && difference(current, scene) > NEW_SCENE) startOver();
        scene = current;

        try {
          const strips = stripsFor(frame.image, frame.guide, attempt);
          const text = await reader.read(strips.title, strips.collector);
          if (!active) return;
          // Bis dahin kann eine Antwort von Scryfall die Karte schon bestimmt haben
          if (held) continue;
          identifier.observe(text.title, text.collector);
          evaluate();
          attempt += 1;
        } catch (cause) {
          console.error("Scanner: Bild nicht gelesen", cause);
          await pause(300);
        }
        // Dem Browser Zeit zum Zeichnen lassen
        await pause(0);
      }
    };

    const boot = async () => {
      try {
        // Kamera sofort zeigen, die Texterkennung lädt daneben
        const camera = openBackCamera().then(async stream => {
          if (!active) return stopCamera(stream);
          streamRef.current = stream;
          setTorchAvailable(supportsTorch(stream));
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            await videoRef.current.play();
          }
        });
        void getCardNames().then(async list => {
          await pause(0);
          if (active) names = new NameIndex(list);
        }).catch(cause => console.warn("Scanner: Namensverzeichnis nicht geladen", cause));
        [, sets, reader] = await Promise.all([camera, getSets(), loadCardReader()]);
        if (!active) return;
        since = performance.now();
        setReady(true);
        await scan();
      } catch (cause) {
        if (!active || (cause instanceof DOMException && cause.name === "AbortError")) return;
        console.error(cause);
        setError(cause instanceof DOMException && cause.name === "NotAllowedError"
          ? "Der Zugriff auf die Kamera ist nicht erlaubt. Bitte erlaube ihn in den Browser-Einstellungen für diese Seite."
          : cause instanceof Error ? cause.message : "Kamera oder Texterkennung konnte nicht gestartet werden.");
      }
    };
    void boot();

    return () => {
      active = false;
      identifier.reset();
      stopCamera(streamRef.current);
      streamRef.current = null;
      releaseCardReader();
    };
  }, [add]);

  const last = scanned.at(-1);

  const undo = () => {
    if (!last) return;
    setScanned(current => current.filter(item => item.key !== last.key));
    setNewest(null);
    lastCardRef.current = null;
    setNotice(`${last.card.name} wieder entfernt.`);
    onScan(last.card, last.finish, -1).catch(cause => {
      console.error("Karte nicht entfernt:", cause);
      setNotice(`${last.card.name} konnte nicht aus der Sammlung entfernt werden.`);
    });
  };

  const choose = (card: ScryfallCard) => {
    holdRef.current();
    add(card, finish);
  };

  const toggleTorch = async () => {
    if (streamRef.current && await setTorch(streamRef.current, !torchOn)) setTorchOn(!torchOn);
  };

  const steps = [["Name", progress.name], ["Set", progress.setCode?.toUpperCase()], ["Nummer", progress.collectorNumber]] as const;

  return createPortal(
    <div ref={dialogRef} className="scanner-backdrop" role="dialog" aria-modal="true" aria-label="Kartenscanner">
      <div className="scanner-shell">
        <div className="scanner-camera">
          <video ref={videoRef} playsInline muted autoPlay />
          {guide && !error && (
            <div className={`scanner-guide${recognized ? " done" : ""}`} aria-hidden="true" style={{ left: guide.x, top: guide.y, width: guide.width, height: guide.height }} />
          )}
        </div>

        <div className="scanner-top">
          {torchAvailable && (
            <button className="secondary" type="button" aria-pressed={torchOn} onClick={() => void toggleTorch()}>{torchOn ? "Licht aus" : "Licht an"}</button>
          )}
          <button className="scanner-close" type="button" onClick={onClose} aria-label="Scanner schließen">×</button>
        </div>

        {error ? (
          <div className="scanner-panel scanner-error">
            <strong>Scanner nicht verfügbar</strong>
            <p>{error}</p>
            <button className="secondary" type="button" onClick={onClose}>Schließen</button>
          </div>
        ) : (
          <>
            <ScanPile newest={newest} cards={scanned.map(({ key, card, finish: used }) => ({ key, name: card.name, image: smallImage(card), price: euroPriceFor(card, used) }))} />
            <div className={`scanner-panel${last ? " with-pile" : ""}`}>
              {choices.length > 0 && (
                <div className="scanner-choices">
                  <p>{progress.name}: Welche Version ist es?</p>
                  <div>
                    {choices.map(card => (
                      <button key={card.id} type="button" className="secondary" onClick={() => choose(card)} aria-label={`${card.set_name ?? card.set}, Nummer ${card.collector_number}`}>
                        {smallImage(card) && <img src={smallImage(card)} alt="" loading="lazy" />}
                        <span>{card.set.toUpperCase()} · {card.collector_number}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="scanner-status" aria-live="polite">
                {!ready ? <p>Texterkennung wird geladen …</p> : (
                  <ul>
                    {steps.map(([label, value]) => <li key={label} className={value ? "read" : ""}><small>{label}</small>{value ?? "…"}</li>)}
                  </ul>
                )}
                {ready && notice && <p>{notice}</p>}
                {ready && !notice && !progress.name && <p>{showTip ? "Nichts erkannt: Karte ganz in den Rahmen legen, Spiegelungen vermeiden." : last ? "Nächste Karte in den Rahmen legen." : "Karte in den Rahmen legen."}</p>}
              </div>

              <div className="scanner-actions">
                <div className="scanner-finish" role="group" aria-label="Ausführung der nächsten Karten">
                  {(["nonfoil", "foil"] as const).map(option => (
                    <button key={option} type="button" aria-pressed={finish === option} onClick={() => setFinish(option)}>{option === "foil" ? "Foil" : "Normal"}</button>
                  ))}
                </div>
                {last && (
                  <>
                    <button className="secondary" type="button" onClick={undo} aria-label={`${last.card.name} wieder entfernen`}>Rückgängig</button>
                    <button className="primary" type="button" onClick={() => add(last.card, finish)} aria-label={`Noch ein Exemplar von ${last.card.name}`}>+1</button>
                  </>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
