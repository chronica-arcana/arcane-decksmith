import ForceGraph3D, { type ForceGraph3DInstance, type LinkObject, type NodeObject } from "3d-force-graph";
import { Vector3, type Object3D, type PerspectiveCamera } from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import type { Connectivity } from "../score";
import type { SynergyEdge, SynergyGraph, SynergyNode } from "../types";
import { ROLE_COLORS, type Display, type EdgeDisplay, type ViewState } from "../view";
import { CardSprite } from "./cardSprite";
import { pickCard, TouchGestures, type CardArea } from "./touch";
import { TrailSystem } from "./trails";

/** Eigene Hüllen um Knoten/Kanten: Die Bibliothek schreibt Positionen hinein, die Engine-Daten bleiben unberührt. */
type SceneNode = NodeObject & { id: string; data: SynergyNode; fx?: number; fy?: number; fz?: number };
/** `__lineObj` hinterlegt die Bibliothek: das gezeichnete Objekt der Kante. */
type SceneLink = LinkObject<SceneNode> & { id: string; data: SynergyEdge; __lineObj?: Object3D };

export interface SceneCallbacks {
  onHover: (id: string | null) => void;
  onSelect: (id: string | null) => void;
  /** Rechtsklick oder langes Drücken; `null` steht für die freie Fläche. */
  onMenu: (id: string | null, x: number, y: number) => void;
}

export interface SceneInput {
  graph: SynergyGraph;
  view: ViewState;
  display: Display;
  connectivity: Map<string, Connectivity>;
  keyCards: Set<string>;
}

interface Tween {
  node: SceneNode;
  from: Vector3;
  to: Vector3;
  start: number;
  duration: number;
}

/** Dreh- und Zoompunkt an einer Karte; `last` fehlt, bis die Fahrt beginnt. */
interface Pivot {
  id: string;
  last?: Vector3;
  /** Noch zurückzulegender Weg des Drehpunkts. */
  remaining: Vector3;
  /** Gewünschter Abstand der Kamera, falls herangezoomt werden soll. */
  distance: number | null;
}

interface OrbitLike {
  target: Vector3;
  minDistance: number;
  enableDamping: boolean;
  dampingFactor: number;
  addEventListener: (type: "start", listener: () => void) => void;
}

const RESET_MS = 900;
/** Abstand, bei dem eine Karte gut lesbar im Bild steht. */
const CARD_DISTANCE = 55;
const BASIC_LAND_RADIUS = 230;
const HAND_RADIUS_X = 50;
const HAND_RADIUS_Y = 30;
const EDGE_RGB = { synergy: "74, 222, 128", loop: "255, 214, 92", conflict: "255, 84, 84", mana: "125, 211, 252" } as const;
const EDGE_ALPHA = { hidden: 0, dimmed: 0.04, normal: 0.34, highlighted: 0.9 } as const;
/** Auf dem Handy ist die Wolke klein und das Display hell umleuchtet: Linien im Ruhezustand kräftiger. */
const EDGE_ALPHA_COARSE = { hidden: 0, dimmed: 0.07, normal: 0.68, highlighted: 0.95 } as const;
/** Mindestbreite der Linien in CSS-Pixeln. Einfache GL-Linien sind immer genau einen Gerätepixel breit – am Handy ein Drittel davon. */
const EDGE_PIXELS = { fine: { normal: 1, highlighted: 1.5 }, coarse: { normal: 1.7, highlighted: 2.4 } } as const;
const TUBE = 1; // Grundbreite aller Röhren; die sichtbare Breite setzt `sizeLinks` je Bild

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** Kapselt 3d-force-graph vollständig; React kennt nur `update`, `resetCamera` und `destroy`. */
export class GraphScene {
  private readonly graph: ForceGraph3DInstance<SceneNode, SceneLink>;
  private readonly trails = new TrailSystem();
  private readonly nodes = new Map<string, SceneNode>();
  private readonly sprites = new Map<string, CardSprite>();
  private links: SceneLink[] = [];
  private input: SceneInput | null = null;
  private structure = "";
  private visible = "";
  /** Nach neuem Aufbau einmal einpassen, sobald die Wolke ruht; spätere Pausen der Engine lassen die Kamera in Ruhe. */
  private fitPending = false;
  private tweens: Tween[] = [];
  private handKey = "";
  private frame = 0;
  private hovered: string | null = null;
  private userMoved = false;
  private pivot: Pivot | null = null;
  /** Bis dahin fährt die Bibliothek die Kamera selbst. */
  private cameraBusyUntil = 0;
  private lastTick = 0;
  private fitTimer = 0;
  private readonly reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  private readonly resizeObserver: ResizeObserver;
  private readonly gestures: TouchGestures;
  private readonly onContextMenu = (event: MouseEvent) => {
    event.preventDefault();
    // Rechte Maustaste meldet die Bibliothek selbst (und unterscheidet sie vom Schwenken);
    // hier bleiben Kontextmenü-Taste und Strg+Klick
    if (event.button === 2 || this.gestures.active) return; // langes Drücken meldet TouchGestures
    const box = this.container.getBoundingClientRect();
    const keyboard = event.clientX === 0 && event.clientY === 0;
    this.callbacks.onMenu(this.hovered, keyboard ? box.left + box.width / 2 : event.clientX, keyboard ? box.top + box.height / 2 : event.clientY);
  };

