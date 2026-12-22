// creatorOs.js — เครื่องมือครีเอเตอร์ รอบสี่ ส่วน C (ตรรกะล้วนกับสถานะในหน่วยความจำ
// ซีเรียลไลซ์เป็น JSON ได้ ไม่แตะ IO/Discord/เงินจริง — ตัวประสานงานหลัก เป็นคน persist
// ผ่าน exportState()/importState() และเป็นคนโอนเงิน/ประกาศจริงนอกระบบ)
//
// ประกอบด้วย 5 ส่วน ต่อยอดของเดิม ไม่สร้างระบบคู่ขนาน:
// 1) เทมเพลตแฟนด้อมไทยต้นฉบับ T-pop / GL / BL — แต่งเองทั้งหมด ใช้ช่องเติม
//    {ชื่อด้อม}/{ชื่อกิจกรรม} เท่านั้น ไม่มีชื่อ/ภาพศิลปินหรือค่าย ไม่มี K-pop
//    และไม่มี IP ที่ไม่มีสิทธิ์ (ตรวจซ้ำด้วย validateWorkContent ของ community)
// 2) ห้องฝากผลงานอนุมัติขั้นสูง — ต่อยอดห้องฝากผลงานเดิมใน lib/community.js
//    เพิ่ม checklist ยืนยันสิทธิ์, ขอแก้ไขแล้วส่งใหม่ (revision), อุทธรณ์ครั้งเดียว,
//    อนุมัติสองชั้นสำหรับงานที่มีสิทธิ์รับรายได้ และ audit trail ทุกขั้น
// 3) ยอดค้างจ่าย ไทยแบบ "ค้างจ่าย/อนุมัติ" — บันทึกยอดค้าง พักยอด อนุมัติ และยืนยัน
//    การโอนภายนอกด้วยมือเท่านั้น ระบบนี้ไม่โอนเงินจริง ไม่เก็บเลขบัญชี/พร้อมเพย์ดิบ
//    (เก็บเฉพาะป้ายปิดบัง เช่น "พร้อมเพย์ •••1234") ยอดติดลบจาก การดึงยอดคืน
//    จะหักจากยอดถัดไปอัตโนมัติ
// 4) Affiliate ขั้นสูง — ต่อยอด lib/affiliate.js (กันซื้อตัวเอง/วงจร/เพดานเดิม)
//    เพิ่มพื้นอัตราตามแพ็ก lib/plans.js + tier, เพดานต่อผู้ซื้อตลอดชีพ/แคมเปญ,
//    พักจ่ายเมื่อสัญญาณทุจริตสูง, แผน การดึงยอดคืน ตามสัดส่วนคืนเงิน และตรวจคำโฆษณา
// 5) Giveaway Compliance Kit — ตรวจเงื่อนไขก่อนเปิดแคมเปญ (อายุ/พื้นที่/รางวัล/
//    การสุ่ม/เอกสาร/PDPA/กฎแพลตฟอร์ม) เป็น "คำเตือนเพื่อตรวจทาน" เท่านั้น
//    ไม่ใช่คำปรึกษากฎหมาย และไม่รับรองว่าแคมเปญถูกกฎหมาย

import { randomBytes } from 'node:crypto';
import { validateWorkContent, violationLabels, bangkokDayKey } from './community.js';
import {
  AFFILIATE_PAYOUT_TYPE,
  assessAffiliateFraudSignals,
  affiliateTierForStats,
  evaluateAffiliateCommission,
  sanitizeAffiliateConfig
} from './affiliate.js';
import { getPlan } from './plans.js';

const clean = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const DAY_MS = 24 * 60 * 60 * 1000;

function money(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function clampNum(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100));
}

export const CREATOR_OS_DISCLAIMER_TH =
  'เครื่องมือครีเอเตอร์ เป็นเครื่องมือจัดระเบียบงานครีเอเตอร์เท่านั้น ไม่ใช่คำปรึกษากฎหมาย/ภาษี ' +
  'และยอดค้างจ่ายเป็นแค่บันทึกกับขั้นตอนอนุมัติ ไม่มีการโอนเงินจริงในระบบ';

export const GIVEAWAY_COMPLIANCE_DISCLAIMER_TH =
  'ผลตรวจนี้เป็นเช็กลิสต์เตือนเพื่อช่วยตรวจทานก่อนเปิดแคมเปญ ไม่ใช่คำปรึกษากฎหมาย ' +
  'และไม่รับรองว่าแคมเปญชอบด้วยกฎหมาย — กรณีรางวัลมูลค่าสูง มีการซื้อเพื่อลุ้นรางวัล ' +
  'หรือผู้เข้าร่วมเป็นผู้เยาว์ ควรปรึกษาผู้เชี่ยวชาญด้านกฎหมายไทยก่อนเปิดจริง';

// ===========================================================================
// 1) เทมเพลตแฟนด้อมไทยต้นฉบับ (T-pop / GL / BL)
// ===========================================================================
// ทุกเทมเพลตแต่งเอง ใช้ตัวแปร {ชื่อด้อม} {ชื่อกิจกรรม} {ชื่อห้องหลัก} เท่านั้น
// ห้ามใส่ชื่อศิลปิน/วง/ค่าย/ซีรีส์จริงลงในแคตตาล็อก — ผู้ใช้เติมชื่อด้อมของตัวเอง
// ตอน render และยังต้องมีสิทธิ์ใช้ชื่อนั้นเอง (เตือนไว้ใน ipNotice ของทุกชิ้น)

export const CREATOR_TEMPLATE_CATEGORIES = Object.freeze([
  { id: 'tpop', label: 'T-pop ไทย' },
  { id: 'gl', label: 'GL ไทย (หญิงรักหญิง)' },
  { id: 'bl', label: 'BL ไทย (ชายรักชาย)' },
  { id: 'fanwork', label: 'งานแฟนเมดทั่วไป' }
]);

const IP_NOTICE_TH =
  'เทมเพลตต้นฉบับของ meovvverse ใช้โครงห้อง/ข้อความได้เลย แต่ชื่อด้อม โลโก้ รูปศิลปิน ' +
  'และเพลง/คลิปของค่ายเป็นทรัพย์สินของเจ้าของสิทธิ์ — ใช้เฉพาะที่ได้รับอนุญาตหรือทำเองเท่านั้น';

function tpl(id, category, titleTh, descriptionTh, channels, roles, rulesTh, announcementTh, checklistTh) {
  return Object.freeze({
    id,
    category,
    titleTh,
    descriptionTh,
    license: 'original',
    ipNoticeTh: IP_NOTICE_TH,
    channels: Object.freeze(channels.map(([name, topic]) => Object.freeze({ name, topic }))),
    roles: Object.freeze(roles.map(([name, note]) => Object.freeze({ name, note, permissions: 'none' }))),
    rulesTh: Object.freeze(rulesTh),
    announcementTh,
    checklistTh: Object.freeze(checklistTh)
  });
}

