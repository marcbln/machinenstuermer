/**
 * Minimal PNG decoder + pixel-diff helpers for Playwright smoke assertions.
 *
 * Uses only Web-standard APIs (DecompressionStream) so the e2e project does not
 * need @types/node. Supports 8-bit non-interlaced PNGs (gray, RGB, RGBA),
 * which covers Chromium's `page.screenshot()` output.
 */

export interface DecodedImage {
  width: number;
  height: number;
  /** RGBA pixel data, 4 bytes per pixel, row-major. */
  data: Uint8Array;
}

export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function readU32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) << 24) |
    ((bytes[offset + 1] ?? 0) << 16) |
    ((bytes[offset + 2] ?? 0) << 8) |
    (bytes[offset + 3] ?? 0)
  ) >>> 0;
}

function readChunkType(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset] ?? 0,
    bytes[offset + 1] ?? 0,
    bytes[offset + 2] ?? 0,
    bytes[offset + 3] ?? 0,
  );
}

async function inflateZlib(data: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const stream = new Blob([copy]).stream().pipeThrough(
    new DecompressionStream('deflate'),
  );
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/** Decode an 8-bit non-interlaced PNG into RGBA pixels. */
export async function decodePng(png: Uint8Array): Promise<DecodedImage> {
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (png[i] !== PNG_SIGNATURE[i]) {
      throw new Error('decodePng: invalid PNG signature');
    }
  }

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatChunks: Uint8Array[] = [];
  let idatTotal = 0;

  let offset = 8;
  while (offset + 12 <= png.length) {
    const length = readU32(png, offset);
    const type = readChunkType(png, offset + 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > png.length) {
      throw new Error(`decodePng: truncated chunk ${type}`);
    }
    if (type === 'IHDR') {
      width = readU32(png, dataStart);
      height = readU32(png, dataStart + 4);
      bitDepth = png[dataStart + 8] ?? 0;
      colorType = png[dataStart + 9] ?? 0;
      interlace = png[dataStart + 12] ?? 0;
    } else if (type === 'IDAT') {
      const chunk = png.slice(dataStart, dataEnd);
      idatChunks.push(chunk);
      idatTotal += chunk.length;
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  if (width <= 0 || height <= 0) {
    throw new Error('decodePng: missing IHDR');
  }
  if (bitDepth !== 8) {
    throw new Error(`decodePng: unsupported bit depth ${bitDepth}`);
  }
  if (interlace !== 0) {
    throw new Error('decodePng: interlaced PNG unsupported');
  }

  const channels =
    colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : colorType === 4 ? 2 : 0;
  if (channels === 0) {
    throw new Error(`decodePng: unsupported color type ${colorType}`);
  }

  const idat = new Uint8Array(idatTotal);
  let cursor = 0;
  for (const chunk of idatChunks) {
    idat.set(chunk, cursor);
    cursor += chunk.length;
  }

  const raw = await inflateZlib(idat);
  const stride = width * channels;
  const expected = height * (stride + 1);
  if (raw.length < expected) {
    throw new Error(`decodePng: inflated size ${raw.length} < expected ${expected}`);
  }

  // Unfilter scanlines.
  const pixels = new Uint8Array(height * stride);
  let rawOffset = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[rawOffset] ?? 0;
    rawOffset += 1;
    const rowStart = y * stride;
    const prevStart = (y - 1) * stride;
    for (let x = 0; x < stride; x++) {
      const value = raw[rawOffset + x] ?? 0;
      const a = x >= channels ? (pixels[rowStart + x - channels] ?? 0) : 0;
      const b = y > 0 ? (pixels[prevStart + x] ?? 0) : 0;
      const c = x >= channels && y > 0 ? (pixels[prevStart + x - channels] ?? 0) : 0;
      let recon: number;
      switch (filter) {
        case 0:
          recon = value;
          break;
        case 1:
          recon = value + a;
          break;
        case 2:
          recon = value + b;
          break;
        case 3:
          recon = value + Math.floor((a + b) / 2);
          break;
        case 4:
          recon = value + paeth(a, b, c);
          break;
        default:
          throw new Error(`decodePng: invalid filter type ${filter}`);
      }
      pixels[rowStart + x] = recon & 0xff;
    }
    rawOffset += stride;
  }

  // Expand to RGBA.
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const src = i * channels;
    const dst = i * 4;
    if (channels === 4) {
      data[dst] = pixels[src] ?? 0;
      data[dst + 1] = pixels[src + 1] ?? 0;
      data[dst + 2] = pixels[src + 2] ?? 0;
      data[dst + 3] = pixels[src + 3] ?? 255;
    } else if (channels === 3) {
      data[dst] = pixels[src] ?? 0;
      data[dst + 1] = pixels[src + 1] ?? 0;
      data[dst + 2] = pixels[src + 2] ?? 0;
      data[dst + 3] = 255;
    } else if (channels === 1) {
      const g = pixels[src] ?? 0;
      data[dst] = g;
      data[dst + 1] = g;
      data[dst + 2] = g;
      data[dst + 3] = 255;
    } else {
      const g = pixels[src] ?? 0;
      data[dst] = g;
      data[dst + 1] = g;
      data[dst + 2] = g;
      data[dst + 3] = pixels[src + 1] ?? 255;
    }
  }

  return { width, height, data };
}