  /** Handy/Tablet: Bedienung mit dem Finger */
  private readonly coarse = Boolean(window.matchMedia?.("(pointer: coarse)").matches);

  constructor(private readonly container: HTMLElement, private readonly callbacks: SceneCallbacks) {
    this.graph = new ForceGraph3D(container, { controlType: "orbit", rendererConfig: { antialias: true, alpha: true } }) as unknown as ForceGraph3DInstance<SceneNode, SceneLink>;
    this.graph
      .backgroundColor("#050912")
      .showNavInfo(false)
      .width(container.clientWidth)
      .height(container.clientHeight)
      .nodeLabel(() => "")
      .linkLabel(() => "")
      .nodeThreeObject((node: SceneNode) => this.spriteFor(node).sprite as Object3D)
      .nodeVisibility((node: SceneNode) => this.input?.display.nodes.get(node.id) !== "hidden")
      .linkVisibility((link: SceneLink) => (this.input?.display.edges.get(link.id) ?? "hidden") !== "hidden")
      .linkOpacity(0.99) // unter 1 schreiben Kanten keine Tiefe: Karten liegen immer sauber darüber
      .linkResolution(5)
      .linkWidth((link: SceneLink) => (link.data.kind === "conflict" ? 0 : TUBE))
      .linkColor((link: SceneLink) => this.linkColor(link))
      .linkDirectionalParticles((link: SceneLink) => (link.data.kind === "loop" && !this.reducedMotion ? 4 : 0))
      .linkDirectionalParticleWidth(1.8)
      .linkDirectionalParticleSpeed(0.006)
      .linkDirectionalParticleColor(() => "#fff2b8")
      // Konflikte gestrichelt; `false` lässt die Bibliothek ihre normale Linie zeichnen
      .linkThreeObject(((link: SceneLink) => (link.data.kind === "conflict" ? dashedLine() : false)) as unknown as (link: SceneLink) => Object3D)
      .linkPositionUpdate((object, { start, end }, link) => {
        if (link.data.kind !== "conflict") return false;
        const line = object as unknown as Line2;
        line.geometry.setPositions([start.x, start.y, start.z, end.x, end.y, end.z]);
        line.computeLineDistances();
        return true;
      })
      .onNodeHover(node => {
        if (this.gestures.active && node) return; // der Finger „überfährt“ beim Drehen ständig Karten
        this.hovered = node?.id ?? null;
        this.callbacks.onHover(this.hovered);
      })
      .onNodeClick((node, event) => {
        if (isTouch(event)) return;
        this.focusCard(node.id);
        this.callbacks.onSelect(node.id);
      })
      .onBackgroundClick(event => { if (!isTouch(event)) this.callbacks.onSelect(null); })
      .onNodeRightClick((node, event) => this.callbacks.onMenu(node.id, event.clientX, event.clientY))
      .onBackgroundRightClick(event => this.callbacks.onMenu(null, event.clientX, event.clientY))
      .onNodeDragEnd(node => {
        // Der Kommandant kehrt in die Mitte zurück, alles andere schwingt frei weiter
        if (node.data.isCommander && !this.handKey) this.pinCommanders();
      })
      .cooldownTime(9000)
      .d3VelocityDecay(0.32)
      .onEngineStop(() => {
        if (this.fitPending) this.autoFit();
        this.fitPending = false;
      });

    this.graph.d3Force("center", null); // würde die Wolke verschieben, sobald Karten auf der Hand liegen
    this.graph.d3Force("charge")?.strength(-150).distanceMax(320);
    const link = this.graph.d3Force("link");
    link?.distance((item: SceneLink) => (item.data.kind === "conflict" ? 110 : item.data.kind === "loop" ? 48 : Math.max(26, 82 - item.data.weight * 13)));
    // Starke Synergien ziehen kräftiger; geteilt durch die Zahl der Partner, damit Knotenpunkte nicht kollabieren
    link?.strength((item: SceneLink) => (item.data.kind === "conflict" || item.data.kind === "mana" ? 0 : (0.35 + item.data.weight * 0.3) / Math.max(1, Math.min(this.degree(item.source), this.degree(item.target)))));
    // Sanfte Schwerkraft hält isolierte Karten im Bild; Schlüsselkarten rücken nach innen
    this.graph.d3Force("gravity", (alpha: number) => {
      const free = [...this.nodes.values()].filter(node => node.fx === undefined);
      const mean = (axis: "x" | "y" | "z") => free.reduce((sum, node) => sum + (node[axis] ?? 0), 0) / Math.max(1, free.length);
      const [mx, my, mz] = [mean("x"), mean("y"), mean("z")];
      for (const node of free) {
        const pull = (this.input?.keyCards.has(node.id) ? 0.16 : this.degrees.has(node.id) ? 0.045 : 0.11) * alpha;
        // Zusätzlich den Schwerpunkt zurückholen, damit der Kommandant in der Mitte der Wolke bleibt
        node.vx = (node.vx ?? 0) - (node.x ?? 0) * pull - mx * 0.25 * alpha;
        node.vy = (node.vy ?? 0) - (node.y ?? 0) * pull - my * 0.25 * alpha;
        node.vz = (node.vz ?? 0) - (node.z ?? 0) * pull - mz * 0.25 * alpha;
      }
    });

    const controls = this.controls();
    controls.minDistance = 20;
    controls.enableDamping = true;
    controls.dampingFactor = 0.12;
    controls.addEventListener("start", () => {
      this.userMoved = true;
      if (this.pivot) this.pivot.distance = null; // eigenes Drehen oder Zoomen hat Vorrang
    });
    this.graph.scene().add(this.trails.points);
    this.graph.renderer().setPixelRatio(Math.min(2, window.devicePixelRatio || 1));

    this.gestures = new TouchGestures(container, {
      tap: (x, y) => {
        const id = this.cardAt(x, y);
        if (id) this.focusCard(id);
        this.callbacks.onSelect(id);
      },
      hold: (x, y) => {
        navigator.vibrate?.(15);
        this.callbacks.onMenu(this.cardAt(x, y), x, y);
      },
      mode: touch => this.setTouchMode(touch)
    });
    // Schon vor der ersten Berührung umstellen, sonst zöge sie noch eine Karte
    if (this.coarse) this.graph.enableNodeDrag(false);
    container.addEventListener("contextmenu", this.onContextMenu);
    this.resizeObserver = new ResizeObserver(() => this.graph.width(container.clientWidth).height(container.clientHeight));
    this.resizeObserver.observe(container);
    this.frame = requestAnimationFrame(this.tick);
  }

