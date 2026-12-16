import { BOSS_ONI, type BossAiState } from '../data/boss.ts';

export interface BossSimState {
  active: boolean;
  spawned: boolean;
  defeated: boolean;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  phase: 1 | 2;
  aiState: BossAiState;
  stateTimer: number;
  actionCooldown: number;
  skillIndex: number;
  slamX: number;
  slamY: number;
  slamRadius: number;
  flashTimer: number;
  foxHitCd: number;
  bobPhase: number;
}

export interface ChestState {
  active: boolean;
  fromBoss: boolean;
  x: number;
  y: number;
  bobPhase: number;
}

export function createBossState(): BossSimState {
  return {
    active: false,
    spawned: false,
    defeated: false,
    x: 0,
    y: 0,
    prevX: 0,
    prevY: 0,
    vx: 0,
    vy: 0,
    hp: BOSS_ONI.maxHp,
    maxHp: BOSS_ONI.maxHp,
    phase: 1,
    aiState: 'chase',
    stateTimer: 0,
    actionCooldown: 2.2,
    skillIndex: 0,
    slamX: 0,
    slamY: 0,
    slamRadius: BOSS_ONI.slamRadius,
    flashTimer: 0,
    foxHitCd: 0,
    bobPhase: 0,
  };
}

export function createChestState(): ChestState {
  return {
    active: false,
    fromBoss: false,
    x: 0,
    y: 0,
    bobPhase: 0,
  };
}

export function spawnBossState(
  boss: BossSimState,
  heroX: number,
  heroY: number,
  angle = 0,
  hpOverride = BOSS_ONI.maxHp,
): void {
  const spawnDist = 360; // >= 340px safe arrival distance to prevent spawn-on-face kills
  boss.active = true;
  boss.spawned = true;
  boss.defeated = false;
  boss.x = heroX + Math.cos(angle) * spawnDist;
  boss.y = heroY + Math.sin(angle) * spawnDist;
  boss.prevX = boss.x;
  boss.prevY = boss.y;
  boss.vx = 0;
  boss.vy = 0;
  boss.maxHp = hpOverride;
  boss.hp = hpOverride;
  boss.phase = 1;
  boss.aiState = 'chase';
  boss.stateTimer = 0;
  boss.actionCooldown = 2.0;
  boss.skillIndex = 0;
  boss.flashTimer = 0;
  boss.foxHitCd = 0;
  boss.bobPhase = 0;
}

export interface BossStepCallbacks {
  onSlamImpact: (x: number, y: number, radius: number, damage: number) => void;
  onFireFan: (x: number, y: number, targetX: number, targetY: number, count: number) => void;
  onSummonMinions: (x: number, y: number, count: number) => void;
}

export function stepBossState(
  boss: BossSimState,
  heroX: number,
  heroY: number,
  dt: number,
  callbacks: BossStepCallbacks,
): void {
  if (!boss.active) return;

  boss.prevX = boss.x;
  boss.prevY = boss.y;
  boss.bobPhase = (boss.bobPhase + 4.5 * dt) % (Math.PI * 2);

  if (boss.flashTimer > 0) {
    boss.flashTimer = Math.max(0, boss.flashTimer - dt);
  }
  if (boss.foxHitCd > 0) {
    boss.foxHitCd = Math.max(0, boss.foxHitCd - dt);
  }

  // Phase 2 transition below 50% HP
  if (boss.phase === 1 && boss.hp <= boss.maxHp * 0.5) {
    boss.phase = 2;
  }

  const dx = heroX - boss.x;
  const dy = heroY - boss.y;
  const dist = Math.hypot(dx, dy) || 1;
  const dirX = dx / dist;
  const dirY = dy / dist;

  if (boss.aiState === 'chase') {
    const spd = boss.phase === 2 ? BOSS_ONI.speedPhase2 : BOSS_ONI.speedPhase1;
    boss.vx = dirX * spd;
    boss.vy = dirY * spd;
    boss.x += boss.vx * dt;
    boss.y += boss.vy * dt;

    boss.actionCooldown -= dt;
    if (boss.actionCooldown <= 0) {
      const cycle = boss.skillIndex % 3;
      boss.skillIndex += 1;
      if (cycle === 0) {
        // Slam windup targeting hero's current position
        boss.aiState = 'slam_windup';
        boss.slamX = heroX;
        boss.slamY = heroY;
        boss.slamRadius = boss.phase === 2 ? BOSS_ONI.slamRadius + 24 : BOSS_ONI.slamRadius;
        boss.stateTimer = boss.phase === 2 ? BOSS_ONI.slamWindupSec * 0.8 : BOSS_ONI.slamWindupSec;
      } else if (cycle === 1) {
        boss.aiState = 'fan_cast';
        boss.stateTimer = 0.35;
      } else {
        boss.aiState = 'summon';
        boss.stateTimer = 0.4;
      }
    }
  } else if (boss.aiState === 'slam_windup') {
    boss.vx = 0;
    boss.vy = 0;
    boss.stateTimer -= dt;
    if (boss.stateTimer <= 0) {
      // Leap onto slam center & deal AoE shockwave
      boss.x = boss.x + (boss.slamX - boss.x) * 0.65;
      boss.y = boss.y + (boss.slamY - boss.y) * 0.65;
      callbacks.onSlamImpact(boss.slamX, boss.slamY, boss.slamRadius, BOSS_ONI.slamDamage);
      boss.aiState = 'slam_recover';
      boss.stateTimer = 0.45;
    }
  } else if (boss.aiState === 'slam_recover') {
    boss.stateTimer -= dt;
    if (boss.stateTimer <= 0) {
      if (boss.phase === 2) {
        boss.aiState = 'counter_window';
        boss.stateTimer = 1.15;
        callbacks.onFireFan(boss.x, boss.y - 20, heroX, heroY, 3);
      } else {
        boss.aiState = 'chase';
        boss.actionCooldown = 2.6;
      }
    }
  } else if (boss.aiState === 'fan_cast') {
    boss.stateTimer -= dt;
    if (boss.stateTimer <= 0) {
      const fanCount = boss.phase === 2 ? BOSS_ONI.fanCountPhase2 : BOSS_ONI.fanCountPhase1;
      callbacks.onFireFan(boss.x, boss.y - 20, heroX, heroY, fanCount);
      if (boss.phase === 2) {
        boss.aiState = 'counter_window';
        boss.stateTimer = 1.15;
      } else {
        boss.aiState = 'chase';
        boss.actionCooldown = 2.3;
      }
    }
  } else if (boss.aiState === 'counter_window') {
    boss.vx = 0;
    boss.vy = 0;
    boss.stateTimer -= dt;
    if (boss.stateTimer <= 0) {
      boss.aiState = 'chase';
      boss.actionCooldown = 1.6;
    }
  } else if (boss.aiState === 'summon') {
    boss.stateTimer -= dt;
    if (boss.stateTimer <= 0) {
      const summonCount = boss.phase === 2 ? BOSS_ONI.summonCount + 2 : BOSS_ONI.summonCount;
      callbacks.onSummonMinions(boss.x, boss.y, summonCount);
      boss.aiState = 'chase';
      boss.actionCooldown = boss.phase === 2 ? 2.1 : 2.9;
    }
  }
}
