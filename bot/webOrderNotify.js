// ตัดสินเซิร์ฟปลายทางออเดอร์บนเว็บที่ไม่มีเซิร์ฟติดมา (ออเดอร์ร้านหลัก)
// บอทอยู่หลายเซิร์ฟ ห้ามเดา รายละเอียดออเดอร์หลุดผิดเซิร์ฟคือเรื่องใหญ่
// ใช้หลักฐานที่ตั้งไว้จริงเท่านั้น เรียงจากชัดสุดไปอ่อนสุด:
// 1 ห้องแจ้งเตือน/หน้าร้านที่ตั้งไว้อยู่เซิร์ฟไหน ใช้เซิร์ฟนั้น
// 2 เซิร์ฟที่เจ้าของเป็นแอดมินร้านที่ตั้งไว้ และมีแผงขายยศพร้อม
//   ห้องแจ้งเตือนของระบบ
// 3 เซิร์ฟเจ้าของร้านแบบเดียวกันแต่หลักฐานร้านอย่างใดอย่างหนึ่ง
// 4 เซิร์ฟเดียวที่มีแผงขายยศพร้อมห้องแจ้งเตือนของระบบ
// 5 บอทอยู่เซิร์ฟเดียว
// ชั้นไหนเจอมากกว่าหนึ่งเซิร์ฟ ถือว่ายังตัดสินไม่ได้ ไม่ส่งและบอกเหตุผล
// ผู้เรียกบันทึกเหตุผลไว้ แอดมินจะได้ตั้งห้องปลายทางให้ชัด

const ID_RE = /^\d{15,22}$/;
const cleanId = value => (ID_RE.test(String(value || '').trim())
  ? String(value).trim() : '');

// candidates: [{ guildId, ownerIsShopAdmin, hasRoleShopPanel,
//   hasAlertRoom, hasShopRoom, hasPaymentLog,
//   adminChannelHere, customerChannelHere }]
// target: 'alert' | 'shop' | ''
function resolveWebOrderGuild({ target = '', candidates = [] } = {}) {
  const list = (Array.isArray(candidates) ? candidates : [])
    .filter(c => c && cleanId(c.guildId));
  const pick = (matches, reason) => {
    if (matches.length === 1) {
      return { guildId: cleanId(matches[0].guildId), reason, ambiguous: 0 };
    }
    if (matches.length > 1) {
      return { guildId: '', reason: `${reason}แต่เจอ ${matches.length} เซิร์ฟ`, ambiguous: matches.length };
    }
    return null;
  };

  // ห้องที่ตั้งไว้ตรงชนิดปลายทางก่อน อีกห้องเป็นหลักฐานรอง
  const configuredKeys = target === 'shop'
    ? ['customerChannelHere', 'adminChannelHere']
    : ['adminChannelHere', 'customerChannelHere'];
  for (const key of configuredKeys) {
    const found = pick(list.filter(c => c[key]),
      key === 'adminChannelHere'
        ? 'ห้องแจ้งเตือนที่ตั้งไว้อยู่เซิร์ฟนี้'
        : 'ห้องหน้าร้านที่ตั้งไว้อยู่เซิร์ฟนี้');
    if (found) return found;
  }

  const tiers = [
    [c => c.ownerIsShopAdmin && c.hasRoleShopPanel && c.hasAlertRoom,
      'เซิร์ฟเจ้าของร้านที่มีแผงขายยศและห้องแจ้งเตือนของระบบ'],
    [c => c.ownerIsShopAdmin
      && (c.hasRoleShopPanel || c.hasAlertRoom || c.hasShopRoom || c.hasPaymentLog),
      'เซิร์ฟเจ้าของร้านที่มีห้องหรือแผงของระบบร้าน'],
    [c => c.hasRoleShopPanel && c.hasAlertRoom,
      'เซิร์ฟที่มีแผงขายยศและห้องแจ้งเตือนของระบบ']
  ];
  for (const [test, reason] of tiers) {
    const found = pick(list.filter(test), reason);
    if (found) return found;
  }

  if (list.length === 1) {
    return { guildId: cleanId(list[0].guildId), reason: 'บอทอยู่เซิร์ฟเดียว', ambiguous: 0 };
  }
  return {
    guildId: '',
    reason: list.length
      ? `บอทอยู่ ${list.length} เซิร์ฟและไม่มีหลักฐานชี้เซิร์ฟเจ้าของร้านชัดพอ`
      : 'บอทไม่ได้อยู่เซิร์ฟไหนเลย',
    ambiguous: list.length
  };
}

module.exports = { resolveWebOrderGuild };