  update(input: SceneInput) {
    this.input = input;
    this.syncStructure(input.graph);
    for (const node of this.nodes.values()) {
      const look = {
        display: input.display.nodes.get(node.id) ?? "normal",
        connectivity: input.connectivity.get(node.id) ?? "connected",
        colorByRole: input.view.colorByRole,
        keyCard: input.keyCards.has(node.id),
        count: input.view.hand?.filter(id => id === node.id).length || node.data.count
      } as const;
      this.spriteFor(node).update(node.data, look);
    }
    // Zugriffsfunktionen erneut setzen, damit die Bibliothek sie neu auswertet
    this.graph
      .nodeVisibility(this.graph.nodeVisibility())
      .linkVisibility(this.graph.linkVisibility())
      .linkColor(this.graph.linkColor());
    // Neu eingeblendete Karten und Linien legt die Bibliothek neu an, positioniert sie aber nur, solange die Engine
    // rechnet. In einer zur Ruhe gekommenen Wolke blieben sie sonst unsichtbar im Mittelpunkt liegen.
    const visible = JSON.stringify([input.display.nodes, input.display.edges].map(states => [...states].filter(([, state]) => state !== "hidden").map(([id]) => id)));
    if (visible !== this.visible) {
      this.visible = visible;
      this.resumeEngine();
    }
    this.syncHand(input.view.hand);
  }

