import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  manageAccountOptions, resetConfirmationText, suspendConfirmationText, facilityMoveSummary, removePhotoConfirmationText,
  accountDetailsProblems, accountDetailsChanged, newPhoneNote, DETAILS_MESSAGES, missingFacilityProblems,
} from './manageAccount.js';
import { PHONE_MESSAGE } from './phoneNumber.js';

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
    isSelf: false, canEditDetails: true, canResetPassword: true, canRemovePhoto: false, showStatus: true,
    statusAction: 'SUSPENDED',
  });
});

test('Remove photo is offered only for another account that has a photo', () => {
  assert.equal(manageAccountOptions(account({ avatarVersion: 1765000000000 }), { currentUserId: ME }).canRemovePhoto, true);
  assert.equal(manageAccountOptions(account({ avatarVersion: null }), { currentUserId: ME }).canRemovePhoto, false);
  assert.equal(manageAccountOptions(account({ id: ME, avatarVersion: 5 }), { currentUserId: ME }).canRemovePhoto, false);
  assert.match(removePhotoConfirmationText(account({ fullName: 'Aminata Sesay' })),
    /^Remove the profile photo of Aminata Sesay[?] Their initials will show instead/);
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
    'Reset the password for Aminata Sesay (+23276900005)? Their current password and recovery key will stop working.');
  assert.match(suspendConfirmationText(account()), /^Suspend Aminata Sesay \(\+23276900005\)\? They will be signed out/);
});

test('the details form checks the phone with the sign-in rule and requires the facility the role uses', () => {
  const nurse = account({ role: 'HOSPITAL_STAFF', hospitalId: 'h1' });
  const clerk = account({ role: 'BLOOD_BANK_STAFF', bloodBankId: 'b1' });
  assert.deepEqual(accountDetailsProblems(nurse, { phone: '076 900 005', hospitalId: 'h1' }), {});
  assert.deepEqual(accountDetailsProblems(account(), { phone: '+232 76 900 006' }), {});
  for (const phone of ['076', '076a900005', '076-900-005', '+44 20 7946 0958', '0769000051']) {
    assert.deepEqual(accountDetailsProblems(account(), { phone }), { phone: PHONE_MESSAGE }, phone);
  }
  assert.deepEqual(accountDetailsProblems(account(), { phone: '  ' }), { phone: DETAILS_MESSAGES.phoneBlank });
  assert.deepEqual(accountDetailsProblems(nurse, { phone: '076900005', hospitalId: '' }),
    { hospitalId: DETAILS_MESSAGES.hospitalId });
  assert.deepEqual(accountDetailsProblems(clerk, { phone: '076900005', bloodBankId: null }),
    { bloodBankId: DETAILS_MESSAGES.bloodBankId });
  // A donor or administrator never needs a facility.
  assert.deepEqual(accountDetailsProblems(account({ role: 'ADMIN' }), { phone: '076900005' }), {});
});

test('the Create staff account form needs the facility its role uses, and an administrator none', () => {
  assert.deepEqual(missingFacilityProblems('HOSPITAL_STAFF', { hospitalId: '', bloodBankId: '' }),
    { hospitalId: 'Choose the hospital this staff member works at.' });
  assert.deepEqual(missingFacilityProblems('BLOOD_BANK_STAFF', { hospitalId: '', bloodBankId: '' }),
    { bloodBankId: 'Choose the blood bank this staff member works at.' });
  // The other role's facility does not count: a hospital chosen does not satisfy a blood bank role.
  assert.deepEqual(missingFacilityProblems('BLOOD_BANK_STAFF', { hospitalId: 'h1', bloodBankId: null }),
    { bloodBankId: DETAILS_MESSAGES.bloodBankId });
  assert.deepEqual(missingFacilityProblems('HOSPITAL_STAFF', { hospitalId: 'h1' }), {});
  assert.deepEqual(missingFacilityProblems('BLOOD_BANK_STAFF', { bloodBankId: 'b1' }), {});
  assert.deepEqual(missingFacilityProblems('ADMIN', { hospitalId: '', bloodBankId: '' }), {});
});

test('their own number typed another way is not a change; a new number or facility is', () => {
  const nurse = account({ role: 'HOSPITAL_STAFF', hospitalId: 'h1' });
  for (const phone of ['+23276900005', '076900005', ' 076 900 005 ', '+232 76 900 005']) {
    assert.equal(accountDetailsChanged(nurse, { phone, hospitalId: 'h1' }), false, phone);
  }
  assert.equal(accountDetailsChanged(nurse, { phone: '076900006', hospitalId: 'h1' }), true);
  assert.equal(accountDetailsChanged(nurse, { phone: '076900005', hospitalId: 'h2' }), true);
  assert.equal(accountDetailsChanged(nurse, { phone: '076', hospitalId: 'h1' }), true);
  // A facility field the role does not use is never a change.
  assert.equal(accountDetailsChanged(account(), { phone: '076900005', hospitalId: 'h9' }), false);
});

test('a new number must start with a mobile prefix, but keeping their own unlisted number is fine', () => {
  const older = account({ phone: '+23222123456' });
  assert.deepEqual(accountDetailsProblems(account(), { phone: '071 123 456' }), { phone: 'Check the number: no Sierra Leone mobile network (Orange, Africell or Qcell) uses numbers starting 071.' });
  assert.equal(newPhoneNote(account(), '071 123 456'), null);
  assert.deepEqual(accountDetailsProblems(older, { phone: '022 123 456' }), {});
  assert.deepEqual(accountDetailsProblems(account(), { phone: '030 123 456' }), {});
});

test('a whole new number shows what they will sign in with', () => {
  assert.equal(newPhoneNote(account(), '077 123 456'), 'They will sign in with +232 77 123 456 from their next sign-in.');
  assert.equal(newPhoneNote(account(), '076 900 005'), null);
  assert.equal(newPhoneNote(account(), '077 12'), null);
});
