// รุ่นเว็บ รุ่นบอทตัวที่ตอบ และรหัสเครื่อง สำหรับหน้า /status
// ชุดเดียวกับที่แผงหลักใน Discord โชว์ เทียบกันได้เลยว่าตรงรุ่นไหม
// มีบอทตัวเก่าค้างอยู่หรือเปล่า

export interface StatusRuntime {
  appVersion?: string | null;
  botVersion?: string | null;
  instanceId?: string | null;
  versionMatch?: boolean | null;
  leaseOwner?: boolean | null;
  leaseHolderInstanceId?: string | null;
  leaseHolderVersion?: string | null;
  answeringInstanceId?: string | null;
  ownInstanceId?: string | null;
  leaseFresh?: boolean | null;
  leaseKnown?: boolean | null;
  botOnline?: boolean;
}

export interface RuntimeSummary {
  webVersion: string;
  botVersion: string;
  /** รหัสเครื่องบอทตัวที่ตอบจริง ตัวเดียวกับที่แผงหลักโชว์ */
  instanceId: string;
  /** รหัสเครื่องเว็บหน้านี้ ต่างจากตัวที่ตอบเมื่อบอทอีกเครื่องถือสิทธิ์ */
  ownInstanceId: string;
  /** ตรงรุ่น / ไม่ตรงรุ่น / ยังเทียบไม่ได้เพราะบอทยังไม่รายงานรุ่น */
  match: 'match' | 'mismatch' | 'unknown';
  /** ข้อความเตือนเมื่อรุ่นไม่ตรง ว่างเมื่อไม่มีอะไรต้องเตือน */
  warningTh: string;
  /** บรรทัดสรุปสั้นใต้หัวข้อสถานะ */
  lineTh: string;
}

function cleanVersion(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 16) : '';
}

export function summarizeRuntime(
  runtime: StatusRuntime | null | undefined,
  fallbackWebVersion = ''
): RuntimeSummary {
  const webVersion = cleanVersion(runtime?.appVersion) || cleanVersion(fallbackWebVersion);
  const holderId =
    typeof runtime?.leaseHolderInstanceId === 'string'
      ? runtime.leaseHolderInstanceId.trim().slice(0, 16) : '';
  const holderVersion = cleanVersion(runtime?.leaseHolderVersion);
  const ownInstanceId =
    (typeof runtime?.ownInstanceId === 'string' && runtime.ownInstanceId.trim()
      ? runtime.ownInstanceId.trim()
      : typeof runtime?.instanceId === 'string' ? runtime.instanceId.trim() : ''
    ).slice(0, 16);
  // รหัสที่โชว์ต้องเป็นตัวที่ตอบจริง เจ้าของสิทธิ์ตอบปุ่มที่ยังสดคือ
  // ตัวนั้น แผงหลักใน Discord โชว์เลขเดียวกัน เทียบกันได้ตรง ๆ
  // เดิมโชว์เลขเครื่องเว็บหน้านี้ พอบอทอีกเครื่องถือสิทธิ์ เลขเลย
  // ไม่ตรงแผงหลักและดูเหมือนเปลี่ยนไปเรื่อยทั้งที่ตัวตอบยังตัวเดิม
  const answeringId =
    (typeof runtime?.answeringInstanceId === 'string' && runtime.answeringInstanceId.trim()
      ? runtime.answeringInstanceId.trim()
      : runtime?.leaseFresh && holderId ? holderId
      : typeof runtime?.instanceId === 'string' ? runtime.instanceId.trim() : ''
    ).slice(0, 16);
  const instanceId = answeringId;
  const botVersion = cleanVersion(runtime?.botVersion)
    || (runtime?.leaseFresh ? holderVersion : '');

  // ตัดสินจากเลขรุ่นจริงที่เห็น ไม่เชื่อธงอย่างเดียว ธงกับเลขขัดกัน
  // เมื่อไรให้เลขรุ่นชนะ คนอ่านจะได้เห็นตรงกับที่โชว์
  let match: RuntimeSummary['match'] = 'unknown';
  if (webVersion && botVersion) {
    match = webVersion === botVersion ? 'match' : 'mismatch';
  } else if (runtime?.versionMatch === false && botVersion) {
    match = 'mismatch';
  }

  // เจ้าของสิทธิ์ตอบปุ่มไม่ใช่เครื่องนี้ แปลว่ามีบอทอีกตัวถือสิทธิ์อยู่
  // แผงหลักใน Discord โชว์รหัสเครื่องของตัวนั้น หน้านี้โชว์เลขเดียวกัน
  const leaseWarningTh =
    holderId && ownInstanceId && holderId !== ownInstanceId
      ? `มีบอทอีกตัวถือสิทธิ์ตอบปุ่มอยู่ (รุ่น ${holderVersion || botVersion || 'ไม่ทราบ'} เครื่อง ${holderId}) ` +
        `เครื่องบนหน้านี้คือ ${ownInstanceId} แผงหลักใน Discord ต้องโชว์เครื่อง ${holderId} ` +
        'ถ้าแผงโชว์เลขอื่นอีก แปลว่ายังมีบอทตัวเก่าค้างอยู่คนละเครื่องหรือคนละฐานข้อมูล ' +
        'ระบบฝั่งนี้ปิดตัวนั้นให้ไม่ได้ ต้องปิดโปรเซสตัวเก่าที่โฮสต์หรือเปลี่ยนกุญแจบอท'
      : runtime?.leaseOwner === false
        ? 'บอทเครื่องนี้ไม่ได้ถือสิทธิ์ตอบปุ่ม กำลังรอรับช่วงต่อจากบอทอีกตัว ปุ่มใน Discord ให้ตัวที่ถือสิทธิ์ตอบตัวเดียว'
        : runtime?.leaseKnown === false
          ? 'เครื่องนี้ไม่มีฐานกลางให้ตัดสินสิทธิ์ตอบปุ่ม ถ้ามีบอทอีกตัวใช้กุญแจเดียวกันอยู่คนละเครื่อง ระบบฝั่งนี้กันตัวซ้ำให้ไม่ได้ ต้องปิดตัวเก่าที่โฮสต์หรือเปลี่ยนกุญแจบอท'
          : '';
  const warningTh = leaseWarningTh || (
    match === 'mismatch'
      ? `รุ่นเว็บกับรุ่นบอทไม่ตรงกัน เว็บรุ่น ${webVersion || 'ไม่ทราบ'} บอทรุ่น ${botVersion}` +
        `${instanceId ? ` เครื่อง ${instanceId}` : ''} อาจมีบอทตัวเก่าค้างอยู่ ` +
        'รอสักครู่แล้วกดโหลดใหม่ ถ้ายังไม่ตรงกันให้รีสตาร์ทบอทหนึ่งรอบ'
      : '');

  const parts = [
    webVersion ? `เว็บรุ่น ${webVersion}` : '',
    botVersion ? `บอทรุ่น ${botVersion}` : 'บอทยังไม่รายงานรุ่น',
    instanceId ? `เครื่อง ${instanceId}` : 'ยังไม่มีรหัสเครื่อง',
    match === 'match' ? 'รุ่นตรงกัน' : ''
  ].filter(Boolean);

  return {
    webVersion,
    botVersion,
    instanceId,
    ownInstanceId,
    match,
    warningTh,
    lineTh: parts.join(' · ')
  };
}
