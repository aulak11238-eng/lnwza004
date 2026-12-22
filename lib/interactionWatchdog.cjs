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
      if (watchdogDeferred && interaction._watchdogKind === 'deferReply'
        && typeof interaction.editReply === 'function') {
        return interaction.editReply(payload);
      }
      return originalUpdate(payload);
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
    const ack = isComponent && typeof interaction.deferUpdate === 'function'
      ? interaction.deferUpdate()
      : interaction.deferReply?.({ flags: 64 });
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
