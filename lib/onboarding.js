// onboarding.js — เทมเพลตร้าน/เซิร์ฟเวอร์สำเร็จรูป + blueprint จากประโยคเดียว + live demo สำหรับ guest

import { sanitizePublicText } from './socialProof.js';

// สิทธิ์ที่อนุญาตในเทมเพลต/blueprint เท่านั้น (whitelist — นอกนี้ตัดทิ้งเสมอ)
export const SAFE_ROLE_PERMISSIONS = Object.freeze([
  'ViewChannel',
  'SendMessages',
  'ReadMessageHistory',
  'AddReactions',
  'EmbedLinks',
  'AttachFiles',
  'UseApplicationCommands',
  'ChangeNickname',
  'Connect',
  'Speak',
  'Stream',
  'UseVoiceActivity',
  'CreatePublicThreads',
  'SendMessagesInThreads',
  'ManageMessages', // เฉพาะยศทีมงาน manual-only
  'ManageThreads', // เฉพาะยศทีมงาน manual-only
  'MuteMembers', // เฉพาะยศทีมงาน manual-only
  'MoveMembers', // เฉพาะยศทีมงาน manual-only
  'PinMessages' // เฉพาะยศทีมงาน manual-only
]);

const STAFF_ONLY_PERMISSIONS = new Set(['ManageMessages', 'ManageThreads', 'MuteMembers', 'MoveMembers', 'PinMessages']);
const MEMBER_PERMISSIONS = ['ViewChannel', 'SendMessages', 'ReadMessageHistory', 'AddReactions', 'UseApplicationCommands'];
const VOICE_PERMISSIONS = ['Connect', 'Speak', 'UseVoiceActivity'];

function role(name, color, permissions, assignable, noteTh) {
  return { name, color, permissions: [...permissions], assignable, noteTh };
}
function memberRole(name, color, extra = []) {
  return role(name, color, [...MEMBER_PERMISSIONS, ...extra], 'auto', 'ยศสมาชิกทั่วไป แจกอัตโนมัติได้ ไม่มีสิทธิ์ผู้ดูแล');
}
function staffRole(name, color, extra = []) {
  return role(
    name,
    color,
    [...MEMBER_PERMISSIONS, 'ManageMessages', 'PinMessages', ...extra],
    'manual-only',
    'ยศทีมงาน — เจ้าของเซิร์ฟเวอร์ต้องกดให้เองเท่านั้น บอทไม่แจกอัตโนมัติ'
  );
}
function text(name, topic, visibility = 'public') {
  return { name, type: 'text', topic, visibility };
}
function voice(name, visibility = 'public') {
  return { name, type: 'voice', topic: '', visibility };
}
function category(name, channels) {
  return { name, channels };
}
function product(title, priceThb, categoryName, description) {
  return {
    title,
    priceThb,
    category: categoryName,
    description,
    isSample: true,
    legalNoteTh: 'สินค้าตัวอย่างของร้านเอง แก้ชื่อ/ราคา/ลบได้ก่อนเปิดขายจริง'
  };
}
function step(id, labelTh, minutes, detailTh) {
  return { id, labelTh, minutes, detailTh };
}

// checklist มาตรฐานให้จบใน ~3 นาที (รวมเวลาโดยประมาณทุกขั้น)
function standardChecklist(extraLabelTh) {
  return [
    step('invite-bot', 'เชิญบอท meovv เข้าเซิร์ฟเวอร์', 0.5, 'กดลิงก์เชิญ เลือกเซิร์ฟเวอร์ของคุณ อนุมัติสิทธิ์ที่บอทขอ'),
    step('apply-template', 'กดใช้เทมเพลตนี้', 0.5, 'บอทสร้างหมวด ห้อง และยศตามโครงให้อัตโนมัติ (ยศทีมงานไม่แจกให้ใครเอง)'),
    step('rename', 'แก้ชื่อร้าน/เซิร์ฟเวอร์และคำโปรย', 0.5, 'ชื่อนี้โชว์บนหน้าร้านสาธารณะและห้องต้อนรับ'),
    step('first-product', extraLabelTh, 1, 'แก้สินค้าตัวอย่างให้เป็นของจริงของคุณ หรือลบออกก่อนเปิดขาย'),
    step('test-ticket', 'ลองเปิดตั๋วทดสอบ 1 ใบ', 0.5, 'เช็กว่าห้องตั๋วและห้องแจ้งเตือนทีมงานทำงาน แล้วค่อยประกาศเปิด')
  ];
}

