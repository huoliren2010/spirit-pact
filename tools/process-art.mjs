#!/usr/bin/env node
/**
 * M5 Art & VFX Pipeline:
 * 1. Green-screen chroma-key + despill + 1px feathering on AI-generated JPGs
 * 2. Connected-component / grid cropping + area-averaged 2x scaling
 * 3. Combines hero parts, enemies (+white flash), boss (+white flash), props,
 *    combat projectiles/gems, and 7 pixelfx animations into one main-atlas.webp + json (<=1.5MB)
 * 4. Produces seamless floor-tile.webp (<=200KB) and hero-feiyin-portrait.webp (<=80KB)
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PIXELFX_ROOT = '/Users/huoliren/.local/share/pixelfx';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const ART_DIR = path.join(PROJECT_ROOT, 'assets', 'src', 'art');
const OUT_DIR = path.join(PROJECT_ROOT, 'assets', 'atlas');

const { loadEffect, renderFrames } = await import(
  path.join(PIXELFX_ROOT, 'tools', 'lib', 'fxlib.mjs')
);
const { encodePNG } = await import(path.join(PIXELFX_ROOT, 'tools', 'lib', 'png.mjs'));

fs.mkdirSync(OUT_DIR, { recursive: true });

function probeSize(filePath) {
  const out = execFileSync(
    'ffprobe',
    ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', filePath],
    { encoding: 'utf8' },
  ).trim();
  const [w, h] = out.split('x').map(Number);
  return { w, h };
}

function decodeImage(filePath) {
  const { w, h } = probeSize(filePath);
  const buf = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', filePath, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  return { w, h, rgba: new Uint8ClampedArray(buf) };
}

function encodeWebp(rgba, w, h, outPath, quality = 88, lossless = false) {
  const tmpPng = path.join(os.tmpdir(), `spirit_pact_${Date.now()}_${Math.random().toString(36).slice(2)}.png`);
  fs.writeFileSync(tmpPng, encodePNG(w, h, rgba));
  const args = lossless
    ? ['-y', '-i', tmpPng, '-c:v', 'libwebp', '-lossless', '1', '-compression_level', '6', outPath]
    : ['-y', '-i', tmpPng, '-c:v', 'libwebp', '-quality', String(quality), '-alpha_quality', '96', '-compression_level', '6', outPath];
  execFileSync('ffmpeg', args, { stdio: 'ignore' });
  fs.unlinkSync(tmpPng);
}

/**
 * Chroma-key bright green background (#00FF00) with despill and 1px edge feathering.
 */
function chromaKeyAndDespill(rgba, w, h, opts = {}) {
  const hardExcess = opts.hardExcess ?? 46;
  const softExcess = opts.softExcess ?? 20;
  const minGreen = opts.minGreen ?? 78;
  const out = new Uint8ClampedArray(rgba);

  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    const r = out[idx];
    const g = out[idx + 1];
    const b = out[idx + 2];
    const maxRB = r > b ? r : b;
    const gExcess = g - maxRB;

    if (g >= minGreen && gExcess >= hardExcess) {
      out[idx + 3] = 0;
      out[idx] = 0;
      out[idx + 1] = 0;
      out[idx + 2] = 0;
    } else if (g >= minGreen - 14 && gExcess > softExcess) {
      const t = (gExcess - softExcess) / (hardExcess - softExcess);
      const alpha = Math.max(0, Math.min(255, Math.round(255 * (1 - t))));
      out[idx + 3] = alpha;
      // Despill green channel toward max(R, B)
      out[idx + 1] = Math.min(g, maxRB + 6);
    } else if (gExcess > 12) {
      // Subtle interior despill for JPEG edge compression artifacts
      out[idx + 1] = Math.min(g, maxRB + 10);
    }
  }

  // Remove isolated tiny green-residue specks (< 35 pixels)
  const visited = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const compPixels = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const start = y * w + x;
      if (visited[start] || out[start * 4 + 3] <= 8) continue;
      let sp = 0;
      stack[sp++] = start;
      visited[start] = 1;
      compPixels.length = 0;

      while (sp > 0) {
        const cur = stack[--sp];
        compPixels.push(cur);
        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (cx > 0 && !visited[cur - 1] && out[(cur - 1) * 4 + 3] > 8) {
          visited[cur - 1] = 1;
          stack[sp++] = cur - 1;
        }
        if (cx + 1 < w && !visited[cur + 1] && out[(cur + 1) * 4 + 3] > 8) {
          visited[cur + 1] = 1;
          stack[sp++] = cur + 1;
        }
        if (cy > 0 && !visited[cur - w] && out[(cur - w) * 4 + 3] > 8) {
          visited[cur - w] = 1;
          stack[sp++] = cur - w;
        }
        if (cy + 1 < h && !visited[cur + w] && out[(cur + w) * 4 + 3] > 8) {
          visited[cur + w] = 1;
          stack[sp++] = cur + w;
        }
      }

      if (compPixels.length < 35) {
        for (const p of compPixels) {
          out[p * 4] = 0;
          out[p * 4 + 1] = 0;
          out[p * 4 + 2] = 0;
          out[p * 4 + 3] = 0;
        }
      }
    }
  }

  // 1px edge feathering + boundary despill
  const alphaCopy = new Uint8ClampedArray(w * h);
  for (let i = 0; i < w * h; i++) alphaCopy[i] = out[i * 4 + 3];

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const a = alphaCopy[p];
      if (a === 0) continue;
      const aL = alphaCopy[p - 1];
      const aR = alphaCopy[p + 1];
      const aU = alphaCopy[p - w];
      const aD = alphaCopy[p + w];
      if (aL === 0 || aR === 0 || aU === 0 || aD === 0) {
        const idx = p * 4;
        const avg = (aL + aR + aU + aD) * 0.25;
        out[idx + 3] = Math.round(a * 0.72 + avg * 0.28);
        const maxRB = Math.max(out[idx], out[idx + 2]);
        out[idx + 1] = Math.min(out[idx + 1], maxRB);
      }
    }
  }

  return out;
}

function cropRegion(rgba, srcW, x0, y0, w, h) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = y0 + y;
    for (let x = 0; x < w; x++) {
      const sx = x0 + x;
      const si = (sy * srcW + sx) * 4;
      const di = (y * w + x) * 4;
      out[di] = rgba[si];
      out[di + 1] = rgba[si + 1];
      out[di + 2] = rgba[si + 2];
      out[di + 3] = rgba[si + 3];
    }
  }
  return out;
}

function trimOpaqueBounds(rgba, w, h, pad = 2) {
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rgba[(y * w + x) * 4 + 3] > 6) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return { x: 0, y: 0, w: 1, h: 1, srcW: w, srcH: h, rgba: new Uint8ClampedArray(4) };
  const x0 = Math.max(0, minX - pad);
  const y0 = Math.max(0, minY - pad);
  const x1 = Math.min(w - 1, maxX + pad);
  const y1 = Math.min(h - 1, maxY + pad);
  const cw = x1 - x0 + 1;
  const ch = y1 - y0 + 1;
  return { x: x0, y: y0, w: cw, h: ch, srcW: w, srcH: h, rgba: cropRegion(rgba, w, x0, y0, cw, ch) };
}

/**
 * Connected-component extractor sorted left-to-right (used for enemies_sheet.jpg).
 */
