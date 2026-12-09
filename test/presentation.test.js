'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeAppearance, windowSize, clampBounds, sanitizeSender, reminderText, isIncomingEvent } = require('../src/presentation');

test('appearance bounds and saved position normalize safely', () => {
  const result = normalizeAppearance({ width: 9000, bubbleWidth: 1, fontSize: 80, fadeMs: 0, position: { x: -500, y: 40 } });
  assert.equal(result.width, 900); assert.equal(result.bubbleWidth, 180); assert.equal(result.fontSize, 36); assert.equal(result.fadeMs, 150);
  assert.deepEqual(result.position, { x: -500, y: 40 });
  assert.equal(normalizeAppearance({ position: { x: NaN, y: 0 } }).position, null);
});
test('pet and message sizing are independent and fit full bounds', () => {
  const base = normalizeAppearance();
  const wide = windowSize(normalizeAppearance({ ...base, bubbleWidth: 700 }));
  assert.equal(wide.width, 732);
  assert.equal(windowSize(base).height, wide.height);
  assert.ok(windowSize(normalizeAppearance({ ...base, fontSize: 32 })).height > wide.height);
});
test('restored position is clamped to a present display, including negative coordinates', () => {
  assert.deepEqual(clampBounds({ x: -5000, y: 5000, width: 400, height: 300 }, { x: -1920, y: 0, width: 1920, height: 1080 }), { x: -1920, y: 780, width: 400, height: 300 });
});
test('sender text is plain, bounded, and unknown identities are never invented', () => {
  assert.equal(reminderText({ sender: '小明' }), '（小明）来找你了');
  assert.equal(reminderText({ sender: '' }), '有人来找你了 · 微信有新消息');
  assert.equal(sanitizeSender(' A\u202e\nB '), 'AB');
  assert.equal(Array.from(sanitizeSender('🐳'.repeat(60))).length, 48);
  assert.equal(reminderText({ manual: true }), '（测试好友）来找你了');
});
test('outgoing writes and raw flash never pass the incoming-only UI gate', () => {
  for (const source of ['message-storage-write', 'shell-flash', 'win-event-alert', 'tray-icon-blink']) {
    assert.equal(isIncomingEvent({ type: 'message', source, incoming: true }), false);
  }
  assert.equal(isIncomingEvent({ type: 'message', source: 'session-unread-increase', incoming: true }), true);
  assert.equal(isIncomingEvent({ type: 'message', source: 'session-unread-increase' }), false);
  assert.equal(isIncomingEvent({ type: 'status', source: 'session-unread-increase', incoming: true }), false);
});
