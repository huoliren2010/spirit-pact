import mainAtlasJson from '../../assets/atlas/main-atlas.json';
import mainAtlasWebpUrl from '../../assets/atlas/main-atlas.webp?url';
import { HEROES, type HeroId } from '../data/heroes.ts';
import type { UpgradeOption } from '../sim/progression.ts';
import { HERO_UI_ASSETS } from './heroAssets.ts';

interface AtlasFrameRect {
  frame: { x: number; y: number; w: number; h: number };
  anchor?: { x: number; y: number };
}

const FRAMES = mainAtlasJson.frames as Record<string, AtlasFrameRect>;

let atlasImg: HTMLImageElement | null = null;
const heroStandImages: Partial<Record<HeroId, HTMLImageElement>> = {};
let tintScratchCanvas: HTMLCanvasElement | null = null;
let tintScratchCtx: CanvasRenderingContext2D | null = null;

export function preloadCardPreviewAssets(): void {
  if (typeof Image === 'undefined') return;
  if (!atlasImg) {
    atlasImg = new Image();
    atlasImg.src = mainAtlasWebpUrl;
  }
  (['hero_miko', 'hero_ronin', 'hero_kitsune'] as HeroId[]).forEach((hid) => {
    if (!heroStandImages[hid]) {
      const img = new Image();
      img.src = HERO_UI_ASSETS[hid].standUrl;
      heroStandImages[hid] = img;
    }
  });
}

function getTintScratch(w: number, h: number): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!tintScratchCanvas) {
    tintScratchCanvas = document.createElement('canvas');
    tintScratchCtx = tintScratchCanvas.getContext('2d');
  }
  if (tintScratchCanvas.width < w || tintScratchCanvas.height < h) {
    tintScratchCanvas.width = Math.max(w, tintScratchCanvas.width);
    tintScratchCanvas.height = Math.max(h, tintScratchCanvas.height);
  }
  return tintScratchCtx;
}

function drawAtlasFrame(
  ctx: CanvasRenderingContext2D,
  name: string,
  dx: number,
  dy: number,
  scale: number,
  opts?: { rotation?: number; alpha?: number; tint?: string; flipX?: boolean },
): void {
  if (!atlasImg || !atlasImg.complete || atlasImg.naturalWidth === 0) return;
  const spec = FRAMES[name];
  if (!spec) return;
  const { x, y, w, h } = spec.frame;
  const ax = spec.anchor?.x ?? 0.5;
  const ay = spec.anchor?.y ?? 0.5;

  ctx.save();
  ctx.translate(dx, dy);
  if (opts?.rotation) ctx.rotate(opts.rotation);
  if (opts?.flipX) ctx.scale(-1, 1);
  if (opts?.alpha !== undefined) ctx.globalAlpha *= opts.alpha;

  if (opts?.tint) {
    const tctx = getTintScratch(w, h);
    if (tctx && tintScratchCanvas) {
      tctx.globalCompositeOperation = 'source-over';
      tctx.clearRect(0, 0, w, h);
      tctx.drawImage(atlasImg, x, y, w, h, 0, 0, w, h);
      tctx.globalCompositeOperation = 'source-atop';
      tctx.fillStyle = opts.tint;
      tctx.globalAlpha = 0.68;
      tctx.fillRect(0, 0, w, h);
      tctx.globalAlpha = 1;
      tctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(
        tintScratchCanvas,
        0,
        0,
        w,
        h,
        -w * ax * scale,
        -h * ay * scale,
        w * scale,
        h * scale,
      );
      ctx.restore();
      return;
    }
  }

  ctx.drawImage(atlasImg, x, y, w, h, -w * ax * scale, -h * ay * scale, w * scale, h * scale);
  ctx.restore();
}