export const CREATOR_TEMPLATES = Object.freeze([
  tpl(
    'tpop-comeback-party', 'tpop',
    'ปาร์ตี้เพลงใหม่ T-pop (โครงห้องแฟนด้อม)',
    'โครงเซิร์ฟเวอร์ฉลองเพลง/อัลบั้มใหม่ของด้อมไทยที่ผู้ใช้ดูแลเอง พร้อมห้องฟังพร้อมกันและโหวตเพลงโปรดภายในด้อม',
    [
      ['📢-ประกาศด้อม', 'ประกาศกิจกรรมของ {ชื่อด้อม} โดยทีมดูแลเท่านั้น'],
      ['🎧-ฟังพร้อมกัน', 'นัดฟังเพลงพร้อมกัน แชร์ความรู้สึก ไม่แจกลิงก์ไฟล์เพลง'],
      ['💬-คุยเล่นด้อม', 'คุยทั่วไปเกี่ยวกับ {ชื่อด้อม}'],
      ['🗳️-โหวตเพลงโปรด', 'โหวตกันสนุก ๆ ในด้อม ไม่ใช้ปั่นชาร์ตข้างนอก'],
      ['🎨-แฟนอาร์ตของเรา', 'งานวาด/งานตัดต่อที่ทำเอง พร้อมเครดิตผู้สร้าง'],
      ['📸-ภาพกิจกรรม', 'ภาพจากกิจกรรมที่ถ่ายเองหรือได้รับอนุญาตให้เผยแพร่']
    ],
    [
      ['ทีมดูแลด้อม', 'ดูแลห้องและประกาศ (ตั้งสิทธิ์เองเท่าที่จำเป็น)'],
      ['สมาชิกด้อม', 'สมาชิกทั่วไปที่ผ่านการยืนยัน'],
      ['สายแฟนอาร์ต', 'ผู้ฝากผลงานแฟนเมดของตัวเอง']
    ],
    [
      'เคารพศิลปินและเพื่อนในด้อม ห้ามด่าทอ/คุกคาม/เปิดข้อมูลส่วนตัวของผู้อื่น',
      'ห้ามแจกไฟล์เพลง คลิป หรือภาพถ่ายเชิงพาณิชย์ที่ไม่มีสิทธิ์เผยแพร่',
      'ห้ามปั่นยอดวิว/ยอดโหวตภายนอก และห้ามซื้อขายบัญชีหรือสิทธิ์ใด ๆ ในเซิร์ฟเวอร์',
      'งานแฟนเมดต้องเป็นงานของตัวเองหรือระบุเครดิตและสิทธิ์ให้ชัด'
    ],
    '🎧 {ชื่อกิจกรรม} มาแล้ว! ชาว {ชื่อด้อม} มานัดฟังพร้อมกันในห้อง 🎧-ฟังพร้อมกัน ' +
      'แชร์ท่อนโปรดและแฟนอาร์ตของตัวเองได้เลย ช่วยกันนะ ไม่แจกไฟล์เพลง ไม่ปั่นยอดข้างนอก',
    ['เติมชื่อด้อม/กิจกรรมที่ตัวเองมีสิทธิ์ใช้', 'ตั้งห้องประกาศให้เฉพาะทีมดูแลโพสต์', 'ปักกฎด้อมไว้บนสุดของห้องหลัก']
  ),
  tpl(
    'tpop-fan-meet-board', 'tpop',
    'บอร์ดนัดเจอแฟนด้อม T-pop อย่างปลอดภัย',
    'โครงห้องนัดเจอกันในงานสาธารณะของแฟนด้อมไทย เน้นความปลอดภัย ไม่แลกข้อมูลส่วนตัวในห้องสาธารณะ',
    [
      ['📢-ประกาศนัดหมาย', 'วัน เวลา สถานที่สาธารณะของ {ชื่อกิจกรรม}'],
      ['🙋-ลงชื่อไปด้วย', 'ลงชื่อแบบไม่ใส่เบอร์โทร/ที่อยู่ส่วนตัว'],
      ['🎁-แลกของทำมือ', 'แลกการ์ด/สติกเกอร์ทำมือที่ออกแบบเอง'],
      ['🚗-เดินทางไปด้วยกัน', 'นัดจุดเจอสาธารณะเท่านั้น ไม่แชร์ที่อยู่บ้าน'],
      ['📷-เก็บตกภาพงาน', 'ภาพที่ถ่ายเองและได้รับอนุญาตจากคนในภาพ']
    ],
    [
      ['ผู้จัดนัดหมาย', 'ดูแลรายชื่อและจุดนัดพบ'],
      ['ผู้ร่วมกิจกรรม', 'สมาชิกที่ลงชื่อแล้ว']
    ],
    [
      'นัดเฉพาะสถานที่สาธารณะ ห้ามโพสต์ที่อยู่บ้าน เบอร์โทร หรือเอกสารส่วนตัว',
      'ผู้เยาว์ควรแจ้งผู้ปกครองก่อนร่วมกิจกรรมออฟไลน์ทุกครั้ง',
      'ของแลกต้องทำเองหรือมีสิทธิ์แจก ห้ามขายของละเมิดลิขสิทธิ์ในห้องนี้',
      'ถ่ายภาพผู้อื่นต้องขออนุญาตก่อนโพสต์เสมอ'
    ],
    '📍 {ชื่อกิจกรรม}: ชาว {ชื่อด้อม} นัดเจอกันที่จุดสาธารณะตามประกาศด้านบน ' +
      'ลงชื่อในห้อง 🙋-ลงชื่อไปด้วย ได้เลย ไม่ต้องใส่เบอร์โทรหรือข้อมูลส่วนตัวนะ',
    ['ยืนยันสถานที่สาธารณะและเวลาให้ชัด', 'ตั้งผู้ดูแลประจำจุดนัดพบ', 'เตรียมป้ายชื่อแบบไม่ใส่ข้อมูลส่วนตัว']
  ),
  tpl(
    'gl-series-watch-club', 'gl',
    'คลับดูซีรีส์ GL ไทยพร้อมกัน',
    'โครงห้องดูซีรีส์ GL ไทยแบบถูกลิขสิทธิ์พร้อมกัน คุยฉากประทับใจโดยไม่สปอยล์และไม่แจกไฟล์/ลิงก์เถื่อน',
    [
      ['📢-ตารางฉาย', 'ตารางตอนใหม่ของ {ชื่อกิจกรรม} และช่องทางรับชมที่ถูกลิขสิทธิ์'],
      ['🍿-ดูพร้อมกัน', 'แชตระหว่างดู งดสปอยล์ตอนที่ยังไม่ฉาย'],
      ['💭-คุยหลังตอนจบ', 'คุยเนื้อหาตอนล่าสุด (ติดป้ายสปอยล์เสมอ)'],
      ['🎨-แฟนอาร์ตคู่จิ้น', 'งานแฟนเมดของตัวเอง พร้อมเครดิต'],
      ['✍️-แฟนฟิกของเรา', 'งานเขียนต้นฉบับของผู้โพสต์ ระบุเรตติ้งให้ชัด']
    ],
    [
      ['ทีมดูแลคลับ', 'ดูแลตารางฉายและกฎสปอยล์'],
      ['สมาชิกคลับ', 'สมาชิกทั่วไป'],
      ['นักเขียนแฟนฟิก', 'ผู้ฝากงานเขียนของตัวเอง']
    ],
    [
      'รับชมผ่านช่องทางที่ถูกลิขสิทธิ์เท่านั้น ห้ามแจกไฟล์หรือลิงก์รับชมเถื่อน',
      'แยกแฟนตาซีกับชีวิตจริงของนักแสดง ห้ามคุกคามหรือจับคู่กดดันบุคคลจริง',
      'สปอยล์ต้องติดป้ายเตือน และงานเขียนต้องระบุเรตติ้ง/คำเตือนเนื้อหา',
      'ห้ามเนื้อหา 18+ และห้ามโพสต์ข้อมูลส่วนตัวของนักแสดงหรือสมาชิก'
    ],
    '🍿 คืนนี้ {ชื่อกิจกรรม} ตอนใหม่! ชาว {ชื่อด้อม} เตรียมขนมแล้วเข้าห้อง 🍿-ดูพร้อมกัน ' +
      'ดูผ่านช่องทางถูกลิขสิทธิ์พร้อมกัน คุยหลังตอนจบในห้องแยกพร้อมป้ายสปอยล์นะ',
    ['ใส่ลิงก์ช่องทางรับชมที่ถูกลิขสิทธิ์', 'ตั้งกฎสปอยล์และเรตติ้งงานเขียน', 'เลือกผู้ดูแลประจำรอบฉาย']
  ),
  tpl(
    'gl-fanwork-gallery', 'gl',
    'แกลเลอรีแฟนเวิร์ก GL (ฝากผลงานอนุมัติก่อนเผยแพร่)',
    'โครงห้องโชว์แฟนอาร์ต/แฟนฟิก GL ต้นฉบับของผู้สร้างไทย พร้อมคิวตรวจสิทธิ์ก่อนเผยแพร่',
    [
      ['🖼️-แกลเลอรีผลงาน', 'ผลงานที่ผ่านการอนุมัติแล้ว พร้อมเครดิตผู้สร้าง'],
      ['📥-ฝากผลงาน', 'ส่งผลงานของตัวเองเข้าคิวตรวจ (ไม่เผยแพร่ทันที)'],
      ['💬-ติชมอย่างสร้างสรรค์', 'คอมเมนต์เชิงบวก ขออนุญาตก่อนนำไปใช้ต่อ'],
      ['🏷️-ป้ายเครดิต', 'รูปแบบเครดิตมาตรฐานของ {ชื่อด้อม}']
    ],
    [
      ['ผู้ตรวจผลงาน', 'ตรวจสิทธิ์/เครดิตก่อนอนุมัติ (อนุมัติงานตัวเองไม่ได้)'],
      ['ครีเอเตอร์', 'ผู้ฝากผลงานที่ผ่านการอนุมัติ'],
      ['ผู้ชมผลงาน', 'สมาชิกทั่วไป']
    ],
    [
      'ฝากเฉพาะงานของตัวเอง หรืองานที่ได้รับอนุญาตเป็นลายลักษณ์อักษร',
      'ห้ามใช้ภาพถ่าย/ภาพโปรโมตของค่ายโดยไม่มีสิทธิ์ วาด/เขียนขึ้นใหม่เองเท่านั้น',
      'ทุกชิ้นต้องมีเครดิตและเงื่อนไขการใช้ต่อ ห้ามนำไปขายต่อโดยไม่ได้รับอนุญาต',
      'ห้องสาธารณะลงเนื้อหาใช้ได้ทุกวัย มีเนื้อหาแรงให้ติดคำเตือน'
    ],
    '🖼️ เปิดแกลเลอรี {ชื่อด้อม}! ครีเอเตอร์ส่งงานของตัวเองเข้าห้อง 📥-ฝากผลงาน ' +
      'ทีมงานตรวจสิทธิ์และเครดิตก่อนเผยแพร่ในแกลเลอรีทุกชิ้นนะ',
    ['ตั้งคิวตรวจผลงานและผู้ตรวจอย่างน้อย 2 คน', 'ทำป้ายเครดิตมาตรฐาน', 'ประกาศเงื่อนไขการใช้ต่อให้ชัด']
  ),
  tpl(
    'bl-series-watch-club', 'bl',
    'คลับดูซีรีส์ BL ไทยพร้อมกัน',
    'โครงห้องดูซีรีส์ BL ไทยแบบถูกลิขสิทธิ์ คุยโมเมนต์อย่างเคารพนักแสดงและไม่สปอยล์',
    [
      ['📢-ตารางฉาย', 'ตารางตอนใหม่ของ {ชื่อกิจกรรม} และช่องทางรับชมที่ถูกลิขสิทธิ์'],
      ['🍿-ดูพร้อมกัน', 'แชตระหว่างดู งดสปอยล์ตอนที่ยังไม่ฉาย'],
      ['💭-คุยหลังตอนจบ', 'คุยเนื้อหาตอนล่าสุด (ติดป้ายสปอยล์เสมอ)'],
      ['🎨-แฟนอาร์ต', 'งานแฟนเมดของตัวเอง พร้อมเครดิต'],
      ['🎵-เพลย์ลิสต์ประกอบฉาก', 'รายชื่อเพลงประกอบจากช่องทางทางการเท่านั้น']
    ],
    [
      ['ทีมดูแลคลับ', 'ดูแลตารางฉายและกฎสปอยล์'],
      ['สมาชิกคลับ', 'สมาชิกทั่วไป']
    ],
    [
      'รับชมผ่านช่องทางที่ถูกลิขสิทธิ์เท่านั้น ห้ามแจกไฟล์หรือลิงก์รับชมเถื่อน',
      'แยกตัวละครกับนักแสดงจริง ห้ามคุกคาม กดดันเรื่องความสัมพันธ์ หรือเปิดข้อมูลส่วนตัว',
      'สปอยล์ต้องติดป้ายเตือนทุกครั้ง',
      'ห้ามเนื้อหา 18+ ในห้องสาธารณะ และห้ามซื้อขายบัญชี/สิทธิ์รับชม'
    ],
    '🍿 {ชื่อกิจกรรม} ตอนใหม่คืนนี้! ชาว {ชื่อด้อม} เข้าห้อง 🍿-ดูพร้อมกัน ' +
      'รับชมผ่านช่องทางถูกลิขสิทธิ์พร้อมกัน แล้วค่อยคุยกันในห้องหลังตอนจบพร้อมป้ายสปอยล์นะ',
    ['ใส่ลิงก์ช่องทางรับชมที่ถูกลิขสิทธิ์', 'ตั้งกฎสปอยล์', 'เลือกผู้ดูแลประจำรอบฉาย']
  ),
  tpl(
    'bl-fanfic-workshop', 'bl',
    'เวิร์กช็อปแฟนฟิก BL ต้นฉบับ',
    'โครงห้องเขียน/อ่านแฟนฟิก BL ที่แต่งเอง พร้อมระบบคำเตือนเนื้อหาและคิวตรวจก่อนเผยแพร่',
    [
      ['✍️-ฝากต้นฉบับ', 'ส่งงานเขียนของตัวเองเข้าคิวตรวจ'],
      ['📚-ชั้นหนังสือ', 'งานที่ผ่านการอนุมัติ พร้อมเรตติ้งและคำเตือนเนื้อหา'],
      ['💬-วงติชมงานเขียน', 'ติชมเชิงสร้างสรรค์ ไม่แก้ต้นฉบับผู้อื่นโดยไม่ได้รับอนุญาต'],
      ['🧩-โจทย์เขียนประจำสัปดาห์', 'หัวข้อเขียนต้นฉบับจากทีมดูแล']
    ],
    [
      ['บรรณาธิการอาสา', 'ตรวจเรตติ้ง/คำเตือนเนื้อหาก่อนเผยแพร่'],
      ['นักเขียน', 'ผู้ฝากงานเขียนของตัวเอง'],
      ['นักอ่าน', 'สมาชิกทั่วไป']
    ],
    [
      'งานเขียนต้องแต่งเอง ห้ามคัดลอกนิยาย/บทซีรีส์ของผู้อื่นมาเผยแพร่',
      'ระบุเรตติ้งและคำเตือนเนื้อหาทุกเรื่อง ห้องสาธารณะรับเฉพาะเนื้อหาเหมาะทุกวัย',
      'ห้ามเขียนถึงบุคคลจริงในเชิงคุกคามหรือเปิดข้อมูลส่วนตัว',
      'ผู้เขียนคงสิทธิ์ในงานของตัวเอง การนำไปใช้ต่อต้องขออนุญาตก่อน'
    ],
    '✍️ เปิดเวิร์กช็อป {ชื่อด้อม}! นักเขียนส่งต้นฉบับของตัวเองเข้าห้อง ✍️-ฝากต้นฉบับ ' +
      'บรรณาธิการอาสาตรวจเรตติ้งและคำเตือนเนื้อหาก่อนขึ้นชั้นหนังสือให้นะ',
    ['กำหนดเรตติ้งที่รับในห้องสาธารณะ', 'ตั้งบรรณาธิการอาสาอย่างน้อย 2 คน', 'ทำแบบฟอร์มคำเตือนเนื้อหา']
  ),
  tpl(
    'fanwork-creator-market', 'fanwork',
    'ตลาดงานครีเอเตอร์ต้นฉบับ (ไม่ขาย IP ผู้อื่น)',
    'โครงห้องโชว์และรับงานวาด/ออกแบบต้นฉบับของครีเอเตอร์ไทย พร้อมกติกามัดจำและการส่งของที่ปลอดภัย',
    [
      ['🛍️-โชว์ผลงานต้นฉบับ', 'พอร์ตงานของตัวเองพร้อมราคาเริ่มต้น'],
      ['🎫-เปิดตั๋วสั่งงาน', 'คุยรายละเอียดงานผ่านตั๋ว ไม่โอนเงินในห้องสาธารณะ'],
      ['⭐-รีวิวผู้ว่าจ้าง/ครีเอเตอร์', 'รีวิวจากงานจริงเท่านั้น'],
      ['📜-กติกาการว่าจ้าง', 'มัดจำ ขอบเขตงาน จำนวนรอบแก้ และการส่งของ']
    ],
    [
      ['ครีเอเตอร์ที่ยืนยันตัวตนกับทีมงาน', 'ผู้รับงานที่ผ่านการตรวจพอร์ต'],
      ['ผู้ว่าจ้าง', 'สมาชิกที่เปิดตั๋วสั่งงาน'],
      ['ผู้ดูแลตลาด', 'ดูแลข้อพิพาทและกติกา']
    ],
    [
      'รับเฉพาะงานต้นฉบับหรืองานที่ผู้ว่าจ้างมีสิทธิ์ใช้ ห้ามวาดเลียนแบบโลโก้/ตัวละครที่มีลิขสิทธิ์เพื่อขาย',
      'ตกลงขอบเขตงาน ราคา และรอบแก้เป็นลายลักษณ์อักษรก่อนเริ่มงาน',
      'ห้ามโพสต์เลขบัญชี/ข้อมูลส่วนตัวในห้องสาธารณะ ใช้ตั๋วส่วนตัวเท่านั้น',
      'รีวิวต้องมาจากงานจริง ห้ามปั่นรีวิวหรือรีวิวตัวเอง'
    ],
    '🛍️ ตลาดครีเอเตอร์ {ชื่อด้อม} เปิดแล้ว! ชมพอร์ตงานต้นฉบับในห้อง 🛍️-โชว์ผลงานต้นฉบับ ' +
      'สนใจงานไหนเปิดตั๋วคุยรายละเอียดได้เลย อ่านกติกาการว่าจ้างก่อนโอนมัดจำทุกครั้งนะ',
    ['ตรวจพอร์ตครีเอเตอร์ก่อนให้ยศ', 'เขียนกติกามัดจำ/คืนเงินให้ชัด', 'ตั้งผู้ดูแลข้อพิพาท']
  ),
  tpl(
    'fanwork-birthday-project', 'fanwork',
    'โปรเจกต์วันเกิด/ครบรอบด้อมแบบต้นฉบับ',
    'โครงห้องทำโปรเจกต์ฉลองของด้อมไทยด้วยงานทำเอง เช่น การ์ดอวยพรรวมเล่มและคลิปข้อความจากแฟน ๆ',
    [
      ['📢-ประกาศโปรเจกต์', 'เป้าหมายและกำหนดส่งของ {ชื่อกิจกรรม}'],
      ['💌-ส่งข้อความอวยพร', 'ข้อความที่เขียนเอง ไม่ใส่ข้อมูลส่วนตัว'],
      ['🎨-รวมงานทำมือ', 'ภาพวาด/การ์ดที่ทำเองพร้อมเครดิต'],
      ['🧾-สรุปงบโปรเจกต์', 'รายรับ-รายจ่ายโปร่งใสสำหรับผู้ร่วมสมทบ']
    ],
    [
      ['ทีมโปรเจกต์', 'ดูแลกำหนดส่งและสรุปงบ'],
      ['ผู้ร่วมโปรเจกต์', 'สมาชิกที่ส่งข้อความ/งานทำมือ']
    ],
    [
      'ใช้เฉพาะงานทำเองและข้อความที่เขียนเอง ห้ามใช้ภาพโปรโมตของค่ายโดยไม่มีสิทธิ์',
      'ถ้ามีการสมทบทุน ต้องสรุปงบและใบเสร็จให้ผู้ร่วมสมทบตรวจได้',
      'ห้ามอ้างว่าเป็นโปรเจกต์ทางการของศิลปินหรือค่าย ถ้าไม่ได้รับอนุญาตจริง',
      'ไม่เก็บข้อมูลส่วนตัวเกินจำเป็น และลบข้อมูลผู้ร่วมโปรเจกต์เมื่อจบงานตามที่แจ้งไว้'
    ],
    '💌 {ชื่อกิจกรรม} เริ่มแล้ว! ชาว {ชื่อด้อม} ส่งข้อความอวยพรที่เขียนเองในห้อง 💌-ส่งข้อความอวยพร ' +
      'และงานทำมือในห้อง 🎨-รวมงานทำมือ ได้ถึงกำหนดในประกาศนะ',
    ['กำหนดวันปิดรับและรูปแบบไฟล์', 'ประกาศวิธีสรุปงบถ้ามีสมทบทุน', 'แจ้งระยะเวลาเก็บข้อมูลผู้ร่วมโปรเจกต์']
  ),
  tpl(
    'tpop-dance-cover-club', 'tpop',
    'คลับเต้นคัฟเวอร์ T-pop (ถ่ายเอง ลงเอง)',
    'โครงห้องนัดซ้อมและโชว์คลิปเต้นคัฟเวอร์ที่ถ่ายเอง พร้อมกติกาเรื่องเพลงและสถานที่ถ่ายทำ',
    [
      ['📢-ประกาศนัดซ้อม', 'วันเวลาและสถานที่สาธารณะของ {ชื่อกิจกรรม}'],
      ['🎬-โชว์คลิปของเรา', 'คลิปที่ถ่ายเองและตัดต่อเอง พร้อมเครดิตเพลงต้นฉบับ'],
      ['💬-ขอคำแนะนำท่าเต้น', 'ติชมเชิงสร้างสรรค์'],
      ['🦺-ความปลอดภัยการซ้อม', 'ข้อควรระวังเรื่องสถานที่และร่างกาย']
    ],
    [
      ['หัวหน้าทีมซ้อม', 'ดูแลตารางและสถานที่'],
      ['สมาชิกทีมเต้น', 'ผู้ร่วมซ้อม/โชว์คลิป']
    ],
    [
      'ลงเฉพาะคลิปที่ถ่ายและตัดต่อเอง ให้เครดิตเพลงต้นฉบับ และทำตามกฎของที่ที่ลงคลิป',
      'ถ่ายทำเฉพาะสถานที่ที่ได้รับอนุญาต ไม่รบกวนผู้อื่นและไม่ปิดทางสาธารณะ',
      'ผู้เยาว์ควรแจ้งผู้ปกครองก่อนนัดซ้อมออฟไลน์',
      'ห้ามขายคลิป/ไฟล์เพลง และห้ามอ้างว่าเป็นทีมทางการของศิลปิน'
    ],
    '🎬 {ชื่อกิจกรรม}: ชาว {ชื่อด้อม} นัดซ้อมตามประกาศด้านบน โชว์คลิปที่ถ่ายเองในห้อง 🎬-โชว์คลิปของเรา ' +
      'พร้อมเครดิตเพลงต้นฉบับได้เลย ซ้อมอย่างปลอดภัยกันนะ',
    ['ยืนยันสถานที่ซ้อมที่ได้รับอนุญาต', 'ทำแบบฟอร์มเครดิตเพลง', 'กำหนดผู้ดูแลความปลอดภัย']
  )
]);

