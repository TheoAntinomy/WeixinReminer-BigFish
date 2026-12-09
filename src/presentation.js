'use strict';

function number(value, fallback, min, max) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback;
}
function normalizeAppearance(input = {}, defaults = {}) {
  return {
    width: Math.round(number(input.width, number(defaults.width, 360, 160, 900), 160, 900)),
    bubbleWidth: Math.round(number(input.bubbleWidth, number(defaults.bubbleWidth, 300, 180, 760), 180, 760)),
    fontSize: Math.round(number(input.fontSize, number(defaults.fontSize, 16, 12, 36), 12, 36)),
    bubbleGap: Math.round(number(input.bubbleGap, number(defaults.bubbleGap, 10, 0, 100), 0, 100)),
    durationMs: Math.round(number(input.durationMs, number(defaults.durationMs, 8500, 3000, 30000), 3000, 30000)),
    fadeMs: Math.round(number(input.fadeMs, number(defaults.fadeMs, 500, 150, 2000), 150, 2000)),
    position: input.position && Number.isFinite(input.position.x) && Number.isFinite(input.position.y)
      ? { x: Math.round(input.position.x), y: Math.round(input.position.y) } : null
  };
}
function windowSize(settings) {
  const bubbleHeight = Math.ceil(settings.fontSize * 1.5 * 2 + 34);
  return { width: Math.max(settings.width, settings.bubbleWidth) + 32, height: Math.round(settings.width * 9 / 16) + bubbleHeight + settings.bubbleGap + 30 };
}
function clampBounds(bounds, area) {
  const width = Math.min(bounds.width, area.width);
  const height = Math.min(bounds.height, area.height);
  return {
    x: Math.round(Math.max(area.x, Math.min(bounds.x, area.x + area.width - width))),
    y: Math.round(Math.max(area.y, Math.min(bounds.y, area.y + area.height - height))),
    width: Math.round(width), height: Math.round(height)
  };
}
function sanitizeSender(value) {
  if (typeof value !== 'string') return '';
  const sender = value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim();
  return Array.from(sender).slice(0, 48).join('');
}
function reminderText({ manual, source, sender }) {
  if (source === 'wechat-connected') return '已随微信启动 · 大肥鱼提醒已连接';
  if (source === 'appearance') return '拖动大肥鱼换个位置 · 设置自动保存';
  if (manual) return '（测试好友）来找你了';
  const name = sanitizeSender(sender);
  return name ? `（${name}）来找你了` : '有人来找你了 · 微信有新消息';
}
const INCOMING_SOURCES = new Set(['main-unread-increase', 'tray-unread-increase', 'wechat-notification', 'wechat-notification-show', 'incoming-notification', 'session-unread-increase', 'flash-with-storage']);
function isIncomingEvent(event) {
  return event && event.type === 'message' && event.incoming === true && INCOMING_SOURCES.has(event.source);
}
module.exports = { normalizeAppearance, windowSize, clampBounds, sanitizeSender, reminderText, isIncomingEvent };
