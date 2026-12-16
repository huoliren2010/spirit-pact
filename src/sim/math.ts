export interface Vec2 {
  x: number;
  y: number;
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function moveToward(current: number, target: number, maxDelta: number): number {
  const diff = target - current;
  if (Math.abs(diff) <= maxDelta) {
    return target;
  }
  return current + Math.sign(diff) * maxDelta;
}

export interface TwoBoneIKResult {
  joint: Vec2;
  end: Vec2;
}

/**
 * Analytical 2-bone IK solver for leg/arm grounding.
 * bendDir: +1 or -1 determines knee bend side relative to hip->target vector.
 */
export function solveTwoBoneIK(
  rootX: number,
  rootY: number,
  targetX: number,
  targetY: number,
  len1: number,
  len2: number,
  bendDir: 1 | -1 = 1,
): TwoBoneIKResult {
  const dx = targetX - rootX;
  const dy = targetY - rootY;
  const rawDist = Math.hypot(dx, dy);

  const minReach = Math.abs(len1 - len2) + 0.001;
  const maxReach = len1 + len2 - 0.001;
  const dist = clamp(rawDist, minReach, maxReach);

  const baseAngle = rawDist > 1e-5 ? Math.atan2(dy, dx) : Math.PI * 0.5;
  const cosAngle1 = clamp(
    (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist),
    -1,
    1,
  );
  const angle1Offset = Math.acos(cosAngle1) * bendDir;
  const jointAngle = baseAngle + angle1Offset;

  const jointX = rootX + Math.cos(jointAngle) * len1;
  const jointY = rootY + Math.sin(jointAngle) * len1;

  const endX = rootX + Math.cos(baseAngle) * dist;
  const endY = rootY + Math.sin(baseAngle) * dist;

  return {
    joint: { x: jointX, y: jointY },
    end: { x: endX, y: endY },
  };
}
