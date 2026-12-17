import {
  BitmapFont,
  BitmapText,
  Container,
  Graphics,
  Particle,
  ParticleContainer,
  Sprite,
  type Texture,
} from 'pixi.js';
import { ENEMY_LIST } from '../data/enemies.ts';
import { computeWeaponStats } from '../data/weapons.ts';
import { clamp, lerp } from '../sim/math.ts';
import {
  MAX_BREAKABLES,
  MAX_DAMAGE_NUMBERS,
  MAX_DEATH_BURSTS,
  MAX_ENEMIES,
  MAX_GEMS,
  MAX_PICKUPS,
  MAX_PROJECTILES,
  MAX_SHARDS,
  PROJ_BLADE,
  PROJ_BOSS_ORB,
  PROJ_ENEMY_WATER,
  PROJ_TALISMAN,
  TRAIL_NODES,
} from '../sim/pools.ts';
import type { WorldSimState } from '../sim/worldSim.ts';

interface TexturePair {
  normal: Texture;
  flash: Texture;
}

const ENEMY_TEX_SPECS = [
  { normal: 'enemy_lantern', flash: 'enemy_lantern_flash', scale: 0.772, shadow: 1.15 },
  { normal: 'enemy_umbrella', flash: 'enemy_umbrella_flash', scale: 0.824, shadow: 1.15 },
  { normal: 'enemy_kappa', flash: 'enemy_kappa_flash', scale: 0.772, shadow: 1.28 },
  { normal: 'enemy_wisp', flash: 'enemy_wisp_flash', scale: 0.618, shadow: 0.92 },
  { normal: 'enemy_skeleton', flash: 'enemy_skeleton_flash', scale: 0.75, shadow: 1.18 },
  { normal: 'enemy_noh_mask', flash: 'enemy_noh_mask_flash', scale: 0.76, shadow: 1.12 },
  { normal: 'enemy_tengu', flash: 'enemy_tengu_flash', scale: 0.68, shadow: 1.1 },
  { normal: 'enemy_faceless', flash: 'enemy_faceless_flash', scale: 0.75, shadow: 1.22 },
] as const;
const BOSS_SCALE = 0.96;

const TALISMAN_LV_TINTS = [0xffffff, 0xfff3b0, 0xffd36b, 0x7df9ff, 0x3df5ff] as const;
const BLADE_LV_TINTS = [0xffffff, 0x7df9ff, 0x3df5ff, 0xbae6fd, 0xffd36b] as const;
const FOX_LV_TINTS = [0xffffff, 0xffd36b, 0x7df9ff, 0xffb74d, 0xffe875] as const;

function packRgbaTint(rgb: number, alpha01: number): number {
  const a = Math.max(0, Math.min(255, Math.round(alpha01 * 255)));
  return ((rgb & 0xffffff) | (a << 24)) >>> 0;
}

export class CombatRenderer {
  readonly shadowLayer: ParticleContainer;
  readonly gemLayer: ParticleContainer;
  readonly shardLayer: ParticleContainer;
  readonly enemyLayer: ParticleContainer;
  readonly projectileLayer: ParticleContainer;
  readonly vfxLayer = new Container();
  readonly textLayer = new Container();
  readonly slamTelegraphGfx = new Graphics();
  readonly bossContainer = new Container();
  readonly chestContainer = new Container();

  private readonly enemyPairs: TexturePair[];
  private readonly talismanTex: Texture;
  private readonly bladeTex: Texture;
  private readonly waterOrbTex: Texture;
  private readonly bossOrbTex: Texture;
  private readonly foxfireTex: Texture;
  private readonly gemTex: Texture;
  private readonly burstTex: Texture;
  private readonly shadowTex: Texture;
  private readonly shardTex: Texture;
  private readonly auraRingTex: Texture;
  private readonly softGlowTex: Texture;
  private readonly bossNormalTex: Texture;
  private readonly bossFlashTex: Texture;
  private readonly crateTex: Texture;
  private readonly crateFlashTex: Texture;
  private readonly smallLanternTex: Texture;
  private readonly smallLanternFlashTex: Texture;
  private readonly pickupTexs: Texture[];

  private readonly enemyShadowPool: Particle[] = [];
  private readonly enemyPool: Particle[] = [];
  private readonly gemPool: Particle[] = [];
  private readonly shardPool: Particle[] = [];
  private readonly projPool: Particle[] = [];
  private readonly foxfirePool: Particle[] = [];
  private readonly bladeRingPool: Particle[] = [];
  private readonly eliteRingSprites: Sprite[] = [];
  private readonly burstSprites: Sprite[] = [];
  private readonly damageTexts: BitmapText[] = [];
  private readonly levelUpRingSprite: Sprite;
  private readonly deathWhiteFlashGfx = new Graphics();
  private readonly synergyFxGfx = new Graphics();
  private readonly additiveVfxGfx = new Graphics();

  private readonly bossShadow: Sprite;
  private readonly bossSprite: Sprite;
  private readonly bossPhaseAura = new Graphics();
  private readonly chestShadow: Sprite;
  private readonly chestGlow: Sprite;
  private readonly chestSprite: Sprite;
  private readonly chestTex: Texture;
  private readonly breakableSprites: Sprite[] = [];
  private readonly breakableShadows: Sprite[] = [];
  private readonly breakableGlows: Sprite[] = [];
  private readonly pickupSprites: Sprite[] = [];
  private readonly pickupShadows: Sprite[] = [];
  private readonly pickupGlows: Sprite[] = [];
  private readonly pickupPulseGfx = new Graphics();
  private readonly afterimageSprites: Sprite[] = [];
  private readonly nohPhantomSprites: Sprite[] = [];
  private readonly textures: Record<string, Texture>;

  private static fontInstalled = false;

