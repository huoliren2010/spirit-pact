import { CanvasSource, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { HeroDefinition } from '../data/heroes.ts';
import { lerp } from '../sim/math.ts';
import type { WorldSimState } from '../sim/worldSim.ts';
import { SmoothCamera } from './camera.ts';
import { CombatRenderer } from './combatRenderer.ts';
import { FxAtlasPlayer } from './fxAtlasPlayer.ts';
import { HeroPuppet } from './heroPuppet.ts';
import type { LoadedGameAssets } from './mainAtlas.ts';
import { NightMarketFloor } from './nightMarketFloor.ts';
import type { PixiContext, ViewportMetrics } from './pixiApp.ts';

function computeCameraZoom(metrics: ViewportMetrics): number {
  if (metrics.orientation === 'portrait') {
    return 0.62;
  }
  if (metrics.height < 480) {
    return 0.6;
  }
  return 0.86;
}

function bakeVignetteTexture(): Texture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable for vignette');

  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, size * 0.24, half, half, size * 0.68);
  grad.addColorStop(0, 'rgba(5, 8, 20, 0)');
  grad.addColorStop(0.6, 'rgba(5, 8, 20, 0.2)');
  grad.addColorStop(1, 'rgba(5, 8, 20, 0.76)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new Texture({ source: new CanvasSource({ resource: canvas }) });
}

export class GameRenderer {
  private readonly pixi: PixiContext;
  private readonly floor: NightMarketFloor;
  private readonly worldContainer = new Container();
  private readonly ySortedActorLayer = new Container();
  private readonly combat: CombatRenderer;
  private readonly fxPlayer: FxAtlasPlayer;
  private readonly heroPuppet: HeroPuppet;
  private readonly vignetteTex: Texture;
  private readonly vignetteSprite: Sprite;
  private readonly perfectDodgeEdgeGfx = new Graphics();
  private ambientTime = 0;
  private readonly zoomMultiplier: number;
  readonly camera = new SmoothCamera(11);
  zoom = 0.86;

  constructor(
    pixi: PixiContext,
    world: WorldSimState,
    assets: LoadedGameAssets,
    zoomMultiplier = 1,
  ) {
    this.pixi = pixi;
    this.zoomMultiplier = zoomMultiplier;
    const { width, height } = pixi.metrics;
    this.zoom = computeCameraZoom(pixi.metrics) * this.zoomMultiplier;

    this.floor = new NightMarketFloor(width, height, assets.floorTexture, assets.textures);
    this.pixi.app.stage.addChild(this.floor.floorLayer);

    this.pixi.app.stage.addChild(this.worldContainer);
    this.combat = new CombatRenderer(assets.textures);
    this.fxPlayer = new FxAtlasPlayer(assets.animations, 48);

    this.ySortedActorLayer.sortableChildren = true;

    this.worldContainer.addChild(this.combat.shadowLayer);
    this.worldContainer.addChild(this.combat.slamTelegraphGfx);
    this.worldContainer.addChild(this.combat.gemLayer);
    this.worldContainer.addChild(this.combat.enemyLayer);

    this.heroPuppet = new HeroPuppet(world.heroDef, assets.textures, this.worldContainer);
    this.ySortedActorLayer.addChild(this.heroPuppet.root);
    this.ySortedActorLayer.addChild(this.combat.bossContainer);
    this.ySortedActorLayer.addChild(this.combat.chestContainer);

    this.worldContainer.addChild(this.ySortedActorLayer);
    this.worldContainer.addChild(this.combat.projectileLayer);
    this.worldContainer.addChild(this.fxPlayer.container);
    this.worldContainer.addChild(this.combat.vfxLayer);
    this.worldContainer.addChild(this.combat.shardLayer);
    this.worldContainer.addChild(this.combat.textLayer);
    this.pixi.app.stage.addChild(this.floor.ambientOverlayLayer);

    this.vignetteTex = bakeVignetteTexture();
    this.vignetteSprite = new Sprite(this.vignetteTex);
    this.vignetteSprite.width = width;
    this.vignetteSprite.height = height;
    this.pixi.app.stage.addChild(this.vignetteSprite);
    this.pixi.app.stage.addChild(this.perfectDodgeEdgeGfx);

    this.camera.snap(world.hero.x, world.hero.y);
    this.pixi.onResize((metrics) => this.handleResize(metrics));
  }

  private handleResize(metrics: ViewportMetrics): void {
    this.zoom = computeCameraZoom(metrics) * this.zoomMultiplier;
    this.floor.resize(metrics.width, metrics.height);
    this.vignetteSprite.width = metrics.width;
    this.vignetteSprite.height = metrics.height;
  }

  resetEffects(): void {
    this.fxPlayer.clear();
    this.combat.clearAll();
    this.heroPuppet.resetVisualState(0, 0, 1);
  }

