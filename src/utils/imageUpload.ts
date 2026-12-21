export async function uploadImageFile(
  file: File,
  purpose?: 'slip' | 'claim'
): Promise<{ ok: boolean; url?: string; error?: string }> {
  if (!file) return { ok: false, error: 'ไม่ได้เลือกไฟล์รูป' };
  if (file.size > 3 * 1024 * 1024) {
    return { ok: false, error: 'ไฟล์รูปต้องมีขนาดไม่เกิน 3 MB' };
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('อ่านไฟล์รูปไม่สำเร็จ'));
    reader.readAsDataURL(file);
  }).catch(() => '');

  if (!dataUrl) return { ok: false, error: 'อ่านไฟล์รูปไม่สำเร็จ' };

  try {
    const res = await fetch('/api/upload-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(purpose ? { dataUrl, purpose } : { dataUrl })
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok || !json?.url) {
      return { ok: false, error: json?.error || 'อัปโหลดรูปไม่สำเร็จ' };
    }
    return { ok: true, url: String(json.url) };
  } catch {
    return { ok: false, error: 'เชื่อมต่อเซิร์ฟเวอร์อัปโหลดรูปไม่สำเร็จ' };
  }
}