export function listCreatorTemplates(category = null) {
  const cat = clean(category, 20).toLowerCase();
  const items = cat ? CREATOR_TEMPLATES.filter(t => t.category === cat) : [...CREATOR_TEMPLATES];
  return items.map(t => ({
    id: t.id,
    category: t.category,
    titleTh: t.titleTh,
    descriptionTh: t.descriptionTh,
    license: t.license,
    channelCount: t.channels.length,
    roleCount: t.roles.length,
    ipNoticeTh: t.ipNoticeTh
  }));
}

export function getCreatorTemplate(templateId) {
  return CREATOR_TEMPLATES.find(t => t.id === clean(templateId, 80)) || null;
}

// เติมตัวแปรในเทมเพลต — ตัด mention หมู่และลิงก์ออกจากค่าที่ผู้ใช้เติม
// กันใช้เทมเพลตประกาศไปปิงทุกคนหรือแปะลิงก์หลอกลวง
function fillPlaceholders(text, values) {
  return String(text || '')
    .replaceAll('{ชื่อด้อม}', values.fandomName)
    .replaceAll('{ชื่อกิจกรรม}', values.eventName)
    .replaceAll('{ชื่อห้องหลัก}', values.mainChannelName);
}

function sanitizePlaceholderValue(value, fallback) {
  const cleaned = clean(value, 80)
    .replace(/@everyone|@here/gi, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[<>\n\r]/g, '')
    .trim();
  return cleaned || fallback;
}

export function renderCreatorTemplate(templateId, { fandomName = '', eventName = '', mainChannelName = '' } = {}) {
  const template = getCreatorTemplate(templateId);
  if (!template) return { ok: false, code: 'not_found', reasonTh: 'ไม่พบเทมเพลตนี้' };
  const values = {
    fandomName: sanitizePlaceholderValue(fandomName, 'ด้อมของเรา'),
    eventName: sanitizePlaceholderValue(eventName, 'กิจกรรมของด้อม'),
    mainChannelName: sanitizePlaceholderValue(mainChannelName, 'ห้องหลัก')
  };
  // ชื่อที่ผู้ใช้เติมยังต้องผ่านกฎเนื้อหาเดิม (กันเติมชื่อสาย K-pop/IP ผ่านช่องนี้)
  const violations = validateWorkContent({
    title: `${values.fandomName} ${values.eventName}`,
    license: 'own'
  });
  if (violations.length) {
    return { ok: false, code: 'content_violation', reasonTh: violationLabels(violations).join(' · '), violations };
  }
  return {
    ok: true,
    template: {
      id: template.id,
      category: template.category,
      titleTh: template.titleTh,
      descriptionTh: template.descriptionTh,
      license: template.license,
      ipNoticeTh: template.ipNoticeTh,
      channels: template.channels.map(c => ({ name: c.name, topic: fillPlaceholders(c.topic, values) })),
      roles: template.roles.map(r => ({ ...r })),
      rulesTh: [...template.rulesTh],
      announcementTh: fillPlaceholders(template.announcementTh, values),
      checklistTh: [...template.checklistTh]
    }
  };
}

