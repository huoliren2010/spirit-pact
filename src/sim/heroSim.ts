import type { HeroDefinition } from '../data/heroes.ts';
import type { NormalizedInput } from './input.ts';
import { FIXED_DT } from './fixedLoop.ts';
import { clamp } from './math.ts';

export type SquashEvent =
  | 'none'
  | 'start'
  | 'stop'
  | 'turn_brake'
  | 'dash_windup'
  | 'dash'
  | 'dash_land';

export interface AfterimageSpawn {
  x: number;
  y: number;
  facing: 1 | -1;
  gaitPhase: number;
  speedRatio: number;
}

export interface FootContactState {
  worldX: number;
  worldY: number;
  prevWorldX: number;
  prevWorldY: number;
  planted: boolean;
  wasPlanted: boolean;
  swingProgress: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  lift: number;
}

export const HALF_STEP_DISTANCE_PX = 24;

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
  stepStridePx: number;
  activeStanceFoot: 'front' | 'back';
  feet: {
    front: FootContactState;
    back: FootContactState;
  };
  isBrakingTurn: boolean;

  // Combat vitals
  hp: number;
  maxHp: number;
  radius: number;
  damageInvulnRemaining: number;
  damageFlashRemaining: number;

  // Dash & invulnerability
  dashWindupRemaining: number;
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

function makeFoot(x: number, y: number): FootContactState {
  return {
    worldX: x,
    worldY: y,
    prevWorldX: x,
    prevWorldY: y,
    planted: true,
    wasPlanted: true,
    swingProgress: 0,
    startX: x,
    startY: y,
    targetX: x,
    targetY: y,
    lift: 0,
  };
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
    stepStridePx: HALF_STEP_DISTANCE_PX,
    activeStanceFoot: 'front',
    feet: {
      front: makeFoot(x + 4, y),
      back: makeFoot(x - 4, y),
    },
    isBrakingTurn: false,
    hp: maxHp,
    maxHp,
    radius: 14,
    damageInvulnRemaining: 0,
    damageFlashRemaining: 0,
    dashWindupRemaining: 0,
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
  return (
    hero.dashCooldownRemaining <= 0 &&
    hero.dashRemaining <= 0 &&
    hero.dashWindupRemaining <= 0
  );
}

export function computeStepStrideForSpeed(speed: number): number {
  if (speed <= 18) return 0;
  // stride = speed * halfPeriod (halfPeriod smoothly scales 0.135s -> 0.098s)
  const halfPeriod = clamp(0.135 - (speed / 300) * 0.037, 0.09, 0.14);
  return speed * halfPeriod;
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
  hero.feet.front.prevWorldX = hero.feet.front.worldX;
  hero.feet.front.prevWorldY = hero.feet.front.worldY;
  hero.feet.front.wasPlanted = hero.feet.front.planted;
  hero.feet.back.prevWorldX = hero.feet.back.worldX;
  hero.feet.back.prevWorldY = hero.feet.back.worldY;
  hero.feet.back.wasPlanted = hero.feet.back.planted;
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

  // Trigger 2-frame dash anticipation windup if requested and off cooldown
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
    hero.dashWindupRemaining = 2 * FIXED_DT;
    hero.dashRemaining = def.dashDuration;
    hero.dashCooldownRemaining = def.dashCooldown;
    hero.invulnRemaining = def.invulnDuration;
    hero.dashGhostTimer = 0;
    hero.vx = dirX * def.dashSpeed * 0.25;
    hero.vy = dirY * def.dashSpeed * 0.25;
    hero.lastSquashEvent = 'dash_windup';
    hero.squashEventId += 1;
    hero.pendingAfterimages.push({
      x: hero.x,
      y: hero.y,
      facing: hero.facing,
      gaitPhase: hero.gaitPhase,
      speedRatio: 1,
    });
  }

  let dashEndedThisTick = false;
  if (hero.dashWindupRemaining > 0) {
    hero.dashWindupRemaining = Math.max(0, hero.dashWindupRemaining - dt);
    hero.vx = hero.dashDirX * def.dashSpeed * 0.22;
    hero.vy = hero.dashDirY * def.dashSpeed * 0.22;
    if (hero.dashWindupRemaining === 0) {
      hero.vx = hero.dashDirX * def.dashSpeed;
      hero.vy = hero.dashDirY * def.dashSpeed;
      hero.lastSquashEvent = 'dash';
      hero.squashEventId += 1;
    }
  } else if (hero.dashRemaining > 0) {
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
      const exitScale = input.magnitude > 0.1 ? 0.55 : 0.22;
      hero.vx = hero.dashDirX * effectiveMoveSpeed * exitScale;
      hero.vy = hero.dashDirY * effectiveMoveSpeed * exitScale;
      hero.lastSquashEvent = 'dash_land';
      hero.squashEventId += 1;
      dashEndedThisTick = true;
    }
  } else {
    // Smooth exponential acceleration (~0.12s to 95%) & deceleration (~0.10s to stop)
    const targetVx = input.moveX * effectiveMoveSpeed;
    const targetVy = input.moveY * effectiveMoveSpeed;
    const curSpeed = Math.hypot(hero.vx, hero.vy);
    const hasInput = input.magnitude > 0.05;

    let isSharpReversal = false;
    if (hasInput && curSpeed > effectiveMoveSpeed * 0.4) {
      const dot = (hero.vx * input.moveX + hero.vy * input.moveY) / (curSpeed * input.magnitude);
      if (dot < -0.5) {
        isSharpReversal = true;
      }
    }

    if (isSharpReversal) {
      if (!hero.isBrakingTurn) {
        hero.isBrakingTurn = true;
        hero.lastSquashEvent = 'turn_brake';
        hero.squashEventId += 1;
      }
      // Brake toward 0 first before accelerating into opposite direction
      const brakeAlpha = 1 - Math.exp(-dt / 0.022);
      hero.vx += (0 - hero.vx) * brakeAlpha;
      hero.vy += (0 - hero.vy) * brakeAlpha;
    } else {
      hero.isBrakingTurn = false;
      const tau = hasInput ? 0.038 : 0.030;
      const alpha = 1 - Math.exp(-dt / tau);
      hero.vx += (targetVx - hero.vx) * alpha;
      hero.vy += (targetVy - hero.vy) * alpha;
      if (!hasInput && Math.hypot(hero.vx, hero.vy) < 4) {
        hero.vx = 0;
        hero.vy = 0;
      }
    }
  }

  hero.x += hero.vx * dt;
  hero.y += hero.vy * dt;

  hero.speed = Math.hypot(hero.vx, hero.vy);
  hero.speedRatio = clamp(hero.speed / effectiveMoveSpeed, 0, 1);

  const isMoving = hero.speed > 18;
  if (!dashEndedThisTick && hero.dashRemaining <= 0 && hero.dashWindupRemaining <= 0) {
    if (isMoving && !hero.wasMoving) {
      hero.lastSquashEvent = 'start';
      hero.squashEventId += 1;
    } else if (!isMoving && hero.wasMoving) {
      hero.lastSquashEvent = 'stop';
      hero.squashEventId += 1;
    }
  }
  hero.wasMoving = isMoving;

  stepFootGrounding(hero, dt);
}