const TEMPLATES = [
  {
    id: 'shop',
    nameTh: 'ร้านค้าออนไลน์',
    nameEn: 'Online Shop',
    taglineTh: 'หน้าร้านพร้อมขาย สั่งซื้อผ่านตั๋ว จ่าย PromptPay/วอลเล็ต รับของอัตโนมัติ',
    audienceTh: 'คนขายของดิจิทัล/บริการของตัวเองใน Discord',
    categories: [
      category('🏪 ร้านค้า', [
        text('หน้าร้าน', 'สินค้าทั้งหมดและวิธีสั่งซื้อ'),
        text('โปรโมชัน', 'คูปองและรอบลดราคาของร้าน'),
        text('รีวิวลูกค้า', 'รีวิวจากผู้ซื้อจริงเท่านั้น'),
        text('สั่งซื้อ-ตั๋ว', 'กดเปิดตั๋วเพื่อสั่งซื้อหรือสอบถาม')
      ]),
      category('💬 ชุมชน', [
        text('พูดคุยทั่วไป', 'คุยเรื่องทั่วไปของลูกค้าและสมาชิก'),
        text('ประกาศ', 'ข่าวสารจากร้าน'),
        voice('ห้องเสียงลูกค้า')
      ]),
      category('🔒 ทีมงาน', [
        text('ห้องทีมงาน', 'คุยงานภายในร้าน', 'staff'),
        text('แจ้งเตือนออเดอร์', 'ออเดอร์ใหม่และการชำระเงิน', 'staff')
      ])
    ],
    roles: [
      staffRole('เจ้าของร้าน', '#e12d84'),
      staffRole('ทีมงานร้าน', '#f59e0b'),
      memberRole('ลูกค้า VIP', '#a855f7', ['EmbedLinks', 'AttachFiles', 'ChangeNickname']),
      memberRole('ลูกค้า', '#22c55e'),
      memberRole('สมาชิก', '#94a3b8')
    ],
    sampleProducts: [
      product('แพ็กเกจบริการของร้าน (ตัวอย่าง)', 149, 'service', 'บริการของร้านเอง ระบุขอบเขตงานและเวลาส่งมอบให้ชัด'),
      product('ยศ VIP ประจำเซิร์ฟเวอร์ 30 วัน (ตัวอย่าง)', 99, 'vip', 'ยศสี/ห้องพิเศษเชิงตกแต่ง ไม่มีสิทธิ์ผู้ดูแล'),
      product('ไฟล์งานต้นฉบับของร้าน (ตัวอย่าง)', 59, 'digital', 'ไฟล์ที่คุณทำเอง ส่งอัตโนมัติหลังชำระเงิน')
    ],
    setupChecklist: standardChecklist('ใส่สินค้าจริงชิ้นแรกของร้าน')
  },
  {
    id: 'community',
    nameTh: 'คอมมูนิตี้ทั่วไป',
    nameEn: 'Community',
    taglineTh: 'บ้านของกลุ่มเพื่อน/คนสนใจเรื่องเดียวกัน มีห้องคุย กิจกรรม และดูแลกันเอง',
    audienceTh: 'กลุ่มเพื่อน กลุ่มเรียน กลุ่มงานอดิเรก',
    categories: [
      category('👋 เริ่มต้น', [
        text('ต้อนรับ', 'แนะนำตัวและอ่านกฎของชุมชน'),
        text('กฎของชุมชน', 'กติกาที่ทุกคนตกลงร่วมกัน'),
        text('ประกาศ', 'ข่าวและกิจกรรมของชุมชน')
      ]),
      category('💬 พูดคุย', [
        text('คุยทั่วไป', 'เรื่องทั่วไปในแต่ละวัน'),
        text('โชว์ผลงาน', 'แชร์งาน/รูปของตัวเอง'),
        text('ถาม-ตอบ', 'ขอความช่วยเหลือจากเพื่อนในกลุ่ม'),
        voice('ห้องเสียงรวม')
      ]),
      category('🎉 กิจกรรม', [
        text('กิจกรรมและโหวต', 'โหวตหัวข้อ นัดรวมตัว แจกของรางวัลของชุมชนเอง'),
        text('เปิดตั๋วขอความช่วยเหลือ', 'ติดต่อทีมดูแลแบบส่วนตัว')
      ]),
      category('🔒 ทีมดูแล', [text('ห้องทีมดูแล', 'คุยงานดูแลชุมชน', 'staff')])
    ],
    roles: [
      staffRole('ผู้ดูแลชุมชน', '#e12d84', ['ManageThreads', 'MuteMembers', 'MoveMembers']),
      staffRole('ผู้ช่วยดูแล', '#f59e0b'),
      memberRole('สมาชิกประจำ', '#38bdf8', ['EmbedLinks', 'AttachFiles', 'CreatePublicThreads', 'SendMessagesInThreads']),
      memberRole('สมาชิก', '#94a3b8', [...VOICE_PERMISSIONS])
    ],
    sampleProducts: [
      product('ยศผู้สนับสนุนชุมชน 30 วัน (ตัวอย่าง)', 49, 'vip', 'ยศสีพิเศษขอบคุณผู้สนับสนุน ไม่มีสิทธิ์ผู้ดูแล'),
      product('บัตรเข้าร่วมกิจกรรมพิเศษของชุมชน (ตัวอย่าง)', 79, 'service', 'กิจกรรมที่คุณจัดเอง ระบุวันเวลาและจำนวนที่นั่ง')
    ],
    setupChecklist: standardChecklist('เขียนกฎชุมชนและข้อความต้อนรับ')
  },
  {
    id: 'game-clan',
    nameTh: 'แคลนเกม',
    nameEn: 'Game Clan',
    taglineTh: 'รวมทีม หาห้องเล่น นัดซ้อม และจัดอันดับภายในแคลน',
    audienceTh: 'แคลน/กิลด์/ทีมแข่งเกมที่เล่นด้วยกันประจำ',
    categories: [
      category('🎮 แคลน', [
        text('ประกาศแคลน', 'ตารางซ้อมและข่าวทีม'),
        text('สมัครเข้าแคลน', 'เปิดตั๋วสมัครและแนะนำตัว'),
        text('จัดอันดับภายใน', 'ผลแข่งภายในแคลน')
      ]),
      category('⚔️ เล่นด้วยกัน', [
        text('หาทีม', 'ชวนเพื่อนลงแรงก์/เล่นโหมดต่าง ๆ'),
        text('แชร์เทคนิค', 'ไกด์และคลิปของสมาชิกเอง'),
        voice('ห้องเสียงทีม 1'),
        voice('ห้องเสียงทีม 2'),
        voice('ห้องพักรอทีม')
      ]),
      category('🏪 ร้านแคลน', [
        text('หน้าร้านแคลน', 'ของที่ระลึก/บริการโค้ชของแคลนเอง'),
        text('สั่งซื้อ-ตั๋ว', 'ติดต่อสั่งซื้อหรือจองโค้ช')
      ]),
      category('🔒 ทีมงาน', [text('ห้องหัวหน้าแคลน', 'วางแผนทีม', 'staff')])
    ],
    roles: [
      staffRole('หัวหน้าแคลน', '#ef4444', ['MuteMembers', 'MoveMembers']),
      staffRole('โค้ช/ผู้ช่วย', '#f59e0b', ['MoveMembers']),
      memberRole('นักแข่งตัวจริง', '#a855f7', [...VOICE_PERMISSIONS, 'Stream']),
      memberRole('สมาชิกแคลน', '#22c55e', [...VOICE_PERMISSIONS]),
      memberRole('ผู้มาเยือน', '#94a3b8')
    ],
    sampleProducts: [
      product('ชั่วโมงโค้ชเกมโดยโค้ชของแคลน (ตัวอย่าง)', 199, 'service', 'สอนเล่นโดยคนในแคลน ระบุเกมและเวลาต่อครั้ง'),
      product('ยศผู้สนับสนุนแคลน 30 วัน (ตัวอย่าง)', 69, 'vip', 'ยศสีและห้องพิเศษเชิงตกแต่ง ไม่มีสิทธิ์ผู้ดูแล'),
      product('เสื้อ/ของที่ระลึกแคลนลายต้นฉบับ (ตัวอย่าง)', 299, 'merch', 'ลายที่แคลนออกแบบเอง ระบุรอบจัดส่ง')
    ],
    setupChecklist: standardChecklist('ตั้งตารางซ้อมและใส่สินค้า/บริการของแคลน')
  },
  {
    id: 'thai-fandom',
    nameTh: 'แฟนด้อมไทยต้นฉบับ',
    nameEn: 'Thai Original Fandom',
    taglineTh: 'พื้นที่แฟน ๆ สำหรับผลงานต้นฉบับไทย (T-pop/GL/BL/นักเขียน/ศิลปินอิสระ) ที่เจ้าของผลงานอนุญาต',
    audienceTh: 'แฟนคลับศิลปินไทย นักเขียน และครีเอเตอร์ต้นฉบับ',
    categories: [
      category('💗 ด้อมของเรา', [
        text('ต้อนรับแฟนใหม่', 'แนะนำตัวและกฎการอยู่ร่วมกัน'),
        text('ประกาศจากทีมด้อม', 'ข่าวกิจกรรมที่ได้รับอนุญาตให้เผยแพร่'),
        text('ตารางกิจกรรม', 'นัดรวมตัว/ไลฟ์/งานแฟนเมดต้นฉบับ')
      ]),
      category('🎨 แฟนเวิร์กต้นฉบับ', [
        text('โชว์แฟนอาร์ตของตัวเอง', 'โพสต์เฉพาะงานที่ตัวเองวาด/เขียน'),
        text('แฟนฟิคต้นฉบับ', 'งานเขียนของสมาชิก ระบุเรตติ้งให้ชัด'),
        text('แลกเปลี่ยนของสะสมต้นฉบับ', 'ของแฟนเมดต้นฉบับ ไม่ขายงานลิขสิทธิ์ผู้อื่น')
      ]),
      category('💬 คุยกัน', [
        text('หวีด/คุยทั่วไป', 'คุยเรื่องผลงานที่รักแบบเคารพกัน'),
        voice('ห้องเสียงดูไลฟ์ด้วยกัน')
      ]),
      category('🏪 ร้านด้อม', [
        text('หน้าร้านด้อม', 'ของแฟนเมดต้นฉบับของสมาชิก'),
        text('สั่งซื้อ-ตั๋ว', 'เปิดตั๋วสั่งซื้อ')
      ]),
      category('🔒 ทีมงาน', [text('ห้องทีมด้อม', 'วางแผนกิจกรรม', 'staff')])
    ],
    roles: [
      staffRole('หัวหน้าด้อม', '#ec4899', ['ManageThreads']),
      staffRole('ทีมกิจกรรม', '#f59e0b'),
      memberRole('ครีเอเตอร์ต้นฉบับ', '#a855f7', ['EmbedLinks', 'AttachFiles', 'CreatePublicThreads', 'SendMessagesInThreads']),
      memberRole('แฟนด้อม', '#38bdf8', [...VOICE_PERMISSIONS]),
      memberRole('แฟนใหม่', '#94a3b8')
    ],
    sampleProducts: [
      product('ของแฟนเมดต้นฉบับของสมาชิก (ตัวอย่าง)', 129, 'merch', 'งานออกแบบเอง ไม่ใช้ภาพ/โลโก้ลิขสิทธิ์ของผู้อื่น'),
      product('ยศแฟนตัวยง 30 วัน (ตัวอย่าง)', 59, 'vip', 'ยศสีพิเศษเชิงตกแต่ง ไม่มีสิทธิ์ผู้ดูแล'),
      product('บัตรกิจกรรมแฟนมีตต้นฉบับ (ตัวอย่าง)', 249, 'service', 'กิจกรรมที่ทีมด้อมจัดเอง ระบุวันและสถานที่/ลิงก์')
    ],
    setupChecklist: standardChecklist('เขียนกฎแฟนเวิร์กต้นฉบับและใส่สินค้าแฟนเมดของตัวเอง')
  },
  {
    id: 'studio-freelance',
    nameTh: 'สตูดิโอ / ฟรีแลนซ์',
    nameEn: 'Studio & Freelance',
    taglineTh: 'รับงานออกแบบ/ตัดต่อ/เขียน ใบเสนอราคา ตั๋วลูกค้า และโชว์ผลงาน',
    audienceTh: 'ฟรีแลนซ์และสตูดิโอเล็กที่รับงานผ่าน Discord',
    categories: [
      category('🎨 สตูดิโอ', [
        text('ผลงานของเรา', 'พอร์ตโฟลิโอที่เจ้าของงานอนุญาตให้โชว์'),
        text('แพ็กเกจและราคา', 'ขอบเขตงาน ราคา และเวลาส่งมอบ'),
        text('รีวิวลูกค้า', 'รีวิวจากลูกค้าจริง')
      ]),
      category('📩 รับงาน', [
        text('เปิดตั๋วสั่งงาน', 'บรีฟงานและคุยรายละเอียดแบบส่วนตัว'),
        text('คิวงาน', 'สถานะคิวโดยไม่เปิดข้อมูลลูกค้า'),
        voice('ห้องประชุมลูกค้า', 'staff')
      ]),
      category('💬 ชุมชน', [
        text('คุยทั่วไป', 'แลกเปลี่ยนเทคนิค'),
        text('ประกาศ', 'เปิดรับคิว/โปรโมชันของสตูดิโอ')
      ]),
      category('🔒 ทีมงาน', [
        text('ห้องทีมสตูดิโอ', 'คุยงานภายใน', 'staff'),
        text('แจ้งเตือนออเดอร์', 'งานใหม่และการชำระเงิน', 'staff')
      ])
    ],
    roles: [
      staffRole('เจ้าของสตูดิโอ', '#e12d84'),
      staffRole('ทีมงานสตูดิโอ', '#f59e0b'),
      memberRole('ลูกค้าประจำ', '#a855f7', ['EmbedLinks', 'AttachFiles']),
      memberRole('ลูกค้า', '#22c55e'),
      memberRole('ผู้ติดตาม', '#94a3b8')
    ],
    sampleProducts: [
      product('แพ็กเกจออกแบบพื้นฐาน (ตัวอย่าง)', 499, 'service', 'งานออกแบบของคุณเอง ระบุจำนวนชิ้นและรอบแก้'),
      product('แพ็กเกจตัดต่อคลิปสั้น (ตัวอย่าง)', 799, 'service', 'ระบุความยาวคลิปและเวลาส่งมอบ'),
      product('ที่ปรึกษา 1 ชั่วโมง (ตัวอย่าง)', 399, 'service', 'คุยปรึกษางานผ่านห้องเสียงตามเวลานัด')
    ],
    setupChecklist: standardChecklist('ใส่แพ็กเกจบริการจริงและลิงก์ผลงาน')
  },
  {
    id: 'cafe',
    nameTh: 'คาเฟ่ / ร้านอาหาร',
    nameEn: 'Cafe',
    taglineTh: 'เมนู โปรหน้าร้าน จองโต๊ะ/สั่งล่วงหน้า และชุมชนลูกค้าประจำ',
    audienceTh: 'คาเฟ่ ร้านอาหาร ร้านขนมที่มีลูกค้าประจำ',
    categories: [
      category('☕ คาเฟ่ของเรา', [
        text('เมนูและราคา', 'เมนูปัจจุบันของร้าน'),
        text('โปรโมชันวันนี้', 'โปรหน้าร้านและคูปอง'),
        text('รีวิวลูกค้า', 'รีวิวจากลูกค้าจริง')
      ]),
      category('🛎️ สั่งและจอง', [
        text('สั่งล่วงหน้า-ตั๋ว', 'เปิดตั๋วสั่งเครื่องดื่ม/ขนมล่วงหน้า'),
        text('จองโต๊ะ-ตั๋ว', 'เปิดตั๋วจองโต๊ะหรือห้องประชุมเล็ก')
      ]),
      category('💬 ลูกค้าประจำ', [
        text('คุยทั่วไป', 'คุยกับร้านและลูกค้าด้วยกัน'),
        text('ประกาศจากร้าน', 'วันหยุด เมนูใหม่ กิจกรรมในร้าน'),
        voice('ห้องเสียงลูกค้า')
      ]),
      category('🔒 ทีมงาน', [
        text('ห้องทีมร้าน', 'คุยงานภายในร้าน', 'staff'),
        text('แจ้งเตือนออเดอร์', 'ออเดอร์สั่งล่วงหน้าและการจอง', 'staff')
      ])
    ],
    roles: [
      staffRole('เจ้าของร้าน', '#b45309'),
      staffRole('ทีมงานร้าน', '#f59e0b'),
      memberRole('ลูกค้าประจำ', '#a855f7', ['EmbedLinks', 'AttachFiles', 'ChangeNickname']),
      memberRole('ลูกค้า', '#22c55e'),
      memberRole('ผู้มาเยือน', '#94a3b8')
    ],
    sampleProducts: [
      product('คูปองเครื่องดื่ม 1 แก้ว (ตัวอย่าง)', 65, 'voucher', 'ใช้ที่หน้าร้านของคุณเอง ระบุวันหมดอายุ'),
      product('เซ็ตขนมประจำสัปดาห์ (ตัวอย่าง)', 159, 'food', 'ขนมของร้านเอง ระบุรอบรับสินค้า'),
      product('บัตรสมาชิกคาเฟ่ 30 วัน (ตัวอย่าง)', 199, 'vip', 'สิทธิพิเศษหน้าร้านตามเงื่อนไขที่ร้านกำหนด')
    ],
    setupChecklist: standardChecklist('ใส่เมนูจริงและโปรเปิดร้าน')
  }
];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function withEstimate(template) {
  const estimatedSetupMinutes = Math.round(
    template.setupChecklist.reduce((sum, s) => sum + s.minutes, 0) * 10
  ) / 10;
  return { ...clone(template), estimatedSetupMinutes };
}