  constructor(textures: Record<string, Texture>) {
    this.textures = textures;
    if (!CombatRenderer.fontInstalled) {
      BitmapFont.install({
        name: 'DamageFont',
        style: {
          fontFamily: 'ui-monospace, Menlo, Consolas, monospace',
          fontSize: 32,
          fontWeight: 'bold',
          fill: '#ffffff',
          stroke: { color: '#050814', width: 6 },
        },
        chars: [['0', '9'], '-+! '],
      });
      CombatRenderer.fontInstalled = true;
    }

    const req = (name: string): Texture => {
      const t = textures[name];
      if (!t) throw new Error(`Missing atlas texture: ${name}`);
      return t;
    };

    this.enemyPairs = ENEMY_TEX_SPECS.map((spec) => ({
      normal: req(spec.normal),
      flash: req(spec.flash),
    }));
    this.talismanTex = req('proj_talisman');
    this.bladeTex = req('proj_blade');
    this.waterOrbTex = req('proj_water_orb');
    this.bossOrbTex = req('proj_boss_orb');
    this.foxfireTex = req('proj_foxfire');
    this.gemTex = req('xp_gem');
    this.burstTex = req('death_burst');
    this.shadowTex = req('soft_shadow');
    this.shardTex = req('fx_shard');
    this.auraRingTex = req('aura_ring');
    this.softGlowTex = req('soft_glow');
    this.bossNormalTex = req('boss_oni');
    this.bossFlashTex = req('boss_oni_flash');
    this.crateTex = req('prop_crate');
    this.crateFlashTex = req('prop_crate_flash');
    this.smallLanternTex = req('prop_small_lantern');
    this.smallLanternFlashTex = req('prop_small_lantern_flash');
    this.chestTex = req('prop_chest');
    this.pickupTexs = [
      req('pickup_heal_pill'),
      req('pickup_magnet'),
      req('pickup_bomb'),
      req('pickup_stardust'),
      req('pickup_evolve_charm'),
    ];

    const sharedTex = this.enemyPairs[0]!.normal;

    this.shadowLayer = new ParticleContainer({
      texture: sharedTex,
      dynamicProperties: { position: true, vertex: true, rotation: false, uvs: true, color: false },
    });

    this.gemLayer = new ParticleContainer({
      texture: sharedTex,
      dynamicProperties: { position: true, vertex: true, rotation: false, uvs: true, color: false },
    });

    this.shardLayer = new ParticleContainer({
      texture: sharedTex,
      dynamicProperties: { position: true, vertex: true, rotation: false, uvs: true, color: true },
    });

    this.enemyLayer = new ParticleContainer({
      texture: sharedTex,
      dynamicProperties: { position: true, vertex: true, rotation: true, uvs: true, color: true },
    });

    this.projectileLayer = new ParticleContainer({
      texture: sharedTex,
      dynamicProperties: { position: true, vertex: true, rotation: true, uvs: true, color: true },
    });

    for (let i = 0; i < MAX_ENEMIES; i++) {
      this.enemyShadowPool.push(
        new Particle({
          texture: this.shadowTex,
          anchorX: 0.5,
          anchorY: 0.5,
          scaleX: 1.0,
          scaleY: 0.65,
        }),
      );
      this.enemyPool.push(
        new Particle({
          texture: this.enemyPairs[0]!.normal,
          anchorX: 0.5,
          anchorY: 0.85,
        }),
      );
    }

    for (let i = 0; i < MAX_GEMS; i++) {
      this.gemPool.push(
        new Particle({
          texture: this.gemTex,
          anchorX: 0.5,
          anchorY: 0.5,
        }),
      );
    }

    for (let i = 0; i < MAX_SHARDS + 600; i++) {
      this.shardPool.push(
        new Particle({
          texture: this.shardTex,
          anchorX: 0.5,
          anchorY: 0.5,
        }),
      );
    }

    for (let i = 0; i < MAX_PROJECTILES; i++) {
      this.projPool.push(
        new Particle({
          texture: this.talismanTex,
          anchorX: 0.5,
          anchorY: 0.5,
        }),
      );
    }

    for (let i = 0; i < 16; i++) {
      this.foxfirePool.push(
        new Particle({
          texture: this.foxfireTex,
          anchorX: 0.5,
          anchorY: 0.5,
        }),
      );
    }

    for (let i = 0; i < 10; i++) {
      this.bladeRingPool.push(
        new Particle({
          texture: this.bladeTex,
          anchorX: 0.5,
          anchorY: 0.5,
        }),
      );
    }

    for (let i = 0; i < 32; i++) {
      const er = new Sprite(this.auraRingTex);
      er.anchor.set(0.5);
      er.tint = 0xffd36b;
      er.visible = false;
      this.vfxLayer.addChild(er);
      this.eliteRingSprites.push(er);
    }

    for (let i = 0; i < MAX_DEATH_BURSTS; i++) {
      const s = new Sprite(this.burstTex);
      s.anchor.set(0.5);
      s.visible = false;
      this.vfxLayer.addChild(s);
      this.burstSprites.push(s);
    }

    for (let i = 0; i < MAX_BREAKABLES; i++) {
      const sh = new Sprite(this.shadowTex);
      sh.anchor.set(0.5);
      sh.scale.set(0.72, 0.55);
      sh.alpha = 0.68;
      sh.visible = false;
      this.vfxLayer.addChild(sh);
      this.breakableShadows.push(sh);

      const gl = new Sprite(this.softGlowTex);
      gl.anchor.set(0.5);
      gl.tint = 0xff9f43;
      gl.alpha = 0.28;
      gl.visible = false;
      this.vfxLayer.addChild(gl);
      this.breakableGlows.push(gl);

      const sp = new Sprite(this.crateTex);
      sp.anchor.set(0.5, 0.88);
      sp.visible = false;
      this.vfxLayer.addChild(sp);
      this.breakableSprites.push(sp);
    }

    for (let i = 0; i < MAX_PICKUPS; i++) {
      const sh = new Sprite(this.shadowTex);
      sh.anchor.set(0.5);
      sh.scale.set(0.45, 0.36);
      sh.alpha = 0.62;
      sh.visible = false;
      this.vfxLayer.addChild(sh);
      this.pickupShadows.push(sh);

      const gl = new Sprite(this.softGlowTex);
      gl.anchor.set(0.5);
      gl.visible = false;
      this.vfxLayer.addChild(gl);
      this.pickupGlows.push(gl);

      const sp = new Sprite(this.pickupTexs[0]!);
      sp.anchor.set(0.5);
      sp.visible = false;
      this.vfxLayer.addChild(sp);
      this.pickupSprites.push(sp);
    }

    this.vfxLayer.addChild(this.pickupPulseGfx);
    for (let i = 0; i < 12; i++) {
      const ph = new Sprite(this.enemyPairs[5]!.normal);
      ph.anchor.set(0.5, 0.85);
      ph.visible = false;
      this.vfxLayer.addChild(ph);
      this.nohPhantomSprites.push(ph);
    }
    for (let i = 0; i < 8; i++) {
      const sp = new Sprite(this.talismanTex);
      sp.visible = false;
      this.vfxLayer.addChild(sp);
      this.afterimageSprites.push(sp);
    }
    this.vfxLayer.addChild(this.synergyFxGfx);
    this.additiveVfxGfx.blendMode = 'add';
    this.vfxLayer.addChild(this.additiveVfxGfx);
    this.vfxLayer.addChild(this.deathWhiteFlashGfx);

    for (let i = 0; i < 64; i++) {
      const t = new BitmapText({
        text: '0',
        style: { fontFamily: 'DamageFont', fontSize: 32 },
      });
      t.anchor.set(0.5);
      t.visible = false;
      this.textLayer.addChild(t);
      this.damageTexts.push(t);
    }

    this.levelUpRingSprite = new Sprite(this.auraRingTex);
    this.levelUpRingSprite.anchor.set(0.5);
    this.levelUpRingSprite.tint = 0x3df5ff;
    this.levelUpRingSprite.visible = false;
    this.vfxLayer.addChild(this.levelUpRingSprite);

    this.bossShadow = new Sprite(this.shadowTex);
    this.bossShadow.anchor.set(0.5);
    this.bossShadow.scale.set(4.1, 1.7);
    this.bossShadow.position.set(0, 8);

    this.bossSprite = new Sprite(this.bossNormalTex);
    this.bossSprite.anchor.set(0.5, 0.88);
    this.bossSprite.scale.set(BOSS_SCALE);

    this.bossContainer.addChild(this.bossShadow);
    this.bossContainer.addChild(this.bossPhaseAura);
    this.bossContainer.addChild(this.bossSprite);
    this.bossContainer.visible = false;

    this.chestShadow = new Sprite(this.shadowTex);
    this.chestShadow.anchor.set(0.5);
    this.chestShadow.scale.set(1.15, 0.72);
    this.chestShadow.position.set(0, 6);
    this.chestShadow.alpha = 0.72;

    this.chestGlow = new Sprite(this.softGlowTex);
    this.chestGlow.anchor.set(0.5);
    this.chestGlow.blendMode = 'add';
    this.chestGlow.tint = 0xffd36b;
    this.chestGlow.scale.set(0.95);
    this.chestGlow.position.set(0, -24);
    this.chestGlow.alpha = 0.45;

    this.chestSprite = new Sprite(this.chestTex);
    this.chestSprite.anchor.set(0.5, 0.86);
    this.chestSprite.scale.set(0.68);

    this.chestContainer.addChild(this.chestShadow);
    this.chestContainer.addChild(this.chestGlow);
    this.chestContainer.addChild(this.chestSprite);
    this.chestContainer.visible = false;
  }

  render(
    world: WorldSimState,
    alpha: number,
    camX: number,
    camY: number,
    viewHalfW: number,
    viewHalfH: number,
  ): void {
    const cullMinX = camX - viewHalfW - 120;
    const cullMaxX = camX + viewHalfW + 120;
    const cullMinY = camY - viewHalfH - 120;
    const cullMaxY = camY + viewHalfH + 120;

    this.slamTelegraphGfx.clear();
    this.renderEnemiesAndTelegraphs(world, alpha, cullMinX, cullMaxX, cullMinY, cullMaxY);
    this.renderGemsAndShards(world, alpha, cullMinX, cullMaxX, cullMinY, cullMaxY);
    this.renderProjectilesAndFoxfire(world, alpha, cullMinX, cullMaxX, cullMinY, cullMaxY);
    this.renderBreakablesAndPickups(world, cullMinX, cullMaxX, cullMinY, cullMaxY);
    this.renderBossAndChest(world, alpha);
    this.renderVfx(world, alpha, cullMinX, cullMaxX, cullMinY, cullMaxY);
  }

