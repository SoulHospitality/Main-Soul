import { UnifiedSignIn } from './unified-sign-in';

/** Old staff sign-in links open the one sign-in form (guests and staff use the same fields, as on the website). */
export function StaffSignIn() {
  return <UnifiedSignIn />;
}
