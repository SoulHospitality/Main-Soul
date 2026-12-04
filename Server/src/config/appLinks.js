/**
 * The Soul mobile app's identity for passkey clock-in (public values, not secrets). The same values are in the
 * website's /.well-known/assetlinks.json (Android) and /.well-known/apple-app-site-association (iOS).
 */
const ANDROID_PACKAGE = 'co.soulhospitality.app';

/** SHA-256 fingerprints of the Android app's signing certificates (EAS keystore), as "AB:CD:…". */
const ANDROID_CERT_SHA256 = [
  // EAS Android keystore (co.soulhospitality.app), read from the first standalone build on 2026-12-04.
  '84:95:0A:AB:1C:A7:55:8A:69:1E:3A:67:DC:57:01:EC:C6:AD:70:97:29:BE:EB:9B:AA:CD:3C:4B:3F:CC:EB:FB',
];

/** Android passkeys report their origin as android:apk-key-hash:<base64url of the certificate SHA-256>. */
function androidKeyHashes() {
  return ANDROID_CERT_SHA256.map((hex) => Buffer.from(hex.replace(/:/g, ''), 'hex').toString('base64url'));
}

module.exports = { ANDROID_PACKAGE, ANDROID_CERT_SHA256, androidKeyHashes };