  private renderEnemiesAndTelegraphs(
    world: WorldSimState,
    alpha: number,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
  ): void {
    const e = world.enemies;
    const count = e.activeCount;
    const hx = lerp(world.hero.prevX, world.hero.x, alpha);
    const hy = lerp(world.hero.prevY, world.hero.y, alpha);
    const list = this.enemyLayer.particleChildren;
    const shadowList = this.shadowLayer.particleChildren;
    let visCount = 0;
    let eliteRingIdx = 0;
    let nohPhantomIdx = 0;
    let threatRingsDrawn = 0;
    const allowThreatRings = count < 350;

    for (let i = 0; i < count; i++) {
      const id = e.activeIds[i]!;
      const rx = lerp(e.prevX[id]!, e.x[id]!, alpha);
      const ry = lerp(e.prevY[id]!, e.y[id]!, alpha);

      if (rx < minX || rx > maxX || ry < minY || ry > maxY) continue;

      const p = this.enemyPool[visCount]!;
      const sh = this.enemyShadowPool[visCount]!;
      visCount++;

      const kindIdx = e.kind[id]!;
      const def = ENEMY_LIST[kindIdx] ?? ENEMY_LIST[0]!;
      const texSpec = ENEMY_TEX_SPECS[kindIdx] ?? ENEMY_TEX_SPECS[0]!;
      const pair = this.enemyPairs[kindIdx] ?? this.enemyPairs[0]!;
      const isFlash = e.flashTimer[id]! > 0;
      p.texture = isFlash ? pair.flash : pair.normal;

      if (allowThreatRings && threatRingsDrawn < 10 && !isFlash) {
        const dxH = rx - hx;
        const dyH = ry - hy;
        if (dxH * dxH + dyH * dyH < 11025) {
          threatRingsDrawn++;
          const pulse = 0.45 + 0.35 * Math.sin(world.elapsedSec * 22 + id);
          this.slamTelegraphGfx
            .circle(rx, ry - 4, e.radius[id]! + 11)
            .stroke({ width: 2, color: 0xff4d6d, alpha: pulse });
        }
      }

      const isElite = e.isElite[id] === 1;
      const isMini = e.isMini[id] === 1;
      const isCharmDropper = e.isCharmDropper[id] === 1;
      const sizeMult =
        def.sizeScale * (isCharmDropper ? 1.85 : isElite ? 1.3 : isMini ? 0.68 : 1.0);
      const baseScale = texSpec.scale * sizeMult;

      let squashX = 1;
      let squashY = 1;
      if (e.squashTimer[id]! > 0) {
        const st = Math.sin((e.squashTimer[id]! / 0.16) * Math.PI);
        const pop = 1 + st * 0.15; // Expand to 1.15x on hit and bounce back
        squashX = pop * (1 + st * 0.1);
        squashY = pop * (1 - st * 0.08);
      }

      const phase = e.phase[id]!;
      let bobY = 0;
      let sx = (rx <= hx ? 1 : -1) * baseScale * squashX;
      let sy = baseScale * squashY;
      let rot = 0;

      if (kindIdx === 0 || kindIdx === 4) {
        const amp = kindIdx === 4 ? 3.5 : 5.5;
        bobY = -Math.abs(Math.sin(phase)) * amp;
        rot = Math.sin(phase) * (kindIdx === 4 ? 0.05 : 0.09);
      } else if (kindIdx === 1 || kindIdx === 5) {
        const hop = Math.abs(Math.sin(phase * 1.2));
        bobY = -hop * (kindIdx === 5 ? 9 : 14);
        const stretch = 1 + hop * 0.15;
        sx *= 1 / stretch;
        sy *= stretch;
      } else if (kindIdx === 2 || kindIdx === 7) {
        bobY = -Math.abs(Math.sin(phase)) * 4;
        rot = Math.sin(phase) * 0.11;
      } else if (kindIdx === 6) {
        bobY = -14 + Math.sin(phase * 1.5) * 6;
        sx *= 1.08 + Math.sin(phase * 2) * 0.08;
        sy *= 0.92;
        if (e.aiState[id] === 2) {
          rot = Math.atan2(e.vy[id]!, e.vx[id]!) * 0.15;
        }
      } else {
        bobY = -8 + Math.sin(phase) * 6;
        const pulse = 0.92 + Math.sin(phase * 1.5) * 0.12;
        sx *= pulse;
        sy *= pulse;
      }

      const enemyAlpha = e.alpha[id]!;
      const isBurning = e.burnTimer[id]! > 0;
      const nearThreatTint =
        !isFlash && Math.hypot(rx - hx, ry - hy) < 105 && Math.sin(world.elapsedSec * 24 + id) > 0.35
          ? 0xffb3c1
          : !isFlash && isBurning
            ? 0x7df9ff
            : 0xffffff;
      p.tint = packRgbaTint(nearThreatTint, enemyAlpha);
      if (isBurning) {
        this.slamTelegraphGfx
          .circle(rx, ry - 12, (e.radius[id]! || 14) + 5 + Math.sin(world.elapsedSec * 22 + id) * 2)
          .stroke({ width: 2.2, color: 0x3df5ff, alpha: 0.72 });
      }

      p.x = rx;
      p.y = ry + bobY;
      p.scaleX = sx;
      p.scaleY = sy;
      p.rotation = rot;
      list[visCount - 1] = p;

      sh.x = rx;
      sh.y = ry + 3;
      const shBase = texSpec.shadow * sizeMult;
      const shScale = 1 - clamp(-bobY / 38, 0, 0.35);
      sh.scaleX = shBase * shScale;
      sh.scaleY = 0.65 * shBase * shScale;
      shadowList[visCount - 1] = sh;

      if (isElite && eliteRingIdx < this.eliteRingSprites.length) {
        const er = this.eliteRingSprites[eliteRingIdx++]!;
        er.visible = true;
        er.position.set(rx, ry - 26);
        er.tint = 0xffd36b;
        const pulse = 0.85 + Math.sin(world.elapsedSec * 6 + id) * 0.08;
        er.scale.set(pulse * sizeMult);
        er.alpha = 0.78;
      }

      if (kindIdx === 5 && e.aiState[id] === 2) {
        const tx = e.targetX[id]!;
        const ty = e.targetY[id]!;
        const pulse = 0.72 + Math.sin(world.elapsedSec * 24 + id) * 0.28;
        const shrinkR = 28 - ((world.elapsedSec * 42) % 14);
        this.slamTelegraphGfx
          .circle(tx, ty, 28)
          .fill({ color: 0xfb7185, alpha: 0.22 })
          .stroke({ width: 2.6, color: 0xfb7185, alpha: 0.95 })
          .circle(tx, ty, Math.max(8, shrinkR))
          .stroke({ width: 2.0, color: 0xffd36b, alpha: 0.85 * pulse });
        if (nohPhantomIdx < this.nohPhantomSprites.length) {
          const ph = this.nohPhantomSprites[nohPhantomIdx++]!;
          ph.visible = true;
          ph.position.set(tx, ty);
          ph.scale.set((tx <= hx ? 1 : -1) * baseScale, baseScale);
          ph.tint = 0xe9d5ff;
          ph.alpha = 0.44 * pulse;
        }
      }

      if (kindIdx === 6 && e.aiState[id] === 1) {
        const tx = e.targetX[id]!;
        const ty = e.targetY[id]!;
        const sx0 = rx;
        const sy0 = ry - 10;
        const dxL = tx - sx0;
        const dyL = ty - sy0;
        const len = Math.hypot(dxL, dyL) || 1;
        const ux = dxL / len;
        const uy = dyL / len;
        const px = -uy;
        const py = ux;
        this.slamTelegraphGfx
          .moveTo(sx0, sy0)
          .lineTo(tx, ty)
          .stroke({ width: 5, color: 0xff3d6e, alpha: 0.9 })
          .circle(tx, ty, 16)
          .stroke({ width: 2.5, color: 0xffd36b, alpha: 0.92 });
        // 3 crisp directional dive chevrons (>>>) along telegraph line
        for (let c = 1; c <= 3; c++) {
          const frac = c * 0.25;
          const cx = sx0 + dxL * frac;
          const cy = sy0 + dyL * frac;
          this.slamTelegraphGfx
            .moveTo(cx - ux * 8 + px * 8, cy - uy * 8 + py * 8)
            .lineTo(cx + ux * 5, cy + uy * 5)
            .lineTo(cx - ux * 8 - px * 8, cy - uy * 8 - py * 8)
            .stroke({ width: 2.8, color: 0xffd36b, alpha: 0.95 });
        }
      }

      if (kindIdx === 4 && e.aiState[id] === 1) {
        const pulseR = 78;
        this.slamTelegraphGfx
          .circle(rx, ry, pulseR)
          .fill({ color: 0xff3d6e, alpha: 0.14 })
          .stroke({ width: 2.6, color: 0xff3d6e, alpha: 0.85 });
      }
    }

    for (let i = eliteRingIdx; i < this.eliteRingSprites.length; i++) {
      const er = this.eliteRingSprites[i]!;
      if (!er.visible) break;
      er.visible = false;
    }
    for (let i = nohPhantomIdx; i < this.nohPhantomSprites.length; i++) {
      const ph = this.nohPhantomSprites[i]!;
      if (!ph.visible) break;
      ph.visible = false;
    }

    list.length = visCount;
    shadowList.length = visCount;
    this.enemyLayer.update();
    this.shadowLayer.update();
  }

  private renderGemsAndShards(
    world: WorldSimState,
    alpha: number,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
  ): void {
    const g = world.gems;
    const list = this.gemLayer.particleChildren;
    const shardList = this.shardLayer.particleChildren;
    let visCount = 0;
    let shardVis = 0;

    for (let i = 0; i < g.activeCount; i++) {
      const id = g.activeIds[i]!;
      const rx = lerp(g.prevX[id]!, g.x[id]!, alpha);
      const ry = lerp(g.prevY[id]!, g.y[id]!, alpha);
      if (rx < minX || rx > maxX || ry < minY || ry > maxY) continue;

      const p = this.gemPool[visCount++]!;
      p.x = rx;
      p.y = ry + Math.sin(g.phase[id]!) * 2.5;
      const sc = g.value[id]! >= 20 ? 1.15 : g.value[id]! >= 5 ? 0.88 : 0.68;
      p.scaleX = sc;
      p.scaleY = sc;
      list[visCount - 1] = p;

      if (g.magnetized[id] === 1) {
        const dx = g.prevX[id]! - g.x[id]!;
        const dy = g.prevY[id]! - g.y[id]!;
        for (let t = 1; t <= 2; t++) {
          if (shardVis >= this.shardPool.length) break;
          const sp = this.shardPool[shardVis++]!;
          sp.x = rx + dx * t * 1.4;
          sp.y = ry + dy * t * 1.4;
          const ts = 0.72 - t * 0.22;
          sp.scaleX = ts;
          sp.scaleY = ts;
          sp.tint = packRgbaTint(0x3df5ff, 0.75 - t * 0.25);
          shardList[shardVis - 1] = sp;
        }
      }
    }

    const sh = world.shards;
    for (let i = 0; i < sh.activeCount; i++) {
      const id = sh.activeIds[i]!;
      const sx = sh.x[id]!;
      const sy = sh.y[id]!;
      if (sx < minX || sx > maxX || sy < minY || sy > maxY) continue;
      if (shardVis >= this.shardPool.length) break;

      const sp = this.shardPool[shardVis++]!;
      const lifeRatio = clamp(sh.life[id]! / sh.maxLife[id]!, 0, 1);
      sp.x = sx;
      sp.y = sy;
      const sc = sh.scale[id]! * 0.68 * (0.4 + 0.6 * lifeRatio);
      sp.scaleX = sc;
      sp.scaleY = sc;
      sp.tint = packRgbaTint(sh.color[id]!, lifeRatio);
      shardList[shardVis - 1] = sp;
    }

    list.length = visCount;
    shardList.length = shardVis;
    this.gemLayer.update();
    this.shardLayer.update();
  }

