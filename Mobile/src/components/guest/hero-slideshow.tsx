import { useIsFocused } from 'expo-router';
import { Image, type ImageSource } from 'expo-image';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import type { SiteSlide } from '@/api/endpoints/guest';
import { gradient } from '@/components/gradient';
import { CSS_EASE_OUT, haptic } from '@/components/motion';
import { AppText } from '@/components/ui';
import { Display } from '@/components/site/editorial';
import { colors, screenPadding, spacing } from '@/theme';
import { photo } from '@/lib/photo';

export interface HeroSlide {
  source: ImageSource | number;
  seconds: number;
  /** The bold first line and the light second line (the website's title_light / title_em). */
  lead?: string;
  em?: string;
  subtitle?: string;
}

/** Slides from the PMS controller in the guest's language. */
export function toHeroSlides(slides: SiteSlide[], language: 'en' | 'ar'): HeroSlide[] {
  return slides.map((s) => {
    const pick = (en?: string, ar?: string) => (language === 'ar' ? ar || en : en || ar) || '';
    return {
      source: { uri: photo(s.src, 1440) },
      seconds: Math.min(60, Math.max(2, Number(s.seconds) || 7)),
      lead: pick(s.title_light_en, s.title_light_ar) || undefined,
      em: pick(s.title_em_en, s.title_em_ar) || undefined,
      subtitle: pick(s.subtitle_en, s.subtitle_ar) || undefined,
    };
  });
}

const FADE_MS = 900;

/**
 * The Home slideshow, as on the website (Client/src/pages/HomePage.jsx Hero): full-screen photos that slowly zoom and
 * cross-fade; the headline in centred capitals (bold line, light line) rises in with each slide; dashes fill over
 * each slide's time. Guests can swipe; it pauses while touched or when Home isn't in front. Reduce Motion: no zoom,
 * no rise, no fill.
 */
