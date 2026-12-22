'use strict';

// งานตั้งค่ายาว (ตั้งค่าทั้งหมด/เปลี่ยนแบบ/รีเฟรชแผง) วิ่งเบื้องหลัง:
// ตอบรับคนกดทันทีก่อนเสมอ บอกว่าเริ่มแล้ว แล้วปล่อยงานวิ่งต่อเอง
// เสร็จหรือพังก็แจ้งผลและบันทึกผ่าน onDone/onError ทุกทาง
// ตอบรับหรือบอกเริ่มไม่สำเร็จ (โทเคนหมดอายุ) ก็ไม่หยุดงานกลางทาง
// เดิมงานวิ่งค้างในตัวจัดการปุ่ม รอส่งผลผ่านโทเคน interaction อย่างเดียว
// ช้าเกินอายุโทเคนหรือ defer ซ้ำหลังตัวเฝ้าตอบแทน งานเลยหยุดเงียบ
// ไม่มีบันทึกผลให้เจ้าของเห็นเลย

async function startSetupJob({ ack, notifyStarted, run, onDone, onError } = {}) {
  // ตอบรับทันทีก่อนงานหนักทุกอย่าง พังก็ยังเดินงานต่อ
  try { await ack?.(); } catch {}
  try { await notifyStarted?.(); } catch {}
  const done = (async () => {
    try {
      const result = await run();
      try { await onDone?.(result); } catch (err) {
        console.error('แจ้งผลตั้งค่าไม่สำเร็จ', err);
      }
      return result;
    } catch (err) {
      try { await onError?.(err); } catch (notifyErr) {
        console.error('แจ้งผลตั้งค่าพังไม่สำเร็จ', notifyErr);
      }
      return null;
    }
  })();
  // คนกดไม่ต้องรอ งานเบื้องหลังแจ้งผลเองเมื่อเสร็จ
  return { started: true, done };
}

module.exports = { startSetupJob };
