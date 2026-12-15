import { test } from 'node:test';
import assert from 'node:assert/strict';

import { LOCATION_MESSAGES as L, locationProblem } from './areaName.js';
import {
  FACILITY_NAME_MESSAGES as N, FACILITY_PHONE_MESSAGES as P,
  facilityFormProblems, facilityNameProblem, facilityPayload, facilityPhoneProblem,
  facilityEditChanged, facilityEditForm, facilityEditProblems, facilitySavedChanges,
} from './facilityForm.js';
import { PHONE_MESSAGE } from './phoneNumber.js';

// The same cases as the server's FacilityNameTest, FacilityPhoneTest and AreaNameTest's location cases.

test('real facility names are accepted', () => {
  for (const name of [
    'Holy Spirit Blood Bank', 'Makeni Regional Hospital', '34 Military Hospital', "St. John's Hospital",
    'Princess Christian Maternity Hospital (PCMH)', 'Kabala Road Blood Bank', 'Mercy & Hope Clinic',
    'Hôpital Sainte-Anne', 'Government Hospital, Magburaka', 'Arab Hospital Ltd.', 'Teko Barracks Hospital 2',
  ]) {
    assert.equal(facilityNameProblem(name), null, name);
  }
});

test('a facility name that is empty or over 100 characters is refused', () => {
  for (const name of [null, undefined, '', '   ']) assert.equal(facilityNameProblem(name), N.blank);
  assert.equal(facilityNameProblem('H'.repeat(101)), N.tooLong);
  assert.equal(facilityNameProblem('H'.repeat(100)), null);
});

test('a facility name in another alphabet, or with a symbol, emoji or invisible character, is refused', () => {
  assert.equal(facilityNameProblem('Больница Makeni'), N.otherScript);
  for (const name of [
    'Holy Spirit Hospital!', 'Hospital #2', 'Makeni @ Hospital', 'Holy Spirit \u{1F3E5}', 'Holy​Spirit Hospital',
    '<script>Hospital</script>', 'Holy Spirit; Hospital', 'Makeni_Hospital', '١٢ Hospital',
  ]) {
    assert.equal(facilityNameProblem(name), N.symbol, name);
  }
});

test('a facility name with marks out of place, or brackets not in pairs around words, is refused', () => {
  for (const name of [
    '-Holy Spirit', 'Holy Spirit &', "Holy Spirit -", 'Holy -- Spirit', 'Holy ,. Spirit', 'Makeni (Hospital',
    'Makeni Hospital)', 'Makeni ( PCMH)', 'Makeni (PCMH )', 'Makeni ((PCMH))', '(PCMH Makeni', ')Makeni',
    "'Makeni Hospital", '.Makeni Hospital',
  ]) {
    assert.equal(facilityNameProblem(name), N.punctuation, name);
  }
});

test('a facility name needs at least three letters', () => {
  for (const name of ['12345', 'A & B', 'AB 12']) assert.equal(facilityNameProblem(name), N.tooFewLetters, name);
  assert.equal(facilityNameProblem('ABC 12'), null);
});

test('a contact phone is a Sierra Leone number typed either way', () => {
  for (const phone of ['076900005', '076 900 005', '+23276900005', '+232 76 900 005', ' 030 123 456 ', '088123456']) {
    assert.equal(facilityPhoneProblem(phone), null, phone);
  }
});

test('a contact phone that is empty is refused', () => {
  for (const phone of [null, undefined, '', '   ']) assert.equal(facilityPhoneProblem(phone), P.blank);
});

test('a contact phone without exactly 8 digits after the country code is refused, with the sign-in phone message', () => {
  for (const phone of [
    '076', '07690000', '0769000051', '+2327690000', '+232769000051', '23276900005', '+44 20 7946 0958',
    '076a900005', '076-900-005', '(076) 900 005', '076 900 005 ext. 12', '++23276900005', '٠٧٦٩٠٠٠٠٥',
  ]) {
    assert.equal(facilityPhoneProblem(phone), P.invalid, phone);
  }
  assert.equal(P.invalid, PHONE_MESSAGE);
});

