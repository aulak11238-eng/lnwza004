// ชื่อเก่าในประวัติแชท แบบร่าง และเทมเพลตที่เก็บไว้ แสดงเป็นคำปัจจุบันตอนโชว์เท่านั้น
// ข้อมูลเดิมที่เก็บไว้ไม่ถูกแก้ ลบ หรือเขียนทับ เปิดดูต้นฉบับยังเป็นค่าเดิม
export function displayLegacyTestName(text: string | null | undefined): string {
  return String(text ?? '')
    .replaceAll('Free Trial AI', 'AI ฟรี')
    .replaceAll('เดโมทดลองเล่น', 'ตัวอย่างจำลอง')
    .replaceAll('เดโมทดลอง', 'ตัวอย่างจำลอง')
    .replaceAll('ทดลองคำสั่ง', 'กดใช้คำสั่ง')
    .replaceAll('โหมดทดลองเล่น', 'โหมดจำลอง')
    .replaceAll('ทดลองเล่น', 'เล่นจำลอง')
    .replaceAll('ห้องทดสอบ', 'ห้องใช้งาน')
    .replaceAll('ยศทดสอบ', 'ยศใช้งาน')
    .replaceAll('โหมดทดสอบ', 'โหมดจำลอง')
    .replaceAll('ออเดอร์ทดสอบ', 'ออเดอร์จำลอง')
    .replaceAll('เหรียญทดสอบ', 'เหรียญจำลอง')
    .replaceAll('เครดิตทดสอบ', 'เครดิตจำลอง')
    .replaceAll('สลิปทดสอบ', 'สลิปจำลอง')
    .replaceAll('ทดสอบ', 'จำลอง')
    .replaceAll('ทดลอง', 'จำลอง')
    .replaceAll('เดโม', 'ตัวอย่าง')
    .replace(/(?<![A-Za-z0-9_-])TEST(?![A-Za-z0-9_-])/g, 'จำลอง')
    .replace(/(?<![A-Za-z0-9_-])Test(?![A-Za-z0-9_-])/g, 'จำลอง')
    .replace(/(?<![A-Za-z0-9_-])test(?![A-Za-z0-9_-])/g, 'จำลอง')
    .replace(/(?<![A-Za-z0-9_-])DEMO(?![A-Za-z0-9_-])/g, 'ตัวอย่าง')
    .replace(/(?<![A-Za-z0-9_-])Demo(?![A-Za-z0-9_-])/g, 'ตัวอย่าง')
    .replace(/(?<![A-Za-z0-9_-])demo(?![A-Za-z0-9_-])/g, 'ตัวอย่าง')
    .replace(/(?<![A-Za-z0-9_-])Trial(?![A-Za-z0-9_-])/g, 'ฟรี')
    .replace(/(?<![A-Za-z0-9_-])trial(?![A-Za-z0-9_-])/g, 'ฟรี');
}
