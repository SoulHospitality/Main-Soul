/**
 * The Soul mobile app's identity for passkey clock-in (public values, not secrets). The same values are in the
 * website's /.well-known/assetlinks.json (Android) and /.well-known/apple-app-site-association (iOS).
 */
const ANDROID_PACKAGE = 'co.soulhospitality.app';

/** SHA-256 fingerprints of the Android app's signing certificates (EAS keystore), as "AB:CD:…". */
const ANDROID_CERT_SHA256 = [];

/** Android passkeys report their origin as android:apk-key-hash:<base64url of the certificate SHA-256>. */
function androidKeyHashes() {
  return ANDROID_CERT_SHA256.map((hex) => Buffer.from(hex.replace(/:/g, ''), 'hex').toString('base64url'));
}

module.exports = { ANDROID_PACKAGE, ANDROID_CERT_SHA256, androidKeyHashes };
