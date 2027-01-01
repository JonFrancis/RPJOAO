import assert from 'node:assert/strict';
import test from 'node:test';
import { sessionElapsedSeconds } from '../src/lib/session-clock.mjs';

test('elapsed time stops at pause and excludes completed pauses', () => {
  assert.equal(sessionElapsedSeconds('2027-01-01T00:00:00.000Z', null, Date.parse('2027-01-01T00:03:00.000Z'), '2027-01-01T00:02:00.000Z', 30), 90);
});

test('elapsed time after resume excludes accumulated paused seconds', () => {
  assert.equal(sessionElapsedSeconds('2027-01-01T00:00:00.000Z', null, Date.parse('2027-01-01T00:03:00.000Z'), null, 30), 150);
});

test('ended session duration excludes completed pauses', () => {
  assert.equal(sessionElapsedSeconds('2027-01-01T00:00:00.000Z', '2027-01-01T00:03:00.000Z', Date.now(), null, 30), 150);
});

test('invalid time bounds return null', () => {
  assert.equal(sessionElapsedSeconds('bad', '2027-01-01T00:03:00.000Z'), null);
});
