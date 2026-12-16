#!/usr/bin/env node
/**
 * Batch-exports 7 pixelfx effects recolored into the Spirit Pact "Night Blue + Crimson / Neon Cyan / Gold"
 * palette, shelf-packs all frames into a single sprite atlas, and converts to WebP (<=1.2MB).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PIXELFX_ROOT = '/Users/huoliren/.local/share/pixelfx';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(PROJECT_ROOT, 'assets', 'atlas');

const { loadEffect, renderFrames } = await import(
  path.join(PIXELFX_ROOT, 'tools', 'lib', 'fxlib.mjs')
);
const { encodePNG } = await import(path.join(PIXELFX_ROOT, 'tools', 'lib', 'png.mjs'));

const FX_SPECS = [
  {
    key: 'hit',
    id: 'impacts/hit-spark',
    fps: 18,
    options: {
      palette: ['#0b0f1f', '#6b1236', '#ff3d6e', '#ff7a99', '#ffd36b', '#fff2c2', '#ffffff'],
      height: 16,
      aim: 0.1,
      seed: 4,
    },
  },
  {
    key: 'death',
    id: 'spawn/poof',
    fps: 14,
    options: {
      palette: ['#0b0f1f', '#271b4a', '#7e22ce', '#ff3d6e', '#3df5ff', '#ffffff'],
      stars: ['#ffd36b', '#3df5ff', '#ffffff'],
      seed: 21,
    },
  },
  {
    key: 'pickup',
    id: 'pickups/collect-burst',
    fps: 15,
    options: {
      palette: [
        '#0b0f1f',
        '#13294b',
        '#1e4e79',
        '#2894b8',
        '#3df5ff',
        '#9dfaff',
        '#ffd36b',
        '#ffffff',
      ],
      seed: 3,
    },
  },
  {
    key: 'levelup',
    id: 'ui/level-up',
    fps: 12,
    options: {
      palette: [
        '#0b0f1f',
        '#4a1129',
        '#a31947',
        '#ff3d6e',
        '#ffa94d',
        '#ffd36b',
        '#fff3b0',
        '#ffffff',
      ],
      text: 'LEVEL UP!',
      seed: 5,
    },
  },
  {
    key: 'fire_burst',
    id: 'fire/fire-ring',
    fps: 12,
    options: {
      palette: [
        '#0b0f1f',
        '#4a0e29',
        '#9d174d',
        '#e11d48',
        '#ff3d6e',
        '#ff8a3d',
        '#ffd36b',
        '#fff3b0',
        '#ffffff',
      ],
      reach: 68,
      seed: 6,
    },
  },
  {
    key: 'lightning',
    id: 'lightning/zap-hit',
    fps: 16,
    options: {
      palette: [
        '#0b0f1f',
        '#172554',
        '#1d4ed8',
        '#2563eb',
        '#3df5ff',
        '#9bf6ff',
        '#e0f2fe',
        '#ffffff',
      ],
      seed: 3,
    },
  },
  {
    key: 'dash',
    id: 'status/haste',
    fps: 15,
    options: {
      palette: ['#0b0f1f', '#1e2952', '#2563eb', '#3df5ff', '#ff3d6e', '#ffd36b', '#ffffff'],
      dust: '#3df5ff',
      seed: 4,
    },
  },
];

function trimBounds(rgba, w, h) {
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = rgba[(y * w + x) * 4 + 3];
      if (a > 2) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) {
    return { x: 0, y: 0, w: 1, h: 1, empty: true };
  }
  return {
    x: minX,
    y: minY,
    w: maxX - minX + 1,
    h: maxY - minY + 1,
    empty: false,
  };
}

fs.mkdirSync(OUT_DIR, { recursive: true });

const items = [];
const animGroups = {};

for (const spec of FX_SPECS) {
  const fx = await loadEffect(spec.id);
  const rendered = renderFrames(fx, {
    fps: spec.fps,
    bg: 'none',
    actor: false,
    options: spec.options,
  });

  const frameNames = [];
  for (let i = 0; i < rendered.frames.length; i++) {
    const f = rendered.frames[i];
    const bounds = trimBounds(f.clear, rendered.w, rendered.h);
    const frameName = `${spec.key}_${String(i).padStart(2, '0')}`;
    frameNames.push(frameName);
    items.push({
      name: frameName,
      srcW: rendered.w,
      srcH: rendered.h,
      originX: fx.meta.origin[0],
      originY: fx.meta.origin[1],
      bounds,
      rgba: f.clear,
    });
  }
  animGroups[spec.key] = frameNames;
  console.log(`Exported ${spec.key} (${spec.id}): ${rendered.frames.length} frames @ ${spec.fps}fps`);
}

// Sort tallest first for compact shelf packing
const sorted = [...items].sort((a, b) => b.bounds.h - a.bounds.h || b.bounds.w - a.bounds.w);
const ATLAS_W = 1024;
const PAD = 2;

let curX = PAD;
let curY = PAD;
let rowH = 0;

for (const item of sorted) {
  const pw = item.bounds.w;
  const ph = item.bounds.h;
  if (curX + pw + PAD > ATLAS_W) {
    curX = PAD;
    curY += rowH + PAD;
    rowH = 0;
  }
  item.atlasX = curX;
  item.atlasY = curY;
  curX += pw + PAD;
  if (ph > rowH) rowH = ph;
}

const rawH = curY + rowH + PAD;
const ATLAS_H = Math.pow(2, Math.ceil(Math.log2(Math.max(64, rawH))));
const atlasRgba = new Uint8ClampedArray(ATLAS_W * ATLAS_H * 4);

const framesJson = {};
for (const item of items) {
  const { bounds, rgba, srcW, originX, originY } = item;
  if (!bounds.empty) {
    for (let dy = 0; dy < bounds.h; dy++) {
      const sy = bounds.y + dy;
      const ty = item.atlasY + dy;
      for (let dx = 0; dx < bounds.w; dx++) {
        const sx = bounds.x + dx;
        const tx = item.atlasX + dx;
        const si = (sy * srcW + sx) * 4;
        const ti = (ty * ATLAS_W + tx) * 4;
        atlasRgba[ti] = rgba[si];
        atlasRgba[ti + 1] = rgba[si + 1];
        atlasRgba[ti + 2] = rgba[si + 2];
        atlasRgba[ti + 3] = rgba[si + 3];
      }
    }
  }

  framesJson[item.name] = {
    frame: { x: item.atlasX, y: item.atlasY, w: bounds.w, h: bounds.h },
    rotated: false,
    trimmed: true,
    spriteSourceSize: { x: bounds.x, y: bounds.y, w: bounds.w, h: bounds.h },
    sourceSize: { w: srcW, h: item.srcH },
    anchor: {
      x: Number((originX / srcW).toFixed(4)),
      y: Number((originY / item.srcH).toFixed(4)),
    },
  };
}

const pngPath = path.join(OUT_DIR, 'fx-atlas.png');
const webpPath = path.join(OUT_DIR, 'fx-atlas.webp');
const jsonPath = path.join(OUT_DIR, 'fx-atlas.json');

fs.writeFileSync(pngPath, encodePNG(ATLAS_W, ATLAS_H, atlasRgba));
execFileSync('ffmpeg', [
  '-y',
  '-i',
  pngPath,
  '-c:v',
  'libwebp',
  '-lossless',
  '1',
  '-compression_level',
  '6',
  webpPath,
], { stdio: 'ignore' });
fs.unlinkSync(pngPath);

const atlasJson = {
  frames: framesJson,
  animations: animGroups,
  meta: {
    app: 'spirit-pact-export-fx',
    version: '1.0',
    image: 'fx-atlas.webp',
    format: 'RGBA8888',
    size: { w: ATLAS_W, h: ATLAS_H },
    scale: '1',
  },
};
fs.writeFileSync(jsonPath, JSON.stringify(atlasJson));

const webpSizeKb = (fs.statSync(webpPath).size / 1024).toFixed(2);
const jsonSizeKb = (fs.statSync(jsonPath).size / 1024).toFixed(2);
console.log(
  `Packed fx-atlas: ${ATLAS_W}x${ATLAS_H}, ${items.length} frames -> fx-atlas.webp (${webpSizeKb} KB), fx-atlas.json (${jsonSizeKb} KB)`,
);
