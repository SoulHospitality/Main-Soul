import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import Animated from 'react-native-reanimated';
import { enter, PressScale, Pulse } from '@/components/motion';

it('renders motion pieces under jest', async () => {
  const onPress = jest.fn();
  await render(
    <>
      <Animated.View entering={enter(1)}>
        <Text>Hello</Text>
      </Animated.View>
      <PressScale accessibilityRole="button" accessibilityLabel="Go" onPress={onPress}>
        <Text>Go</Text>
      </PressScale>
      <Pulse style={{ height: 10 }} />
    </>,
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Go' }));
  expect(onPress).toHaveBeenCalled();
  expect(screen.getByText('Hello')).toBeOnTheScreen();
});
