'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ReminderState } = require('../src/reminder-state');

test('first event accepted and flash bursts coalesced', () => {
  const state = new ReminderState({ cooldownMs: 2500 });
  assert.equal(state.accept(0), true);
  assert.equal(state.accept(100), false);
  assert.equal(state.accept(2499), false);
  assert.equal(state.accept(2500), true);
});
test('paused events suppressed but manual demo remains usable', () => {
  const state = new ReminderState();
  state.paused = true;
  assert.equal(state.accept(10), false);
  assert.equal(state.accept(10, true), true);
  state.paused = false;
  assert.equal(state.accept(5000), true);
});
test('manual demo bypasses burst cooldown', () => {
  const state = new ReminderState();
  assert.equal(state.accept(0), true);
  assert.equal(state.accept(1, true), true);
});
test('random selection avoids adjacent repeat, handles one and zero items', () => {
  const state = new ReminderState({ random: () => 0 });
  assert.equal(state.pick(['a', 'b']), 'a');
  assert.equal(state.pick(['a', 'b']), 'b');
  assert.equal(state.pick(['a', 'b']), 'a');
  assert.equal(state.pick(['only']), 'only');
  assert.throws(() => state.pick([]));
});
test('all shipped manifest animations are local nonempty webm assets', () => {
  const root = path.resolve(__dirname, '..');
  const manifest = require('../assets/animations.json');
  assert.equal(manifest.license, 'CC-BY-NC-SA-4.0');
  assert.equal(manifest.animations.length, 106);
  assert.equal(new Set(manifest.animations.map((item) => item.file)).size, 106);
  for (const animation of manifest.animations) {
    assert.match(animation.file, /^animations\/anim-\d{3}\.webm$/);
    const data = fs.readFileSync(path.join(root, 'assets', animation.file));
    assert.ok(data.length > 1000);
    assert.equal(data.subarray(0, 4).toString('hex'), '1a45dfa3');
  }
});
test('renderer has no remote script or media dependency', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
  assert.match(html, /connect-src 'none'/);
  assert.doesNotMatch(html, /(?:src|href)="https?:/);
});
