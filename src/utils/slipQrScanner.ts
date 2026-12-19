import jsQR from 'jsqr';

export function decodeSlipQrImageData(
  data: Uint8ClampedArray,
  width: number,
  height: number
): string | null {
  if (!data || width <= 0 || height <= 0) return null;
  const hit = jsQR(data, width, height, { inversionAttempts: 'attemptBoth' });
  const text = hit?.data?.trim();
  return text ? text : null;
}

export async function scanSlipQrFile(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพได้'));
      el.src = url;
    });

    const scales = [1, 1.5, 0.75];
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    for (const scale of scales) {
      const targetW = Math.max(64, Math.min(1800, Math.round(img.naturalWidth * scale)));
      const targetH = Math.max(64, Math.min(1800, Math.round(img.naturalHeight * scale)));
      canvas.width = targetW;
      canvas.height = targetH;
      ctx.clearRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);
      const imageData = ctx.getImageData(0, 0, targetW, targetH);
      const decoded = decodeSlipQrImageData(imageData.data, targetW, targetH);
      if (decoded) return decoded;
    }

    // Try bottom-right / bottom half crop common on Thai bank slips
    const cropY = Math.floor(img.naturalHeight * 0.45);
    const cropH = Math.max(64, img.naturalHeight - cropY);
    canvas.width = Math.min(1200, img.naturalWidth);
    canvas.height = Math.round((cropH / img.naturalWidth) * canvas.width);
    ctx.drawImage(img, 0, cropY, img.naturalWidth, cropH, 0, 0, canvas.width, canvas.height);
    const cropData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return decodeSlipQrImageData(cropData.data, canvas.width, canvas.height);
  } finally {
    URL.revokeObjectURL(url);
  }
}
