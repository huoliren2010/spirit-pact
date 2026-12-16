import { Application } from 'pixi.js';

export interface SafeAreaInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ViewportMetrics {
  width: number;
  height: number;
  dpr: number;
  orientation: 'landscape' | 'portrait';
  safeArea: SafeAreaInsets;
}

export function readSafeAreaInsets(): SafeAreaInsets {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { top: 0, right: 0, bottom: 0, left: 0 };
  }
  const style = getComputedStyle(document.documentElement);
  const parsePx = (prop: string): number => {
    const val = Number.parseFloat(style.getPropertyValue(prop));
    return Number.isFinite(val) ? val : 0;
  };
  return {
    top: parsePx('--sat'),
    right: parsePx('--sar'),
    bottom: parsePx('--sab'),
    left: parsePx('--sal'),
  };
}

function computeCappedDpr(width: number): number {
  const raw = window.devicePixelRatio || 1;
  const isMobileLike =
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches) ||
    navigator.maxTouchPoints > 0 ||
    width < 900;

  // Desktop max DPR 2, Mobile default max DPR 1.5
  const cap = isMobileLike ? 1.5 : 2;
  return Math.min(raw, cap);
}

export function getViewportMetrics(mount: HTMLElement): ViewportMetrics {
  const rect = mount.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width || window.innerWidth));
  const height = Math.max(1, Math.round(rect.height || window.innerHeight));
  const dpr = computeCappedDpr(width);
  return {
    width,
    height,
    dpr,
    orientation: width >= height ? 'landscape' : 'portrait',
    safeArea: readSafeAreaInsets(),
  };
}

export interface PixiContext {
  app: Application;
  metrics: ViewportMetrics;
  onResize: (cb: (metrics: ViewportMetrics) => void) => void;
  destroy: () => void;
}

export async function createPixiContext(mount: HTMLElement): Promise<PixiContext> {
  const app = new Application();
  const initialMetrics = getViewportMetrics(mount);

  await app.init({
    background: '#0B0F1F',
    resizeTo: mount,
    autoDensity: true,
    resolution: initialMetrics.dpr,
    antialias: false,
    powerPreference: 'high-performance',
  });

  app.canvas.style.display = 'block';
  app.canvas.style.width = '100%';
  app.canvas.style.height = '100%';
  mount.appendChild(app.canvas);

  let currentMetrics = initialMetrics;
  const listeners = new Set<(metrics: ViewportMetrics) => void>();

  const handleResize = (): void => {
    const next = getViewportMetrics(mount);
    currentMetrics = next;
    if (app.renderer) {
      app.renderer.resolution = next.dpr;
      app.resize();
    }
    for (const cb of listeners) {
      cb(next);
    }
  };

  let orientationTimer: number | null = null;
  const handleOrientationChange = (): void => {
    handleResize();
    if (orientationTimer !== null) {
      window.clearTimeout(orientationTimer);
    }
    orientationTimer = window.setTimeout(handleResize, 120);
  };

  window.addEventListener('resize', handleResize);
  window.addEventListener('orientationchange', handleOrientationChange);
  window.visualViewport?.addEventListener('resize', handleResize);

  return {
    app,
    get metrics(): ViewportMetrics {
      return currentMetrics;
    },
    onResize(cb: (metrics: ViewportMetrics) => void): void {
      listeners.add(cb);
    },
    destroy(): void {
      if (orientationTimer !== null) {
        window.clearTimeout(orientationTimer);
      }
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleOrientationChange);
      window.visualViewport?.removeEventListener('resize', handleResize);
      listeners.clear();
      app.destroy({ removeView: true }, { children: true });
    },
  };
}
