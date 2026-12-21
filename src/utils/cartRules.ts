// แพ็กสมาชิก/แพ็ก AI ประจำเซิร์ฟซื้อได้ครั้งละ 1 ชิ้นต่อออเดอร์
// กดซ้ำต้องไม่เพิ่มจำนวน ไม่งั้นยอดรวมพุ่งและส่วนลดเปอร์เซ็นต์ทำเศษสตางค์มั่ว
export function isSingleUnitProduct(productId: string, category?: string): boolean {
  const id = String(productId || '').toLowerCase();
  return id.startsWith('plan_') || category === 'ai';
}

export function maxQtyForProduct(product: {
  id: string;
  category?: string;
  unlimited?: boolean;
  availableCount?: number;
}): number | undefined {
  if (isSingleUnitProduct(product.id, product.category)) return 1;
  if (product.unlimited) return undefined;
  return Math.max(0, Number(product.availableCount ?? 0));
}
