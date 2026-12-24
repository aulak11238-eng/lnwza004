import path from 'node:path';

// ข้อมูลจริง (ออเดอร์ ยอดกระเป๋า ค่าตั้งค่าเซิร์ฟ) อยู่ในโฟลเดอร์ข้อมูล
// โฟลเดอร์นี้ไม่ได้อยู่ใน Git ถ้าเครื่องที่เผยแพร่สร้างพื้นที่ใหม่ทุกครั้ง
// หรือย้ายไปเครื่องใหม่โดยไม่ย้ายโฟลเดอร์ตาม ระบบจะเปิดฐานว่างขึ้นมา
// เงียบ ๆ หลังบ้านเลยเห็นยอดและออเดอร์เป็นศูนย์เหมือนข้อมูลโดนลบ
// โมดูลนี้แยกให้ชัดว่าโฟลเดอร์ข้อมูลอยู่ตรงไหน เป็นฐานใหม่หรือฐานเดิม
// และเตือนดัง ๆ แทนการปล่อยให้เจ้าของร้านเดาเองว่าข้อมูลหายไปไหน

function isPathInside(child, parent) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

export function assessDataPersistence({
  appRootDir,
  dataDir,
  configuredDir = '',
  dbExistedBefore = false,
  counts = {}
} = {}) {
  const resolvedDataDir = path.resolve(String(dataDir || '.'));
  const insideAppDir = appRootDir ? isPathInside(resolvedDataDir, appRootDir) : false;
  const persistentDirConfigured = Boolean(String(configuredDir || '').trim()) && !insideAppDir;
  const cleanCounts = {
    orders: Math.max(0, Number(counts.orders) || 0),
    walletAccounts: Math.max(0, Number(counts.walletAccounts) || 0),
    guildWalletAccounts: Math.max(0, Number(counts.guildWalletAccounts) || 0),
    guildSettings: Math.max(0, Number(counts.guildSettings) || 0)
  };
  const hasData = Object.values(cleanCounts).some(n => n > 0);
  const freshDatabase = !dbExistedBefore && !hasData;
  const warnings = [];
  if (freshDatabase) {
    warnings.push('ฐานข้อมูลนี้เป็นฐานใหม่ ไม่มีออเดอร์และยอดกระเป๋าเดิม ถ้าเคยมีข้อมูลมาก่อน แปลว่าโฟลเดอร์ข้อมูลเดิมไม่ได้ย้ายตามมา ให้กู้จากไฟล์สำรองเข้ารหัสในหลังบ้านหรือชี้ MEOVV_XM_DATA_DIR ไปโฟลเดอร์ข้อมูลเดิม');
  }
  if (insideAppDir) {
    warnings.push('โฟลเดอร์ข้อมูลยังอยู่ในตัวแอป เผยแพร่รุ่นใหม่หรือย้ายเครื่องแล้วข้อมูลอาจหายทั้งก้อน ให้ตั้ง MEOVV_XM_DATA_DIR ชี้ไปพื้นที่เก็บถาวรนอกตัวแอป');
  } else if (!String(configuredDir || '').trim()) {
    warnings.push('ยังไม่ได้ตั้ง MEOVV_XM_DATA_DIR โฟลเดอร์ข้อมูลจึงผูกกับที่อยู่ตั้งต้นของเครื่องนี้');
  }
  // ขั้นเจ้าของทำเองที่โฮสต์ โค้ดเชื่อมพื้นที่เก็บถาวรแทนเจ้าของไม่ได้
  // ไม่ใส่ค่าเส้นทางหรือรหัสลับไว้ในข้อความนี้
  const ownerStepsTh = persistentDirConfigured ? [] : [
    'ที่โฮสต์ของเว็บ สร้างหรือเชื่อมพื้นที่เก็บถาวร (persistent disk/volume) ให้แอปนี้ก่อน โค้ดสร้างแทนไม่ได้',
    'ตั้งตัวแปร MEOVV_XM_DATA_DIR ในที่เก็บค่าของโฮสต์ ให้ชี้ไปจุดเชื่อมพื้นที่เก็บถาวรนั้น ต้องเป็นเส้นทางเต็มนอกโฟลเดอร์แอป เส้นทางสัมพัทธ์หรือชี้กลับเข้าโฟลเดอร์แอปยังเสี่ยงเหมือนเดิม',
    'ย้ายโฟลเดอร์ข้อมูลเดิมไปพื้นที่เก็บถาวร หรือกู้จากไฟล์สำรองเข้ารหัสที่ดาวน์โหลดไว้ ห้ามเปิดร้านรับออเดอร์ใหม่ทับฐานว่างถ้ายังมีข้อมูลเดิมให้กู้',
    'เริ่มระบบใหม่ แล้วกลับมาดูแถบนี้ ต้องหายไปและจำนวนออเดอร์กับยอดกระเป๋ายังอยู่ครบ',
    'พอข้อมูลอยู่ถาวรแล้ว เปิด MEOVV_REQUIRE_PERSISTENT_DATA=1 ไว้ ระบบจะหยุดเริ่มแทนการเปิดฐานว่างเงียบ ๆ ถ้าพื้นที่เก็บหลุด'
  ];
  if (freshDatabase) {
    ownerStepsTh.unshift('ฐานนี้เป็นฐานใหม่ ระบบไม่รู้ยอดและออเดอร์เก่าและจะไม่แต่งตัวเลขเดิมกลับมาให้ กู้ได้จากไฟล์สำรองหรือโฟลเดอร์ข้อมูลเดิมเท่านั้น');
  }
  return {
    ownerStepsTh,
    dataDir: resolvedDataDir,
    insideAppDir,
    persistentDirConfigured,
    dbExistedBefore: Boolean(dbExistedBefore),
    freshDatabase,
    hasData,
    counts: cleanCounts,
    warnings
  };
}

// โหมดบังคับสำหรับเครื่องใช้งานจริง: โฟลเดอร์ข้อมูลไม่ถาวรคือหยุดเริ่ม
// ดีกว่าเปิดร้านด้วยฐานว่างแล้วรับออเดอร์ทับข้อมูลเดิมที่ยังกู้ได้
export function assertPersistentDataDir({
  appRootDir,
  dataDir,
  configuredDir = '',
  requirePersistent = false
} = {}) {
  if (!requirePersistent) return true;
  const health = assessDataPersistence({ appRootDir, dataDir, configuredDir, dbExistedBefore: true });
  if (!health.persistentDirConfigured) {
    throw new Error(
      'หยุดเริ่มระบบ: เปิดโหมดบังคับข้อมูลถาวรไว้ แต่โฟลเดอร์ข้อมูลยังอยู่ในตัวแอปหรือยังไม่ได้ตั้ง MEOVV_XM_DATA_DIR '
      + 'ให้ตั้ง MEOVV_XM_DATA_DIR ชี้ไปพื้นที่เก็บถาวรนอกตัวแอปก่อน แล้วค่อยเริ่มระบบใหม่ ข้อมูลเดิมยังไม่ถูกแตะ'
    );
  }
  return true;
}
