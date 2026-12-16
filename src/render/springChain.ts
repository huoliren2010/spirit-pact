import type { Vec2 } from '../sim/math.ts';

export interface SpringNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/**
 * Multi-segment damped spring chain in world space for hair strands, ribbons, and hakama hems.
 */
export class SpringChain {
  readonly nodes: SpringNode[];
  private readonly segmentLength: number;
  private readonly stiffness: number;
  private readonly damping: number;
  private readonly gravityY: number;

  constructor(
    segments: number,
    segmentLength: number,
    stiffness = 190,
    damping = 14,
    gravityY = 180,
  ) {
    this.segmentLength = segmentLength;
    this.stiffness = stiffness;
    this.damping = damping;
    this.gravityY = gravityY;
    this.nodes = Array.from({ length: segments + 1 }, (_, i) => ({
      x: 0,
      y: i * segmentLength,
      vx: 0,
      vy: 0,
    }));
  }

  reset(anchorX: number, anchorY: number, dirX = -1): void {
    for (let i = 0; i < this.nodes.length; i++) {
      const node = this.nodes[i]!;
      node.x = anchorX + dirX * i * (this.segmentLength * 0.25);
      node.y = anchorY + i * this.segmentLength;
      node.vx = 0;
      node.vy = 0;
    }
  }

  update(
    anchorX: number,
    anchorY: number,
    windX: number,
    windY: number,
    dt: number,
  ): void {
    const clampedDt = Math.min(Math.max(dt, 0), 0.05);
    if (clampedDt <= 0) return;

    const root = this.nodes[0]!;
    root.x = anchorX;
    root.y = anchorY;
    root.vx = 0;
    root.vy = 0;

    for (let i = 1; i < this.nodes.length; i++) {
      const prev = this.nodes[i - 1]!;
      const curr = this.nodes[i]!;

      // Rest offset below and trailing behind wind/motion
      const restX = prev.x + windX * 0.015;
      const restY = prev.y + this.segmentLength;

      const fx = (restX - curr.x) * this.stiffness + windX * 0.45 - curr.vx * this.damping;
      const fy =
        (restY - curr.y) * this.stiffness +
        this.gravityY +
        windY * 0.35 -
        curr.vy * this.damping;

      curr.vx += fx * clampedDt;
      curr.vy += fy * clampedDt;
      curr.x += curr.vx * clampedDt;
      curr.y += curr.vy * clampedDt;

      // Distance constraint to prevent over-stretching during dashes
      const dx = curr.x - prev.x;
      const dy = curr.y - prev.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 1e-4) {
        const targetDist = this.segmentLength;
        const correction = (dist - targetDist) / dist;
        curr.x -= dx * correction * 0.82;
        curr.y -= dy * correction * 0.82;
      }
    }
  }

  getPoints(): Vec2[] {
    return this.nodes.map((n) => ({ x: n.x, y: n.y }));
  }
}
