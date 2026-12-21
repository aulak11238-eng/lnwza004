// รูปจากทะเบียนแจกฟรี lib/freeImages.js โหลดพังสลับไปใบสำรองเอง
// สำรองสลับแหล่ง Pexels กับ Wikimedia กัน ไม่โชว์กรอบแตก
// ผู้สร้างและสิทธิ์ของทุกใบอยู่ใน docs/ASSET-REGISTRY.md
import { useState } from 'react';
import { imageFallbackChainUrls } from '../../lib/freeImages.js';

export function FreeImage({
  src,
  alt,
  width,
  height,
  className = '',
  loading,
  fetchPriority,
  onLoad,
}: {
  src: string;
  alt: string;
  width: number;
  height: number;
  className?: string;
  loading?: 'lazy' | 'eager';
  fetchPriority?: 'high' | 'low' | 'auto';
  onLoad?: () => void;
}) {
  const chain = imageFallbackChainUrls(src, width, height);
  const [step, setStep] = useState({ src, index: 0 });
  // รูปหลักเปลี่ยนเมื่อไร เริ่มลองจากใบแรกใหม่ ไม่ค้างสำรองของใบเก่า
  if (step.src !== src) setStep({ src, index: 0 });
  const index = step.src === src ? step.index : 0;

  if (index >= chain.length) {
    // สำรองทุกใบโหลดไม่ได้ เหลือพื้นหลังเรียบพร้อมคำอธิบาย ไม่โชว์รูปแตก
    return <span role="img" aria-label={alt} className={`img-fallback-bg block ${className}`} />;
  }

  return (
    <img
      src={chain[index]}
      alt={alt}
      width={width}
      height={height}
      loading={loading}
      fetchPriority={fetchPriority}
      decoding="async"
      referrerPolicy="no-referrer"
      onLoad={onLoad}
      onError={() => setStep({ src, index: index + 1 })}
      className={className}
    />
  );
}