function extractComponentsLR(rgba, w, h, minArea = 500, pad = 2) {
  const visited = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const comps = [];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const start = y * w + x;
      if (visited[start] || rgba[start * 4 + 3] <= 8) continue;
      let sp = 0;
      stack[sp++] = start;
      visited[start] = 1;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let area = 0;
      const pixels = [];

      while (sp > 0) {
        const cur = stack[--sp];
        pixels.push(cur);
        area += 1;
        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        if (cx > 0 && !visited[cur - 1] && rgba[(cur - 1) * 4 + 3] > 8) {
          visited[cur - 1] = 1;
          stack[sp++] = cur - 1;
        }
        if (cx + 1 < w && !visited[cur + 1] && rgba[(cur + 1) * 4 + 3] > 8) {
          visited[cur + 1] = 1;
          stack[sp++] = cur + 1;
        }
        if (cy > 0 && !visited[cur - w] && rgba[(cur - w) * 4 + 3] > 8) {
          visited[cur - w] = 1;
          stack[sp++] = cur - w;
        }
        if (cy + 1 < h && !visited[cur + w] && rgba[(cur + w) * 4 + 3] > 8) {
          visited[cur + w] = 1;
          stack[sp++] = cur + w;
        }
      }

      if (area >= minArea) {
        comps.push({
          minX,
          maxX,
          minY,
          maxY,
          centerX: (minX + maxX) * 0.5,
          pixels,
        });
      }
    }
  }

  // Merge only sub-islands whose horizontal bounding boxes strictly overlap (same character)
  comps.sort((a, b) => a.centerX - b.centerX);
  const merged = [];
  for (const c of comps) {
    const prev = merged[merged.length - 1];
    if (prev && c.minX <= prev.maxX - 4) {
      prev.minX = Math.min(prev.minX, c.minX);
      prev.maxX = Math.max(prev.maxX, c.maxX);
      prev.minY = Math.min(prev.minY, c.minY);
      prev.maxY = Math.max(prev.maxY, c.maxY);
      prev.centerX = (prev.minX + prev.maxX) * 0.5;
      prev.pixels.push(...c.pixels);
    } else {
      merged.push({ ...c, pixels: [...c.pixels] });
    }
  }

  return merged.map((c) => {
    const x0 = Math.max(0, c.minX - pad);
    const y0 = Math.max(0, c.minY - pad);
    const x1 = Math.min(w - 1, c.maxX + pad);
    const y1 = Math.min(h - 1, c.maxY + pad);
    const cw = x1 - x0 + 1;
    const ch = y1 - y0 + 1;
    const out = new Uint8ClampedArray(cw * ch * 4);
    for (const p of c.pixels) {
      const px = p % w;
      const py = (p - px) / w;
      const dx = px - x0;
      const dy = py - y0;
      const si = p * 4;
      const di = (dy * cw + dx) * 4;
      out[di] = rgba[si];
      out[di + 1] = rgba[si + 1];
      out[di + 2] = rgba[si + 2];
      out[di + 3] = rgba[si + 3];
    }
    return { w: cw, h: ch, rgba: out };
  });
}

/**
 * Area-averaged / bilinear downsampler with premultiplied alpha so dark outlines never bleed.
 */
function resizeRgba(src, sw, sh, dw, dh) {
  const dst = new Uint8ClampedArray(dw * dh * 4);
  const scaleX = sw / dw;
  const scaleY = sh / dh;

  for (let dy = 0; dy < dh; dy++) {
    const sy0 = dy * scaleY;
    const sy1 = (dy + 1) * scaleY;
    const iy0 = Math.floor(sy0);
    const iy1 = Math.min(sh - 1, Math.floor(sy1));

    for (let dx = 0; dx < dw; dx++) {
      const sx0 = dx * scaleX;
      const sx1 = (dx + 1) * scaleX;
      const ix0 = Math.floor(sx0);
      const ix1 = Math.min(sw - 1, Math.floor(sx1));

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;
      let weightSum = 0;

      for (let sy = iy0; sy <= iy1; sy++) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
        if (wy <= 0) continue;
        for (let sx = ix0; sx <= ix1; sx++) {
          const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
          if (wx <= 0) continue;
          const wt = wx * wy;
          const si = (sy * sw + sx) * 4;
          const a = src[si + 3] / 255;
          sumR += src[si] * a * wt;
          sumG += src[si + 1] * a * wt;
          sumB += src[si + 2] * a * wt;
          sumA += src[si + 3] * wt;
          weightSum += wt;
        }
      }

      const di = (dy * dw + dx) * 4;
      if (weightSum > 0 && sumA > 0) {
        const avgA = sumA / weightSum;
        const norm = avgA / 255;
        dst[di] = Math.min(255, Math.round(sumR / weightSum / norm));
        dst[di + 1] = Math.min(255, Math.round(sumG / weightSum / norm));
        dst[di + 2] = Math.min(255, Math.round(sumB / weightSum / norm));
        dst[di + 3] = Math.min(255, Math.round(avgA));
      }
    }
  }
  return dst;
}

function scaleToMaxDim(sprite, maxDim) {
  const curMax = Math.max(sprite.w, sprite.h);
  if (curMax <= maxDim) return sprite;
  const ratio = maxDim / curMax;
  const dw = Math.max(1, Math.round(sprite.w * ratio));
  const dh = Math.max(1, Math.round(sprite.h * ratio));
  return { w: dw, h: dh, rgba: resizeRgba(sprite.rgba, sprite.w, sprite.h, dw, dh) };
}

function makeWhiteFlashSilhouette(sprite) {
  const out = new Uint8ClampedArray(sprite.rgba.length);
  for (let i = 0; i < sprite.w * sprite.h; i++) {
    const idx = i * 4;
    const a = sprite.rgba[idx + 3];
    if (a > 0) {
      out[idx] = 255;
      out[idx + 1] = 255;
      out[idx + 2] = 255;
      out[idx + 3] = a;
    }
  }
  return { w: sprite.w, h: sprite.h, rgba: out };
}

/**
 * Adds a thin crisp deep-indigo outline (#080a16) around sprite edges for high foreground contrast.
 */
function addDarkOutline(sprite, pad = 2, outlineRgb = [8, 10, 22]) {
  const nw = sprite.w + pad * 2;
  const nh = sprite.h + pad * 2;
  const out = new Uint8ClampedArray(nw * nh * 4);

  // Copy original shifted by (pad, pad)
  for (let y = 0; y < sprite.h; y++) {
    for (let x = 0; x < sprite.w; x++) {
      const si = (y * sprite.w + x) * 4;
      const di = ((y + pad) * nw + (x + pad)) * 4;
      out[di] = sprite.rgba[si];
      out[di + 1] = sprite.rgba[si + 1];
      out[di + 2] = sprite.rgba[si + 2];
      out[di + 3] = sprite.rgba[si + 3];
    }
  }

  // Paint outline behind transparent/semi-transparent pixels within `pad` radius of opaque pixels
  const srcAlpha = new Uint8ClampedArray(nw * nh);
  for (let i = 0; i < nw * nh; i++) srcAlpha[i] = out[i * 4 + 3];

  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      const idx = (y * nw + x) * 4;
      const curA = srcAlpha[y * nw + x];
      if (curA >= 220) continue;

      let maxNeighborA = 0;
      for (let oy = -pad; oy <= pad; oy++) {
        const ny = y + oy;
        if (ny < 0 || ny >= nh) continue;
        for (let ox = -pad; ox <= pad; ox++) {
          const nx = x + ox;
          if (nx < 0 || nx >= nw) continue;
          if (ox * ox + oy * oy > pad * pad + 1) continue;
          const na = srcAlpha[ny * nw + nx];
          if (na > maxNeighborA) maxNeighborA = na;
        }
      }

      if (maxNeighborA > 60) {
        const outA = Math.min(240, Math.round(maxNeighborA * 0.92));
        if (curA === 0) {
          out[idx] = outlineRgb[0];
          out[idx + 1] = outlineRgb[1];
          out[idx + 2] = outlineRgb[2];
          out[idx + 3] = outA;
        } else {
          const fg = curA / 255;
          const bg = (1 - fg) * (outA / 255);
          const totalA = fg + bg;
          if (totalA > 0) {
            out[idx] = Math.round((out[idx] * fg + outlineRgb[0] * bg) / totalA);
            out[idx + 1] = Math.round((out[idx + 1] * fg + outlineRgb[1] * bg) / totalA);
            out[idx + 2] = Math.round((out[idx + 2] * fg + outlineRgb[2] * bg) / totalA);
            out[idx + 3] = Math.round(Math.min(255, totalA * 255));
          }
        }
      }
    }
  }
  return { w: nw, h: nh, rgba: out };
}

