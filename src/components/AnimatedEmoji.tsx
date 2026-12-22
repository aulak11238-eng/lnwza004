// อิโมจิเคลื่อนไหวจาก Google Noto Animated Emoji (CC BY 4.0)
// ไฟล์ต้นฉบับโหลดตรงจาก CDN ของ Google ไม่ได้สร้างรูปเอง
// แหล่งที่มาและสัญญาอนุญาตดูที่ lib/animatedEmoji.js
// @ts-expect-error -- lib/animatedEmoji.js เป็น pure JS ยังไม่มี type declarations
import * as animatedEmojiJs from '../../lib/animatedEmoji.js';

import { useState } from 'react';

const animatedEmoji = animatedEmojiJs as unknown as {
  ANIMATED_EMOJI: {
    id: string;
    label: string;
    use: string;
    guildUpload: boolean;
    uploadFormat?: string;
    uploadBytes?: number;
  }[];
  SHOP_ANIMATED_EMOJI: {
    id: string;
    guildName: string;
    uploadUrl: string;
    uploadFormat: string;
    uploadBytes: number;
    label: string;
    use: string;
  }[];
  ANIMATED_EMOJI_CREDIT: string;
  ANIMATED_EMOJI_CREDIT_URL: string;
  animatedEmojiUrl: (id: string, format?: string) => string;
};

export const ANIMATED_EMOJI_LIST = animatedEmoji.ANIMATED_EMOJI;
// ชุดร้านค้าที่อัปโหลดเข้า Discord ได้ ไฟล์ไม่เกินเพดานทุกตัว
export const SHOP_ANIMATED_EMOJI_LIST = animatedEmoji.SHOP_ANIMATED_EMOJI;
export const ANIMATED_EMOJI_CREDIT = animatedEmoji.ANIMATED_EMOJI_CREDIT;
export const ANIMATED_EMOJI_CREDIT_URL = animatedEmoji.ANIMATED_EMOJI_CREDIT_URL;

export function AnimatedEmoji({
  id,
  size = 28,
  className = '',
}: {
  id: string;
  size?: number;
  className?: string;
}) {
  const item = ANIMATED_EMOJI_LIST.find((entry) => entry.id === id);
  // ใช้ไฟล์รูปแบบที่เล็กกว่าเมื่อทะเบียนบันทึกไว้ เว็บจะได้โหลดเบาลง
  const src = animatedEmoji.animatedEmojiUrl(id, item?.uploadFormat);
  const [failedSrc, setFailedSrc] = useState('');
  if (!item || !src || failedSrc === src) return null;
  return (
    <img
      src={src}
      alt={item.label}
      title={item.label}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => setFailedSrc(src)}
      data-animated-emoji={item.id}
      className={`inline-block shrink-0 ${className}`}
      style={{ width: size, height: size }}
    />
  );
}

export function AnimatedEmojiCredit({ className = '' }: { className?: string }) {
  return (
    <p className={`text-[11px] text-zinc-500 ${className}`}>
      {ANIMATED_EMOJI_CREDIT}{' '}
      <a
        href={ANIMATED_EMOJI_CREDIT_URL}
        target="_blank"
        rel="noreferrer"
        className="underline decoration-dotted underline-offset-2 hover:text-zinc-300"
      >
        อ่านสัญญาอนุญาต
      </a>
    </p>
  );
}
