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

function encodeWebp(rgba, w, h, outPath, quality = 88, lossless = false, alphaQuality = 96) {
  const tmpPng = path.join(os.tmpdir(), `spirit_pact_${Date.now()}_${Math.random().toString(36).slice(2)}.png`);
  fs.writeFileSync(tmpPng, encodePNG(w, h, rgba));
  const args = lossless
    ? ['-y', '-i', tmpPng, '-c:v', 'libwebp', '-lossless', '1', '-compression_level', '6', outPath]
    : ['-y', '-i', tmpPng, '-c:v', 'libwebp', '-quality', String(quality), '-alpha_quality', String(alphaQuality), '-compression_level', '6', outPath];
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
// 1. Process 3 Heroes 4x2 Sprite Sheets (Feiyin / Yoruha / Aoko -> 24 aligned frames)
// ---------------------------------------------------------------------------
const atlasItems = [];
const animGroups = {};

function findBestCutValley(counts, approx, maxDelta, minBound, maxBound) {
  let bestIdx = approx;
  let bestCount = Infinity;
  const lo = Math.max(minBound, approx - maxDelta);
  const hi = Math.min(maxBound, approx + maxDelta);
  for (let i = lo; i <= hi; i++) {
    if (counts[i] < bestCount) {
      bestCount = counts[i];
      bestIdx = i;
    }
  }
  return bestIdx;
}

function cleanCellArtifacts(rgba, cw, ch, hasLeftCut, hasRightCut, hasTopCut, hasBottomCut) {
  const out = new Uint8ClampedArray(rgba);
  const visited = new Uint8Array(cw * ch);
  const stack = new Int32Array(cw * ch);
  const comps = [];

  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const start = y * cw + x;
      if (visited[start] || out[start * 4 + 3] <= 10) continue;
      let sp = 0;
      stack[sp++] = start;
      visited[start] = 1;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      const pixels = [];

      while (sp > 0) {
        const cur = stack[--sp];
        pixels.push(cur);
        const cx = cur % cw;
        const cy = (cur - cx) / cw;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        if (cx > 0 && !visited[cur - 1] && out[(cur - 1) * 4 + 3] > 10) {
          visited[cur - 1] = 1;
          stack[sp++] = cur - 1;
        }
        if (cx + 1 < cw && !visited[cur + 1] && out[(cur + 1) * 4 + 3] > 10) {
          visited[cur + 1] = 1;
          stack[sp++] = cur + 1;
        }
        if (cy > 0 && !visited[cur - cw] && out[(cur - cw) * 4 + 3] > 10) {
          visited[cur - cw] = 1;
          stack[sp++] = cur - cw;
        }
        if (cy + 1 < ch && !visited[cur + cw] && out[(cur + cw) * 4 + 3] > 10) {
          visited[cur + cw] = 1;
          stack[sp++] = cur + cw;
        }
      }
      comps.push({ minX, maxX, minY, maxY, pixels });
    }
  }

  let largestArea = 0;
  for (const c of comps) {
    if (c.pixels.length > largestArea) largestArea = c.pixels.length;
  }

  for (const c of comps) {
    const area = c.pixels.length;
    const isTinySpeck = area < 40;
    const touchesCutSeam =
      area < largestArea * 0.45 &&
      ((hasLeftCut && c.minX <= 2) ||
        (hasRightCut && c.maxX >= cw - 3) ||
        (hasTopCut && c.minY <= 2) ||
        (hasBottomCut && c.maxY >= ch - 3));
    if (isTinySpeck || touchesCutSeam) {
      for (const p of c.pixels) {
        const i = p * 4;
        out[i] = 0;
        out[i + 1] = 0;
        out[i + 2] = 0;
        out[i + 3] = 0;
      }
    }
  }
  return out;
}

function computeHeroAnchors(rgba, w, h) {
  const yStart = Math.floor(0.15 * h);
  const yEnd = Math.ceil(0.65 * h);
  let sumX = 0;
  let count = 0;
  for (let y = yStart; y <= Math.min(h - 1, yEnd); y++) {
    for (let x = 0; x < w; x++) {
      if (rgba[(y * w + x) * 4 + 3] > 20) {
        sumX += x;
        count += 1;
      }
    }
  }
  const rawAnchorX = count > 0 ? sumX / count / w : 0.5;
  const anchorX = Number(Math.max(0.3, Math.min(0.7, rawAnchorX)).toFixed(4));

  let maxOpaqueY = h - 1;
  for (let y = h - 1; y >= 0; y--) {
    let found = false;
    for (let x = 0; x < w; x++) {
      if (rgba[(y * w + x) * 4 + 3] > 80) {
        found = true;
        break;
      }
    }
    if (found) {
      maxOpaqueY = y;
      break;
    }
  }
  const anchorY = Number(((maxOpaqueY + 1) / h).toFixed(4));
  return { anchorX, anchorY };
}