function drawHeroSprite(
  ctx: CanvasRenderingContext2D,
  heroId: HeroId,
  x: number,
  y: number,
  scale: number,
  opts?: { alpha?: number; dashTilt?: number },
): void {
  const standImg = heroStandImages[heroId];
  if (standImg && standImg.complete && standImg.naturalWidth > 0) {
    const w = standImg.naturalWidth * scale;
    const h = standImg.naturalHeight * scale;
    ctx.save();
    ctx.translate(x, y);
    if (opts?.dashTilt) ctx.rotate(opts.dashTilt);
    if (opts?.alpha !== undefined) ctx.globalAlpha *= opts.alpha;
    ctx.drawImage(standImg, -w * 0.5, -h * 0.88, w, h);
    ctx.restore();
    return;
  }
  const prefix = HEROES[heroId]?.spritePrefix ?? 'hero_miko';
  drawAtlasFrame(ctx, `${prefix}_idle_0`, x, y, scale * 0.62, opts);
}

function drawTargetYokai(
  ctx: CanvasRenderingContext2D,
  kind: 'enemy_lantern' | 'enemy_kappa',
  flashKind: 'enemy_lantern_flash' | 'enemy_kappa_flash',
  ex: number,
  ey: number,
  hitPhase: number,
): void {
  if (hitPhase > 0.72 && hitPhase < 0.96) return;

  const inFlash = hitPhase >= 0 && hitPhase <= 0.28;
  const dying = hitPhase > 0.28 && hitPhase <= 0.72;
  const knockX = hitPhase >= 0 ? Math.min(10, hitPhase * 42) : 0;
  const alpha = dying ? Math.max(0, 1 - (hitPhase - 0.28) / 0.44) : 1;
  const sc = inFlash ? 0.36 : 0.32;

  drawAtlasFrame(ctx, 'soft_shadow', ex + knockX, ey + 2, 0.52, { alpha: alpha * 0.65 });
  drawAtlasFrame(ctx, inFlash ? flashKind : kind, ex + knockX, ey, sc, {
    alpha,
    flipX: true,
  });

  if (inFlash) {
    const fIdx = Math.min(4, Math.floor((hitPhase / 0.28) * 5));
    drawAtlasFrame(ctx, `fx_hit_${fIdx}`, ex + knockX, ey - 18, 0.62);
  }
  if (dying && hitPhase < 0.56) {
    const dIdx = Math.min(6, Math.floor(((hitPhase - 0.28) / 0.28) * 7));
    drawAtlasFrame(ctx, `fx_death_${dIdx}`, ex + knockX, ey - 16, 0.72);
  }
}

