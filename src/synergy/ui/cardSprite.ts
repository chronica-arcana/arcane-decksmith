import { CanvasTexture, SRGBColorSpace, Sprite, SpriteMaterial } from "three";
import type { Connectivity } from "../graph";
import type { SynergyNode } from "../types";
import { ROLE_COLORS, type NodeDisplay } from "../view";

const WIDTH = 256;
const HEIGHT = 358;
const FRAME = 10;

export interface SpriteLook {
  display: NodeDisplay;
  connectivity: Connectivity;
  colorByRole: boolean;
  keyCard: boolean;
  /** Angezeigte Anzahl; auf der Starthand nur die gezogenen Exemplare. */
  count: number;
}

const images = new Map<string, Promise<HTMLImageElement | null>>();

function loadImage(url: string): Promise<HTMLImageElement | null> {
  const cached = images.get(url);
  if (cached) return cached;
  const promise = new Promise<HTMLImageElement | null>(resolve => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => {
      images.delete(url); // bei der nächsten Gelegenheit erneut versuchen
      resolve(null);
    };
    // Eigener Cache-Eintrag: Das Hauptfenster lädt dieselben Bilder ohne CORS, für WebGL wären sie unbrauchbar
    image.src = `${url}${url.includes("?") ? "&" : "?"}cors=1`;
  });
  images.set(url, promise);
  return promise;
}

/** Eine Karte im Raum: zeigt immer zur Kamera, Rahmen und Ring tragen den Zustand. */
export class CardSprite {
  readonly sprite: Sprite;
  private readonly canvas = document.createElement("canvas");
  private readonly texture: CanvasTexture;
  private image: HTMLImageElement | null = null;
  private drawn = "";
  private look: SpriteLook | null = null;
  private disposed = false;

  constructor(private node: SynergyNode) {
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.sprite = new Sprite(new SpriteMaterial({ map: this.texture, transparent: true, alphaTest: 0.03 }));
    if (node.imageUrl) {
      void loadImage(node.imageUrl).then(image => {
        if (!image || this.disposed) return;
        this.image = image;
        this.drawn = "";
        this.draw();
      });
    }
  }

  update(node: SynergyNode, look: SpriteLook) {
    this.node = node;
    this.look = look;
    const scale = node.isCommander ? 1.8 : look.keyCard ? 1.3 : node.isBasicLand ? 0.7 : 1;
    this.sprite.scale.set(15 * scale, 21 * scale, 1);
    this.sprite.material.opacity = look.display === "dimmed" ? 0.14 : look.connectivity === "isolated" && look.display === "normal" ? 0.75 : 1;
    this.sprite.material.depthWrite = look.display !== "dimmed"; // Abgedunkelte Karten verdecken nichts
    this.sprite.renderOrder = look.display === "highlighted" ? 2 : 1;
    this.draw();
  }

  private frameColor(): string {
    const { node, look } = this;
    if (node.isSimulated) return "#d946ef";
    if (look?.colorByRole) return ROLE_COLORS[node.role];
    if (look?.connectivity === "isolated") return "#6b7280";
    if (node.isCommander) return "#f0cf7a";
    return look?.keyCard ? "#8debf3" : "#2f4a68";
  }

  private draw() {
    if (!this.look) return;
    const { node, look } = this;
    const grey = look.connectivity === "isolated" && !look.colorByRole;
    const key = [this.frameColor(), grey, look.count, node.isOwned, node.isSimulated, look.connectivity, Boolean(this.image)].join("|");
    if (key === this.drawn) return;
    this.drawn = key;

    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(FRAME, FRAME, WIDTH - 2 * FRAME, HEIGHT - 2 * FRAME, 12);
    ctx.clip();
    if (this.image) {
      if (grey) ctx.filter = "grayscale(1) brightness(0.7)";
      ctx.drawImage(this.image, FRAME, FRAME, WIDTH - 2 * FRAME, HEIGHT - 2 * FRAME);
      ctx.filter = "none";
    } else {
      this.drawPlaceholder(ctx, grey);
    }
    ctx.restore();

    ctx.strokeStyle = this.frameColor();
    ctx.lineWidth = FRAME;
    // Gestrichelter Rahmen: lose/nicht verbundene und simulierte Karten
    ctx.setLineDash(node.isSimulated || look.connectivity === "isolated" ? [22, 14] : look.connectivity === "weak" ? [6, 12] : []);
    ctx.beginPath();
    ctx.roundRect(FRAME / 2 + 1, FRAME / 2 + 1, WIDTH - FRAME - 2, HEIGHT - FRAME - 2, 15);
    ctx.stroke();
    ctx.setLineDash([]);

    if (look.count > 1) this.badge(ctx, `${look.count}×`, 18, 20, "#0b1322", "#f0cf7a", 26);
    if (node.isSimulated) this.badge(ctx, node.isOwned ? "SIMULIERT" : "SIM · NICHT IM BESITZ", 18, HEIGHT - 52, "#d946ef", "#ffffff", node.isOwned ? 24 : 16);
    this.texture.needsUpdate = true;
  }

  private badge(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, background: string, color: string, size: number) {
    ctx.font = `700 ${size}px system-ui, sans-serif`;
    const width = ctx.measureText(text).width + 16;
    ctx.fillStyle = background;
    ctx.beginPath();
    ctx.roundRect(x, y, width, size + 10, 7);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(text, x + 8, y + (size + 10) / 2 + 1);
  }

  /** Solange (oder falls) kein Kartenbild verfügbar ist: Name und Typ als lesbare Karte. */
  private drawPlaceholder(ctx: CanvasRenderingContext2D, grey: boolean) {
    const gradient = ctx.createLinearGradient(0, 0, 0, HEIGHT);
    gradient.addColorStop(0, grey ? "#30343c" : "#1b3049");
    gradient.addColorStop(1, grey ? "#1b1d22" : "#0d1627");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = grey ? "#a1a7b3" : "#edf2f7";
    ctx.font = "700 30px system-ui, sans-serif";
    const lines: string[] = [];
    for (const word of this.node.name.split(" // ")[0].split(" ")) {
      const last = lines.at(-1);
      if (last !== undefined && ctx.measureText(`${last} ${word}`).width < WIDTH - 50) lines[lines.length - 1] = `${last} ${word}`;
      else lines.push(word);
    }
    lines.slice(0, 5).forEach((line, index) => ctx.fillText(line, WIDTH / 2, 120 + index * 36, WIDTH - 40));
    ctx.fillStyle = "#8797aa";
    ctx.font = "500 19px system-ui, sans-serif";
    ctx.fillText(this.node.typeLine.split(" // ")[0], WIDTH / 2, HEIGHT - 80, WIDTH - 44);
  }

  dispose() {
    this.disposed = true;
    this.texture.dispose();
    this.sprite.material.dispose();
  }
}
