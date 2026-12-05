const { describe, it } = require('node:test');
const assert = require('node:assert');
const { applicantError } = require('./recruitment');

describe('Job applications: required contact details', () => {
  const ok = { fullName: 'Mona Adel', email: 'mona@example.com', phone: '+20 100 123 4567' };

  it('accepts a name, a phone number and an email', () => {
    assert.equal(applicantError(ok), null);
    assert.equal(applicantError({ ...ok, phone: '01001234567' }), null);
  });

  it('requires the phone number as well as the name and email', () => {
    assert.match(applicantError({ ...ok, phone: '' }), /required/);
    assert.match(applicantError({ ...ok, fullName: '  ' }), /required/);
    assert.match(applicantError({ ...ok, email: undefined }), /required/);
  });

  it('refuses numbers and emails nobody can reach', () => {
    assert.match(applicantError({ ...ok, phone: '12345' }), /phone/);
    assert.match(applicantError({ ...ok, phone: 'call me' }), /phone/);
    assert.match(applicantError({ ...ok, email: 'mona@' }), /email/);
  });
});