function unsharpInterior(sprite, amount = 0.35) {
  const { w, h, rgba } = sprite;
  const out = new Uint8ClampedArray(rgba);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const a = rgba[p * 4 + 3];
      if (a <= 235) continue;
      if (
        rgba[(p - 1) * 4 + 3] <= 235 ||
        rgba[(p + 1) * 4 + 3] <= 235 ||
        rgba[(p - w) * 4 + 3] <= 235 ||
        rgba[(p + w) * 4 + 3] <= 235
      ) {
        continue;
      }
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            sum += rgba[((y + oy) * w + (x + ox)) * 4 + c];
          }
        }
        const blur = sum / 9;
        const orig = rgba[p * 4 + c];
        out[p * 4 + c] = Math.max(0, Math.min(255, Math.round(orig + amount * (orig - blur))));
      }
    }
  }
  return { w, h, rgba: out };
}

function shelfPackAtlas(items, atlasW, pad = 3) {
  const sorted = [...items].sort((a, b) => b.h - a.h || b.w - a.w);
  let curX = pad;
  let curY = pad;
  let rowH = 0;
  for (const item of sorted) {
    if (curX + item.w + pad > atlasW) {
      curX = pad;
      curY += rowH + pad;
      rowH = 0;
    }
    item.atlasX = curX;
    item.atlasY = curY;
    curX += item.w + pad;
    if (item.h > rowH) rowH = item.h;
  }
  const rawH = curY + rowH + pad;
  const atlasH = Math.pow(2, Math.ceil(Math.log2(Math.max(128, rawH))));
  const atlasRgba = new Uint8ClampedArray(atlasW * atlasH * 4);
  const framesJson = {};

  for (const item of items) {
    for (let dy = 0; dy < item.h; dy++) {
      for (let dx = 0; dx < item.w; dx++) {
        const si = (dy * item.w + dx) * 4;
        const ti = ((item.atlasY + dy) * atlasW + (item.atlasX + dx)) * 4;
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
  return { atlasW, atlasH, atlasRgba, framesJson };
}

const HERO_SHEET_SPECS = [
  { file: 'hero_miko_sheet.jpg', prefix: 'hero_miko', atlasName: 'hero-miko-atlas', label: 'miko' },
  { file: 'hero_yoruha_sheet.jpg', prefix: 'hero_ronin', atlasName: 'hero-ronin-atlas', label: 'ronin' },
  { file: 'hero_aoko_sheet.jpg', prefix: 'hero_kitsune', atlasName: 'hero-aoko-atlas', label: 'kitsune' },
];
const HERO_FRAME_ORDER = [
  ['run_0', 'run_1', 'run_2', 'run_3'],
  ['run_4', 'run_5', 'idle_0', 'dash_0'],
];
const HERO_TARGET_H = 300;
const heroContactEntries = [];
const heroAtlasRecords = [];

for (const spec of HERO_SHEET_SPECS) {
  const sheetImg = decodeImage(path.join(ART_DIR, spec.file));
  const keyed = chromaKeyAndDespill(sheetImg.rgba, sheetImg.w, sheetImg.h, {
    hardExcess: 42,
    softExcess: 16,
    minGreen: 75,
  });

  // Valley-aware 4x2 grid splitting (+/- 6% search around [0.25, 0.50, 0.75] and [0.50])
  const colCounts = new Int32Array(sheetImg.w);
  const rowCounts = new Int32Array(sheetImg.h);
  for (let y = 0; y < sheetImg.h; y++) {
    let rc = 0;
    for (let x = 0; x < sheetImg.w; x++) {
      if (keyed[(y * sheetImg.w + x) * 4 + 3] > 20) {
        rc++;
        colCounts[x]++;
      }
    }
    rowCounts[y] = rc;
  }

  const maxDx = Math.round(sheetImg.w * 0.06);
  const maxDy = Math.round(sheetImg.h * 0.06);
  const xCuts = [
    0,
    findBestCutValley(colCounts, Math.round(sheetImg.w * 0.25), maxDx, 1, sheetImg.w - 2),
    findBestCutValley(colCounts, Math.round(sheetImg.w * 0.5), maxDx, 1, sheetImg.w - 2),
    findBestCutValley(colCounts, Math.round(sheetImg.w * 0.75), maxDx, 1, sheetImg.w - 2),
    sheetImg.w,
  ];
  const yCuts = [
    0,
    findBestCutValley(rowCounts, Math.round(sheetImg.h * 0.5), maxDy, 1, sheetImg.h - 2),
    sheetImg.h,
  ];

  const rawCells = [];
  const standRunHeights = [];
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 4; col++) {
      const suffix = HERO_FRAME_ORDER[row][col];
      const x0 = xCuts[col];
      const x1 = xCuts[col + 1];
      const y0 = yCuts[row];
      const y1 = yCuts[row + 1];
      const cw = x1 - x0;
      const ch = y1 - y0;
      const cellRgba = cropRegion(keyed, sheetImg.w, x0, y0, cw, ch);
      const cleaned = cleanCellArtifacts(
        cellRgba,
        cw,
        ch,
        col > 0,
        col < 3,
        row > 0,
        row < 1,
      );
      const trimmed = trimOpaqueBounds(cleaned, cw, ch, 2);
      rawCells.push({ suffix, trimmed });
      if (suffix !== 'dash_0') standRunHeights.push(trimmed.h);
    }
  }

  const sortedHeights = [...standRunHeights].sort((a, b) => a - b);
  const medianH = sortedHeights[Math.floor(sortedHeights.length / 2)];
  const rowEntries = [];
  const heroItems = [];

  for (const { suffix, trimmed } of rawCells) {
    let scale = HERO_TARGET_H / medianH;
    const estH = trimmed.h * scale;
    if (suffix === 'dash_0') {
      if (estH < 0.72 * HERO_TARGET_H) scale = (0.72 * HERO_TARGET_H) / trimmed.h;
      else if (estH > 1.02 * HERO_TARGET_H) scale = (1.02 * HERO_TARGET_H) / trimmed.h;
    } else {
      if (estH < 0.92 * HERO_TARGET_H) scale = (0.92 * HERO_TARGET_H) / trimmed.h;
      else if (estH > 1.08 * HERO_TARGET_H) scale = (1.08 * HERO_TARGET_H) / trimmed.h;
    }

    const dw = Math.max(1, Math.round(trimmed.w * scale));
    const dh = Math.max(1, Math.round(trimmed.h * scale));
    const resized = { w: dw, h: dh, rgba: resizeRgba(trimmed.rgba, trimmed.w, trimmed.h, dw, dh) };
    const sharpened = unsharpInterior(resized, 0.35);
    const outlined = addDarkOutline(sharpened, 1, [8, 10, 22]);
    const { anchorX, anchorY } = computeHeroAnchors(outlined.rgba, outlined.w, outlined.h);
    const frameName = `${spec.prefix}_${suffix}`;
    heroItems.push({
      name: frameName,
      w: outlined.w,
      h: outlined.h,
      rgba: outlined.rgba,
      anchorX,
      anchorY,
    });
    rowEntries.push({
      label: `${spec.label}:${suffix}`,
      w: outlined.w,
      h: outlined.h,
      rgba: outlined.rgba,
      anchorX,
      anchorY,
    });
    console.log(
      `Extracted HD ${frameName}: ${trimmed.w}x${trimmed.h} -> ${outlined.w}x${outlined.h} (anchor=${anchorX},${anchorY})`,
    );
  }
  heroContactEntries.push(rowEntries);

  const packed = shelfPackAtlas(heroItems, 1024, 3);
  const heroWebpPath = path.join(OUT_DIR, `${spec.atlasName}.webp`);
  const heroJsonPath = path.join(OUT_DIR, `${spec.atlasName}.json`);
  encodeWebp(packed.atlasRgba, packed.atlasW, packed.atlasH, heroWebpPath, 86, false, 94);
  fs.writeFileSync(
    heroJsonPath,
    JSON.stringify({
      frames: packed.framesJson,
      meta: {
        app: 'spirit-pact-process-art',
        version: '3.0',
        image: `${spec.atlasName}.webp`,
        format: 'RGBA8888',
        size: { w: packed.atlasW, h: packed.atlasH },
        scale: '1',
      },
    }),
  );
  heroAtlasRecords.push({
    name: `${spec.atlasName}.webp`,
    webpPath: heroWebpPath,
    rgba: packed.atlasRgba,
    w: packed.atlasW,
    h: packed.atlasH,
  });
}

// Export diagnostic contact sheet -> artifacts/m12-hero-hd-300.png
{
  const ARTIFACTS_ROOT = path.join(PROJECT_ROOT, 'artifacts');
  fs.mkdirSync(ARTIFACTS_ROOT, { recursive: true });
  const cellW = 340;
  const cellH = 360;
  const cardW = cellW * 8;
  const cardH = cellH * 3;
  const sheet = new Uint8ClampedArray(cardW * cardH * 4);
  for (let i = 0; i < cardW * cardH; i++) {
    const idx = i * 4;
    sheet[idx] = 11;
    sheet[idx + 1] = 15;
    sheet[idx + 2] = 31;
    sheet[idx + 3] = 255;
  }

  const drawRect = (rx, ry, rw, rh, r, g, b, a = 255) => {
    for (let y = Math.max(0, ry); y < Math.min(cardH, ry + rh); y++) {
      for (let x = Math.max(0, rx); x < Math.min(cardW, rx + rw); x++) {
        const idx = (y * cardW + x) * 4;
        const k = a / 255;
        sheet[idx] = Math.round(sheet[idx] * (1 - k) + r * k);
        sheet[idx + 1] = Math.round(sheet[idx + 1] * (1 - k) + g * k);
        sheet[idx + 2] = Math.round(sheet[idx + 2] * (1 - k) + b * k);
      }
    }
  };

  for (let row = 0; row < 3; row++) {
    const baseY = row * cellH + 318;
    drawRect(0, baseY, cardW, 2, 61, 245, 255, 220);
    for (let col = 0; col < 8; col++) {
      const cx = col * cellW;
      const cy = row * cellH;
      drawRect(cx, cy, 1, cellH, 36, 48, 84, 180);
      const item = heroContactEntries[row][col];
      const anchorPxX = Math.round(item.anchorX * item.w);
      const anchorPxY = Math.round(item.anchorY * item.h);
      const dstX = cx + Math.round(cellW * 0.5) - anchorPxX;
      const dstY = baseY - anchorPxY;
      for (let sy = 0; sy < item.h; sy++) {
        const ty = dstY + sy;
        if (ty < 0 || ty >= cardH) continue;
        for (let sx = 0; sx < item.w; sx++) {
          const tx = dstX + sx;
          if (tx < 0 || tx >= cardW) continue;
          const si = (sy * item.w + sx) * 4;
          const sa = item.rgba[si + 3] / 255;
          if (sa <= 0) continue;
          const ti = (ty * cardW + tx) * 4;
          sheet[ti] = Math.round(item.rgba[si] * sa + sheet[ti] * (1 - sa));
          sheet[ti + 1] = Math.round(item.rgba[si + 1] * sa + sheet[ti + 1] * (1 - sa));
          sheet[ti + 2] = Math.round(item.rgba[si + 2] * sa + sheet[ti + 2] * (1 - sa));
        }
      }
      const ax = cx + Math.round(cellW * 0.5);
      drawRect(ax - 10, baseY - 1, 21, 3, 255, 43, 74, 255);
      drawRect(ax - 1, baseY - 10, 3, 21, 255, 43, 74, 255);
    }
  }
  const contactPath = path.join(ARTIFACTS_ROOT, 'm12-hero-hd-300.png');
  fs.writeFileSync(contactPath, encodePNG(cardW, cardH, sheet));
  console.log(`Exported HD diagnostic contact sheet: ${contactPath} (${cardW}x${cardH})`);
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

const enemyDisplayRecords = [];
for (let i = 0; i < 4; i++) {
  const name = ENEMY_NAMES[i];
  const scaled = addDarkOutline(scaleToMaxDim(enemyComps[i], 132), 2); // 2x scale -> scaled per-enemy in CombatRenderer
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
  enemyDisplayRecords.push({ name, sprite: scaled, flash });
  console.log(`Extracted ${name}: ${enemyComps[i].w}x${enemyComps[i].h} -> ${scaled.w}x${scaled.h}`);
}

// ---------------------------------------------------------------------------
// 2b. Process 4 Hand-Drawn V2 Yokai from enemies_v2_sheet.jpg (Connected Components!)
// ---------------------------------------------------------------------------
{
  const v2Img = decodeImage(path.join(ART_DIR, 'enemies_v2_sheet.jpg'));
  const v2Keyed = chromaKeyAndDespill(v2Img.rgba, v2Img.w, v2Img.h, {
    hardExcess: 42,
    softExcess: 16,
    minGreen: 75,
  });
  const w = v2Img.w;
  const h = v2Img.h;
  const visited = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const allComps = [];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const start = y * w + x;
      if (visited[start] || v2Keyed[start * 4 + 3] <= 10) continue;
      let sp = 0;
      stack[sp++] = start;
      visited[start] = 1;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      const pixels = [];

      while (sp > 0) {
        const cur = stack[--sp];
        pixels.push(cur);
        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        if (cx > 0 && !visited[cur - 1] && v2Keyed[(cur - 1) * 4 + 3] > 10) {
          visited[cur - 1] = 1;
          stack[sp++] = cur - 1;
        }
        if (cx + 1 < w && !visited[cur + 1] && v2Keyed[(cur + 1) * 4 + 3] > 10) {
          visited[cur + 1] = 1;
          stack[sp++] = cur + 1;
        }
        if (cy > 0 && !visited[cur - w] && v2Keyed[(cur - w) * 4 + 3] > 10) {
          visited[cur - w] = 1;
          stack[sp++] = cur - w;
        }
        if (cy + 1 < h && !visited[cur + w] && v2Keyed[(cur + w) * 4 + 3] > 10) {
          visited[cur + w] = 1;
          stack[sp++] = cur + w;
        }
      }
      if (pixels.length >= 35) {
        allComps.push({
          minX,
          maxX,
          minY,
          maxY,
          cx: (minX + maxX) * 0.5,
          cy: (minY + maxY) * 0.5,
          pixels,
        });
      }
    }
  }

  const majors = allComps.filter((c) => c.pixels.length >= 5000).sort((a, b) => a.cx - b.cx);
  if (majors.length !== 4) {
    throw new Error(`Expected 4 major components in enemies_v2_sheet.jpg, got ${majors.length}`);
  }
  const minors = allComps.filter((c) => c.pixels.length < 5000);
  for (const m of minors) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < majors.length; i++) {
      const mj = majors[i];
      const d = Math.hypot(m.cx - mj.cx, m.cy - mj.cy);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    const target = majors[bestIdx];
    target.minX = Math.min(target.minX, m.minX);
    target.maxX = Math.max(target.maxX, m.maxX);
    target.minY = Math.min(target.minY, m.minY);
    target.maxY = Math.max(target.maxY, m.maxY);
    target.pixels.push(...m.pixels);
  }

  const V2_ENEMY_SPECS = [
    { name: 'enemy_skeleton', maxDim: 136 },
    { name: 'enemy_noh_mask', maxDim: 136 },
    { name: 'enemy_tengu', maxDim: 152 },
    { name: 'enemy_faceless', maxDim: 136 },
  ];

  for (let i = 0; i < 4; i++) {
    const spec = V2_ENEMY_SPECS[i];
    const comp = majors[i];
    const pad = 2;
    const x0 = Math.max(0, comp.minX - pad);
    const y0 = Math.max(0, comp.minY - pad);
    const x1 = Math.min(w - 1, comp.maxX + pad);
    const y1 = Math.min(h - 1, comp.maxY + pad);
    const cw = x1 - x0 + 1;
    const ch = y1 - y0 + 1;
    const compRgba = new Uint8ClampedArray(cw * ch * 4);
    for (const p of comp.pixels) {
      const px = p % w;
      const py = (p - px) / w;
      const si = p * 4;
      const di = ((py - y0) * cw + (px - x0)) * 4;
      compRgba[di] = v2Keyed[si];
      compRgba[di + 1] = v2Keyed[si + 1];
      compRgba[di + 2] = v2Keyed[si + 2];
      compRgba[di + 3] = v2Keyed[si + 3];
    }
    const scaled = addDarkOutline(scaleToMaxDim({ w: cw, h: ch, rgba: compRgba }, spec.maxDim), 2, [8, 10, 22]);
    atlasItems.push({
      name: spec.name,
      w: scaled.w,
      h: scaled.h,
      rgba: scaled.rgba,
      anchorX: 0.5,
      anchorY: 0.85,
    });
    const flash = makeWhiteFlashSilhouette(scaled);
    atlasItems.push({
      name: `${spec.name}_flash`,
      w: flash.w,
      h: flash.h,
      rgba: flash.rgba,
      anchorX: 0.5,
      anchorY: 0.85,
    });
    enemyDisplayRecords.push({ name: spec.name, sprite: scaled, flash });
    console.log(`Extracted V2 ${spec.name}: ${cw}x${ch} -> ${scaled.w}x${scaled.h}`);
  }
}

