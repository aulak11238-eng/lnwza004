// บัญชีคลาวด์ผูกกับ Discord ไหน เก็บแค่รหัสในเครื่อง อ่านได้โดยไม่ต้องโหลด Firebase
// ตัว Firebase หนักมาก โหลดเฉพาะตอนผู้ใช้เชื่อมคลาวด์หรือกดสำรอง/ดึงข้อมูลจริงเท่านั้น

const CLOUD_BINDING_KEY = 'meovv_cloud_bound_discord_id';

export function getCloudBoundDiscordId(): string {
  try {
    return localStorage.getItem(CLOUD_BINDING_KEY) || '';
  } catch {
    return '';
  }
}

export function bindCloudSessionToDiscord(discordId: string): void {
  const clean = String(discordId || '').replace(/[^0-9]/g, '');
  try {
    if (clean) localStorage.setItem(CLOUD_BINDING_KEY, clean);
    else localStorage.removeItem(CLOUD_BINDING_KEY);
  } catch {}
}

export function isCloudSessionMatchingDiscord(discordId?: string | null): boolean {
  const bound = getCloudBoundDiscordId();
  const active = String(discordId || '').replace(/[^0-9]/g, '');
  if (!bound || !active) return false;
  return bound === active;
}
