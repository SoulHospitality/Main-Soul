import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import { colors, sizes } from '@/theme';
import { AppText } from './app-text';

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

export function Avatar({ name, imageUrl, size = sizes.avatar }: { name: string; imageUrl?: string | null; size?: number }) {
  const shape = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={name} style={[styles.base, shape]}>
      {imageUrl ? (
        <Image source={{ uri: imageUrl }} style={shape} contentFit="cover" transition={150} />
      ) : (
        <AppText variant="label" style={{ color: colors.primary, fontSize: Math.round(size * 0.38) }}>
          {initialsOf(name)}
        </AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: colors.surfaceSelected },
});