/** รายการเทมเพลตทั้งหมด (สำเนาลึก แก้ได้ไม่กระทบต้นฉบับ) */
export function listTemplates() {
  return TEMPLATES.map(withEstimate);
}

export function getTemplate(templateId) {
  const found = TEMPLATES.find(t => t.id === String(templateId || '').trim());
  return found ? withEstimate(found) : null;
}

// คำขอที่ห้ามทำตามเด็ดขาด — ตัดออกและเตือน แทนด้วยทางเลือกที่ถูกกฎ
const BLOCKED_PATTERNS = [
  { re: /administrator|แอดมินเต็ม|สิทธิ์สูงสุด|ยศแอดมิน|admin\s*role/i, labelTh: 'ยศสิทธิ์ผู้ดูแลสูงสุด' },
  { re: /ขายบัญชี|บัญชีเกม|account\s*(shop|selling)|sell\s*accounts?/i, labelTh: 'การขายบัญชี' },
  { re: /nitro/i, labelTh: 'การขาย Nitro' },
  { re: /โทเคน|token|selfbot/i, labelTh: 'โทเคน/selfbot' },
  { re: /ปั้ม(สมาชิก|ผู้ติดตาม|วิว)|boost\s*members?|fake\s*(members?|followers?)/i, labelTh: 'การปั้มสมาชิก/ผู้ติดตาม' },
  { re: /k-?pop|เคป๊อป/i, labelTh: 'เนื้อหา K-pop/IP ที่ไม่มีสิทธิ์' }
];

