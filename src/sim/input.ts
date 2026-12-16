import type { Vec2 } from './math.ts';

export interface RawInputAxes {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  joyX: number;
  joyY: number;
  dashPressed: boolean;
  ultPressed?: boolean;
}

export interface NormalizedInput {
  moveX: number;
  moveY: number;
  magnitude: number;
  dash: boolean;
  ult?: boolean;
}

/**
 * Normalizes any 2D input vector:
 * - Preserves analog magnitude in (0, 1]
 * - Clamps vectors with length > 1 onto the unit circle (e.g. diagonal keyboard W+D)
 * - Snaps tiny noise below epsilon to zero
 */
export function normalizeInputVector(x: number, y: number, epsilon = 1e-4): Vec2 & { magnitude: number } {
  const len = Math.hypot(x, y);
  if (len <= epsilon || !Number.isFinite(len)) {
    return { x: 0, y: 0, magnitude: 0 };
  }
  if (len > 1) {
    return { x: x / len, y: y / len, magnitude: 1 };
  }
  return { x, y, magnitude: len };
}

export function combineInputAxes(raw: RawInputAxes): NormalizedInput {
  const keyX = (raw.right ? 1 : 0) - (raw.left ? 1 : 0);
  const keyY = (raw.down ? 1 : 0) - (raw.up ? 1 : 0);

  const combinedX = keyX + raw.joyX;
  const combinedY = keyY + raw.joyY;
  const norm = normalizeInputVector(combinedX, combinedY);

  return {
    moveX: norm.x,
    moveY: norm.y,
    magnitude: norm.magnitude,
    dash: raw.dashPressed,
    ult: Boolean(raw.ultPressed),
  };
}