  private renderProjectilesAndFoxfire(
    world: WorldSimState,
    alpha: number,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
  ): void {
    const pPool = world.projectiles;
    const list = this.projectileLayer.particleChildren;
    let visCount = 0;

    const maxEnemyTelegraphProj = world.enemies.activeCount >= 350 ? 12 : 52;
    let enemyProjDrawn = 0;

    for (let i = 0; i < pPool.activeCount; i++) {
      const id = pPool.activeIds[i]!;
      const rx = lerp(pPool.prevX[id]!, pPool.x[id]!, alpha);
      const ry = lerp(pPool.prevY[id]!, pPool.y[id]!, alpha);
      if (rx < minX || rx > maxX || ry < minY || ry > maxY) continue;

      const pt = this.projPool[visCount++]!;
      const kind = pPool.kind[id]!;
      const lv = clamp(pPool.level[id]!, 1, 5);
      const evoTag = pPool.evoTag[id]!;
      pt.texture =
        kind === PROJ_TALISMAN
          ? this.talismanTex
          : kind === PROJ_BLADE
            ? this.bladeTex
            : kind === PROJ_BOSS_ORB
              ? this.bossOrbTex
              : this.waterOrbTex;

      let scale = 1;
      let tintRgb = 0xffffff;
      if (kind === PROJ_TALISMAN) {
        if (evoTag === 1) {
          scale = 0.98;
          tintRgb = 0x9bf6ff;
        } else if (evoTag === 2) {
          // 破魔符: 圣洁鎏金白芯神光箭 (no purple)
          scale = 1.32;
          tintRgb = 0xffe875;
        } else {
          scale = 0.78 + (lv - 1) * 0.08;
          tintRgb = TALISMAN_LV_TINTS[lv - 1] ?? 0xffffff;
        }
      } else if (kind === PROJ_BLADE) {
        if (evoTag === 3) {
          scale = 1.25;
          tintRgb = 0xffe875;
        } else {
          scale = 0.75 + (lv - 1) * 0.09;
          tintRgb = BLADE_LV_TINTS[lv - 1] ?? 0xffffff;
        }
      } else if (kind === PROJ_ENEMY_WATER || kind === PROJ_BOSS_ORB) {
        scale = kind === PROJ_BOSS_ORB ? 0.96 : 0.86;
        tintRgb = kind === PROJ_BOSS_ORB ? 0xffffff : 0xf0abfc;
        if (enemyProjDrawn < maxEnemyTelegraphProj) {
          enemyProjDrawn++;
          const dangerR = kind === PROJ_BOSS_ORB ? 22 : 18;
          const pulse = 0.85 + 0.15 * Math.sin(world.elapsedSec * 18 + id);
          // High-contrast bullet-hell dark shadow halo + vivid crimson/toxic-purple neon ring
          this.slamTelegraphGfx
            .circle(rx, ry, dangerR + 3)
            .fill({ color: 0x0d0210, alpha: 0.88 });
          this.deathWhiteFlashGfx
            .circle(rx, ry, dangerR)
            .stroke({
              width: kind === PROJ_BOSS_ORB ? 3.4 : 3.0,
              color: kind === PROJ_BOSS_ORB ? 0xff1e42 : 0xe879f9,
              alpha: 0.98 * pulse,
            });
        }
      }

      pt.x = rx;
      pt.y = ry;
      pt.scaleX = scale;
      pt.scaleY = scale;
      pt.tint = packRgbaTint(tintRgb, 1);
      pt.rotation = pPool.spin[id]!;
      list[visCount - 1] = pt;
    }

    const hx = lerp(world.hero.prevX, world.hero.x, alpha);
    const hy = lerp(world.hero.prevY, world.hero.y, alpha) - 42;

    if (world.weapons.w_blade > 0 && world.evolutions.w_blade === 'evo_blade_ring') {
      const bStats = computeWeaponStats(
        'w_blade',
        world.weapons.w_blade,
        world.passives,
        'evo_blade_ring',
      );
      const orbitR = bStats.speedOrRadius * (1 + world.heroDef.aoeBonus);
      const count = Math.min(bStats.count, this.bladeRingPool.length);
      for (let k = 0; k < count; k++) {
        const ang = world.bladeRingAngle + (k / count) * Math.PI * 2;
        const bp = this.bladeRingPool[k]!;
        bp.x = hx + Math.cos(ang) * orbitR;
        bp.y = hy + Math.sin(ang) * orbitR;
        bp.scaleX = 0.96;
        bp.scaleY = 0.96;
        bp.tint = packRgbaTint(0x7df9ff, 1);
        bp.rotation = ang + Math.PI * 0.5;
        list[visCount++] = bp;
      }
    }

    const foxLv = world.weapons.w_kitsune_ring;
    if (foxLv > 0) {
      const evoFox = world.evolutions.w_kitsune_ring;
      const stats = computeWeaponStats('w_kitsune_ring', foxLv, world.passives, evoFox);
      const count = Math.min(stats.count, this.foxfirePool.length);
      const fScale =
        evoFox === 'evo_kitsune_nine'
          ? 1.15
          : evoFox === 'evo_kitsune_thunder'
            ? 0.92
            : 0.66 + (foxLv - 1) * 0.08;
      const fTintColor =
        evoFox === 'evo_kitsune_nine'
          ? 0xffd36b
          : evoFox === 'evo_kitsune_thunder'
            ? 0x7df9ff
            : FOX_LV_TINTS[clamp(foxLv, 1, 5) - 1] ?? 0xffffff;
      const fTint = packRgbaTint(fTintColor, 1);

      const foxOrbitR = stats.speedOrRadius * (1 + world.heroDef.aoeBonus);
      for (let k = 0; k < count; k++) {
        const ang = world.foxfireAngle + (k / count) * Math.PI * 2;
        const fp = this.foxfirePool[k]!;
        fp.x = hx + Math.cos(ang) * (foxOrbitR * 1.15);
        fp.y = hy + Math.sin(ang) * (foxOrbitR * 1.15);
        fp.scaleX = fScale;
        fp.scaleY = fScale;
        fp.tint = fTint;
        fp.rotation = ang;
        list[visCount++] = fp;
      }
    }

    list.length = visCount;
    this.projectileLayer.update();

    this.synergyFxGfx.clear();
    this.additiveVfxGfx.clear();

    const maxAdditiveProj = world.enemies.activeCount >= 350 ? 10 : 48;
    const denseWave = world.enemies.activeCount >= 100;
    const heroCenterX = lerp(world.hero.prevX, world.hero.x, alpha);
    const heroCenterY = lerp(world.hero.prevY, world.hero.y, alpha) - 42;
    const nearHeroDim = (wx: number, wy: number): number =>
      denseWave && (wx - heroCenterX) * (wx - heroCenterX) + (wy - heroCenterY) * (wy - heroCenterY) < 9025
        ? 0.55
        : 1.0;
    let additiveProjDrawn = 0;

    // 1. Additive multi-node trails for Talisman & Boomerang Blade & Tempest Dash Slash
    for (let i = 0; i < pPool.activeCount; i++) {
      if (additiveProjDrawn >= maxAdditiveProj) break;
      const id = pPool.activeIds[i]!;
      const kind = pPool.kind[id]!;
      if (kind !== PROJ_TALISMAN && kind !== PROJ_BLADE) continue;
      const rx = lerp(pPool.prevX[id]!, pPool.x[id]!, alpha);
      const ry = lerp(pPool.prevY[id]!, pPool.y[id]!, alpha);
      if (rx < minX || rx > maxX || ry < minY || ry > maxY) continue;
      additiveProjDrawn++;
      const dim = nearHeroDim(rx, ry);

      const lv = clamp(pPool.level[id]!, 1, 5);
      const evoTag = pPool.evoTag[id]!;
      const tCount = pPool.trailCount[id]!;
      const tHead = pPool.trailHead[id]!;
      const baseOff = id * TRAIL_NODES;

      if (kind === PROJ_TALISMAN) {
        const trailColor =
          evoTag === 1
            ? 0x3df5ff
            : evoTag === 2
              ? 0xffd36b
              : lv >= 5
                ? 0x7df9ff
                : lv >= 3
                  ? 0x3df5ff
                  : 0xffd36b;
        const baseW = evoTag === 2 ? 7.5 : evoTag === 1 ? 4.4 : 2.2 + (lv - 1) * 0.7;

        // Outer additive glow halo around talisman head (capped alpha to prevent white-out)
        this.additiveVfxGfx
          .circle(rx, ry, evoTag === 2 ? 16 : 9 + lv * 1.2)
          .fill({ color: trailColor, alpha: (evoTag > 0 ? 0.18 : 0.13) * dim });

        if (tCount >= 2) {
          let prevTx = rx;
          let prevTy = ry;
          for (let n = 0; n < tCount; n++) {
            const slot = (tHead - 1 - n + TRAIL_NODES) % TRAIL_NODES;
            const nx = pPool.trailX[baseOff + slot]!;
            const ny = pPool.trailY[baseOff + slot]!;
            if (Math.hypot(prevTx - nx, prevTy - ny) > 120) break;
            const frac = 1 - n / TRAIL_NODES;
            this.additiveVfxGfx
              .moveTo(prevTx, prevTy)
              .lineTo(nx, ny)
              .stroke({ width: Math.max(1.2, baseW * frac), color: trailColor, alpha: 0.68 * frac * dim });
            if (evoTag === 2) {
              this.additiveVfxGfx
                .moveTo(prevTx, prevTy)
                .lineTo(nx, ny)
                .stroke({ width: Math.max(0.8, 3.0 * frac), color: 0xffffff, alpha: 0.9 * frac * dim });
            }
            prevTx = nx;
            prevTy = ny;
          }
        }
      } else {
        // Boomerang Blade & Tempest Dash Slash curved crescent trails (explicit moveTo before every arc!)
        const bladeColor = evoTag === 3 ? 0xffd36b : 0x3df5ff;
        const spin = pPool.spin[id]!;
        if (evoTag === 3) {
          const a1 = spin - 1.1;
          const a2 = spin + Math.PI - 0.9;
          this.additiveVfxGfx
            .circle(rx, ry, 28)
            .fill({ color: 0xff4d6d, alpha: 0.22 * dim })
            .moveTo(rx + Math.cos(a1) * 30, ry + Math.sin(a1) * 30)
            .arc(rx, ry, 30, a1, spin + 1.1)
            .stroke({ width: 5.5, color: 0xffd36b, alpha: 0.86 * dim })
            .moveTo(rx + Math.cos(a2) * 24, ry + Math.sin(a2) * 24)
            .arc(rx, ry, 24, a2, spin + Math.PI + 0.9)
            .stroke({ width: 3.5, color: 0xff4d6d, alpha: 0.78 * dim });
        } else {
          const br = 18 + lv * 2;
          const aStart = spin - 1.25;
          this.additiveVfxGfx
            .circle(rx, ry, br)
            .stroke({ width: 1.8, color: bladeColor, alpha: 0.35 * dim })
            .moveTo(rx + Math.cos(aStart) * br, ry + Math.sin(aStart) * br)
            .arc(rx, ry, br, aStart, spin + 0.45)
            .stroke({ width: 4.5 + lv * 0.6, color: bladeColor, alpha: 0.72 * dim });
          if (tCount >= 2) {
            let prevTx = rx;
            let prevTy = ry;
            for (let n = 0; n < Math.min(tCount, 6); n++) {
              const slot = (tHead - 1 - n + TRAIL_NODES) % TRAIL_NODES;
              const nx = pPool.trailX[baseOff + slot]!;
              const ny = pPool.trailY[baseOff + slot]!;
              if (Math.hypot(prevTx - nx, prevTy - ny) > 120) break;
              const frac = 1 - n / 6;
              this.additiveVfxGfx
                .moveTo(prevTx, prevTy)
                .lineTo(nx, ny)
                .stroke({ width: (4.2 + lv * 0.5) * frac, color: 0xe0f2fe, alpha: 0.48 * frac * dim });
              prevTx = nx;
              prevTy = ny;
            }
          }
        }
      }
    }

    // 2. Permanent Wind Blade Ring dual rotating gale rings + sweeping crescent sword-qi
    if (world.weapons.w_blade > 0 && world.evolutions.w_blade === 'evo_blade_ring') {
      const bStats = computeWeaponStats(
        'w_blade',
        world.weapons.w_blade,
        world.passives,
        'evo_blade_ring',
      );
      const r = bStats.speedOrRadius;
      const ringDim = r <= 95 && denseWave ? 0.55 : 1.0;
      this.additiveVfxGfx
        .circle(hx, hy, r)
        .stroke({ width: 2.5, color: 0x3df5ff, alpha: 0.36 * ringDim })
        .circle(hx, hy, r * 0.86)
        .stroke({ width: 1.6, color: 0xbae6fd, alpha: 0.25 * ringDim });
      const count = Math.min(bStats.count, this.bladeRingPool.length);
      for (let k = 0; k < count; k++) {
        const ang = world.bladeRingAngle + (k / count) * Math.PI * 2;
        const aOuter = ang - 0.85;
        const aInner = ang - 0.65;
        this.additiveVfxGfx
          .moveTo(hx + Math.cos(aOuter) * r, hy + Math.sin(aOuter) * r)
          .arc(hx, hy, r, aOuter, ang + 0.12)
          .stroke({ width: 10, color: 0x22d3ee, alpha: 0.55 * ringDim })
          .moveTo(hx + Math.cos(aInner) * (r + 2), hy + Math.sin(aInner) * (r + 2))
          .arc(hx, hy, r + 2, aInner, ang + 0.12)
          .stroke({ width: 3.5, color: 0xe0f2fe, alpha: 0.88 * ringDim });
      }
    }

    // 3. Foxfire additive glow & orbiting ember sparks (vivid color, no white-out)
    if (foxLv > 0) {
      const evoFox = world.evolutions.w_kitsune_ring;
      const stats = computeWeaponStats('w_kitsune_ring', foxLv, world.passives, evoFox);
      const count = Math.min(stats.count, this.foxfirePool.length);
      const r = stats.speedOrRadius * 1.15;
      const foxDim = r <= 95 && denseWave ? 0.55 : 1.0;
      const glowColor =
        evoFox === 'evo_kitsune_nine'
          ? 0xffb74d
          : evoFox === 'evo_kitsune_thunder'
            ? 0x3df5ff
            : 0xffd36b;
      if (evoFox === 'evo_kitsune_nine') {
        this.additiveVfxGfx
          .circle(hx, hy, r)
          .stroke({ width: 3.2, color: 0xffd36b, alpha: 0.48 * foxDim })
          .circle(hx, hy, r * 0.94)
          .stroke({ width: 1.5, color: 0xffe875, alpha: 0.4 * foxDim });
      }
      for (let k = 0; k < count; k++) {
        const ang = world.foxfireAngle + (k / count) * Math.PI * 2;
        const fx = hx + Math.cos(ang) * r;
        const fy = hy + Math.sin(ang) * r;
        const orbR = evoFox === 'evo_kitsune_nine' ? 18 : 12;
        this.additiveVfxGfx
          .circle(fx, fy, orbR)
          .fill({ color: glowColor, alpha: 0.22 * foxDim })
          .circle(fx, fy, orbR * 0.5)
          .fill({ color: 0xffd36b, alpha: 0.24 * foxDim });
        // 3 trailing ember sparks along orbit arc
        for (let s = 1; s <= 3; s++) {
          const sa = ang - s * 0.16;
          const sx = hx + Math.cos(sa) * r;
          const sy = hy + Math.sin(sa) * r;
          this.additiveVfxGfx
            .circle(sx, sy, (4 - s) * 1.4)
            .fill({ color: glowColor, alpha: (4 - s) * 0.13 * foxDim });
        }
      }
    }

    // 4. Thunder Kitsune high-contrast ice-cyan + pure-white forked lightning chains (zero purple overlap)
    for (const arc of world.chainLightningArcs) {
      const a = clamp(arc.life / 0.14, 0, 1);
      const dx = arc.x2 - arc.x1;
      const dy = arc.y2 - arc.y1;
      const px = -dy * 0.16;
      const py = dx * 0.16;
      const p1x = arc.x1 + dx * 0.25 + px;
      const p1y = arc.y1 + dy * 0.25 + py;
      const p2x = arc.x1 + dx * 0.52 - px * 0.9;
      const p2y = arc.y1 + dy * 0.52 - py * 0.9;
      const p3x = arc.x1 + dx * 0.78 + px * 0.65;
      const p3y = arc.y1 + dy * 0.78 + py * 0.65;
      const branchX = p2x + px * 1.3;
      const branchY = p2y + py * 1.3;

      this.additiveVfxGfx
        .moveTo(arc.x1, arc.y1)
        .lineTo(p1x, p1y)
        .lineTo(p2x, p2y)
        .lineTo(p3x, p3y)
        .lineTo(arc.x2, arc.y2)
        .stroke({ width: 8.5, color: 0x3df5ff, alpha: a * 0.82 })
        .moveTo(p2x, p2y)
        .lineTo(branchX, branchY)
        .stroke({ width: 4.8, color: 0x3df5ff, alpha: a * 0.72 })
        .moveTo(arc.x1, arc.y1)
        .lineTo(p1x, p1y)
        .lineTo(p2x, p2y)
        .lineTo(p3x, p3y)
        .lineTo(arc.x2, arc.y2)
        .stroke({ width: 2.8, color: 0xffffff, alpha: a })
        .circle(arc.x2, arc.y2, 18 * (1.2 - a * 0.4))
        .stroke({ width: 2.5, color: 0x7df9ff, alpha: a * 0.9 });
    }

    // 5. Bagua Rune Bursts (千符雨 / 破魔符 impacts)
    for (const bg of world.baguaBursts) {
      const bt = 1 - clamp(bg.life / bg.maxLife, 0, 1);
      const ba = 1 - bt;
      const br = 18 + bt * 38;
      this.additiveVfxGfx.circle(bg.x, bg.y, br).stroke({ width: 3, color: bg.color, alpha: ba * 0.85 });
      for (let k = 0; k < 8; k++) {
        const ang = bt * 2.2 + (k / 8) * Math.PI * 2;
        const na = bt * 2.2 + ((k + 1) / 8) * Math.PI * 2;
        this.additiveVfxGfx
          .moveTo(bg.x + Math.cos(ang) * br * 0.75, bg.y + Math.sin(ang) * br * 0.75)
          .lineTo(bg.x + Math.cos(na) * br * 0.75, bg.y + Math.sin(na) * br * 0.75)
          .stroke({ width: 2, color: 0xffd36b, alpha: ba * 0.75 });
      }
    }

    // 6. Hero-Specific Ultimates
    if (world.heroDef.id === 'hero_ronin') {
      // Yoruha: 居合·千影瞬斩 (crisscrossing ice-cyan/white/gold iaido slash beams + slash wave ring)
      if (world.ultAnimTimer > 0) {
        const ut = 1 - clamp(world.ultAnimTimer / 0.95, 0, 1);
        const ua = clamp(world.ultAnimTimer / 0.4, 0, 1);
        const ux = world.ultOriginX;
        const uy = world.ultOriginY;
        const waveR = 110 + ut * 420;
        this.additiveVfxGfx
          .circle(ux, uy, waveR)
          .stroke({ width: 5.5 * ua, color: 0x5efce8, alpha: ua * 0.85 })
          .circle(ux, uy, waveR * 0.88)
          .stroke({ width: 3.0 * ua, color: 0xffd36b, alpha: ua * 0.82 });
      }
      for (let bi = 0; bi < world.ultSlashBeams.length; bi++) {
        const beam = world.ultSlashBeams[bi]!;
        const ba = clamp(beam.life / beam.maxLife, 0, 1);
        const isGoldBeam = bi % 3 === 0;
        const outerCol = isGoldBeam ? 0xffd36b : 0x5efce8;
        this.synergyFxGfx
          .moveTo(beam.x1, beam.y1)
          .lineTo(beam.x2, beam.y2)
          .stroke({ width: beam.width * (0.75 + ba * 0.65), color: outerCol, alpha: ba * 0.82 });
        this.additiveVfxGfx
          .moveTo(beam.x1, beam.y1)
          .lineTo(beam.x2, beam.y2)
          .stroke({ width: beam.width * (0.55 + ba * 0.45), color: outerCol, alpha: ba * 0.65 })
          .moveTo(beam.x1, beam.y1)
          .lineTo(beam.x2, beam.y2)
          .stroke({ width: Math.max(2.2, beam.width * 0.28 * ba), color: 0xffffff, alpha: ba * 0.96 });
      }
    } else if (world.heroDef.id === 'hero_kitsune') {
      // Aoko: 九尾天火阵 (violet-gold 9-tailed fox seal + falling meteors)
      if (world.ultAnimTimer > 0) {
        const ut = 1 - clamp(world.ultAnimTimer / 1.1, 0, 1);
        const ua = clamp(world.ultAnimTimer / 0.45, 0, 1);
        const ux = world.ultOriginX;
        const uy = world.ultOriginY;
        const sealR = 160 + Math.sin(Math.min(1, ut * 2.1) * Math.PI * 0.5) * 95;
        const spin = ut * Math.PI * 1.1;

        this.synergyFxGfx
          .circle(ux, uy, sealR)
          .fill({ color: 0x3b0764, alpha: ua * 0.42 })
          .stroke({ width: 4, color: 0xffd36b, alpha: ua * 0.92 })
          .circle(ux, uy, sealR * 0.78)
          .stroke({ width: 3, color: 0xa855f7, alpha: ua * 0.85 });
        this.additiveVfxGfx
          .circle(ux, uy, sealR * 0.88)
          .stroke({ width: 3.5, color: 0x9333ea, alpha: ua * 0.85 })
          .circle(ux, uy, sealR * 0.62)
          .stroke({ width: 2.5, color: 0xffd36b, alpha: ua * 0.78 });

        // 9 stylized violet-gold glowing fox tails radiating outward from the seal
        for (let k = 0; k < 9; k++) {
          const ang = spin + (k / 9) * Math.PI * 2;
          const midR = sealR * 0.78;
          const tipR = sealR * 1.18;
          const mx = ux + Math.cos(ang + 0.18) * midR;
          const my = uy + Math.sin(ang + 0.18) * midR;
          const tx = ux + Math.cos(ang) * tipR;
          const ty = uy + Math.sin(ang) * tipR;
          const tailCol = k % 2 === 0 ? 0xa855f7 : 0xffd36b;
          this.synergyFxGfx
            .moveTo(ux + Math.cos(ang) * 26, uy + Math.sin(ang) * 26)
            .lineTo(mx, my)
            .lineTo(tx, ty)
            .stroke({ width: 10 * ua, color: tailCol, alpha: ua * 0.8 });
          this.additiveVfxGfx
            .moveTo(ux + Math.cos(ang) * 26, uy + Math.sin(ang) * 26)
            .lineTo(mx, my)
            .lineTo(tx, ty)
            .stroke({ width: 5 * ua, color: 0xffd36b, alpha: ua * 0.72 })
            .moveTo(ux + Math.cos(ang) * 26, uy + Math.sin(ang) * 26)
            .lineTo(mx, my)
            .lineTo(tx, ty)
            .stroke({ width: 2.2 * ua, color: 0xffffff, alpha: ua * 0.85 });
        }
      }
      for (const m of world.ultMeteors) {
        const mt = 1 - clamp(m.life / m.maxLife, 0, 1);
        const curY = lerp(m.startY, m.y, mt);
        const fade = clamp(m.life / 0.2, 0, 1);
        this.additiveVfxGfx
          .moveTo(m.x, curY - 62)
          .lineTo(m.x - 5, curY - 18)
          .lineTo(m.x + 5, curY - 18)
          .closePath()
          .fill({ color: 0xffd36b, alpha: fade * 0.75 })
          .moveTo(m.x, curY - 52)
          .lineTo(m.x, curY)
          .stroke({ width: 8, color: 0x3df5ff, alpha: fade * 0.82 })
          .circle(m.x, curY, m.radius * 0.56)
          .fill({ color: 0x3df5ff, alpha: fade * 0.8 })
          .circle(m.x, curY, m.radius * 0.34)
          .fill({ color: 0xffffff, alpha: fade * 0.95 })
          .circle(m.x, m.y, m.radius * (0.4 + mt * 0.6))
          .stroke({ width: 2.5, color: 0xffd36b, alpha: fade * 0.82 });
      }
    } else if (world.ultAnimTimer > 0) {
      // Feiyin: 百鬼祓除 (Giant rotating Crimson-Gold/Indigo Yin-Yang Taijitu + Bagua + 8 Light Pillars)
      const ut = 1 - clamp(world.ultAnimTimer / 1.05, 0, 1);
      const ua = clamp(world.ultAnimTimer / 0.45, 0, 1);
      const ux = world.ultOriginX;
      const uy = world.ultOriginY;
      const radius = 155 + Math.sin(Math.min(1, ut * 2.2) * Math.PI * 0.5) * 95;
      const spin = ut * Math.PI * 1.4;

      const yyR = 82;
      const cSpin = Math.cos(spin);
      const sSpin = Math.sin(spin);
      this.synergyFxGfx
        .circle(ux, uy, radius)
        .fill({ color: 0x09061a, alpha: ua * 0.28 })
        .circle(ux, uy, yyR)
        .fill({ color: 0x0f172a, alpha: ua * 0.72 })
        .moveTo(ux + Math.cos(spin) * yyR, uy + Math.sin(spin) * yyR)
        .arc(ux, uy, yyR, spin, spin + Math.PI)
        .fill({ color: 0xb91c1c, alpha: ua * 0.72 })
        .circle(ux + cSpin * (yyR * 0.5), uy + sSpin * (yyR * 0.5), yyR * 0.5)
        .fill({ color: 0xb91c1c, alpha: ua * 0.72 })
        .circle(ux - cSpin * (yyR * 0.5), uy - sSpin * (yyR * 0.5), yyR * 0.5)
        .fill({ color: 0x0f172a, alpha: ua * 0.78 })
        .circle(ux + cSpin * (yyR * 0.5), uy + sSpin * (yyR * 0.5), 11)
        .fill({ color: 0x3df5ff, alpha: ua * 0.95 })
        .circle(ux - cSpin * (yyR * 0.5), uy - sSpin * (yyR * 0.5), 11)
        .fill({ color: 0xffd36b, alpha: ua * 0.95 })
        .circle(ux, uy, yyR)
        .stroke({ width: 3.5, color: 0xffd36b, alpha: ua * 0.9 });

      this.additiveVfxGfx
        .circle(ux, uy, radius)
        .stroke({ width: 4.5, color: 0xffd36b, alpha: ua * 0.85 })
        .circle(ux, uy, radius * 0.86)
        .stroke({ width: 2.5, color: 0x3df5ff, alpha: ua * 0.75 });
      for (let k = 0; k < 8; k++) {
        const a0 = spin + (k / 8) * Math.PI * 2;
        const a1 = spin + ((k + 1) / 8) * Math.PI * 2;
        this.additiveVfxGfx
          .moveTo(ux + Math.cos(a0) * radius * 0.93, uy + Math.sin(a0) * radius * 0.93)
          .lineTo(ux + Math.cos(a1) * radius * 0.93, uy + Math.sin(a1) * radius * 0.93)
          .stroke({ width: 2.5, color: 0xffd36b, alpha: ua * 0.75 });
      }

      const pillarCount = 8;
      const pillarH = 115 + 32 * Math.sin(Math.min(1, ut * 2.5) * Math.PI * 0.5);
      for (let p = 0; p < pillarCount; p++) {
        const ang = spin * 0.35 + (p / pillarCount) * Math.PI * 2;
        const px = ux + Math.cos(ang) * radius * 0.92;
        const py = uy + Math.sin(ang) * radius * 0.66;
        const col = p % 2 === 0 ? 0xffd36b : 0x3df5ff;
        this.additiveVfxGfx
          .ellipse(px, py, 16, 7)
          .fill({ color: col, alpha: ua * 0.38 })
          .stroke({ width: 2, color: 0xffffff, alpha: ua * 0.72 })
          .moveTo(px, py)
          .lineTo(px, py - pillarH)
          .stroke({ width: 14 * ua, color: col, alpha: ua * 0.28 })
          .moveTo(px, py)
          .lineTo(px, py - pillarH)
          .stroke({ width: 4 * ua, color: 0xffffff, alpha: ua * 0.68 });
      }

      const shockR = radius * (0.45 + ut * 1.15);
      this.additiveVfxGfx
        .circle(ux, uy, shockR)
        .stroke({ width: 4.5 * ua, color: 0x3df5ff, alpha: ua * 0.72 })
        .circle(ux, uy, shockR * 0.94)
        .stroke({ width: 2.2 * ua, color: 0xffd36b, alpha: ua * 0.8 });
    }

    // Friendly cyan-gold Aoko burn zones (clearly distinct from Boss crimson fire rings)
    for (const fz of world.heroBurnZones) {
      const fRatio = clamp(fz.life / fz.maxLife, 0, 1);
      const pulse = 0.85 + 0.15 * Math.sin(world.elapsedSec * 12 + fz.x);
      this.synergyFxGfx
        .circle(fz.x, fz.y, fz.radius)
        .fill({ color: 0x3df5ff, alpha: 0.14 * fRatio })
        .stroke({ width: 3, color: 0x3df5ff, alpha: 0.8 * fRatio * pulse });
      this.additiveVfxGfx
        .circle(fz.x, fz.y, fz.radius * 0.76)
        .stroke({ width: 2, color: 0xffd36b, alpha: 0.7 * fRatio * pulse });
    }

    // Wind-Thunder Vortex pulse
    if (world.vortexPulseTimer > 0) {
      const vt = 1 - world.vortexPulseTimer / 0.55;
      const vr = 340 * (1 - vt * 0.72);
      this.synergyFxGfx
        .circle(hx, hy + 18, vr)
        .stroke({ width: 4, color: 0x3df5ff, alpha: (1 - vt) * 0.8 })
        .circle(hx, hy + 18, vr * 0.65)
        .stroke({ width: 2.5, color: 0xc084fc, alpha: (1 - vt) * 0.65 });
    }

    // Hero-Exclusive Synergy Purge / Recall / Detonation Rings
    for (const pr of world.purgeRings) {
      const pt = 1 - clamp(pr.life / pr.maxLife, 0, 1);
      const pa = 1 - pt;
      const rCur = pr.radius * (0.42 + pt * 0.62);
      this.synergyFxGfx
        .circle(pr.x, pr.y, rCur)
        .fill({ color: pr.color, alpha: 0.14 * pa })
        .stroke({ width: 4, color: pr.color, alpha: 0.9 * pa });
      this.additiveVfxGfx
        .circle(pr.x, pr.y, rCur * 0.86)
        .stroke({ width: 2.5, color: 0xffffff, alpha: 0.82 * pa });
    }

    // P0-4 Finale Encirclement Rings & Glowing Cyan-Gold Breach Gate + Outward Chevrons
    for (const ring of world.encirclementRings) {
      const fade = clamp(ring.life / 1.5, 0, 1) * (ring.rewardClaimed ? 0.35 : 1);
      const pulse = 0.8 + Math.sin(world.elapsedSec * 10) * 0.2;
      const gStart = ring.gapAngle - ring.gapHalfRad;
      const gEnd = ring.gapAngle + ring.gapHalfRad;
      const cStart = gEnd;
      const cEnd = gStart + Math.PI * 2;
      // Subtle crimson danger arc on enclosed side
      this.slamTelegraphGfx
        .moveTo(ring.x + Math.cos(cStart) * ring.radius, ring.y + Math.sin(cStart) * ring.radius)
        .arc(ring.x, ring.y, ring.radius, cStart, cEnd)
        .stroke({ width: 3.5, color: 0xff3d6e, alpha: 0.48 * fade });
      // Bright cyan-gold Breach Gate arc
      this.synergyFxGfx
        .moveTo(ring.x + Math.cos(gStart) * ring.radius, ring.y + Math.sin(gStart) * ring.radius)
        .arc(ring.x, ring.y, ring.radius, gStart, gEnd)
        .stroke({ width: 9, color: 0x3df5ff, alpha: 0.88 * fade * pulse })
        .moveTo(ring.x + Math.cos(gStart) * (ring.radius - 8), ring.y + Math.sin(gStart) * (ring.radius - 8))
        .arc(ring.x, ring.y, ring.radius - 8, gStart, gEnd)
        .stroke({ width: 3, color: 0xffd36b, alpha: 0.92 * fade });
      // Outward chevron arrows pointing through Breach Gate
      const ux = Math.cos(ring.gapAngle);
      const uy = Math.sin(ring.gapAngle);
      const px = -uy;
      const py = ux;
      for (let c = 0; c < 3; c++) {
        const cr = ring.radius - 36 + c * 28 + ((world.elapsedSec * 65) % 24);
        const cx = ring.x + ux * cr;
        const cy = ring.y + uy * cr;
        this.additiveVfxGfx
          .moveTo(cx - ux * 14 + px * 16, cy - uy * 14 + py * 16)
          .lineTo(cx + ux * 10, cy + uy * 10)
          .lineTo(cx - ux * 14 - px * 16, cy - uy * 14 - py * 16)
          .stroke({ width: 4, color: c === 1 ? 0xffd36b : 0x3df5ff, alpha: 0.95 * fade });
      }
    }

    // Killer Spotlight Reticle on Game Over defeat
    if (world.phase === 'gameover' && !world.victory && world.deathRecap) {
      const kx = world.deathRecap.killerX;
      const ky = world.deathRecap.killerY - 12;
      const pulse = 1 + Math.sin(world.elapsedSec * 8) * 0.1;
      const kr = 38 * pulse;
      this.synergyFxGfx
        .circle(kx, ky, kr)
        .stroke({ width: 4, color: 0xff2e55, alpha: 0.92 })
        .circle(kx, ky, kr * 0.72)
        .stroke({ width: 2.5, color: 0xffd36b, alpha: 0.95 })
        .moveTo(kx - kr - 10, ky)
        .lineTo(kx - kr + 8, ky)
        .moveTo(kx + kr - 8, ky)
        .lineTo(kx + kr + 10, ky)
        .moveTo(kx, ky - kr - 10)
        .lineTo(kx, ky - kr + 8)
        .moveTo(kx, ky + kr - 8)
        .lineTo(kx, ky + kr + 10)
        .stroke({ width: 3, color: 0xffd36b, alpha: 0.95 });
    }
    // Afterimage Volley clones (pooled sprites of active hero's idle_0 tinted cyan)
    const cloneTex = this.textures[`${world.heroDef.spritePrefix}_idle_0`];
    let cloneIdx = 0;
    for (const cl of world.afterimageClones) {
      if (cloneIdx >= this.afterimageSprites.length || !cloneTex) break;
      const ca = clamp(cl.life / cl.maxLife, 0, 1);
      const sp = this.afterimageSprites[cloneIdx++]!;
      sp.visible = true;
      sp.texture = cloneTex;
      sp.anchor.set(cloneTex.defaultAnchor?.x ?? 0.5, cloneTex.defaultAnchor?.y ?? 0.96);
      sp.position.set(cl.x, cl.y);
      sp.scale.set(cl.facing * 0.38, 0.38);
      sp.tint = world.heroDef.palette.accent;
      sp.alpha = ca * 0.78;
      this.synergyFxGfx
        .ellipse(cl.x, cl.y + 2, 22, 8)
        .fill({ color: 0x3df5ff, alpha: ca * 0.42 })
        .circle(cl.x, cl.y - 44, 34)
        .stroke({ width: 2.4, color: 0x3df5ff, alpha: ca * 0.75 });
    }
    for (let i = cloneIdx; i < this.afterimageSprites.length; i++) {
      const sp = this.afterimageSprites[i]!;
      if (!sp.visible) break;
      sp.visible = false;
    }

    // Perfect Dodge cyan-gold spacetime ripple + Feiyin burst halo
    if (world.bulletTimeRemaining > 0) {
      const progress = clamp(1 - world.bulletTimeRemaining / 0.6, 0, 1);
      const fade = clamp(world.bulletTimeRemaining / 0.35, 0, 1);
      const ox = world.perfectDodgeOriginX;
      const oy = world.perfectDodgeOriginY - 20;
      const r1 = 26 + progress * 195;
      const r2 = 14 + progress * 125;
      this.synergyFxGfx
        .circle(ox, oy, r1)
        .stroke({ width: 5, color: 0x3df5ff, alpha: fade * 0.88 })
        .circle(ox, oy, r1 * 0.92)
        .stroke({ width: 2.5, color: 0xffd36b, alpha: fade * 0.9 })
        .circle(ox, oy, r2)
        .stroke({ width: 3.5, color: 0xffffff, alpha: fade * 0.72 })
        .circle(hx, hy - 14, 46 + Math.sin(progress * 16) * 4)
        .fill({ color: 0x3df5ff, alpha: fade * 0.22 })
        .stroke({ width: 3, color: 0x3df5ff, alpha: fade * 0.95 });
    }
  }