// keyword -> คะแนนเทมเพลต (ไทย/อังกฤษ) ลำดับคงที่เพื่อ deterministic
const TEMPLATE_KEYWORDS = [
  ['shop', ['ร้านค้า', 'ขายของ', 'ขายสินค้า', 'หน้าร้าน', 'shop', 'store', 'ขาย', 'สินค้า', 'ecommerce', 'e-commerce']],
  ['community', ['คอมมูนิตี้', 'ชุมชน', 'กลุ่มเพื่อน', 'กลุ่มเรียน', 'community', 'club', 'ชมรม']],
  ['game-clan', ['แคลน', 'กิลด์', 'ทีมเกม', 'เล่นเกม', 'แรงก์', 'clan', 'guild', 'esport', 'อีสปอร์ต', 'เกม']],
  ['thai-fandom', ['แฟนด้อม', 'ด้อม', 'แฟนคลับ', 'แฟนอาร์ต', 'แฟนฟิค', 't-pop', 'tpop', 'ทีป๊อป', 'gl', 'bl', 'fandom', 'fanart']],
  ['studio-freelance', ['สตูดิโอ', 'ฟรีแลนซ์', 'รับงาน', 'ออกแบบ', 'ตัดต่อ', 'studio', 'freelance', 'commission', 'คอมมิชชัน']],
  ['cafe', ['คาเฟ่', 'กาแฟ', 'ร้านอาหาร', 'ขนม', 'เบเกอรี่', 'cafe', 'coffee', 'restaurant', 'เมนู']]
];