/** ตรวจแคตตาล็อกเทมเพลตว่ายังอยู่ในกฎของเราเอง คืนรายการปัญหา (ว่าง = ผ่าน) */
export function validateCreatorTemplateCatalog(templates = CREATOR_TEMPLATES) {
  const issues = [];
  const seen = new Set();
  const categoryIds = new Set(CREATOR_TEMPLATE_CATEGORIES.map(c => c.id));
  for (const t of templates) {
    if (!t.id || seen.has(t.id)) issues.push(`id ซ้ำหรือว่าง: ${t.id || '(ว่าง)'}`);
    seen.add(t.id);
    if (!categoryIds.has(t.category)) issues.push(`${t.id}: หมวดไม่รู้จัก ${t.category}`);
    if (t.license !== 'original') issues.push(`${t.id}: เทมเพลตต้องเป็นงานต้นฉบับเท่านั้น`);
    if (!t.channels?.length || !t.rulesTh?.length || !t.announcementTh) {
      issues.push(`${t.id}: ข้อมูลเทมเพลตไม่ครบ`);
    }
    for (const role of t.roles || []) {
      if (role.permissions !== 'none') issues.push(`${t.id}: ยศในเทมเพลตต้องไม่มีสิทธิ์ตั้งต้น (${role.name})`);
    }
    const text = [t.titleTh, t.descriptionTh, t.announcementTh, ...(t.rulesTh || []),
      ...(t.channels || []).map(c => `${c.name} ${c.topic}`)].join('\n');
    // ชื่อ/คำอธิบายต้องผ่านกฎเนื้อหาเต็มรูปแบบ ส่วนข้อความกฎที่ "ห้าม" สิ่งผิดกฎ
    // (เช่น ห้ามขายบัญชี/ห้ามปั่นยอด) จะชนตัวตรวจคำต้องห้ามโดยธรรมชาติ จึงตรวจ
    // ทั้งเทมเพลตเฉพาะสาย K-pop ที่ห้ามเด็ดขาดทุกบริบท
    const headlineViolations = validateWorkContent({
      title: `${t.titleTh}\n${t.descriptionTh}`,
      license: 'own'
    });
    if (headlineViolations.length) issues.push(`${t.id}: เนื้อหาละเมิดกฎ ${headlineViolations.join(',')}`);
    const fullViolations = validateWorkContent({ title: text, license: 'own' });
    if (fullViolations.includes('kpop_forbidden')) issues.push(`${t.id}: เทมเพลตมีเนื้อหาสาย K-pop`);
    if (/https?:\/\//i.test(text)) issues.push(`${t.id}: เทมเพลตห้ามฝังลิงก์ภายนอก`);
  }
  for (const cat of CREATOR_TEMPLATE_CATEGORIES) {
    if (!templates.some(t => t.category === cat.id)) issues.push(`หมวด ${cat.id} ยังไม่มีเทมเพลต`);
  }
  return issues;
}

// ===========================================================================
// 2) ห้องฝากผลงานอนุมัติขั้นสูง (Creator Submission Room)
// ===========================================================================
// ต่อยอด submitWork/moderateWork เดิมใน community.js: ที่นี่เพิ่ม checklist
// ยืนยันสิทธิ์ก่อนส่ง, สถานะ "ขอแก้ไข" ให้ผู้สร้างส่งใหม่ได้ (revision),
// อุทธรณ์งานที่ถูกปฏิเสธได้หนึ่งครั้ง, งานที่ขอสิทธิ์รับรายได้ต้องอนุมัติสองชั้น
// โดยผู้ตรวจสองคนต่างกัน และ audit trail ทุกการเปลี่ยนสถานะ
// งานที่อนุมัติแล้ว ตัวประสานงานหลัก นำไปเผยแพร่ต่อ (community works / free library)
// โมดูลนี้ไม่จ่ายเงินและไม่โพสต์ลง Discord เอง

export const SUBMISSION_KINDS = Object.freeze([
  'template', 'banner', 'card', 'emoji', 'guide', 'fanart', 'fanfic', 'event_kit', 'other'
]);

export const SUBMISSION_CATEGORIES = Object.freeze(['tpop', 'gl', 'bl', 'fanwork', 'general']);

// checklist ที่ผู้ส่งต้องยืนยันครบทุกข้อก่อนเข้าคิวตรวจ
export const SUBMISSION_ATTESTATIONS = Object.freeze([
  { id: 'ownWork', labelTh: 'เป็นผลงานของตัวเอง หรือมีสิทธิ์เผยแพร่เป็นลายลักษณ์อักษร' },
  { id: 'noArtistImage', labelTh: 'ไม่มีภาพ/ชื่อ/โลโก้ศิลปินหรือค่ายที่ไม่มีสิทธิ์ใช้' },
  { id: 'noKpopIp', labelTh: 'ไม่ใช่ผลงานสาย K-pop และไม่ใช้ IP ของผู้อื่นโดยไม่มีสิทธิ์' },
  { id: 'creditComplete', labelTh: 'ใส่เครดิตกับเงื่อนไขการใช้ต่อให้ครบ' },
  { id: 'noPersonalData', labelTh: 'ไม่มีข้อมูลส่วนตัวของผู้อื่น (เบอร์โทร ที่อยู่ เอกสาร) ในผลงาน' }
]);

const SUBMISSION_DAILY_LIMIT = 3;
const SUBMISSION_SLA_HOURS = 72;

export function createSubmissionRoom({ now = Date.now, idGen } = {}) {
  let seq = 0;
  const nextId = idGen || ((prefix) => `${prefix}_${now().toString(36)}${(++seq).toString(36)}${randomBytes(3).toString('hex')}`);
  const submissions = new Map(); // id -> submission
  const fail = (code, reasonTh, extra = {}) => ({ ok: false, code, reasonTh, ...extra });

  function checkAttestations(attestations = {}) {
    const missing = SUBMISSION_ATTESTATIONS
      .filter(a => attestations?.[a.id] !== true)
      .map(a => a.id);
    return missing;
  }

  function precheck({ title, description, url, license, credit, tags }) {
    const violations = validateWorkContent({ title, description, url, license, credit, tags });
    return violations;
  }

  function audit(sub, actorId, action, note = '') {
    sub.auditTrail.push({
      at: new Date(now()).toISOString(),
      actorId: clean(actorId, 30),
      action,
      note: clean(note, 300)
    });
  }

  function publicSubmission(sub, { viewerId = '', isModerator = false } = {}) {
    if (!sub) return null;
    const isAuthor = viewerId && viewerId === sub.authorId;
    const base = {
      id: sub.id,
      authorId: sub.authorId,
      authorName: sub.authorName,
      title: sub.title,
      description: sub.description,
      kind: sub.kind,
      category: sub.category,
      url: sub.url,
      license: sub.license,
      credit: sub.credit,
      creditLine: sub.credit
        ? `ผลงานโดย ${sub.credit} · เผยแพร่โดย ${sub.authorName}`
        : `ผลงานโดย ${sub.authorName}`,
      tags: [...sub.tags],
      status: sub.status,
      revision: sub.revision,
      payoutEligibleRequested: sub.payoutEligibleRequested,
      createdAt: sub.createdAt,
      updatedAt: sub.updatedAt
    };
    // รายละเอียดการตรวจเห็นเฉพาะเจ้าของงานกับผู้ตรวจเท่านั้น
    if (isAuthor || isModerator) {
      base.moderation = sub.moderation;
      base.approvals = [...sub.approvals];
      base.appealUsed = sub.appealUsed;
      base.auditTrail = sub.auditTrail.map(a => ({ ...a }));
    }
    return base;
  }

  function submit({
    authorId = '', authorName = '', title = '', description = '', kind = 'other',
    category = 'general', url = '', license = '', credit = '', tags = [],
    attestations = {}, payoutEligibleRequested = false
  } = {}) {
    const uid = clean(authorId, 30);
    if (!uid) return fail('author_required', 'ต้องล็อกอินก่อนฝากผลงาน');
    if (!clean(title, 160)) return fail('title_required', 'ต้องตั้งชื่อผลงาน');
    if (!SUBMISSION_KINDS.includes(clean(kind, 20))) {
      return fail('invalid_kind', `ประเภทผลงานต้องเป็น ${SUBMISSION_KINDS.join('/')}`);
    }
    if (!SUBMISSION_CATEGORIES.includes(clean(category, 20))) {
      return fail('invalid_category', `หมวดผลงานต้องเป็น ${SUBMISSION_CATEGORIES.join('/')}`);
    }
    const missing = checkAttestations(attestations);
    if (missing.length) {
      const labels = SUBMISSION_ATTESTATIONS.filter(a => missing.includes(a.id)).map(a => a.labelTh);
      return fail('attestation_incomplete', `ยืนยัน checklist ให้ครบก่อนส่ง: ${labels.join(' · ')}`, { missing });
    }
    const violations = precheck({ title, description, url, license, credit, tags });
    if (violations.length) {
      return fail('content_violation', violationLabels(violations).join(' · '), { violations });
    }
    const nowMs = now();
    const today = bangkokDayKey(nowMs);
    const submittedToday = [...submissions.values()]
      .filter(s => s.authorId === uid && bangkokDayKey(Date.parse(s.createdAt)) === today).length;
    if (submittedToday >= SUBMISSION_DAILY_LIMIT) {
      return fail('daily_limit', `ส่งผลงานได้วันละ ${SUBMISSION_DAILY_LIMIT} ชิ้นครับ พรุ่งนี้ค่อยส่งเพิ่มนะ`);
    }
    const cleanTitle = clean(title, 160);
    const cleanUrl = clean(url, 600);
    const duplicate = [...submissions.values()].some(s =>
      ['pending', 'pending_second_review', 'needs_changes', 'approved'].includes(s.status) && (
        (s.authorId === uid && s.title.toLowerCase() === cleanTitle.toLowerCase()) ||
        (cleanUrl && s.url && s.url === cleanUrl)
      ));
    if (duplicate) return fail('duplicate_submission', 'ผลงานชื่อหรือลิงก์นี้อยู่ในคิวตรวจ/เผยแพร่แล้ว');

    const sub = {
      id: nextId('sub'),
      authorId: uid,
      authorName: clean(authorName, 80) || 'ครีเอเตอร์ชุมชน',
      title: cleanTitle,
      description: clean(description, 1000),
      kind: clean(kind, 20),
      category: clean(category, 20),
      url: cleanUrl,
      license: clean(license, 20),
      credit: clean(credit, 200),
      tags: (Array.isArray(tags) ? tags : []).map(t => clean(t, 40)).filter(Boolean).slice(0, 8),
      attestations: Object.fromEntries(SUBMISSION_ATTESTATIONS.map(a => [a.id, true])),
      payoutEligibleRequested: payoutEligibleRequested === true,
      status: 'pending', // pending -> pending_second_review -> approved | needs_changes -> pending | rejected
      revision: 1,
      approvals: [], // moderatorId ที่อนุมัติแล้ว (งานรับรายได้ต้องครบ 2 คนต่างกัน)
      appealUsed: false,
      moderation: null,
      auditTrail: [],
      createdAt: new Date(nowMs).toISOString(),
      updatedAt: new Date(nowMs).toISOString()
    };
    audit(sub, uid, 'submitted', sub.payoutEligibleRequested ? 'ขอสิทธิ์รับรายได้ (อนุมัติสองชั้น)' : '');
    submissions.set(sub.id, sub);
    return { ok: true, submission: publicSubmission(sub, { viewerId: uid }) };
  }

  // ผู้ตรวจตัดสิน: approve | reject | request_changes
  // อนุมัติงานตัวเองไม่ได้ / ปฏิเสธหรือขอแก้ไขต้องบอกเหตุผล /
  // งานขอสิทธิ์รับรายได้: อนุมัติครั้งแรกไปรอชั้นสอง คนเดิมอนุมัติซ้ำไม่ได้
  function moderate(id, { moderatorId = '', decision = '', reason = '' } = {}) {
    const sub = submissions.get(clean(id, 80));
    if (!sub) return fail('not_found', 'ไม่พบผลงานนี้');
    if (!['pending', 'pending_second_review'].includes(sub.status)) {
      return fail('not_in_queue', sub.status === 'approved'
        ? (decision === 'approve' ? 'อนุมัติผลงานนี้ไปแล้ว กดซ้ำไม่ได้' : 'อนุมัติผลงานนี้ไปแล้ว ตัดสินซ้ำไม่ได้')
        : sub.status === 'rejected'
          ? (decision === 'reject' ? 'ปฏิเสธผลงานนี้ไปแล้ว กดซ้ำไม่ได้' : 'ปฏิเสธผลงานนี้ไปแล้ว ตัดสินซ้ำไม่ได้')
          : sub.status === 'needs_changes'
            ? 'ขอให้แก้ไขผลงานนี้ไปแล้ว รอผู้สร้างส่งใหม่'
            : 'ผลงานนี้ไม่อยู่ในคิวตรวจแล้ว');
    }
    const modId = clean(moderatorId, 30);
    if (!modId) return fail('moderator_required', 'ต้องใส่ผู้ตรวจผลงาน');
    if (modId === sub.authorId) return fail('self_moderation_forbidden', 'อนุมัติผลงานตัวเองไม่ได้ ให้ทีมงานคนอื่นตรวจครับ');
    if (!['approve', 'reject', 'request_changes'].includes(decision)) {
      return fail('invalid_decision', 'decision ต้องเป็น approve, reject หรือ request_changes');
    }
    if (decision !== 'approve' && !clean(reason, 300)) {
      return fail('reason_required', 'ปฏิเสธหรือขอแก้ไขต้องบอกเหตุผลให้ผู้สร้างแก้ได้');
    }
    if (decision === 'approve') {
      // ตรวจกฎเนื้อหาซ้ำตอนอนุมัติ กันข้อมูลถูกแก้ระหว่างรอตรวจ
      const violations = precheck(sub);
      if (violations.length) {
        return fail('content_violation', violationLabels(violations).join(' · '), { violations });
      }
      if (sub.approvals.includes(modId)) {
        return fail('duplicate_approval', 'ผู้ตรวจคนเดิมอนุมัติซ้ำไม่ได้ งานรับรายได้ต้องใช้ผู้ตรวจอีกคน');
      }
      sub.approvals.push(modId);
      const needed = sub.payoutEligibleRequested ? 2 : 1;
      sub.status = sub.approvals.length >= needed ? 'approved' : 'pending_second_review';
      sub.moderation = { moderatorId: modId, decision, reason: clean(reason, 300), at: new Date(now()).toISOString() };
      audit(sub, modId, sub.status === 'approved' ? 'approved' : 'approved_first_layer', reason);
    } else {
      sub.status = decision === 'reject' ? 'rejected' : 'needs_changes';
      if (decision === 'request_changes') sub.approvals = [];
      sub.moderation = { moderatorId: modId, decision, reason: clean(reason, 300), at: new Date(now()).toISOString() };
      audit(sub, modId, sub.status, reason);
    }
    sub.updatedAt = new Date(now()).toISOString();
    return { ok: true, submission: publicSubmission(sub, { isModerator: true }) };
  }

  // ผู้สร้างแก้และส่งใหม่หลังถูกขอแก้ไข — revision เพิ่ม กลับเข้าคิวตรวจใหม่
  function resubmit(id, { authorId = '', title, description, url, license, credit, tags, attestations } = {}) {
    const sub = submissions.get(clean(id, 80));
    if (!sub) return fail('not_found', 'ไม่พบผลงานนี้');
    if (clean(authorId, 30) !== sub.authorId) return fail('not_author', 'เฉพาะเจ้าของผลงานเท่านั้นที่ส่งใหม่ได้');
    if (sub.status !== 'needs_changes') return fail('not_needs_changes', 'ผลงานนี้ไม่ได้อยู่ในสถานะรอแก้ไข');
    if (attestations !== undefined) {
      const missing = checkAttestations(attestations);
      if (missing.length) return fail('attestation_incomplete', 'ยืนยัน checklist ให้ครบก่อนส่งใหม่', { missing });
    }
    const next = {
      title: title === undefined ? sub.title : clean(title, 160),
      description: description === undefined ? sub.description : clean(description, 1000),
      url: url === undefined ? sub.url : clean(url, 600),
      license: license === undefined ? sub.license : clean(license, 20),
      credit: credit === undefined ? sub.credit : clean(credit, 200),
      tags: tags === undefined ? sub.tags : (Array.isArray(tags) ? tags : []).map(t => clean(t, 40)).filter(Boolean).slice(0, 8)
    };
    if (!next.title) return fail('title_required', 'ต้องตั้งชื่อผลงาน');
    const violations = precheck(next);
    if (violations.length) {
      return fail('content_violation', violationLabels(violations).join(' · '), { violations });
    }
    Object.assign(sub, next);
    sub.revision += 1;
    sub.status = 'pending';
    sub.approvals = [];
    sub.updatedAt = new Date(now()).toISOString();
    audit(sub, sub.authorId, 'resubmitted', `revision ${sub.revision}`);
    return { ok: true, submission: publicSubmission(sub, { viewerId: sub.authorId }) };
  }

  // อุทธรณ์งานที่ถูกปฏิเสธได้หนึ่งครั้ง กลับเข้าคิวตรวจพร้อมคำชี้แจง
  function appeal(id, { authorId = '', note = '' } = {}) {
    const sub = submissions.get(clean(id, 80));
    if (!sub) return fail('not_found', 'ไม่พบผลงานนี้');
    if (clean(authorId, 30) !== sub.authorId) return fail('not_author', 'เฉพาะเจ้าของผลงานเท่านั้นที่อุทธรณ์ได้');
    if (sub.status !== 'rejected') return fail('not_rejected', 'อุทธรณ์ได้เฉพาะผลงานที่ถูกปฏิเสธ');
    if (sub.appealUsed) return fail('appeal_already_used', 'อุทธรณ์ไปแล้วหนึ่งครั้ง ผลตรวจรอบนี้ถือเป็นที่สุด');
    if (!clean(note, 500)) return fail('appeal_note_required', 'เขียนคำชี้แจงอุทธรณ์ก่อนส่ง');
    sub.appealUsed = true;
    sub.status = 'pending';
    sub.approvals = [];
    sub.updatedAt = new Date(now()).toISOString();
    audit(sub, sub.authorId, 'appealed', note);
    return { ok: true, submission: publicSubmission(sub, { viewerId: sub.authorId }) };
  }

  function getSubmission(id, { viewerId = '', isModerator = false } = {}) {
    const sub = submissions.get(clean(id, 80));
    if (!sub) return fail('not_found', 'ไม่พบผลงานนี้');
    if (sub.status !== 'approved' && !isModerator && clean(viewerId, 30) !== sub.authorId) {
      // ไม่เปิดเผยงานที่ยังไม่ผ่านการอนุมัติให้คนอื่นเห็น
      return fail('not_found', 'ไม่พบผลงานนี้');
    }
    return { ok: true, submission: publicSubmission(sub, { viewerId: clean(viewerId, 30), isModerator }) };
  }

  function listPublic({ category = '', kind = '', limit = 50 } = {}) {
    return [...submissions.values()]
      .filter(s => s.status === 'approved')
      .filter(s => !category || s.category === category)
      .filter(s => !kind || s.kind === kind)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .slice(0, Math.max(1, Math.min(200, Math.floor(limit) || 50)))
      .map(s => publicSubmission(s));
  }

  function listMine(authorId) {
    const uid = clean(authorId, 30);
    return [...submissions.values()]
      .filter(s => s.authorId === uid)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .map(s => publicSubmission(s, { viewerId: uid }));
  }

  // คิวตรวจสำหรับทีมงาน เรียงงานรอเกิน เวลาที่ตั้งไว้ ขึ้นก่อน
  function listQueue({ limit = 100 } = {}) {
    const nowMs = now();
    return [...submissions.values()]
      .filter(s => ['pending', 'pending_second_review'].includes(s.status))
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
      .slice(0, Math.max(1, Math.min(200, Math.floor(limit) || 100)))
      .map(s => ({
        ...publicSubmission(s, { isModerator: true }),
        waitingHours: Math.floor((nowMs - Date.parse(s.createdAt)) / 3_600_000),
        overdue: nowMs - Date.parse(s.createdAt) > SUBMISSION_SLA_HOURS * 3_600_000
      }));
  }

  function stats() {
    const all = [...submissions.values()];
    const byStatus = {};
    for (const s of all) byStatus[s.status] = (byStatus[s.status] || 0) + 1;
    const queue = listQueue({ limit: 200 });
    return {
      total: all.length,
      byStatus,
      queueCount: queue.length,
      overdueCount: queue.filter(q => q.overdue).length,
      slaHours: SUBMISSION_SLA_HOURS,
      dailyLimitPerAuthor: SUBMISSION_DAILY_LIMIT
    };
  }

  function exportState() {
    return JSON.parse(JSON.stringify({ submissions: [...submissions.values()] }));
  }

  function importState(raw) {
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    submissions.clear();
    for (const s of Array.isArray(data?.submissions) ? data.submissions : []) {
      if (s?.id) submissions.set(s.id, s);
    }
    return { ok: true, submissions: submissions.size };
  }

  return { submit, moderate, resubmit, appeal, getSubmission, listPublic, listMine, listQueue, stats, exportState, importState };
}

// ===========================================================================
// 3) ยอดค้างจ่าย ไทยแบบค้างจ่าย/อนุมัติ (ไม่โอนเงินจริงในระบบ)
// ===========================================================================
// วงจร: เครดิตรายได้ (พักยอดตาม holdDays) -> ครีเอเตอร์ขอเบิก (จองยอด FIFO)
// -> ทีมงานอนุมัติ (approved_pending_transfer = อนุมัติแล้ว รอโอนภายนอก)
// -> ทีมงานยืนยันว่าโอนภายนอกระบบแล้วด้วยมือ (paid_manual_confirmed)
// ระบบไม่เก็บเลขบัญชี/เบอร์พร้อมเพย์ดิบ เก็บเฉพาะป้ายปิดบัง และปฏิเสธข้อความ
// ที่มีตัวเลขต่อเนื่องยาวผิดปกติ เพื่อกันเผลอวางข้อมูลการเงินจริงลงระบบ
// การดึงยอดคืน (คืนเงิน/ยกเลิกออเดอร์) หักจากยอดพร้อมใช้ -> ยอดพัก -> ยอดที่จองไว้
// -> ส่วนที่จ่ายไปแล้วกลายเป็นหนี้หักจากรายได้รอบถัดไป

export const PAYOUT_METHODS = Object.freeze([
  { id: 'wallet_credit', labelTh: 'เครดิตกระเป๋าเว็บ' },
  { id: 'promptpay_manual', labelTh: 'พร้อมเพย์ (โอนภายนอกด้วยมือ)' },
  { id: 'bank_manual', labelTh: 'โอนธนาคาร (โอนภายนอกด้วยมือ)' }
]);

export const PAYOUT_SOURCES = Object.freeze(['affiliate', 'template_sale', 'creator_reward', 'manual_adjustment']);

export const DEFAULT_PAYOUT_CONFIG = Object.freeze({
  minRequestThb: 100,
  maxPerRequestThb: 5_000,
  maxPerMonthThb: 20_000,
  holdDays: 7
});

export function sanitizePayoutConfig(input = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const d = DEFAULT_PAYOUT_CONFIG;
  return {
    minRequestThb: clampNum(src.minRequestThb, d.minRequestThb, 1, 100_000),
    maxPerRequestThb: clampNum(src.maxPerRequestThb, d.maxPerRequestThb, 1, 1_000_000),
    maxPerMonthThb: clampNum(src.maxPerMonthThb, d.maxPerMonthThb, 1, 10_000_000),
    holdDays: Math.floor(clampNum(src.holdDays, d.holdDays, 0, 90))
  };
}

// ป้ายปิดบังต้องไม่มีตัวเลขต่อเนื่องตั้งแต่ 9 หลักขึ้นไป (เลขบัญชี/เบอร์เต็ม)
export function containsRawFinancialDigits(text) {
  const digitsOnlyRuns = String(text || '').replace(/[\s-]/g, '');
  return /\d{9,}/.test(digitsOnlyRuns);
}

export function createPayoutLedger({ now = Date.now, idGen, config: configInput = {} } = {}) {
  const config = sanitizePayoutConfig(configInput);
  let seq = 0;
  const nextId = idGen || ((prefix) => `${prefix}_${now().toString(36)}${(++seq).toString(36)}${randomBytes(3).toString('hex')}`);
  const fail = (code, reasonTh, extra = {}) => ({ ok: false, code, reasonTh, ...extra });

  const state = {
    payees: new Map(), // creatorId -> payee profile (ไม่มีข้อมูลการเงินดิบ)
    earnings: new Map(), // id -> earning
    payouts: new Map(), // id -> payout request
    debts: new Map(), // creatorId -> ยอดหนี้จาก clawback ที่ยังหักไม่หมด
    creditKeys: new Map(), // idempotencyKey -> earningId
    requestKeys: new Map(), // idempotencyKey -> payoutId
    clawbackKeys: new Set()
  };

  const isAvailable = (earning, nowMs) => Date.parse(earning.availableAt) <= nowMs;

  function creatorEarnings(creatorId) {
    return [...state.earnings.values()]
      .filter(e => e.creatorId === creatorId)
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  }

  // หักหนี้ การดึงยอดคืน จากยอดพร้อมใช้ที่มีอยู่ (เรียกตอนเครดิตรายได้/ขอเบิก)
  function applyDebtOffset(creatorId) {
    let debt = money(state.debts.get(creatorId) || 0);
    if (debt <= 0) return 0;
    const nowMs = now();
    let offset = 0;
    for (const earning of creatorEarnings(creatorId)) {
      if (debt <= 0) break;
      if (!isAvailable(earning, nowMs) || earning.remainingThb <= 0) continue;
      const take = money(Math.min(debt, earning.remainingThb));
      earning.remainingThb = money(earning.remainingThb - take);
      earning.clawedThb = money(earning.clawedThb + take);
      debt = money(debt - take);
      offset = money(offset + take);
    }
    if (debt > 0) state.debts.set(creatorId, debt);
    else state.debts.delete(creatorId);
    return offset;
  }

  function registerPayee({
    creatorId = '', method = 'wallet_credit', maskedLabel = '', displayName = '',
    consentPdpa = false, ageConfirmed18 = false, taxProfileStatus = 'not_provided'
  } = {}) {
    const uid = clean(creatorId, 30);
    if (!uid) return fail('creator_required', 'ต้องใส่ครีเอเตอร์');
    if (!PAYOUT_METHODS.some(m => m.id === method)) {
      return fail('invalid_method', `วิธีรับเงินต้องเป็น ${PAYOUT_METHODS.map(m => m.id).join('/')}`);
    }
    if (consentPdpa !== true) {
      return fail('pdpa_consent_required', 'ต้องยินยอมให้เก็บข้อมูลเพื่อการจ่ายเงินตาม PDPA ก่อน');
    }
    const label = clean(maskedLabel, 80);
    if (method !== 'wallet_credit' && !label) {
      return fail('masked_label_required', 'ระบุป้ายปิดบังปลายทาง เช่น "พร้อมเพย์ •••1234" (ห้ามใส่เลขเต็ม)');
    }
    if (containsRawFinancialDigits(label) || containsRawFinancialDigits(displayName)) {
      return fail('raw_financial_data_forbidden', 'ห้ามบันทึกเลขบัญชี/เบอร์พร้อมเพย์เต็มลงระบบ ใช้ป้ายปิดบังเท่านั้น');
    }
    if (!['not_provided', 'provided_manual_review', 'verified_manual'].includes(taxProfileStatus)) {
      return fail('invalid_tax_status', 'สถานะเอกสารภาษีไม่ถูกต้อง');
    }
    const payee = {
      creatorId: uid,
      method,
      maskedLabel: label || 'เครดิตกระเป๋าเว็บ',
      displayName: clean(displayName, 80),
      consentPdpa: true,
      ageConfirmed18: ageConfirmed18 === true,
      taxProfileStatus,
      // ยังไม่ยืนยันอายุ 18+ = พักการเบิกไว้ก่อน ให้ทีมงานตรวจเอกสารผู้ปกครองภายนอกระบบ
      payoutBlockedReason: ageConfirmed18 === true ? '' : 'age_not_confirmed_18',
      updatedAt: new Date(now()).toISOString()
    };
    state.payees.set(uid, payee);
    return { ok: true, payee: { ...payee } };
  }

  function getPayee(creatorId) {
    const payee = state.payees.get(clean(creatorId, 30));
    return payee ? { ...payee } : null;
  }

  // เครดิตรายได้เข้าบัญชีค้างจ่าย (ยังไม่ใช่เงินจริง) พักยอดตาม holdDays
  function creditEarnings({
    creatorId = '', amountThb = 0, source = 'affiliate', sourceRef = '',
    availableAt = '', idempotencyKey = ''
  } = {}) {
    const uid = clean(creatorId, 30);
    if (!uid) return fail('creator_required', 'ต้องใส่ครีเอเตอร์');
    const amount = money(amountThb);
    if (amount <= 0) return fail('invalid_amount', 'ยอดรายได้ต้องมากกว่า 0');
    if (!PAYOUT_SOURCES.includes(source)) {
      return fail('invalid_source', `แหล่งรายได้ต้องเป็น ${PAYOUT_SOURCES.join('/')}`);
    }
    const key = clean(idempotencyKey, 120);
    if (key && state.creditKeys.has(key)) {
      const existing = state.earnings.get(state.creditKeys.get(key));
      return { ok: true, duplicate: true, earning: existing ? { ...existing } : null };
    }
    const nowMs = now();
    const availableMs = availableAt ? Date.parse(availableAt) : nowMs + config.holdDays * DAY_MS;
    if (!Number.isFinite(availableMs)) return fail('invalid_available_at', 'วันที่ยอดพร้อมใช้ไม่ถูกต้อง');
    const earning = {
      id: nextId('earn'),
      creatorId: uid,
      source,
      sourceRef: clean(sourceRef, 120),
      amountThb: amount,
      remainingThb: amount,
      reservedThb: 0,
      paidThb: 0,
      clawedThb: 0,
      availableAt: new Date(availableMs).toISOString(),
      createdAt: new Date(nowMs).toISOString()
    };
    state.earnings.set(earning.id, earning);
    if (key) state.creditKeys.set(key, earning.id);
    const debtOffsetThb = applyDebtOffset(uid);
    return { ok: true, duplicate: false, earning: { ...earning }, debtOffsetThb };
  }

  function summary(creatorId) {
    const uid = clean(creatorId, 30);
    const nowMs = now();
    let pendingHoldThb = 0;
    let availableThb = 0;
    let reservedThb = 0;
    let paidManualThb = 0;
    let clawedBackThb = 0;
    for (const e of creatorEarnings(uid)) {
      if (e.remainingThb > 0) {
        if (isAvailable(e, nowMs)) availableThb = money(availableThb + e.remainingThb);
        else pendingHoldThb = money(pendingHoldThb + e.remainingThb);
      }
      reservedThb = money(reservedThb + e.reservedThb);
      paidManualThb = money(paidManualThb + e.paidThb);
      clawedBackThb = money(clawedBackThb + e.clawedThb);
    }
    const debtThb = money(state.debts.get(uid) || 0);
    const netAvailableThb = money(Math.max(0, availableThb - debtThb));
    const payee = getPayee(uid);
    return {
      creatorId: uid,
      pendingHoldThb,
      availableThb,
      debtThb,
      netAvailableThb,
      reservedThb,
      paidManualThb,
      clawedBackThb,
      minRequestThb: config.minRequestThb,
      maxPerRequestThb: config.maxPerRequestThb,
      maxPerMonthThb: config.maxPerMonthThb,
      holdDays: config.holdDays,
      canRequest: Boolean(payee && !payee.payoutBlockedReason && netAvailableThb >= config.minRequestThb),
      payoutBlockedReason: payee ? payee.payoutBlockedReason : 'payee_not_registered',
      transfersRealMoney: false,
      noteTh: 'ยอดนี้เป็นยอดค้างจ่าย โอนจริงทำข้างนอกหลังทีมงานอนุมัติ'
    };
  }

  function monthlyRequestedThb(creatorId, nowMs) {
    const monthKey = bangkokDayKey(nowMs).slice(0, 7);
    return [...state.payouts.values()]
      .filter(p => p.creatorId === creatorId
        && ['requested', 'under_review', 'approved_pending_transfer', 'paid_manual_confirmed'].includes(p.status)
        && bangkokDayKey(Date.parse(p.createdAt)).slice(0, 7) === monthKey)
      .reduce((sum, p) => money(sum + p.amountThb), 0);
  }

  // ขอเบิก: จองยอดพร้อมใช้แบบ FIFO ยังไม่มีการโอนเงินใด ๆ
  function requestPayout({ creatorId = '', amountThb = 0, idempotencyKey = '' } = {}) {
    const uid = clean(creatorId, 30);
    if (!uid) return fail('creator_required', 'ต้องใส่ครีเอเตอร์');
    const key = clean(idempotencyKey, 120);
    if (key && state.requestKeys.has(key)) {
      const existing = state.payouts.get(state.requestKeys.get(key));
      return { ok: true, duplicate: true, payout: existing ? publicPayout(existing) : null };
    }
    const payee = state.payees.get(uid);
    if (!payee) return fail('payee_not_registered', 'ลงทะเบียนปลายทางรับเงินก่อนขอเบิก');
    if (payee.payoutBlockedReason) {
      return fail('payout_blocked', 'การเบิกถูกพักไว้: ยังไม่ยืนยันอายุ 18 ปีขึ้นไป ให้ทีมงานตรวจเอกสารภายนอกระบบก่อน');
    }
    const amount = money(amountThb);
    if (amount < config.minRequestThb) return fail('below_min_request', `ขอเบิกขั้นต่ำ ฿${config.minRequestThb}`);
    if (amount > config.maxPerRequestThb) return fail('above_max_request', `ขอเบิกได้ครั้งละไม่เกิน ฿${config.maxPerRequestThb}`);
    const nowMs = now();
    if (money(monthlyRequestedThb(uid, nowMs) + amount) > config.maxPerMonthThb) {
      return fail('monthly_cap_exceeded', `เกินเพดานขอเบิกรายเดือน ฿${config.maxPerMonthThb}`);
    }
    applyDebtOffset(uid);
    const available = creatorEarnings(uid).filter(e => isAvailable(e, nowMs) && e.remainingThb > 0);
    const availableTotal = available.reduce((sum, e) => money(sum + e.remainingThb), 0);
    if (amount > availableTotal) {
      return fail('insufficient_available', 'ยอดที่พ้นช่วงพักและเบิกได้ไม่เพียงพอ (ยอดที่พักไว้กับยอดที่ต้องหักคืนยังเบิกไม่ได้)');
    }
    let left = amount;
    const allocations = [];
    for (const earning of available) {
      if (left <= 0) break;
      const take = money(Math.min(left, earning.remainingThb));
      earning.remainingThb = money(earning.remainingThb - take);
      earning.reservedThb = money(earning.reservedThb + take);
      allocations.push({ earningId: earning.id, amountThb: take });
      left = money(left - take);
    }
    const payout = {
      id: nextId('payout'),
      creatorId: uid,
      amountThb: amount,
      method: payee.method,
      maskedLabel: payee.maskedLabel,
      status: 'requested', // requested -> under_review -> approved_pending_transfer -> paid_manual_confirmed | rejected | cancelled
      allocations,
      review: null,
      paidManual: null,
      createdAt: new Date(nowMs).toISOString(),
      updatedAt: new Date(nowMs).toISOString()
    };
    state.payouts.set(payout.id, payout);
    if (key) state.requestKeys.set(key, payout.id);
    return { ok: true, duplicate: false, payout: publicPayout(payout) };
  }

  function publicPayout(payout) {
    if (!payout) return null;
    return {
      id: payout.id,
      creatorId: payout.creatorId,
      amountThb: payout.amountThb,
      method: payout.method,
      maskedLabel: payout.maskedLabel,
      status: payout.status,
      review: payout.review,
      paidManual: payout.paidManual,
      createdAt: payout.createdAt,
      updatedAt: payout.updatedAt,
      transfersRealMoney: false
    };
  }

  function releaseReservation(payout) {
    for (const alloc of payout.allocations) {
      const earning = state.earnings.get(alloc.earningId);
      if (!earning) continue;
      earning.reservedThb = money(Math.max(0, earning.reservedThb - alloc.amountThb));
      earning.remainingThb = money(earning.remainingThb + alloc.amountThb);
    }
    payout.allocations = [];
  }

  // ทีมงานตรวจคำขอเบิก: approve = อนุมัติยอดค้างจ่าย รอโอนภายนอก (ยังไม่โอน)
  function reviewPayout(id, { reviewerId = '', decision = '', reason = '' } = {}) {
    const payout = state.payouts.get(clean(id, 80));
    if (!payout) return fail('not_found', 'ไม่พบคำขอเบิกนี้');
    const reviewer = clean(reviewerId, 30);
    if (!reviewer) return fail('reviewer_required', 'ต้องใส่ผู้ตรวจคำขอเบิก');
    if (reviewer === payout.creatorId) return fail('self_review_forbidden', 'อนุมัติคำขอเบิกของตัวเองไม่ได้');
    if (!['approve', 'reject', 'start_review'].includes(decision)) {
      return fail('invalid_decision', 'decision ต้องเป็น approve, reject หรือ start_review');
    }
    if (!['requested', 'under_review'].includes(payout.status)) {
      return fail('not_reviewable', payout.status === 'approved_pending_transfer'
        ? (decision === 'approve' ? 'อนุมัติคำขอเบิกไปแล้ว รอโอน กดซ้ำไม่ได้' : 'อนุมัติคำขอเบิกไปแล้ว รอโอน ตัดสินซ้ำไม่ได้')
        : payout.status === 'paid_manual_confirmed'
          ? 'อนุมัติและโอนคำขอเบิกนี้ไปแล้ว ตัดสินซ้ำไม่ได้'
          : payout.status === 'rejected'
            ? (decision === 'reject' ? 'ปฏิเสธคำขอเบิกไปแล้ว กดซ้ำไม่ได้' : 'ปฏิเสธคำขอเบิกไปแล้ว ตัดสินซ้ำไม่ได้')
            : payout.status === 'cancelled'
              ? 'ยกเลิกคำขอเบิกนี้ไปแล้ว ตัดสินไม่ได้'
              : 'คำขอเบิกนี้ตรวจต่อไม่ได้แล้ว');
    }
    if (decision === 'reject' && !clean(reason, 300)) {
      return fail('reason_required', 'ปฏิเสธคำขอเบิกต้องบอกเหตุผล');
    }
    if (decision === 'start_review') payout.status = 'under_review';
    if (decision === 'approve') payout.status = 'approved_pending_transfer';
    if (decision === 'reject') {
      releaseReservation(payout);
      payout.status = 'rejected';
    }
    payout.review = { reviewerId: reviewer, decision, reason: clean(reason, 300), at: new Date(now()).toISOString() };
    payout.updatedAt = new Date(now()).toISOString();
    return { ok: true, payout: publicPayout(payout) };
  }

  // ยืนยันว่าโอนภายนอกระบบแล้วด้วยมือ — ไม่ใช่การโอนเงินผ่านระบบนี้
  function markPaidManual(id, { reviewerId = '', externalRefMasked = '', attestedTransferredOutsideSystem = false } = {}) {
    const payout = state.payouts.get(clean(id, 80));
    if (!payout) return fail('not_found', 'ไม่พบคำขอเบิกนี้');
    const reviewer = clean(reviewerId, 30);
    if (!reviewer) return fail('reviewer_required', 'ต้องใส่ผู้ยืนยันการโอน');
    if (reviewer === payout.creatorId) return fail('self_review_forbidden', 'ยืนยันการโอนให้ตัวเองไม่ได้');
    if (payout.status !== 'approved_pending_transfer') {
      return fail('not_approved', 'ต้องอนุมัติคำขอเบิกก่อนยืนยันการโอนภายนอก');
    }
    if (attestedTransferredOutsideSystem !== true) {
      return fail('attestation_required', 'ต้องยืนยันว่าโอนเงินภายนอกระบบแล้วจริง');
    }
    const ref = clean(externalRefMasked, 80);
    if (containsRawFinancialDigits(ref)) {
      return fail('raw_financial_data_forbidden', 'เลขอ้างอิงการโอนต้องปิดบัง ห้ามใส่เลขบัญชี/เบอร์เต็ม');
    }
    for (const alloc of payout.allocations) {
      const earning = state.earnings.get(alloc.earningId);
      if (!earning) continue;
      earning.reservedThb = money(Math.max(0, earning.reservedThb - alloc.amountThb));
      earning.paidThb = money(earning.paidThb + alloc.amountThb);
    }
    payout.status = 'paid_manual_confirmed';
    payout.paidManual = { reviewerId: reviewer, externalRefMasked: ref, at: new Date(now()).toISOString() };
    payout.updatedAt = new Date(now()).toISOString();
    return { ok: true, payout: publicPayout(payout) };
  }

  function cancelPayout(id, { creatorId = '' } = {}) {
    const payout = state.payouts.get(clean(id, 80));
    if (!payout) return fail('not_found', 'ไม่พบคำขอเบิกนี้');
    if (clean(creatorId, 30) !== payout.creatorId) return fail('not_owner', 'เฉพาะเจ้าของคำขอเบิกเท่านั้นที่ยกเลิกได้');
    if (!['requested', 'under_review'].includes(payout.status)) {
      return fail('not_cancellable', 'คำขอที่อนุมัติแล้วหรือจบแล้ว ยกเลิกเองไม่ได้ ติดต่อทีมงาน');
    }
    releaseReservation(payout);
    payout.status = 'cancelled';
    payout.updatedAt = new Date(now()).toISOString();
    return { ok: true, payout: publicPayout(payout) };
  }

  // ดึงยอดคืนเมื่อออเดอร์ถูกคืนเงิน/ยกเลิก — ลำดับหัก: พร้อมใช้ -> พักอยู่ ->
  // จองไว้ในคำขอเบิก (ลดยอดคำขอและถอยกลับไปตรวจใหม่) -> จ่ายแล้วเป็นหนี้
  function clawback({ creatorId = '', amountThb = 0, sourceRef = '', reason = '', idempotencyKey = '' } = {}) {
    const uid = clean(creatorId, 30);
    if (!uid) return fail('creator_required', 'ต้องใส่ครีเอเตอร์');
    let left = money(amountThb);
    if (left <= 0) return fail('invalid_amount', 'ยอดที่ดึงคืนต้องมากกว่า 0');
    const key = clean(idempotencyKey, 160);
    if (key && state.clawbackKeys.has(key)) {
      return { ok: true, duplicate: true, clawedThb: 0, toDebtThb: 0, affectedPayoutIds: [] };
    }
    if (key) state.clawbackKeys.add(key);
    const nowMs = now();
    const breakdown = { fromAvailableThb: 0, fromPendingThb: 0, fromReservedThb: 0, toDebtThb: 0 };
    const affectedPayoutIds = [];

    const takeFromRemaining = (onlyAvailable) => {
      for (const earning of creatorEarnings(uid)) {
        if (left <= 0) break;
        if (earning.remainingThb <= 0) continue;
        if (isAvailable(earning, nowMs) !== onlyAvailable) continue;
        const take = money(Math.min(left, earning.remainingThb));
        earning.remainingThb = money(earning.remainingThb - take);
        earning.clawedThb = money(earning.clawedThb + take);
        left = money(left - take);
        if (onlyAvailable) breakdown.fromAvailableThb = money(breakdown.fromAvailableThb + take);
        else breakdown.fromPendingThb = money(breakdown.fromPendingThb + take);
      }
    };
    takeFromRemaining(true);
    takeFromRemaining(false);

    if (left > 0) {
      const openPayouts = [...state.payouts.values()]
        .filter(p => p.creatorId === uid && ['requested', 'under_review', 'approved_pending_transfer'].includes(p.status))
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
      for (const payout of openPayouts) {
        if (left <= 0) break;
        for (const alloc of payout.allocations) {
          if (left <= 0) break;
          if (alloc.amountThb <= 0) continue;
          const take = money(Math.min(left, alloc.amountThb));
          alloc.amountThb = money(alloc.amountThb - take);
          payout.amountThb = money(payout.amountThb - take);
          const earning = state.earnings.get(alloc.earningId);
          if (earning) {
            earning.reservedThb = money(Math.max(0, earning.reservedThb - take));
            earning.clawedThb = money(earning.clawedThb + take);
          }
          left = money(left - take);
          breakdown.fromReservedThb = money(breakdown.fromReservedThb + take);
        }
        payout.allocations = payout.allocations.filter(a => a.amountThb > 0);
        if (breakdown.fromReservedThb > 0 && !affectedPayoutIds.includes(payout.id)) {
          affectedPayoutIds.push(payout.id);
          // ยอดคำขอเปลี่ยนหลังอนุมัติ ต้องถอยกลับไปตรวจใหม่เสมอ
          if (payout.amountThb <= 0) {
            payout.status = 'cancelled';
            payout.review = { reviewerId: 'system', decision: 'clawback_cancelled', reason: clean(reason, 300), at: new Date(nowMs).toISOString() };
          } else if (payout.status === 'approved_pending_transfer') {
            payout.status = 'under_review';
          }
          payout.updatedAt = new Date(nowMs).toISOString();
        }
      }
    }

    if (left > 0) {
      breakdown.toDebtThb = left;
      state.debts.set(uid, money((state.debts.get(uid) || 0) + left));
      left = 0;
    }
    return {
      ok: true,
      duplicate: false,
      sourceRef: clean(sourceRef, 120),
      reason: clean(reason, 300),
      clawedThb: money(breakdown.fromAvailableThb + breakdown.fromPendingThb + breakdown.fromReservedThb),
      ...breakdown,
      affectedPayoutIds,
      summary: summary(uid)
    };
  }

  function listPayouts({ creatorId = '', status = '', limit = 100 } = {}) {
    return [...state.payouts.values()]
      .filter(p => !creatorId || p.creatorId === clean(creatorId, 30))
      .filter(p => !status || p.status === status)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, Math.max(1, Math.min(200, Math.floor(limit) || 100)))
      .map(publicPayout);
  }

  function exportState() {
    return JSON.parse(JSON.stringify({
      payees: [...state.payees.values()],
      earnings: [...state.earnings.values()],
      payouts: [...state.payouts.values()],
      debts: [...state.debts.entries()],
      creditKeys: [...state.creditKeys.entries()],
      requestKeys: [...state.requestKeys.entries()],
      clawbackKeys: [...state.clawbackKeys]
    }));
  }

  function importState(raw) {
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    state.payees.clear(); state.earnings.clear(); state.payouts.clear();
    state.debts.clear(); state.creditKeys.clear(); state.requestKeys.clear(); state.clawbackKeys.clear();
    for (const p of Array.isArray(data?.payees) ? data.payees : []) if (p?.creatorId) state.payees.set(p.creatorId, p);
    for (const e of Array.isArray(data?.earnings) ? data.earnings : []) if (e?.id) state.earnings.set(e.id, e);
    for (const p of Array.isArray(data?.payouts) ? data.payouts : []) if (p?.id) state.payouts.set(p.id, p);
    for (const [k, v] of Array.isArray(data?.debts) ? data.debts : []) state.debts.set(String(k), money(v));
    for (const [k, v] of Array.isArray(data?.creditKeys) ? data.creditKeys : []) state.creditKeys.set(String(k), String(v));
    for (const [k, v] of Array.isArray(data?.requestKeys) ? data.requestKeys : []) state.requestKeys.set(String(k), String(v));
    for (const k of Array.isArray(data?.clawbackKeys) ? data.clawbackKeys : []) state.clawbackKeys.add(String(k));
    return { ok: true, payees: state.payees.size, earnings: state.earnings.size, payouts: state.payouts.size };
  }

  return {
    config: { ...config },
    registerPayee, getPayee, creditEarnings, summary,
    requestPayout, reviewPayout, markPaidManual, cancelPayout,
    clawback, listPayouts, exportState, importState
  };
}

