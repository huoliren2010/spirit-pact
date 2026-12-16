import { describe, expect, it } from 'vitest';
import { PENTATONIC_HZ } from '../src/audio/audioEngine.ts';
import { ENEMIES, computeKnockbackImpulse } from '../src/data/enemies.ts';
import { HERO_MIKO } from '../src/data/heroes.ts';
import {
  createDefaultSave,
  getShopItemCost,
  loadSave,
  persistSave,
  purchaseShopUpgrade,
  type StorageLike,
} from '../src/data/save.ts';
import {
  getWavePhaseAt,
  isHordeWaveAt,
  pickWeightedEnemy,
  shouldSpawnElite,
} from '../src/data/waves.ts';
import { computeWeaponStats, type PassiveLevels } from '../src/data/weapons.ts';
import { createBossState, spawnBossState, stepBossState } from '../src/sim/bossSim.ts';
import { FIXED_DT, FixedStepAccumulator } from '../src/sim/fixedLoop.ts';
import {
  canHeroDash,
  createHeroSimState,
  isHeroInvulnerable,
  stepHeroSim,
} from '../src/sim/heroSim.ts';
import { combineInputAxes, normalizeInputVector } from '../src/sim/input.ts';
import { solveTwoBoneIK } from '../src/sim/math.ts';
import { PROJ_ENEMY_WATER } from '../src/sim/pools.ts';
import { pickThreeUpgrades, xpToNextLevel } from '../src/sim/progression.ts';
import { SpatialHash } from '../src/sim/spatialHash.ts';
import {
  createWorldSim,
  hitEnemy,
  recordGemPickup,
  spawnEnemy,
  stepPickupCombo,
  stepWorldSim,
  triggerUltimate,
} from '../src/sim/worldSim.ts';

describe('FixedStepAccumulator', () => {
  it('runs exact 60Hz ticks and exposes interpolation alpha', () => {
    const acc = new FixedStepAccumulator();
    let ticks = 0;

    const r1 = acc.advance(FIXED_DT * 0.5, () => {
      ticks += 1;
    });
    expect(r1.ticks).toBe(0);
    expect(ticks).toBe(0);
    expect(r1.alpha).toBeCloseTo(0.5, 5);

    const r2 = acc.advance(FIXED_DT, () => {
      ticks += 1;
    });
    expect(r2.ticks).toBe(1);
    expect(ticks).toBe(1);
    expect(r2.alpha).toBeCloseTo(0.5, 5);

    const r3 = acc.advance(FIXED_DT * 2, () => {
      ticks += 1;
    });
    expect(r3.ticks).toBe(2);
    expect(ticks).toBe(3);
  });

  it('clamps huge frame delta to maxFrameDt to prevent spiral of death', () => {
    const acc = new FixedStepAccumulator(FIXED_DT, 0.25);
    let ticks = 0;
    const res = acc.advance(5.0, () => {
      ticks += 1;
    });
    expect(res.ticks).toBe(15);
    expect(ticks).toBe(15);
  });
});

describe('Input vector normalization', () => {
  it('normalizes diagonal keyboard inputs to unit length', () => {
    const norm = normalizeInputVector(1, -1);
    expect(norm.magnitude).toBeCloseTo(1, 5);
    expect(norm.x).toBeCloseTo(Math.SQRT1_2, 5);
    expect(norm.y).toBeCloseTo(-Math.SQRT1_2, 5);
  });

  it('preserves sub-unit analog joystick vectors and snaps tiny noise to zero', () => {
    const analog = normalizeInputVector(0.3, 0.4);
    expect(analog.x).toBeCloseTo(0.3, 5);
    expect(analog.y).toBeCloseTo(0.4, 5);
    expect(analog.magnitude).toBeCloseTo(0.5, 5);

    const zero = normalizeInputVector(1e-6, -1e-6);
    expect(zero.x).toBe(0);
    expect(zero.y).toBe(0);
    expect(zero.magnitude).toBe(0);
  });

  it('combines simultaneous keyboard and joystick inputs without exceeding magnitude 1', () => {
    const combined = combineInputAxes({
      up: false,
      down: true,
      left: false,
      right: true,
      joyX: 0.8,
      joyY: 0.6,
      dashPressed: true,
    });
    expect(combined.magnitude).toBeCloseTo(1, 5);
    expect(Math.hypot(combined.moveX, combined.moveY)).toBeCloseTo(1, 5);
    expect(combined.dash).toBe(true);
  });
});

