// คำค้นออเดอร์จากคนจริงติดเครื่องหมายมาด้วยบ่อย คัดเลขใบจากข้อความ
// Discord จะได้ `TEST-XXXX` ทั้งเครื่องหมาย หรือคัดเลขอ้างอิงสลิปจำลอง
// TEST-SLIP-TEST-XXXX มา เดิมเอาไปเทียบตรง ๆ เลยค้นไม่เจอสักแหล่ง
// ทั้งที่ใบอยู่ครบ ตัดเครื่องหมายขอบและคำนำหน้าสลิปออกก่อนค้นทุกแหล่ง
export function normalizeOrderSearchQuery(query = '') {
  let q = String(query || '').trim().toLowerCase().slice(0, 80);
  q = q.replace(/^[`#\s]+/, '').replace(/[`\s]+$/, '').trim();
  if (q.startsWith('test-slip-')) q = q.slice('test-slip-'.length).trim();
  return q;
}