test('a facility location follows the area rule, worded for a location', () => {
  for (const place of ['Kabala Road, Makeni', '12 Lunsar Road', 'Teko Barracks', 'Off Azzolini Hwy.']) {
    assert.equal(locationProblem(place), null, place);
  }
  assert.equal(locationProblem(''), L.blank);
  assert.equal(locationProblem('L'.repeat(101)), L.tooLong);
  assert.equal(locationProblem('Макени'), L.otherScript);
  assert.equal(locationProblem('Makeni!'), L.symbol);
  assert.equal(locationProblem('Makeni,,Road'), L.punctuation);
  assert.equal(locationProblem('12345'), L.tooFewLetters);
});

test('the form lists every refused field under the server\'s keys, and sends tidied values', () => {
  assert.deepEqual(facilityFormProblems({ name: 'Holy Spirit Hospital', location: 'Makeni', contactPhone: '076 900 005' }), {});
  assert.deepEqual(facilityFormProblems({ name: 'H0spital!', location: '', contactPhone: '076' }), {
    name: N.symbol, location: L.blank, contactPhone: P.invalid,
  });
  assert.deepEqual(facilityPayload({ name: '  Holy   Spirit ', location: ' Kabala\tRoad ', contactPhone: ' 076  900 005 ' }), {
    name: 'Holy Spirit', location: 'Kabala Road', contactPhone: '076 900 005',
  });
});

test('editing judges only the fields that change, so a value stored before the rules can be kept', () => {
  const old = { id: 'b1', name: 'Old Town Blood Bank', location: 'Old Town, Makeni', contactPhone: '076-111 999 ext 2' };
  const form = facilityEditForm(old);
  assert.deepEqual(form, { name: 'Old Town Blood Bank', location: 'Old Town, Makeni', contactPhone: '076-111 999 ext 2' });
  assert.equal(facilityEditChanged(old, form), false);
  assert.deepEqual(facilityEditProblems(old, form), {});

  // Renaming it leaves the old phone alone; changing the phone judges it.
  assert.deepEqual(facilityEditProblems(old, { ...form, name: 'Old Town Regional Blood Bank' }), {});
  assert.equal(facilityEditChanged(old, { ...form, name: '  Old  Town Blood Bank ' }), false);
  assert.deepEqual(facilityEditProblems(old, { ...form, contactPhone: '076 111' }), { contactPhone: P.invalid });
  assert.deepEqual(facilityEditProblems(old, { ...form, name: '' }), { name: N.blank });
  assert.deepEqual(facilityEditProblems(old, { ...form, location: '12345' }), { location: locationProblem('12345') });
});

test('a stored phone typed another way is no change, and a capitals-only rename is one', () => {
  const bank = { id: 'b2', name: 'Holy Spirit Blood Bank', location: 'Makeni', contactPhone: '+23276111222' };
  assert.equal(facilityEditChanged(bank, { ...facilityEditForm(bank), contactPhone: '076 111 222' }), false);
  assert.equal(facilityEditChanged(bank, { ...facilityEditForm(bank), name: 'HOLY SPIRIT BLOOD BANK' }), true);
});

test('the "Changes saved" popup lists what really changed, worded as the Audit Log entry', () => {
  const before = { id: 'b1', name: 'TEst', location: 'Test', contactPhone: '07451236' };
  assert.deepEqual(facilitySavedChanges(before, { ...before, name: 'Test Blood Bank' }),
    ['Name changed from TEst to Test Blood Bank.']);
  assert.deepEqual(facilitySavedChanges(before, { ...before, location: 'Wusum, Makeni', contactPhone: '+23276111222' }), [
    'Location changed from Test to Wusum, Makeni.',
    'Contact phone changed from 07451236 to +232 76 111 222.',
  ]);
  assert.deepEqual(facilitySavedChanges(before, { ...before }), []);
});