// Export diagnostic 8-enemy sheet -> artifacts/m12-enemies-v2.png
{
  const ARTIFACTS_ROOT = path.join(PROJECT_ROOT, 'artifacts');
  fs.mkdirSync(ARTIFACTS_ROOT, { recursive: true });
  const cellW = 190;
  const cellH = 190;
  const cardW = cellW * 8;
  const cardH = cellH * 2;
  const sheet = new Uint8ClampedArray(cardW * cardH * 4);
  for (let i = 0; i < cardW * cardH; i++) {
    const idx = i * 4;
    sheet[idx] = 14;
    sheet[idx + 1] = 20;
    sheet[idx + 2] = 40;
    sheet[idx + 3] = 255;
  }
  const blit = (spr, dstX, dstY) => {
    for (let sy = 0; sy < spr.h; sy++) {
      const ty = dstY + sy;
      if (ty < 0 || ty >= cardH) continue;
      for (let sx = 0; sx < spr.w; sx++) {
        const tx = dstX + sx;
        if (tx < 0 || tx >= cardW) continue;
        const si = (sy * spr.w + sx) * 4;
        const sa = spr.rgba[si + 3] / 255;
        if (sa <= 0) continue;
        const ti = (ty * cardW + tx) * 4;
        sheet[ti] = Math.round(spr.rgba[si] * sa + sheet[ti] * (1 - sa));
        sheet[ti + 1] = Math.round(spr.rgba[si + 1] * sa + sheet[ti + 1] * (1 - sa));
        sheet[ti + 2] = Math.round(spr.rgba[si + 2] * sa + sheet[ti + 2] * (1 - sa));
      }
    }
  };
  for (let col = 0; col < enemyDisplayRecords.length; col++) {
    const rec = enemyDisplayRecords[col];
    const cx = col * cellW;
    blit(rec.sprite, cx + Math.round((cellW - rec.sprite.w) * 0.5), Math.round((cellH - rec.sprite.h) * 0.5));
    blit(rec.flash, cx + Math.round((cellW - rec.flash.w) * 0.5), cellH + Math.round((cellH - rec.flash.h) * 0.5));
  }
  const enemiesOutPath = path.join(ARTIFACTS_ROOT, 'm12-enemies-v2.png');
  fs.writeFileSync(enemiesOutPath, encodePNG(cardW, cardH, sheet));
  console.log(`Exported V2 enemies diagnostic sheet: ${enemiesOutPath} (${cardW}x${cardH})`);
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
// 5. Extract Hand-Drawn Pickups (pickups_v2_sheet.jpg) & Chest/Projectiles (chest_and_skills_sheet.jpg)
// ---------------------------------------------------------------------------
{
  const pickupsImg = decodeImage(path.join(ART_DIR, 'pickups_v2_sheet.jpg'));
  const pickupsKeyed = chromaKeyAndDespill(pickupsImg.rgba, pickupsImg.w, pickupsImg.h, {
    hardExcess: 42,
    softExcess: 15,
    minGreen: 75,
  });
  const PICKUP_GRID_NAMES = [
    ['xp_gem', 'pickup_heal_pill', 'pickup_magnet'],
    ['pickup_bomb', 'pickup_stardust', 'pickup_evolve_charm'],
  ];
  const PICKUP_TARGET_MAX = {
    xp_gem: 34,
    pickup_heal_pill: 64,
    pickup_magnet: 64,
    pickup_bomb: 66,
    pickup_stardust: 64,
    pickup_evolve_charm: 64,
  };
  const pkCellW = Math.floor(pickupsImg.w / 3);
  const pkCellH = Math.floor(pickupsImg.h / 2);
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      const name = PICKUP_GRID_NAMES[row][col];
      const cellRgba = cropRegion(
        pickupsKeyed,
        pickupsImg.w,
        col * pkCellW,
        row * pkCellH,
        pkCellW,
        pkCellH,
      );
      const trimmed = trimOpaqueBounds(cellRgba, pkCellW, pkCellH, 1);
      const scaled = scaleToMaxDim(trimmed, PICKUP_TARGET_MAX[name]);
      atlasItems.push({
        name,
        w: scaled.w,
        h: scaled.h,
        rgba: scaled.rgba,
        anchorX: 0.5,
        anchorY: 0.5,
      });
      console.log(`Extracted ${name} (v2): ${trimmed.w}x${trimmed.h} -> ${scaled.w}x${scaled.h}`);
    }
  }
}