// ===========================================================================
// 4) Affiliate ขั้นสูง (ต่อยอด lib/affiliate.js + พื้นอัตราตามแพ็ก plans.js)
// ===========================================================================
// กฎเดิมยังคุมครบ: กันซื้อตัวเอง วงจรแนะนำ เพดานต่อออเดอร์/วัน/เดือน/ผู้ซื้อ
// ชั้นนี้เพิ่ม: อัตรา = max(อัตราตั้งต้น, tier ตัวแทน, พื้นตามแพ็กสมาชิก)
// เพดานต่อผู้ซื้อตลอดชีพและเพดานแคมเปญ พักจ่ายเมื่อสัญญาณทุจริตสูง
// และแผน การดึงยอดคืน ตามสัดส่วนยอดคืนเงิน (ใช้กับ ยอดค้างจ่าย สมุดบัญชี ข้างบนได้)

export const DEFAULT_ADVANCED_AFFILIATE_CONFIG = Object.freeze({
  maxPerBuyerLifetimeThb: 1_000,
  maxPerCampaignThb: 0 // 0 = ไม่ตั้งเพดานแคมเปญ
});

export function evaluateAdvancedAffiliate({
  order = {}, configInput = {}, context = {}, planId = 'free', stats = {}, signals = {}
} = {}) {
  const baseConfig = sanitizeAffiliateConfig(configInput);
  const tier = affiliateTierForStats(stats);
  const plan = getPlan(planId);
  const planFloorPercent = plan?.entitlements?.affiliateRatePercent || 0;
  const ratePercent = Math.min(30, Math.max(baseConfig.ratePercent, tier.ratePercent, planFloorPercent));

  const result = evaluateAffiliateCommission(
    order,
    { ...baseConfig, ratePercent },
    context
  );
  const enriched = {
    ...result,
    ratePercent,
    tierId: tier.id,
    planId: plan?.id || 'free',
    planFloorPercent,
    previewOnly: true,
    noteTh: 'อันนี้ประเมินค่าคอมฯ อย่างเดียว เครดิตยอดจริงต้องทำฝั่งเซิร์ฟเวอร์จากออเดอร์ที่จ่ายแล้ว'
  };
  if (!result.eligible) return enriched;

  // สัญญาณทุจริต: ระดับ block ตัดสิทธิ์ / hold พักยอดไว้ตรวจมือก่อนเครดิต
  const fraud = assessAffiliateFraudSignals({
    referrerId: context.referrerId || order.referrerDiscordId || '',
    buyerId: context.buyerId || order.discordUserId || '',
    ...signals
  });
  enriched.fraud = fraud;
  if (fraud.action === 'block') {
    return {
      ...enriched, eligible: false, code: 'fraud_block',
      reasonTh: 'สัญญาณทุจริตสูงมาก ไม่จ่ายค่าคอมมิชชันรายการนี้',
      heldCommissionThb: 0, commissionThb: 0
    };
  }
  if (fraud.action === 'hold_for_review') {
    return {
      ...enriched, eligible: false, code: 'fraud_hold', holdForReview: true,
      reasonTh: 'พักค่าคอมมิชชันไว้ให้ทีมงานตรวจก่อนเครดิตยอด',
      heldCommissionThb: result.commissionThb, commissionThb: 0
    };
  }

  // เพดานเสริมชั้นขั้นสูง
  const advanced = {
    maxPerBuyerLifetimeThb: clampNum(
      configInput.maxPerBuyerLifetimeThb, DEFAULT_ADVANCED_AFFILIATE_CONFIG.maxPerBuyerLifetimeThb, 1, 1_000_000),
    maxPerCampaignThb: clampNum(
      configInput.maxPerCampaignThb, DEFAULT_ADVANCED_AFFILIATE_CONFIG.maxPerCampaignThb, 0, 10_000_000)
  };
  let commissionThb = result.commissionThb;
  const cappedBy = [...(result.cappedBy || [])];
  const extraCaps = [
    ['buyer_lifetime_cap',
      advanced.maxPerBuyerLifetimeThb - money(Math.max(0, Number(context.earnedFromBuyerLifetimeThb) || 0))],
    ...(advanced.maxPerCampaignThb > 0
      ? [['campaign_cap', advanced.maxPerCampaignThb - money(Math.max(0, Number(context.earnedFromCampaignThb) || 0))]]
      : [])
  ];
  for (const [capCode, remainingRaw] of extraCaps) {
    const remaining = money(remainingRaw);
    if (remaining <= 0) {
      return {
        ...enriched, eligible: false, code: capCode,
        reasonTh: 'ถึงเพดานค่าคอมฯ ชั้นพิเศษแล้ว (ต่อผู้ซื้อตลอดชีพ/แคมเปญ)',
        commissionThb: 0, cappedBy: [...cappedBy, capCode]
      };
    }
    if (commissionThb > remaining) {
      commissionThb = remaining;
      cappedBy.push(capCode);
    }
  }
  return {
    ...enriched,
    commissionThb,
    cappedBy,
    reasonTh: cappedBy.length ? 'จ่ายค่าคอมมิชชันแบบติดเพดาน' : result.reasonTh,
    payoutType: AFFILIATE_PAYOUT_TYPE
  };
}

