// ข้อความรับซองอั่งเปาใช้ร่วมกันทั้งเว็บและ Discord
// เขียนสั้น ๆ แบบเจ้าของร้านคุยกับลูกค้า บอกให้ชัดว่าเงินเข้าจริงไหม
// สิทธิ์หรือยศออกแล้วหรือยัง และของที่ซื้อเอาไปใช้ตรงไหน
// ห้ามใส่เบอร์รับเงินเต็มหรือรหัสซองลงข้อความพวกนี้

function fmtBaht(value) {
  const n = Number(value || 0);
  const text = Number.isInteger(n)
    ? n.toLocaleString('th-TH')
    : n.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `฿${text}`;
}

function clean(value, max = 120) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

// ยังไม่ตั้งเบอร์รับเงิน: ซองยังไม่ถูกแตะเลย ลูกค้าเก็บซองไว้ใช้ต่อได้
function voucherNoPayoutMessage({ guild = false } = {}) {
  return guild
    ? 'เซิร์ฟนี้ยังไม่ได้ตั้งเบอร์รับเงิน เลยยังรับซองอั่งเปาไม่ได้ ซองของคุณยังไม่ถูกใช้ เก็บลิงก์ซองไว้ก่อน เจ้าของเซิร์ฟตั้งเบอร์แล้วค่อยกลับมาจ่ายใบเดิมได้เลย'
    : 'ร้านยังไม่ได้ตั้งเบอร์รับเงิน เลยยังรับซองอั่งเปาไม่ได้ตอนนี้ ซองของคุณยังไม่ถูกใช้ เก็บลิงก์ซองไว้ก่อน ร้านตั้งเบอร์แล้วค่อยกลับมาจ่ายใบเดิมได้เลย';
}

// รับซองไม่ผ่าน: เหตุผลจากผู้ให้บริการที่เป็นภาษาอังกฤษล้วนไม่ส่งต่อให้ลูกค้า
// อ่านแล้วไม่รู้เรื่อง แปลงเป็นประโยคไทยที่บอกทางไปต่อแทน
function voucherFailMessage(reason) {
  const raw = clean(reason, 200);
  if (/CANNOT_GET_OWN_VOUCHER/i.test(raw)) {
    return 'ซองนี้รับเข้าบัญชีเจ้าของซองเองไม่ได้ ใช้ซองที่คนอื่นส่งมาให้ หรือจ่ายด้วยพร้อมเพย์แทนได้เลย ซองยังไม่ถูกใช้';
  }
  if (/หมดแล้ว|ใช้ไปแล้ว|รับไปหมด/.test(raw)) {
    return 'ซองนี้ถูกรับไปหมดแล้ว จ่ายด้วยซองใบใหม่หรือพร้อมเพย์แทนได้เลย';
  }
  if (/ไม่ถูกต้อง|ไม่พบ|หมดอายุ/.test(raw) && /[ก-๙]/.test(raw)) {
    return `${raw} เช็กลิงก์ซองอีกทีแล้วลองใหม่ได้เลย`;
  }
  if (/[ก-๙]/.test(raw) && raw.length >= 8) return raw;
  return 'รับซองอั่งเปาไม่สำเร็จ ซองยังไม่ถูกใช้ เช็กลิงก์ซองว่าวางมาครบไหม แล้วลองอีกที ถ้ายังไม่ได้ ทักแอดมินพร้อมเวลาที่กดจ่ายได้เลย';
}

// ซองใบเดิมกดซ้ำ: ไม่รับเงินรอบสอง บอกยอดเดิมกับยอดคงเหลือให้สบายใจ
function voucherDuplicateMessage({ amount, balance, ref } = {}) {
  const parts = ['ซองนี้ใช้ไปแล้ว ไม่ได้เติมเงินซ้ำ'];
  if (Number(amount) > 0) parts.push(`ยอดจากซองใบนี้ ${fmtBaht(amount)} เข้าไปตั้งแต่รอบก่อนแล้ว`);
  if (balance !== undefined && balance !== null && Number.isFinite(Number(balance))) {
    parts.push(`ยอดคงเหลือตอนนี้ ${fmtBaht(balance)}`);
  }
  if (ref) parts.push(`เลขรายการ ${clean(ref, 40)}`);
  parts.push('ถ้ายอดไม่ตรงกับที่เห็น ทักแอดมินพร้อมเลขรายการได้เลย');
  return parts.join(' ');
}

// ยอดในซองไม่ตรงยอดที่ต้องจ่าย: เงินเข้าจริงแล้วทั้งสองกรณี
// ขาดอยู่เท่าไหร่บอกตรง ๆ เกินมาเท่าไหร่ก็บอก ไม่เงียบ
function voucherAmountMismatchMessage({ amountReceived, dueBefore, stillDue, excess, orderRef } = {}) {
  const refText = orderRef ? ` ออเดอร์ ${clean(orderRef, 40)}` : '';
  if (Number(stillDue) > 0) {
    return `เงินเข้าจริงแล้ว ${fmtBaht(amountReceived)}${refText} แต่ยอดยังไม่ครบ ขาดอีก ${fmtBaht(stillDue)} จากยอดที่ต้องจ่าย ${fmtBaht(dueBefore)} จ่ายเพิ่มด้วยซองใบใหม่หรือพร้อมเพย์ได้เลย จ่ายครบเมื่อไหร่ สิทธิ์กับยศออกให้ทันที`;
  }
  if (Number(excess) > 0) {
    return `เงินเข้าจริงแล้ว ${fmtBaht(amountReceived)}${refText} ยอดเกินราคามา ${fmtBaht(excess)} ส่วนที่เกินยังอยู่ในออเดอร์ใบนี้ ทักแอดมินพร้อมเลขออเดอร์เพื่อจัดการยอดเกินให้ได้เลย`;
  }
  return '';
}