export function drawChestHeroPreviewFrame(
  ctx: CanvasRenderingContext2D,
  tSec: number,
  w = 132,
  h = 106,
): void {
  preloadCardPreviewAssets();
  ctx.clearRect(0, 0, w, h);
  const cx = w * 0.5;
  const cy = h * 0.56;
  const pulse = 0.88 + Math.sin(tSec * 4.5) * 0.12;

  const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, 56 * pulse);
  grad.addColorStop(0, 'rgba(255, 232, 117, 0.55)');
  grad.addColorStop(0.55, 'rgba(61, 245, 255, 0.22)');
  grad.addColorStop(1, 'rgba(11, 15, 31, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(255, 211, 107, 0.5)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx, cy, 38 * pulse, 0, Math.PI * 2);
  ctx.stroke();

  const bob = Math.sin(tSec * 3.2) * 3;
  drawAtlasFrame(ctx, 'prop_chest', cx, cy + 20 + bob, 0.72);

  for (let i = 0; i < 6; i++) {
    const ang = tSec * 1.6 + (i / 6) * Math.PI * 2;
    const sx = cx + Math.cos(ang) * 44;
    const sy = cy - 4 + Math.sin(ang) * 28;
    const r = 1.8 + Math.sin(tSec * 5 + i) * 0.9;
    ctx.fillStyle = i % 2 === 0 ? '#ffd36b' : '#7df9ff';
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(0.8, r), 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawAtlasIconPreview(
  ctx: CanvasRenderingContext2D,
  frameName: string,
  w = 48,
  h = 48,
): void {
  preloadCardPreviewAssets();
  ctx.clearRect(0, 0, w, h);
  drawAtlasFrame(ctx, frameName, w * 0.5, h * 0.54, 0.74);
}

/**
 * 2-second looping Canvas2D simulation preview using real Atlas character,
 * enemy, projectile, and pixelfx textures:
 * cast -> travel -> white-flash hit + knockback -> death burst -> respawn.
 */
export function drawUpgradePreviewFrame(
  ctx: CanvasRenderingContext2D,
  opt: UpgradeOption | { id: string },
  tSec: number,
  w = 220,
  h = 74,
  heroId: HeroId = 'hero_miko',
): void {
  preloadCardPreviewAssets();
  const safeT = Number.isFinite(tSec) ? tSec : 0;
  const wrapped = ((safeT % 2.0) + 2.0) % 2.0;
  const phase = wrapped / 2.0; // 2-second loop [0, 1)
  ctx.clearRect(0, 0, w, h);

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#0d132b');
  bg.addColorStop(1, '#1b2242');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(255, 211, 107, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h - 12);
  ctx.lineTo(w, h - 12);
  ctx.stroke();

  const hx = 40;
  const hy = h - 13;
  const ex = w - 42;
  const ey = h - 13;
  const id = opt.id;

  drawAtlasFrame(ctx, 'soft_shadow', hx, hy + 2, 0.58, { alpha: 0.7 });

  const drawHero = (dx: number, dy: number, sc: number, opts?: { alpha?: number; dashTilt?: number }) =>
    drawHeroSprite(ctx, heroId, dx, dy, sc, opts);

  if (id === 'w_talisman' || id === 'evo_talisman_rain' || id === 'evo_talisman_pierce') {
    const isRain = id === 'evo_talisman_rain';
    const isPierce = id === 'evo_talisman_pierce';
    drawHero(hx, hy, 0.09);

    const hitP = (phase - 0.42) * 1.45;
    if (isPierce) {
      drawTargetYokai(ctx, 'enemy_lantern', 'enemy_lantern_flash', ex - 38, ey, hitP);
      drawTargetYokai(ctx, 'enemy_kappa', 'enemy_kappa_flash', ex + 4, ey, (phase - 0.54) * 1.45);
    } else {
      drawTargetYokai(ctx, 'enemy_lantern', 'enemy_lantern_flash', ex, ey, hitP);
      if (isRain) {
        drawTargetYokai(ctx, 'enemy_kappa', 'enemy_kappa_flash', ex - 16, ey - 18, (phase - 0.46) * 1.45);
      }
    }

    const flight = Math.min(1, phase / 0.52);
    if (phase < 0.72) {
      const count = isRain ? 6 : isPierce ? 1 : 2;
      for (let i = 0; i < count; i++) {
        const spread = (i - (count - 1) * 0.5) * (isRain ? 7.5 : 10);
        const px = hx + 16 + flight * (ex - hx - 12);
        const py = hy - 22 + Math.sin(flight * Math.PI) * spread;
        drawAtlasFrame(ctx, 'proj_talisman', px, py, isPierce ? 1.12 : 0.72, {
          tint: isPierce ? '#ffe875' : isRain ? '#3df5ff' : undefined,
          rotation: spread * 0.025,
        });
      }
      if (isRain && phase > 0.42 && phase < 0.68) {
        const bIdx = Math.min(5, Math.floor(((phase - 0.42) / 0.26) * 6));
        drawAtlasFrame(ctx, `fx_fire_burst_${bIdx}`, ex - 6, ey - 20, 0.85, { tint: '#3df5ff' });
      }
    }
  } else if (id === 'w_blade' || id === 'evo_blade_ring' || id === 'evo_blade_gale') {
    if (id === 'evo_blade_ring') {
      drawHero(hx + 12, hy, 0.09);
      drawTargetYokai(ctx, 'enemy_lantern', 'enemy_lantern_flash', ex - 6, ey, (phase - 0.35) * 1.35);
      for (let k = 0; k < 4; k++) {
        const ang = phase * Math.PI * 4 + (k * Math.PI) / 2;
        const bx = hx + 12 + Math.cos(ang) * 28;
        const by = hy - 22 + Math.sin(ang) * 18;
        drawAtlasFrame(ctx, 'proj_blade', bx, by, 0.78, {
          tint: '#3df5ff',
          rotation: ang + Math.PI * 0.5,
        });
      }
    } else if (id === 'evo_blade_gale') {
      const dashX = hx + Math.sin(Math.min(1, phase * 1.4) * Math.PI * 0.5) * 46;
      drawHero(dashX, hy, 0.09, { dashTilt: phase < 0.5 ? 0.24 : 0 });
      drawTargetYokai(ctx, 'enemy_lantern', 'enemy_lantern_flash', ex, ey, (phase - 0.38) * 1.45);
      for (let t = 0; t < 3; t++) {
        if (phase > 0.12 + t * 0.08) {
          drawAtlasFrame(ctx, 'proj_blade', hx + 20 + t * 26, hy - 20, 0.92, {
            tint: '#ffe875',
            rotation: t * 0.4,
            alpha: Math.max(0.25, 1 - phase),
          });
        }
      }
    } else {
      drawHero(hx, hy, 0.092);
      drawTargetYokai(ctx, 'enemy_lantern', 'enemy_lantern_flash', ex, ey, (phase - 0.42) * 1.45);
      const u = phase < 0.5 ? phase * 2 : (1 - phase) * 2;
      const bx = hx + 14 + u * (ex - hx - 12);
      const by = hy - 22 - Math.sin(phase * Math.PI * 2) * 8;
      drawAtlasFrame(ctx, 'proj_blade', bx, by, 0.85, { rotation: phase * Math.PI * 8 });
    }
  } else if (id === 'w_kitsune_ring' || id === 'evo_kitsune_nine' || id === 'evo_kitsune_thunder') {
    const isNine = id === 'evo_kitsune_nine';
    const isThunder = id === 'evo_kitsune_thunder';
    drawHero(hx + 14, hy, 0.09);
    drawTargetYokai(ctx, 'enemy_lantern', 'enemy_lantern_flash', ex - 18, ey, (phase - 0.38) * 1.4);
    if (isThunder) {
      drawTargetYokai(ctx, 'enemy_kappa', 'enemy_kappa_flash', ex + 10, ey - 14, (phase - 0.45) * 1.4);
    }

    const count = isNine ? 9 : 4;
    const radX = isNine ? 34 : 26;
    const radY = isNine ? 22 : 17;
    for (let k = 0; k < count; k++) {
      const ang = phase * Math.PI * 2 + (k / count) * Math.PI * 2;
      const ox = hx + 14 + Math.cos(ang) * radX;
      const oy = hy - 22 + Math.sin(ang) * radY;
      drawAtlasFrame(ctx, 'proj_foxfire', ox, oy, isNine ? 0.76 : 0.58, {
        tint: isNine ? '#ffb74d' : isThunder ? '#3df5ff' : undefined,
      });
    }
    if (isThunder && phase > 0.36 && phase < 0.7) {
      const lIdx = Math.min(4, Math.floor(((phase - 0.36) / 0.34) * 5));
      drawAtlasFrame(ctx, `fx_lightning_${lIdx}`, ex - 4, ey - 20, 0.95, { tint: '#3df5ff' });
    }
  } else if (id === 'p_spirit') {
    // 聚灵符: enlarged crimson-gold talisman hits enemy & pops big golden crit number 32!
    drawHero(hx, hy, 0.092);
    drawTargetYokai(ctx, 'enemy_lantern', 'enemy_lantern_flash', ex, ey, (phase - 0.36) * 1.45);
    const p = Math.min(1, phase / 0.45);
    if (phase < 0.55) {
      drawAtlasFrame(ctx, 'proj_talisman', hx + 16 + p * (ex - hx - 16), hy - 22, 1.25, {
        tint: '#ffd36b',
      });
    }
    if (phase >= 0.38 && phase < 0.85) {
      const bIdx = Math.min(5, Math.floor(((phase - 0.38) / 0.47) * 6));
      drawAtlasFrame(ctx, `fx_fire_burst_${bIdx}`, ex - 4, ey - 20, 0.9, { tint: '#ffd36b' });
      ctx.save();
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#1f080e';
      const lift = (phase - 0.38) * 28;
      ctx.strokeText('32!', ex - 2, ey - 32 - lift);
      ctx.fillStyle = '#ffe875';
      ctx.fillText('32!', ex - 2, ey - 32 - lift);
      ctx.restore();
    }
  } else if (id === 'p_haste') {
    // 急行脚绊: high-speed horizontal sprint + 3 cyan speed-line afterimage silhouettes
    const runX = 28 + phase * (w - 64);
    for (let s = 1; s <= 3; s++) {
      const gx = runX - s * 18;
      if (gx > 12) {
        drawHero(gx, hy, 0.088, { alpha: 0.48 - s * 0.12, dashTilt: 0.16 });
      }
      ctx.strokeStyle = `rgba(61, 245, 255, ${0.75 - s * 0.18})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(Math.max(6, runX - s * 22 - 14), hy - 14 - s * 9);
      ctx.lineTo(Math.max(12, runX - s * 10), hy - 14 - s * 9);
      ctx.stroke();
    }
    drawHero(runX, hy, 0.094, { dashTilt: 0.18 });
  } else if (id === 'p_magatama') {
    // 招财勾玉: wide pulsing magnet ring pulls 8 scattered XP gems from every direction
    const cx = w * 0.48;
    const cy = h * 0.56;
    const ringR = 54 - (phase * 36) % 36;
    ctx.strokeStyle = 'rgba(61, 245, 255, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, ringR, ringR * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();
    drawHero(cx, hy, 0.09);
    for (let g = 0; g < 8; g++) {
      const ang = (g / 8) * Math.PI * 2 + phase * 1.4;
      const dist = (1 - ((phase + g * 0.1) % 1)) * 74 + 10;
      const gx = cx + Math.cos(ang) * dist;
      const gy = cy + Math.sin(ang) * dist * 0.52;
      drawAtlasFrame(ctx, 'xp_gem', gx, gy, 0.78);
    }
  } else if (id === 'p_bell') {
    // 巫女银铃: chime shockwaves around hero + rapid-fire stream of 6 staggered shots
    drawHero(hx, hy, 0.092);
    drawTargetYokai(ctx, 'enemy_kappa', 'enemy_kappa_flash', ex, ey, ((phase * 2) % 1) - 0.35);
    const waveR = Math.max(1, 12 + ((phase * 3) % 1) * 26);
    ctx.strokeStyle = `rgba(255, 211, 107, ${1 - ((phase * 3) % 1)})`;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(hx, hy - 26, waveR, 0, Math.PI * 2);
    ctx.stroke();
    for (let b = 0; b < 6; b++) {
      const bp = (phase * 2.2 + b * 0.18) % 1;
      const bx = hx + 16 + bp * (ex - hx - 16);
      const by = hy - 22 + Math.sin(b * 1.9) * 5;
      drawAtlasFrame(ctx, 'proj_talisman', bx, by, 0.76, { tint: '#76ff8f' });
    }
  } else if (id === 'p_fan') {
    // 天狗折扇: single shot fans wide into 3 angled blades hitting top/mid/bottom yokai
    drawHero(hx, hy, 0.092);
    drawTargetYokai(ctx, 'enemy_lantern', 'enemy_lantern_flash', ex - 4, ey - 24, (phase - 0.42) * 1.4);
    drawTargetYokai(ctx, 'enemy_kappa', 'enemy_kappa_flash', ex, ey, (phase - 0.42) * 1.4);
    const f = Math.min(1, phase / 0.52);
    for (let i = -1; i <= 1; i++) {
      drawAtlasFrame(
        ctx,
        'proj_talisman',
        hx + 16 + f * (ex - hx - 16),
        hy - 22 + i * f * 20,
        0.88,
        { rotation: i * 0.28, tint: '#ffe875' },
      );
    }
  } else if (id === 'syn_miko_divine_seal') {
    drawHero(hx, hy, 0.09);
    drawTargetYokai(ctx, 'enemy_kappa', 'enemy_kappa_flash', ex, ey, (phase - 0.35) * 1.45);
    const r = 16 + phase * 42;
    ctx.strokeStyle = `rgba(61, 245, 255, ${1 - phase})`;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(hx + 12, hy - 22, r, 0, Math.PI * 2);
    ctx.stroke();
    drawAtlasFrame(ctx, 'proj_talisman', hx + 28, hy - 24, 0.86, { tint: '#3df5ff' });
  } else if (id === 'syn_ronin_iaido_recall') {
    drawHero(hx, hy, 0.09, { dashTilt: phase < 0.35 ? 0.2 : 0 });
    drawTargetYokai(ctx, 'enemy_lantern', 'enemy_lantern_flash', ex - 10, ey, (phase - 0.3) * 1.4);
    for (let k = 0; k < 3; k++) {
      const bx = ex - (phase * 115) + k * 16;
      if (bx > hx - 8) {
        drawAtlasFrame(ctx, 'proj_blade', bx, hy - 24 + (k - 1) * 9, 0.85, {
          tint: '#ffd36b',
          rotation: phase * 14 + k,
        });
      }
    }
  } else if (id === 'syn_kitsune_foxfire_detonate') {
    drawHero(hx, hy, 0.09);
    drawTargetYokai(ctx, 'enemy_lantern', 'enemy_lantern_flash', ex, ey, (phase - 0.35) * 1.45);
    drawAtlasFrame(ctx, 'proj_foxfire', ex - 18, hy - 22, 0.72, { tint: '#3df5ff' });
    if (phase > 0.35) {
      const br = 12 + ((phase - 0.35) / 0.65) * 32;
      ctx.strokeStyle = `rgba(255, 211, 107, ${1 - (phase - 0.35) / 0.65})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(ex, ey - 18, br, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (id === 'fallback_heal') {
    drawHero(w * 0.45, hy, 0.092);
    const bob = Math.sin(phase * Math.PI * 2) * 5;
    drawAtlasFrame(ctx, 'pickup_heal_pill', w * 0.45 + 32, hy - 26 + bob, 0.78);
    ctx.strokeStyle = 'rgba(118, 255, 143, 0.75)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(w * 0.45, hy - 24, 16 + phase * 18, 0, Math.PI * 2);
    ctx.stroke();
  } else if (id === 'fallback_power') {
    drawHero(hx, hy, 0.092);
    drawTargetYokai(ctx, 'enemy_lantern', 'enemy_lantern_flash', ex, ey, (phase - 0.35) * 1.5);
    const p = Math.min(1, phase / 0.45);
    drawAtlasFrame(ctx, 'proj_talisman', hx + 16 + p * (ex - hx - 16), hy - 22, 1.25, {
      tint: '#ff5d8f',
    });
  } else {
    // fallback_stardust: golden koban coins showering into hero
    drawHero(hx + 16, hy, 0.092);
    for (let c = 0; c < 5; c++) {
      const cp = (phase + c * 0.16) % 1;
      const cx = w - 26 - cp * (w - 86);
      const cy = 14 + cp * (hy - 32) - Math.sin(cp * Math.PI) * 18;
      drawAtlasFrame(ctx, 'pickup_stardust', cx, cy, 0.65);
    }
  }
}