/**
 * แผน การดึงยอดคืน ค่าคอมมิชชันเมื่อออเดอร์ถูกคืนเงิน (pure — ยังไม่หักยอดจริง)
 * entries: [{ id, orderRef, creatorId|referrerId, commissionThb, status, alreadyClawedThb }]
 * คืนเงินบางส่วน = ดึงคืนตามสัดส่วน ไม่เกินค่าคอมฯ ที่เหลืออยู่ของรายการนั้น
 * action: reduce_pending | reduce_available | create_debt (ถอน/จ่ายไปแล้ว)
 */
export function planAffiliateClawback({
  entries = [], orderRef = '', refundAmountThb = 0, paidAmountThb = 0, refundRef = ''
} = {}) {
  const ref = clean(orderRef, 120);
  const refund = money(Math.max(0, Number(refundAmountThb) || 0));
  const paid = money(Math.max(0, Number(paidAmountThb) || 0));
  const ratio = paid > 0 ? Math.min(1, refund / paid) : (refund > 0 ? 1 : 0);
  const items = [];
  let totalThb = 0;
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (!ref || clean(entry?.orderRef, 120) !== ref) continue;
    const commission = money(Math.max(0, Number(entry?.commissionThb) || 0));
    const already = money(Math.max(0, Number(entry?.alreadyClawedThb) || 0));
    const amountThb = money(Math.min(Math.max(0, commission - already), commission * ratio));
    if (amountThb <= 0) continue;
    const status = clean(entry?.status, 30).toLowerCase() || 'pending';
    const action = status === 'withdrawn' || status === 'paid_manual_confirmed'
      ? 'create_debt'
      : status === 'available' ? 'reduce_available' : 'reduce_pending';
    items.push({
      entryId: clean(entry?.id, 80),
      orderRef: ref,
      creatorId: clean(entry?.creatorId || entry?.referrerId, 30),
      amountThb,
      action,
      // คีย์กันหักซ้ำเมื่อเรียกแผนเดิมซ้ำ (refundRef เดียวกัน = เหตุการณ์เดียวกัน)
      idempotencyKey: `clawback:${ref}:${clean(entry?.id, 80) || 'entry'}:${clean(refundRef, 80) || 'refund'}`
    });
    totalThb = money(totalThb + amountThb);
  }
  return { orderRef: ref, refundRatio: Math.round(ratio * 10_000) / 10_000, items, totalThb };
}