// ---------------------------------------------------------------------------
// 1. Process Hero 12 Parts (hero_feiyin_parts.jpg, 4x3 grid -> 2x scale ~220px hero height)
// ---------------------------------------------------------------------------
const heroPartsImg = decodeImage(path.join(ART_DIR, 'hero_feiyin_parts.jpg'));
const heroKeyed = chromaKeyAndDespill(heroPartsImg.rgba, heroPartsImg.w, heroPartsImg.h);

const HERO_PART_NAMES = [
  ['hero_head', 'hero_ponytail', 'hero_torso', 'hero_hakama'],
  ['hero_arm_r_upper', 'hero_arm_r_fore', 'hero_arm_l_upper', 'hero_arm_l_talisman'],
  ['hero_flap_a', 'hero_leg_a', 'hero_flap_b', 'hero_leg_b'],
];
// Scale proportions so assembled puppet stands ~220px tall in 2x atlas (= 110px in world space)
const HERO_TARGET_MAX = {
  hero_head: 74,
  hero_ponytail: 108,
  hero_torso: 82,
  hero_hakama: 96,
  hero_arm_r_upper: 74,
  hero_arm_r_fore: 60,
  hero_arm_l_upper: 74,
  hero_arm_l_talisman: 68,
  hero_flap_a: 74,
  hero_leg_a: 70,
  hero_flap_b: 72,
  hero_leg_b: 70,
};

const atlasItems = [];
const animGroups = {};

const cellW = Math.floor(heroPartsImg.w / 4);
const cellH = Math.floor(heroPartsImg.h / 3);
for (let row = 0; row < 3; row++) {
  for (let col = 0; col < 4; col++) {
    const name = HERO_PART_NAMES[row][col];
    const cellRgba = cropRegion(heroKeyed, heroPartsImg.w, col * cellW, row * cellH, cellW, cellH);
    const trimmed = trimOpaqueBounds(cellRgba, cellW, cellH, 2);
    const scaled = addDarkOutline(scaleToMaxDim(trimmed, HERO_TARGET_MAX[name]), 1);
    atlasItems.push({
      name,
      w: scaled.w,
      h: scaled.h,
      rgba: scaled.rgba,
      anchorX: 0.5,
      anchorY: 0.5,
    });
    console.log(`Extracted ${name}: ${trimmed.w}x${trimmed.h} -> ${scaled.w}x${scaled.h}`);
  }
}

// ---------------------------------------------------------------------------
// 2. Process 4 Enemies (enemies_sheet.jpg -> connected components left to right)
// ---------------------------------------------------------------------------
const enemiesImg = decodeImage(path.join(ART_DIR, 'enemies_sheet.jpg'));
const enemiesKeyed = chromaKeyAndDespill(enemiesImg.rgba, enemiesImg.w, enemiesImg.h, {
  hardExcess: 42,
  softExcess: 18,
});
const ENEMY_NAMES = ['enemy_lantern', 'enemy_umbrella', 'enemy_kappa', 'enemy_wisp'];

function splitByValleys(rgba, w, h, approxSplits) {
  const colCounts = new Int32Array(w);
  for (let x = 0; x < w; x++) {
    let c = 0;
    for (let y = 0; y < h; y++) {
      if (rgba[(y * w + x) * 4 + 3] > 24) c++;
    }
    colCounts[x] = c;
  }

  const cuts = [0];
  for (const approx of approxSplits) {
    let bestX = approx;
    let bestVal = Infinity;
    for (let x = Math.max(1, approx - 70); x <= Math.min(w - 2, approx + 70); x++) {
      if (colCounts[x] < bestVal) {
        bestVal = colCounts[x];
        bestX = x;
      }
    }
    cuts.push(bestX);
  }
  cuts.push(w);

  const bands = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const x0 = cuts[i];
    const x1 = cuts[i + 1];
    const bw = x1 - x0;
    const bandRgba = cropRegion(rgba, w, x0, 0, bw, h);
    bands.push(trimOpaqueBounds(bandRgba, bw, h, 2));
  }
  return bands;
}

const enemyComps = splitByValleys(enemiesKeyed, enemiesImg.w, enemiesImg.h, [
  Math.round(enemiesImg.w * 0.285),
  Math.round(enemiesImg.w * 0.512),
  Math.round(enemiesImg.w * 0.76),
]);

const baseEnemyScaled = [];
for (let i = 0; i < 4; i++) {
  const name = ENEMY_NAMES[i];
  const scaled = addDarkOutline(scaleToMaxDim(enemyComps[i], 132), 2); // 2x scale -> scaled per-enemy in CombatRenderer
  baseEnemyScaled.push(scaled);
  atlasItems.push({
    name,
    w: scaled.w,
    h: scaled.h,
    rgba: scaled.rgba,
    anchorX: 0.5,
    anchorY: 0.85,
  });
  const flash = makeWhiteFlashSilhouette(scaled);
  atlasItems.push({
    name: `${name}_flash`,
    w: flash.w,
    h: flash.h,
    rgba: flash.rgba,
    anchorX: 0.5,
    anchorY: 0.85,
  });
  console.log(`Extracted ${name}: ${enemyComps[i].w}x${enemyComps[i].h} -> ${scaled.w}x${scaled.h}`);
}

function recolorSprite(spr, transformRgb) {
  const out = new Uint8ClampedArray(spr.rgba.length);
  for (let i = 0; i < spr.rgba.length; i += 4) {
    const a = spr.rgba[i + 3];
    if (a === 0) continue;
    const [nr, ng, nb] = transformRgb(spr.rgba[i], spr.rgba[i + 1], spr.rgba[i + 2], a);
    out[i] = Math.max(0, Math.min(255, Math.round(nr)));
    out[i + 1] = Math.max(0, Math.min(255, Math.round(ng)));
    out[i + 2] = Math.max(0, Math.min(255, Math.round(nb)));
    out[i + 3] = a;
  }
  return { w: spr.w, h: spr.h, rgba: out };
}