  /** Lässt die Engine weiterrechnen, ohne die Kräfte neu aufzuwärmen: Die Karten bleiben praktisch, wo sie sind. */
  private resumeEngine() {
    const inner = this.graph.scene().children.find(child => "resetCountdown" in child) as unknown as { resetCountdown: () => void } | undefined;
    inner?.resetCountdown();
  }

  private controls(): OrbitLike {
    return this.graph.controls() as unknown as OrbitLike;
  }

  /** Macht eine Karte zum Mittelpunkt von Drehen und Zoomen, bis die Ansicht zurückgesetzt wird. */
  focusCard(id: string, zoomIn = false) {
    const node = this.nodes.get(id);
    if (!node) return;
    this.userMoved = true; // automatisches Einpassen würde wieder zur Mitte springen
    const scale = node.data.isCommander ? 1.8 : 1;
    this.pivot = { id, remaining: new Vector3(), distance: zoomIn ? CARD_DISTANCE * scale : null };
  }

  /** Fährt den Drehpunkt samt Kamera zur Karte und folgt ihr, solange die Wolke sich noch bewegt. */
  private followPivot(now: number, elapsed: number) {
    const pivot = this.pivot;
    if (!pivot || now < this.cameraBusyUntil) return;
    const node = this.nodes.get(pivot.id);
    if (!node) {
      this.pivot = null;
      return;
    }
    const { target } = this.controls();
    const camera = this.graph.camera();
    const position = new Vector3(node.x ?? 0, node.y ?? 0, node.z ?? 0);
    if (!pivot.last) {
      pivot.last = position.clone();
      pivot.remaining.copy(position).sub(target);
    }
    const share = this.reducedMotion ? 1 : 1 - Math.exp(-elapsed / 160);
    const step = pivot.remaining.clone().multiplyScalar(share);
    pivot.remaining.sub(step);
    step.add(position).sub(pivot.last);
    pivot.last.copy(position);
    target.add(step);
    camera.position.add(step);
    if (pivot.distance !== null) {
      const offset = camera.position.clone().sub(target);
      const length = offset.length();
      const next = length + (pivot.distance - length) * share;
      camera.position.copy(target).add(offset.setLength(next));
      if (Math.abs(next - pivot.distance) < 0.5) pivot.distance = null;
    }
  }

  /** Rückt die Wolke formatfüllend ins Bild; einzelne Ausreißer dürfen am Rand liegen. */
  resetCamera() {
    const radii = [...this.nodes.values()]
      .filter(node => !node.data.isBasicLand && this.input?.display.nodes.get(node.id) !== "hidden")
      .map(node => Math.hypot(node.x ?? 0, node.y ?? 0, node.z ?? 0))
      .sort((a, b) => a - b);
    const radius = Math.max(45, radii[Math.floor((radii.length - 1) * 0.92)] ?? 0) + 12;
    const camera = this.graph.camera() as PerspectiveCamera;
    const aspect = this.container.clientWidth / Math.max(1, this.container.clientHeight);
    const distance = radius / Math.tan((camera.fov * Math.PI) / 360) / Math.min(1, aspect * 1.3); // hochkant etwas näher, sonst sind die Karten winzig
    const eye = camera.position.clone().sub(this.controls().target).setLength(distance);
    this.pivot = null;
    this.cameraBusyUntil = performance.now() + RESET_MS;
    this.graph.cameraPosition({ x: eye.x, y: eye.y, z: eye.z }, { x: 0, y: 0, z: 0 }, this.reducedMotion ? 0 : RESET_MS);
  }

  private reheat() {
    try {
      this.graph.d3ReheatSimulation();
    } catch {
      // three-forcegraph ruft hier intern eine fehlende Funktion auf; die Kräfte sind da bereits
      // aufgewärmt, nur der Countdown muss am inneren Graph-Objekt der Szene neu starten
      this.resumeEngine();
    }
  }

