import assert from 'node:assert/strict';
import test from 'node:test';
import { appendEventToSession } from '../src/lib/session-events.mjs';
import { canLoadDashboardData } from '../src/lib/dashboard-load.mjs';

test('appends an event to campaign detail sessions whose events were omitted', () => {
  const event = {
    id: 'event-1',
    sessionId: 'session-1',
    kind: 'note',
    text: 'Resumo da sessão',
    createdBy: { id: 'gm-1', displayName: 'Mestre' },
    createdAt: '2027-01-01T12:00:00.000Z',
  };
  const campaignDetailSession = {
    id: 'session-1',
    campaignId: 'campaign-1',
    startedAt: '2027-01-01T10:00:00.000Z',
    endedAt: null,
    status: 'active',
    createdBy: { id: 'gm-1', displayName: 'Mestre' },
  };

  assert.deepEqual(appendEventToSession(campaignDetailSession, event).events, [event]);
});

test('does not restart dashboard requests after logout cleared the abort controller', () => {
  const loadEnabled = false;
  const clearedControllerSignal = undefined;

  assert.equal(canLoadDashboardData(loadEnabled, clearedControllerSignal), false);
  assert.equal(canLoadDashboardData(true, undefined), true);
});