// 4.5 Derived M7 enemy variants (recolored from base 4 enemy sprites, sharing base _flash silhouettes)
const VARIANT_SPECS = [
  {
    name: 'enemy_skeleton',
    baseIdx: 0,
    fn: (r, g, b) => {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum < 32) return [r, g, b]; // keep dark outline
      // Warm orange flame stays eerie pale-cyan; dark body turns bright bone-white
      if (r > g + 45 && r > 140) return [120, 235, 255];
      const lift = Math.min(250, 95 + lum * 1.15);
      return [lift * 0.98, lift * 0.99, lift];
    },
  },
  {
    name: 'enemy_noh_mask',
    baseIdx: 1,
    fn: (r, g, b) => {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum < 32) return [r, g, b];
      // Shift crimson umbrella into pale ivory-violet Noh mask
      const lift = Math.min(248, 70 + lum * 1.18);
      return [lift * 0.92, lift * 0.88, Math.min(255, lift * 1.08)];
    },
  },
  {
    name: 'enemy_tengu',
    baseIdx: 3,
    fn: (r, g, b) => {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum < 32) return [r, g, b];
      // Shift cyan wisp into crimson-rose Tengu crow
      return [Math.min(255, b * 1.05 + 45), g * 0.35 + r * 0.2, r * 0.55 + g * 0.25];
    },
  },
  {
    name: 'enemy_faceless',
    baseIdx: 2,
    fn: (r, g, b) => {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum < 32) return [r, g, b];
      // Shift green kappa into spectral lavender-indigo Noppera-bo
      const lift = Math.min(245, 55 + lum * 1.08);
      return [lift * 0.85, lift * 0.82, Math.min(255, lift * 1.12)];
    },
  },
];

for (const v of VARIANT_SPECS) {
  const recolored = recolorSprite(baseEnemyScaled[v.baseIdx], v.fn);
  atlasItems.push({
    name: v.name,
    w: recolored.w,
    h: recolored.h,
    rgba: recolored.rgba,
    anchorX: 0.5,
    anchorY: 0.85,
  });
}

// ---------------------------------------------------------------------------
// 3. Process Boss Aka-Oni (boss_oni.jpg)
// ---------------------------------------------------------------------------
const bossImg = decodeImage(path.join(ART_DIR, 'boss_oni.jpg'));
const bossKeyed = chromaKeyAndDespill(bossImg.rgba, bossImg.w, bossImg.h, {
  hardExcess: 40,
  softExcess: 16,
});
const bossTrimmed = trimOpaqueBounds(bossKeyed, bossImg.w, bossImg.h, 2);
const bossScaled = addDarkOutline(scaleToMaxDim(bossTrimmed, 300), 2);
atlasItems.push({
  name: 'boss_oni',
  w: bossScaled.w,
  h: bossScaled.h,
  rgba: bossScaled.rgba,
  anchorX: 0.5,
  anchorY: 0.88,
});
const bossFlash = makeWhiteFlashSilhouette(bossScaled);
atlasItems.push({
  name: 'boss_oni_flash',
  w: bossFlash.w,
  h: bossFlash.h,
  rgba: bossFlash.rgba,
  anchorX: 0.5,
  anchorY: 0.88,
});
console.log(`Extracted boss_oni: ${bossTrimmed.w}x${bossTrimmed.h} -> ${bossScaled.w}x${bossScaled.h}`);

// ---------------------------------------------------------------------------
// 4. Process 6 Night-Market Props (props_sheet.jpg, 3x2 grid)
// ---------------------------------------------------------------------------
const propsImg = decodeImage(path.join(ART_DIR, 'props_sheet.jpg'));
const propsKeyed = chromaKeyAndDespill(propsImg.rgba, propsImg.w, propsImg.h, {
  hardExcess: 44,
  softExcess: 20,
});
const PROP_NAMES = [
  ['prop_torii', 'prop_stall_lantern', 'prop_lantern_post'],
  ['prop_sakura', 'prop_stone_lantern', 'prop_stall_takoyaki'],
];
const PROP_TARGET_MAX = {
  prop_torii: 260,
  prop_stall_lantern: 260,
  prop_lantern_post: 240,
  prop_sakura: 270,
  prop_stone_lantern: 160,
  prop_stall_takoyaki: 260,
};
const pCellW = Math.floor(propsImg.w / 3);
const pCellH = Math.floor(propsImg.h / 2);
for (let row = 0; row < 2; row++) {
  for (let col = 0; col < 3; col++) {
    const name = PROP_NAMES[row][col];
    const cellRgba = cropRegion(propsKeyed, propsImg.w, col * pCellW, row * pCellH, pCellW, pCellH);
    const trimmed = trimOpaqueBounds(cellRgba, pCellW, pCellH, 2);
    const scaled = scaleToMaxDim(trimmed, PROP_TARGET_MAX[name]);
    atlasItems.push({
      name,
      w: scaled.w,
      h: scaled.h,
      rgba: scaled.rgba,
      anchorX: 0.5,
      anchorY: 0.88,
    });
    console.log(`Extracted ${name}: ${trimmed.w}x${trimmed.h} -> ${scaled.w}x${scaled.h}`);
  }
}

// ---------------------------------------------------------------------------
// 4b. Extract hand-drawn Breakables from props_sheet.jpg (crate + small lantern)
// ---------------------------------------------------------------------------
function pointInPoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-6) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

// Isometric closed wooden crate from lantern stall lower-left (region origin: 420, 230)
{
  const rx = 420;
  const ry = 230;
  const cw = 170;
  const ch = 180;
  const cratePoly = [
    [87, 79],
    [138, 104],
    [138, 145],
    [101, 162],
    [49, 136],
    [49, 94],
  ];
  const rawCrate = cropRegion(propsKeyed, propsImg.w, rx, ry, cw, ch);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      if (!pointInPoly(x, y, cratePoly)) {
        const idx = (y * cw + x) * 4;
        rawCrate[idx] = 0;
        rawCrate[idx + 1] = 0;
        rawCrate[idx + 2] = 0;
        rawCrate[idx + 3] = 0;
      }
    }
  }
  const trimmedCrate = trimOpaqueBounds(rawCrate, cw, ch, 1);
  const scaledCrate = addDarkOutline(scaleToMaxDim(trimmedCrate, 78), 1);
  atlasItems.push({
    name: 'prop_crate',
    w: scaledCrate.w,
    h: scaledCrate.h,
    rgba: scaledCrate.rgba,
    anchorX: 0.5,
    anchorY: 0.88,
  });
  const crateFlash = makeWhiteFlashSilhouette(scaledCrate);
  atlasItems.push({
    name: 'prop_crate_flash',
    w: crateFlash.w,
    h: crateFlash.h,
    rgba: crateFlash.rgba,
    anchorX: 0.5,
    anchorY: 0.88,
  });
  console.log(`Extracted prop_crate: ${trimmedCrate.w}x${trimmedCrate.h} -> ${scaledCrate.w}x${scaledCrate.h}`);
}

