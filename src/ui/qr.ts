// QR codes for share images (the career cards carry one with the challenge link, for posts where
// links cannot be tapped). The matrix comes from qrcode-generator (MIT, Kazuhiko Arase; listed on the
// licenses screen); the painter draws whole-pixel modules, so the code stays crisp and scannable
// after the image is recompressed, resized or photographed from a screen.

import qrcode from 'qrcode-generator';

export type QrLevel = 'L' | 'M' | 'Q' | 'H';

export interface QrMatrix {
  /** modules per side (17 + 4 x version) */
  size: number;
  version: number;
  /** row-major, 1 = dark */
  modules: Uint8Array;
}

/** light modules around the code that scanners need to find it (the standard asks for 4) */
export const QR_QUIET = 4;

/**
 * The QR code of a text in byte mode (UTF-8), at the smallest version that holds it at the error
 * correction level (M recovers ~15% of the code: enough for a recompressed or photographed image).
 * Throws when the text does not fit a QR code at all (~2,300 bytes at M).
 */
export function qrMatrix(text: string, level: QrLevel = 'M'): QrMatrix {
  const qr = qrcode(0, level);
  // the library reads one byte per character: hand it the UTF-8 bytes
  let bytes = '';
  for (const b of new TextEncoder().encode(text)) bytes += String.fromCharCode(b);
  qr.addData(bytes, 'Byte');
  qr.make();
  const size = qr.getModuleCount();
  const modules = new Uint8Array(size * size);
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) modules[r * size + c] = qr.isDark(r, c) ? 1 : 0;
  return { size, version: (size - 17) / 4, modules };
}

/** the largest whole-pixel module size at which the code and its quiet zone fit in `box` pixels (never below `min`) */
export function qrModulePx(m: QrMatrix, box: number, min = 1): number {
  return Math.max(min, Math.floor(box / (m.size + 2 * QR_QUIET)));
}

/** side of the code with its quiet zone at a module size (px) */
export function qrSidePx(m: QrMatrix, px: number): number {
  return (m.size + 2 * QR_QUIET) * px;
}

/**
 * Paints the dark modules with the symbol's top-left corner at x, y (the quiet zone is the caller's
 * light background). Runs of dark modules in a row are one rectangle: no hairline seams between
 * neighbours; whole-pixel positions and sizes keep every edge sharp.
 */
export function drawQrModules(ctx: CanvasRenderingContext2D, m: QrMatrix, x: number, y: number, px: number, color: string): void {
  const x0 = Math.round(x);
  const y0 = Math.round(y);
  ctx.fillStyle = color;
  for (let r = 0; r < m.size; r++) {
    let c = 0;
    while (c < m.size) {
      if (!m.modules[r * m.size + c]) {
        c++;
        continue;
      }
      const start = c;
      while (c < m.size && m.modules[r * m.size + c]) c++;
      ctx.fillRect(x0 + start * px, y0 + r * px, (c - start) * px, px);
    }
  }
}