// ฟีเจอร์เสริมจาก keyword: เพิ่มห้องเฉพาะเมื่อโครงเดิมยังไม่มี
const FEATURE_KEYWORDS = [
  { key: 'ticket', words: ['ตั๋ว', 'ticket', 'ติดต่อแอดมิน', 'ซัพพอร์ต', 'support'], category: '🛎️ ช่วยเหลือ', channel: text('เปิดตั๋วช่วยเหลือ', 'เปิดตั๋วคุยกับทีมงานแบบส่วนตัว') },
  { key: 'voice', words: ['ห้องเสียง', 'คุยเสียง', 'voice', 'สตรีม', 'stream'], category: '🔊 เสียง', channel: voice('ห้องเสียงรวม') },
  { key: 'announcement', words: ['ประกาศ', 'ข่าวสาร', 'announcement', 'news'], category: '📣 ข่าวสาร', channel: text('ประกาศสำคัญ', 'ประกาศจากเจ้าของเซิร์ฟเวอร์') },
  { key: 'review', words: ['รีวิว', 'review', 'เครดิตร้าน'], category: '⭐ ความน่าเชื่อถือ', channel: text('รีวิวจากลูกค้าจริง', 'รีวิวจากออเดอร์ที่ส่งมอบแล้วเท่านั้น') },
  { key: 'giveaway', words: ['แจกของ', 'กิจกรรม', 'โหวต', 'giveaway', 'event'], category: '🎉 กิจกรรม', channel: text('กิจกรรมและโหวต', 'กิจกรรมของชุมชนเอง ประกาศกติกาให้ชัด') },
  { key: 'study', words: ['เรียน', 'ติว', 'การบ้าน', 'study', 'homework'], category: '📚 เรียนรู้', channel: text('ห้องเรียนและถามการบ้าน', 'แลกเปลี่ยนความรู้และช่วยกันเรียน') }
];

