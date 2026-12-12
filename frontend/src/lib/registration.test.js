import { test } from 'node:test';
import assert from 'node:assert/strict';

import { PHONE_MESSAGE } from './phoneNumber.js';
import { TERMS_MESSAGE, hasStarted, registrationProblems, stillNeededLine, visibleProblem } from './registration.js';

const TODAY = '2026-12-12';
const GOOD = {
  fullName: 'Aminata Kamara', phone: '076 900 005', email: '', dateOfBirth: '1998-03-12', gender: 'FEMALE',
  bloodType: '', address: 'Wusum, Makeni', password: 'Password123!', confirmPassword: 'Password123!',
};
const EMPTY = { fullName: '', phone: '', email: '', dateOfBirth: '', gender: '', bloodType: '', address: '', password: '', confirmPassword: '' };

test('a complete form with the terms ticked has no problems', () => {
  assert.deepEqual(registrationProblems(GOOD, true, TODAY), {});
  assert.equal(stillNeededLine({}), null);
});

test('an empty form names every required field, blood group and email not among them', () => {
  const problems = registrationProblems(EMPTY, false, TODAY);
  assert.deepEqual(Object.keys(problems), [
    'fullName', 'phone', 'dateOfBirth', 'gender', 'address', 'password', 'confirmPassword', 'acceptedTerms',
  ]);
  assert.equal(problems.acceptedTerms, TERMS_MESSAGE);
  // Nothing under the button until the donor starts; then one general sentence while much is missing.
  assert.equal(stillNeededLine(problems, { started: false }), null);
  assert.equal(stillNeededLine(problems), 'Fill in the form and tick the terms box to continue.');
  const { acceptedTerms, ...rest } = problems;
  assert.equal(stillNeededLine(rest), 'Fill in every field above to continue.');
});

test('the phone must start with a Sierra Leone mobile prefix, said as soon as it is typed', () => {
  const form = { ...GOOD, phone: '071' };
  assert.equal(visibleProblem('phone', { form, problems: registrationProblems(form, true, TODAY), touched: {}, submitted: false }), 'Check the number: no Sierra Leone mobile network (Orange, Africell or Qcell) uses numbers starting 071.');
  assert.equal(registrationProblems({ ...GOOD, phone: '071 123 456' }, true, TODAY).phone, 'Check the number: no Sierra Leone mobile network (Orange, Africell or Qcell) uses numbers starting 071.');
  assert.deepEqual(registrationProblems({ ...GOOD, phone: '030 123 456' }, true, TODAY), {});
});

test('up to three missing parts are named', () => {
  assert.equal(stillNeededLine({ gender: 'x', acceptedTerms: 'y' }), 'To continue, complete: gender and the terms box.');
  assert.equal(stillNeededLine({ fullName: 'x', gender: 'y', acceptedTerms: 'z' }),
    'To continue, complete: full name, gender and the terms box.');
});

test('the donor has started once anything is typed, chosen, ticked or left', () => {
  assert.equal(hasStarted(EMPTY, false, {}), false);
  assert.equal(hasStarted({ ...EMPTY, fullName: 'A' }, false, {}), true);
  assert.equal(hasStarted({ ...EMPTY, fullName: '   ' }, false, {}), false);
  assert.equal(hasStarted(EMPTY, true, {}), true);
  assert.equal(hasStarted(EMPTY, false, { phone: true }), true);
});

test('each field is judged by its rule', () => {
  const problems = registrationProblems(
    { ...GOOD, fullName: 'John123', dateOfBirth: '2010-01-01', address: '12345', email: 'me@gmail', confirmPassword: 'x' },
    true, TODAY);
  assert.equal(problems.fullName, "A name can't contain numbers.");
  assert.equal(problems.dateOfBirth, 'You must be at least 18 years old to register as a blood donor.');
  assert.equal(problems.address, 'Enter the name of your area or community, e.g. Wusum, Makeni.');
  assert.match(problems.email, /^Enter a valid email address/);
  assert.equal(problems.confirmPassword, 'Passwords do not match.');
  assert.equal(stillNeededLine({ fullName: 'x' }), 'To continue, complete: full name.');
});

test('a problem shows once the field is left or Create is pressed, and the server\'s answer comes first', () => {
  const form = { ...GOOD, fullName: 'Aminata' };
  const problems = registrationProblems(form, true, TODAY);
  const base = { form, problems, touched: {}, submitted: false, serverErrors: {} };
  assert.equal(visibleProblem('fullName', base), null);
  assert.equal(visibleProblem('fullName', { ...base, touched: { fullName: true } }), 'Enter both a first name and a last name.');
  assert.equal(visibleProblem('fullName', { ...base, submitted: true }), 'Enter both a first name and a last name.');
  assert.equal(visibleProblem('phone', { ...base, serverErrors: { phone: 'An account already exists.' } }), 'An account already exists.');
});

test('the phone shows a wrong character at once, and a short number only once finished', () => {
  const at = (phone, touched = {}) => {
    const form = { ...GOOD, phone };
    return visibleProblem('phone', { form, problems: registrationProblems(form, true, TODAY), touched, submitted: false });
  };
  assert.equal(at('076a'), PHONE_MESSAGE);
  assert.equal(at('0769'), null);
  assert.equal(at('0769', { phone: true }), PHONE_MESSAGE);
  assert.equal(at('', { phone: true }), 'Enter your phone number.');
  assert.equal(at('076900005', { phone: true }), null);
});