/** นำแผน การดึงยอดคืน ไปหักใน ยอดค้างจ่าย สมุดบัญชี จริง (ทำซ้ำได้ไม่ซ้ำซ้อน ตามคีย์ในแผน) */
export function applyAffiliateClawbackPlan(ledger, plan, { reason = 'ออเดอร์ถูกคืนเงิน' } = {}) {
  if (!ledger || typeof ledger.clawback !== 'function') {
    return { ok: false, code: 'ledger_required', reasonTh: 'ต้องมีสมุดยอดค้างจ่ายก่อนถึงจะหักคืนได้' };
  }
  const results = (plan?.items || []).map(item => ({
    entryId: item.entryId,
    ...ledger.clawback({
      creatorId: item.creatorId,
      amountThb: item.amountThb,
      sourceRef: item.orderRef,
      reason,
      idempotencyKey: item.idempotencyKey
    })
  }));
  return { ok: true, results, totalThb: plan?.totalThb || 0 };
}

export function buildAffiliateDisclosureTh({ sellerName = 'ร้านของเรา' } = {}) {
  return `หมายเหตุ: ลิงก์นี้เป็นลิงก์ตัวแทนของ ${clean(sellerName, 80) || 'ร้านของเรา'} ` +
    'หากซื้อผ่านลิงก์นี้ ผู้แนะนำอาจได้ค่าคอมมิชชันเป็นเครดิตกระเป๋าเว็บ ' +
    'ราคาและเงื่อนไขของผู้ซื้อไม่เปลี่ยน อ่านรายละเอียดสินค้ากับเงื่อนไขคืนเงินก่อนสั่งซื้อหน่อยนะ';
}

const AFFILIATE_COPY_RULES = [
  {
    code: 'guaranteed_income_claim',
    re: /(การันตีรายได้|รวยแน่นอน|รายได้แน่นอน|กำไรชัวร์|ไม่ต้องทำงานก็ได้เงิน)/i,
    labelTh: 'ห้ามอ้างรายได้การันตีหรือรวยแน่นอน'
  },
  {
    code: 'fake_official_claim',
    re: /(ช่องทางทางการของศิลปิน|official\s*(ของ)?(ศิลปิน|ค่าย)|ตัวแทนทางการของค่าย|ได้รับอนุญาตจากค่ายแล้ว)/i,
    labelTh: 'ห้ามอ้างว่าเป็นช่องทางทางการของศิลปิน/ค่าย ถ้าไม่ได้รับอนุญาตจริง'
  },
  {
    code: 'misleading_discount_claim',
    re: /(ลด\s*100\s*%|ฟรีทุกอย่าง|แจกฟรีไม่มีเงื่อนไข|ถูกที่สุดในประเทศ)/i,
    labelTh: 'หลีกเลี่ยงคำอ้างส่วนลด/ของฟรีที่เกินจริงหรือพิสูจน์ไม่ได้'
  },
  {
    code: 'pressure_claim',
    re: /(เหลือชิ้นสุดท้ายจริง ๆ|หมดเขตใน\s*\d+\s*นาทีเท่านั้น|ไม่ซื้อตอนนี้เสียใจแน่)/i,
    labelTh: 'หลีกเลี่ยงการเร่งกดดันซื้อด้วยข้อมูลที่ไม่จริง'
  }
];

/** ตรวจข้อความโปรโมตของตัวแทนก่อนเผยแพร่ คืน flags (ว่าง = ผ่าน) */
export function validateAffiliateCopy(text = '') {
  const body = clean(text, 4000);
  const flags = [];
  for (const rule of AFFILIATE_COPY_RULES) {
    if (rule.re.test(body)) flags.push({ code: rule.code, labelTh: rule.labelTh });
  }
  const violations = validateWorkContent({ title: body, license: 'own' });
  if (violations.includes('kpop_forbidden')) {
    flags.push({ code: 'kpop_forbidden', labelTh: 'ชุมชนนี้ไม่โปรโมตสินค้าสาย K-pop (T-pop / GL / BL ไทยได้)' });
  }
  const hasLink = /(https?:\/\/|[?&]ref=)/i.test(body);
  const hasDisclosure = /(ลิงก์ตัวแทน|ค่าคอมมิชชัน|affiliate|ได้รับการสนับสนุน|โฆษณา)/i.test(body);
  if (hasLink && !hasDisclosure) {
    flags.push({ code: 'missing_disclosure', labelTh: 'ใส่ข้อความเปิดเผยว่าเป็นลิงก์ตัวแทนก่อนเผยแพร่' });
  }
  return { ok: flags.length === 0, flags };
}

// ===========================================================================
// 5) Giveaway Compliance Kit — ตรวจเงื่อนไขก่อนเปิดแคมเปญ
// ===========================================================================

export const GIVEAWAY_COMPLIANCE_CHECKLIST = Object.freeze([
  {
    id: 'age', labelTh: 'อายุผู้เข้าร่วม',
    itemsTh: ['กำหนดอายุขั้นต่ำให้ชัด', 'รางวัลเงินสด/มูลค่าสูงควรจำกัด 18 ปีขึ้นไปหรือมีผู้ปกครองยินยอม', 'ไม่กำหนดกลุ่มเป้าหมายเป็นผู้เยาว์สำหรับรางวัลที่เสี่ยง']
  },
  {
    id: 'region', labelTh: 'พื้นที่ที่เข้าร่วมได้',
    itemsTh: ['ระบุประเทศ/พื้นที่ที่เข้าร่วมได้', 'ถ้าเปิดนอกประเทศไทย ตรวจกฎหมายพื้นที่นั้นแยกต่างหาก', 'ระบุวิธีส่งของรางวัลตามพื้นที่']
  },
  {
    id: 'prize', labelTh: 'รางวัล',
    itemsTh: ['ระบุรางวัลและมูลค่าโดยประมาณ', 'รางวัลต้องไม่ผิดกฎหมาย/กฎของที่จัดกิจกรรม (บัญชี โทเคน การพนัน แอลกอฮอล์ ฯลฯ)', 'เตรียมหลักฐานรางวัลและงบภาษี/ค่าธรรมเนียมที่อาจเกิด']
  },
  {
    id: 'random', labelTh: 'วิธีสุ่ม/ตัดสิน',
    itemsTh: ['ใช้วิธีสุ่มที่ตรวจซ้ำได้ (เช่น seed ที่ประกาศหลังจับ)', 'ไม่บังคับชวนเพื่อน/บูสต์เซิร์ฟเพื่อเข้าร่วม', 'ถ้าต้องซื้อถึงมีสิทธิ์ลุ้น ต้องตรวจเรื่องใบอนุญาตชิงโชคก่อนเปิด']
  },
  {
    id: 'documents', labelTh: 'เอกสารและเงื่อนไข',
    itemsTh: ['มีเงื่อนไขกิจกรรมฉบับเต็มก่อนเปิดรับ', 'ระบุผู้จัดและช่องทางติดต่อ', 'กำหนดวันประกาศผลและระยะเวลารับรางวัล']
  },
  {
    id: 'pdpa', labelTh: 'ข้อมูลส่วนบุคคล (PDPA)',
    itemsTh: ['เก็บข้อมูลเท่าที่จำเป็นพร้อมคำยินยอมและวัตถุประสงค์', 'กำหนดระยะเวลาเก็บและลบข้อมูลหลังจบกิจกรรม', 'ไม่เก็บเอกสารอ่อนไหวเกินจำเป็นในช่องทางสาธารณะ']
  }
]);

const BLOCKED_PRIZE_RE = /(nitro|บัญชี|โทเคน|token|พนัน|บาคาร่า|สล็อต|แอลกอฮอล์|เหล้า|เบียร์|บุหรี่|พอต|ยาเสพติด|อาวุธ)/i;

/**
 * ตรวจแคมเปญแจกรางวัลก่อนเปิด คืน checks แยก block/warn/info
 * canLaunch = ไม่มี block (แต่ยังต้องตรวจทานเอง ไม่ใช่คำรับรองทางกฎหมาย)
 */