{
  const skillsImg = decodeImage(path.join(ART_DIR, 'chest_and_skills_sheet.jpg'));
  const skillsKeyed = chromaKeyAndDespill(skillsImg.rgba, skillsImg.w, skillsImg.h, {
    hardExcess: 42,
    softExcess: 15,
    minGreen: 75,
  });
  const SKILL_GRID_NAMES = [
    ['proj_talisman', 'proj_blade', 'proj_foxfire'],
    ['proj_water_orb', 'proj_boss_orb', 'prop_chest'],
  ];
  const SKILL_TARGET_MAX = {
    proj_talisman: 46,
    proj_blade: 58,
    proj_foxfire: 54,
    proj_water_orb: 40,
    proj_boss_orb: 48,
    prop_chest: 118,
  };
  const skCellW = Math.floor(skillsImg.w / 3);
  const skCellH = Math.floor(skillsImg.h / 2);
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      const name = SKILL_GRID_NAMES[row][col];
      const cellRgba = cropRegion(
        skillsKeyed,
        skillsImg.w,
        col * skCellW,
        row * skCellH,
        skCellW,
        skCellH,
      );
      const trimmed = trimOpaqueBounds(cellRgba, skCellW, skCellH, 1);
      const scaled = scaleToMaxDim(trimmed, SKILL_TARGET_MAX[name]);
      atlasItems.push({
        name,
        w: scaled.w,
        h: scaled.h,
        rgba: scaled.rgba,
        anchorX: 0.5,
        anchorY: name === 'prop_chest' ? 0.86 : 0.5,
      });
      console.log(`Extracted ${name} (v2): ${trimmed.w}x${trimmed.h} -> ${scaled.w}x${scaled.h}`);
    }
  }
}

