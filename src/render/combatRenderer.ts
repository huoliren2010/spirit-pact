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
  MAX_DAMAGE_NUMBERS,
  MAX_DEATH_BURSTS,
  MAX_ENEMIES,
  MAX_GEMS,
  MAX_PROJECTILES,
  MAX_SHARDS,
  PROJ_BLADE,
  PROJ_BOSS_ORB,
  PROJ_TALISMAN,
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
  { normal: 'enemy_skeleton', flash: 'enemy_lantern_flash', scale: 0.772, shadow: 1.15 },
  { normal: 'enemy_noh_mask', flash: 'enemy_umbrella_flash', scale: 0.824, shadow: 1.15 },
  { normal: 'enemy_tengu', flash: 'enemy_wisp_flash', scale: 0.618, shadow: 0.92 },
  { normal: 'enemy_faceless', flash: 'enemy_kappa_flash', scale: 0.772, shadow: 1.28 },
] as const;
const BOSS_SCALE = 0.96;

const TALISMAN_LV_TINTS = [0xffffff, 0xffd36b, 0xff7a59, 0x3df5ff, 0xfff3b0] as const;
const BLADE_LV_TINTS = [0xffffff, 0x7dd3fc, 0xa78bfa, 0x3df5ff, 0xffd36b] as const;
const FOX_LV_TINTS = [0xffffff, 0x7dd3fc, 0xffd36b, 0xff7a59, 0xff3d6e] as const;

