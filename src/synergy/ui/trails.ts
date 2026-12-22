import { AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Color, Points, PointsMaterial } from "three";

const LENGTH = 48;
/** Abstand der Leuchtpunkte; schnelle Karten erhalten Zwischenpunkte, damit der Schleier geschlossen bleibt. */
const SPACING = 2.2;
/** Bewegung je Frame, ab der ein Schleier entsteht bzw. voll leuchtet. */
const MIN_SPEED = 0.25;
const FULL_SPEED = 3;

function glowTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, "rgba(255,255,255,0.9)");
  gradient.addColorStop(0.4, "rgba(255,255,255,0.28)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  return new CanvasTexture(canvas);
}

interface Trail {
  /** Ringpuffer aus [x, y, z, Leuchtkraft]. */
  samples: Float32Array;
  head: number;
  last: [number, number, number] | null;
}

export interface TrailSource {
  id: string;
  x: number;
  y: number;
  z: number;
  color: string;
}

/**
 * Weicher Lichtschleier hinter bewegten Karten: je Karte ein Ringpuffer leuchtender Punkte,
 * alle zusammen in einem einzigen Draw-Call. Stillstehende Karten kosten nur das Ausblenden.
 */
export class TrailSystem {
  readonly points: Points<BufferGeometry, PointsMaterial>;
  private trails = new Map<string, Trail>();
  private capacity = 0;
  private readonly color = new Color();

  constructor() {
    this.points = new Points(
      new BufferGeometry(),
      new PointsMaterial({ size: 9, map: glowTexture(), vertexColors: true, blending: AdditiveBlending, transparent: true, depthWrite: false, sizeAttenuation: true })
    );
    this.points.frustumCulled = false;
    this.points.raycast = () => undefined; // nie Ziel von Hover/Klick
  }

  frame(sources: TrailSource[]) {
    if (sources.length > this.capacity) {
      this.capacity = Math.ceil(sources.length * 1.5);
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(new Float32Array(this.capacity * LENGTH * 3), 3));
      geometry.setAttribute("color", new BufferAttribute(new Float32Array(this.capacity * LENGTH * 3), 3));
      this.points.geometry.dispose();
      this.points.geometry = geometry;
    }
    const position = this.points.geometry.getAttribute("position") as BufferAttribute | undefined;
    const colors = this.points.geometry.getAttribute("color") as BufferAttribute | undefined;
    if (!position || !colors) return;

    const alive = new Set<string>();
    let vertex = 0;
    for (const source of sources) {
      alive.add(source.id);
      const trail: Trail = this.trails.get(source.id) ?? { samples: new Float32Array(LENGTH * 4), head: 0, last: null };
      this.trails.set(source.id, trail);
      const [lx, ly, lz] = trail.last ?? [source.x, source.y, source.z];
      const speed = Math.hypot(source.x - lx, source.y - ly, source.z - lz);
      trail.last = [source.x, source.y, source.z];
      const glow = speed < MIN_SPEED ? 0 : Math.min(1, speed / FULL_SPEED);
      const steps = Math.min(LENGTH / 4, Math.max(1, Math.ceil(speed / SPACING)));
      for (let step = 1; step <= steps; step += 1) {
        const t = step / steps;
        trail.head = (trail.head + 1) % LENGTH;
        trail.samples.set([lx + (source.x - lx) * t, ly + (source.y - ly) * t, lz + (source.z - lz) * t, glow], trail.head * 4);
      }

      this.color.set(source.color);
      for (let age = 0; age < LENGTH; age += 1) {
        const at = ((trail.head - age + LENGTH) % LENGTH) * 4;
        const strength = trail.samples[at + 3] * (1 - age / LENGTH) ** 2 * 0.3;
        position.setXYZ(vertex, trail.samples[at], trail.samples[at + 1], trail.samples[at + 2]);
        colors.setXYZ(vertex, this.color.r * strength, this.color.g * strength, this.color.b * strength);
        vertex += 1;
      }
    }
    for (const id of this.trails.keys()) if (!alive.has(id)) this.trails.delete(id);
    this.points.geometry.setDrawRange(0, vertex);
    position.needsUpdate = true;
    colors.needsUpdate = true;
  }

  dispose() {
    this.points.geometry.dispose();
    this.points.material.map?.dispose();
    this.points.material.dispose();
  }
}
