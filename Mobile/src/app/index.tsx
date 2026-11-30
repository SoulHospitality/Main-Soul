import { Redirect } from 'expo-router';
import { useSession } from '@/auth/session-store';
import { Welcome } from '@/screens/welcome';

/** Reopens the side the person last used; otherwise asks once. */
export default function Index() {
  const { status, mode } = useSession();
  if (status === 'staff') return <Redirect href="/staff" />;
  if (status === 'guest' || mode === 'guest') return <Redirect href="/guest" />;
  return <Welcome />;
}
