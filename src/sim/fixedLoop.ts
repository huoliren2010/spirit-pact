export const FIXED_HZ = 60;
export const FIXED_DT = 1 / FIXED_HZ;
export const DEFAULT_MAX_FRAME_DT = 0.25;

export interface StepResult {
  ticks: number;
  alpha: number;
}

export class FixedStepAccumulator {
  private accumulator = 0;
  private totalTicks = 0;
  readonly fixedDt: number;
  readonly maxFrameDt: number;

  constructor(fixedDt = FIXED_DT, maxFrameDt = DEFAULT_MAX_FRAME_DT) {
    this.fixedDt = fixedDt;
    this.maxFrameDt = maxFrameDt;
  }

  advance(frameDtSeconds: number, onTick: (dt: number) => void): StepResult {
    const safeDt =
      Number.isFinite(frameDtSeconds) && frameDtSeconds > 0
        ? Math.min(frameDtSeconds, this.maxFrameDt)
        : 0;

    this.accumulator += safeDt;
    let ticks = 0;

    while (this.accumulator + 1e-9 >= this.fixedDt) {
      onTick(this.fixedDt);
      this.accumulator = Math.max(0, this.accumulator - this.fixedDt);
      ticks += 1;
      this.totalTicks += 1;
    }

    const alpha = this.accumulator / this.fixedDt;
    return { ticks, alpha };
  }

  get alpha(): number {
    return this.accumulator / this.fixedDt;
  }

  get ticks(): number {
    return this.totalTicks;
  }

  reset(): void {
    this.accumulator = 0;
    this.totalTicks = 0;
  }
}
