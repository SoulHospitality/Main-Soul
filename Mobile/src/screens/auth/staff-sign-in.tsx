import { UnifiedSignIn } from './unified-sign-in';

/** The website's staff form (/sign-in?staff=1): Staff ID or username only. */
export function StaffSignIn() {
  return <UnifiedSignIn staffOnly />;
}
