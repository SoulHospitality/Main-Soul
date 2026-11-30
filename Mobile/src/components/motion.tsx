/**
 * The guest app's motion vocabulary, kept small on purpose (expo-animation skill rules):
 * - PressScale: press feedback (tens of times a day) — scale 0.97, 120 ms, UI thread, CSS transition.
 * - enter(i): one-time entrances of home/detail sections — fade + 12 px rise, 380 ms ease-out, staggered.
 * - Pulse: skeleton breathing while content loads.
 * - haptic: one per user action, always with a visual, never on scroll.
 * Everything respects the system "Reduce motion" setting.
 */
import * as Haptics from 'expo-haptics';
import { useState, type ReactNode } from 'react';
import { Platform, Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { cubicBezier, Easing, FadeInDown, ReduceMotion, useReducedMotion } from 'react-native-reanimated';

export const CSS_EASE_OUT = cubicBezier(0.23, 1, 0.32, 1);
export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

/**
 * Entrances run on phones only. On the web preview, Reanimated's entering animation leaves the element
 * absolutely positioned, which collapses the layout around it, so the web shows content without it.
 */
export function nativeOnly<T>(animation: T): T | undefined {
  return Platform.OS === 'web' ? undefined : animation;
}

/** Staggered entrance for a section that mounts once (never on virtualized list rows). */
export function enter(index = 0) {
  return nativeOnly(enterAnimation(index));
}

function enterAnimation(index: number) {
  return FadeInDown.duration(380)
    .delay(Math.min(index, 6) * 60)
    .easing(EASE_OUT)
    .withInitialValues({ opacity: 0, transform: [{ translateY: 12 }] })
    .reduceMotion(ReduceMotion.System);
}

type PressScaleProps = Omit<PressableProps, 'style' | 'children'> & {
  style?: StyleProp<ViewStyle>;
  pressedStyle?: StyleProp<ViewStyle>;
  /** 0.97 for cards and buttons; rows should highlight instead of scaling. */
  scaleTo?: number;
  children: ReactNode;
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * Feedback on press-in (not on release): the card or button sinks slightly, like something physical.
 * The pressable itself scales, so layout styles (flex, alignSelf, margins) keep working for callers.
 */
export function PressScale({ style, pressedStyle, scaleTo = 0.97, children, onPressIn, onPressOut, ...rest }: PressScaleProps) {
  const [down, setDown] = useState(false);
  const reduced = useReducedMotion();
  return (
    <AnimatedPressable
      {...rest}
      pressRetentionOffset={{ top: 12, bottom: 12, left: 12, right: 12 }}
      onPressIn={(e) => {
        setDown(true);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        setDown(false);
        onPressOut?.(e);
      }}
      style={[
        style,
        down && pressedStyle,
        {
          transform: [{ scale: down && !reduced ? scaleTo : 1 }],
          transitionProperty: 'transform',
          transitionDuration: down ? 100 : 160,
          transitionTimingFunction: CSS_EASE_OUT,
        },
      ]}
    >
      {children}
    </AnimatedPressable>
  );
}

/** A placeholder block that breathes while real content loads. */
export function Pulse({ style }: { style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        style,
        reduced
          ? { opacity: 0.7 }
          : {
              animationName: { from: { opacity: 0.45 }, to: { opacity: 1 } },
              animationDuration: 900,
              animationIterationCount: 'infinite',
              animationDirection: 'alternate',
              animationTimingFunction: 'ease-in-out',
            },
      ]}
    />
  );
}

const native = Platform.OS === 'ios' || Platform.OS === 'android';

/** Haptics: no-ops on web and when the device has them off; never the only feedback. */
export const haptic = {
  select: () => native && Haptics.selectionAsync().catch(() => {}),
  light: () => native && Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}),
  success: () => native && Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}),
  error: () => native && Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {}),
};