describe('Hero dash cooldown & 0.25s invulnerability frames', () => {
  it('triggers 0.25s invulnerability, afterimages, and enforces cooldown', () => {
    const hero = createHeroSimState(0, 0);
    expect(isHeroInvulnerable(hero)).toBe(false);
    expect(canHeroDash(hero)).toBe(true);

    stepHeroSim(
      hero,
      HERO_MIKO,
      { moveX: 1, moveY: 0, magnitude: 1, dash: true },
      FIXED_DT,
    );

    expect(isHeroInvulnerable(hero)).toBe(true);
    expect(hero.invulnRemaining).toBeCloseTo(0.25, 5);
    expect(hero.dashCooldownRemaining).toBeCloseTo(HERO_MIKO.dashCooldown, 5);
    expect(hero.pendingAfterimages.length).toBeGreaterThanOrEqual(1);
    expect(canHeroDash(hero)).toBe(false);
    expect(hero.x).toBeGreaterThan(0);

    const prevCooldown = hero.dashCooldownRemaining;
    stepHeroSim(
      hero,
      HERO_MIKO,
      { moveX: 1, moveY: 0, magnitude: 1, dash: true },
      FIXED_DT,
    );
    expect(hero.dashCooldownRemaining).toBeLessThan(prevCooldown);

    for (let i = 0; i < 14; i++) {
      stepHeroSim(
        hero,
        HERO_MIKO,
        { moveX: 0, moveY: 0, magnitude: 0, dash: false },
        FIXED_DT,
      );
    }
    expect(hero.invulnRemaining).toBe(0);
    expect(isHeroInvulnerable(hero)).toBe(false);
    expect(canHeroDash(hero)).toBe(false);

    for (let i = 0; i < 60; i++) {
      stepHeroSim(
        hero,
        HERO_MIKO,
        { moveX: 0, moveY: 0, magnitude: 0, dash: false },
        FIXED_DT,
      );
    }
    expect(hero.dashCooldownRemaining).toBe(0);
    expect(canHeroDash(hero)).toBe(true);
  });
});

describe('Two-bone IK solver', () => {
  it('maintains segment lengths when target is within reach', () => {
    const len1 = 7;
    const len2 = 7;
    const ik = solveTwoBoneIK(0, -12, 3, -1, len1, len2, -1);
    const d1 = Math.hypot(ik.joint.x - 0, ik.joint.y - -12);
    const d2 = Math.hypot(ik.end.x - ik.joint.x, ik.end.y - ik.joint.y);
    expect(d1).toBeCloseTo(len1, 4);
    expect(d2).toBeCloseTo(len2, 4);
    expect(ik.end.x).toBeCloseTo(3, 3);
    expect(ik.end.y).toBeCloseTo(-1, 3);
  });
});

describe('SpatialHash queries', () => {
  it('accurately queries entities within radius and finds nearest across cells', () => {
    const coords = [
      { x: 10, y: 10 },
      { x: 75, y: 15 },
      { x: 250, y: 250 },
      { x: -30, y: -20 },
    ];
    const hash = new SpatialHash(64, 32, 256);
    hash.clear();
    coords.forEach((p, idx) => hash.insert(idx, p.x, p.y));

    const out: number[] = [];
    const count = hash.queryRadius(
      0,
      0,
      80,
      (id) => coords[id]!.x,
      (id) => coords[id]!.y,
      out,
    );

    expect(count).toBe(3);
    expect(out.sort()).toEqual([0, 1, 3]);

    const nearest = hash.findNearest(
      240,
      245,
      100,
      (id) => coords[id]!.x,
      (id) => coords[id]!.y,
    );
    expect(nearest).toBe(2);

    const none = hash.findNearest(
      1000,
      1000,
      50,
      (id) => coords[id]!.x,
      (id) => coords[id]!.y,
    );
    expect(none).toBe(-1);
  });
});