// ---------------------------------------------------------------------------
// 5b. Bake Shared Helper Masks / Glows / Shadows into the same Atlas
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
encodeWebp(atlasRgba, ATLAS_W, ATLAS_H, mainAtlasWebp, 86, false, 94);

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
// 9. 3-Hero Portraits (256x256 q88) & Standees (maxDim 520, defringed + 1px dark outline, q86)
// ---------------------------------------------------------------------------
const HERO_CONCEPT_SPECS = [
  {
    src: 'hero_feiyin_concept.jpg',
    portraitOut: 'hero-feiyin-portrait.webp',
    standOut: 'hero-feiyin-stand.webp',
    cropRatioH: 0.6,
    cropBiasX: 0.48,
    glowBase: [11, 15, 31],
    glowTint: [34, 14, 38],
  },
  {
    src: 'hero_yoruha_concept.jpg',
    portraitOut: 'hero-yoruha-portrait.webp',
    standOut: 'hero-yoruha-stand.webp',
    cropRatioH: 0.54,
    cropBiasX: 0.42,
    glowBase: [8, 16, 34],
    glowTint: [14, 38, 56],
  },
  {
    src: 'hero_aoko_concept.jpg',
    portraitOut: 'hero-aoko-portrait.webp',
    standOut: 'hero-aoko-stand.webp',
    cropRatioH: 0.52,
    cropBiasX: 0.52,
    glowBase: [20, 12, 36],
    glowTint: [44, 28, 30],
  },
];

