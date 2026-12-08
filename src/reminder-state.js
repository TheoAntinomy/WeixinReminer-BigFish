'use strict';

// Pure reminder policy: coalesce flashes from a single burst, avoid repeating a move.
class ReminderState {
  constructor({ cooldownMs = 2500, random = Math.random } = {}) {
    this.cooldownMs = cooldownMs;
    this.random = random;
    this.lastAt = -Infinity;
    this.lastIndex = -1;
    this.paused = false;
  }

  accept(now, manual = false) {
    if (!manual && (this.paused || now - this.lastAt < this.cooldownMs)) return false;
    this.lastAt = now;
    return true;
  }

  pick(items) {
    if (!items.length) throw new Error('没有可用动画');
    let index = Math.floor(this.random() * items.length);
    if (items.length > 1 && index === this.lastIndex) index = (index + 1) % items.length;
    this.lastIndex = index;
    return items[index];
  }
}

module.exports = { ReminderState };
