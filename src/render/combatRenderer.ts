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
import { computeWeaponStats } from '../data/weapons.ts';
import { clamp, lerp } from '../sim/math.ts';
import {
  MAX_DAMAGE_NUMBERS,
  MAX_DEATH_BURSTS,
  MAX_ENEMIES,
  MAX_GEMS,
  MAX_PROJECTILES,
  PROJ_BLADE,
  PROJ_BOSS_ORB,
  PROJ_TALISMAN,
} from '../sim/pools.ts';
import type { WorldSimState } from '../sim/worldSim.ts';

interface TexturePair {
  normal: Texture;
  flash: Texture;
}

const ENEMY_KEYS = ['enemy_lantern', 'enemy_umbrella', 'enemy_kappa', 'enemy_wisp'] as const;

// Relative to Feiyin (~140px world height), sprites in atlas are 136px tall:
// lantern 0.75x (105px), umbrella 0.80x (112px), kappa 0.75x (105px), wisp 0.60x (84px)
const ENEMY_SCALES = [0.772, 0.824, 0.772, 0.618] as const;
const ENEMY_SHADOW_SCALES = [1.15, 1.15, 1.28, 0.92] as const;
// Boss in atlas is 304px tall -> ~2.0x Feiyin (280-292px) => 0.96
const BOSS_SCALE = 0.96;

export class CombatRenderer {
  readonly shadowLayer: ParticleContainer;
  readonly gemLayer: ParticleContainer;
  readonly enemyLayer: ParticleContainer;
  readonly projectileLayer: ParticleContainer;
  readonly vfxLayer = new Container();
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
  private readonly bossNormalTex: Texture;
  private readonly bossFlashTex: Texture;

