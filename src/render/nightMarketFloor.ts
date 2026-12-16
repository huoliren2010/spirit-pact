import { Container, Sprite, type Texture, TilingSprite } from 'pixi.js';

function hash2d(x: number, y: number, seed = 1337): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

const PROP_TEXTURE_KEYS = [
  'prop_torii',
  'prop_stall_lantern',
  'prop_lantern_post',
  'prop_sakura',
  'prop_stone_lantern',
  'prop_stall_takoyaki',
] as const;

interface PropSpec {
  key: (typeof PROP_TEXTURE_KEYS)[number];
  scale: number;
  halfWidth: number;
  height: number;
  glowColor: number | null;
  glowScale: number;
  glowOffsetY: number;
  shadowScaleX: number;
  shadowScaleY: number;
}

// Relative to Feiyin (~140px world height):
// Stalls ~1.3x (182px), Torii ~1.8x (252px), Sakura ~2.0x (280px), Stone Lantern ~0.8x (112px)
const PROP_SPECS: PropSpec[] = [
  {
    key: 'prop_torii',
    scale: 0.97,
    halfWidth: 92,
    height: 245,
    glowColor: 0xff3d6e,
    glowScale: 1.85,
    glowOffsetY: -46,
    shadowScaleX: 3.4,
    shadowScaleY: 1.4,
  },
  {
    key: 'prop_stall_lantern',
    scale: 0.7,
    halfWidth: 82,
    height: 178,
    glowColor: 0xffb347,
    glowScale: 2.1,
    glowOffsetY: -38,
    shadowScaleX: 3.1,
    shadowScaleY: 1.45,
  },
  {
    key: 'prop_lantern_post',
    scale: 0.79,
    halfWidth: 52,
    height: 184,
    glowColor: 0x3df5ff,
    glowScale: 1.75,
    glowOffsetY: -68,
    shadowScaleX: 1.85,
    shadowScaleY: 1.0,
  },
  {
    key: 'prop_sakura',
    scale: 1.07,
    halfWidth: 116,
    height: 272,
    glowColor: 0xff6b9d,
    glowScale: 2.15,
    glowOffsetY: -78,
    shadowScaleX: 3.8,
    shadowScaleY: 1.5,
  },
  {
    key: 'prop_stone_lantern',
    scale: 0.7,
    halfWidth: 32,
    height: 110,
    glowColor: 0xffd36b,
    glowScale: 1.45,
    glowOffsetY: -42,
    shadowScaleX: 1.5,
    shadowScaleY: 0.9,
  },
  {
    key: 'prop_stall_takoyaki',
    scale: 0.7,
    halfWidth: 80,
    height: 178,
    glowColor: 0xffa94d,
    glowScale: 2.05,
    glowOffsetY: -38,
    shadowScaleX: 3.1,
    shadowScaleY: 1.45,
  },
];

interface StreetProp {
  container: Container;
  shadow: Sprite;
  sprite: Sprite;
  glow: Sprite;
  spec: PropSpec;
  gx: number;
  gy: number;
}

/**
 * M6 Tuned Night-Market Floor:
 * - Muted dark slate cobblestone scaled to ~0.55x (fine-grained, zero visual glare)
 * - Reduced prop density (cellSize 480, sparser grid) so combat lanes stay spacious
 * - Y-sorted occlusion with automatic 0.45 alpha fade when Feiyin passes behind tall props
 */
export class NightMarketFloor {
  readonly floorLayer = new Container();
  private readonly tiling: TilingSprite;
  private readonly textures: Record<string, Texture>;
  private readonly propPool: StreetProp[] = [];
  private readonly cellSize = 480;
  private viewW = 1280;
  private viewH = 720;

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
  ): void {
    const offsetX = this.viewW * 0.5 - cameraX * zoom;
    const offsetY = this.viewH * 0.5 - cameraY * zoom;

    this.tiling.tileScale.set(zoom * 0.4);
    this.tiling.tilePosition.set(offsetX, offsetY);

    const halfWorldW = (this.viewW * 0.5) / zoom;
    const halfWorldH = (this.viewH * 0.5) / zoom;
    const minCellX = Math.floor((cameraX - halfWorldW) / this.cellSize) - 1;
    const maxCellX = Math.floor((cameraX + halfWorldW) / this.cellSize) + 1;
    const minCellY = Math.floor((cameraY - halfWorldH) / this.cellSize) - 1;
    const maxCellY = Math.floor((cameraY + halfWorldH) / this.cellSize) + 1;

    let propIdx = 0;
    for (let gy = minCellY; gy <= maxCellY; gy++) {
      for (let gx = minCellX; gx <= maxCellX; gx++) {
        const spawnRoll = hash2d(gx, gy, 77);
        const isStarterCell = Math.abs(gx) <= 1 && Math.abs(gy) <= 1 && (gx !== 0 || gy !== 0);
        if (gx === 0 && gy === 0) continue;
        if (isStarterCell && spawnRoll < 0.28) continue;
        if (!isStarterCell && spawnRoll < 0.48) continue;

        const ox = (hash2d(gx, gy, 101) - 0.5) * 160;
        const oy = (hash2d(gx, gy, 202) - 0.5) * 160;
        const wx = gx * this.cellSize + this.cellSize * 0.5 + ox;
        const wy = gy * this.cellSize + this.cellSize * 0.5 + oy;

        if (Math.hypot(wx, wy) < 200) continue;

        const prop = this.acquireProp(propIdx++, ySortedActorLayer);
        prop.container.visible = true;
        prop.container.position.set(wx, wy);
        prop.container.zIndex = wy;

        if (prop.gx !== gx || prop.gy !== gy) {
          prop.gx = gx;
          prop.gy = gy;
          this.assignPropSpec(prop, gx, gy);
        }

        const occluded =
          enableOcclusionFade &&
          wy > heroY &&
          wy - heroY < prop.spec.height &&
          Math.abs(heroX - wx) < prop.spec.halfWidth;
        const targetAlpha = occluded ? 0.45 : 1.0;
        prop.sprite.alpha += (targetAlpha - prop.sprite.alpha) * 0.2;

        if (prop.glow.visible) {
          const pulse = 0.62 + 0.14 * Math.sin(elapsedSec * 2.2 + gx * 1.7 + gy * 2.3);
          prop.glow.alpha = occluded ? pulse * 0.5 : pulse;
        }
      }
    }

    for (let i = propIdx; i < this.propPool.length; i++) {
      this.propPool[i]!.container.visible = false;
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

  private assignPropSpec(prop: StreetProp, gx: number, gy: number): void {
    let specIdx = Math.floor(hash2d(gx, gy, 333) * PROP_SPECS.length);
    if (gx === -1 && gy === -1) specIdx = 1;
    else if (gx === 0 && gy === -1) specIdx = 0;
    else if (gx === 1 && gy === -1) specIdx = 3;
    else if (gx === -1 && gy === 0) specIdx = 4;
    else if (gx === 1 && gy === 0) specIdx = 2;
    else if (gx === 0 && gy === 1) specIdx = 5;

    const spec = PROP_SPECS[specIdx % PROP_SPECS.length]!;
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
  }
}
