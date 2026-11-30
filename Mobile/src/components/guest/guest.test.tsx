import { fireEvent, render, screen } from '@testing-library/react-native';
import { Chip, DateRangeCalendar, PriceBreakdown, Stepper, UnitCard } from '@/components/guest';

jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'x',
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

const unit = {
  id: 'u1', slug: 'gaia-1', title: '2BR | Sea view | GAIA', compound: 'GAIA', project: 'GAIA', area: 'North Coast', beds: 2, baths: 2,
  guests: 4, cover_url: 'https://example.test/a.jpg', photo_urls: null, wp_post_id: 1, featured: false, property_type: 'Chalet',
  price_currency: 'EGP', from_price: 8000, min_nights: 2, average_rating: '0', review_count: 0,
};

describe('guest components', () => {
  it('UnitCard shows server data and opens the stay', async () => {
    const onPress = jest.fn();
    await render(<UnitCard unit={unit} onPress={onPress} />);
    expect(screen.getByText('2BR | Sea view | GAIA')).toBeOnTheScreen();
    expect(screen.getByText(/EGP 8,000/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: /2BR \| Sea view \| GAIA/ }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('UnitCard shows no price when the server has none', async () => {
    await render(<UnitCard unit={{ ...unit, from_price: null }} onPress={() => {}} />);
    expect(screen.queryByText(/EGP/)).toBeNull();
  });

  it('Chip reports selection', async () => {
    const onPress = jest.fn();
    await render(<Chip label="GAIA" selected onPress={onPress} />);
    expect(screen.getByRole('button', { name: 'GAIA' })).toBeSelected();
  });

  it('Stepper stays within its limits', async () => {
    const onChange = jest.fn();
    await render(<Stepper label="Adults" value={1} min={1} max={2} onChange={onChange} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Fewer Adults' }));
    expect(onChange).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'More Adults' }));
    expect(onChange).toHaveBeenCalledWith(2);
  });

  it('DateRangeCalendar picks check-in then check-out and refuses taken nights', async () => {
    const onChange = jest.fn();
    await render(
      <DateRangeCalendar month="2027-01" today="2027-01-01" blocked={new Set(['2027-01-12'])} checkin={null} checkout={null} onChange={onChange} />,
    );
    expect(screen.getByRole('button', { name: /12 .*taken/ })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: /^10 / }));
    expect(onChange).toHaveBeenLastCalledWith({ checkin: '2027-01-10', checkout: null });
  });

  it('DateRangeCalendar completes the range on the second tap', async () => {
    const onChange = jest.fn();
    await render(<DateRangeCalendar month="2027-01" today="2027-01-01" blocked={new Set()} checkin="2027-01-10" checkout={null} onChange={onChange} />);
    await fireEvent.press(screen.getByRole('button', { name: /^13 / }));
    expect(onChange).toHaveBeenLastCalledWith({ checkin: '2027-01-10', checkout: '2027-01-13' });
  });

  it('PriceBreakdown lists the server lines and total as given', async () => {
    await render(
      <PriceBreakdown
        quote={{ available: true, nights: 3, perNight: [], subtotal: 25000, offer: null, lines: [{ key: 'cleaning', label: 'Housekeeping fee', amount: 1500 }], total_egp: 31750, currency: 'EGP' }}
      />,
    );
    expect(screen.getByText('Housekeeping fee')).toBeOnTheScreen();
    expect(screen.getByText('EGP 1,500')).toBeOnTheScreen();
    expect(screen.getByText('EGP 31,750')).toBeOnTheScreen();
  });
});
