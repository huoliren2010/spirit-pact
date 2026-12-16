import { Container, Graphics, Sprite, type Texture, TilingSprite } from 'pixi.js';
import {
  PROP_CELL_SIZE,
  PROP_SPECS,
  getPropAtCell,
  type PropSpec,
} from '../data/obstacles.ts';

interface StreetProp {
  container: Container;
  shadow: Sprite;
  sprite: Sprite;
  glow: Sprite;
  spec: PropSpec;
  gx: number;
  gy: number;
}

interface SakuraPetal {
  gfx: Graphics;
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
  rotSpeed: number;
  scale: number;
}

interface FireflyParticle {
  sprite: Sprite;
  baseX: number;
  baseY: number;
  phase: number;
  speed: number;
  radius: number;
}

const PETAL_COUNT = 26;
const FIREFLY_COUNT = 18;

function posMod(v: number, m: number): number {
  return ((v % m) + m) % m;
}

/**
 * M9/M10 Living Night-Market Floor:
 * - Deterministic shared prop placements synced with obstacle base colliders
 * - Hand-drawn notched sakura petals + warm-gold / neon-cyan fireflies with camera parallax
 */
export class NightMarketFloor {
  readonly floorLayer = new Container();
  readonly ambientOverlayLayer = new Container();
  private readonly tiling: TilingSprite;
  private readonly textures: Record<string, Texture>;
  private readonly propPool: StreetProp[] = [];
  private readonly petals: SakuraPetal[] = [];
  private readonly fireflies: FireflyParticle[] = [];
  private viewW = 1280;
  private viewH = 720;
  private prevCamX = 0;
  private prevCamY = 0;
  private hasPrevCam = false;

  constructor(
    width: number,
    height: number,
    floorTexture: Texture,
    atlasTextures: Record<string, Texture>,
  ) {
    this.viewW = width;
    this.viewH = height;
    this.textures = atlasTextures;

    this.tiling = new TilingSprite({
      texture: floorTexture,
      width,
      height,
    });
    this.floorLayer.addChild(this.tiling);

    // Pooled Sakura petals with soft hand-drawn notched petal silhouette & inner blush vein
    for (let i = 0; i < PETAL_COUNT; i++) {
      const g = new Graphics();
      const mainColor = i % 3 === 0 ? 0xffc4da : i % 3 === 1 ? 0xff9ec2 : 0xffb3cf;
      g.moveTo(-5.5, 0)
        .quadraticCurveTo(-2.2, -3.8, 3.6, -2.9)
        .lineTo(2.1, 0)
        .lineTo(3.6, 2.9)
        .quadraticCurveTo(-2.2, 3.8, -5.5, 0)
        .fill({ color: mainColor, alpha: 0.72 })
        .stroke({ width: 0.9, color: 0xf472b6, alpha: 0.45 })
        .moveTo(-3.2, 0)
        .lineTo(1.2, 0)
        .stroke({ width: 0.8, color: 0xffe4ee, alpha: 0.55 });
      this.ambientOverlayLayer.addChild(g);
      this.petals.push({
        gfx: g,
        x: (i * 173) % 1280,
        y: (i * 97) % 720,
        vx: -24 - (i % 5) * 6,
        vy: 28 + (i % 4) * 7,
        phase: i * 0.7,
        rotSpeed: (i % 2 === 0 ? 1 : -1) * (1.8 + (i % 4) * 0.4),
        scale: 0.8 + (i % 4) * 0.16,
      });
    }

    // Pooled Fireflies (screen-space soft additive drift)
    const glowTex = atlasTextures['soft_glow'];
    for (let i = 0; i < FIREFLY_COUNT; i++) {
      const sp = new Sprite(glowTex);
      sp.anchor.set(0.5);
      sp.blendMode = 'add';
      sp.tint = i % 3 === 0 ? 0x3df5ff : 0xffd36b;
      sp.scale.set(0.16 + (i % 3) * 0.05);
      this.ambientOverlayLayer.addChild(sp);
      this.fireflies.push({
        sprite: sp,
        baseX: ((i * 211 + 60) % 1200) + 40,
        baseY: ((i * 139 + 40) % 640) + 40,
        phase: i * 1.15,
        speed: 1.1 + (i % 4) * 0.35,
        radius: 18 + (i % 4) * 8,
      });
    }
  }

  resize(width: number, height: number): void {
    this.viewW = Math.max(1, width);
    this.viewH = Math.max(1, height);
    this.tiling.width = this.viewW;
    this.tiling.height = this.viewH;
  }

