import { Image } from 'expo-image';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { AppText, Icon } from '@/components/ui';
import { photo } from '@/lib/photo';
import { pmsColors } from '@/theme/pms';

/** A unit's photos in the website's order: cover first, then the rest, without repeats. */
export function unitPhotos(u: { cover_url?: string | null; photo_urls?: string[] | null }, max = 8): string[] {
  const list: string[] = [];
  if (u.cover_url) list.push(u.cover_url);
  for (const url of u.photo_urls ?? []) if (url && !list.includes(url)) list.push(url);
  return list.slice(0, max);
}

/**
 * Swipe sideways through a unit's photos inside a list; a tap opens the unit. Only the photo on screen and its
 * neighbour load, so long lists stay quick.
 */
export function PhotoSlider({ photos, onPress, label, aspect = 16 / 10 }: { photos: string[]; onPress: () => void; label: string; aspect?: number }) {
  const [w, setW] = useState(0);
  const [index, setIndex] = useState(0);
  const h = w / aspect;
  const onLayout = (e: LayoutChangeEvent) => setW(Math.round(e.nativeEvent.layout.width));

  if (!photos.length) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={[styles.frame, styles.empty, { aspectRatio: aspect }]}>
        <Icon name="image-outline" size={28} color={pmsColors.muted} />
        <AppText variant="caption">No photos yet</AppText>
      </Pressable>
    );
  }

  return (
    <View style={[styles.frame, { aspectRatio: aspect }]} onLayout={onLayout}>
      {w > 0 ? (
        <FlatList
          data={photos}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          keyExtractor={(p) => p}
          initialNumToRender={1}
          maxToRenderPerBatch={2}
          windowSize={3}
          getItemLayout={(_, i) => ({ length: w, offset: w * i, index: i })}
          onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / w))}
          renderItem={({ item, index: i }) => (
            <Pressable accessibilityRole="button" accessibilityLabel={`${label}, photo ${i + 1} of ${photos.length}`} onPress={onPress}>
              <Image source={{ uri: photo(item, 720) }} style={{ width: w, height: h }} contentFit="cover" transition={150} recyclingKey={item} />
            </Pressable>
          )}
        />
      ) : null}
      {photos.length > 1 ? (
        <>
          <View style={styles.count} pointerEvents="none">
            <AppText variant="caption" style={styles.countText}>{`${index + 1}/${photos.length}`}</AppText>
          </View>
          <View style={styles.dots} pointerEvents="none">
            {photos.map((p, i) => (
              <View key={p} style={[styles.dot, i === index && styles.dotOn]} />
            ))}
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { width: '100%', borderRadius: 14, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: '#eef2f7' },
  empty: { alignItems: 'center', justifyContent: 'center', gap: 4 },
  count: { position: 'absolute', top: 8, right: 8, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.45)' },
  countText: { color: '#fff', fontSize: 11, fontVariant: ['tabular-nums'] },
  dots: { position: 'absolute', bottom: 8, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.5)' },
  dotOn: { backgroundColor: '#fff', width: 14 },
});