// Single glowing small orange-red paper lantern from lantern post (region: 1000+18, 95+63, 33x37)
{
  const lx = 1018;
  const ly = 158;
  const lw = 34;
  const lh = 38;
  const rawLantern = cropRegion(propsKeyed, propsImg.w, lx, ly, lw, lh);
  const trimmedLantern = trimOpaqueBounds(rawLantern, lw, lh, 1);
  const scaledLantern = addDarkOutline(scaleToMaxDim(trimmedLantern, 66), 1);
  atlasItems.push({
    name: 'prop_small_lantern',
    w: scaledLantern.w,
    h: scaledLantern.h,
    rgba: scaledLantern.rgba,
    anchorX: 0.5,
    anchorY: 0.85,
  });
  const lanternFlash = makeWhiteFlashSilhouette(scaledLantern);
  atlasItems.push({
    name: 'prop_small_lantern_flash',
    w: lanternFlash.w,
    h: lanternFlash.h,
    rgba: lanternFlash.rgba,
    anchorX: 0.5,
    anchorY: 0.85,
  });
  console.log(`Extracted prop_small_lantern: ${trimmedLantern.w}x${trimmedLantern.h} -> ${scaledLantern.w}x${scaledLantern.h}`);
}

// ---------------------------------------------------------------------------
// 5. Bake Combat Projectile / Gem / Foxfire / Burst sprites into the same Atlas
// ---------------------------------------------------------------------------
function makeSpriteCanvas(w, h, fn) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  const setPx = (x, y, r, g, b, a) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= w || iy < 0 || iy >= h) return;
    const i = (iy * w + ix) * 4;
    const srcA = a / 255;
    const dstA = rgba[i + 3] / 255;
    const outA = srcA + dstA * (1 - srcA);
    if (outA <= 0) return;
    rgba[i] = Math.round((r * srcA + rgba[i] * dstA * (1 - srcA)) / outA);
    rgba[i + 1] = Math.round((g * srcA + rgba[i + 1] * dstA * (1 - srcA)) / outA);
    rgba[i + 2] = Math.round((b * srcA + rgba[i + 2] * dstA * (1 - srcA)) / outA);
    rgba[i + 3] = Math.round(outA * 255);
  };
  const fillCircle = (cx, cy, rad, r, g, b, maxA) => {
    for (let y = Math.floor(cy - rad); y <= Math.ceil(cy + rad); y++) {
      for (let x = Math.floor(cx - rad); x <= Math.ceil(cx + rad); x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d <= rad) {
          const edge = Math.min(1, (rad - d) * 1.4);
          setPx(x, y, r, g, b, Math.round(maxA * edge));
        }
      }
    }
  };
  const fillRadial = (cx, cy, rad, r, g, b, maxA) => {
    for (let y = Math.floor(cy - rad); y <= Math.ceil(cy + rad); y++) {
      for (let x = Math.floor(cx - rad); x <= Math.ceil(cx + rad); x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d <= rad) {
          const t = 1 - d / rad;
          setPx(x, y, r, g, b, Math.round(maxA * t * t));
        }
      }
    }
  };
  fn({ rgba, setPx, fillCircle, fillRadial, w, h });
  return { w, h, rgba };
}

// Talisman projectile (32x18)
const talismanSpr = makeSpriteCanvas(32, 18, ({ setPx }) => {
  for (let y = 3; y <= 14; y++) {
    for (let x = 3; x <= 28; x++) {
      const border = y <= 4 || y >= 13 || x <= 4 || x >= 27;
      if (border) setPx(x, y, 255, 211, 107, 255);
      else if (y >= 8 && y <= 9 && x >= 8 && x <= 23) setPx(x, y, 255, 255, 255, 255);
      else setPx(x, y, 255, 61, 110, 245);
    }
  }
});
atlasItems.push({ name: 'proj_talisman', ...talismanSpr, anchorX: 0.5, anchorY: 0.5 });

// Wind crescent blade (38x38)
const bladeSpr = makeSpriteCanvas(38, 38, ({ setPx }) => {
  const cx = 19;
  const cy = 19;
  for (let y = 0; y < 38; y++) {
    for (let x = 0; x < 38; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      if (d >= 10 && d <= 16 && ang >= -1.1 && ang <= 1.5) {
        const core = Math.abs(d - 13) < 1.5;
        setPx(x, y, core ? 255 : 61, core ? 255 : 245, 255, 245);
      }
    }
  }
});
atlasItems.push({ name: 'proj_blade', ...bladeSpr, anchorX: 0.5, anchorY: 0.5 });

// Water orb (24x24)
const waterOrbSpr = makeSpriteCanvas(24, 24, ({ fillCircle, fillRadial }) => {
  fillRadial(12, 12, 11, 61, 245, 255, 180);
  fillCircle(12, 12, 6.5, 61, 245, 255, 255);
  fillCircle(10, 10, 2.5, 255, 255, 255, 255);
});
atlasItems.push({ name: 'proj_water_orb', ...waterOrbSpr, anchorX: 0.5, anchorY: 0.5 });

// Boss crimson-gold orb (28x28)
const bossOrbSpr = makeSpriteCanvas(28, 28, ({ fillCircle, fillRadial }) => {
  fillRadial(14, 14, 13, 255, 61, 110, 190);
  fillCircle(14, 14, 9, 255, 211, 107, 255);
  fillCircle(14, 14, 6.5, 255, 61, 110, 255);
  fillCircle(12, 12, 2.5, 255, 248, 200, 255);
});
atlasItems.push({ name: 'proj_boss_orb', ...bossOrbSpr, anchorX: 0.5, anchorY: 0.5 });

// Foxfire orb (32x32)
const foxSpr = makeSpriteCanvas(32, 32, ({ fillCircle, fillRadial }) => {
  fillRadial(16, 16, 15, 61, 245, 255, 160);
  fillRadial(16, 16, 11, 255, 211, 107, 235);
  fillCircle(16, 16, 4.5, 255, 250, 220, 255);
});
atlasItems.push({ name: 'proj_foxfire', ...foxSpr, anchorX: 0.5, anchorY: 0.5 });

// XP gem (22x22)
const gemSpr = makeSpriteCanvas(22, 22, ({ setPx, fillRadial }) => {
  fillRadial(11, 11, 10, 61, 245, 255, 120);
  for (let y = 3; y <= 19; y++) {
    for (let x = 3; x <= 19; x++) {
      const m = Math.abs(x - 11) + Math.abs(y - 11);
      if (m <= 7) {
        if (m >= 6) setPx(x, y, 255, 255, 255, 255);
        else setPx(x, y, 61, 245, 255, 255);
      }
    }
  }
});
atlasItems.push({ name: 'xp_gem', ...gemSpr, anchorX: 0.5, anchorY: 0.5 });

// Death burst ring (40x40)
const burstSpr = makeSpriteCanvas(40, 40, ({ setPx, fillCircle }) => {
  fillCircle(20, 20, 7, 255, 255, 255, 120);
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      const d = Math.hypot(x - 20, y - 20);
      if (d >= 12.5 && d <= 15.5) setPx(x, y, 255, 255, 255, 240);
    }
  }
});
atlasItems.push({ name: 'death_burst', ...burstSpr, anchorX: 0.5, anchorY: 0.5 });

// Soft radial glow sprite for lanterns (128x128)
const softGlowSpr = makeSpriteCanvas(128, 128, ({ fillRadial }) => {
  fillRadial(64, 64, 62, 255, 255, 255, 150);
});
atlasItems.push({ name: 'soft_glow', ...softGlowSpr, anchorX: 0.5, anchorY: 0.5 });

