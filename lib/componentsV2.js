// ตัวแปลงแผงเป็น Components V2 ตัวจริงอยู่ฝั่งบอท (bot/componentsV2.js)
// ไฟล์นี้เปิดให้ฝั่งเว็บใช้ตัวเดียวกัน เช่น ส่งผ่าน webhook จะได้หน้าตา
// แผงตรงกันทั้งสองทาง ไม่ต้องเขียนตัวแปลงซ้ำสองที่แล้วเพี้ยนกันทีหลัง
import converter from '../bot/componentsV2.js';

export const IS_COMPONENTS_V2 = converter.IS_COMPONENTS_V2;
export const toComponentsV2 = converter.toComponentsV2;
export const installComponentsV2 = converter.installComponentsV2;
export const countComponents = converter.countComponents;
export const textCharsOf = converter.textCharsOf;
export const isV2Message = converter.isV2Message;
export default converter;
