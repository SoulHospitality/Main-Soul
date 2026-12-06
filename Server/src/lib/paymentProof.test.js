const test = require('node:test');
const assert = require('node:assert/strict');
const { instapayProofMissing } = require('./paymentProof');

test('InstaPay needs a transfer proof', () => {
  assert.equal(instapayProofMissing({ paymentMethod: 'instapay', proofPath: null }), true);
  assert.equal(instapayProofMissing({ paymentMethod: 'instapay', proofPath: '  ' }), true);
  assert.equal(instapayProofMissing({ paymentMethod: 'instapay', proofPath: 'https://res.cloudinary.com/x.jpg' }), false);
});

test('cash, other, owner stays and holds need no proof', () => {
  assert.equal(instapayProofMissing({ paymentMethod: 'cash', proofPath: null }), false);
  assert.equal(instapayProofMissing({ paymentMethod: 'other', proofPath: null }), false);
  assert.equal(instapayProofMissing({ paymentMethod: null, proofPath: null }), false);
  assert.equal(instapayProofMissing({ paymentMethod: 'instapay', isOwner: true, proofPath: null }), false);
  assert.equal(instapayProofMissing({ paymentMethod: 'instapay', isHold: true, proofPath: null }), false);
});
