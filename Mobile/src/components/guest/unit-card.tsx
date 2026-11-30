import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";
import { PressScale } from "@/components/motion";
import type { UnitSummary } from "@/api/endpoints/guest";
import { AppText, Icon } from "@/components/ui";
import { useFormat, useT } from "@/i18n";
import { colors, radii, shadows, spacing } from "@/theme";

/** A stay in a list: photo, name, place, size and the server's "from" price. */
export function UnitCard({
  unit,
  onPress,
  compact = false,
  trailing,
}: {
  unit: UnitSummary;
  onPress: () => void;
  compact?: boolean;
  trailing?: React.ReactNode;
}) {
  const t = useT();
  const f = useFormat();
  const photo = unit.cover_url || unit.photo_urls?.[0] || null;
  const place = unit.project || unit.compound || unit.area;
  const facts = [
    unit.beds ? t("common.beds", { count: unit.beds }) : null,
    unit.guests ? t("common.guests", { count: unit.guests }) : null,
  ].filter(Boolean);
  return (
    <View style={[styles.wrap, compact && styles.compact]}>
      <PressScale
        accessibilityRole="button"
        accessibilityLabel={[unit.title, place].filter(Boolean).join(", ")}
        onPress={onPress}
        style={styles.card}
      >
        <View>
          {photo ? (
            <Image
              source={{ uri: photo }}
              style={[styles.photo, compact && styles.photoCompact]}
              contentFit="cover"
              transition={150}
              recyclingKey={unit.id}
            />
          ) : (
            <View
              style={[
                styles.photo,
                compact && styles.photoCompact,
                styles.noPhoto,
              ]}
            >
              <Icon name="image-outline" color={colors.textSecondary} />
            </View>
          )}
        </View>
        <View style={styles.body}>
          <AppText variant="bodyStrong" numberOfLines={2}>
            {unit.title}
          </AppText>
          {place ? (
            <View style={styles.row}>
              <Icon
                name="location-outline"
                size={14}
                color={colors.textSecondary}
              />
              <AppText
                variant="secondary"
                numberOfLines={1}
                style={styles.flex}
              >
                {place}
              </AppText>
            </View>
          ) : null}
          {facts.length ? (
            <AppText variant="secondary">{facts.join(" · ")}</AppText>
          ) : null}
          {unit.from_price ? (
            <AppText variant="label" style={styles.price}>
              {t("common.from", {
                price: f.money(unit.from_price, unit.price_currency),
              })}
              <AppText variant="secondary">{` ${t("common.perNight")}`}</AppText>
            </AppText>
          ) : null}
        </View>
      </PressScale>
      {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderCurve: "continuous",
    overflow: "hidden",
    boxShadow: shadows.card,
  },
  wrap: { position: "relative" },
  compact: { width: 260 },
  pressed: { opacity: 0.92 },
  photo: {
    width: "100%",
    aspectRatio: 4 / 3,
    backgroundColor: colors.surfaceMuted,
  },
  photoCompact: { aspectRatio: 3 / 2 },
  noPhoto: { alignItems: "center", justifyContent: "center" },
  trailing: { position: "absolute", top: spacing.xs, right: spacing.xs },
  body: { padding: spacing.md, gap: spacing.xxs },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.xxs },
  flex: { flex: 1 },
  price: { marginTop: spacing.xxs, color: colors.primary },
});