function stepFootGrounding(hero: HeroSimState, dt: number): void {
  const front = hero.feet.front;
  const back = hero.feet.back;

  if (hero.dashRemaining > 0 || hero.dashWindupRemaining > 0) {
    const dirX = hero.dashDirX;
    const dirY = hero.dashDirY;
    front.worldX = hero.x + dirX * 10;
    front.worldY = hero.y + dirY * 6;
    back.worldX = hero.x - dirX * 14;
    back.worldY = hero.y - dirY * 6;
    front.planted = false;
    back.planted = false;
    front.lift = 6;
    back.lift = 3;
    return;
  }

  if (hero.speed <= 18) {
    // Low speed -> smoothly settle onto grounded stance (no tip-toe jitter)
    const settle = 1 - Math.exp(-dt * 18);
    const fx = hero.x + hero.facing * 4.5;
    const bx = hero.x - hero.facing * 4.5;
    front.worldX += (fx - front.worldX) * settle;
    front.worldY += (hero.y - front.worldY) * settle;
    back.worldX += (bx - back.worldX) * settle;
    back.worldY += (hero.y - back.worldY) * settle;
    front.planted = true;
    back.planted = true;
    front.lift = 0;
    back.lift = 0;
    hero.stepStridePx = 0;
    return;
  }

  const stride = computeStepStrideForSpeed(hero.speed);
  hero.stepStridePx = stride;
  const dirX = hero.vx / hero.speed;
  const dirY = hero.vy / hero.speed;
  const perpX = -dirY;
  const perpY = dirX;

  // Phase advances locked to actual speed / stride
  const omega = (Math.PI * hero.speed) / Math.max(8, stride);
  hero.gaitPhase = (hero.gaitPhase + omega * dt) % (Math.PI * 2);

  const stance = hero.activeStanceFoot === 'front' ? front : back;
  const swing = hero.activeStanceFoot === 'front' ? back : front;
  const lateralSign = hero.activeStanceFoot === 'front' ? -1 : 1;

  // Stance foot stays pinned in world coordinates (0.00px slip!)
  stance.planted = true;
  stance.lift = 0;

  // Swing foot advances from start -> predicted landing spot ahead of hero
  if (swing.planted) {
    swing.planted = false;
    swing.swingProgress = 0;
    swing.startX = swing.worldX;
    swing.startY = swing.worldY;
  }

  const swingRate = hero.speed / Math.max(8, stride);
  swing.swingProgress = Math.min(1, swing.swingProgress + swingRate * dt);

  const stepReach = Math.min(18, stride * 0.52);
  swing.targetX = hero.x + dirX * stepReach + perpX * lateralSign * 4.5;
  swing.targetY = hero.y + dirY * stepReach + perpY * lateralSign * 4.5;

  const u = swing.swingProgress;
  const smoothU = u * u * (3 - 2 * u);
  swing.worldX = swing.startX + (swing.targetX - swing.startX) * smoothU;
  swing.worldY = swing.startY + (swing.targetY - swing.startY) * smoothU;
  swing.lift = Math.sin(u * Math.PI) * (4 + 8 * hero.speedRatio);

  if (u >= 1) {
    // Plant swing foot at exact world target and swap stance foot
    swing.worldX = swing.targetX;
    swing.worldY = swing.targetY;
    swing.planted = true;
    swing.lift = 0;
    swing.swingProgress = 0;

    hero.activeStanceFoot = hero.activeStanceFoot === 'front' ? 'back' : 'front';
    stance.planted = false;
    stance.swingProgress = 0;
    stance.startX = stance.worldX;
    stance.startY = stance.worldY;
  }
}