const standAndPortraitBytes = [];
for (const hSpec of HERO_CONCEPT_SPECS) {
  const cImg = decodeImage(path.join(ART_DIR, hSpec.src));
  const cKeyed = chromaKeyAndDespill(cImg.rgba, cImg.w, cImg.h, {
    hardExcess: 42,
    softExcess: 16,
    minGreen: 75,
  });
  const cTrimmed = trimOpaqueBounds(cKeyed, cImg.w, cImg.h, 12);

  // Portrait crop (256x256 with hero-specific dark glow)
  const cropSide = Math.min(cTrimmed.w, Math.round(cTrimmed.h * hSpec.cropRatioH));
  const cropX = Math.max(
    0,
    Math.min(cTrimmed.w - cropSide, Math.round((cTrimmed.w - cropSide) * hSpec.cropBiasX)),
  );
  const portraitRaw = cropRegion(cTrimmed.rgba, cTrimmed.w, cropX, 0, cropSide, cropSide);
  const portraitResized = resizeRgba(portraitRaw, cropSide, cropSide, 256, 256);
  const portraitBg = new Uint8ClampedArray(256 * 256 * 4);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 4;
      const d = Math.hypot(x - 128, y - 110) / 160;
      const glow = Math.max(0, 1 - d);
      const bgR = Math.round(hSpec.glowBase[0] + glow * hSpec.glowTint[0]);
      const bgG = Math.round(hSpec.glowBase[1] + glow * hSpec.glowTint[1]);
      const bgB = Math.round(hSpec.glowBase[2] + glow * hSpec.glowTint[2]);
      const a = portraitResized[i + 3] / 255;
      portraitBg[i] = Math.round(portraitResized[i] * a + bgR * (1 - a));
      portraitBg[i + 1] = Math.round(portraitResized[i + 1] * a + bgG * (1 - a));
      portraitBg[i + 2] = Math.round(portraitResized[i + 2] * a + bgB * (1 - a));
      portraitBg[i + 3] = 255;
    }
  }
  const pOut = path.join(OUT_DIR, hSpec.portraitOut);
  encodeWebp(portraitBg, 256, 256, pOut, 88, false);

  // Full-body cutout standee (maxDim 520, defringed + 1px dark outline, q86)
  const standRaw = scaleToMaxDim(cTrimmed, 520);
  for (let i = 0; i < standRaw.w * standRaw.h; i++) {
    const idx = i * 4;
    const a = standRaw.rgba[idx + 3];
    if (a > 0 && a < 235) {
      const k = Math.pow(a / 235, 1.5);
      standRaw.rgba[idx] = Math.round(standRaw.rgba[idx] * k + 11 * (1 - k));
      standRaw.rgba[idx + 1] = Math.round(standRaw.rgba[idx + 1] * k + 15 * (1 - k));
      standRaw.rgba[idx + 2] = Math.round(standRaw.rgba[idx + 2] * k + 31 * (1 - k));
    }
  }
  const standOutlined = addDarkOutline(standRaw, 1, [11, 15, 31]);
  const sOut = path.join(OUT_DIR, hSpec.standOut);
  encodeWebp(standOutlined.rgba, standOutlined.w, standOutlined.h, sOut, 86, false, 94);
  standAndPortraitBytes.push({ pOut, sOut, sw: standOutlined.w, sh: standOutlined.h });
}

