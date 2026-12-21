// paymentTarget.js — ตัดสินว่าเงินของออเดอร์ใบนี้ต้องเข้าบัญชีไหน
// กฎเหล็ก: ออเดอร์ร้านยศประจำเซิร์ฟเวอร์ใช้เบอร์ของเซิร์ฟนั้นเท่านั้น
// เซิร์ฟยังไม่ตั้งเบอร์ = จ่ายไม่ได้เลย ห้ามหยิบเบอร์ร้านหลักมาใช้แทนเด็ดขาด
// เงินจะได้ไม่เข้าผิดบัญชี ส่วนร้านหลักใช้เบอร์ร้านหลัก (มือถือ 10 หลัก
// หรือเลขพร้อมเพย์บัตรประชาชน 13 หลัก)
import { maskReceiverPhone } from './adminSafety.js';

export const PAYOUT_NOT_CONFIGURED_CODE = 'PAYOUT_NOT_CONFIGURED';

const PLACEHOLDER_PHONE = '0800000000';

export function isGuildReceiverPhone(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  return /^0[689]\d{8}$/.test(digits) && digits !== PLACEHOLDER_PHONE;
}

export function isMainReceiverPhone(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits === PLACEHOLDER_PHONE) return false;
  return /^0\d{9}$/.test(digits) || /^\d{13}$/.test(digits);
}

export function isGuildRoleOrder(order) {
  return order?.source === 'guild_role';
}

// คืนเบอร์ปลายทางจริงของออเดอร์ หรือ '' เมื่อยังไม่ตั้ง/ใช้ไม่ได้
// guildWalletPhone คือเบอร์ของเซิร์ฟเจ้าของออเดอร์ (ผู้เรียกอ่านจากฐานข้อมูล)
// mainWalletPhone ใช้เฉพาะออเดอร์ร้านหลักเท่านั้น ไม่มีทางไหลไปออเดอร์ยศ
export function resolveOrderReceiverPhone(order, { guildWalletPhone = '', mainWalletPhone = '' } = {}) {
  if (isGuildRoleOrder(order)) {
    return isGuildReceiverPhone(guildWalletPhone) ? String(guildWalletPhone).replace(/\D/g, '') : '';
  }
  return isMainReceiverPhone(mainWalletPhone) ? String(mainWalletPhone).replace(/\D/g, '') : '';
}

export function payoutNotConfiguredMessage(order) {
  return isGuildRoleOrder(order)
    ? 'เซิร์ฟเวอร์นี้ยังไม่ได้ตั้งเบอร์รับเงินของตัวเอง เลยยังจ่ายออเดอร์ร้านยศนี้ไม่ได้ เงินจะไม่ถูกส่งไปบัญชีร้านหลักแทน แอดมินเซิร์ฟตั้งเบอร์รับเงินก่อน แล้วค่อยกลับมาจ่ายใบนี้'
    : 'ร้านยังไม่ได้ตั้งเบอร์รับเงิน เลยยังจ่ายผ่านพร้อมเพย์หรือซองอั่งเปาไม่ได้ตอนนี้';
}

// คำตอบพร้อมเพย์เมื่อยังไม่ตั้งเบอร์: ตอบทันที ไม่ต้องรอสร้าง QR
// ฝั่งหน้าเว็บใช้ configured=false หยุดตัวหมุนแล้วโชว์ทางเลือกแทน
export function promptPayNotConfiguredResponse(order) {
  const guild = isGuildRoleOrder(order);
  return {
    ok: true,
    ref: order?.ref || '',
    configured: false,
    code: PAYOUT_NOT_CONFIGURED_CODE,
    walletPhone: '',
    walletPhoneMasked: '',
    payoutConfigured: false,
    error: payoutNotConfiguredMessage(order),
    // ร้านยศจ่ายได้เฉพาะเข้าเบอร์เซิร์ฟ ไม่มีช่องทางสำรองที่ปลอดภัย
    // ร้านหลักยังหักยอดกระเป๋าในเว็บได้แม้ยังไม่ตั้งเบอร์
    alternatives: guild ? [] : ['wallet'],
    setupPath: '/admin'
  };
}

// ข้อมูลเบอร์สำหรับ API สาธารณะ/ฝั่งลูกค้า: ปิดบังเสมอ ไม่มีเบอร์เต็มหลุดออกไป
export function publicReceiverPhoneInfo(phone, { guild = false } = {}) {
  const configured = guild ? isGuildReceiverPhone(phone) : isMainReceiverPhone(phone);
  const masked = configured ? maskReceiverPhone(phone) : '';
  return {
    payoutConfigured: configured,
    walletPhone: masked,
    walletPhoneMasked: masked
  };
}
