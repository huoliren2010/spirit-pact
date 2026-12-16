import heroStandUrl from '../../assets/atlas/hero-feiyin-stand.webp?url';
import mainAtlasJson from '../../assets/atlas/main-atlas.json';
import mainAtlasWebpUrl from '../../assets/atlas/main-atlas.webp?url';
import type { UpgradeOption } from '../sim/progression.ts';

interface AtlasFrameRect {
  frame: { x: number; y: number; w: number; h: number };
  anchor?: { x: number; y: number };
}

const FRAMES = mainAtlasJson.frames as Record<string, AtlasFrameRect>;

let atlasImg: HTMLImageElement | null = null;
let heroStandImg: HTMLImageElement | null = null;
let tintScratchCanvas: HTMLCanvasElement | null = null;
let tintScratchCtx: CanvasRenderingContext2D | null = null;

export function preloadCardPreviewAssets(): void {
  if (typeof Image === 'undefined') return;
  if (!atlasImg) {
    atlasImg = new Image();
    atlasImg.src = mainAtlasWebpUrl;
  }
  if (!heroStandImg) {
    heroStandImg = new Image();
    heroStandImg.src = heroStandUrl;
  }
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

function drawFeiyinSprite(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  opts?: { alpha?: number; dashTilt?: number },
): void {
  if (heroStandImg && heroStandImg.complete && heroStandImg.naturalWidth > 0) {
    const w = heroStandImg.naturalWidth * scale;
    const h = heroStandImg.naturalHeight * scale;
    ctx.save();
    ctx.translate(x, y);
    if (opts?.dashTilt) ctx.rotate(opts.dashTilt);
    if (opts?.alpha !== undefined) ctx.globalAlpha *= opts.alpha;
    ctx.drawImage(heroStandImg, -w * 0.5, -h * 0.88, w, h);
    ctx.restore();
    return;
  }
  drawAtlasFrame(ctx, 'hero_hakama', x, y - 16, scale * 1.4, opts);
  drawAtlasFrame(ctx, 'hero_torso', x, y - 30, scale * 1.4, opts);
  drawAtlasFrame(ctx, 'hero_head', x, y - 46, scale * 1.4, opts);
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

/**
 * 2-second looping Canvas2D simulation preview using real Atlas character,
 * enemy, projectile, and pixelfx textures:
 * cast -> travel -> white-flash hit + knockback -> death burst -> respawn.
 */
export function drawUpgradePreviewFrame(
  ctx: CanvasRenderingContext2D,
  opt: UpgradeOption,
  tSec: number,
  w: number,
  h: number,
): void {
  preloadCardPreviewAssets();
  const phase = (tSec % 2.0) / 2.0; // 2-second loop [0, 1)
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

  if (id === 'w_talisman' || id === 'evo_talisman_rain' || id === 'evo_talisman_pierce') {
    const isRain = id === 'evo_talisman_rain';
    const isPierce = id === 'evo_talisman_pierce';
    drawFeiyinSprite(ctx, hx, hy, 0.092);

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
        drawAtlasFrame(ctx, 'proj_talisman', px, py, isPierce ? 1.35 : 0.85, {
          tint: isPierce ? '#e879f9' : isRain ? '#3df5ff' : undefined,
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
      drawFeiyinSprite(ctx, hx + 12, hy, 0.09);
      drawTargetYokai(ctx, 'enemy_lantern', 'enemy_lantern_flash', ex - 6, ey, (phase - 0.35) * 1.35);
      for (let k = 0; k < 4; k++) {
        const ang = phase * Math.PI * 4 + (k * Math.PI) / 2;
        const bx = hx + 12 + Math.cos(ang) * 28;
        const by = hy - 22 + Math.sin(ang) * 18;
        drawAtlasFrame(ctx, 'proj_blade', bx, by, 0.82, {
          rotation: ang + Math.PI * 0.5,
          tint: '#3df5ff',
        });
      }
    } else if (id === 'evo_blade_gale') {
      const dashX = hx + Math.sin(Math.min(1, phase * 1.4) * Math.PI * 0.5) * 46;
      drawFeiyinSprite(ctx, dashX, hy, 0.09, { dashTilt: phase < 0.5 ? 0.24 : 0 });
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
      drawFeiyinSprite(ctx, hx, hy, 0.092);
      drawTargetYokai(ctx, 'enemy_lantern', 'enemy_lantern_flash', ex, ey, (phase - 0.42) * 1.45);
      const u = phase < 0.5 ? phase * 2 : (1 - phase) * 2;
      const bx = hx + 14 + u * (ex - hx - 12);
      const by = hy - 22 - Math.sin(phase * Math.PI * 2) * 8;
      drawAtlasFrame(ctx, 'proj_blade', bx, by, 0.85, { rotation: phase * Math.PI * 8 });
    }
  } else if (id === 'w_kitsune_ring' || id === 'evo_kitsune_nine' || id === 'evo_kitsune_thunder') {
    const isNine = id === 'evo_kitsune_nine';
    const isThunder = id === 'evo_kitsune_thunder';
    drawFeiyinSprite(ctx, hx + 14, hy, 0.09);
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
      drawAtlasFrame(ctx, 'proj_foxfire', ox, oy, isNine ? 0.95 : 0.72, {
        tint: isNine ? '#ff4d6d' : isThunder ? '#c084fc' : undefined,
      });
    }
    if (isThunder && phase > 0.36 && phase < 0.7) {
      const lIdx = Math.min(4, Math.floor(((phase - 0.36) / 0.34) * 5));
      drawAtlasFrame(ctx, `fx_lightning_${lIdx}`, ex - 4, ey - 20, 0.95, { tint: '#c084fc' });
    }
  } else if (id === 'p_spirit' || id === 'p_haste') {
    drawFeiyinSprite(ctx, hx + 26, hy, 0.088, { alpha: 0.45 });
    drawFeiyinSprite(ctx, hx, hy, 0.09);
    drawTargetYokai(ctx, 'enemy_lantern', 'enemy_lantern_flash', ex, ey, (phase - 0.44) * 1.4);
    const p = Math.min(1, phase / 0.55);
    drawAtlasFrame(ctx, 'proj_talisman', hx + 26 + p * (ex - hx - 22), hy - 22, 0.95, {
      tint: '#3df5ff',
    });
  } else if (id === 'p_magatama' || id === 'p_bell') {
    drawFeiyinSprite(ctx, hx, hy, 0.092);
    drawTargetYokai(ctx, 'enemy_lantern', 'enemy_lantern_flash', ex, ey, (phase - 0.42) * 1.45);
    const pull = phase;
    for (let g = 0; g < 3; g++) {
      const gx = ex - 18 - pull * (ex - hx - 22) + g * 10;
      const gy = hy - 12 - Math.sin(pull * Math.PI + g) * 8;
      drawAtlasFrame(ctx, 'xp_gem', gx, gy, 0.82);
    }
    const shot = Math.min(1, phase / 0.5);
    drawAtlasFrame(ctx, 'proj_talisman', hx + 16 + shot * (ex - hx - 16), hy - 22, 0.85, {
      tint: '#76ff8f',
    });
    drawAtlasFrame(ctx, 'pickup_heal_pill', hx + 24, hy - 34 - Math.sin(phase * Math.PI) * 5, 0.54);
  } else {
    drawFeiyinSprite(ctx, hx, hy, 0.092);
    drawTargetYokai(ctx, 'enemy_lantern', 'enemy_lantern_flash', ex - 4, ey + 2, (phase - 0.44) * 1.4);
    drawTargetYokai(ctx, 'enemy_kappa', 'enemy_kappa_flash', ex - 8, ey - 22, (phase - 0.44) * 1.4);
    const f = Math.min(1, phase / 0.52);
    for (let i = -1; i <= 1; i++) {
      drawAtlasFrame(
        ctx,
        'proj_talisman',
        hx + 16 + f * (ex - hx - 16),
        hy - 22 + i * f * 15,
        0.85,
        { rotation: i * 0.2 },
      );
    }
  }
}