  private renderBreakablesAndPickups(
    world: WorldSimState,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
  ): void {
    const bk = world.breakables;
    let bkVis = 0;
    for (let i = 0; i < bk.activeCount; i++) {
      const id = bk.activeIds[i]!;
      const bx = bk.x[id]!;
      const by = bk.y[id]!;
      if (bx < minX || bx > maxX || by < minY || by > maxY) continue;
      if (bkVis >= this.breakableSprites.length) break;

      const idx = bkVis++;
      const sp = this.breakableSprites[idx]!;
      const sh = this.breakableShadows[idx]!;
      const gl = this.breakableGlows[idx]!;
      const isFlash = bk.flashTimer[id]! > 0;
      const isCrate = bk.kind[id] === 0;
      const damaged = bk.hp[id]! <= 1;

      sh.visible = true;
      sh.position.set(bx, by + 2);
      sh.scale.set(isCrate ? 0.78 : 0.56, isCrate ? 0.55 : 0.44);

      if (isCrate) {
        gl.visible = false;
        sp.texture = isFlash ? this.crateFlashTex : this.crateTex;
        sp.anchor.set(0.5, 0.88);
        sp.position.set(bx, by);
        sp.scale.set(0.62);
        sp.tint = isFlash ? 0xffffff : damaged ? 0xffe0b2 : 0xffffff;
      } else {
        // Hand-drawn small paper lantern gently swaying above its shadow
        const sway = Math.sin(bk.phase[id]!) * 2.0;
        const bob = Math.cos(bk.phase[id]! * 1.4) * 1.5;
        gl.visible = true;
        gl.position.set(bx + sway, by - 18 + bob);
        gl.scale.set(0.62 + Math.sin(bk.phase[id]! * 1.7) * 0.06);
        gl.tint = 0xff8a3d;
        gl.alpha = 0.42;

        sp.texture = isFlash ? this.smallLanternFlashTex : this.smallLanternTex;
        sp.anchor.set(0.5, 0.88);
        sp.position.set(bx + sway, by - 4 + bob);
        sp.scale.set(0.92);
        sp.tint = isFlash ? 0xffffff : damaged ? 0xffb38a : 0xffffff;
      }
      sp.visible = true;
    }
    for (let i = bkVis; i < this.breakableSprites.length; i++) {
      this.breakableSprites[i]!.visible = false;
      this.breakableShadows[i]!.visible = false;
      this.breakableGlows[i]!.visible = false;
    }

    const pk = world.pickups;
    this.pickupPulseGfx.clear();
    const lowHp = world.hero.hp < world.hero.maxHp * 0.3;
    const PICKUP_GLOW_COLORS = [0xff3b5c, 0x3df5ff, 0xff8c24, 0xffd36b, 0xc084fc];
    let pkVis = 0;

    for (let i = 0; i < pk.activeCount; i++) {
      const id = pk.activeIds[i]!;
      const px = pk.x[id]!;
      const py = pk.y[id]!;
      if (px < minX || px > maxX || py < minY || py > maxY) continue;
      if (pkVis >= this.pickupSprites.length) break;

      const idx = pkVis++;
      const kind = clamp(pk.kind[id]!, 0, 4);
      const ph = pk.phase[id]!;
      const bobY = py - 14 + Math.sin(ph) * 4.5;

      const sh = this.pickupShadows[idx]!;
      sh.visible = true;
      sh.position.set(px, py + 3);
      sh.scale.set(0.44 - Math.sin(ph) * 0.04, 0.34);

      const gl = this.pickupGlows[idx]!;
      gl.visible = true;
      gl.position.set(px, bobY);
      const isHeal = kind === 0;
      const pulse = isHeal && lowHp ? 1 + Math.sin(ph * 3.4) * 0.32 : 1 + Math.sin(ph * 1.6) * 0.1;
      gl.tint = PICKUP_GLOW_COLORS[kind]!;
      gl.scale.set((isHeal && lowHp ? 0.62 : 0.42) * pulse);
      gl.alpha = isHeal && lowHp ? 0.68 : 0.4;

      if (isHeal && lowHp) {
        const ringR = 21 * pulse;
        this.pickupPulseGfx
          .circle(px, bobY, ringR)
          .stroke({ width: 2.2, color: 0xff758f, alpha: 0.78 });
      }

      const sp = this.pickupSprites[idx]!;
      sp.visible = true;
      sp.texture = this.pickupTexs[kind]!;
      sp.position.set(px, bobY);
      sp.scale.set(isHeal && lowHp ? 0.72 * (1 + Math.sin(ph * 3.4) * 0.08) : 0.68);
      sp.rotation = kind === 4 ? Math.sin(ph * 0.8) * 0.08 : 0;
    }
    for (let i = pkVis; i < this.pickupSprites.length; i++) {
      this.pickupSprites[i]!.visible = false;
      this.pickupShadows[i]!.visible = false;
      this.pickupGlows[i]!.visible = false;
    }
  }