  update(
    cameraX: number,
    cameraY: number,
    zoom: number,
    elapsedSec: number,
    ySortedActorLayer: Container,
    heroX: number,
    heroY: number,
    enableOcclusionFade = true,
    frameDt = 1 / 60,
  ): void {
    const offsetX = this.viewW * 0.5 - cameraX * zoom;
    const offsetY = this.viewH * 0.5 - cameraY * zoom;

    this.tiling.tileScale.set(zoom * 0.4);
    this.tiling.tilePosition.set(offsetX, offsetY);

    const halfWorldW = (this.viewW * 0.5) / zoom;
    const halfWorldH = (this.viewH * 0.5) / zoom;
    const minCellX = Math.floor((cameraX - halfWorldW) / PROP_CELL_SIZE) - 1;
    const maxCellX = Math.floor((cameraX + halfWorldW) / PROP_CELL_SIZE) + 1;
    const minCellY = Math.floor((cameraY - halfWorldH) / PROP_CELL_SIZE) - 1;
    const maxCellY = Math.floor((cameraY + halfWorldH) / PROP_CELL_SIZE) + 1;

    let propIdx = 0;
    for (let gy = minCellY; gy <= maxCellY; gy++) {
      for (let gx = minCellX; gx <= maxCellX; gx++) {
        const placement = getPropAtCell(gx, gy);
        if (!placement) continue;

        const prop = this.acquireProp(propIdx++, ySortedActorLayer);
        prop.container.visible = true;
        prop.container.position.set(placement.wx, placement.wy);
        prop.container.zIndex = placement.wy;

        if (prop.gx !== gx || prop.gy !== gy) {
          prop.gx = gx;
          prop.gy = gy;
          this.assignPropSpec(prop, placement.spec);
        }

        const occluded =
          enableOcclusionFade &&
          placement.wy > heroY &&
          placement.wy - heroY < prop.spec.height &&
          Math.abs(heroX - placement.wx) < prop.spec.halfWidth;
        const targetAlpha = occluded ? 0.45 : 1.0;
        prop.sprite.alpha += (targetAlpha - prop.sprite.alpha) * 0.2;

        if (prop.spec.swayAmp > 0) {
          prop.sprite.rotation = Math.sin(elapsedSec * 1.65 + gx * 1.3 + gy) * prop.spec.swayAmp;
        } else {
          prop.sprite.rotation = 0;
        }

        if (prop.glow.visible) {
          const pulse = 0.62 + 0.14 * Math.sin(elapsedSec * 2.2 + gx * 1.7 + gy * 2.3);
          prop.glow.alpha = occluded ? pulse * 0.5 : pulse;
        }
      }
    }

    for (let i = propIdx; i < this.propPool.length; i++) {
      this.propPool[i]!.container.visible = false;
    }

    // Update drifting Sakura petals & glowing fireflies with world-parallax camera offset & positive wrapping
    const dt = Math.min(0.05, Math.max(0.001, frameDt));
    const camDx = this.hasPrevCam ? (cameraX - this.prevCamX) * zoom : 0;
    const camDy = this.hasPrevCam ? (cameraY - this.prevCamY) * zoom : 0;
    this.prevCamX = cameraX;
    this.prevCamY = cameraY;
    this.hasPrevCam = true;

    const spanW = this.viewW + 40;
    const spanH = this.viewH + 40;
    for (let i = 0; i < this.petals.length; i++) {
      const p = this.petals[i]!;
      p.phase += dt * 2.2;
      p.x = posMod(p.x + (p.vx + Math.sin(p.phase) * 14) * dt - camDx * 0.65 + 20, spanW) - 20;
      p.y = posMod(p.y + p.vy * dt - camDy * 0.65 + 20, spanH) - 20;
      p.gfx.position.set(p.x, p.y);
      p.gfx.rotation += p.rotSpeed * dt;
      p.gfx.scale.set(p.scale, p.scale * (0.62 + 0.38 * Math.abs(Math.cos(p.phase))));
    }

    for (let i = 0; i < this.fireflies.length; i++) {
      const f = this.fireflies[i]!;
      f.phase += dt * f.speed;
      const worldParallaxX =
        (f.baseX / 1280) * this.viewW + Math.cos(f.phase) * f.radius - cameraX * zoom * 0.85;
      const worldParallaxY =
        (f.baseY / 720) * this.viewH + Math.sin(f.phase * 1.3) * f.radius * 0.65 - cameraY * zoom * 0.85;
      const fx = posMod(worldParallaxX, this.viewW);
      const fy = posMod(worldParallaxY, this.viewH);
      f.sprite.position.set(fx, fy);
      f.sprite.alpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(f.phase * 2.4));
    }
  }

  private acquireProp(index: number, parent: Container): StreetProp {
    if (index < this.propPool.length) {
      return this.propPool[index]!;
    }
    const container = new Container();
    const shadow = new Sprite(this.textures['soft_shadow']);
    shadow.anchor.set(0.5);

    const sprite = new Sprite(this.textures['prop_torii']);
    sprite.anchor.set(0.5, 0.96);

    const glow = new Sprite(this.textures['soft_glow']);
    glow.anchor.set(0.5);
    glow.blendMode = 'add';

    container.addChild(shadow);
    container.addChild(sprite);
    container.addChild(glow);
    parent.addChild(container);

    const entry: StreetProp = {
      container,
      shadow,
      sprite,
      glow,
      spec: PROP_SPECS[0]!,
      gx: Number.NaN,
      gy: Number.NaN,
    };
    this.propPool.push(entry);
    return entry;
  }

  private assignPropSpec(prop: StreetProp, spec: PropSpec): void {
    prop.spec = spec;
    prop.sprite.texture = this.textures[spec.key]!;
    prop.sprite.scale.set(spec.scale);
    prop.shadow.scale.set(spec.shadowScaleX, spec.shadowScaleY);
    prop.shadow.position.set(0, 4);

    if (spec.glowColor !== null) {
      prop.glow.visible = true;
      prop.glow.tint = spec.glowColor;
      prop.glow.scale.set(spec.glowScale);
      prop.glow.position.set(0, spec.glowOffsetY);
    } else {
      prop.glow.visible = false;
    }
  }

  destroy(): void {
    this.tiling.destroy();
    this.floorLayer.destroy({ children: true });
    this.ambientOverlayLayer.destroy({ children: true });
  }
}