// เติมเข้ากระเป๋าเว็บ: บอกว่าเงินเข้าจริง ใช้ซื้ออะไรต่อได้
function voucherTopupSuccessMessage({ amount, balance, ref, duplicate = false, recovered = false } = {}) {
  if (duplicate) return voucherDuplicateMessage({ amount, balance, ref });
  const head = recovered
    ? `ซองนี้รับไว้จากรอบก่อน เติมเงินเข้ากระเป๋าให้ครบแล้ว ${fmtBaht(amount)}`
    : `เงินเข้าจริงแล้ว เติมเข้ากระเป๋า ${fmtBaht(amount)}`;
  const parts = [head];
  if (balance !== undefined && balance !== null && Number.isFinite(Number(balance))) {
    parts.push(`ยอดคงเหลือ ${fmtBaht(balance)}`);
  }
  if (ref) parts.push(`เลขรายการเติมเงิน ${clean(ref, 40)}`);
  parts.push('ยอดนี้ใช้ซื้อของในหน้าร้านได้เลย เลือกสินค้าแล้วจ่ายด้วยยอดกระเป๋า');
  return parts.join(' ');
}

// บรรทัดยศเซิร์ฟหลัก: มอบตรงใน Discord ยืนยันได้ว่าได้ยศแล้ว
// ส่งคำสั่งผ่านบอทจากเว็บ บอกว่าส่งให้แล้วและเช็กตรงไหน ไม่พูดเกินจริง
function mainGuildRoleLine({ roleTitle, guildName, confirmed = false, pending = false } = {}) {
  const role = clean(roleTitle) || 'ลูกค้า';
  const guild = clean(guildName) || 'เซิร์ฟหลักของร้าน';
  if (confirmed) return `ได้ยศ ${role} ในเซิร์ฟหลัก ${guild} แล้ว เข้าเซิร์ฟหลักแล้วใช้ห้องและสิทธิ์ของยศนี้ได้เลย`;
  if (pending) return `ยศ ${role} ในเซิร์ฟหลัก ${guild} ยังมอบให้ไม่ได้ตอนนี้ ทีมงานจะตามมอบให้ ทักแอดมินพร้อมเลขออเดอร์ได้เลยถ้ารอนาน`;
  return `ส่งคำสั่งมอบยศ ${role} ในเซิร์ฟหลัก ${guild} ให้แล้ว เข้าเซิร์ฟหลักเช็กยศได้เลย ถ้ายังไม่เห็นยศ ทักแอดมินพร้อมเลขออเดอร์`;
}

// จ่ายออเดอร์ด้วยซองสำเร็จ: เงินเข้าจริง สิทธิ์ออกแล้ว ใช้ตรงไหน ได้ยศอะไร
function voucherOrderSuccessMessage({
  amount,
  orderRef,
  title,
  stillDue = 0,
  excess = 0,
  dueBefore = 0,
  entitlementLabel = '',
  whereUse = '',
  roleLines = [],
  entitlementErrors = [],
  duplicate = false
} = {}) {
  if (duplicate) {
    return `ซองนี้จ่ายออเดอร์ ${clean(orderRef, 40)} ไปแล้ว ไม่ได้หักเงินซ้ำ สิทธิ์กับยศของใบนี้ออกไปตั้งแต่รอบก่อนแล้ว เช็กของที่ซื้อได้ที่หน้าออเดอร์หรือใน Discord เซิร์ฟหลัก`;
  }
  if (Number(stillDue) > 0) {
    return voucherAmountMismatchMessage({ amountReceived: amount, dueBefore, stillDue, orderRef });
  }
  const parts = [`เงินเข้าจริงแล้ว ${fmtBaht(amount)}`];
  if (orderRef) parts.push(`ออเดอร์ ${clean(orderRef, 40)} จ่ายครบแล้ว`);
  if (title) parts.push(clean(title, 80));
  if (entitlementErrors && entitlementErrors.length) {
    parts.push('สิทธิ์ยังเปิดไม่ครบ ทีมงานกำลังตามเปิดให้ ไม่ต้องจ่ายซ้ำ ทักแอดมินพร้อมเลขออเดอร์ได้เลยถ้ารอนาน');
  } else if (entitlementLabel) {
    parts.push(`สิทธิ์ออกแล้ว ${clean(entitlementLabel, 120)}`);
  } else {
    parts.push('ของที่ซื้อออกให้แล้ว');
  }
  if (whereUse) parts.push(clean(whereUse, 200));
  for (const line of roleLines || []) {
    if (line) parts.push(clean(line, 240));
  }
  if (Number(excess) > 0) {
    parts.push(`ยอดเกินราคามา ${fmtBaht(excess)} ส่วนที่เกินยังอยู่ในออเดอร์ใบนี้ ทักแอดมินพร้อมเลขออเดอร์เพื่อจัดการยอดเกินให้ได้เลย`);
  }
  return parts.join(' ');
}

module.exports = {
  fmtBaht,
  voucherNoPayoutMessage,
  voucherFailMessage,
  voucherDuplicateMessage,
  voucherAmountMismatchMessage,
  voucherTopupSuccessMessage,
  voucherOrderSuccessMessage,
  mainGuildRoleLine
};
