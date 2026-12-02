import { useIsFocused } from 'expo-router';
import { Image, type ImageSource } from 'expo-image';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import type { SiteSlide } from '@/api/endpoints/guest';
import { CSS_EASE_OUT, haptic } from '@/components/motion';
import { AppText } from '@/components/ui';
import { gradient } from '@/components/gradient';
import { colors, radii, screenPadding, spacing } from '@/theme';

export interface HeroSlide {
  source: ImageSource | number;
  seconds: number;
  title?: string;
  subtitle?: string;
}

/** Slides from the PMS controller in the guest's language; the first line light, the second strong. */
export function toHeroSlides(slides: SiteSlide[], language: 'en' | 'ar'): HeroSlide[] {
  return slides.map((s) => {
    const pick = (en?: string, ar?: string) => (language === 'ar' ? ar || en : en || ar) || '';
    const title = [pick(s.title_light_en, s.title_light_ar), pick(s.title_em_en, s.title_em_ar)].filter(Boolean).join(' ');
    return { source: { uri: s.src }, seconds: Math.min(60, Math.max(2, Number(s.seconds) || 7)), title: title || undefined, subtitle: pick(s.subtitle_en, s.subtitle_ar) || undefined };
  });
}

const FADE_MS = 900;

/**
 * The home screen's animated slideshow (rare-tier delight, purpose: atmosphere + orientation):
 * each photo slowly zooms (Ken Burns) and cross-fades into the next; the headline rises in with each slide;
 * guests can swipe; it pauses while touched or when Home isn't in front. Reduce Motion: no zoom, no rise.
 */
export function HeroSlideshow({
  slides,
  height,
  fallbackTitle,
  fallbackSubtitle,
  top,
  bottomInset = 0,
}: {
  slides: HeroSlide[];
  height: number;
  fallbackTitle: string;
  fallbackSubtitle?: string;
  /** Content pinned to the top of the photo (logo, greeting). */
  top?: ReactNode;
  /** Space kept clear at the bottom (for the search card that overlaps the photo). */
  bottomInset?: number;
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

  // Autoplay: each slide stays for its own seconds.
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

  const title = current?.title || fallbackTitle;
  const subtitle = current?.subtitle ?? (current?.title ? undefined : fallbackSubtitle);

  return (
    <GestureDetector gesture={swipe}>
      <View
        style={[styles.root, { height }]}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`${title}${subtitle ? `. ${subtitle}` : ''}${count > 1 ? `. Photo ${index + 1} of ${count}` : ''}`}
        accessibilityActions={count > 1 ? [{ name: 'increment' }, { name: 'decrement' }] : undefined}
        onAccessibilityAction={(e) => go(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
      >
        {slides.map((s, i) => {
          const on = i === index;
          return (
            <Animated.View
              key={i}
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                { opacity: on ? 1 : 0, transitionProperty: 'opacity', transitionDuration: FADE_MS, transitionTimingFunction: 'ease-in-out' },
              ]}
            >
              {/* Ken Burns: restarts each time this slide comes back. */}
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

        {/* Readability: darker at the top (status bar) and the bottom (text), clear in the middle. */}
        <View pointerEvents="none" style={[styles.scrim, styles.scrimTop]} />
        <View pointerEvents="none" style={[styles.scrim, styles.scrimBottom]} />

        {top ? <View style={styles.top}>{top}</View> : null}

        <View style={[styles.copy, { paddingBottom: bottomInset + spacing.md }]} pointerEvents="box-none">
          <Animated.View
            key={`text-${index}-${cycle}`}
            style={
              reduced
                ? null
                : {
                    animationName: { from: { opacity: 0, transform: [{ translateY: 14 }] }, to: { opacity: 1, transform: [{ translateY: 0 }] } },
                    animationDuration: 650,
                    animationDelay: 150,
                    animationFillMode: 'both',
                    animationTimingFunction: CSS_EASE_OUT,
                  }
            }
          >
            <AppText variant="display" style={styles.title} numberOfLines={3}>
              {title}
            </AppText>
            {subtitle ? (
              <AppText variant="body" style={styles.subtitle} numberOfLines={3}>
                {subtitle}
              </AppText>
            ) : null}
          </Animated.View>
          {count > 1 ? (
            <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {slides.map((_, i) => (
                <Animated.View
                  key={i}
                  style={[
                    styles.dot,
                    {
                      width: i === index ? 22 : 7,
                      backgroundColor: i === index ? colors.onBand : 'rgba(255,255,255,0.5)',
                      transitionProperty: ['width', 'backgroundColor'],
                      transitionDuration: 300,
                      transitionTimingFunction: CSS_EASE_OUT,
                    },
                  ]}
                />
              ))}
            </View>
          ) : null}
        </View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  root: { overflow: 'hidden', backgroundColor: colors.band },
  scrim: { position: 'absolute', left: 0, right: 0 },
  scrimTop: { top: 0, height: 180, ...gradient('linear-gradient(180deg, rgba(12, 36, 64, 0.55) 0%, rgba(12, 36, 64, 0) 100%)') },
  scrimBottom: { bottom: 0, height: '62%', ...gradient('linear-gradient(180deg, rgba(12, 36, 64, 0) 0%, rgba(12, 36, 64, 0.35) 45%, rgba(12, 36, 64, 0.78) 100%)') },
  top: { position: 'absolute', left: 0, right: 0, top: 0 },
  copy: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: screenPadding, gap: spacing.md },
  title: { color: colors.onBand, fontSize: 34, lineHeight: 40, letterSpacing: -0.8 },
  subtitle: { color: 'rgba(255,255,255,0.88)', marginTop: spacing.xs },
  dots: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  dot: { height: 7, borderRadius: radii.full },
});