function packRgbaTint(rgb: number, alpha01: number): number {
  const a = Math.max(0, Math.min(255, Math.round(alpha01 * 255)));
  return (rgb & 0xffffff) | (a << 24);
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
  private readonly bossNormalTex: Texture;
  private readonly bossFlashTex: Texture;

  private readonly enemyShadowPool: Particle[] = [];
  private readonly enemyPool: Particle[] = [];
  private readonly gemPool: Particle[] = [];
  private readonly shardPool: Particle[] = [];
  private readonly projPool: Particle[] = [];
  private readonly foxfirePool: Particle[] = [];
  private readonly eliteRingSprites: Sprite[] = [];
  private readonly burstSprites: Sprite[] = [];
  private readonly damageTexts: BitmapText[] = [];
  private readonly levelUpRingSprite: Sprite;
  private readonly deathWhiteFlashGfx = new Graphics();

  private readonly bossShadow: Sprite;
  private readonly bossSprite: Sprite;
  private readonly bossPhaseAura = new Graphics();
  private readonly chestGfx = new Graphics();

  private static fontInstalled = false;

  constructor(textures: Record<string, Texture>) {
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
    this.bossNormalTex = req('boss_oni');
    this.bossFlashTex = req('boss_oni_flash');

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

    for (let i = 0; i < 12; i++) {
      this.foxfirePool.push(
        new Particle({
          texture: this.foxfireTex,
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

    this.chestContainer.addChild(this.chestGfx);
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
    const list = this.enemyLayer.particleChildren;
    const shadowList = this.shadowLayer.particleChildren;
    let visCount = 0;
    let eliteRingIdx = 0;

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

      const isElite = e.isElite[id] === 1;
      const isMini = e.isMini[id] === 1;
      const sizeMult = def.sizeScale * (isElite ? 1.3 : isMini ? 0.68 : 1.0);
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
      const tintRgb = isFlash ? 0xffffff : 0xffffff;
      p.tint = packRgbaTint(tintRgb, enemyAlpha);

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
        this.slamTelegraphGfx
          .circle(tx, ty, 24)
          .fill({ color: 0xd8b4fe, alpha: 0.18 })
          .stroke({ width: 2, color: 0xd8b4fe, alpha: 0.88 });
      }

      if (kindIdx === 6 && e.aiState[id] === 1) {
        this.slamTelegraphGfx
          .moveTo(rx, ry - 10)
          .lineTo(e.targetX[id]!, e.targetY[id]!)
          .stroke({ width: 3.5, color: 0xfb7185, alpha: 0.72 })
          .circle(e.targetX[id]!, e.targetY[id]!, 14)
          .stroke({ width: 2, color: 0xffd36b, alpha: 0.8 });
      }
    }

    for (let i = eliteRingIdx; i < this.eliteRingSprites.length; i++) {
      const er = this.eliteRingSprites[i]!;
      if (!er.visible) break;
      er.visible = false;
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
      const sc = g.value[id]! >= 20 ? 1.55 : g.value[id]! >= 5 ? 1.18 : 0.92;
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

    for (let i = 0; i < pPool.activeCount; i++) {
      const id = pPool.activeIds[i]!;
      const rx = lerp(pPool.prevX[id]!, pPool.x[id]!, alpha);
      const ry = lerp(pPool.prevY[id]!, pPool.y[id]!, alpha);
      if (rx < minX || rx > maxX || ry < minY || ry > maxY) continue;

      const pt = this.projPool[visCount++]!;
      const kind = pPool.kind[id]!;
      const lv = clamp(pPool.level[id]!, 1, 5);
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
        scale = 1 + (lv - 1) * 0.14 + (lv === 5 ? 0.08 : 0);
        tintRgb = TALISMAN_LV_TINTS[lv - 1] ?? 0xffffff;
      } else if (kind === PROJ_BLADE) {
        scale = 0.95 + (lv - 1) * 0.16 + (lv === 5 ? 0.1 : 0);
        tintRgb = BLADE_LV_TINTS[lv - 1] ?? 0xffffff;
      }

      pt.x = rx;
      pt.y = ry;
      pt.scaleX = scale;
      pt.scaleY = scale;
      pt.tint = packRgbaTint(tintRgb, 1);
      pt.rotation = pPool.spin[id]!;
      list[visCount - 1] = pt;
    }

    const foxLv = world.weapons.w_kitsune_ring;
    if (foxLv > 0) {
      const stats = computeWeaponStats('w_kitsune_ring', foxLv, world.passives);
      const hx = lerp(world.hero.prevX, world.hero.x, alpha);
      const hy = lerp(world.hero.prevY, world.hero.y, alpha) - 42;
      const count = Math.min(stats.count, this.foxfirePool.length);
      const fScale = 0.9 + (foxLv - 1) * 0.15 + (foxLv === 5 ? 0.1 : 0);
      const fTint = packRgbaTint(FOX_LV_TINTS[clamp(foxLv, 1, 5) - 1] ?? 0xffffff, 1);

      for (let k = 0; k < count; k++) {
        const ang = world.foxfireAngle + (k / count) * Math.PI * 2;
        const fp = this.foxfirePool[k]!;
        fp.x = hx + Math.cos(ang) * (stats.speedOrRadius * 1.15);
        fp.y = hy + Math.sin(ang) * (stats.speedOrRadius * 1.15);
        fp.scaleX = fScale;
        fp.scaleY = fScale;
        fp.tint = fTint;
        fp.rotation = ang;
        list[visCount++] = fp;
      }
    }

    list.length = visCount;
    this.projectileLayer.update();
  }

  private renderBossAndChest(world: WorldSimState, alpha: number): void {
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

      let bob = Math.sin(world.boss.bobPhase) * 4;
      let rot = Math.sin(world.boss.bobPhase * 0.5) * 0.04;
      const pop = flash ? 1.06 : 1.0;
      let sx = BOSS_SCALE * facing * pop;
      let sy = BOSS_SCALE * pop;

      if (world.boss.aiState === 'slam_windup') {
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
          .circle(0, -96 + bob, 92)
          .stroke({ width: 3.5, color: 0xffd36b, alpha: 0.56 });
      }
    } else {
      this.bossContainer.visible = false;
    }

    this.chestGfx.clear();
    if (world.chest.active) {
      this.chestContainer.visible = true;
      const cy = Math.sin(world.chest.bobPhase) * 3;
      this.chestContainer.position.set(world.chest.x, world.chest.y);
      this.chestContainer.zIndex = world.chest.y;
      this.chestGfx
        .ellipse(0, 6, 24, 9)
        .fill({ color: 0x050814, alpha: 0.65 })
        .circle(0, -10 + cy, 32)
        .fill({ color: 0xffd36b, alpha: 0.22 })
        .roundRect(-18, -18 + cy, 36, 22, 4)
        .fill({ color: 0x7c2d12 })
        .stroke({ width: 2, color: 0xffd36b })
        .rect(-18, -11 + cy, 36, 5)
        .fill({ color: 0xffd36b })
        .circle(0, -8 + cy, 3.8)
        .fill({ color: 0x3df5ff });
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
