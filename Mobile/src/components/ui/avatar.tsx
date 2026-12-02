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

/** Soft background + strong foreground pairs (each ≥ 4.5:1). */
const TINTS = [
  { bg: '#e3ecf8', fg: '#163d68' },
  { bg: '#e3f2ea', fg: '#17663f' },
  { bg: '#fbefdc', fg: '#8a4b00' },
  { bg: '#f3e8f7', fg: '#6b2c86' },
  { bg: '#e2f3f5', fg: '#0f5f6b' },
  { bg: '#fbe6e4', fg: '#a3241b' },
] as const;

export function tintFor(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TINTS[h % TINTS.length]!;
}

export function Avatar({ name, imageUrl, size = sizes.avatar }: { name: string; imageUrl?: string | null; size?: number }) {
  const shape = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={name} style={[styles.base, shape, !imageUrl && { backgroundColor: tintFor(name).bg }]}>
      {imageUrl ? (
        <Image source={{ uri: imageUrl }} style={shape} contentFit="cover" transition={150} />
      ) : (
        <AppText variant="label" style={{ color: tintFor(name).fg, fontSize: Math.round(size * 0.38), lineHeight: Math.round(size * 0.5) }}>
          {initialsOf(name)}
        </AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: colors.surfaceSelected },
});