// Soft elliptical ground shadow (64x32)
const softShadowSpr = makeSpriteCanvas(64, 32, ({ setPx }) => {
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 64; x++) {
      const nx = (x - 32) / 30;
      const ny = (y - 16) / 14;
      const d = Math.hypot(nx, ny);
      if (d < 1) {
        const a = Math.round(235 * Math.pow(1 - d, 1.2));
        setPx(x, y, 2, 3, 10, a);
      }
    }
  }
});
atlasItems.push({ name: 'soft_shadow', ...softShadowSpr, anchorX: 0.5, anchorY: 0.5 });

// Crisp diamond shard for death bursts & magnet trails (24x24, downscaled cleanly)
const shardSpr = makeSpriteCanvas(24, 24, ({ setPx }) => {
  for (let y = 0; y < 24; y++) {
    for (let x = 0; x < 24; x++) {
      const dx = Math.abs(x - 11.5);
      const dy = Math.abs(y - 11.5) * 0.72;
      const d = dx + dy;
      if (d <= 9.6) {
        if (d >= 7.8) {
          setPx(x, y, 20, 24, 42, 255); // crisp dark rim
        } else {
          setPx(x, y, 255, 255, 255, 255); // solid white facet
        }
      }
    }
  }
});
atlasItems.push({ name: 'fx_shard', ...shardSpr, anchorX: 0.5, anchorY: 0.5 });

// Glowing aura ring for Elites, telegraphs & Level-Up bursts (96x96)
const auraRingSpr = makeSpriteCanvas(96, 96, ({ setPx }) => {
  for (let y = 0; y < 96; y++) {
    for (let x = 0; x < 96; x++) {
      const d = Math.hypot(x - 48, y - 48);
      if (d >= 36 && d <= 45) {
        const core = 1 - Math.abs(d - 40.5) / 4.5;
        setPx(x, y, 255, 255, 255, Math.round(230 * Math.pow(core, 0.8)));
      }
    }
  }
});
atlasItems.push({ name: 'aura_ring', ...auraRingSpr, anchorX: 0.5, anchorY: 0.5 });

// Hand-drawn cel-shaded Pickups with dark ink outline + specular highlights
// 1. Crimson Elixir Pill (红丹: 52x52)
{
  const raw = makeSpriteCanvas(52, 52, ({ setPx, fillCircle }) => {
    const cx = 26;
    const cy = 26;
    for (let y = 0; y < 52; y++) {
      for (let x = 0; x < 52; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.hypot(dx, dy);
        if (d <= 17.5) {
          // Cel-shaded crimson sphere: deep bottom-right shadow, bright vermilion mid, soft rim
          const light = (-dx * 0.65 - dy * 0.75) / 18;
          if (d >= 14.5) {
            setPx(x, y, 215, 160, 72, 255); // painted gold rim accent
          } else if (light < -0.25) {
            setPx(x, y, 138, 16, 48, 255); // deep crimson shadow
          } else if (light > 0.38) {
            setPx(x, y, 255, 86, 118, 255); // bright highlight face
          } else {
            setPx(x, y, 218, 30, 72, 255); // core crimson
          }
        }
      }
    }
    // Glossy specular crescent & sparkle dot
    fillCircle(20, 19, 4.2, 255, 232, 238, 255);
    fillCircle(17, 24, 1.8, 255, 245, 248, 240);
  });
  const outlined = addDarkOutline(raw, 2);
  atlasItems.push({ name: 'pickup_heal_pill', ...outlined, anchorX: 0.5, anchorY: 0.5 });
}

// 2. Hand-painted Shrine Magnet (磁铁: 54x54)
{
  const raw = makeSpriteCanvas(54, 54, ({ setPx }) => {
    const cx = 27;
    const cy = 28;
    for (let y = 0; y < 54; y++) {
      for (let x = 0; x < 54; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.hypot(dx, dy);
        const inArch = dy <= 0 && d >= 8 && d <= 17;
        const inLegs = dy > 0 && dy <= 11 && Math.abs(Math.abs(dx) - 12.5) <= 4.5;
        if (inArch || inLegs) {
          if (dy >= 5) {
            // Gold-tipped poles
            setPx(x, y, dx < 0 ? 235 : 238, dx < 0 ? 64 : 206, dx < 0 ? 92 : 112, 255);
          } else {
            // Indigo-cyan cel-shaded body
            const shade = -dx * 0.4 - dy * 0.6 > 2;
            setPx(x, y, shade ? 94 : 44, shade ? 228 : 168, shade ? 255 : 228, 255);
          }
        }
      }
    }
  });
  const outlined = addDarkOutline(raw, 2);
  atlasItems.push({ name: 'pickup_magnet', ...outlined, anchorX: 0.5, anchorY: 0.5 });
}

// 3. Hand-painted Talisman Bomb (符咒炸弹: 56x56)
{
  const raw = makeSpriteCanvas(56, 56, ({ setPx, fillCircle }) => {
    const cx = 28;
    const cy = 31;
    // Fuse + glowing spark tip
    for (let t = 0; t <= 10; t++) {
      const fx = 28 + Math.sin(t * 0.35) * 3;
      const fy = 15 - t * 0.7;
      fillCircle(fx, fy, 2.2, 110, 74, 48, 255);
    }
    fillCircle(31, 8, 4.2, 255, 224, 96, 255);
    fillCircle(31, 8, 2.0, 255, 255, 240, 255);
    // Bomb sphere with cel shading
    for (let y = 0; y < 56; y++) {
      for (let x = 0; x < 56; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.hypot(dx, dy);
        if (d <= 15.5) {
          const light = (-dx * 0.6 - dy * 0.7) / 16;
          if (light < -0.2) setPx(x, y, 78, 24, 34, 255);
          else if (light > 0.35) setPx(x, y, 198, 52, 58, 255);
          else setPx(x, y, 146, 34, 44, 255);
        }
      }
    }
    // Wrapped paper talisman band across center
    for (let y = 26; y <= 37; y++) {
      for (let x = 22; x <= 34; x++) {
        const edge = x === 22 || x === 34 || y === 26 || y === 37;
        setPx(x, y, edge ? 215 : 254, edge ? 158 : 236, edge ? 68 : 178, 255);
      }
    }
    fillCircle(22, 23, 2.6, 255, 215, 215, 220);
  });
  const outlined = addDarkOutline(raw, 2);
  atlasItems.push({ name: 'pickup_bomb', ...outlined, anchorX: 0.5, anchorY: 0.5 });
}

// 4. Hand-painted Golden Koban Coin (金币星尘: 52x52)
{
  const raw = makeSpriteCanvas(52, 52, ({ setPx, fillCircle }) => {
    const cx = 26;
    const cy = 26;
    for (let y = 0; y < 52; y++) {
      for (let x = 0; x < 52; x++) {
        const dx = (x - cx) / 14;
        const dy = (y - cy) / 18;
        const d = Math.hypot(dx, dy);
        if (d <= 1.0) {
          if (d >= 0.82) setPx(x, y, 202, 138, 34, 255);
          else if (-dx - dy > 0.35) setPx(x, y, 255, 246, 178, 255);
          else setPx(x, y, 248, 196, 64, 255);
        }
      }
    }
    // Center star emblem
    for (let y = 19; y <= 33; y++) {
      for (let x = 19; x <= 33; x++) {
        const m = Math.abs(x - cx) + Math.abs(y - cy);
        if (m <= 5) setPx(x, y, 255, 252, 228, 255);
      }
    }
    fillCircle(21, 18, 2.2, 255, 255, 255, 240);
  });
  const outlined = addDarkOutline(raw, 2);
  atlasItems.push({ name: 'pickup_stardust', ...outlined, anchorX: 0.5, anchorY: 0.5 });
}