  private renderBossAndChest(world: WorldSimState, alpha: number): void {
    // Persistent 4-second burning crimson-gold fire rings left by Boss slams
    for (let i = 0; i < world.bossFireZones.length; i++) {
      const fz = world.bossFireZones[i]!;
      const fade = clamp(fz.life / Math.min(0.8, fz.maxLife), 0, 1);
      const pulse = 0.94 + Math.sin(world.elapsedSec * 9 + i * 1.7) * 0.06;
      this.slamTelegraphGfx
        .circle(fz.x, fz.y, fz.radius * pulse)
        .fill({ color: 0xff3d6e, alpha: 0.14 * fade })
        .stroke({ width: 4, color: 0xff6b2b, alpha: 0.78 * fade });
      this.additiveVfxGfx
        .circle(fz.x, fz.y, fz.radius * pulse * 0.88)
        .stroke({ width: 5, color: 0xff8c24, alpha: 0.55 * fade })
        .circle(fz.x, fz.y, fz.radius * pulse * 0.98)
        .stroke({ width: 2.5, color: 0xffd36b, alpha: 0.68 * fade });
    }

    if (world.boss.active && world.boss.aiState === 'slam_windup') {
      const progress = clamp(1 - world.boss.stateTimer / 1.05, 0.1, 1);
      this.slamTelegraphGfx
        .circle(world.boss.slamX, world.boss.slamY, world.boss.slamRadius)
        .fill({ color: 0xff3d6e, alpha: 0.15 })
        .stroke({ width: 3, color: 0xff3d6e, alpha: 0.9 })
        .circle(world.boss.slamX, world.boss.slamY, world.boss.slamRadius * progress)
        .fill({ color: 0xff3d6e, alpha: 0.25 });
    }

    if (world.boss.active) {
      this.bossContainer.visible = true;
      const bx = lerp(world.boss.prevX, world.boss.x, alpha);
      const by = lerp(world.boss.prevY, world.boss.y, alpha);
      const hx = lerp(world.hero.prevX, world.hero.x, alpha);
      const facing = bx <= hx ? 1 : -1;

      this.bossContainer.position.set(bx, by);
      this.bossContainer.zIndex = by;

      const flash = world.boss.flashTimer > 0;
      this.bossSprite.texture = flash ? this.bossFlashTex : this.bossNormalTex;
      this.bossSprite.tint = flash ? 0xffffff : world.boss.phase === 2 ? 0xff5a7a : 0xffffff;

      let bob = Math.sin(world.boss.bobPhase) * 4;
      let rot = Math.sin(world.boss.bobPhase * 0.5) * 0.04;
      const pop = flash ? 1.06 : 1.0;
      let sx = BOSS_SCALE * facing * pop;
      let sy = BOSS_SCALE * pop;

      if (world.bossIntroTimer > 0) {
        const it = clamp(1 - world.bossIntroTimer / 1.5, 0, 1);
        const dropOffset = (1 - Math.min(1, it * 3)) * 90;
        bob -= dropOffset;
        // Darken arena & draw vivid glowing crimson-gold ground fissures beneath Aka-Oni
        this.slamTelegraphGfx
          .rect(bx - 1600, by - 1200, 3200, 2400)
          .fill({ color: 0x05030b, alpha: 0.62 });
        const fissureScale = Math.max(0.55, Math.min(1, it * 2.2));
        for (let c = 0; c < 7; c++) {
          const ang = (c / 7) * Math.PI * 2 + 0.25;
          const r1 = 26;
          const r2 = 220 * fissureScale;
          const mx = bx + Math.cos(ang + 0.16) * (r2 * 0.52);
          const my = by + Math.sin(ang + 0.16) * (r2 * 0.36);
          const ex = bx + Math.cos(ang) * r2;
          const ey = by + Math.sin(ang) * (r2 * 0.72);
          this.slamTelegraphGfx
            .moveTo(bx + Math.cos(ang) * r1, by + Math.sin(ang) * 12)
            .lineTo(mx, my)
            .lineTo(ex, ey)
            .stroke({ width: 9, color: 0xff2e55, alpha: 0.95 })
            .moveTo(bx + Math.cos(ang) * r1, by + Math.sin(ang) * 12)
            .lineTo(mx, my)
            .lineTo(ex, ey)
            .stroke({ width: 3.5, color: 0xffe875, alpha: 0.98 });
        }
        this.slamTelegraphGfx
          .ellipse(bx, by, 175 * fissureScale, 110 * fissureScale)
          .fill({ color: 0xff2e55, alpha: 0.16 })
          .stroke({ width: 4, color: 0xff3d6e, alpha: 0.92 });
      } else if (world.boss.aiState === 'slam_windup') {
        const t = clamp(1 - world.boss.stateTimer / 1.05, 0, 1);
        bob -= t * 22;
        rot = -0.22 * facing * t;
        sx *= 1 - 0.08 * t;
        sy *= 1 + 0.14 * t;
      } else if (world.boss.aiState === 'slam_recover') {
        const t = clamp(world.boss.stateTimer / 0.5, 0, 1);
        rot = 0.24 * facing * t;
        sx *= 1 + 0.16 * t;
        sy *= 1 - 0.16 * t;
      }

      this.bossSprite.position.set(0, bob);
      this.bossSprite.rotation = rot;
      this.bossSprite.scale.set(sx, sy);

      this.bossPhaseAura.clear();
      if (world.boss.phase === 2) {
        this.bossPhaseAura
          .circle(0, -96 + bob, 96)
          .fill({ color: 0xff2e55, alpha: 0.14 })
          .stroke({ width: 4, color: 0xff3d6e, alpha: 0.72 });
      }
      if (world.boss.aiState === 'counter_window') {
        const pulse = 1 + Math.sin(world.boss.stateTimer * 18) * 0.08;
        this.bossPhaseAura
          .circle(0, -96 + bob, 114 * pulse)
          .stroke({ width: 3.5, color: 0x3df5ff, alpha: 0.92 });
      }
    } else {
      this.bossContainer.visible = false;
    }

    if (world.chest.active) {
      this.chestContainer.visible = true;
      const cy = Math.sin(world.chest.bobPhase) * 3;
      this.chestContainer.position.set(world.chest.x, world.chest.y);
      this.chestContainer.zIndex = world.chest.y;
      this.chestSprite.position.set(0, cy);
      this.chestGlow.position.set(0, -24 + cy);
      this.chestGlow.alpha = 0.38 + Math.sin(world.chest.bobPhase * 1.6) * 0.14;
      this.chestGlow.scale.set(0.92 + Math.sin(world.chest.bobPhase * 1.6) * 0.08);
    } else {
      this.chestContainer.visible = false;
    }
  }

