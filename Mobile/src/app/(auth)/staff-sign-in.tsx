import { Redirect } from 'expo-router';

/** Old staff sign-in links (notifications, bookmarks) go to the app's one sign-in. */
export default function StaffSignInRedirect() {
  return <Redirect href="/sign-in" />;
}
