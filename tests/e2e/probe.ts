/**
 * Fast WebGL pixel probes for the headless SwiftShader smoke suite.
 *
 * `page.screenshot()` is very slow in headless SwiftShader (~1.8 fps /
 * several seconds per capture). These probes read pixels directly from the
 * game's WebGL framebuffer inside a requestAnimationFrame callback (scheduled
 * after PixiJS's ticker for the frame), so state checks and pixel diffs cost
 * one rendered frame instead of a full compositor screenshot. Screenshots are
 * still captured separately as visual artifacts under test-results/screenshots/.
 */

import type { Page } from 'playwright/test';

export interface ProbeRegion {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ProbeStats {
  hash: number;
  greenRatio: number;
  brightRatio: number;
  visibleRatio: number;
  /** Count of hero crimson-scarf pixels (palette 0xd9364b range) in the region. */
  crimsonPixels: number;
  /**
   * Mean Y of crimson pixels normalized 0..1 within the probed region using
   * framebuffer row order (0 = bottom row, 1 = top row). Standing-on-floor
   * spawn measures ~0.45; an airborne hero shifts toward 1.0.
   */
  crimsonMeanY: number;
  width: number;
  height: number;
}

export interface ProbeDiff {
  ratio: number;
  changed: number;
  total: number;
  hash: number;
}

interface SerializedApi {
  stats(region: ProbeRegion | null): Promise<ProbeStats>;
  snapshot(id: string, region: ProbeRegion | null): Promise<{ hash: number; width: number; height: number }>;
  diff(id: string, region: ProbeRegion | null, threshold: number): Promise<ProbeDiff>;
}

interface SerializedWindow {
  __qaProbe?: SerializedApi;
}

/**
 * Install `window.__qaProbe` before any page scripts run. Regions are in CSS
 * page coordinates; the probe maps them onto the canvas backing store using
 * the canvas bounding rect and flips Y for WebGL's bottom-left framebuffer.
 */
export async function installPixelProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    interface RegionArg {
      x: number;
      y: number;
      w: number;
      h: number;
    }
    interface Stored {
      w: number;
      h: number;
      data: Uint8Array;
    }
    interface Read {
      w: number;
      h: number;
      data: Uint8Array;
    }
    interface Stats {
      hash: number;
      greenRatio: number;
      brightRatio: number;
      visibleRatio: number;
      crimsonPixels: number;
      crimsonMeanY: number;
      width: number;
      height: number;
    }
    interface Diff {
      ratio: number;
      changed: number;
      total: number;
      hash: number;
    }
    interface Api {
      stats(region: RegionArg | null): Promise<Stats>;
      snapshot(
        id: string,
        region: RegionArg | null,
      ): Promise<{ hash: number; width: number; height: number }>;
      diff(id: string, region: RegionArg | null, threshold: number): Promise<Diff>;
    }

    const snapshots = new Map<string, Stored>();

    const readNow = (region: RegionArg | null): Read => {
      const canvas = document.querySelector<HTMLCanvasElement>('#game canvas');
      if (!canvas) throw new Error('qaProbe: #game canvas missing');
      const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
      if (!gl) throw new Error('qaProbe: WebGL context unavailable');
      const rect = canvas.getBoundingClientRect();
      const bw = canvas.width;
      const bh = canvas.height;
      let x = 0;
      let y = 0;
      let w = bw;
      let h = bh;
      if (region) {
        const sx = bw / Math.max(1, rect.width);
        const sy = bh / Math.max(1, rect.height);
        x = Math.round((region.x - rect.left) * sx);
        y = Math.round((region.y - rect.top) * sy);
        w = Math.max(1, Math.round(region.w * sx));
        h = Math.max(1, Math.round(region.h * sy));
        if (x < 0) {
          w += x;
          x = 0;
        }
        if (y < 0) {
          h += y;
          y = 0;
        }
        if (x + w > bw) w = bw - x;
        if (y + h > bh) h = bh - y;
      }
      if (w <= 0 || h <= 0) throw new Error('qaProbe: empty region');
      const glY = bh - y - h;
      const data = new Uint8Array(w * h * 4);
      gl.readPixels(x, glY, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data);
      return { w, h, data };
    };

    const frameRead = (region: RegionArg | null): Promise<Read> =>
      new Promise((resolve) => {
        requestAnimationFrame(() => resolve(readNow(region)));
      });

