import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { GraphScene, type SceneCallbacks, type SceneInput } from "./graphScene";

export interface GraphCanvasHandle {
  resetCamera: () => void;
  /** Drehen und Zoomen beziehen sich ab jetzt auf diese Karte. */
  focusCard: (id: string, zoomIn?: boolean) => void;
}

/** Dünne React-Hülle um die imperative 3D-Szene. */
const GraphCanvas = forwardRef<GraphCanvasHandle, { input: SceneInput } & SceneCallbacks>(function GraphCanvas(
  { input, onHover, onSelect, onMenu },
  ref
) {
  const container = useRef<HTMLDivElement>(null);
  const scene = useRef<GraphScene | null>(null);
  const callbacks = useRef({ onHover, onSelect, onMenu });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    callbacks.current = { onHover, onSelect, onMenu };
  });

  useEffect(() => {
    if (!container.current) return;
    try {
      scene.current = new GraphScene(container.current, {
        onHover: id => callbacks.current.onHover(id),
        onSelect: id => callbacks.current.onSelect(id),
        onMenu: (id, x, y) => callbacks.current.onMenu(id, x, y)
      });
      if (import.meta.env.DEV) (window as unknown as { __synergyScene?: GraphScene }).__synergyScene = scene.current;
    } catch (error) {
      console.error("3D-Ansicht konnte nicht gestartet werden:", error);
      setFailed(true);
    }
    return () => {
      scene.current?.destroy();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    scene.current?.update(input);
  }, [input]);

  useImperativeHandle(ref, () => ({
    resetCamera: () => scene.current?.resetCamera(),
    focusCard: (id, zoomIn) => scene.current?.focusCard(id, zoomIn)
  }), []);

  return (
    <>
      <div ref={container} className="synergy-canvas" tabIndex={0} role="application" aria-label="3D-Beziehungswolke des Decks. Kontextmenü-Taste oder langes Drücken öffnet das Menü." />
      {failed && (
        <div className="synergy-message" role="alert">
          <h2>3D-Ansicht nicht verfügbar</h2>
          <p>Dein Browser stellt kein WebGL bereit. Bitte Hardwarebeschleunigung aktivieren oder einen anderen Browser verwenden.</p>
        </div>
      )}
    </>
  );
});

export default GraphCanvas;