// 5. Hand-painted Paper Evolve Seal (进化御守灵符: 48x58)
{
  const raw = makeSpriteCanvas(48, 58, ({ setPx }) => {
    for (let y = 8; y <= 50; y++) {
      for (let x = 12; x <= 36; x++) {
        // Tapered ofuda paper corners
        if ((y < 12 && (x < 14 || x > 34)) || (y > 46 && (x < 14 || x > 34))) continue;
        const border = x <= 14 || x >= 34 || y <= 10 || y >= 48;
        if (border) {
          setPx(x, y, 246, 206, 98, 255); // gold border
        } else if (y >= 16 && y <= 19) {
          setPx(x, y, 232, 58, 92, 255); // red mizuhiki tie
        } else if (x >= 21 && x <= 27 && y >= 23 && y <= 41) {
          setPx(x, y, 254, 243, 199, 255); // vertical kanji stroke
        } else {
          const shade = x + y < 52;
          setPx(x, y, shade ? 148 : 112, shade ? 54 : 34, shade ? 216 : 178, 255);
        }
      }
    }
  });
  const outlined = addDarkOutline(raw, 2);
  atlasItems.push({ name: 'pickup_evolve_charm', ...outlined, anchorX: 0.5, anchorY: 0.5 });
}

// ---------------------------------------------------------------------------
// 6. Export 7 pixelfx animations into the same unified atlas
// ---------------------------------------------------------------------------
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
      palette: ['#0b0f1f', '#13294b', '#1e4e79', '#2894b8', '#3df5ff', '#9dfaff', '#ffd36b', '#ffffff'],
      seed: 3,
    },
  },
  {
    key: 'levelup',
    id: 'ui/level-up',
    fps: 12,
    options: {
      palette: ['#0b0f1f', '#4a1129', '#a31947', '#ff3d6e', '#ffa94d', '#ffd36b', '#fff3b0', '#ffffff'],
      text: 'LEVEL UP!',
      seed: 5,
    },
  },
  {
    key: 'fire_burst',
    id: 'fire/fire-ring',
    fps: 12,
    options: {
      palette: ['#0b0f1f', '#4a0e29', '#9d174d', '#e11d48', '#ff3d6e', '#ff8a3d', '#ffd36b', '#fff3b0', '#ffffff'],
      reach: 68,
      seed: 6,
    },
  },
  {
    key: 'lightning',
    id: 'lightning/zap-hit',
    fps: 16,
    options: {
      palette: ['#0b0f1f', '#172554', '#1d4ed8', '#2563eb', '#3df5ff', '#9bf6ff', '#e0f2fe', '#ffffff'],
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
    const trimmed = trimOpaqueBounds(f.clear, rendered.w, rendered.h, 0);
    const frameName = `fx_${spec.key}_${String(i).padStart(2, '0')}`;
    frameNames.push(frameName);
    atlasItems.push({
      name: frameName,
      w: trimmed.w,
      h: trimmed.h,
      rgba: trimmed.rgba,
      trimmed: true,
      spriteSourceSize: { x: trimmed.x, y: trimmed.y, w: trimmed.w, h: trimmed.h },
      sourceSize: { w: trimmed.srcW, h: trimmed.srcH },
      anchorX: Number((fx.meta.origin[0] / rendered.w).toFixed(4)),
      anchorY: Number((fx.meta.origin[1] / rendered.h).toFixed(4)),
    });
  }
  animGroups[spec.key] = frameNames;
}

// ---------------------------------------------------------------------------
// 7. Shelf-pack all items into main-atlas.webp + main-atlas.json
// ---------------------------------------------------------------------------
const sorted = [...atlasItems].sort((a, b) => b.h - a.h || b.w - a.w);
const ATLAS_W = 2048;
const PAD = 3;
let curX = PAD;
let curY = PAD;
let rowH = 0;

for (const item of sorted) {
  if (curX + item.w + PAD > ATLAS_W) {
    curX = PAD;
    curY += rowH + PAD;
    rowH = 0;
  }
  item.atlasX = curX;
  item.atlasY = curY;
  curX += item.w + PAD;
  if (item.h > rowH) rowH = item.h;
}

const rawH = curY + rowH + PAD;
const ATLAS_H = Math.pow(2, Math.ceil(Math.log2(Math.max(128, rawH))));
const atlasRgba = new Uint8ClampedArray(ATLAS_W * ATLAS_H * 4);
const framesJson = {};

for (const item of atlasItems) {
  for (let dy = 0; dy < item.h; dy++) {
    for (let dx = 0; dx < item.w; dx++) {
      const si = (dy * item.w + dx) * 4;
      const ti = ((item.atlasY + dy) * ATLAS_W + (item.atlasX + dx)) * 4;
      atlasRgba[ti] = item.rgba[si];
      atlasRgba[ti + 1] = item.rgba[si + 1];
      atlasRgba[ti + 2] = item.rgba[si + 2];
      atlasRgba[ti + 3] = item.rgba[si + 3];
    }
  }
  framesJson[item.name] = {
    frame: { x: item.atlasX, y: item.atlasY, w: item.w, h: item.h },
    rotated: false,
    trimmed: Boolean(item.trimmed),
    spriteSourceSize: item.spriteSourceSize ?? { x: 0, y: 0, w: item.w, h: item.h },
    sourceSize: item.sourceSize ?? { w: item.w, h: item.h },
    anchor: { x: item.anchorX, y: item.anchorY },
  };
}

const mainAtlasWebp = path.join(OUT_DIR, 'main-atlas.webp');
const mainAtlasJson = path.join(OUT_DIR, 'main-atlas.json');
encodeWebp(atlasRgba, ATLAS_W, ATLAS_H, mainAtlasWebp, 94, false);

fs.writeFileSync(
  mainAtlasJson,
  JSON.stringify({
    frames: framesJson,
    animations: animGroups,
    meta: {
      app: 'spirit-pact-process-art',
      version: '2.0',
      image: 'main-atlas.webp',
      format: 'RGBA8888',
      size: { w: ATLAS_W, h: ATLAS_H },
      scale: '1',
    },
  }),
);

// ---------------------------------------------------------------------------
// 8. Seamless Floor Tile (floor_tile.jpg -> muted dark slate, suppressed highlights, non-periodic -> <= 200KB)
// ---------------------------------------------------------------------------
const floorImg = decodeImage(path.join(ART_DIR, 'floor_tile.jpg'));
const fw = floorImg.w;
const fh = floorImg.h;

// 8a. Suppress bright cyan/gold reflections, darken ~38%, lower saturation & contrast
const tonedFloor = new Uint8ClampedArray(fw * fh * 4);
for (let i = 0; i < fw * fh; i++) {
  const idx = i * 4;
  const r = floorImg.rgba[idx];
  const g = floorImg.rgba[idx + 1];
  const b = floorImg.rgba[idx + 2];
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  const sat = maxC > 0 ? (maxC - minC) / maxC : 0;

  // Strongly desaturate bright cyan/gold lantern reflections into muted slate
  const satKeep = sat > 0.22 ? 0.14 : 0.35;
  const dr = luma + (r - luma) * satKeep;
  const dg = luma + (g - luma) * satKeep;
  const db = luma + (b - luma) * satKeep;

  // Compress contrast around dark slate & brighten ~20% over previous M7 (~75% of M5 luminance)
  const cScale = 0.7;
  const mid = 46;
  tonedFloor[idx] = Math.max(12, Math.min(136, Math.round(((dr * 0.78 - mid) * cScale + mid * 0.92) * 1.32)));
  tonedFloor[idx + 1] = Math.max(15, Math.min(148, Math.round(((dg * 0.80 - mid) * cScale + mid * 0.98) * 1.32)));
  tonedFloor[idx + 2] = Math.max(22, Math.min(172, Math.round(((db * 0.86 - mid) * cScale + mid * 1.16) * 1.32)));
  tonedFloor[idx + 3] = 255;
}

