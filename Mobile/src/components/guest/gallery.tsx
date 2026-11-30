import { Image } from 'expo-image';
import { useState } from 'react';
import { FlatList, StyleSheet, useWindowDimensions, View } from 'react-native';
import { AppText } from '@/components/ui';
import { useT } from '@/i18n';
import { colors, radii, spacing } from '@/theme';

/** Swipeable full-width photos with a position counter. */
export function Gallery({ photos, title }: { photos: string[]; title: string }) {
  const t = useT();
  const { width } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const height = Math.round((width * 3) / 4);
  if (!photos.length) return <View style={{ height, backgroundColor: colors.surfaceMuted }} />;
  return (
    <View>
      <FlatList
        data={photos}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(uri, i) => `${i}-${uri}`}
        onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
        renderItem={({ item, index: i }) => (
          <Image
            source={{ uri: item }}
            style={{ width, height }}
            contentFit="cover"
            transition={150}
            accessibilityLabel={`${title}, ${t('unit.photoOf', { index: i + 1, count: photos.length })}`}
          />
        )}
      />
      {photos.length > 1 ? (
        <View style={styles.counter}>
          <AppText variant="caption" style={styles.counterText}>
            {index + 1} / {photos.length}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  counter: { position: 'absolute', bottom: spacing.md, right: spacing.md, backgroundColor: colors.scrim, paddingHorizontal: spacing.xs, paddingVertical: 2, borderRadius: radii.full },
  counterText: { color: colors.textInverse },
});
