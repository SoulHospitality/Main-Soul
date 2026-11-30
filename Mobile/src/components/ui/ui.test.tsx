import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  AppHeader,
  AppText,
  Avatar,
  BottomNavigation,
  Card,
  ConfirmationDialog,
  EmptyState,
  ErrorState,
  LoadingIndicator,
  Modal,
  PrimaryButton,
  ScreenContainer,
  SearchInput,
  SecondaryButton,
  StatusBadge,
  TextInput,
  initialsOf,
} from '@/components/ui';
import { sizes } from '@/theme';

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
const withSafeArea = (ui: React.ReactElement) => <SafeAreaProvider initialMetrics={metrics}>{ui}</SafeAreaProvider>;

function minHeightOf(element: { props: { style?: unknown } }): number {
  const flat = ([] as unknown[]).concat(element.props.style as never).flat(Infinity) as { minHeight?: number }[];
  return Math.max(0, ...flat.filter(Boolean).map((s) => s.minHeight ?? 0));
}

describe('PrimaryButton', () => {
  it('calls onPress once when tapped', async () => {
    const onPress = jest.fn();
    await render(<PrimaryButton title="Book now" onPress={onPress} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Book now' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('ignores taps while disabled and says so to screen readers', async () => {
    const onPress = jest.fn();
    await render(<PrimaryButton title="Book now" onPress={onPress} disabled />);
    const button = screen.getByRole('button', { name: 'Book now' });
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
    expect(button).toBeDisabled();
  });

  it('keeps its name and reports busy while loading', async () => {
    const onPress = jest.fn();
    await render(<PrimaryButton title="Sign in" onPress={onPress} loading />);
    const button = screen.getByRole('button', { name: 'Sign in' });
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
    expect(button).toBeBusy();
  });

  it('is at least the minimum touch height', async () => {
    await render(<PrimaryButton title="Go" onPress={() => {}} />);
    expect(minHeightOf(screen.getByRole('button', { name: 'Go' }))).toBeGreaterThanOrEqual(sizes.touchTarget);
  });
});

describe('SecondaryButton', () => {
  it('calls onPress and meets the touch height', async () => {
    const onPress = jest.fn();
    await render(<SecondaryButton title="Cancel" onPress={onPress} />);
    const button = screen.getByRole('button', { name: 'Cancel' });
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(minHeightOf(button)).toBeGreaterThanOrEqual(sizes.touchTarget);
  });
});

describe('TextInput', () => {
  it('is labelled and passes typed text out', async () => {
    const onChangeText = jest.fn();
    await render(<TextInput label="Email" value="" onChangeText={onChangeText} />);
    await fireEvent.changeText(screen.getByLabelText('Email'), 'guest@example.com');
    expect(onChangeText).toHaveBeenCalledWith('guest@example.com');
  });

  it('shows the error under the field and tells screen readers', async () => {
    await render(<TextInput label="Password" value="" onChangeText={() => {}} error="Password is required" />);
    expect(screen.getByText('Password is required')).toBeOnTheScreen();
    expect(screen.getByLabelText('Password').props.accessibilityHint).toBe('Password is required');
  });

  it('lets the person show a hidden password', async () => {
    await render(<TextInput label="Password" value="secret" onChangeText={() => {}} secure />);
    expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Show password' }));
    expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(false);
  });
});

describe('SearchInput', () => {
  it('clears the query with one tap', async () => {
    const onChangeText = jest.fn();
    await render(<SearchInput value="sokhna" onChangeText={onChangeText} placeholder="Search units" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Clear search' }));
    expect(onChangeText).toHaveBeenCalledWith('');
  });

  it('hides the clear button when empty', async () => {
    await render(<SearchInput value="" onChangeText={() => {}} placeholder="Search units" />);
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
  });
});

describe('ConfirmationDialog', () => {
  it('confirms once and cancels separately', async () => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    await render(
      <ConfirmationDialog
        visible
        title="Cancel this booking?"
        message="The guest will be told by email."
        confirmLabel="Cancel booking"
        cancelLabel="Keep booking"
        destructive
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel booking' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Keep booking' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('renders nothing when hidden', async () => {
    await render(
      <ConfirmationDialog visible={false} title="Hidden" confirmLabel="Yes" onConfirm={() => {}} onCancel={() => {}} />,
    );
    expect(screen.queryByText('Hidden')).toBeNull();
  });
});

describe('Modal', () => {
  it('shows its content and closes from the close button', async () => {
    const onClose = jest.fn();
    await render(withSafeArea(
      <Modal visible title="Filters" onClose={onClose}>
        <Text>Price range</Text>
      </Modal>,
    ));
    expect(screen.getByText('Price range')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('StatusBadge', () => {
  it('always carries a text label, not colour alone', async () => {
    await render(<StatusBadge tone="success" label="Confirmed" />);
    expect(screen.getByText('Confirmed')).toBeOnTheScreen();
  });
});

describe('Avatar', () => {
  it('builds initials from a name', () => {
    expect(initialsOf('Amira Hesham')).toBe('AH');
    expect(initialsOf('  maya  ')).toBe('M');
    expect(initialsOf('')).toBe('?');
  });

  it('labels itself with the person', async () => {
    await render(<Avatar name="Omar Wael" />);
    expect(screen.getByLabelText('Omar Wael')).toBeOnTheScreen();
    expect(screen.getByText('OW')).toBeOnTheScreen();
  });
});

describe('states', () => {
  it('ErrorState says what happened and retries', async () => {
    const onRetry = jest.fn();
    await render(<ErrorState title="Couldn't load units" message="Check your connection." onRetry={onRetry} />);
    expect(screen.getByText("Couldn't load units")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('EmptyState offers its action', async () => {
    const onAction = jest.fn();
    await render(<EmptyState title="No bookings yet" message="Your stays appear here." actionLabel="Explore stays" onAction={onAction} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Explore stays' }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('LoadingIndicator is announced', async () => {
    await render(<LoadingIndicator label="Loading your bookings" />);
    expect(screen.getByLabelText('Loading your bookings')).toBeOnTheScreen();
  });
});

describe('Card', () => {
  it('is pressable only when given onPress', async () => {
    const onPress = jest.fn();
    await render(
      <Card onPress={onPress} accessibilityLabel="Unit B17-F4">
        <AppText>B17-F4</AppText>
      </Card>,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Unit B17-F4' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('is plain content without onPress', async () => {
    await render(
      <Card>
        <AppText>Static</AppText>
      </Card>,
    );
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('AppHeader', () => {
  it('shows the title and a labelled back action', async () => {
    const onBack = jest.fn();
    await render(withSafeArea(<AppHeader title="Reservations" onBack={onBack} />));
    expect(screen.getByRole('header', { name: 'Reservations' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

describe('BottomNavigation', () => {
  const items = [
    { key: 'home', label: 'Home', icon: 'home-outline' as const },
    { key: 'bookings', label: 'Bookings', icon: 'calendar-outline' as const, badge: 3 },
  ];

  it('marks the current tab and reports taps on others', async () => {
    const onSelect = jest.fn();
    await render(withSafeArea(<BottomNavigation items={items} activeKey="home" onSelect={onSelect} />));
    expect(screen.getByRole('tab', { name: 'Home' })).toBeSelected();
    await fireEvent.press(screen.getByRole('tab', { name: /Bookings/ }));
    expect(onSelect).toHaveBeenCalledWith('bookings');
  });

  it('announces a badge count with the tab', async () => {
    await render(withSafeArea(<BottomNavigation items={items} activeKey="home" onSelect={() => {}} />));
    expect(screen.getByRole('tab', { name: 'Bookings, 3 new' })).toBeOnTheScreen();
  });
});

describe('ScreenContainer', () => {
  it('renders its content inside the safe area', async () => {
    await render(withSafeArea(<ScreenContainer><AppText>Welcome</AppText></ScreenContainer>));
    expect(screen.getByText('Welcome')).toBeOnTheScreen();
  });
});