describe('Wave curve, XP thresholds, and weapon damage scaling', () => {
  it('escalates spawn density and enemy diversity over elapsed time', () => {
    const early = getWavePhaseAt(5);
    const mid = getWavePhaseAt(25);
    const late = getWavePhaseAt(95);

    expect(early.spawnIntervalSec).toBeGreaterThan(mid.spawnIntervalSec);
    expect(mid.spawnIntervalSec).toBeGreaterThan(late.spawnIntervalSec);
    expect(late.maxActive).toBeGreaterThan(early.maxActive);
    expect(late.hpScale).toBeGreaterThan(early.hpScale);
    expect(late.entries.some((e) => e.kind === 'e_kappa')).toBe(true);

    const picked = pickWeightedEnemy(early, 0.1);
    expect(picked.kind).toBe('e_lantern');
  });

  it('increases XP requirements monotonically and offers 3 distinct upgrades', () => {
    expect(xpToNextLevel(1)).toBe(10);
    expect(xpToNextLevel(2)).toBeGreaterThan(xpToNextLevel(1));
    expect(xpToNextLevel(5)).toBeGreaterThan(xpToNextLevel(4));

    const choices = pickThreeUpgrades(
      { w_talisman: 1, w_blade: 0, w_kitsune_ring: 0 },
      { p_spirit: 0, p_haste: 0, p_magatama: 0, p_bell: 0, p_fan: 0 },
      () => 0.37,
    );
    expect(choices.length).toBe(3);
    const ids = new Set(choices.map((c) => c.id));
    expect(ids.size).toBe(3);
  });

  it('scales weapon damage, cooldown, and projectile count with passives', () => {
    const noPassives: PassiveLevels = {
      p_spirit: 0,
      p_haste: 0,
      p_magatama: 0,
      p_bell: 0,
      p_fan: 0,
    };
    const lv1 = computeWeaponStats('w_talisman', 1, noPassives);
    const lv5 = computeWeaponStats('w_talisman', 5, noPassives);
    expect(lv5.damage).toBeGreaterThan(lv1.damage);
    expect(lv5.count).toBeGreaterThan(lv1.count);
    expect(lv5.cooldown).toBeLessThan(lv1.cooldown);

    const buffedPassives: PassiveLevels = {
      p_spirit: 2,
      p_haste: 0,
      p_magatama: 0,
      p_bell: 2,
      p_fan: 1,
    };
    const buffed = computeWeaponStats('w_talisman', 1, buffedPassives);
    expect(buffed.damage).toBe(Math.round(lv1.damage * 1.36));
    expect(buffed.cooldown).toBeCloseTo(lv1.cooldown * 0.81, 5);
    expect(buffed.count).toBe(lv1.count + 1);
  });
});

describe('Boss Aka-Oni state machine', () => {
  it('executes slam windup -> impact, fan barrage, summon, and transitions to phase 2 below 50% HP', () => {
    const boss = createBossState();
    spawnBossState(boss, 0, 0, 0);
    expect(boss.active).toBe(true);
    expect(boss.phase).toBe(1);

    let slams = 0;
    let fans = 0;
    let summons = 0;
    const cbs = {
      onSlamImpact: () => {
        slams += 1;
      },
      onFireFan: () => {
        fans += 1;
      },
      onSummonMinions: () => {
        summons += 1;
      },
    };

    // Advance enough simulated seconds to cycle through all 3 skills
    for (let i = 0; i < 60 * 10; i++) {
      stepBossState(boss, 50, 20, FIXED_DT, cbs);
      if (i === 200) {
        boss.hp = boss.maxHp * 0.4; // trigger Phase 2
      }
    }

    expect(boss.phase).toBe(2);
    expect(slams).toBeGreaterThanOrEqual(1);
    expect(fans).toBeGreaterThanOrEqual(1);
    expect(summons).toBeGreaterThanOrEqual(1);
  });
});

describe('Perfect Dodge window & bullet time + Ultimate', () => {
  it('triggers 0.6s bullet time (0.25x timeScale) and charges ult when dashing near an enemy projectile', () => {
    const world = createWorldSim(HERO_MIKO, 0);
    const pid = world.projectiles.alloc();
    expect(pid).not.toBe(-1);
    world.projectiles.kind[pid] = PROJ_ENEMY_WATER;
    // Place enemy bullet right inside hero radius + 12px detection buffer
    world.projectiles.x[pid] = world.hero.x + world.hero.radius + 8;
    world.projectiles.y[pid] = world.hero.y - 14;
    world.projectiles.prevX[pid] = world.projectiles.x[pid]!;
    world.projectiles.prevY[pid] = world.projectiles.y[pid]!;
    world.projectiles.vx[pid] = -10;
    world.projectiles.vy[pid] = 0;
    world.projectiles.radius[pid] = 6;
    world.projectiles.damage[pid] = 10;
    world.projectiles.life[pid] = 2;
    world.projectiles.maxLife[pid] = 2;

    // Trigger dash
    stepWorldSim(world, { moveX: 1, moveY: 0, magnitude: 1, dash: true, ult: false }, FIXED_DT);

    expect(world.events.perfectDodge).toBe(true);
    expect(world.perfectDodgeCount).toBe(1);
    expect(world.bulletTimeRemaining).toBeCloseTo(0.6, 4);
    expect(world.timeScale).toBeCloseTo(0.25, 4);
    expect(world.ultCharge).toBe(40);

    // Charge ult to 100 and trigger Q
    world.ultCharge = 100;
    const firedUlt = triggerUltimate(world);
    expect(firedUlt).toBe(true);
    expect(world.ultCharge).toBe(0);
    expect(world.events.ultimate).toBe(true);
  });
});

