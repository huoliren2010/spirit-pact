import type { HeroDefinition } from '../data/heroes.ts';
import type { NormalizedInput } from './input.ts';
import { clamp, moveToward } from './math.ts';

export type SquashEvent = 'none' | 'start' | 'stop' | 'dash';

export interface AfterimageSpawn {
  x: number;
  y: number;
  facing: 1 | -1;
  gaitPhase: number;
  speedRatio: number;
}

export interface HeroSimState {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  speed: number;
  speedRatio: number;
  gaitPhase: number;

  // Combat vitals
  hp: number;
  maxHp: number;
  radius: number;
  damageInvulnRemaining: number;
  damageFlashRemaining: number;

  // Dash & invulnerability
  dashRemaining: number;
  dashCooldownRemaining: number;
  invulnRemaining: number;
  dashDirX: number;
  dashDirY: number;
  dashGhostTimer: number;

  // Motion state transitions for animation squash/stretch
  wasMoving: boolean;
  lastSquashEvent: SquashEvent;
  squashEventId: number;
  pendingAfterimages: AfterimageSpawn[];
}

export function createHeroSimState(x = 0, y = 0, maxHp = 100): HeroSimState {
  return {
    x,
    y,
    prevX: x,
    prevY: y,
    vx: 0,
    vy: 0,
    facing: 1,
    speed: 0,
    speedRatio: 0,
    gaitPhase: 0,
    hp: maxHp,
    maxHp,
    radius: 14,
    damageInvulnRemaining: 0,
    damageFlashRemaining: 0,
    dashRemaining: 0,
    dashCooldownRemaining: 0,
    invulnRemaining: 0,
    dashDirX: 1,
    dashDirY: 0,
    dashGhostTimer: 0,
    wasMoving: false,
    lastSquashEvent: 'none',
    squashEventId: 0,
    pendingAfterimages: [],
  };
}

export function isHeroInvulnerable(hero: HeroSimState): boolean {
  return hero.invulnRemaining > 0 || hero.damageInvulnRemaining > 0;
}

export function canHeroDash(hero: HeroSimState): boolean {
  return hero.dashCooldownRemaining <= 0 && hero.dashRemaining <= 0;
}

export function stepHeroSim(
  hero: HeroSimState,
  def: HeroDefinition,
  input: NormalizedInput,
  dt: number,
  speedMultiplier = 1,
): void {
  hero.prevX = hero.x;
  hero.prevY = hero.y;
  hero.pendingAfterimages.length = 0;

  if (hero.dashCooldownRemaining > 0) {
    hero.dashCooldownRemaining -= dt;
    if (hero.dashCooldownRemaining < 1e-6) hero.dashCooldownRemaining = 0;
  }
  if (hero.invulnRemaining > 0) {
    hero.invulnRemaining -= dt;
    if (hero.invulnRemaining < 1e-6) hero.invulnRemaining = 0;
  }
  if (hero.damageInvulnRemaining > 0) {
    hero.damageInvulnRemaining -= dt;
    if (hero.damageInvulnRemaining < 1e-6) hero.damageInvulnRemaining = 0;
  }
  if (hero.damageFlashRemaining > 0) {
    hero.damageFlashRemaining -= dt;
    if (hero.damageFlashRemaining < 1e-6) hero.damageFlashRemaining = 0;
  }

  const effectiveMoveSpeed = def.moveSpeed * speedMultiplier;

  // Update facing whenever horizontal input is significant
  if (Math.abs(input.moveX) > 0.08) {
    hero.facing = input.moveX >= 0 ? 1 : -1;
  }

  // Trigger dash if requested and off cooldown
  if (input.dash && canHeroDash(hero)) {
    let dirX = input.moveX;
    let dirY = input.moveY;
    const len = Math.hypot(dirX, dirY);
    if (len > 1e-4) {
      dirX /= len;
      dirY /= len;
    } else {
      dirX = hero.facing;
      dirY = 0;
    }

    hero.dashDirX = dirX;
    hero.dashDirY = dirY;
    hero.dashRemaining = def.dashDuration;
    hero.dashCooldownRemaining = def.dashCooldown;
    hero.invulnRemaining = def.invulnDuration;
    hero.dashGhostTimer = 0;
    hero.vx = dirX * def.dashSpeed;
    hero.vy = dirY * def.dashSpeed;
    hero.lastSquashEvent = 'dash';
    hero.squashEventId += 1;
  }

  if (hero.dashRemaining > 0) {
    hero.dashRemaining = Math.max(0, hero.dashRemaining - dt);
    hero.vx = hero.dashDirX * def.dashSpeed;
    hero.vy = hero.dashDirY * def.dashSpeed;

    hero.dashGhostTimer -= dt;
    if (hero.dashGhostTimer <= 0) {
      hero.dashGhostTimer += 0.028;
      hero.pendingAfterimages.push({
        x: hero.x,
        y: hero.y,
        facing: hero.facing,
        gaitPhase: hero.gaitPhase,
        speedRatio: 1,
      });
    }

    if (hero.dashRemaining === 0) {
      const exitScale = input.magnitude > 0.1 ? 0.52 : 0.25;
      hero.vx = hero.dashDirX * effectiveMoveSpeed * exitScale;
      hero.vy = hero.dashDirY * effectiveMoveSpeed * exitScale;
    }
  } else {
    const targetVx = input.moveX * effectiveMoveSpeed;
    const targetVy = input.moveY * effectiveMoveSpeed;
    const isAccelerating = input.magnitude > 0.05;
    const rate = isAccelerating ? def.accel * speedMultiplier : def.decel;

    hero.vx = moveToward(hero.vx, targetVx, rate * dt);
    hero.vy = moveToward(hero.vy, targetVy, rate * dt);
  }

  hero.x += hero.vx * dt;
  hero.y += hero.vy * dt;

  hero.speed = Math.hypot(hero.vx, hero.vy);
  hero.speedRatio = clamp(hero.speed / effectiveMoveSpeed, 0, 1);

  const isMoving = hero.speed > 18;
  if (hero.dashRemaining <= 0) {
    if (isMoving && !hero.wasMoving) {
      hero.lastSquashEvent = 'start';
      hero.squashEventId += 1;
    } else if (!isMoving && hero.wasMoving) {
      hero.lastSquashEvent = 'stop';
      hero.squashEventId += 1;
    }
  }
  hero.wasMoving = isMoving;

  if (hero.speedRatio > 0.02) {
    const freq = 6.5 + 8.0 * hero.speedRatio;
    hero.gaitPhase = (hero.gaitPhase + freq * dt) % (Math.PI * 2);
  }
}