  /** Mit dem Finger dreht jede Bewegung die Wolke, auch wenn sie auf einer Karte beginnt; Karten ziehen kann nur die Maus. */
  private setTouchMode(touch: boolean) {
    this.graph.enableNodeDrag(!touch);
    if (!touch) return;
    this.hovered = null;
    this.callbacks.onHover(null);
  }

  /** Karte unter dem Finger (Fensterkoordinaten). */
  private cardAt(x: number, y: number): string | null {
    const camera = this.graph.camera() as PerspectiveCamera;
    const pixels = this.container.clientHeight / (2 * Math.tan((camera.fov * Math.PI) / 360));
    const areas: CardArea[] = [];
    for (const node of this.nodes.values()) {
      const display = this.input?.display.nodes.get(node.id);
      const at = this.screenPosition(node.id);
      if (display === "hidden" || !at) continue;
      const depth = -new Vector3(node.x ?? 0, node.y ?? 0, node.z ?? 0).applyMatrix4(camera.matrixWorldInverse).z;
      const { scale } = this.spriteFor(node).sprite;
      areas.push({ id: node.id, ...at, depth, halfWidth: (scale.x / 2) * (pixels / depth), halfHeight: (scale.y / 2) * (pixels / depth), dimmed: display === "dimmed" });
    }
    return pickCard(areas, x, y);
  }

  /** Bildschirmposition einer Karte (für Tooltip und Tests). */
  screenPosition(id: string): { x: number; y: number } | null {
    const node = this.nodes.get(id);
    if (!node) return null;
    const box = this.container.getBoundingClientRect();
    const { x, y } = this.graph.graph2ScreenCoords(node.x ?? 0, node.y ?? 0, node.z ?? 0);
    return { x: x + box.left, y: y + box.top };
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    clearTimeout(this.fitTimer);
    this.resizeObserver.disconnect();
    this.gestures.destroy();
    this.container.removeEventListener("contextmenu", this.onContextMenu);
    this.trails.dispose();
    for (const sprite of this.sprites.values()) sprite.dispose();
    this.graph._destructor();
    this.container.replaceChildren();
  }

  private spriteFor(node: SceneNode): CardSprite {
    let sprite = this.sprites.get(node.id);
    if (!sprite) {
      sprite = new CardSprite(node.data);
      this.sprites.set(node.id, sprite);
    }
    return sprite;
  }

  private get edgeAlpha() {
    return this.coarse ? EDGE_ALPHA_COARSE : EDGE_ALPHA;
  }

  private edgePixels(display: EdgeDisplay): number {
    return EDGE_PIXELS[this.coarse ? "coarse" : "fine"][display === "highlighted" ? "highlighted" : "normal"];
  }

