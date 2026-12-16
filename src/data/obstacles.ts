export const PROP_CELL_SIZE = 480;

export const PROP_TEXTURE_KEYS = [
  'prop_torii',
  'prop_stall_lantern',
  'prop_lantern_post',
  'prop_sakura',
  'prop_stone_lantern',
  'prop_stall_takoyaki',
] as const;

export type PropKey = (typeof PROP_TEXTURE_KEYS)[number];

export interface PropSpec {
  key: PropKey;
  scale: number;
  halfWidth: number;
  height: number;
  glowColor: number | null;
  glowScale: number;
  glowOffsetY: number;
  shadowScaleX: number;
  shadowScaleY: number;
  swayAmp: number;
}

export const PROP_SPECS: PropSpec[] = [
  {
    key: 'prop_torii',
    scale: 0.97,
    halfWidth: 92,
    height: 245,
    glowColor: 0xff3d6e,
    glowScale: 1.85,
    glowOffsetY: -46,
    shadowScaleX: 3.4,
    shadowScaleY: 1.4,
    swayAmp: 0,
  },
  {
    key: 'prop_stall_lantern',
    scale: 0.7,
    halfWidth: 82,
    height: 178,
    glowColor: 0xffb347,
    glowScale: 2.1,
    glowOffsetY: -38,
    shadowScaleX: 3.1,
    shadowScaleY: 1.45,
    swayAmp: 0.012,
  },
  {
    key: 'prop_lantern_post',
    scale: 0.79,
    halfWidth: 52,
    height: 184,
    glowColor: 0x3df5ff,
    glowScale: 1.75,
    glowOffsetY: -68,
    shadowScaleX: 1.85,
    shadowScaleY: 1.0,
    swayAmp: 0.024,
  },
  {
    key: 'prop_sakura',
    scale: 1.07,
    halfWidth: 116,
    height: 272,
    glowColor: 0xff6b9d,
    glowScale: 2.15,
    glowOffsetY: -78,
    shadowScaleX: 3.8,
    shadowScaleY: 1.5,
    swayAmp: 0.014,
  },
  {
    key: 'prop_stone_lantern',
    scale: 0.7,
    halfWidth: 32,
    height: 110,
    glowColor: 0xffd36b,
    glowScale: 1.45,
    glowOffsetY: -42,
    shadowScaleX: 1.5,
    shadowScaleY: 0.9,
    swayAmp: 0,
  },
  {
    key: 'prop_stall_takoyaki',
    scale: 0.7,
    halfWidth: 80,
    height: 178,
    glowColor: 0xffa94d,
    glowScale: 2.05,
    glowOffsetY: -38,
    shadowScaleX: 3.1,
    shadowScaleY: 1.45,
    swayAmp: 0.01,
  },
];

export interface ObstacleCircle {
  x: number;
  y: number;
  radius: number;
  propKey: PropKey;
}

export interface CellPropPlacement {
  gx: number;
  gy: number;
  wx: number;
  wy: number;
  specIdx: number;
  spec: PropSpec;
}

export function hash2d(x: number, y: number, seed = 1337): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

export function getPropAtCell(gx: number, gy: number): CellPropPlacement | null {
  if (gx === 0 && gy === 0) return null;
  const spawnRoll = hash2d(gx, gy, 77);
  const isStarterCell = Math.abs(gx) <= 1 && Math.abs(gy) <= 1;
  if (isStarterCell && spawnRoll < 0.28) return null;
  if (!isStarterCell && spawnRoll < 0.48) return null;

  const ox = (hash2d(gx, gy, 101) - 0.5) * 160;
  const oy = (hash2d(gx, gy, 202) - 0.5) * 160;
  const wx = gx * PROP_CELL_SIZE + PROP_CELL_SIZE * 0.5 + ox;
  const wy = gy * PROP_CELL_SIZE + PROP_CELL_SIZE * 0.5 + oy;
  if (Math.hypot(wx, wy) < 200) return null;

  let specIdx = Math.floor(hash2d(gx, gy, 333) * PROP_SPECS.length);
  if (gx === -1 && gy === -1) specIdx = 1;
  else if (gx === 0 && gy === -1) specIdx = 0;
  else if (gx === 1 && gy === -1) specIdx = 3;
  else if (gx === -1 && gy === 0) specIdx = 4;
  else if (gx === 1 && gy === 0) specIdx = 2;
  else if (gx === 0 && gy === 1) specIdx = 5;

  const spec = PROP_SPECS[specIdx % PROP_SPECS.length]!;
  return { gx, gy, wx, wy, specIdx, spec };
}

export function appendPropObstacles(
  placement: CellPropPlacement,
  out: ObstacleCircle[],
): void {
  const { wx, wy, spec } = placement;
  switch (spec.key) {
    case 'prop_torii':
      // Two small pillar bases only, keeping the wide central torii gate open
      out.push({ x: wx - 46, y: wy - 4, radius: 13, propKey: spec.key });
      out.push({ x: wx + 46, y: wy - 4, radius: 13, propKey: spec.key });
      break;
    case 'prop_stall_lantern':
    case 'prop_stall_takoyaki':
      out.push({ x: wx, y: wy - 12, radius: 24, propKey: spec.key });
      break;
    case 'prop_lantern_post':
      out.push({ x: wx, y: wy - 4, radius: 11, propKey: spec.key });
      break;
    case 'prop_sakura':
      out.push({ x: wx, y: wy - 8, radius: 17, propKey: spec.key });
      break;
    case 'prop_stone_lantern':
      out.push({ x: wx, y: wy - 6, radius: 13, propKey: spec.key });
      break;
  }
}

export function queryObstaclesAround(
  x: number,
  y: number,
  range: number,
  out: ObstacleCircle[],
): void {
  out.length = 0;
  const minGx = Math.floor((x - range) / PROP_CELL_SIZE) - 1;
  const maxGx = Math.floor((x + range) / PROP_CELL_SIZE) + 1;
  const minGy = Math.floor((y - range) / PROP_CELL_SIZE) - 1;
  const maxGy = Math.floor((y + range) / PROP_CELL_SIZE) + 1;

  for (let gy = minGy; gy <= maxGy; gy++) {
    for (let gx = minGx; gx <= maxGx; gx++) {
      const p = getPropAtCell(gx, gy);
      if (p) appendPropObstacles(p, out);
    }
  }
}
