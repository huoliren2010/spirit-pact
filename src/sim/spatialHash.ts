/**
 * Zero-allocation-in-hot-loop open-addressed / flat-linked spatial hash grid
 * for fast enemy proximity queries and separation.
 */
export class SpatialHash {
  readonly cellSize: number;
  private readonly tableMask: number;
  private readonly cellHeads: Int32Array;
  private readonly nextNode: Int32Array;
  private readonly nodeEntityId: Int32Array;
  private readonly cellKeyX: Int32Array;
  private readonly cellKeyY: Int32Array;
  private readonly cellEpoch: Int32Array;
  private epoch = 1;
  private nodeCount = 0;

  constructor(cellSize = 64, maxEntities = 2048, tablePowerOfTwo = 4096) {
    this.cellSize = cellSize;
    this.tableMask = tablePowerOfTwo - 1;
    this.cellHeads = new Int32Array(tablePowerOfTwo);
    this.cellHeads.fill(-1);
    this.cellKeyX = new Int32Array(maxEntities);
    this.cellKeyY = new Int32Array(maxEntities);
    this.nextNode = new Int32Array(maxEntities);
    this.nodeEntityId = new Int32Array(maxEntities);
    this.cellEpoch = new Int32Array(tablePowerOfTwo);
  }

  private hashBucket(cx: number, cy: number): number {
    const h = ((cx * 73856093) ^ (cy * 19349663)) & this.tableMask;
    return h;
  }

  clear(): void {
    this.epoch += 1;
    this.nodeCount = 0;
    if (this.epoch > 0x3fffffff) {
      this.cellEpoch.fill(0);
      this.epoch = 1;
    }
  }

  insert(entityId: number, x: number, y: number): void {
    if (this.nodeCount >= this.nodeEntityId.length) return;
    const cx = Math.floor(x / this.cellSize);
    const cy = Math.floor(y / this.cellSize);
    const bucket = this.hashBucket(cx, cy);

    const head = this.cellEpoch[bucket] === this.epoch ? this.cellHeads[bucket]! : -1;
    const idx = this.nodeCount++;
    this.nodeEntityId[idx] = entityId;
    this.cellKeyX[idx] = cx;
    this.cellKeyY[idx] = cy;
    this.nextNode[idx] = head;
    this.cellHeads[bucket] = idx;
    this.cellEpoch[bucket] = this.epoch;
  }

  queryRadius(
    x: number,
    y: number,
    radius: number,
    getX: (id: number) => number,
    getY: (id: number) => number,
    outIds: number[],
  ): number {
    outIds.length = 0;
    const minCx = Math.floor((x - radius) / this.cellSize);
    const maxCx = Math.floor((x + radius) / this.cellSize);
    const minCy = Math.floor((y - radius) / this.cellSize);
    const maxCy = Math.floor((y + radius) / this.cellSize);
    const rSq = radius * radius;

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this.hashBucket(cx, cy);
        if (this.cellEpoch[bucket] !== this.epoch) continue;

        let node = this.cellHeads[bucket]!;
        while (node !== -1) {
          if (this.cellKeyX[node] === cx && this.cellKeyY[node] === cy) {
            const id = this.nodeEntityId[node]!;
            const dx = getX(id) - x;
            const dy = getY(id) - y;
            if (dx * dx + dy * dy <= rSq) {
              outIds.push(id);
            }
          }
          node = this.nextNode[node]!;
        }
      }
    }

    return outIds.length;
  }

  findNearest(
    x: number,
    y: number,
    maxRadius: number,
    getX: (id: number) => number,
    getY: (id: number) => number,
  ): number {
    const minCx = Math.floor((x - maxRadius) / this.cellSize);
    const maxCx = Math.floor((x + maxRadius) / this.cellSize);
    const minCy = Math.floor((y - maxRadius) / this.cellSize);
    const maxCy = Math.floor((y + maxRadius) / this.cellSize);

    let bestId = -1;
    let bestDistSq = maxRadius * maxRadius;

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this.hashBucket(cx, cy);
        if (this.cellEpoch[bucket] !== this.epoch) continue;

        let node = this.cellHeads[bucket]!;
        while (node !== -1) {
          if (this.cellKeyX[node] === cx && this.cellKeyY[node] === cy) {
            const id = this.nodeEntityId[node]!;
            const dx = getX(id) - x;
            const dy = getY(id) - y;
            const dSq = dx * dx + dy * dy;
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              bestId = id;
            }
          }
          node = this.nextNode[node]!;
        }
      }
    }

    return bestId;
  }
}