  /** Hält jede Linie unabhängig vom Zoom mindestens `EDGE_PIXELS` breit; aus der Nähe wachsen starke Verbindungen mit. */
  private sizeLinks() {
    const camera = this.graph.camera() as PerspectiveCamera;
    const unitsPerPixel = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, this.container.clientHeight);
    for (const link of this.links) {
      const line = link.__lineObj;
      const display = this.input?.display.edges.get(link.id) ?? "hidden";
      if (!line || display === "hidden") continue;
      if (link.data.kind === "conflict") {
        // Gestrichelte Linien rechnen selbst in CSS-Pixeln
        const { material } = line as unknown as Line2;
        material.opacity = Math.min(1, this.edgeAlpha[display] * 2.2);
        material.linewidth = this.edgePixels(display);
        continue;
      }
      const { source, target } = link as { source: SceneNode; target: SceneNode };
      const middle = this.middle.set(((source.x ?? 0) + (target.x ?? 0)) / 2, ((source.y ?? 0) + (target.y ?? 0)) / 2, ((source.z ?? 0) + (target.z ?? 0)) / 2);
      const natural = link.data.kind === "loop" ? 1.5 : link.data.weight >= 1.25 ? 0.16 + link.data.weight * 0.16 : 0;
      line.scale.x = line.scale.y = Math.max(natural, camera.position.distanceTo(middle) * unitsPerPixel * this.edgePixels(display)) / TUBE;
    }
  }
  private readonly middle = new Vector3();

  private linkColor(link: SceneLink): string {
    const display = this.input?.display.edges.get(link.id) ?? "hidden";
    // Bei sehr vielen Kanten treten schwache zurück, sonst verdeckt ein grünes Knäuel die Karten
    const crowded = display === "normal" ? Math.min(1, Math.sqrt(260 / Math.max(1, this.links.length))) : 1;
    const strength = link.data.kind === "loop" ? 1.8 : (0.3 + link.data.weight * 0.28) * (link.data.kind === "synergy" ? crowded : 1);
    return `rgba(${EDGE_RGB[link.data.kind]}, ${Math.min(1, this.edgeAlpha[display] * strength).toFixed(3)})`;
  }

  private readonly degrees = new Map<string, number>();
  private degree(end: SceneLink["source"]): number {
    const id = typeof end === "object" ? (end as SceneNode).id : String(end);
    return this.degrees.get(id) ?? 1;
  }

  /** Übernimmt neue/entfernte Karten; vorhandene behalten Position und Schwung. */
  private syncStructure(graph: SynergyGraph) {
    for (const data of graph.nodes) {
      const existing = this.nodes.get(data.id);
      if (existing) existing.data = data;
    }
    const structure = JSON.stringify([graph.nodes.map(node => [node.id, node.isCommander]), graph.edges.map(edge => [edge.id, edge.kind, edge.weight])]);
    if (structure === this.structure) return;
    this.structure = structure;

    const wanted = new Set(graph.nodes.map(node => node.id));
    for (const id of [...this.nodes.keys()]) {
      if (wanted.has(id)) continue;
      this.nodes.delete(id);
      this.sprites.get(id)?.dispose();
      this.sprites.delete(id);
    }
    for (const data of graph.nodes) {
      if (this.nodes.has(data.id)) continue;
      const node: SceneNode = { id: data.id, data };
      if (this.nodes.size > 0 && this.structureLoaded) Object.assign(node, randomPoint(170)); // neue Karten fliegen von außen ein
      this.nodes.set(data.id, node);
    }
    if (!this.structureLoaded) this.scheduleFit();
    this.structureLoaded = true;

    this.degrees.clear();
    for (const edge of graph.edges) {
      if (edge.kind === "conflict" || edge.kind === "mana") continue;
      for (const id of [edge.source, edge.target]) this.degrees.set(id, (this.degrees.get(id) ?? 0) + 1);
    }
    this.links = graph.edges.map(edge => ({ id: edge.id, data: edge, source: edge.source, target: edge.target }));
    this.pinCommanders();
    this.pinBasicLands();
    this.graph.graphData({ nodes: [...this.nodes.values()], links: this.links });
  }
  private structureLoaded = false;

  private pinCommanders() {
    const commanders = [...this.nodes.values()].filter(node => node.data.isCommander);
    commanders.forEach((node, index) => {
      node.fx = (index - (commanders.length - 1) / 2) * 26;
      node.fy = 0;
      node.fz = 0;
    });
    for (const node of this.nodes.values()) if (!node.data.isCommander && !node.data.isBasicLand) unpin(node);
  }

  private pinBasicLands() {
    const basics = [...this.nodes.values()].filter(node => node.data.isBasicLand);
    basics.forEach((node, index) => {
      const angle = (index / Math.max(1, basics.length)) * Math.PI * 2;
      node.fx = Math.cos(angle) * BASIC_LAND_RADIUS;
      node.fy = -70;
      node.fz = Math.sin(angle) * BASIC_LAND_RADIUS;
    });
  }

  /** Handkarten fliegen als Kreis vor die Kamera, damit ihre Verbindungen dazwischen frei liegen; „Hand zurücksetzen“ gibt sie wieder frei. */
  private syncHand(hand: string[] | null) {
    const ids = hand ? [...new Set(hand)].filter(id => this.nodes.has(id)) : [];
    const key = hand ? hand.join("|") : "";
    if (key === this.handKey) return;
    const hadHand = this.handKey !== "";
    this.handKey = key;
    this.tweens = [];
    this.pivot = null;
    this.pinCommanders();
    this.pinBasicLands();
    if (ids.length === 0) {
      this.reheat();
      if (hadHand) this.scheduleFit();
      return;
    }

    this.cameraBusyUntil = performance.now() + 1500;
    const camera = this.graph.camera();
    const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const back = new Vector3().setFromMatrixColumn(camera.matrixWorld, 2);
    // Vor die Wolke, damit keine andere Karte die Hand verdeckt
    const center = back.clone().multiplyScalar(this.cloudRadius() + 40);
    const aspect = this.container.clientWidth / Math.max(1, this.container.clientHeight);
    const [radiusX, radiusY] = aspect < 1 ? [HAND_RADIUS_Y, HAND_RADIUS_X] : [HAND_RADIUS_X, HAND_RADIUS_Y]; // hochkant steht der Kreis aufrecht
    const now = performance.now();
    this.tweens = ids.map((id, index) => {
      const node = this.nodes.get(id)!;
      const angle = (index / ids.length) * Math.PI * 2;
      const to = center.clone().addScaledVector(right, Math.sin(angle) * radiusX).addScaledVector(up, Math.cos(angle) * radiusY);
      return { node, from: new Vector3(node.x ?? 0, node.y ?? 0, node.z ?? 0), to, start: now + index * 110, duration: this.reducedMotion ? 1 : 1300 };
    });
    for (const { node, from } of this.tweens) Object.assign(node, { fx: from.x, fy: from.y, fz: from.z });
    const halfFov = Math.tan(((camera as PerspectiveCamera).fov * Math.PI) / 360);
    const distance = Math.max(radiusY + (aspect < 1 ? 42 : 25), (radiusX + 14) / aspect) / halfFov;
    const eye = center.clone().addScaledVector(back, distance);
    this.graph.cameraPosition({ x: eye.x, y: eye.y, z: eye.z }, { x: center.x, y: center.y, z: center.z }, this.reducedMotion ? 0 : 1500);
    this.reheat();
  }

  private cloudRadius(): number {
    let radius = 60;
    for (const node of this.nodes.values()) {
      if (!node.data.isBasicLand) radius = Math.max(radius, Math.hypot(node.x ?? 0, node.y ?? 0, node.z ?? 0));
    }
    return radius;
  }

  /** Passt die Ansicht an, solange niemand selbst gedreht oder gezoomt hat. */
  private autoFit() {
    if (!this.userMoved && !this.handKey) this.resetCamera();
  }

  private scheduleFit() {
    this.userMoved = false;
    this.fitPending = true;
    clearTimeout(this.fitTimer);
    this.fitTimer = window.setTimeout(() => this.autoFit(), 2200); // bis dahin hat sich die Wolke grob sortiert
  }

  private readonly tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    this.tweens = this.tweens.filter(({ node, from, to, start, duration }) => {
      const progress = Math.min(1, Math.max(0, (now - start) / duration));
      const point = from.clone().lerp(to, ease(progress));
      // Position auch direkt setzen: Die Engine übernimmt fx/fy/fz nur, solange sie rechnet
      Object.assign(node, { fx: point.x, fy: point.y, fz: point.z, x: point.x, y: point.y, z: point.z });
      return progress < 1;
    });
    this.followPivot(now, Math.min(100, now - this.lastTick));
    this.lastTick = now;
    this.sizeLinks();
    if (this.reducedMotion) return;
    const visible = [...this.nodes.values()].filter(node => {
      const display = this.input?.display.nodes.get(node.id);
      return node.x !== undefined && display !== "hidden" && display !== "dimmed";
    });
    this.trails.frame(visible.map(node => ({
      id: node.id,
      x: node.x!,
      y: node.y!,
      z: node.z!,
      color: node.data.isSimulated ? "#d946ef" : node.data.isCommander ? "#f0cf7a" : this.input?.view.colorByRole ? ROLE_COLORS[node.data.role] : "#55d7e5"
    })));
  };
}

const isTouch = (event: MouseEvent) => (event as PointerEvent).pointerType === "touch";

function unpin(node: SceneNode) {
  delete node.fx;
  delete node.fy;
  delete node.fz;
}

function randomPoint(radius: number) {
  const theta = Math.random() * Math.PI * 2;
  const z = Math.random() * 2 - 1;
  const flat = Math.sqrt(1 - z * z);
  return { x: Math.cos(theta) * flat * radius, y: Math.sin(theta) * flat * radius, z: z * radius };
}

function dashedLine(): Line2 {
  const line = new Line2(new LineGeometry(), new LineMaterial({ color: "#ff5454", linewidth: 1, dashed: true, dashSize: 3, gapSize: 2.4, transparent: true, depthWrite: false }));
  line.geometry.setPositions([0, 0, 0, 0, 0, 0]);
  line.raycast = () => undefined; // nie Ziel von Hover/Klick
  return line;
}