  setHero(def: HeroDefinition): void {
    this.heroPuppet.setHero(def);
  }

  renderAmbientMenu(frameDt: number): void {
    this.ambientTime += frameDt;
    const camX = Math.sin(this.ambientTime * 0.14) * 260 + this.ambientTime * 22;
    const camY = Math.cos(this.ambientTime * 0.11) * 180 + this.ambientTime * 10;

    const { width, height } = this.pixi.metrics;
    const menuZoom = this.zoom * 0.88;
    this.worldContainer.scale.set(menuZoom);
    this.worldContainer.position.set(
      width * 0.5 - camX * menuZoom,
      height * 0.5 - camY * menuZoom,
    );

    this.heroPuppet.root.visible = false;
    this.combat.clearAll();

    this.floor.update(
      camX,
      camY,
      menuZoom,
      this.ambientTime,
      this.ySortedActorLayer,
      camX,
      camY,
      false,
      frameDt,
    );
    this.perfectDodgeEdgeGfx.clear();
    this.vignetteSprite.tint = 0xffffff;
    this.vignetteSprite.alpha = 0.85;
  }

  render(world: WorldSimState, alpha: number, frameDt: number, shakeScale = 1): void {
    this.heroPuppet.root.visible = true;
    const heroX = lerp(world.hero.prevX, world.hero.x, alpha);
    const heroY = lerp(world.hero.prevY, world.hero.y, alpha);

    this.camera.update(heroX, heroY, frameDt);

    const shake = world.shakeIntensity * shakeScale;
    const shakeX = shake > 0.05 ? Math.sin(world.elapsedSec * 97) * shake : 0;
    const shakeY = shake > 0.05 ? Math.cos(world.elapsedSec * 113) * shake : 0;
    const camX = this.camera.x + shakeX;
    const camY = this.camera.y + shakeY;

    const { width, height } = this.pixi.metrics;
    this.worldContainer.scale.set(this.zoom);
    this.worldContainer.position.set(
      width * 0.5 - camX * this.zoom,
      height * 0.5 - camY * this.zoom,
    );

    this.perfectDodgeEdgeGfx.clear();
    if (world.bulletTimeRemaining > 0) {
      const btRatio = Math.min(1, world.bulletTimeRemaining / 0.6);
      this.vignetteSprite.tint = 0x38bdf8;
      this.vignetteSprite.alpha = 0.96;
      this.perfectDodgeEdgeGfx
        .rect(6, 6, Math.max(20, width - 12), Math.max(20, height - 12))
        .stroke({ width: 6, color: 0x3df5ff, alpha: 0.45 * btRatio })
        .rect(14, 14, Math.max(16, width - 28), Math.max(16, height - 28))
        .stroke({ width: 2.5, color: 0xffd36b, alpha: 0.55 * btRatio });
    } else if (world.ultAnimTimer > 0) {
      const utRatio = Math.min(1, world.ultAnimTimer / 0.8);
      this.vignetteSprite.tint = world.heroDef.palette.primary;
      this.vignetteSprite.alpha = 0.92;
      this.perfectDodgeEdgeGfx
        .rect(8, 8, Math.max(20, width - 16), Math.max(20, height - 16))
        .stroke({ width: 8, color: world.heroDef.palette.accent, alpha: 0.42 * utRatio })
        .rect(18, 18, Math.max(16, width - 36), Math.max(16, height - 36))
        .stroke({ width: 3, color: world.heroDef.palette.primary, alpha: 0.5 * utRatio });
    } else {
      this.vignetteSprite.tint = 0xffffff;
      this.vignetteSprite.alpha = 0.85;
    }

    if (world.pendingFx.length > 0) {
      for (let i = 0; i < world.pendingFx.length; i++) {
        this.fxPlayer.spawn(world.pendingFx[i]!);
      }
      world.pendingFx.length = 0;
    }
    const fxDt = world.phase === 'playing' ? frameDt * world.timeScale : 0;
    this.fxPlayer.update(fxDt);

    const viewHalfW = (width * 0.5) / this.zoom;
    const viewHalfH = (height * 0.5) / this.zoom;

    this.floor.update(
      camX,
      camY,
      this.zoom,
      world.elapsedSec,
      this.ySortedActorLayer,
      heroX,
      heroY,
      true,
      frameDt,
    );
    this.combat.render(world, alpha, camX, camY, viewHalfW, viewHalfH);
    this.heroPuppet.update(world.hero, alpha, frameDt, world.enemies.activeCount);
    this.heroPuppet.root.zIndex = heroY;
  }

  destroy(): void {
    this.fxPlayer.destroy();
    this.combat.destroy();
    this.heroPuppet.destroy();
    this.floor.destroy();
    this.perfectDodgeEdgeGfx.destroy();
    this.vignetteSprite.destroy();
    this.vignetteTex.destroy(true);
    this.worldContainer.destroy({ children: true });
  }
}
