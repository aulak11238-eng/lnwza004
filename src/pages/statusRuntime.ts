// รุ่นเว็บ รุ่นบอทตัวที่ตอบ และรหัสเครื่อง สำหรับหน้า /status
// ชุดเดียวกับที่แผงหลักใน Discord โชว์ เทียบกันได้เลยว่าตรงรุ่นไหม
// มีบอทตัวเก่าค้างอยู่หรือเปล่า

export interface StatusRuntime {
  appVersion?: string | null;
  botVersion?: string | null;
  instanceId?: string | null;
  versionMatch?: boolean | null;
  botOnline?: boolean;
}

export interface RuntimeSummary {
  webVersion: string;
  botVersion: string;
  instanceId: string;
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
  const botVersion = cleanVersion(runtime?.botVersion);
  const instanceId =
    typeof runtime?.instanceId === 'string' ? runtime.instanceId.trim().slice(0, 16) : '';

  // ตัดสินจากเลขรุ่นจริงที่เห็น ไม่เชื่อธงอย่างเดียว ธงกับเลขขัดกัน
  // เมื่อไรให้เลขรุ่นชนะ คนอ่านจะได้เห็นตรงกับที่โชว์
  let match: RuntimeSummary['match'] = 'unknown';
  if (webVersion && botVersion) {
    match = webVersion === botVersion ? 'match' : 'mismatch';
  } else if (runtime?.versionMatch === false && botVersion) {
    match = 'mismatch';
  }

  const warningTh =
    match === 'mismatch'
      ? `รุ่นเว็บกับรุ่นบอทไม่ตรงกัน เว็บรุ่น ${webVersion || 'ไม่ทราบ'} บอทรุ่น ${botVersion}` +
        `${instanceId ? ` เครื่อง ${instanceId}` : ''} อาจมีบอทตัวเก่าค้างอยู่ ` +
        'รอสักครู่แล้วกดโหลดใหม่ ถ้ายังไม่ตรงกันให้รีสตาร์ทบอทหนึ่งรอบ'
      : '';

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
    match,
    warningTh,
    lineTh: parts.join(' · ')
  };
}