// 8b. Use single clean pass (no rotated double-exposure) + 3px wrapped border smoothing
const seamRgba = new Uint8ClampedArray(tonedFloor);
const blendBand = 3;
for (let y = 0; y < fh; y++) {
  for (let x = 0; x < blendBand; x++) {
    const t = x / blendBand;
    const wA = 0.5 + 0.5 * t;
    const wB = 1 - wA;
    const iL = (y * fw + x) * 4;
    const iR = (y * fw + (fw - 1 - x)) * 4;
    for (let c = 0; c < 3; c++) {
      const a = seamRgba[iL + c];
      const b = seamRgba[iR + c];
      seamRgba[iL + c] = Math.round(a * wA + b * wB);
      seamRgba[iR + c] = Math.round(b * wA + a * wB);
    }
  }
}
for (let x = 0; x < fw; x++) {
  for (let y = 0; y < blendBand; y++) {
    const t = y / blendBand;
    const wA = 0.5 + 0.5 * t;
    const wB = 1 - wA;
    const iT = (y * fw + x) * 4;
    const iB = ((fh - 1 - y) * fw + x) * 4;
    for (let c = 0; c < 3; c++) {
      const a = seamRgba[iT + c];
      const b = seamRgba[iB + c];
      seamRgba[iT + c] = Math.round(a * wA + b * wB);
      seamRgba[iB + c] = Math.round(b * wA + a * wB);
    }
  }
}

const floorTarget = 768;
const floorResized = resizeRgba(seamRgba, fw, fh, floorTarget, floorTarget);
const floorWebp = path.join(OUT_DIR, 'floor-tile.webp');
encodeWebp(floorResized, floorTarget, floorTarget, floorWebp, 80, false);

// ---------------------------------------------------------------------------
// 9. Portrait Crop from hero_feiyin_concept.jpg (<= 80KB WebP)
// ---------------------------------------------------------------------------
const conceptImg = decodeImage(path.join(ART_DIR, 'hero_feiyin_concept.jpg'));
const conceptKeyed = chromaKeyAndDespill(conceptImg.rgba, conceptImg.w, conceptImg.h, {
  hardExcess: 42,
  softExcess: 18,
});
const conceptTrimmed = trimOpaqueBounds(conceptKeyed, conceptImg.w, conceptImg.h, 14);
// Crop upper portrait square centered on Feiyin's face, ponytail, shoulders & talisman with clean padding
const cropSide = Math.min(conceptTrimmed.w, Math.round(conceptTrimmed.h * 0.62));
const cropX = Math.max(0, Math.min(conceptTrimmed.w - cropSide, Math.round((conceptTrimmed.w - cropSide) * 0.48)));
const cropY = 0;
const portraitRaw = cropRegion(conceptTrimmed.rgba, conceptTrimmed.w, cropX, cropY, cropSide, cropSide);
const portraitResized = resizeRgba(portraitRaw, cropSide, cropSide, 256, 256);
// Composite onto subtle dark-indigo shrine vignette so portrait card has zero alpha halos
const portraitBg = new Uint8ClampedArray(256 * 256 * 4);
for (let y = 0; y < 256; y++) {
  for (let x = 0; x < 256; x++) {
    const i = (y * 256 + x) * 4;
    const d = Math.hypot(x - 128, y - 110) / 160;
    const glow = Math.max(0, 1 - d);
    const bgR = Math.round(11 + glow * 26);
    const bgG = Math.round(15 + glow * 22);
    const bgB = Math.round(31 + glow * 44);
    const a = portraitResized[i + 3] / 255;
    portraitBg[i] = Math.round(portraitResized[i] * a + bgR * (1 - a));
    portraitBg[i + 1] = Math.round(portraitResized[i + 1] * a + bgG * (1 - a));
    portraitBg[i + 2] = Math.round(portraitResized[i + 2] * a + bgB * (1 - a));
    portraitBg[i + 3] = 255;
  }
}
const portraitWebp = path.join(OUT_DIR, 'hero-feiyin-portrait.webp');
encodeWebp(portraitBg, 256, 256, portraitWebp, 90, false);

// Full-body cutout standee for Title & CharSelect showcase (defringe grey edges with subtle dark contour)
const standScaledRaw = scaleToMaxDim(conceptTrimmed, 560);
for (let i = 0; i < standScaledRaw.w * standScaledRaw.h; i++) {
  const idx = i * 4;
  const a = standScaledRaw.rgba[idx + 3];
  if (a > 0 && a < 210) {
    // Defringe semi-transparent boundary pixels toward dark ink so no white/grey matte halo appears
    const k = a / 210;
    standScaledRaw.rgba[idx] = Math.round(standScaledRaw.rgba[idx] * k + 11 * (1 - k));
    standScaledRaw.rgba[idx + 1] = Math.round(standScaledRaw.rgba[idx + 1] * k + 15 * (1 - k));
    standScaledRaw.rgba[idx + 2] = Math.round(standScaledRaw.rgba[idx + 2] * k + 31 * (1 - k));
  }
}
const standScaled = addDarkOutline(standScaledRaw, 1, [11, 15, 31]);
const standWebp = path.join(OUT_DIR, 'hero-feiyin-stand.webp');
encodeWebp(standScaled.rgba, standScaled.w, standScaled.h, standWebp, 94, false);

// Clean up legacy M3/M4 standalone fx-atlas files so only unified main-atlas remains
for (const oldFile of ['fx-atlas.webp', 'fx-atlas.json']) {
  const p = path.join(OUT_DIR, oldFile);
  if (fs.existsSync(p)) fs.unlinkSync(p);
}

const statKb = (p) => (fs.statSync(p).size / 1024).toFixed(2);
console.log('--- Art Atlas Summary ---');
console.log(`main-atlas.webp (${ATLAS_W}x${ATLAS_H}, ${atlasItems.length} frames): ${statKb(mainAtlasWebp)} KB`);
console.log(`main-atlas.json: ${statKb(mainAtlasJson)} KB`);
console.log(`floor-tile.webp (${floorTarget}x${floorTarget}): ${statKb(floorWebp)} KB`);
console.log(`hero-feiyin-portrait.webp (256x256): ${statKb(portraitWebp)} KB`);
console.log(`hero-feiyin-stand.webp (${standScaled.w}x${standScaled.h}): ${statKb(standWebp)} KB`);
const totalBytes =
  fs.statSync(mainAtlasWebp).size +
  fs.statSync(floorWebp).size +
  fs.statSync(portraitWebp).size +
  fs.statSync(standWebp).size;
console.log(`Total WebP art+vfx size: ${(totalBytes / 1024).toFixed(2)} KB (${(totalBytes / 1024 / 1024).toFixed(2)} MB)`);
