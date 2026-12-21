// รูปแบบเงินบาทใช้ค่าเดียวกันทั้งเว็บ: จำนวนเต็มไม่โชว์ทศนิยม
// แต่ถ้ามีเศษสตางค์ต้องโชว์ครบ 2 ตำแหน่งเสมอ จะได้ไม่เห็นยอดต่างกันแต่ละหน้า
export function formatBaht(value: number): string {
  const amount = Number.isFinite(value) ? value : 0;
  const rounded = Math.round(amount * 100) / 100;
  const hasSatang = Math.abs(rounded % 1) > 0.000001;
  return rounded.toLocaleString('th-TH', {
    minimumFractionDigits: hasSatang ? 2 : 0,
    maximumFractionDigits: 2
  });
}

export function formatBahtWithSign(value: number): string {
  return `฿${formatBaht(value)}`;
}