function extractName(sentence, template) {
  const quoted = sentence.match(/[“"']([^“"']{2,40})[”"']/u);
  if (quoted) return sanitizePublicText(quoted[1], 40);
  const named = sentence.match(/(?:ชื่อ|named?|called)\s+([^\s,.!?]{2,30}(?:\s[^\s,.!?]{1,20})?)/iu);
  if (named) {
    const candidate = sanitizePublicText(named[1].replace(/(ครับ|ค่ะ|หน่อย|ให้หน่อย)$/u, ''), 40);
    if (candidate && candidate.length >= 2) return candidate;
  }
  return `${template.nameTh}ของฉัน`;
}

/**
 * สร้างโครงร้าน/เซิร์ฟจากประโยคเดียว แบบ deterministic keyword ไทย/อังกฤษ
 * ไม่ใช้ AI key ไม่สุ่ม — อินพุตเดิมได้ผลเดิมเสมอ
 * คืน { templateId, name, taglineTh, categories, roles, sampleProducts,
 *        setupChecklist, estimatedSetupMinutes, matchedKeywords, features, warnings,
 *        source: 'keyword', needsAiKey: false }
 */
export function blueprintFromSentence(sentence) {
  const raw = String(sentence || '').slice(0, 500);
  const lower = raw.toLowerCase();

  const warnings = [];
  for (const blocked of BLOCKED_PATTERNS) {
    if (blocked.re.test(raw)) {
      warnings.push(
        `ตัด${blocked.labelTh}ออกจากโครงให้แล้ว เพราะผิดกฎ/เสี่ยง — ใช้สินค้าและยศที่ถูกกฎในโครงนี้แทนได้เลย`
      );
    }
  }

  let bestId = 'community';
  let bestScore = 0;
  const matchedKeywords = [];
  for (const [templateId, words] of TEMPLATE_KEYWORDS) {
    let score = 0;
    for (const word of words) {
      if (lower.includes(word)) {
        score += word.length >= 4 ? 2 : 1;
        matchedKeywords.push({ templateId, keyword: word });
      }
    }
    // เสมอ -> ตัวที่มาก่อนในลิสต์ชนะ (deterministic)
    if (score > bestScore) {
      bestScore = score;
      bestId = templateId;
    }
  }

  const template = getTemplate(bestId);
  const categories = template.categories;
  const existingChannelNames = new Set(categories.flatMap(c => c.channels.map(ch => ch.name)));
  const features = [];
  for (const feature of FEATURE_KEYWORDS) {
    if (!feature.words.some(w => lower.includes(w))) continue;
    features.push(feature.key);
    if (existingChannelNames.has(feature.channel.name)) continue;
    let cat = categories.find(c => c.name === feature.category);
    if (!cat) {
      cat = category(feature.category, []);
      // หมวดทีมงาน (staff) อยู่ท้ายสุดเสมอ
      const staffIndex = categories.findIndex(c => c.channels.every(ch => ch.visibility === 'staff'));
      if (staffIndex === -1) categories.push(cat);
      else categories.splice(staffIndex, 0, cat);
    }
    cat.channels.push(clone(feature.channel));
    existingChannelNames.add(feature.channel.name);
  }

  // กรองสิทธิ์ยศผ่าน whitelist เสมอ + ยศที่มีสิทธิ์ทีมงานต้อง manual-only
  const roles = template.roles.map(r => {
    const permissions = r.permissions.filter(p => SAFE_ROLE_PERMISSIONS.includes(p));
    const hasStaffPermission = permissions.some(p => STAFF_ONLY_PERMISSIONS.has(p));
    return { ...r, permissions, assignable: hasStaffPermission ? 'manual-only' : r.assignable };
  });

  return {
    templateId: template.id,
    name: extractName(raw, template),
    taglineTh: template.taglineTh,
    categories,
    roles,
    sampleProducts: template.sampleProducts,
    setupChecklist: template.setupChecklist,
    estimatedSetupMinutes: template.estimatedSetupMinutes,
    matchedKeywords: matchedKeywords.filter(m => m.templateId === bestId).map(m => m.keyword),
    features,
    warnings,
    source: 'keyword',
    needsAiKey: false
  };
}