  private renderVfx(
    world: WorldSimState,
    alpha: number,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
  ): void {
    if (world.levelUpRingTimer > 0) {
      const progress = 1 - world.levelUpRingTimer / 0.65;
      const hx = lerp(world.hero.prevX, world.hero.x, alpha);
      const hy = lerp(world.hero.prevY, world.hero.y, alpha) - 42;
      this.levelUpRingSprite.visible = true;
      this.levelUpRingSprite.position.set(hx, hy);
      this.levelUpRingSprite.scale.set(0.8 + progress * 3.8);
      this.levelUpRingSprite.alpha = Math.max(0, 1 - progress);
    } else {
      this.levelUpRingSprite.visible = false;
    }

    this.deathWhiteFlashGfx.clear();
    const db = world.deathBursts;
    let burstVis = 0;
    for (let i = 0; i < db.activeCount; i++) {
      const id = db.activeIds[i]!;
      const bx = db.x[id]!;
      const by = db.y[id]!;
      if (bx < minX || bx > maxX || by < minY || by > maxY) continue;
      if (burstVis >= this.burstSprites.length) break;

      const s = this.burstSprites[burstVis++]!;
      const elapsed = db.maxLife[id]! - db.life[id]!;
      const t = elapsed / db.maxLife[id]!;
      const sc = db.scale[id]! || 1;
      s.visible = true;
      s.position.set(bx, by - 16);
      s.tint = db.color[id]!;
      s.scale.set((0.7 + t * 1.8) * sc);
      s.alpha = Math.max(0, 1 - t);

      // 3-frame (~0.055s) crisp white death flash circle
      if (elapsed <= 0.058) {
        const ft = 1 - elapsed / 0.058;
        const flashRad = (26 + (1 - ft) * 16) * sc;
        this.deathWhiteFlashGfx
          .circle(bx, by - 16, flashRad)
          .fill({ color: 0xffffff, alpha: 0.42 + ft * 0.3 })
          .stroke({ width: 3.5, color: 0xffffff, alpha: 0.98 });
      }
    }
    for (let i = burstVis; i < this.burstSprites.length; i++) {
      const s = this.burstSprites[i]!;
      if (!s.visible) break;
      s.visible = false;
    }

    const dn = world.damageNumbers;
    let textVis = 0;
    for (let i = 0; i < dn.activeCount; i++) {
      const id = dn.activeIds[i]!;
      const tx = dn.x[id]!;
      const ty = dn.y[id]!;
      if (tx < minX || tx > maxX || ty < minY || ty > maxY) continue;
      if (textVis >= this.damageTexts.length || textVis >= MAX_DAMAGE_NUMBERS) break;

      const t = this.damageTexts[textVis++]!;
      const isCrit = dn.isCrit[id] === 1;
      const life = dn.life[id]!;
      const lifeRatio = clamp(life / dn.maxLife[id]!, 0, 1);
      const jitterX = isCrit ? Math.sin(life * 58) * 3.5 : 0;

      t.visible = true;
      t.text = isCrit ? `${dn.value[id]!}!` : String(dn.value[id]!);
      t.position.set(tx + jitterX, ty - 26);
      t.scale.set(isCrit ? 1.1 : 0.75); // 2.2x / 1.5x relative to 16px base without upscale blur
      t.tint = isCrit ? 0xffe875 : dn.color[id]!;
      // Hold full opacity for first 70% of life, fade out over final 30%
      t.alpha = lifeRatio >= 0.3 ? 1.0 : lifeRatio / 0.3;
    }
    for (let i = textVis; i < this.damageTexts.length; i++) {
      const t = this.damageTexts[i]!;
      if (!t.visible) break;
      t.visible = false;
    }
  }