// Clean up legacy M3/M4 standalone fx-atlas files so only unified main-atlas remains
for (const oldFile of ['fx-atlas.webp', 'fx-atlas.json']) {
  const p = path.join(OUT_DIR, oldFile);
  if (fs.existsSync(p)) fs.unlinkSync(p);
}

const statKb = (p) => (fs.statSync(p).size / 1024).toFixed(2);
const atlasBudgetBytes = 1300 * 1024;
const sumAtlasesBytes = () =>
  fs.statSync(mainAtlasWebp).size +
  heroAtlasRecords.reduce((acc, rec) => acc + fs.statSync(rec.webpPath).size, 0);

for (const q of [84, 82]) {
  if (sumAtlasesBytes() <= atlasBudgetBytes) break;
  console.log(`Atlas total ${(sumAtlasesBytes() / 1024).toFixed(1)}KB > 1300KB, re-encoding at q=${q}...`);
  encodeWebp(atlasRgba, ATLAS_W, ATLAS_H, mainAtlasWebp, q, false, 92);
  for (const rec of heroAtlasRecords) {
    encodeWebp(rec.rgba, rec.w, rec.h, rec.webpPath, q, false, 92);
  }
}

console.log('--- Art Atlas Summary ---');
console.log(`main-atlas.webp (${ATLAS_W}x${ATLAS_H}, ${atlasItems.length} frames): ${statKb(mainAtlasWebp)} KB`);
console.log(`main-atlas.json: ${statKb(mainAtlasJson)} KB`);
for (const rec of heroAtlasRecords) {
  console.log(`${rec.name} (${rec.w}x${rec.h}): ${statKb(rec.webpPath)} KB`);
}
console.log(`4-atlas combined size: ${(sumAtlasesBytes() / 1024).toFixed(2)} KB (limit <= 1300 KB)`);
console.log(`floor-tile.webp (${floorTarget}x${floorTarget}): ${statKb(floorWebp)} KB`);
let totalBytes = sumAtlasesBytes() + fs.statSync(floorWebp).size;
for (const sp of standAndPortraitBytes) {
  console.log(`${path.basename(sp.pOut)} (256x256): ${statKb(sp.pOut)} KB`);
  console.log(`${path.basename(sp.sOut)} (${sp.sw}x${sp.sh}): ${statKb(sp.sOut)} KB`);
  totalBytes += fs.statSync(sp.pOut).size + fs.statSync(sp.sOut).size;
}
console.log(`Total WebP art+vfx size: ${(totalBytes / 1024).toFixed(2)} KB (${(totalBytes / 1024 / 1024).toFixed(2)} MB)`);
