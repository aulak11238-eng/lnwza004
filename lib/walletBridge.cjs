'use strict';
// walletBridge.cjs — โอนเงินจากกระเป๋าเว็บ (ร้านหลัก) เข้ากระเป๋าเซิร์ฟ
//
// ทำไมมีสองกระเป๋า: กระเป๋าเว็บคือเงินที่เติมเข้าร้านหลัก ใช้จ่ายหน้าร้าน
// กับตะกร้าใน Discord ส่วนกระเป๋าเซิร์ฟคือเงินของเซิร์ฟนั้น ใช้ซื้อยศในเซิร์ฟ
// เดิมสองยอดแยกกันเฉย ๆ ไม่มีทางโอน เงินฝั่งเว็บเลยค้างใช้ซื้อยศไม่ได้
// ตัวนี้เปิดทางโอนทางเดียว เว็บ -> เซิร์ฟ ในธุรกรรม SQLite เดียว:
// หักฝั่งเว็บกับเข้าฝั่งเซิร์ฟสำเร็จพร้อมกันหรือพังพร้อมกัน ไม่มีเงินหายกลางทาง
// โอนกลับเซิร์ฟ -> เว็บไม่เปิด เพราะเงินในกระเป๋าเซิร์ฟเป็นยอดของเซิร์ฟนั้น
// ดึงออกไปใช้จ่ายร้านหลักจะทำให้เจ้าของเซิร์ฟเสียยอดโดยไม่มีของแลก
// ประวัติเงินเขียนทั้งสองฝั่งพร้อมเลขอ้างอิงเดียวกัน เจ้าของร้านไล่ยอดได้

const { createWalletLedger } = require('./walletLedger.cjs');
const { createGuildWalletLedger } = require('./guildWalletLedger.cjs');

const DISCORD_ID_RE = /^\d{15,22}$/;
const toThb = satang => Math.round(Number(satang || 0)) / 100;

function createWalletBridge({ db, dataDir } = {}) {
  if (!db || typeof db.prepare !== 'function') throw new Error('createWalletBridge ต้องได้รับ db (node:sqlite)');
  if (!dataDir) throw new Error('createWalletBridge ต้องได้รับ dataDir');
  // สองบัญชีต้องอยู่บนการเชื่อมต่อเดียวกัน ถึงจะห่อธุรกรรมเดียวได้
  const web = createWalletLedger({ db, dataDir });
  const guild = createGuildWalletLedger({ db, dataDir });

  function cleanIds(guildId, userId) {
    const cleanGuild = String(guildId || '').trim();
    const cleanUser = String(userId || '').trim();
    if (!DISCORD_ID_RE.test(cleanGuild) || !DISCORD_ID_RE.test(cleanUser)) {
      throw new Error('ข้อมูลเซิร์ฟเวอร์หรือบัญชีไม่ถูกต้อง');
    }
    return { guildId: cleanGuild, userId: cleanUser };
  }

  function balances({ guildId, userId } = {}) {
    const ids = cleanIds(guildId, userId);
    web.migrateFromJsonIfNeeded();
    guild.migrateFromJsonIfNeeded();
    const webSatang = web.getBalanceSatang(ids.userId);
    const guildSatang = guild.getBalanceSatang(ids.guildId, ids.userId);
    return {
      webBalance: toThb(webSatang),
      guildBalance: toThb(guildSatang),
      webSatang,
      guildSatang
    };
  }

  // idempotencyKey ต้องมาจากการกดครั้งนั้น (เช่น เลข interaction)
  // กดซ้ำหรือส่งซ้ำด้วยคีย์เดิม โอนรอบเดียวแล้วคืนยอดปัจจุบัน
  function transferWebToGuild({ guildId, userId, amountSatang, idempotencyKey = '' } = {}) {
    const ids = cleanIds(guildId, userId);
    const amount = Math.round(Number(amountSatang));
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new Error('ใส่จำนวนเงินที่จะโอนให้ถูกหน่อย');
    }
    const key = String(idempotencyKey || '').trim().slice(0, 120);
    if (!key) throw new Error('รายการโอนต้องมีรหัสกันโอนซ้ำ');
    web.migrateFromJsonIfNeeded();
    guild.migrateFromJsonIfNeeded();

    const wasInTransaction = Boolean(db.isTransaction);
    const run = () => {
      const debit = web.applyDelta({
        userId: ids.userId,
        deltaSatang: -amount,
        kind: 'transfer_to_guild',
        ref: ids.guildId,
        note: 'โอนจากกระเป๋าเว็บเข้ากระเป๋าเซิร์ฟ',
        idempotencyKey: `xfer-out:${key}`
      });
      const credit = guild.applyDelta({
        guildId: ids.guildId,
        userId: ids.userId,
        deltaSatang: amount,
        kind: 'transfer_from_web',
        ref: 'web-wallet',
        note: 'โอนจากกระเป๋าเว็บเข้ากระเป๋าเซิร์ฟ',
        idempotencyKey: `xfer-in:${key}`
      });
      return { debit, credit };
    };

    let out;
    if (wasInTransaction) {
      out = run();
    } else {
      db.exec('BEGIN IMMEDIATE');
      try {
        out = run();
        db.exec('COMMIT');
      } catch (err) {
        try { db.exec('ROLLBACK'); } catch {}
        throw err;
      }
      // สำเนาไฟล์เขียนหลังธุรกรรมจบเท่านั้น ยอดจริงอยู่ใน SQLite แล้ว
      try { web.writeJsonMirror(); } catch {}
      try { guild.writeJsonMirror(); } catch {}
    }

    const now = balances(ids);
    return {
      amount: toThb(amount),
      duplicate: Boolean(out.debit.duplicate && out.credit.duplicate),
      webBalance: now.webBalance,
      guildBalance: now.guildBalance
    };
  }

  return { balances, transferWebToGuild };
}

module.exports = { createWalletBridge };