// ---------- Live demo สำหรับ guest (ไม่ต้องล็อกอิน) ----------

export const DEMO_STEPS = Object.freeze([
  { id: 'choose-template', labelTh: 'เลือกเทมเพลต' },
  { id: 'customize-name', labelTh: 'ปรับชื่อร้าน/เซิร์ฟเวอร์' },
  { id: 'preview', labelTh: 'ดูตัวอย่างร้านและเซิร์ฟเวอร์' },
  { id: 'ready-invite', labelTh: 'พร้อมเชิญบอท' }
]);

function demoError(code, messageTh) {
  const err = new Error(messageTh);
  err.code = code;
  return err;
}

export function createDemoState(nowMs = Date.now()) {
  return {
    guest: true,
    requiresLogin: false,
    step: 'choose-template',
    templateId: null,
    name: '',
    blueprint: null,
    startedAtMs: nowMs,
    updatedAtMs: nowMs,
    completedAtMs: null
  };
}

function buildPreview(state) {
  const blueprint = state.blueprint;
  if (!blueprint) return null;
  return {
    shopPreview: {
      name: state.name,
      taglineTh: blueprint.taglineTh,
      products: blueprint.sampleProducts.map(p => ({
        title: p.title,
        priceThb: p.priceThb,
        category: p.category,
        isSample: true
      })),
      noteTh: 'สินค้าตัวอย่างสำหรับดูโครงเท่านั้น ยังไม่เปิดขายจริง'
    },
    serverPreview: {
      name: state.name,
      categories: blueprint.categories.map(c => ({
        name: c.name,
        channels: c.channels.map(ch => ({ name: ch.name, type: ch.type, visibility: ch.visibility }))
      })),
      roles: blueprint.roles.map(r => ({ name: r.name, color: r.color, assignable: r.assignable }))
    }
  };
}

/** มุมมองสาธารณะของ state: progress + เวลาที่ใช้ + preview (เมื่อถึงขั้น preview) */
export function demoView(state, nowMs = Date.now()) {
  const stepIndex = DEMO_STEPS.findIndex(s => s.id === state.step);
  const endMs = state.completedAtMs ?? nowMs;
  const elapsedMs = Math.max(0, endMs - state.startedAtMs);
  return {
    guest: true,
    requiresLogin: false,
    step: state.step,
    stepIndex,
    steps: DEMO_STEPS.map((s, i) => ({ ...s, done: i < stepIndex, current: i === stepIndex })),
    progressPercent: Math.round(((stepIndex + 1) / DEMO_STEPS.length) * 100),
    templateId: state.templateId,
    name: state.name,
    elapsedMs,
    elapsedSeconds: Math.round(elapsedMs / 1000),
    estimatedSetupMinutes: state.blueprint?.estimatedSetupMinutes ?? null,
    warnings: state.blueprint?.warnings ?? [],
    preview: stepIndex >= 2 ? buildPreview(state) : null,
    readyToInvite: state.step === 'ready-invite',
    nextActionTh:
      state.step === 'choose-template'
        ? 'เลือกเทมเพลตที่ใกล้เคียงที่สุด หรือพิมพ์ประโยคเดียวให้เราสร้างโครงให้'
        : state.step === 'customize-name'
          ? 'ตั้งชื่อร้าน/เซิร์ฟเวอร์ของคุณ'
          : state.step === 'preview'
            ? 'ดูตัวอย่างแล้วกดยืนยันเพื่อเตรียมเชิญบอท'
            : 'ล็อกอิน Discord แล้วเชิญบอทเข้าเซิร์ฟเวอร์ของคุณได้เลย โครงนี้จะถูกสร้างให้อัตโนมัติ'
  };
}

/**
 * State machine แบบ pure: demoReducer(state, action, nowMs) -> state ใหม่
 * action: { type:'select-template', templateId } | { type:'blueprint', sentence }
 *       | { type:'set-name', name } | { type:'preview' } | { type:'confirm' }
 *       | { type:'back' } | { type:'reset' }
 * ข้ามขั้นไม่ได้ (เช่น ยังไม่เลือกเทมเพลตแล้วกด confirm) — throw code invalid_transition
 */