  clearAll(): void {
    this.enemyLayer.particleChildren.length = 0;
    this.enemyLayer.update();
    this.shadowLayer.particleChildren.length = 0;
    this.shadowLayer.update();
    this.gemLayer.particleChildren.length = 0;
    this.gemLayer.update();
    this.shardLayer.particleChildren.length = 0;
    this.shardLayer.update();
    this.projectileLayer.particleChildren.length = 0;
    this.projectileLayer.update();

    for (const s of this.breakableSprites) s.visible = false;
    for (const s of this.breakableShadows) s.visible = false;
    for (const s of this.breakableGlows) s.visible = false;
    for (const s of this.pickupSprites) s.visible = false;
    for (const s of this.pickupShadows) s.visible = false;
    for (const s of this.pickupGlows) s.visible = false;
    for (const s of this.afterimageSprites) s.visible = false;
    for (const s of this.nohPhantomSprites) s.visible = false;
    for (const s of this.eliteRingSprites) s.visible = false;
    for (const s of this.burstSprites) s.visible = false;
    for (const t of this.damageTexts) t.visible = false;

    this.levelUpRingSprite.visible = false;
    this.bossContainer.visible = false;
    this.chestContainer.visible = false;
    this.slamTelegraphGfx.clear();
    this.synergyFxGfx.clear();
    this.additiveVfxGfx.clear();
    this.deathWhiteFlashGfx.clear();
    this.pickupPulseGfx.clear();
    this.bossPhaseAura.clear();
  }

  destroy(): void {
    this.shadowLayer.destroy();
    this.shardLayer.destroy();
    this.enemyLayer.destroy();
    this.gemLayer.destroy();
    this.projectileLayer.destroy();
    this.slamTelegraphGfx.destroy();
    this.bossContainer.destroy({ children: true });
    this.chestContainer.destroy({ children: true });
    this.vfxLayer.destroy({ children: true });
    this.textLayer.destroy({ children: true });
  }
}
