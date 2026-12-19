export interface StudioEmbedField {
  name: string;
  value: string;
  inline: boolean;
}

export interface StudioEmbedButton {
  label: string;
  url: string;
}

export interface StudioEmbedData {
  botName?: string;
  title: string;
  description: string;
  color: string;
  footer: string;
  imageUrl: string;
  fields: StudioEmbedField[];
  buttons: StudioEmbedButton[];
}

function intToHexColor(val: unknown): string {
  if (typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim())) {
    return val.trim();
  }
  const num = Number(val);
  if (Number.isFinite(num) && num >= 0 && num <= 0xffffff) {
    return `#${Math.floor(num).toString(16).padStart(6, '0')}`;
  }
  return '#e12d84';
}

export function parseDiscordEmbedJson(rawInput: string): { ok: true; data: StudioEmbedData } | { ok: false; error: string } {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawInput);
  } catch {
    return { ok: false, error: 'รูปแบบ JSON ไม่ถูกต้อง กรุณาตรวจสอบเครื่องหมายปีกกาและเครื่องหมายคำพูด' };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'ไม่พบข้อมูลออบเจกต์ JSON' };
  }

  const embeds = Array.isArray(parsed.embeds) ? parsed.embeds : null;
  const target = (embeds && embeds[0] && typeof embeds[0] === 'object' ? embeds[0] : parsed) as Record<string, unknown>;

  const rawFields = Array.isArray(target.fields) ? target.fields : [];
  const fields: StudioEmbedField[] = rawFields
    .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === 'object'))
    .slice(0, 12)
    .map(f => ({
      name: String(f.name || 'หัวข้อ').slice(0, 120),
      value: String(f.value || '-').slice(0, 500),
      inline: f.inline !== false
    }));

  const rawComponents = Array.isArray(parsed.components) ? parsed.components : [];
  const buttons: StudioEmbedButton[] = [];
  for (const row of rawComponents) {
    const inner = Array.isArray((row as Record<string, unknown>)?.components)
      ? ((row as Record<string, unknown>).components as unknown[])
      : [row];
    for (const btn of inner) {
      if (btn && typeof btn === 'object') {
        const b = btn as Record<string, unknown>;
        if (b.label && b.url) {
          buttons.push({
            label: String(b.label).slice(0, 60),
            url: String(b.url).slice(0, 300)
          });
        }
      }
    }
  }
  if (buttons.length === 0 && Array.isArray(parsed.buttons)) {
    for (const b of parsed.buttons) {
      if (b && typeof b === 'object' && (b as Record<string, unknown>).label && (b as Record<string, unknown>).url) {
        buttons.push({
          label: String((b as Record<string, unknown>).label).slice(0, 60),
          url: String((b as Record<string, unknown>).url).slice(0, 300)
        });
      }
    }
  }

  const footerObj = target.footer && typeof target.footer === 'object' ? (target.footer as Record<string, unknown>) : null;
  const imageObj = target.image && typeof target.image === 'object' ? (target.image as Record<string, unknown>) : null;

  return {
    ok: true,
    data: {
      botName: typeof parsed.username === 'string' ? parsed.username.slice(0, 60) : undefined,
      title: String(target.title || '').slice(0, 200),
      description: String(target.description || '').slice(0, 2000),
      color: intToHexColor(target.color),
      footer: footerObj ? String(footerObj.text || '').slice(0, 120) : String(target.footer || '').slice(0, 120),
      imageUrl: imageObj ? String(imageObj.url || '').slice(0, 400) : String(target.imageUrl || '').slice(0, 400),
      fields,
      buttons: buttons.slice(0, 5)
    }
  };
}

export function exportDiscordEmbedJson(draft: StudioEmbedData): string {
  const colorInt = parseInt((draft.color || '#e12d84').replace('#', ''), 16) || 0xe12d84;
  const embed: Record<string, unknown> = {
    title: draft.title || undefined,
    description: draft.description || undefined,
    color: colorInt,
    fields: draft.fields.map(f => ({ name: f.name, value: f.value, inline: f.inline }))
  };
  if (draft.footer) embed.footer = { text: draft.footer };
  if (draft.imageUrl) embed.image = { url: draft.imageUrl };

  const out: Record<string, unknown> = {
    username: draft.botName || 'meovv',
    embeds: [embed]
  };
  if (draft.buttons.length > 0) {
    out.components = [
      {
        type: 1,
        components: draft.buttons.map(b => ({ type: 2, style: 5, label: b.label, url: b.url }))
      }
    ];
  }
  return JSON.stringify(out, null, 2);
}