    const hashImage = (img: Read): number => {
      let hash = 2166136261 >>> 0;
      const data = img.data;
      for (let i = 0; i < data.length; i += 4) {
        hash ^= data[i] ?? 0;
        hash = Math.imul(hash, 16777619) >>> 0;
        hash ^= data[i + 1] ?? 0;
        hash = Math.imul(hash, 16777619) >>> 0;
        hash ^= data[i + 2] ?? 0;
        hash = Math.imul(hash, 16777619) >>> 0;
      }
      return hash >>> 0;
    };

    const api: Api = {
      async stats(region) {
        const img = await frameRead(region);
        const total = img.w * img.h;
        let green = 0;
        let bright = 0;
        let visible = 0;
        let crimson = 0;
        let crimsonRowSum = 0;
        for (let i = 0; i < img.data.length; i += 4) {
          const r = img.data[i] ?? 0;
          const g = img.data[i + 1] ?? 0;
          const b = img.data[i + 2] ?? 0;
          if (g > 180 && g - r > 60 && g - b > 30 && b > 60) green += 1;
          if (r > 180 && g > 160 && b > 120) bright += 1;
          if (r + g + b > 24) visible += 1;
          if (r >= 180 && r <= 245 && g >= 25 && g <= 95 && b >= 40 && b <= 120) {
            crimson += 1;
            crimsonRowSum += Math.floor(i / 4 / img.w);
          }
        }
        return {
          hash: hashImage(img),
          greenRatio: total === 0 ? 0 : green / total,
          brightRatio: total === 0 ? 0 : bright / total,
          visibleRatio: total === 0 ? 0 : visible / total,
          crimsonPixels: crimson,
          crimsonMeanY:
            crimson === 0 || img.h === 0 ? 0 : crimsonRowSum / crimson / img.h,
          width: img.w,
          height: img.h,
        };
      },
      async snapshot(id, region) {
        const img = await frameRead(region);
        snapshots.set(id, { w: img.w, h: img.h, data: img.data });
        return { hash: hashImage(img), width: img.w, height: img.h };
      },
      async diff(id, region, threshold) {
        const prev = snapshots.get(id);
        if (!prev) throw new Error(`qaProbe: unknown snapshot '${id}'`);
        const img = await frameRead(region);
        const hash = hashImage(img);
        if (img.w !== prev.w || img.h !== prev.h) {
          return { ratio: 1, changed: img.w * img.h, total: img.w * img.h, hash };
        }
        let changed = 0;
        const total = img.w * img.h;
        for (let i = 0; i < img.data.length; i += 4) {
          const dr = Math.abs((img.data[i] ?? 0) - (prev.data[i] ?? 0));
          const dg = Math.abs((img.data[i + 1] ?? 0) - (prev.data[i + 1] ?? 0));
          const db = Math.abs((img.data[i + 2] ?? 0) - (prev.data[i + 2] ?? 0));
          if (dr > threshold || dg > threshold || db > threshold) changed += 1;
        }
        return { ratio: total === 0 ? 0 : changed / total, changed, total, hash };
      },
    };

    Object.defineProperty(window, '__qaProbe', {
      value: api,
      configurable: true,
    });
  });
}

export async function probeStats(page: Page, region?: ProbeRegion): Promise<ProbeStats> {
  return page.evaluate(
    ({ r }) => {
      const api = (window as unknown as SerializedWindow).__qaProbe;
      if (!api) throw new Error('qaProbe: not installed');
      return api.stats(r);
    },
    { r: region ?? null },
  );
}

export async function probeSnapshot(
  page: Page,
  id: string,
  region?: ProbeRegion,
): Promise<{ hash: number; width: number; height: number }> {
  return page.evaluate(
    ({ snapId, r }) => {
      const api = (window as unknown as SerializedWindow).__qaProbe;
      if (!api) throw new Error('qaProbe: not installed');
      return api.snapshot(snapId, r);
    },
    { snapId: id, r: region ?? null },
  );
}

export async function probeDiff(
  page: Page,
  id: string,
  region?: ProbeRegion,
  threshold = 8,
): Promise<ProbeDiff> {
  return page.evaluate(
    ({ snapId, r, t }) => {
      const api = (window as unknown as SerializedWindow).__qaProbe;
      if (!api) throw new Error('qaProbe: not installed');
      return api.diff(snapId, r, t);
    },
    { snapId: id, r: region ?? null, t: threshold },
  );
}
