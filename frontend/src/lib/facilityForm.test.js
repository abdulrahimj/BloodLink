import { test } from 'node:test';
import assert from 'node:assert/strict';

import { LOCATION_MESSAGES as L, locationProblem } from './areaName.js';
import {
  FACILITY_NAME_MESSAGES as N, FACILITY_PHONE_MESSAGES as P,
  facilityFormProblems, facilityNameProblem, facilityPayload, facilityPhoneProblem,
} from './facilityForm.js';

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

test('real contact phones are accepted, landlines and extensions included', () => {
  for (const phone of [
    '076 900 005', '076900005', '+232 76 900 005', '+23276900005', '+232-76-900-005', '(022) 223 344',
    '022 223344 ext. 12', '076 900 005 x12', '076 900 005 Ext 4', '076 900 005 x. 7', '+44 20 7946 0958',
  ]) {
    assert.equal(facilityPhoneProblem(phone), null, phone);
  }
});

test('a contact phone that is empty or over 32 characters is refused', () => {
  for (const phone of [null, undefined, '', '   ']) assert.equal(facilityPhoneProblem(phone), P.blank);
  assert.equal(facilityPhoneProblem('0'.repeat(33)), P.tooLong);
});

test('a contact phone with a letter or symbol is refused', () => {
  for (const phone of [
    '076a900005', '076 900 005.', '076/900/005', '076 900 005 ext', 'ext. 12', '0769x00005', '076 900 005 #12',
    '076_900_005', '٠٧٦٩٠٠٠٠٥',
  ]) {
    assert.equal(facilityPhoneProblem(phone), P.symbol, phone);
  }
});

test('a contact phone with marks out of place is refused', () => {
  for (const phone of [
    '++232 76 900 005', '076 +900 005', '+ 232 76 900 005', '-076 900 005', '076 900 005-', '076--900005',
    '076 - 900 005', '(022 223 344', '022) 223 344', '(022)) 223', '( 022) 223 344', '((022)) 223 344',
  ]) {
    assert.equal(facilityPhoneProblem(phone), P.punctuation, phone);
  }
});

test('a contact phone needs 8 to 15 digits', () => {
  for (const phone of ['076', '076 900', '1234567', '1234567890123456', '+232 76 900 005 12345']) {
    assert.equal(facilityPhoneProblem(phone), P.digitCount, phone);
  }
  assert.equal(facilityPhoneProblem('12345678'), null);
  assert.equal(facilityPhoneProblem('123456789012345'), null);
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
    name: N.symbol, location: L.blank, contactPhone: P.digitCount,
  });
  assert.deepEqual(facilityPayload({ name: '  Holy   Spirit ', location: ' Kabala\tRoad ', contactPhone: ' 076  900 005 ' }), {
    name: 'Holy Spirit', location: 'Kabala Road', contactPhone: '076 900 005',
  });
});