  private readonly enemyShadowPool: Particle[] = [];
  private readonly enemyPool: Particle[] = [];
  private readonly gemPool: Particle[] = [];
  private readonly projPool: Particle[] = [];
  private readonly foxfirePool: Particle[] = [];
  private readonly burstSprites: Sprite[] = [];
  private readonly damageTexts: BitmapText[] = [];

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
          fontSize: 16,
          fontWeight: 'bold',
          fill: '#ffffff',
          stroke: { color: '#0b0f1f', width: 3 },
        },
        chars: [['0', '9'], '-+!'],
      });
      CombatRenderer.fontInstalled = true;
    }

    const req = (name: string): Texture => {
      const t = textures[name];
      if (!t) throw new Error(`Missing atlas texture: ${name}`);
      return t;
    };

    this.enemyPairs = ENEMY_KEYS.map((key) => ({
      normal: req(key),
      flash: req(`${key}_flash`),
    }));
    this.talismanTex = req('proj_talisman');
    this.bladeTex = req('proj_blade');
    this.waterOrbTex = req('proj_water_orb');
    this.bossOrbTex = req('proj_boss_orb');
    this.foxfireTex = req('proj_foxfire');
    this.gemTex = req('xp_gem');
    this.burstTex = req('death_burst');
    this.shadowTex = req('soft_shadow');
    this.bossNormalTex = req('boss_oni');
    this.bossFlashTex = req('boss_oni_flash');

    const sharedTex = this.enemyPairs[0]!.normal;

    this.shadowLayer = new ParticleContainer({
      texture: sharedTex,
      dynamicProperties: { position: true, vertex: true, rotation: false, uvs: false, color: false },
    });

    this.gemLayer = new ParticleContainer({
      texture: sharedTex,
      dynamicProperties: { position: true, vertex: true, rotation: false, uvs: false, color: false },
    });

    this.enemyLayer = new ParticleContainer({
      texture: sharedTex,
      dynamicProperties: { position: true, vertex: true, rotation: true, uvs: true, color: false },
    });

    this.projectileLayer = new ParticleContainer({
      texture: sharedTex,
      dynamicProperties: { position: true, vertex: true, rotation: true, uvs: true, color: false },
    });

    for (let i = 0; i < MAX_ENEMIES; i++) {
      this.enemyShadowPool.push(
        new Particle({
          texture: this.shadowTex,
          anchorX: 0.5,
          anchorY: 0.5,
          scaleX: 0.95,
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

    for (let i = 0; i < MAX_DEATH_BURSTS; i++) {
      const s = new Sprite(this.burstTex);
      s.anchor.set(0.5);
      s.visible = false;
      this.vfxLayer.addChild(s);
      this.burstSprites.push(s);
    }

    for (let i = 0; i < 64; i++) {
      const t = new BitmapText({
        text: '0',
        style: { fontFamily: 'DamageFont', fontSize: 16 },
      });
      t.anchor.set(0.5);
      t.visible = false;
      this.vfxLayer.addChild(t);
      this.damageTexts.push(t);
    }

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
    const cullMinX = camX - viewHalfW - 110;
    const cullMaxX = camX + viewHalfW + 110;
    const cullMinY = camY - viewHalfH - 110;
    const cullMaxY = camY + viewHalfH + 110;

    this.renderEnemies(world, alpha, cullMinX, cullMaxX, cullMinY, cullMaxY);
    this.renderGems(world, alpha, cullMinX, cullMaxX, cullMinY, cullMaxY);
    this.renderProjectilesAndFoxfire(world, alpha, cullMinX, cullMaxX, cullMinY, cullMaxY);
    this.renderBossAndChest(world, alpha);
    this.renderVfx(world, cullMinX, cullMaxX, cullMinY, cullMaxY);
  }

  private renderEnemies(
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

    for (let i = 0; i < count; i++) {
      const id = e.activeIds[i]!;
      const rx = lerp(e.prevX[id]!, e.x[id]!, alpha);
      const ry = lerp(e.prevY[id]!, e.y[id]!, alpha);

      if (rx < minX || rx > maxX || ry < minY || ry > maxY) continue;

      const p = this.enemyPool[visCount]!;
      const sh = this.enemyShadowPool[visCount]!;
      visCount++;

      const kindIdx = e.kind[id]!;
      const pair = this.enemyPairs[kindIdx] ?? this.enemyPairs[0]!;
      const isFlash = e.flashTimer[id]! > 0;
      p.texture = isFlash ? pair.flash : pair.normal;

      const baseScale = ENEMY_SCALES[kindIdx] ?? 0.618;
      const flashPop = isFlash ? 1.1 : 1.0;
      const phase = e.phase[id]!;
      let bobY = 0;
      let sx = (rx <= hx ? 1 : -1) * baseScale * flashPop;
      let sy = baseScale * flashPop;
      let rot = 0;

      if (kindIdx === 0) {
        bobY = -Math.abs(Math.sin(phase)) * 5.5;
        rot = Math.sin(phase) * 0.09;
      } else if (kindIdx === 1) {
        const hop = Math.abs(Math.sin(phase * 1.2));
        bobY = -hop * 14;
        const stretch = 1 + hop * 0.16;
        sx *= 1 / stretch;
        sy *= stretch;
      } else if (kindIdx === 2) {
        bobY = -Math.abs(Math.sin(phase)) * 4;
        rot = Math.sin(phase) * 0.11;
      } else {
        bobY = -8 + Math.sin(phase) * 6;
        const pulse = 0.92 + Math.sin(phase * 1.5) * 0.12;
        sx *= pulse;
        sy *= pulse;
      }

      p.x = rx;
      p.y = ry + bobY;
      p.scaleX = sx;
      p.scaleY = sy;
      p.rotation = rot;
      list[visCount - 1] = p;

      sh.x = rx;
      sh.y = ry + 3;
      const shBase = ENEMY_SHADOW_SCALES[kindIdx] ?? 0.95;
      const shScale = 1 - clamp(-bobY / 36, 0, 0.35);
      sh.scaleX = shBase * shScale;
      sh.scaleY = 0.65 * shBase * shScale;
      shadowList[visCount - 1] = sh;
    }

    list.length = visCount;
    shadowList.length = visCount;
    this.enemyLayer.update();
    this.shadowLayer.update();
  }

  private renderGems(
    world: WorldSimState,
    alpha: number,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
  ): void {
    const g = world.gems;
    const list = this.gemLayer.particleChildren;
    let visCount = 0;

    for (let i = 0; i < g.activeCount; i++) {
      const id = g.activeIds[i]!;
      const rx = lerp(g.prevX[id]!, g.x[id]!, alpha);
      const ry = lerp(g.prevY[id]!, g.y[id]!, alpha);
      if (rx < minX || rx > maxX || ry < minY || ry > maxY) continue;

      const p = this.gemPool[visCount++]!;
      p.x = rx;
      p.y = ry + Math.sin(g.phase[id]!) * 2.5;
      const sc = g.value[id]! >= 5 ? 1.15 : 0.92;
      p.scaleX = sc;
      p.scaleY = sc;
      list[visCount - 1] = p;
    }

    list.length = visCount;
    this.gemLayer.update();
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
      pt.texture =
        kind === PROJ_TALISMAN
          ? this.talismanTex
          : kind === PROJ_BLADE
            ? this.bladeTex
            : kind === PROJ_BOSS_ORB
              ? this.bossOrbTex
              : this.waterOrbTex;

      pt.x = rx;
      pt.y = ry;
      pt.rotation = pPool.spin[id]!;
      list[visCount - 1] = pt;
    }

    const foxLv = world.weapons.w_kitsune_ring;
    if (foxLv > 0) {
      const stats = computeWeaponStats('w_kitsune_ring', foxLv, world.passives);
      const hx = lerp(world.hero.prevX, world.hero.x, alpha);
      const hy = lerp(world.hero.prevY, world.hero.y, alpha) - 42;
      const count = Math.min(stats.count, this.foxfirePool.length);

      for (let k = 0; k < count; k++) {
        const ang = world.foxfireAngle + (k / count) * Math.PI * 2;
        const fp = this.foxfirePool[k]!;
        fp.x = hx + Math.cos(ang) * (stats.speedOrRadius * 1.15);
        fp.y = hy + Math.sin(ang) * (stats.speedOrRadius * 1.15);
        fp.rotation = ang;
        list[visCount++] = fp;
      }
    }

    list.length = visCount;
    this.projectileLayer.update();
  }

  private renderBossAndChest(world: WorldSimState, alpha: number): void {
    this.slamTelegraphGfx.clear();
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
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
  ): void {
    const db = world.deathBursts;
    let burstVis = 0;
    for (let i = 0; i < db.activeCount; i++) {
      const id = db.activeIds[i]!;
      const bx = db.x[id]!;
      const by = db.y[id]!;
      if (bx < minX || bx > maxX || by < minY || by > maxY) continue;
      if (burstVis >= this.burstSprites.length) break;

      const s = this.burstSprites[burstVis++]!;
      const t = 1 - db.life[id]! / db.maxLife[id]!;
      s.visible = true;
      s.position.set(bx, by - 16);
      s.tint = db.color[id]!;
      s.scale.set(0.6 + t * 1.5);
      s.alpha = Math.max(0, 1 - t);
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
      t.visible = true;
      t.text = String(dn.value[id]!);
      t.position.set(tx, ty - 22);
      t.tint = dn.color[id]!;
      t.alpha = Math.min(1, (dn.life[id]! / dn.maxLife[id]!) * 1.4);
    }
    for (let i = textVis; i < this.damageTexts.length; i++) {
      const t = this.damageTexts[i]!;
      if (!t.visible) break;
      t.visible = false;
    }
  }

  destroy(): void {
    this.shadowLayer.destroy();
    this.enemyLayer.destroy();
    this.gemLayer.destroy();
    this.projectileLayer.destroy();
    this.slamTelegraphGfx.destroy();
    this.bossContainer.destroy({ children: true });
    this.chestContainer.destroy({ children: true });
    this.vfxLayer.destroy({ children: true });
  }
}