export function evaluateGiveawayCompliance(input = {}, { nowMs = Date.now() } = {}) {
  const checks = [];
  const add = (code, severity, labelTh, fixTh) => checks.push({ code, severity, labelTh, fixTh });

  const title = clean(input.title, 160);
  const prize = input.prize || {};
  const prizeLabel = clean(prize.label, 200);
  const prizeValueThb = money(Math.max(0, Number(prize.valueThb) || 0));
  const isCashPrize = prize.isCash === true || clean(prize.type, 30).toLowerCase() === 'cash';
  const isRandomDraw = input.isRandomDraw !== false;
  const purchaseRequired = input.purchaseRequired === true;
  const minAge = Number(input.minAge);
  const regions = (Array.isArray(input.regions) ? input.regions : []).map(r => clean(r, 40)).filter(Boolean);
  const entryMethod = clean(input.entryMethod, 60).toLowerCase();
  const randomMethod = clean(input.randomMethod, 60).toLowerCase();
  const startsMs = input.startsAt ? Date.parse(input.startsAt) : NaN;
  const endsMs = input.endsAt ? Date.parse(input.endsAt) : NaN;
  const announceMs = input.announceResultsAt ? Date.parse(input.announceResultsAt) : NaN;
  const claimWindowDays = Number(input.claimWindowDays);
  const organizer = input.organizer || {};
  const pdpa = input.pdpa || {};
  const documents = input.documents || {};

  if (!title) add('title_missing', 'block', 'ยังไม่มีชื่อกิจกรรม', 'ตั้งชื่อกิจกรรมให้ชัดก่อนเปิด');
  if (!prizeLabel) add('prize_label_missing', 'block', 'ยังไม่ระบุรางวัล', 'ระบุชื่อรางวัลและจำนวนรางวัล');
  if (BLOCKED_PRIZE_RE.test(prizeLabel)) {
    add('prize_blocked_category', 'block', 'รางวัลอยู่ในหมวดที่ห้ามแจก (บัญชี/โทเคน/พนัน/แอลกอฮอล์ ฯลฯ)', 'เปลี่ยนรางวัลเป็นสินค้า/เครดิต/ของที่ระลึกที่ถูกกฎ');
  }
  const contentViolations = validateWorkContent({ title: `${title} ${prizeLabel}`, license: 'own' });
  if (contentViolations.includes('kpop_forbidden')) {
    add('kpop_forbidden', 'block', 'แคมเปญสาย K-pop ไม่อยู่ในขอบเขตชุมชนนี้', 'ใช้ธีม T-pop / GL / BL ไทยต้นฉบับแทน');
  }
  if (prizeValueThb <= 0) {
    add('prize_value_missing', 'warn', 'ยังไม่ระบุมูลค่ารางวัลโดยประมาณ', 'ระบุมูลค่าเพื่อประเมินเอกสาร/ภาษีและความเสี่ยง');
  }
  if (isCashPrize) {
    add('cash_prize_review', 'warn', 'รางวัลเป็นเงินสด ต้องตรวจทานเรื่องภาษีและการจ่ายเงินแยกต่างหาก',
      'เตรียมเอกสารผู้รับรางวัลและปรึกษาผู้เชี่ยวชาญด้านภาษีก่อนเปิด');
  }
  if (prizeValueThb >= 10_000 && documents.prizeProof !== true) {
    add('prize_proof_missing', 'warn', 'รางวัลมูลค่าสูงแต่ยังไม่มีหลักฐานรางวัล/งบประมาณ', 'เตรียมหลักฐานการจัดซื้อรางวัลหรือยอดงบที่อนุมัติแล้ว');
  }

  // อายุ
  if (!Number.isFinite(minAge) || minAge <= 0) {
    add('min_age_missing', 'warn', 'ยังไม่กำหนดอายุขั้นต่ำของผู้เข้าร่วม', 'กำหนดอายุขั้นต่ำในเงื่อนไข เช่น 13 ปีขึ้นไปตามกฎ Discord');
  } else if (minAge < 13) {
    add('min_age_below_platform', 'block', 'อายุขั้นต่ำต่ำกว่า 13 ปี ขัดกฎ Discord', 'ตั้งอายุขั้นต่ำอย่างน้อย 13 ปี');
  }
  if ((isCashPrize || prizeValueThb >= 1_000) && Number.isFinite(minAge) && minAge < 18) {
    add('minor_high_value_prize', 'warn', 'รางวัลเงินสด/มูลค่าสูงแต่เปิดให้ผู้เยาว์เข้าร่วม',
      'จำกัด 18 ปีขึ้นไป หรือกำหนดให้ผู้ปกครองยินยอมและรับรางวัลแทน');
  }
  if (input.targetsMinors === true && (isCashPrize || isRandomDraw)) {
    add('targets_minors_risky', 'block', 'กำหนดกลุ่มเป้าหมายเป็นผู้เยาว์สำหรับรางวัลเงินสด/การสุ่ม',
      'เปลี่ยนกลุ่มเป้าหมายเป็นผู้ใหญ่ หรือเปลี่ยนเป็นกิจกรรมทักษะรางวัลมูลค่าต่ำที่เข้ากับวัย');
  }

  // พื้นที่
  if (!regions.length) {
    add('region_missing', 'warn', 'ยังไม่ระบุพื้นที่ที่เข้าร่วมได้', 'ระบุพื้นที่ เช่น "ประเทศไทยเท่านั้น" และวิธีส่งของรางวัล');
  } else if (regions.some(r => !/^(th|thai|thailand|ประเทศไทย|ไทย)$/i.test(r))) {
    add('region_outside_thailand', 'warn', 'เปิดให้พื้นที่นอกประเทศไทยเข้าร่วม',
      'ตรวจกฎหมายรางวัล/ภาษีของพื้นที่นั้นแยกต่างหาก หรือจำกัดเฉพาะประเทศไทย');
  }

  // วิธีเข้าร่วมและกฎแพลตฟอร์ม
  if (['invite', 'invites', 'boost', 'server_boost'].includes(entryMethod)) {
    add('entry_method_forbidden', 'block', 'บังคับชวนเพื่อน/บูสต์เซิร์ฟเพื่อเข้าร่วม ขัดกฎ Discord',
      'เปลี่ยนวิธีเข้าร่วมเป็นกดเข้าร่วม/ตอบคำถาม/ส่งผลงานของตัวเอง');
  }
  if (purchaseRequired && isRandomDraw) {
    if (documents.permitChecked !== true) {
      add('purchase_random_permit_unchecked', 'block',
        'ต้องซื้อจึงมีสิทธิ์ลุ้นรางวัลแบบสุ่ม อาจเข้าข่ายการชิงโชคที่ต้องตรวจใบอนุญาตก่อน',
        'ตรวจเรื่องใบอนุญาตชิงโชคกับผู้เชี่ยวชาญ หรือเปิดช่องทางเข้าร่วมฟรีที่ไม่ต้องซื้อ');
    } else {
      add('purchase_random_permit_checked', 'warn',
        'ซื้อเพื่อลุ้นรางวัลแบบสุ่ม แม้ตรวจใบอนุญาตแล้ว ยังควรให้ผู้เชี่ยวชาญตรวจเงื่อนไขฉบับเต็ม',
        'เก็บหลักฐานการตรวจใบอนุญาตไว้กับเอกสารแคมเปญ');
    }
  }

  // การสุ่ม
  if (isRandomDraw) {
    if (!randomMethod || randomMethod === 'manual') {
      add('random_method_not_verifiable', prizeValueThb >= 1_000 ? 'block' : 'warn',
        'วิธีสุ่มยังตรวจซ้ำไม่ได้ (สุ่มมือ/ไม่ระบุวิธี)',
        'ใช้การสุ่มแบบประกาศ seed หลังจับรางวัล เช่น verifiable draw ของ community');
    } else if (randomMethod === 'verifiable_seed' && !clean(input.seedCommitmentHash, 128)) {
      add('seed_commitment_missing', 'warn', 'ยังไม่มีค่า hash ผูกมัด seed ก่อนปิดรับ',
        'ประกาศ hash ของ seed ก่อนปิดรับ แล้วเปิด seed หลังจับรางวัลเพื่อพิสูจน์ว่าไม่เปลี่ยนผล');
    }
  }

  // เวลาและเอกสาร
  if (!Number.isFinite(startsMs) || !Number.isFinite(endsMs) || endsMs <= startsMs) {
    add('invalid_window', 'block', 'เวลาเริ่ม-จบกิจกรรมไม่ถูกต้อง', 'กำหนดเวลาเริ่มและปิดรับให้จบหลังเริ่ม');
  } else {
    if (endsMs <= nowMs) add('already_ended', 'warn', 'เวลาปิดรับผ่านไปแล้ว', 'ตรวจวันปิดรับอีกครั้งก่อนประกาศ');
    if (endsMs - startsMs < DAY_MS) add('window_too_short', 'warn', 'ระยะเวลาเข้าร่วมสั้นกว่า 1 วัน', 'เผื่อเวลาให้ผู้เข้าร่วมอ่านเงื่อนไขและเข้าร่วมอย่างทั่วถึง');
  }
  if (!Number.isFinite(announceMs)) {
    add('announce_date_missing', 'warn', 'ยังไม่กำหนดวันประกาศผล', 'ระบุวันประกาศผลในเงื่อนไขกิจกรรม');
  } else if (Number.isFinite(endsMs) && announceMs < endsMs) {
    add('announce_before_close', 'warn', 'วันประกาศผลอยู่ก่อนวันปิดรับ', 'ประกาศผลหลังปิดรับและจับรางวัลเท่านั้น');
  }
  if (!Number.isFinite(claimWindowDays) || claimWindowDays < 3) {
    add('claim_window_short', 'warn', 'ระยะเวลารับรางวัลสั้นกว่า 3 วันหรือไม่ระบุ', 'ให้เวลารับรางวัลอย่างน้อย 3-7 วันและระบุวิธีรับให้ชัด');
  }
  if (!clean(organizer.name, 120) || !clean(organizer.contact, 200)) {
    add('organizer_missing', prizeValueThb >= 1_000 ? 'block' : 'warn',
      'ยังไม่ระบุผู้จัดกิจกรรมหรือช่องทางติดต่อ', 'ระบุชื่อผู้จัดและช่องทางติดต่อสอบถาม/ร้องเรียน');
  }
  if (!clean(input.termsText, 4000) && !clean(input.termsUrl, 600)) {
    add('terms_missing', 'warn', 'ยังไม่มีเงื่อนไขกิจกรรมฉบับเต็ม', 'สร้างร่างเงื่อนไขจาก buildGiveawayTermsTh แล้วตรวจทานก่อนเปิด');
  }

  // PDPA
  if (pdpa.collectsPersonalData === true) {
    if (!clean(pdpa.purpose, 300) || !clean(pdpa.consentText, 500)) {
      add('pdpa_consent_missing', 'block', 'เก็บข้อมูลส่วนบุคคลแต่ยังไม่มีวัตถุประสงค์/ข้อความยินยอม',
        'ระบุวัตถุประสงค์และขอความยินยอมก่อนเก็บข้อมูลตาม PDPA');
    }
    const retentionDays = Number(pdpa.retentionDays);
    if (!Number.isFinite(retentionDays) || retentionDays <= 0) {
      add('pdpa_retention_missing', 'warn', 'ยังไม่กำหนดระยะเวลาเก็บข้อมูลส่วนบุคคล',
        'กำหนดวันลบข้อมูลหลังจบกิจกรรมและทำตามที่แจ้งไว้');
    } else if (retentionDays > 365) {
      add('pdpa_retention_long', 'warn', 'เก็บข้อมูลส่วนบุคคลนานกว่า 1 ปี', 'ลดระยะเวลาเก็บให้เท่าที่จำเป็นต่อกิจกรรม');
    }
    if (pdpa.collectsSensitiveData === true) {
      add('pdpa_sensitive_data', 'warn', 'มีการเก็บข้อมูลอ่อนไหว (เอกสารประจำตัว/ข้อมูลการเงิน)',
        'เก็บเฉพาะเมื่อจำเป็นจริง ผ่านช่องทางส่วนตัวที่ปลอดภัย และลบเมื่อหมดความจำเป็น');
    }
  }

  const blocks = checks.filter(c => c.severity === 'block');
  const warns = checks.filter(c => c.severity === 'warn');
  const score = Math.max(0, 100 - blocks.length * 25 - warns.length * 8);
  return {
    canLaunch: blocks.length === 0,
    requiresManualReview: blocks.length > 0 || warns.length >= 3 || isCashPrize || prizeValueThb >= 10_000,
    score,
    counts: { block: blocks.length, warn: warns.length, info: checks.length - blocks.length - warns.length },
    checks,
    checklist: GIVEAWAY_COMPLIANCE_CHECKLIST.map(c => ({ id: c.id, labelTh: c.labelTh })),
    disclaimerTh: GIVEAWAY_COMPLIANCE_DISCLAIMER_TH
  };
}

/** ร่างเงื่อนไขกิจกรรมภาษาไทยจากข้อมูลแคมเปญ (ต้องตรวจทานก่อนใช้จริง) */
export function buildGiveawayTermsTh(input = {}) {
  const prize = input.prize || {};
  const regions = (Array.isArray(input.regions) ? input.regions : []).map(r => clean(r, 40)).filter(Boolean);
  const lines = [
    `เงื่อนไขกิจกรรม: ${clean(input.title, 160) || '[ระบุชื่อกิจกรรม]'}`,
    `ผู้จัด: ${clean(input.organizer?.name, 120) || '[ระบุชื่อผู้จัด]'} · ติดต่อ: ${clean(input.organizer?.contact, 200) || '[ระบุช่องทางติดต่อ]'}`,
    `รางวัล: ${clean(prize.label, 200) || '[ระบุรางวัล]'}${prize.valueThb ? ` (มูลค่าโดยประมาณ ฿${money(prize.valueThb).toLocaleString('th-TH')})` : ''}`,
    `ระยะเวลาร่วมกิจกรรม: ${clean(input.startsAt, 40) || '[ระบุวันเริ่ม]'} ถึง ${clean(input.endsAt, 40) || '[ระบุวันปิดรับ]'}`,
    `คุณสมบัติผู้เข้าร่วม: อายุ ${Number(input.minAge) > 0 ? `${Math.floor(Number(input.minAge))} ปีขึ้นไป` : '[ระบุอายุขั้นต่ำ]'} · พื้นที่ ${regions.length ? regions.join(', ') : '[ระบุพื้นที่ที่เข้าร่วมได้]'}`,
    input.purchaseRequired === true
      ? 'วิธีเข้าร่วม: ตามเงื่อนไขที่ประกาศ (ผู้จัดได้ตรวจทานเรื่องใบอนุญาตชิงโชคก่อนเปิดกิจกรรมแล้ว)'
      : 'วิธีเข้าร่วม: ไม่ต้องซื้อสินค้าเพื่อเข้าร่วมกิจกรรม',
    input.isRandomDraw === false
      ? 'การตัดสิน: คณะกรรมการตัดสินตามเกณฑ์ที่ประกาศไว้ ผลการตัดสินถือเป็นที่สิ้นสุด'
      : 'การตัดสิน: สุ่มผู้ชนะด้วยวิธีที่ตรวจซ้ำได้ ประกาศ seed และรายชื่อผู้เข้าร่วมหลังจับรางวัล',
    `ประกาศผล: ${clean(input.announceResultsAt, 40) || '[ระบุวันประกาศผล]'} · ผู้ชนะรับรางวัลภายใน ${Number(input.claimWindowDays) > 0 ? Math.floor(Number(input.claimWindowDays)) : '[ระบุ]'} วัน มิฉะนั้นถือว่าสละสิทธิ์`,
    input.pdpa?.collectsPersonalData === true
      ? `ข้อมูลส่วนบุคคล: เก็บเพื่อ${clean(input.pdpa.purpose, 300) || '[ระบุวัตถุประสงค์]'}เท่านั้น ` +
        `และลบภายใน ${Number(input.pdpa.retentionDays) > 0 ? Math.floor(Number(input.pdpa.retentionDays)) : '[ระบุ]'} วันหลังจบกิจกรรม`
      : 'ข้อมูลส่วนบุคคล: กิจกรรมนี้ไม่เก็บข้อมูลส่วนบุคคลเกินกว่าบัญชีผู้เข้าร่วม',
    'ผู้จัดขอสงวนสิทธิ์ตัดสิทธิ์ผู้เข้าร่วมที่ทุจริต ใช้บัญชีซ้ำ หรือละเมิดเงื่อนไขกิจกรรม',
    `หมายเหตุ: ${GIVEAWAY_COMPLIANCE_DISCLAIMER_TH}`
  ];
  return lines.join('\n');
}

// ===========================================================================
// ภาพรวม เครื่องมือครีเอเตอร์ สำหรับ เส้นทางข้อมูลและหน้าเว็บ
// ===========================================================================

export function creatorOsOverview({ planId = 'free' } = {}) {
  const plan = getPlan(planId) || getPlan('free');
  const byCategory = {};
  for (const t of CREATOR_TEMPLATES) byCategory[t.category] = (byCategory[t.category] || 0) + 1;
  return {
    plan: {
      id: plan.id,
      nameTh: plan.nameTh,
      templateSlots: plan.entitlements.templateSlots,
      affiliateRateFloorPercent: plan.entitlements.affiliateRatePercent,
      promoSlots: plan.entitlements.promoSlots
    },
    templates: {
      total: CREATOR_TEMPLATES.length,
      byCategory,
      categories: CREATOR_TEMPLATE_CATEGORIES.map(c => ({ ...c })),
      ipNoticeTh: IP_NOTICE_TH
    },
    submissionRoom: {
      kinds: [...SUBMISSION_KINDS],
      categories: [...SUBMISSION_CATEGORIES],
      attestations: SUBMISSION_ATTESTATIONS.map(a => ({ ...a })),
      dailyLimitPerAuthor: SUBMISSION_DAILY_LIMIT,
      slaHours: SUBMISSION_SLA_HOURS,
      payoutEligibleNeedsTwoApprovals: true
    },
    payout: {
      methods: PAYOUT_METHODS.map(m => ({ ...m })),
      config: { ...DEFAULT_PAYOUT_CONFIG },
      transfersRealMoney: false,
      noteTh: 'ตรงนี้บันทึกยอดค้างจ่ายกับอนุมัติอย่างเดียว โอนจริงทีมงานทำข้างนอก'
    },
    affiliate: {
      payoutType: AFFILIATE_PAYOUT_TYPE,
      advancedConfig: { ...DEFAULT_ADVANCED_AFFILIATE_CONFIG },
      disclosureExampleTh: buildAffiliateDisclosureTh({})
    },
    giveawayCompliance: {
      checklist: GIVEAWAY_COMPLIANCE_CHECKLIST.map(c => ({ id: c.id, labelTh: c.labelTh, itemsTh: [...c.itemsTh] })),
      disclaimerTh: GIVEAWAY_COMPLIANCE_DISCLAIMER_TH
    },
    disclaimerTh: CREATOR_OS_DISCLAIMER_TH
  };
}
