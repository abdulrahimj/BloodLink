import { test } from 'node:test';
import assert from 'node:assert/strict';

import { IDLE_LIMIT_MS, isIdle, shouldRecordActivity, shouldRenew } from './idleSession.js';

const NOW = 1_800_000_000_000;
const MIN = 60_000;

test('ten minutes after the last activity, and no sooner, the session is idle', () => {
  assert.equal(IDLE_LIMIT_MS, 10 * MIN);
  assert.equal(isIdle(NOW - 9 * MIN, NOW), false);
  assert.equal(isIdle(NOW - 10 * MIN + 1, NOW), false);
  assert.equal(isIdle(NOW - 10 * MIN, NOW), true);
  assert.equal(isIdle(NOW - 3 * 60 * MIN, NOW), true);
  // A session with no activity recorded (one from before this rule) counts as idle.
  assert.equal(isIdle(null, NOW), true);
  assert.equal(isIdle(Number.NaN, NOW), true);
});

test('activity is written down at most every five seconds', () => {
  assert.equal(shouldRecordActivity(null, NOW), true);
  assert.equal(shouldRecordActivity(NOW - 4_999, NOW), false);
  assert.equal(shouldRecordActivity(NOW - 5_000, NOW), true);
});

test('a token is renewed a minute after it arrived, and only after activity since', () => {
  const arrived = NOW - 2 * MIN;
  assert.equal(shouldRenew({ lastActivity: NOW, tokenReceivedAt: arrived, now: NOW }), true);
  // Too fresh: arrived 30 seconds ago.
  assert.equal(shouldRenew({ lastActivity: NOW, tokenReceivedAt: NOW - 30_000, now: NOW }), false);
  // No activity since it arrived: an idle page never renews, so its token runs out on the server too.
  assert.equal(shouldRenew({ lastActivity: arrived - 1, tokenReceivedAt: arrived, now: NOW }), false);
  assert.equal(shouldRenew({ lastActivity: null, tokenReceivedAt: arrived, now: NOW }), false);
  // One at a time, and a failed one is retried after 30 seconds.
  assert.equal(shouldRenew({ lastActivity: NOW, tokenReceivedAt: arrived, now: NOW, renewing: true }), false);
  assert.equal(shouldRenew({ lastActivity: NOW, tokenReceivedAt: arrived, now: NOW, lastRenewAttempt: NOW - 10_000 }), false);
  assert.equal(shouldRenew({ lastActivity: NOW, tokenReceivedAt: arrived, now: NOW, lastRenewAttempt: NOW - 30_000 }), true);
  // A token whose arrival was never recorded is renewed at the first activity.
  assert.equal(shouldRenew({ lastActivity: NOW, tokenReceivedAt: null, now: NOW }), true);
});