export function demoReducer(state, action, nowMs = Date.now()) {
  const type = String(action?.type || '');
  const invalid = msg => {
    throw demoError('invalid_transition', msg);
  };

  switch (type) {
    case 'reset':
      return createDemoState(nowMs);
    case 'select-template': {
      if (state.step !== 'choose-template') invalid('เลือกเทมเพลตได้เฉพาะขั้นแรก กดย้อนกลับก่อนถ้าอยากเปลี่ยน');
      const template = getTemplate(action.templateId);
      if (!template) throw demoError('unknown_template', 'ไม่พบเทมเพลตนี้ เลือกจากรายการที่มีได้เลย');
      return {
        ...state,
        step: 'customize-name',
        templateId: template.id,
        name: state.name || `${template.nameTh}ของฉัน`,
        blueprint: {
          templateId: template.id,
          taglineTh: template.taglineTh,
          categories: template.categories,
          roles: template.roles,
          sampleProducts: template.sampleProducts,
          setupChecklist: template.setupChecklist,
          estimatedSetupMinutes: template.estimatedSetupMinutes,
          warnings: []
        },
        updatedAtMs: nowMs
      };
    }
    case 'blueprint': {
      if (state.step !== 'choose-template') invalid('สร้างโครงจากประโยคได้เฉพาะขั้นแรก กดย้อนกลับก่อนถ้าอยากเปลี่ยน');
      const sentence = String(action.sentence || '').trim();
      if (sentence.length < 3) throw demoError('sentence_too_short', 'พิมพ์สั้น ๆ ว่าอยากเปิดร้าน/เซิร์ฟแบบไหน เช่น "อยากเปิดร้านขายของทำมือ"');
      const blueprint = blueprintFromSentence(sentence);
      return {
        ...state,
        step: 'customize-name',
        templateId: blueprint.templateId,
        name: blueprint.name,
        blueprint,
        updatedAtMs: nowMs
      };
    }
    case 'set-name': {
      if (state.step !== 'customize-name') invalid('ปรับชื่อได้เฉพาะขั้นตั้งชื่อ');
      const name = sanitizePublicText(action.name, 60);
      if (name.length < 2) throw demoError('name_too_short', 'ชื่อร้าน/เซิร์ฟเวอร์ต้องมีอย่างน้อย 2 ตัวอักษร');
      return { ...state, step: 'preview', name, updatedAtMs: nowMs };
    }
    case 'preview': {
      // จากขั้นตั้งชื่อ ใช้ชื่อเดิม/ชื่อที่ส่งมา แล้วไปขั้นดูตัวอย่าง
      if (state.step !== 'customize-name') invalid('ดูตัวอย่างได้หลังเลือกเทมเพลตและตั้งชื่อแล้ว');
      const name = sanitizePublicText(action.name || state.name, 60);
      if (name.length < 2) throw demoError('name_too_short', 'ชื่อร้าน/เซิร์ฟเวอร์ต้องมีอย่างน้อย 2 ตัวอักษร');
      return { ...state, step: 'preview', name, updatedAtMs: nowMs };
    }
    case 'confirm': {
      if (state.step !== 'preview') invalid('ต้องดูตัวอย่างก่อน จึงจะไปขั้นพร้อมเชิญบอทได้');
      return { ...state, step: 'ready-invite', completedAtMs: nowMs, updatedAtMs: nowMs };
    }
    case 'back': {
      const stepIndex = DEMO_STEPS.findIndex(s => s.id === state.step);
      if (stepIndex <= 0) invalid('อยู่ขั้นแรกแล้ว ย้อนกลับไม่ได้');
      const prev = DEMO_STEPS[stepIndex - 1].id;
      return {
        ...state,
        step: prev,
        // ย้อนกลับไปเลือกเทมเพลตใหม่ = ล้างโครงเดิม กันโครงเก่าค้าง
        ...(prev === 'choose-template' ? { templateId: null, blueprint: null } : {}),
        completedAtMs: null,
        updatedAtMs: nowMs
      };
    }
    default:
      throw demoError('unknown_action', `ไม่รู้จักคำสั่ง demo: ${type || '(ว่าง)'}`);
  }
}

/**
 * Session wrapper สำหรับ parent เก็บในหน่วยความจำ/ส่ง state กลับไปกลับมากับ frontend
 * now: ฟังก์ชันคืนเวลาปัจจุบัน ms (inject เพื่อเทสต์ได้)
 */
export function createLiveDemoSession({ now = Date.now } = {}) {
  let state = createDemoState(now());
  return {
    getState: () => clone(state),
    view: () => demoView(state, now()),
    dispatch(action) {
      state = demoReducer(state, action, now());
      return demoView(state, now());
    },
    selectTemplate: templateId => {
      state = demoReducer(state, { type: 'select-template', templateId }, now());
      return demoView(state, now());
    },
    fromSentence: sentence => {
      state = demoReducer(state, { type: 'blueprint', sentence }, now());
      return demoView(state, now());
    },
    setName: name => {
      state = demoReducer(state, { type: 'set-name', name }, now());
      return demoView(state, now());
    },
    preview: () => demoView(state, now()),
    confirm: () => {
      state = demoReducer(state, { type: 'confirm' }, now());
      return demoView(state, now());
    },
    back: () => {
      state = demoReducer(state, { type: 'back' }, now());
      return demoView(state, now());
    },
    reset: () => {
      state = demoReducer(state, { type: 'reset' }, now());
      return demoView(state, now());
    }
  };
}
