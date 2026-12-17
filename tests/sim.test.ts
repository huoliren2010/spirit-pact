import { describe, expect, it } from 'vitest';
import { AudioEngine, BGM_LOOP_STEPS, MAX_ACTIVE_VOICES, PENTATONIC_HZ } from '../src/audio/audioEngine.ts';
import { ENEMIES, computeKnockbackImpulse } from '../src/data/enemies.ts';
import { HEROES, HERO_KITSUNE, HERO_MIKO, HERO_RONIN } from '../src/data/heroes.ts';
import { getPropAtCell, queryObstaclesAround } from '../src/data/obstacles.ts';
import {
  computeStardustEarned,
  createDefaultSave,
  getDifficultyConfig,
  getShopItemCost,
  loadSave,
  persistSave,
  purchaseShopUpgrade,
  type StorageLike,
} from '../src/data/save.ts';
import {
  WAVE_PHASES,
  getWavePhaseAt,
  isHordeWaveAt,
  pickWeightedEnemy,
  shouldSpawnElite,
} from '../src/data/waves.ts';
import {
  PASSIVES,
  PASSIVE_BELL_CD_PCT,
  PASSIVE_HASTE_SPD_PCT,
  PASSIVE_MAGATAMA_RADIUS_PCT,
  PASSIVE_SPIRIT_DMG_PCT,
  canEvolveWeapon,
  computeWeaponStats,
  evaluateActiveSynergies,
  getEvolvableWeapons,
  type PassiveLevels,
} from '../src/data/weapons.ts';
import { createBossState, spawnBossState, stepBossState } from '../src/sim/bossSim.ts';
import { FIXED_DT, FixedStepAccumulator } from '../src/sim/fixedLoop.ts';
import {
  canHeroDash,
  computeStepStrideForSpeed,
  createHeroSimState,
  isHeroInvulnerable,
  stepHeroSim,
} from '../src/sim/heroSim.ts';
import { combineInputAxes, normalizeInputVector } from '../src/sim/input.ts';
import { solveTwoBoneIK } from '../src/sim/math.ts';
import { PROJ_ENEMY_WATER, ProjectilePool } from '../src/sim/pools.ts';
import { pickThreeUpgrades, xpToNextLevel } from '../src/sim/progression.ts';
import { SpatialHash } from '../src/sim/spatialHash.ts';
import {
  BREAKABLE_DROP_CHANCE,
  BREAKABLE_MAX_ACTIVE,
  BREAKABLE_SPAWN_INTERVAL_SEC,
  ELITE_CHEST_CHARM_CHANCE,
  ELITE_CHEST_COOLDOWN_SEC,
  ELITE_CHEST_DROP_CHANCE,
  ELITE_HEAL_DROP_CHANCE,
  NORMAL_ENEMY_HEAL_DROP_CHANCE,
  rollBreakableDrop,
  rollNormalEnemyHealDrop,
} from '../src/data/pickups.ts';
import {
  applyPickupEffect,
  claimChestReward,
  createWorldSim,
  damageHero,
  hitBreakable,
  hitEnemy,
  recordGemPickup,
  refreshActiveSynergies,
  resetWorldSim,
  rollPendingChestReward,
  selectUpgradeChoice,
  spawnBreakable,
  spawnEnemy,
  stepPickupCombo,
  stepWorldSim,
  switchPendingEvolutionWeapon,
  triggerPerfectDodge,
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
    expect(buffed.cooldown).toBeCloseTo(lv1.cooldown * 0.8, 5);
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
    expect(world.ultCharge).toBe(52); // Feiyin trait: 40 * (1 + 0.30)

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

  it('introduces new enemies strictly matching first appearance and triggers horde windows at 2:30, 7:00 & 8:00', () => {
    expect(getWavePhaseAt(35).introduceKind).toBe('e_umbrella');
    expect(getWavePhaseAt(60).introduceKind).toBe('e_kappa');
    expect(getWavePhaseAt(95).introduceKind).toBe('e_skeleton');
    expect(getWavePhaseAt(150).introduceKind).toBe('e_noh_mask');
    expect(getWavePhaseAt(200).introduceKind).toBe('e_tengu');
    expect(getWavePhaseAt(260).introduceKind).toBe('e_faceless');

    // Verify every introduceKind appears for the VERY FIRST time in that exact phase
    const seen = new Set<string>();
    for (const phase of WAVE_PHASES) {
      if (phase.introduceKind) {
        expect(seen.has(phase.introduceKind)).toBe(false);
        expect(phase.entries.some((e) => e.kind === phase.introduceKind)).toBe(true);
      }
      for (const e of phase.entries) seen.add(e.kind);
    }

    expect(isHordeWaveAt(149)).toBe(false);
    expect(isHordeWaveAt(150)).toBe(true);
    expect(isHordeWaveAt(169.9)).toBe(true);
    expect(isHordeWaveAt(170)).toBe(false);

    expect(isHordeWaveAt(420)).toBe(true);
    expect(isHordeWaveAt(439)).toBe(true);
    expect(isHordeWaveAt(440)).toBe(false);
    expect(isHordeWaveAt(495)).toBe(true);
  });

  it('enforces elite spawn probability starting at 1:00 (60s)', () => {
    expect(shouldSpawnElite(30, 0.01)).toBe(false);
    expect(shouldSpawnElite(59.9, 0.0)).toBe(false);
    expect(shouldSpawnElite(60, 0.02)).toBe(true);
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

describe('M8 Hero Motion: Smooth Accel/Decel, 180-turn Brake & Zero Foot Slip', () => {
  it('accelerates smoothly in ~0.12s, decelerates in ~0.10s, and brakes before 180-deg turn', () => {
    const hero = createHeroSimState(0, 0);

    // 7 frames (~0.117s) acceleration -> reaches >= 94% max speed smoothly
    for (let i = 0; i < 7; i++) {
      stepHeroSim(hero, HERO_MIKO, { moveX: 1, moveY: 0, magnitude: 1, dash: false, ult: false }, FIXED_DT);
    }
    expect(hero.speed).toBeGreaterThanOrEqual(HERO_MIKO.moveSpeed * 0.94);

    // Sharp 180-deg reversal triggers turn_brake squash and decelerates toward 0 first
    const speedBeforeTurn = hero.vx;
    stepHeroSim(hero, HERO_MIKO, { moveX: -1, moveY: 0, magnitude: 1, dash: false, ult: false }, FIXED_DT);
    expect(hero.isBrakingTurn).toBe(true);
    expect(hero.lastSquashEvent).toBe('turn_brake');
    expect(hero.vx).toBeLessThan(speedBeforeTurn * 0.65);
    expect(hero.vx).toBeGreaterThan(0); // brakes before reversing

    // Release input -> decelerates in ~0.10s (6-8 ticks)
    for (let i = 0; i < 8; i++) {
      stepHeroSim(hero, HERO_MIKO, { moveX: 0, moveY: 0, magnitude: 0, dash: false, ult: false }, FIXED_DT);
    }
    expect(hero.speed).toBeLessThan(20);
  });

  it('scales step stride with speed and locks planted stance foot in world space (< 1.5px slip)', () => {
    const hero = createHeroSimState(0, 0);
    expect(computeStepStrideForSpeed(10)).toBe(0);
    expect(computeStepStrideForSpeed(245)).toBeGreaterThan(computeStepStrideForSpeed(120));

    let maxPlantedDrift = 0;
    let plantedTicks = 0;
    for (let i = 0; i < 45; i++) {
      stepHeroSim(hero, HERO_MIKO, { moveX: 1, moveY: 0.2, magnitude: 1, dash: false, ult: false }, FIXED_DT);
      if (i > 8 && hero.speed > 120) {
        if (hero.feet.front.wasPlanted && hero.feet.front.planted) {
          plantedTicks++;
          const d = Math.hypot(
            hero.feet.front.worldX - hero.feet.front.prevWorldX,
            hero.feet.front.worldY - hero.feet.front.prevWorldY,
          );
          if (d > maxPlantedDrift) maxPlantedDrift = d;
        }
        if (hero.feet.back.wasPlanted && hero.feet.back.planted) {
          plantedTicks++;
          const d = Math.hypot(
            hero.feet.back.worldX - hero.feet.back.prevWorldX,
            hero.feet.back.worldY - hero.feet.back.prevWorldY,
          );
          if (d > maxPlantedDrift) maxPlantedDrift = d;
        }
      }
    }

    expect(plantedTicks).toBeGreaterThan(20);
    expect(maxPlantedDrift).toBeLessThan(1.5);
  });
});

describe('M8/M10 Part 2: Crimson Pill, Breakables, Pickup Effects & Reduced Drop Rates', () => {
  it('verifies 0.4% normal heal drop, 28% elite heal drop, 100% Wisp King drop, and 38/32/18/12 breakable drop table', () => {
    expect(NORMAL_ENEMY_HEAL_DROP_CHANCE).toBeCloseTo(0.004, 5);
    expect(rollNormalEnemyHealDrop(0.003)).toBe(true);
    expect(rollNormalEnemyHealDrop(0.005)).toBe(false);

    expect(rollBreakableDrop(0.2)).toBe('heal_pill');
    expect(rollBreakableDrop(0.5)).toBe('stardust_coin');
    expect(rollBreakableDrop(0.78)).toBe('magnet');
    expect(rollBreakableDrop(0.95)).toBe('talisman_bomb');

    // Wisp King (isCharmDropper) always drops evolve_charm + heal_pill
    const world = createWorldSim(HERO_MIKO, { seed: 777 });
    world.pickups.reset();
    const wispKingId = spawnEnemy(world, 'e_tengu', 90, 0, 1, {
      isElite: true,
      isCharmDropper: true,
    });
    hitEnemy(world, wispKingId, 9999, 1, 0, 100, 0xffffff, false);
    expect(world.pickups.activeCount).toBe(2);
  });

  it('shatters breakables after 2 hits, magnetizes all gems, heals 20% on pill, and does not heal on level up', () => {
    const world = createWorldSim(HERO_MIKO, { seed: 101 });
    world.breakables.reset();
    world.pickups.reset();

    const bid = spawnBreakable(world, 'small_lantern', 120, 0);
    expect(hitBreakable(world, bid, 1)).toBe(false);
    expect(world.breakables.activeCount).toBe(1);
    expect(hitBreakable(world, bid, 1)).toBe(true);
    expect(world.breakables.activeCount).toBe(0);
    expect(world.pickups.activeCount).toBeLessThanOrEqual(1);

    // Low HP + Crimson Pill heals 20%
    world.hero.hp = 20;
    applyPickupEffect(world, 'heal_pill');
    expect(world.hero.hp).toBe(20 + Math.round(world.hero.maxHp * 0.2));

    // Level-up does NOT heal
    const hpBeforeLevelUp = world.hero.hp;
    const gid = world.gems.alloc();
    world.gems.x[gid] = world.hero.x;
    world.gems.y[gid] = world.hero.y;
    world.gems.prevX[gid] = world.hero.x;
    world.gems.prevY[gid] = world.hero.y;
    world.gems.value[gid] = 999;
    world.gems.magnetized[gid] = 0;

    // Also add a distant gem to verify magnet pulls all gems
    const farGid = world.gems.alloc();
    world.gems.x[farGid] = 600;
    world.gems.y[farGid] = -400;
    world.gems.prevX[farGid] = 600;
    world.gems.prevY[farGid] = -400;
    world.gems.value[farGid] = 2;
    world.gems.magnetized[farGid] = 0;

    stepWorldSim(world, { moveX: 0, moveY: 0, magnitude: 0, dash: false, ult: false }, FIXED_DT);
    expect(world.phase).toBe('levelup');
    expect(world.hero.hp).toBe(hpBeforeLevelUp);
    selectUpgradeChoice(world, 0);
    expect(world.hero.hp).toBe(hpBeforeLevelUp);

    applyPickupEffect(world, 'magnet');
    expect(world.gems.magnetized[farGid]).toBe(1);

    // Chest heals 20% via Crimson Pill
    world.hero.hp = 40;
    world.phase = 'chest';
    claimChestReward(world);
    expect(world.hero.hp).toBe(40 + Math.round(world.hero.maxHp * 0.2));
  });
});

describe('M8 Part 3: 6 Weapon Evolutions, 3 Synergies & Gold Card Metadata', () => {
  it('requires Lv5 + evolve charm to offer A/B evolutions and marks synergy cards with goldBorder/badges', () => {
    const weapons = { w_talisman: 4, w_blade: 0, w_kitsune_ring: 0 };
    const passives = { p_spirit: 1, p_haste: 0, p_magatama: 0, p_bell: 0, p_fan: 0 };
    const evos = { w_talisman: null, w_blade: null, w_kitsune_ring: null };

    // Lv4 + charm -> cannot evolve yet
    expect(canEvolveWeapon('w_talisman', weapons, evos, 1)).toBe(false);

    // Lv5 + 0 charms -> cannot evolve yet
    weapons.w_talisman = 5;
    expect(canEvolveWeapon('w_talisman', weapons, evos, 0)).toBe(false);

    // Lv5 + 1 charm -> offers both A/B evolution cards with goldBorder
    expect(canEvolveWeapon('w_talisman', weapons, evos, 1)).toBe(true);
    const evoCards = pickThreeUpgrades(weapons, passives, () => 0.4, evos, 1, 'zh');
    expect(evoCards[0]?.kind).toBe('evolution');
    expect(evoCards[0]?.id).toBe('evo_talisman_rain');
    expect(evoCards[1]?.id).toBe('evo_talisman_pierce');
    expect(evoCards[0]?.goldBorder).toBe(true);
    expect(evoCards[0]?.linkBadge).toContain('选后解锁');

    // Without evo, p_haste card unlocks syn_afterimage_volley since p_spirit is owned
    const synCards = pickThreeUpgrades(
      { w_talisman: 1, w_blade: 0, w_kitsune_ring: 0 },
      passives,
      () => 0.4,
      evos,
      0,
      'zh',
    );
    const hasteOpt = synCards.find((c) => c.id === 'p_haste');
    if (hasteOpt) {
      expect(hasteOpt.goldBorder).toBe(true);
      expect(hasteOpt.linkBadge).toContain('选后解锁：残影追击');
    }
  });

  it('activates all 3 synergies and triggers afterimage volley, wind-thunder pull, and spirit reflow', () => {
    const world = createWorldSim(HERO_MIKO);
    world.weapons.w_blade = 1;
    world.weapons.w_kitsune_ring = 1;
    world.passives.p_spirit = 1;
    world.passives.p_haste = 1;
    world.passives.p_magatama = 1;
    world.passives.p_bell = 1;
    refreshActiveSynergies(world);

    expect(evaluateActiveSynergies(world.weapons, world.passives)).toEqual([
      'syn_afterimage_volley',
      'syn_wind_thunder_pull',
      'syn_spirit_reflow',
    ]);

    // 1. Afterimage volley on perfect dodge
    spawnEnemy(world, 'e_lantern', 180, 0, 1);
    world.enemyHash.clear();
    world.enemyHash.insert(0, 180, 0);
    const projBefore = world.projectiles.activeCount;
    triggerPerfectDodge(world);
    expect(world.afterimageClones.length).toBe(1);
    expect(world.projectiles.activeCount).toBeGreaterThan(projBefore);

    // 2. Wind-thunder pull after 6s
    world.windThunderPullTimer = 0.01;
    stepWorldSim(world, { moveX: 0, moveY: 0, magnitude: 0, dash: false, ult: false }, FIXED_DT);
    expect(world.vortexPulseTimer).toBeGreaterThan(0);

    // 3. Spirit reflow at combo 5 heals 1 HP & reduces dash CD by 0.5s
    world.hero.hp = 50;
    world.hero.dashCooldownRemaining = 0.8;
    for (let i = 0; i < 6; i++) {
      recordGemPickup(world);
    }
    expect(world.hero.hp).toBe(51);
    expect(world.hero.dashCooldownRemaining).toBeCloseTo(0.3, 4);
  });

  it('applies distinct stats for all 6 weapon evolutions', () => {
    const p0 = { p_spirit: 0, p_haste: 0, p_magatama: 0, p_bell: 0, p_fan: 0 };
    expect(computeWeaponStats('w_talisman', 5, p0, 'evo_talisman_rain').count).toBe(9);
    expect(computeWeaponStats('w_talisman', 5, p0, 'evo_talisman_pierce').pierce).toBe(4);
    expect(computeWeaponStats('w_blade', 5, p0, 'evo_blade_ring').count).toBe(4);
    expect(computeWeaponStats('w_blade', 5, p0, 'evo_blade_gale').damage).toBeGreaterThan(
      computeWeaponStats('w_blade', 5, p0, null).damage,
    );
    expect(computeWeaponStats('w_kitsune_ring', 5, p0, 'evo_kitsune_nine').count).toBe(9);
    expect(computeWeaponStats('w_kitsune_ring', 5, p0, 'evo_kitsune_thunder').damage).toBeGreaterThan(
      computeWeaponStats('w_kitsune_ring', 5, p0, null).damage,
    );
  });
});

describe('M8 Part 4: 10-Minute Milestones, Boss Intro/Phase2 Window & Victory', () => {
  it('spawns Wisp King at 2:00 dropping Evolve Charm, triggers 8:00 30s Horde, Boss intro at 5:00, and Victory at 10:00', () => {
    const world = createWorldSim(HERO_MIKO);

    // 2:00 -> Crimson Wisp King
    world.elapsedSec = 120;
    stepWorldSim(world, { moveX: 0, moveY: 0, magnitude: 0, dash: false, ult: false }, FIXED_DT);
    expect(world.wispKingSpawned).toBe(true);
    expect(world.events.wispKingAlert).toBe(true);
    // Kill the charm dropper -> drops evolve_charm (kind=4)
    let charmDropperId = -1;
    for (let i = 0; i < world.enemies.activeCount; i++) {
      const id = world.enemies.activeIds[i]!;
      if (world.enemies.isCharmDropper[id] === 1) charmDropperId = id;
    }
    expect(charmDropperId).toBeGreaterThanOrEqual(0);
    world.pickups.reset();
    hitEnemy(world, charmDropperId, 99999, 1, 0, 100, 0xffffff, false);
    const spawnedKinds: number[] = [];
    for (let i = 0; i < world.pickups.activeCount; i++) {
      spawnedKinds.push(world.pickups.kind[world.pickups.activeIds[i]!]!);
    }
    expect(spawnedKinds).toContain(4); // evolve_charm

    // 5:00 -> Boss Intro 1.5s
    world.elapsedSec = 300;
    stepWorldSim(world, { moveX: 0, moveY: 0, magnitude: 0, dash: false, ult: false }, FIXED_DT);
    expect(world.boss.active).toBe(true);
    expect(world.bossIntroTimer).toBeCloseTo(1.5, 2);

    // Phase 2 Boss enters explicit counter_window after slam_recover
    world.bossIntroTimer = 0;
    world.boss.hp = world.boss.maxHp * 0.4;
    world.boss.phase = 2;
    world.boss.aiState = 'slam_recover';
    world.boss.stateTimer = 0.005;
    stepBossState(world.boss, world.hero.x, world.hero.y, FIXED_DT, {
      onSlamImpact: () => {},
      onFireFan: () => {},
      onSummonMinions: () => {},
    });
    expect(world.boss.aiState).toBe('counter_window');

    // 8:00 -> 30s Horde wave
    expect(isHordeWaveAt(480)).toBe(true);
    expect(isHordeWaveAt(505)).toBe(true);
    expect(isHordeWaveAt(511)).toBe(false);

    // 10:00 -> Victory slow-mo then gameover victory
    world.elapsedSec = 600;
    stepWorldSim(world, { moveX: 0, moveY: 0, magnitude: 0, dash: false, ult: false }, FIXED_DT);
    expect(world.victorySlowMoTimer).toBeGreaterThan(1.5);
    for (let t = 0; t < 120; t++) {
      stepWorldSim(world, { moveX: 0, moveY: 0, magnitude: 0, dash: false, ult: false }, FIXED_DT);
      if (world.victory) break;
    }
    expect(world.victory).toBe(true);
    expect(world.phase).toBe('gameover');
  });
});

describe('M9 Part 1: Audio 64-step/20-voice, Single-Source Passives, Gold Border & Maxed Fallback Cards', () => {
  it('exposes 64-step BGM loop and >= 20 max concurrent voices', () => {
    const audio = new AudioEngine(true);
    expect(BGM_LOOP_STEPS).toBe(64);
    expect(audio.getBgmLoopSteps()).toBe(64);
    expect(MAX_ACTIVE_VOICES).toBe(20);
    expect(audio.getMaxActiveVoices()).toBe(20);
    audio.destroy();
  });

  it('maintains single source of truth between PASSIVES description numbers and computeWeaponStats', () => {
    expect(PASSIVES.p_spirit.description).toContain(`+${PASSIVE_SPIRIT_DMG_PCT}%`);
    expect(PASSIVES.p_bell.description).toContain(`${PASSIVE_BELL_CD_PCT}%`);
    expect(PASSIVES.p_haste.description).toContain(`+${PASSIVE_HASTE_SPD_PCT}%`);
    expect(PASSIVES.p_magatama.description).toContain(`+${PASSIVE_MAGATAMA_RADIUS_PCT}%`);

    const p0: PassiveLevels = { p_spirit: 0, p_haste: 0, p_magatama: 0, p_bell: 0, p_fan: 0 };
    const p1: PassiveLevels = { p_spirit: 1, p_haste: 1, p_magatama: 1, p_bell: 1, p_fan: 0 };
    const base = computeWeaponStats('w_blade', 1, p0);
    const lv1 = computeWeaponStats('w_blade', 1, p1);
    expect(lv1.damage).toBe(Math.round(base.damage * (1 + PASSIVE_SPIRIT_DMG_PCT / 100)));
    expect(lv1.cooldown).toBeCloseTo(base.cooldown * (1 - PASSIVE_BELL_CD_PCT / 100), 5);
  });

  it('uses goldBorder only for immediate unlocks/evolutions and supplies 3 fallback cards when all maxed', () => {
    const partial = pickThreeUpgrades(
      { w_talisman: 1, w_blade: 0, w_kitsune_ring: 0 },
      { p_spirit: 0, p_haste: 0, p_magatama: 0, p_bell: 0, p_fan: 0 },
      () => 0.1,
      { w_talisman: null, w_blade: null, w_kitsune_ring: null },
      0,
      'zh',
    );
    for (const opt of partial) {
      if (opt.linkBadge?.startsWith('还差：')) {
        expect(opt.goldBorder).toBe(false);
      }
    }

    const maxed = pickThreeUpgrades(
      { w_talisman: 5, w_blade: 5, w_kitsune_ring: 5 },
      { p_spirit: 5, p_haste: 5, p_magatama: 5, p_bell: 5, p_fan: 2 },
      () => 0.5,
      {
        w_talisman: 'evo_talisman_rain',
        w_blade: 'evo_blade_ring',
        w_kitsune_ring: 'evo_kitsune_nine',
      },
      0,
      'zh',
    );
    expect(maxed.length).toBe(3);
    expect(maxed.map((c) => c.id)).toEqual(['fallback_heal', 'fallback_power', 'fallback_stardust']);

    const world = createWorldSim(HERO_MIKO);
    world.phase = 'levelup';
    world.pendingUpgradeChoices = maxed;
    const eid = spawnEnemy(world, 'e_lantern', 45, 0, 1);
    expect(eid).toBeGreaterThanOrEqual(0);
    const ok = selectUpgradeChoice(world, 1); // fallback_power
    expect(ok).toBe(true);
    expect(world.fallbackDamageBonus).toBe(1);
    expect(world.hero.damageInvulnRemaining).toBeCloseTo(0.45, 4);
    expect(Math.hypot(world.enemies.x[eid]! - world.hero.x, world.enemies.y[eid]! - world.hero.y)).toBeGreaterThanOrEqual(110);
  });
});

describe('M9 Part 2: Melee/Boss Perfect Dodge & Prop Base Obstacles with Dash Phase-Through', () => {
  it('triggers perfect dodge when dashing near a melee enemy or Boss slam ring edge', () => {
    const world = createWorldSim(HERO_MIKO);
    spawnEnemy(world, 'e_lantern', 30, 0, 1); // within hero.radius(12) + enemy.radius(14) + 28 = 54px
    stepWorldSim(world, { moveX: 1, moveY: 0, magnitude: 1, dash: true, ult: false }, FIXED_DT);
    expect(world.perfectDodgeCount).toBe(1);
    expect(world.bulletTimeRemaining).toBeCloseTo(0.6, 3);

    // Also test Boss slam ring edge trigger
    const world2 = createWorldSim(HERO_MIKO);
    world2.boss.active = true;
    world2.boss.x = 240;
    world2.boss.y = 0;
    world2.boss.aiState = 'slam_windup';
    world2.boss.slamX = 60;
    world2.boss.slamY = 0;
    world2.boss.slamRadius = 85;
    stepWorldSim(world2, { moveX: 0, moveY: 1, magnitude: 1, dash: true, ult: false }, FIXED_DT);
    expect(world2.perfectDodgeCount).toBe(1);
  });

  it('blocks hero walking into prop base obstacles but allows dashing right through them', () => {
    const placement = getPropAtCell(0, -1); // starter Torii gate cell
    expect(placement).not.toBeNull();
    const obstacles: ReturnType<typeof Array<never>> = [];
    const obs: Array<{ x: number; y: number; radius: number }> = [];
    queryObstaclesAround(placement!.wx, placement!.wy, 120, obs as never);
    expect(obs.length).toBeGreaterThanOrEqual(1);
    const pillar = obs[0]!;

    // Walking into pillar pushes hero back out to >= hero.radius + pillar.radius
    const world = createWorldSim(HERO_MIKO);
    world.hero.x = pillar.x + 2;
    world.hero.y = pillar.y;
    stepWorldSim(world, { moveX: 0, moveY: 0, magnitude: 0, dash: false, ult: false }, FIXED_DT);
    expect(Math.hypot(world.hero.x - pillar.x, world.hero.y - pillar.y)).toBeGreaterThanOrEqual(
      world.hero.radius + pillar.radius - 0.1,
    );

    // Dashing through pillar does NOT snap/block hero out
    world.hero.x = pillar.x;
    world.hero.y = pillar.y;
    world.hero.dashCooldownRemaining = 0;
    stepWorldSim(world, { moveX: 1, moveY: 0, magnitude: 1, dash: true, ult: false }, FIXED_DT);
    stepWorldSim(world, { moveX: 1, moveY: 0, magnitude: 1, dash: false, ult: false }, FIXED_DT);
    expect(world.hero.dashRemaining).toBeGreaterThan(0);
    expect(Math.hypot(world.hero.x - pillar.x, world.hero.y - pillar.y)).toBeLessThan(
      world.hero.radius + pillar.radius,
    );
    void obstacles;
  });
});

describe('M9.1 Part 1: Zero-Bug Pool Trails, Reset Seed, Hero EN & Visible-Area Obstacle Collisions', () => {
  it('zeroes ProjectilePool trailCount and trailHead on alloc() and reset()', () => {
    const pool = new ProjectilePool();
    const id = pool.alloc();
    expect(id).toBeGreaterThanOrEqual(0);
    pool.trailCount[id] = 7;
    pool.trailHead[id] = 4;
    pool.free(id);
    const id2 = pool.alloc();
    expect(id2).toBe(id);
    expect(pool.trailCount[id2]).toBe(0);
    expect(pool.trailHead[id2]).toBe(0);

    pool.trailCount[id2] = 5;
    pool.reset();
    expect(pool.trailCount[id2]).toBe(0);
    expect(pool.trailHead[id2]).toBe(0);
  });

  it('uses dynamic non-hardcoded rngState and spawns 1 crate on resetWorldSim', async () => {
    const w1 = createWorldSim(HERO_MIKO);
    await new Promise((r) => setTimeout(r, 4));
    const seedBefore = w1.rngState;
    resetWorldSim(w1);
    expect(w1.breakables.activeCount).toBe(1);
    expect(w1.rngState).not.toBe(2463534242);
    expect(w1.rngState).not.toBe(seedBefore);

    resetWorldSim(w1, undefined, undefined, 123456);
    const detA = w1.rngState;
    resetWorldSim(w1, undefined, undefined, 123456);
    expect(w1.rngState).toBe(detA);
  });

  it('provides English names and titles for all heroes', () => {
    for (const h of Object.values(HEROES)) {
      expect(h.nameEn.length).toBeGreaterThan(0);
      expect(h.titleEn.length).toBeGreaterThan(0);
    }
  });
});

describe('M9 Part 4: 10-Stage Escalation, Shura Difficulty & Boss Anti-Spawn-Camp', () => {
  it('progresses monotonically across 2:00 -> 5:00 -> 9:30 with uncapped 10 stages', () => {
    const p2m = getWavePhaseAt(120);
    const p5m = getWavePhaseAt(300);
    const p8m = getWavePhaseAt(480);
    const p930 = getWavePhaseAt(570);

    expect(p5m.hpScale).toBeGreaterThan(p2m.hpScale);
    expect(p8m.hpScale).toBeGreaterThan(p5m.hpScale);
    expect(p930.hpScale).toBeGreaterThan(p8m.hpScale);
    expect(p930.hpScale).toBeCloseTo(6.0, 2);
    expect(p930.speedScale).toBeCloseTo(1.28, 2);
    expect(p930.spawnIntervalSec).toBeLessThan(p5m.spawnIntervalSec);
  });

  it('scales enemy HP, damage, boss HP, and stardust reward between Normal and Shura', () => {
    const normalCfg = getDifficultyConfig('normal');
    const shuraCfg = getDifficultyConfig('shura');
    expect(shuraCfg.hpMult).toBeCloseTo(1.35, 2);
    expect(shuraCfg.damageMult).toBeCloseTo(1.35, 2);
    expect(shuraCfg.bossHp).toBeGreaterThan(normalCfg.bossHp);
    expect(normalCfg.bossHp).toBe(3200);
    expect(shuraCfg.bossHp).toBe(4300);

    const wNorm = createWorldSim(HERO_MIKO, { difficulty: 'normal' });
    const wShura = createWorldSim(HERO_MIKO, { difficulty: 'shura' });
    const eNorm = spawnEnemy(wNorm, 'e_lantern', 180, 0, 1);
    const eShura = spawnEnemy(wShura, 'e_lantern', 180, 0, 1);
    expect(wShura.enemies.maxHp[eShura]!).toBeGreaterThan(wNorm.enemies.maxHp[eNorm]!);

    const sdNorm = computeStardustEarned(100, 300, true, 'normal');
    const sdShura = computeStardustEarned(100, 300, true, 'shura');
    expect(sdShura).toBeGreaterThanOrEqual(Math.round(sdNorm * 1.45));
  });

  it('spawns Boss >= 340px away with intro protection & leaves 4s burning fire rings on slam', () => {
    const world = createWorldSim(HERO_MIKO, { forceBoss: true });
    const dist = Math.hypot(world.boss.x - world.hero.x, world.boss.y - world.hero.y);
    expect(dist).toBeGreaterThanOrEqual(340);
    expect(world.bossIntroTimer).toBe(1.5);
    expect(world.hero.damageInvulnRemaining).toBeGreaterThanOrEqual(1.5);

    // Advance past intro and trigger Boss slam impact -> creates a 4s burning fire ring
    world.bossIntroTimer = 0;
    world.boss.aiState = 'slam_windup';
    world.boss.stateTimer = 0.01;
    world.boss.slamX = 200;
    world.boss.slamY = 0;
    world.boss.slamRadius = 128;
    stepWorldSim(world, { moveX: 0, moveY: 0, magnitude: 0, dash: false, ult: false }, FIXED_DT);
    expect(world.bossFireZones.length).toBe(1);
    expect(world.bossFireZones[0]!.life).toBeCloseTo(4.0, 1);
  });
});

describe('M10 Part 3: Tuned Drop Rates, Elite Chest 45s Cooldown & Boss Guaranteed Charm', () => {
  it('enforces M10 nerfed drop constants and breakable 22s/max-4 pacing', () => {
    expect(NORMAL_ENEMY_HEAL_DROP_CHANCE).toBe(0.004);
    expect(ELITE_HEAL_DROP_CHANCE).toBe(0.28);
    expect(ELITE_CHEST_DROP_CHANCE).toBe(0.12);
    expect(ELITE_CHEST_COOLDOWN_SEC).toBe(45);
    expect(ELITE_CHEST_CHARM_CHANCE).toBe(0.35);
    expect(BREAKABLE_SPAWN_INTERVAL_SEC).toBe(22);
    expect(BREAKABLE_MAX_ACTIVE).toBe(4);
    expect(BREAKABLE_DROP_CHANCE).toBe(0.55);
  });

  it('prevents consecutive elite chests within 45s cooldown and guarantees Boss chest Evolve Charm', () => {
    const world = createWorldSim(HERO_MIKO, { seed: 42 });
    world.chest.active = true;
    world.chest.fromBoss = true;
    world.phase = 'chest';
    const beforeCharms = world.evolveCharms;
    claimChestReward(world);
    expect(world.evolveCharms).toBe(beforeCharms + 1);

    // Trigger elite chest cooldown lock
    world.eliteChestCooldown = ELITE_CHEST_COOLDOWN_SEC;
    world.chest.active = false;
    for (let i = 0; i < 30; i++) {
      const eid = spawnEnemy(world, 'e_lantern', 120 + i, 0, 1, { isElite: true });
      hitEnemy(world, eid, 9999, 1, 0, 100, 0xffffff, false);
    }
    expect(world.chest.active).toBe(false);
  });

  it('drops breakable items ~55% of the time across many breakables', () => {
    const world = createWorldSim(HERO_MIKO, { seed: 999 });
    world.pickups.reset();
    for (let i = 0; i < 100; i++) {
      const bid = spawnBreakable(world, 'crate', 100 + i * 2, 0);
      hitBreakable(world, bid, 2);
    }
    expect(world.pickups.activeCount).toBeGreaterThan(35);
    expect(world.pickups.activeCount).toBeLessThan(75);
  });
});

describe('M11: 3-Hero Roster, Traits, Unique Ultimates & Save Persistence', () => {
  it('assigns distinct starting weapons, stats, and sprite prefixes to all 3 heroes', () => {
    const miko = createWorldSim(HERO_MIKO, { seed: 1 });
    expect(miko.weapons).toEqual({ w_talisman: 1, w_blade: 0, w_kitsune_ring: 0 });
    expect(miko.hero.maxHp).toBe(100);
    expect(miko.heroDef.spritePrefix).toBe('hero_miko');

    const ronin = createWorldSim(HERO_RONIN, { seed: 2 });
    expect(ronin.weapons).toEqual({ w_talisman: 0, w_blade: 1, w_kitsune_ring: 0 });
    expect(ronin.hero.maxHp).toBe(90);
    expect(ronin.heroDef.moveSpeed).toBe(270);
    expect(ronin.heroDef.dashCooldown).toBe(0.75);
    expect(ronin.heroDef.spritePrefix).toBe('hero_ronin');

    const kitsune = createWorldSim(HERO_KITSUNE, { seed: 3 });
    expect(kitsune.weapons).toEqual({ w_talisman: 0, w_blade: 0, w_kitsune_ring: 1 });
    expect(kitsune.hero.maxHp).toBe(95);
    expect(kitsune.heroDef.spritePrefix).toBe('hero_kitsune');
  });

  it('triggers Yoruha dash-slash projectile, +15% crit bonus, and 12-beam invuln Ultimate', () => {
    const world = createWorldSim(HERO_RONIN, { seed: 11 });
    world.projectiles.reset();
    stepWorldSim(world, { moveX: 1, moveY: 0, magnitude: 1, dash: true, ult: false }, FIXED_DT);
    // Advance through 2-tick dash windup so 'dash' squash event fires
    stepWorldSim(world, { moveX: 1, moveY: 0, magnitude: 1, dash: false, ult: false }, FIXED_DT);
    stepWorldSim(world, { moveX: 1, moveY: 0, magnitude: 1, dash: false, ult: false }, FIXED_DT);
    expect(world.projectiles.activeCount).toBeGreaterThanOrEqual(1);
    const pid = world.projectiles.activeIds[0]!;
    expect(world.projectiles.evoTag[pid]).toBe(3);

    // Ultimate grants >=0.65s invuln, spawns 12 beams, and guaranteed crits
    const eid = spawnEnemy(world, 'e_lantern', 120, 0, 1);
    world.enemies.hp[eid] = 5000;
    world.enemies.maxHp[eid] = 5000;
    const beforeCrits = world.critCount;
    world.ultCharge = 100;
    expect(triggerUltimate(world)).toBe(true);
    expect(world.hero.invulnRemaining).toBeGreaterThanOrEqual(0.64);
    expect(world.ultSlashBeams.length).toBe(12);
    expect(world.critCount).toBeGreaterThan(beforeCrits);
  });

  it('triggers Aoko +25% magnet range, +20% AoE, cyan Burn DoT & 14-meteor/3-burnZone Ultimate', () => {
    const miko = createWorldSim(HERO_MIKO, { seed: 21 });
    const aoko = createWorldSim(HERO_KITSUNE, { seed: 21 });

    // Place XP gem at 102px (outside Miko's 88px base magnet, inside Aoko's 110px 1.25x magnet)
    const gm = miko.gems.alloc();
    miko.gems.x[gm] = 102;
    miko.gems.y[gm] = -10;
    miko.gems.value[gm] = 1;
    const ga = aoko.gems.alloc();
    aoko.gems.x[ga] = 102;
    aoko.gems.y[ga] = -10;
    aoko.gems.value[ga] = 1;
    stepWorldSim(miko, { moveX: 0, moveY: 0, magnitude: 0, dash: false, ult: false }, FIXED_DT);
    stepWorldSim(aoko, { moveX: 0, moveY: 0, magnitude: 0, dash: false, ult: false }, FIXED_DT);
    expect(miko.gems.magnetized[gm]).toBe(0);
    expect(aoko.gems.magnetized[ga]).toBe(1);

    // Aoko Ultimate spawns 14 meteors, 3 friendly burn zones, and applies burn to enemies
    const eid = spawnEnemy(aoko, 'e_skeleton', 140, 0, 1);
    aoko.enemies.hp[eid] = 5000;
    aoko.enemies.maxHp[eid] = 5000;
    aoko.ultCharge = 100;
    expect(triggerUltimate(aoko)).toBe(true);
    expect(aoko.ultMeteors.length).toBe(14);
    expect(aoko.heroBurnZones.length).toBe(3);
    expect(aoko.enemies.burnTimer[eid]).toBeGreaterThan(0);

    // Step 0.55s -> burn DoT ticks and damages enemy
    const hpAfterUlt = aoko.enemies.hp[eid]!;
    for (let i = 0; i < 34; i++) {
      stepWorldSim(aoko, { moveX: 0, moveY: 0, magnitude: 0, dash: false, ult: false }, FIXED_DT);
    }
    expect(aoko.enemies.hp[eid]!).toBeLessThan(hpAfterUlt);
  });

  it('persists selectedHeroId safely in SaveData', () => {
    const storeMap = new Map<string, string>();
    const store: StorageLike = {
      getItem: (k) => storeMap.get(k) ?? null,
      setItem: (k, v) => storeMap.set(k, v),
    };
    const s0 = loadSave(store);
    expect(s0.selectedHeroId).toBe('hero_miko');
    persistSave({ ...s0, selectedHeroId: 'hero_kitsune' }, store);
    expect(loadSave(store).selectedHeroId).toBe('hero_kitsune');

    // Invalid hero id falls back safely to hero_miko
    storeMap.set('spirit_pact_save_v1', JSON.stringify({ selectedHeroId: 'bad_id' }));
    expect(loadSave(store).selectedHeroId).toBe('hero_miko');
  });
});

describe('M12: Evo Switcher, Pre-rolled Chest, Death Recap/DPS, 9m Encirclement & 3 Hero Synergies', () => {
  it('supports switching between 2+ evolvable weapons while keeping the 3rd non-evo card identical', () => {
    const world = createWorldSim(HERO_MIKO, { seed: 404 });
    world.weapons.w_talisman = 5;
    world.weapons.w_blade = 5;
    world.evolveCharms = 1;

    const evolvable = getEvolvableWeapons(world.weapons, world.evolutions, world.evolveCharms);
    expect(evolvable).toEqual(['w_talisman', 'w_blade']);

    world.pendingUpgradeChoices = pickThreeUpgrades(
      world.weapons,
      world.passives,
      () => 0.42,
      world.evolutions,
      world.evolveCharms,
      'zh',
      undefined,
      world.heroDef.id,
    );
    world.phase = 'levelup';
    expect(world.pendingUpgradeChoices.length).toBe(3);
    expect(world.pendingUpgradeChoices[0]?.kind).toBe('evolution');
    expect(world.pendingUpgradeChoices[0]?.weaponId).toBe('w_talisman');
    expect(world.pendingUpgradeChoices[0]?.lockoutHint).toContain('选择后本局锁定');
    expect(world.pendingUpgradeChoices[2]?.kind).not.toBe('evolution');
    const stableThirdId = world.pendingUpgradeChoices[2]!.id;

    expect(switchPendingEvolutionWeapon(world, 'w_blade')).toBe(true);
    expect(world.pendingUpgradeChoices[0]?.weaponId).toBe('w_blade');
    expect(world.pendingUpgradeChoices[1]?.weaponId).toBe('w_blade');
    expect(world.pendingUpgradeChoices[2]?.id).toBe(stableThirdId);
  });

  it('pre-rolls chest loot accurately for Boss (100% charm) vs Elite and applies it 1:1 on claim', () => {
    const bossWorld = createWorldSim(HERO_MIKO, { seed: 12 });
    bossWorld.hero.hp = 35;
    bossWorld.chest.fromBoss = true;
    const bossReward = rollPendingChestReward(bossWorld);
    expect(bossReward.fromBoss).toBe(true);
    expect(bossReward.grantedCharm).toBe(true);
    expect(bossReward.stardust).toBe(50);
    expect(bossReward.weaponUpgrade).not.toBeNull();
    bossWorld.pendingChestReward = bossReward;
    bossWorld.phase = 'chest';
    claimChestReward(bossWorld);
    expect(bossWorld.evolveCharms).toBe(1);
    expect(bossWorld.chestStardustBonus).toBe(50 + bossReward.stardustInsteadOfWeapon);
    expect(bossWorld.weapons[bossReward.weaponUpgrade!.weaponId]).toBe(bossReward.weaponUpgrade!.newLevel);

    // Elite chest: deterministic RNG check (0.05 < 0.35 -> charm, 0.90 >= 0.35 -> no charm)
    const eliteNoCharm = createWorldSim(HERO_MIKO, { seed: 12 });
    eliteNoCharm.rngState = 0x7fffffff; // ~0.5 -> no charm (<0.35 false)
    eliteNoCharm.chest.fromBoss = false;
    const rNoCharm = rollPendingChestReward(eliteNoCharm);
    expect(rNoCharm.fromBoss).toBe(false);
    expect(rNoCharm.stardust).toBe(50);
    expect(rNoCharm.grantedCharm).toBe(false);
  });

  it('tracks 3s recentHits, DeathRecap killer tips, and weapon/ult/synergy damageBySource', () => {
    const world = createWorldSim(HERO_MIKO, { seed: 77 });
    const eid = spawnEnemy(world, 'e_skeleton', 110, 0, 1);
    world.enemies.hp[eid] = 900;
    world.enemies.maxHp[eid] = 900;
    hitEnemy(world, eid, 60, 1, 0, 10, 0xffffff, false, 'hit', false, true, 'w_talisman');
    expect(world.damageBySource.w_talisman).toBeGreaterThan(0);

    world.revivesRemaining = 0;
    damageHero(world, 20, { key: 'e_tengu', x: 140, y: -20 });
    world.hero.damageInvulnRemaining = 0;
    damageHero(world, 500, { key: 'e_tengu', x: 140, y: -20 });
    expect(world.phase).toBe('gameover');
    expect(world.deathRecap).not.toBeNull();
    expect(world.deathRecap?.killerKey).toBe('e_tengu');
    expect(world.deathRecap?.recent3sHits).toBe(2);
    expect(world.deathRecap?.recent3sDamage).toBeGreaterThanOrEqual(520);
    expect(world.deathRecap?.tipZh).toContain('红色箭头');
  });

  it('spawns 9:00 encirclement ring with 52° breach gap and rewards +25 Ult on dash-through', () => {
    const world = createWorldSim(HERO_RONIN, { seed: 900 });
    world.elapsedSec = 540;
    stepWorldSim(world, { moveX: 0, moveY: 0, magnitude: 0, dash: false, ult: false }, FIXED_DT);
    expect(world.encirclementStage).toBe(1);
    expect(world.encirclementRings.length).toBe(1);
    expect(world.events.breachAlert).toBe(true);

    const ring = world.encirclementRings[0]!;
    expect(ring.gapHalfRad).toBeCloseTo((26 * Math.PI) / 180, 3);
    // Position hero right inside the breach gap radius during active dash
    const dist = ring.radius - 10;
    world.hero.x = ring.x + Math.cos(ring.gapAngle) * dist;
    world.hero.y = ring.y + Math.sin(ring.gapAngle) * dist;
    world.hero.dashRemaining = 0.14;
    world.ultCharge = 10;
    stepWorldSim(world, { moveX: 1, moveY: 0, magnitude: 1, dash: false, ult: false }, FIXED_DT);
    expect(world.events.breachDodge).toBe(true);
    expect(world.ultCharge).toBeGreaterThanOrEqual(35);
    expect(world.breachSpeedBoostTimer).toBeGreaterThan(1.0);
  });

  it('unlocks and triggers all 3 hero-exclusive synergies (Miko, Ronin, Kitsune)', () => {
    // 1. Miko: syn_miko_divine_seal (w_talisman>=3 + p_bell>=1) fires on 6th volley
    const miko = createWorldSim(HERO_MIKO, { seed: 101 });
    miko.weapons.w_talisman = 3;
    miko.passives.p_bell = 1;
    refreshActiveSynergies(miko);
    expect(miko.activeSynergies).toContain('syn_miko_divine_seal');
    const mEid = spawnEnemy(miko, 'e_lantern', 90, 0, 1);
    miko.enemies.hp[mEid] = 5000;
    miko.enemies.maxHp[mEid] = 5000;
    miko.talismanVolleyCount = 5;
    miko.weaponCooldowns.w_talisman = 0;
    stepWorldSim(miko, { moveX: 0, moveY: 0, magnitude: 0, dash: false, ult: false }, FIXED_DT);
    expect(miko.events.synergyTriggered).toBe('syn_miko_divine_seal');

    // 2. Ronin: syn_ronin_iaido_recall (w_blade>=3 + p_haste>=1) recalls blades on dash landing
    const ronin = createWorldSim(HERO_RONIN, { seed: 202 });
    ronin.weapons.w_blade = 3;
    ronin.passives.p_haste = 1;
    refreshActiveSynergies(ronin);
    expect(ronin.activeSynergies).toContain('syn_ronin_iaido_recall');
    const rEid = spawnEnemy(ronin, 'e_lantern', 130, 0, 1);
    ronin.enemies.hp[rEid] = 5000;
    ronin.enemies.maxHp[rEid] = 5000;
    ronin.weaponCooldowns.w_blade = 0;
    stepWorldSim(ronin, { moveX: 1, moveY: 0, magnitude: 1, dash: false, ult: false }, FIXED_DT);
    expect(ronin.projectiles.activeCount).toBeGreaterThanOrEqual(1);
    ronin.hero.dashRemaining = FIXED_DT * 0.5;
    ronin.hero.dashDirX = 1;
    ronin.hero.dashDirY = 0;
    stepWorldSim(ronin, { moveX: 1, moveY: 0, magnitude: 1, dash: false, ult: false }, FIXED_DT);
    expect(ronin.events.synergyTriggered).toBe('syn_ronin_iaido_recall');
    const bPid = ronin.projectiles.activeIds[0]!;
    expect(ronin.projectiles.boomerangReturning[bPid]).toBe(1);
    expect(ronin.projectiles.evoTag[bPid]).toBe(4);

    // 3. Kitsune: syn_kitsune_foxfire_detonate (w_kitsune_ring>=3 + p_spirit>=1) detonates burning enemy
    const kitsune = createWorldSim(HERO_KITSUNE, { seed: 303 });
    kitsune.weapons.w_kitsune_ring = 3;
    kitsune.passives.p_spirit = 1;
    refreshActiveSynergies(kitsune);
    expect(kitsune.activeSynergies).toContain('syn_kitsune_foxfire_detonate');
    const orbRadius = computeWeaponStats('w_kitsune_ring', 3, kitsune.passives, null).speedOrRadius;
    const kEid = spawnEnemy(kitsune, 'e_skeleton', orbRadius, -14, 1);
    kitsune.enemies.hp[kEid] = 5000;
    kitsune.enemies.maxHp[kEid] = 5000;
    kitsune.enemies.burnTimer[kEid] = 3;
    kitsune.foxfireAngle = 0;
    stepWorldSim(kitsune, { moveX: 0, moveY: 0, magnitude: 0, dash: false, ult: false }, FIXED_DT);
    expect(kitsune.events.synergyTriggered).toBe('syn_kitsune_foxfire_detonate');
    expect(kitsune.damageBySource.synergy).toBeGreaterThan(0);
  });
});
