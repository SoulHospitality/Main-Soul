import WebsiteBookingsNav from '../components/WebsiteBookingsNav';
import WebsiteBookingRequests from '../components/WebsiteBookingRequests';

export default function WebsiteBookings() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Online requests</h1>
        <p className="mt-1 text-sm text-gray-500">
          Booking requests from the website and the app. Accept or reject the ones assigned to you; claim new ones from Unassigned.
        </p>
      </div>
      <WebsiteBookingsNav />
      <WebsiteBookingRequests />
    </div>
  );
}
