'use strict';

// ตัวเฝ้าตอบปุ่ม: Discord ให้เวลาตอบครั้งแรก 3 วินาที ตัวจัดการบางตัว
// รอโฮสต์หรือสแกนห้องนานกว่านั้นเป็นครั้งคราว คนกดเลยเห็นโต้ตอบ
// ล้มเหลวทั้งที่งานเดินต่อ ตัวเฝ้ารอ 2 วินาที ถ้ายังไม่มีใครตอบและไม่ได้
// เปิดหน้าต่างกรอกข้อมูล ตอบรับให้ก่อน คำตอบจริงที่ตามมาถูกส่งต่อให้เอง
// ปุ่ม/เมนูตอบรับแบบแก้แผงเดิม คำสั่ง/ส่งฟอร์มตอบรับแบบเห็นเฉพาะคนกด

function armInteractionWatchdog(interaction, { delayMs = 2000, modalShown = () => false } = {}) {
  if (!interaction) return () => {};
  let watchdogDeferred = false;
  let finished = false;

  const originalReply = typeof interaction.reply === 'function'
    ? interaction.reply.bind(interaction) : null;
  if (originalReply) {
    interaction.reply = async payload => {
      if (watchdogDeferred) {
        // ตัวเฝ้าตอบรับไปแล้ว คำตอบจริงส่งเป็นข้อความตามหรือแก้ใบเดิม
        if (interaction._watchdogKind === 'deferReply'
          && typeof interaction.editReply === 'function') {
          return interaction.editReply(payload);
        }
        if (typeof interaction.followUp === 'function') {
          return interaction.followUp(payload);
        }
      }
      return originalReply(payload);
    };
  }
  const originalUpdate = typeof interaction.update === 'function'
    ? interaction.update.bind(interaction) : null;
  if (originalUpdate) {
    interaction.update = async payload => {
      if (watchdogDeferred && typeof interaction.editReply === 'function') {
        return interaction.editReply(payload);
      }
      return originalUpdate(payload);
    };
  }
  // ตัวเฝ้าตอบรับแทนแล้ว ตัวจัดการที่เรียก defer ซ้ำต้องไม่พัง
  // เดิม deferUpdate/deferReply ไม่ถูกห่อ discord.js โยน
  // InteractionAlreadyReplied นอก try ของปุ่มตั้งค่าทั้งหมด
  // งานเลยไม่เคยเริ่มและไม่มีบันทึกผล ทั้งที่คนกดเห็นแค่เงียบ
  const originalDefers = {};
  for (const method of ['deferUpdate', 'deferReply']) {
    if (typeof interaction[method] !== 'function') continue;
    const originalDefer = interaction[method].bind(interaction);
    originalDefers[method] = originalDefer;
    interaction[method] = async opts => {
      if (watchdogDeferred || interaction.deferred || interaction.replied) {
        // ตัวเฝ้าตอบแบบแก้แผงเดิม แต่ตัวจัดการขอตอบเฉพาะคนกด
        // จำไว้ให้ editReply ส่งเป็นข้อความตามเฉพาะคนกดแทน
        // ไม่แก้ทับแผงหลักด้วยข้อความผลลัพธ์
        if (method === 'deferReply' && interaction._watchdogKind === 'deferUpdate') {
          interaction._watchdogWantedEphemeral = true;
        }
        return null;
      }
      return originalDefer(opts);
    };
  }
  const originalEditReply = typeof interaction.editReply === 'function'
    ? interaction.editReply.bind(interaction) : null;
  if (originalEditReply) {
    interaction.editReply = async payload => {
      if (interaction._watchdogWantedEphemeral
        && typeof interaction.followUp === 'function') {
        const next = typeof payload === 'string'
          ? { content: payload, flags: 64 }
          : { ...payload, flags: payload?.flags ?? 64 };
        return interaction.followUp(next);
      }
      return originalEditReply(payload);
    };
  }

  const timer = setTimeout(() => {
    if (finished || interaction.replied || interaction.deferred || modalShown()) return;
    const isComponent = Boolean(interaction.isButton?.()
      || interaction.isStringSelectMenu?.()
      || interaction.isChannelSelectMenu?.()
      || interaction.isRoleSelectMenu?.()
      || interaction.isUserSelectMenu?.());
    watchdogDeferred = true;
    interaction._watchdogDeferred = true;
    interaction._watchdogKind = isComponent ? 'deferUpdate' : 'deferReply';
    // เรียกตัวจริง ไม่ผ่านตัวห่อที่กัน defer ซ้ำ ไม่งั้นตัวเฝ้า
    // ตั้งธงตอบแล้วก่อนเรียก ตัวห่อเลยกลืนการตอบรับของตัวเอง
    const ack = isComponent && originalDefers.deferUpdate
      ? originalDefers.deferUpdate()
      : originalDefers.deferReply?.({ flags: 64 });
    Promise.resolve(ack).catch(() => {
      watchdogDeferred = false;
      interaction._watchdogDeferred = false;
    });
  }, delayMs);
  timer.unref?.();

  return () => {
    finished = true;
    clearTimeout(timer);
  };
}

module.exports = { armInteractionWatchdog };