describe('Save persistence & Shrine Shop purchase', () => {
  it('persists save data and deducts stardust correctly when buying upgrades', () => {
    const backing = new Map<string, string>();
    const mockStorage: StorageLike = {
      getItem: (k) => backing.get(k) ?? null,
      setItem: (k, v) => {
        backing.set(k, v);
      },
    };

    const initial = loadSave(mockStorage);
    expect(initial.stardust).toBe(0);
    expect(initial.language).toBe('zh');

    const funded = { ...createDefaultSave(), stardust: 50, language: 'en' as const };
    persistSave(funded, mockStorage);

    const reloaded = loadSave(mockStorage);
    expect(reloaded.stardust).toBe(50);
    expect(reloaded.language).toBe('en');

    const costHp = getShopItemCost('hp', 0);
    const bought = purchaseShopUpgrade(reloaded, 'hp');
    expect(bought.ok).toBe(true);
    expect(bought.save.shopLevels.hp).toBe(1);
    expect(bought.save.stardust).toBe(50 - costHp);

    // Fails when stardust is insufficient for revive (60)
    const tooExpensive = purchaseShopUpgrade(bought.save, 'revive');
    expect(tooExpensive.ok).toBe(false);
    expect(tooExpensive.save.shopLevels.revive).toBe(0);
  });
});

describe('M7 Juice & Enemy Diversity', () => {
  it('computes knockback scaled by enemy weight and elite flag', () => {
    const light = computeKnockbackImpulse(200, ENEMIES.e_wisp, false);
    const normal = computeKnockbackImpulse(200, ENEMIES.e_lantern, false);
    const heavy = computeKnockbackImpulse(200, ENEMIES.e_skeleton, false);
    const eliteHeavy = computeKnockbackImpulse(200, ENEMIES.e_skeleton, true);

    expect(light).toBeGreaterThan(normal);
    expect(normal).toBeGreaterThan(heavy * 3);
    expect(eliteHeavy).toBeCloseTo(heavy * 0.5, 5);
  });

  it('steps pentatonic pickup combo up to max and resets after 0.6s inactivity', () => {
    const world = createWorldSim(HERO_MIKO, 0);

    expect(recordGemPickup(world)).toBe(0);
    expect(PENTATONIC_HZ[world.pickupCombo]).toBeCloseTo(523.25, 2);

    stepPickupCombo(world, 0.2);
    expect(recordGemPickup(world)).toBe(1);
    expect(PENTATONIC_HZ[world.pickupCombo]).toBeCloseTo(587.33, 2);

    stepPickupCombo(world, 0.25);
    expect(recordGemPickup(world)).toBe(2);
    expect(recordGemPickup(world)).toBe(3);
    expect(world.maxPickupCombo).toBe(3);

    // Wait 0.65s -> combo resets
    stepPickupCombo(world, 0.65);
    expect(world.pickupComboActive).toBe(false);
    expect(world.pickupCombo).toBe(0);
    expect(recordGemPickup(world)).toBe(0);
  });

  it('introduces new enemies across wave phases and triggers horde windows at 2:30 & 7:00', () => {
    expect(getWavePhaseAt(50).introduceKind).toBe('e_skeleton');
    expect(getWavePhaseAt(115).introduceKind).toBe('e_noh_mask');
    expect(getWavePhaseAt(185).introduceKind).toBe('e_tengu');
    expect(getWavePhaseAt(250).introduceKind).toBe('e_faceless');

    expect(isHordeWaveAt(149)).toBe(false);
    expect(isHordeWaveAt(150)).toBe(true);
    expect(isHordeWaveAt(169.9)).toBe(true);
    expect(isHordeWaveAt(170)).toBe(false);

    expect(isHordeWaveAt(420)).toBe(true);
    expect(isHordeWaveAt(439)).toBe(true);
    expect(isHordeWaveAt(440)).toBe(false);
  });

  it('enforces elite spawn probability starting at 1:30 (90s)', () => {
    expect(shouldSpawnElite(30, 0.01)).toBe(false);
    expect(shouldSpawnElite(89.9, 0.0)).toBe(false);
    expect(shouldSpawnElite(90, 0.02)).toBe(true);
    expect(shouldSpawnElite(120, 0.5)).toBe(false);
  });

  it('splits Noppera-bo (e_faceless) into 2 mini clones on death without infinite recursion', () => {
    const world = createWorldSim(HERO_MIKO, 0);
    const eid = spawnEnemy(world, 'e_faceless', 120, 40, 1);
    expect(eid).not.toBe(-1);
    expect(world.enemies.activeCount).toBe(1);

    const killed = hitEnemy(world, eid, 999, 1, 0, 100, 0xffffff, false);
    expect(killed).toBe(true);
    expect(world.enemies.activeCount).toBe(2);

    const m0 = world.enemies.activeIds[0]!;
    const m1 = world.enemies.activeIds[1]!;
    expect(world.enemies.isMini[m0]).toBe(1);
    expect(world.enemies.isMini[m1]).toBe(1);

    // Killing a mini clone should NOT split again
    hitEnemy(world, m0, 999, 1, 0, 100, 0xffffff, false);
    expect(world.enemies.activeCount).toBe(1);
  });
});
