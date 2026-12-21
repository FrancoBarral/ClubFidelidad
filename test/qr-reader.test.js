import { test } from 'node:test';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import jsQR from 'jsqr';

test('el lector interpreta el QR de una tarjeta generado por la aplicación', () => {
  const value = 'CLUB:ABCDEF0123456789';
  const qr = QRCode.create(value);
  const scale = 8, margin = 4, side = (qr.modules.size + margin * 2) * scale;
  const pixels = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const row = Math.floor(y / scale) - margin, col = Math.floor(x / scale) - margin;
    const dark = row >= 0 && col >= 0 && row < qr.modules.size && col < qr.modules.size && qr.modules.get(row, col);
    const index = (y * side + x) * 4;
    pixels[index] = pixels[index + 1] = pixels[index + 2] = dark ? 0 : 255;
    pixels[index + 3] = 255;
  }
  assert.equal(jsQR(pixels, side, side)?.data, value);
});
