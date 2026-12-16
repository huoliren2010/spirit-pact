export class SmoothCamera {
  x = 0;
  y = 0;
  private readonly followSpeed: number;

  constructor(followSpeed = 10.5) {
    this.followSpeed = followSpeed;
  }

  snap(x: number, y: number): void {
    this.x = x;
    this.y = y;
  }

  update(targetX: number, targetY: number, dt: number): void {
    const factor = 1 - Math.exp(-this.followSpeed * Math.max(0, dt));
    this.x += (targetX - this.x) * factor;
    this.y += (targetY - this.y) * factor;
  }
}
