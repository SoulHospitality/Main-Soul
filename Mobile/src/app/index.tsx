import { Redirect } from 'expo-router';
import { useSession } from '@/auth/session-store';

/** Opens straight into the guest app; a signed-in staff member goes to the PMS. Guests and staff sign in from Profile → Sign in (one form). */
export default function Index() {
  const status = useSession((s) => s.status);
  if (status === 'staff') return <Redirect href="/staff" />;
  return <Redirect href="/guest" />;
}
