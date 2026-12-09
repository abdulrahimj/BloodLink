import { test } from 'node:test';
import assert from 'node:assert/strict';

import { manageAccountOptions, resetConfirmationText, suspendConfirmationText, facilityMoveSummary } from './manageAccount.js';

const ME = 'admin-me';
const account = (overrides) => ({ id: 'u1', fullName: 'Aminata Sesay', phone: '+23276900005', role: 'DONOR',
  status: 'ACTIVE', ...overrides });

test('the facility field names the move only once a different facility is chosen', () => {
  const a = account({ role: 'HOSPITAL_STAFF' });
  assert.equal(facilityMoveSummary(a, 'Holy Spirit Hospital', 'Holy Spirit Hospital'), null);
  assert.equal(facilityMoveSummary(a, 'Holy Spirit Hospital', null), null);
  assert.equal(facilityMoveSummary(a, 'Holy Spirit Hospital', 'Makeni Regional Hospital'),
    'Moves Aminata Sesay from Holy Spirit Hospital to Makeni Regional Hospital when you save.');
  assert.equal(facilityMoveSummary(a, null, 'Makeni Regional Hospital'),
    'Assigns Aminata Sesay to Makeni Regional Hospital when you save.');
});

test('another active account offers every section, with Suspend as the status action', () => {
  assert.deepEqual(manageAccountOptions(account(), { currentUserId: ME }), {
    isSelf: false, canEditDetails: true, canResetPassword: true, showStatus: true, statusAction: 'SUSPENDED',
  });
});

test('another active administrator can always be offered Suspend; the server keeps the last-admin rule', () => {
  assert.equal(manageAccountOptions(account({ role: 'ADMIN' }), { currentUserId: ME }).statusAction, 'SUSPENDED');
});

test('your own account offers no details edit, no reset and no status change', () => {
  const options = manageAccountOptions(account({ id: ME, role: 'ADMIN' }), { currentUserId: ME });
  assert.equal(options.isSelf, true);
  assert.equal(options.canEditDetails, false);
  assert.equal(options.canResetPassword, false);
  assert.equal(options.showStatus, false);
});

test('a suspended account can be reset and reactivated, never "suspended" again', () => {
  const options = manageAccountOptions(account({ status: 'SUSPENDED' }), { currentUserId: ME });
  assert.equal(options.canResetPassword, true);
  assert.equal(options.statusAction, 'ACTIVE');
});

test('the confirmations name the account and say what happens', () => {
  assert.equal(resetConfirmationText(account()),
    'Reset the password for Aminata Sesay (+23276900005)? Their current password will stop working.');
  assert.match(suspendConfirmationText(account()), /^Suspend Aminata Sesay \(\+23276900005\)\? They will be signed out/);
});