/** Fraction of pixels in `region` whose channels differ by > `threshold`. */
export function pixelDiffRatio(
  a: DecodedImage,
  b: DecodedImage,
  region: Region,
  threshold = 8,
): number {
  if (a.width !== b.width || a.height !== b.height) {
    return 1;
  }
  const x0 = Math.max(0, region.x);
  const y0 = Math.max(0, region.y);
  const x1 = Math.min(a.width, region.x + region.w);
  const y1 = Math.min(a.height, region.y + region.h);
  let changed = 0;
  let total = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * a.width + x) * 4;
      const dr = Math.abs((a.data[i] ?? 0) - (b.data[i] ?? 0));
      const dg = Math.abs((a.data[i + 1] ?? 0) - (b.data[i + 1] ?? 0));
      const db = Math.abs((a.data[i + 2] ?? 0) - (b.data[i + 2] ?? 0));
      if (Math.max(dr, dg, db) > threshold) changed += 1;
      total += 1;
    }
  }
  return total === 0 ? 0 : changed / total;
}

/**
 * Fraction of `scale`x`scale` CSS-pixel blocks in `region` that are NOT a
 * single uniform color. A crisp integer-scaled pixel canvas has ~0 non-uniform
 * blocks; blurry/bilinear interpolation would smear block edges.
 */
export function nonUniformBlockRatio(
  image: DecodedImage,
  region: Region,
  scale: number,
): { total: number; nonUniform: number; ratio: number } {
  let total = 0;
  let nonUniform = 0;
  const x1 = Math.min(image.width, region.x + region.w);
  const y1 = Math.min(image.height, region.y + region.h);
  for (let by = region.y; by + scale <= y1; by += scale) {
    for (let bx = region.x; bx + scale <= x1; bx += scale) {
      const base = (by * image.width + bx) * 4;
      const r0 = image.data[base] ?? 0;
      const g0 = image.data[base + 1] ?? 0;
      const b0 = image.data[base + 2] ?? 0;
      let uniform = true;
      for (let dy = 0; dy < scale && uniform; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const i = ((by + dy) * image.width + (bx + dx)) * 4;
          if (
            Math.abs((image.data[i] ?? 0) - r0) > 0 ||
            Math.abs((image.data[i + 1] ?? 0) - g0) > 0 ||
            Math.abs((image.data[i + 2] ?? 0) - b0) > 0
          ) {
            uniform = false;
            break;
          }
        }
      }
      total += 1;
      if (!uniform) nonUniform += 1;
    }
  }
  return { total, nonUniform, ratio: total === 0 ? 0 : nonUniform / total };
}
