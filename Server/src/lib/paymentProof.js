/**
 * A manual reservation paid by InstaPay needs the transfer proof (screenshot or PDF).
 * Cash and other methods don't; owner stays and holds take no payment.
 */
function instapayProofMissing({ paymentMethod, isOwner, isHold, proofPath }) {
  if (paymentMethod !== 'instapay' || isOwner || isHold) return false;
  return !String(proofPath || '').trim();
}

module.exports = { instapayProofMissing };
