import test from 'node:test';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import { decodeSlipQrImageData } from './slipQrScanner';

test('decodeSlipQrImageData decodes a rendered EMVCo Mini-QR image matrix accurately', async () => {
  const sampleSlipPayload = '00410006000001010301402202026040512345678905102TH9104ABCD';
  const qr = QRCode.create(sampleSlipPayload, { errorCorrectionLevel: 'M' });
  const modules = qr.modules;
  const size = modules.size;
  const margin = 4;
  const scale = 6;
  const dim = (size + margin * 2) * scale;
  const rgba = new Uint8ClampedArray(dim * dim * 4);

  for (let y = 0; y < dim; y++) {
    for (let x = 0; x < dim; x++) {
      const mx = Math.floor(x / scale) - margin;
      const my = Math.floor(y / scale) - margin;
      const dark = mx >= 0 && my >= 0 && mx < size && my < size && modules.get(my, mx);
      const v = dark ? 0 : 255;
      const idx = (y * dim + x) * 4;
      rgba[idx] = v;
      rgba[idx + 1] = v;
      rgba[idx + 2] = v;
      rgba[idx + 3] = 255;
    }
  }

  const decoded = decodeSlipQrImageData(rgba, dim, dim);
  assert.equal(decoded, sampleSlipPayload);
});

test('decodeSlipQrImageData returns null for blank image buffers', () => {
  const blank = new Uint8ClampedArray(64 * 64 * 4).fill(255);
  assert.equal(decodeSlipQrImageData(blank, 64, 64), null);
});