export function HeroSlideshow({
  slides,
  height,
  fallbackLead,
  fallbackEm,
  top,
  footer,
}: {
  slides: HeroSlide[];
  height: number;
  fallbackLead: string;
  fallbackEm?: string;
  /** Content pinned to the top of the photo (the header). */
  top?: ReactNode;
  /** Under the headline and dashes (Explore button, search panel). */
  footer?: ReactNode;
}) {
  const reduced = useReducedMotion();
  const focused = useIsFocused();
  const [index, setIndex] = useState(0);
  const [cycle, setCycle] = useState(0);
  // holding: a finger is on it (no autoplay); resting: just let go (the next slide waits 4 s longer).
  const [touch, setTouch] = useState<'idle' | 'holding' | 'resting'>('idle');
  const count = slides.length;
  const current = slides[Math.min(index, count - 1)];

  const go = useCallback(
    (dir: 1 | -1) => {
      if (count < 2) return;
      setIndex((i) => (i + dir + count) % count);
      setCycle((c) => c + 1);
    },
    [count]
  );

  useEffect(() => {
    if (count < 2 || !focused || touch === 'holding') return;
    const wait = (current?.seconds ?? 7) * 1000 + (touch === 'resting' ? 4000 : 0);
    const t = setTimeout(() => {
      setTouch('idle');
      go(1);
    }, wait);
    return () => clearTimeout(t);
  }, [count, focused, touch, current, go, cycle]);

  const swipe = useMemo(() => {
    const hold = () => setTouch('holding');
    const release = () => setTouch('resting');
    return Gesture.Pan()
      .runOnJS(true)
      .activeOffsetX([-16, 16])
      .failOffsetY([-14, 14])
      .onBegin(hold)
      .onEnd((e) => {
        if (e.translationX < -40 || e.velocityX < -450) {
          go(1);
          haptic.select();
        } else if (e.translationX > 40 || e.velocityX > 450) {
          go(-1);
          haptic.select();
        }
      })
      .onFinalize(release);
  }, [go]);

  // A slide's own headline wins; otherwise the built-in copy (same rule as the website).
  const lead = current?.lead || fallbackLead;
  const em = current?.lead || current?.em ? current?.em : fallbackEm;
  const subtitle = current?.subtitle;

  return (
    <View style={[styles.root, { height }]}>
      <GestureDetector gesture={swipe}>
        <View
          style={StyleSheet.absoluteFill}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={`${lead}${em ? ` ${em}` : ''}${subtitle ? `. ${subtitle}` : ''}${count > 1 ? `. Photo ${index + 1} of ${count}` : ''}`}
          accessibilityActions={count > 1 ? [{ name: 'increment' }, { name: 'decrement' }] : undefined}
          onAccessibilityAction={(e) => go(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
        >
          {slides.map((s, i) => {
            const on = i === index;
            return (
              <Animated.View
                key={i}
                pointerEvents="none"
                style={[StyleSheet.absoluteFill, { opacity: on ? 1 : 0, transitionProperty: 'opacity', transitionDuration: FADE_MS, transitionTimingFunction: 'ease-in-out' }]}
              >
                <Animated.View
                  key={on ? `on-${cycle}` : 'off'}
                  style={[
                    StyleSheet.absoluteFill,
                    on && !reduced
                      ? {
                          animationName: { from: { transform: [{ scale: 1 }] }, to: { transform: [{ scale: 1.12 }] } },
                          animationDuration: (s.seconds + 1.5) * 1000,
                          animationTimingFunction: 'linear',
                          animationFillMode: 'forwards',
                        }
                      : null,
                  ]}
                >
                  <Image source={s.source} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} cachePolicy="memory-disk" accessibilityIgnoresInvertColors />
                </Animated.View>
              </Animated.View>
            );
          })}
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.scrim]} />
        </View>
      </GestureDetector>

      <View style={styles.stack} pointerEvents="box-none">
        <Animated.View
          key={`text-${index}-${cycle}`}
          pointerEvents="none"
          style={
            reduced
              ? null
              : {
                  animationName: { from: { opacity: 0, transform: [{ translateY: 16 }] }, to: { opacity: 1, transform: [{ translateY: 0 }] } },
                  animationDuration: 700,
                  animationDelay: 150,
                  animationFillMode: 'both',
                  animationTimingFunction: CSS_EASE_OUT,
                }
          }
        >
          <Display lead={lead} em={em} size={34} color={colors.onBand} align="center" shadow />
          {subtitle ? (
            <AppText variant="body" numberOfLines={3} style={styles.subtitle}>
              {subtitle}
            </AppText>
          ) : null}
        </Animated.View>
        {count > 1 ? (
          <View style={styles.dashes} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {slides.map((s, i) => (
              <View key={i} style={styles.dash}>
                {i === index ? (
                  <Animated.View
                    key={`fill-${cycle}`}
                    style={[
                      styles.dashFill,
                      reduced
                        ? { width: '100%' }
                        : {
                            animationName: { from: { width: '0%' }, to: { width: '100%' } },
                            animationDuration: s.seconds * 1000,
                            animationTimingFunction: 'linear',
                            animationFillMode: 'forwards',
                            animationPlayState: touch === 'holding' || !focused ? 'paused' : 'running',
                          },
                    ]}
                  />
                ) : null}
              </View>
            ))}
          </View>
        ) : null}
        {footer}
      </View>

      {top ? <View style={styles.top}>{top}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { overflow: 'hidden', backgroundColor: colors.band },
  scrim: gradient('linear-gradient(180deg, rgba(12,36,64,0.45) 0%, rgba(12,36,64,0.15) 30%, rgba(12,36,64,0.25) 60%, rgba(12,36,64,0.7) 100%)'),
  top: { position: 'absolute', left: 0, right: 0, top: 0 },
  stack: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: screenPadding, paddingBottom: spacing.xl, gap: spacing.lg, alignItems: 'stretch' },
  subtitle: { color: 'rgba(255,255,255,0.9)', textAlign: 'center', marginTop: spacing.sm, fontSize: 15, lineHeight: 23 },
  dashes: { flexDirection: 'row', justifyContent: 'center', gap: 10 },
  dash: { width: 32, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)', overflow: 'hidden' },
  dashFill: { height: 3, backgroundColor: colors.onBand },
});
