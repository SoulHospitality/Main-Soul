import { BANK_ACCOUNT_LABELS, BANK_ACCOUNTS, BOOKING_SOURCES, MANUAL_PAYMENT_METHODS, PAYMENT_METHOD_LABELS, unitSelectLabel } from '@pms/formatters';
import { salesUsersForActor } from '@pms/permissions';
import { housekeepingFeeForUnit } from '@site/utils/housekeeping';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '@/api/client';
import { toApiError } from '@/api/errors';
import { useSession } from '@/auth/session-store';
import { addDays, nightsBetween, todayInCairo } from '@/booking/stay';
import { Chip, DateRangeCalendar, Section, Stepper } from '@/components/guest';
import { AppText, Card, Icon, Modal, PrimaryButton, SearchInput, TextInput } from '@/components/ui';
import { canWritePage } from '@/pms/access';
import { colors, radii, screenPadding, shadows, spacing } from '@/theme';
import { FormNotice } from '../auth/form';
import { money, NoAccess, StackScreen } from './shared';

interface UnitOption {
  id: string;
  title?: string | null;
  unit_number?: string | null;
  project?: string | null;
  compound?: string | null;
  property_type?: string | null;
  price_per_night?: number | string | null;
  guests?: number | null;
  status?: string | null;
}
interface SalesUser {
  id: number;
  full_name?: string | null;
  username?: string | null;
}

/** Nights a stay covers (check-in up to the night before check-out), for the calendar. */
function blockedNights(ranges: { check_in: string; check_out: string }[]): Set<string> {
  const out = new Set<string>();
  for (const r of ranges) {
    let d = String(r.check_in).slice(0, 10);
    const end = String(r.check_out).slice(0, 10);
    for (let i = 0; d < end && i < 400; i += 1, d = addDays(d, 1)) out.add(d);
  }
  return out;
}

export function StaffNewReservation() {
  const user = useSession((s) => s.staffUser);
  return (
    <StackScreen title="New reservation">
      {canWritePage(user, 'reservations') ? <ReservationForm /> : <NoAccess what="new reservations" />}
    </StackScreen>
  );
}

/**
 * The website PMS's "New reservation" (ManualReservationForm), in the app: same fields, same checks before sending,
 * same endpoint (POST /pms/reservations). The server re-checks availability, roles, nights, utilities and money.
 * EGP only here; USD reservations (live exchange rate) stay on the website.
 */
function ReservationForm() {
  const router = useRouter();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ unit?: string; checkin?: string }>();
  const user = useSession((s) => s.staffUser);
  const isAdmin = user?.role === 'admin';
  const today = todayInCairo();

  const units = useQuery({ queryKey: ['pms', 'units', 'bookable'], queryFn: async () => (await api.get<UnitOption[]>('/pms/units')).data ?? [] });
  const sales = useQuery({ queryKey: ['pms', 'users', 'sales'], queryFn: async () => (await api.get<SalesUser[]>('/pms/users/sales')).data ?? [] });
  const salesUsers: SalesUser[] = useMemo(() => salesUsersForActor(sales.data ?? [], user), [sales.data, user]);

  const [unitId, setUnitId] = useState<string>(params.unit ?? '');
  const [pickUnit, setPickUnit] = useState(false);
  const [unitSearch, setUnitSearch] = useState('');
  const [checkin, setCheckin] = useState<string | null>(params.checkin ?? null);
  const [checkout, setCheckout] = useState<string | null>(null);
  const [month, setMonth] = useState((params.checkin ?? today).slice(0, 7));
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [nannies, setNannies] = useState(0);
  const [guest, setGuest] = useState({ name: '', phone: '', email: '', nationality: '' });
  const [price, setPrice] = useState('');
  const [downPayment, setDownPayment] = useState('');
  const [housekeeping, setHousekeeping] = useState('');
  const [insurance, setInsurance] = useState('');
  const [utilities, setUtilities] = useState('');
  const [beach, setBeach] = useState('');
  const [source, setSource] = useState('');
  const [salesId, setSalesId] = useState<string>(user?.role === 'admin' ? '' : String(user?.id ?? ''));
  const [owner, setOwner] = useState(false);
  const [method, setMethod] = useState<'cash' | 'instapay' | 'other'>('cash');
  const [bank, setBank] = useState('');
  const [methodNote, setMethodNote] = useState('');
  const [notes, setNotes] = useState('');
  const [proof, setProof] = useState<{ uri: string; name: string; type: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const unit = (units.data ?? []).find((u) => String(u.id) === String(unitId));
  const blocked = useQuery({
    queryKey: ['pms', 'blocked-dates', unitId],
    queryFn: async () => (await api.get<{ check_in: string; check_out: string }[]>('/pms/reservations/blocked-dates', { params: { unit_id: unitId } })).data ?? [],
    enabled: !!unitId,
  });
  const blockedSet = useMemo(() => blockedNights(blocked.data ?? []), [blocked.data]);
  const nights = checkin && checkout ? nightsBetween(checkin, checkout) : 0;
  const unitMin = Number(unit?.price_per_night) || 0;
  // The unit's own price until staff type another (also when opened from the schedule with the unit chosen).
  const priceValue = price !== '' ? price : unitMin ? String(unitMin) : '';
  const nightly = parseFloat(priceValue) || 0;
  const hkDefault = unit ? housekeepingFeeForUnit(unit) : 0;
  const total = nightly * nights;

  const choose = (u: UnitOption) => {
    setUnitId(String(u.id));
    setPrice('');
    setCheckout(null);
    setPickUnit(false);
  };
  const moveMonth = (delta: number) => {
    const [y, m] = month.split('-').map(Number) as [number, number];
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  };

  /** The website's checks before sending (Reservations.jsx handleSave); the server checks again. */
  const problem = (): string | null => {
    if (!unitId) return 'Choose the unit';
    if (!checkin || !checkout || nights < 1) return 'Choose check-in and check-out';
    if (!guest.phone.trim()) return 'Mobile number is required';
    if (!isAdmin && !owner && unitMin > 0 && nightly > 0 && nightly + 0.009 < unitMin) return `The nightly price can't be under this unit's minimum (EGP ${Math.ceil(unitMin).toLocaleString('en-EG')})`;
    if (!owner && !salesId) return 'Please select a Sales Person or mark as Owner Reservation';
    if (!owner && adults < 1) return 'At least 1 adult is required';
    if (!owner && utilities.trim() === '') return 'Enter the utilities per night for this stay (0 if none)';
    if (!owner && method === 'other' && !methodNote.trim()) return 'Add a comment for the Other payment method';
    if (!owner && method === 'instapay' && !bank) return 'Choose the ADIB or CIB account for InstaPay';
    if (!owner && method === 'instapay' && !proof) return 'Upload the InstaPay transfer proof';
    return null;
  };

  const save = useMutation({
    mutationFn: async () => {
      const payload: Record<string, string | number | boolean | undefined> = {
        unit_id: unitId,
        guest_name: guest.name.trim(),
        guest_phone: guest.phone.trim(),
        guest_email: guest.email.trim(),
        guest_nationality: guest.nationality.trim(),
        adults,
        children,
        nanny_count: nannies,
        check_in: checkin!,
        check_out: checkout!,
        price_per_night: priceValue,
        total_amount: total ? String(total) : '',
        down_payment: downPayment,
        housekeeping_fees: housekeeping !== '' ? Number(housekeeping) || 0 : 0,
        insurance,
        booking_source: source,
        sales_person_id: owner ? '' : salesId,
        is_owner_reservation: owner,
        notes,
        utilities_cost_override: owner ? '' : utilities,
        beach_access_fees: owner ? 0 : beach !== '' ? Number(beach) : undefined,
        payment_method: method,
        payment_method_note: method === 'other' ? methodNote : '',
        bank_account: method === 'instapay' ? bank : '',
        currency: 'EGP',
      };
      // The proof belongs to InstaPay only (cash and other methods have none).
      if (proof && method === 'instapay') {
        const fd = new FormData();
        for (const [k, v] of Object.entries(payload)) {
          if (v !== '' && v !== null && v !== undefined) fd.append(k, typeof v === 'boolean' ? (v ? '1' : '0') : String(v));
        }
        fd.append('transfer_proof', proof as unknown as Blob);
        return (await api.post('/pms/reservations', fd, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60_000 })).data;
      }
      const clean = Object.fromEntries(Object.entries(payload).filter(([, v]) => v !== undefined));
      return (await api.post('/pms/reservations', clean)).data;
    },
    onSuccess: (data: { id?: number; reservation?: { id?: number } }) => {
      void qc.invalidateQueries({ queryKey: ['pms'] });
      const id = data?.id ?? data?.reservation?.id;
      if (id) router.replace(`/staff/bookings/${id}`);
      else router.back();
    },
  });

  const submit = () => {
    const p = problem();
    setFormError(p);
    if (!p && !save.isPending) save.mutate();
  };

  const pickProof = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    const a = res.assets?.[0];
    if (!res.canceled && a) setProof({ uri: a.uri, name: a.fileName || 'transfer.jpg', type: a.mimeType || 'image/jpeg' });
  };

  const term = unitSearch.trim().toLowerCase();
  const unitList = (units.data ?? []).filter((u) => !term || [u.unit_number, u.title, u.project, u.compound].join(' ').toLowerCase().includes(term));
  const err = save.error ? toApiError(save.error).message : null;

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 120 + insets.bottom }]} keyboardShouldPersistTaps="handled">
        <Section title="Unit and dates">
          <Pressable accessibilityRole="button" accessibilityLabel="Choose the unit" onPress={() => setPickUnit(true)} style={styles.picker}>
            <Icon name="home-outline" size={18} color={colors.primary} />
            <AppText variant="bodyStrong" style={styles.flex} numberOfLines={1}>
              {unit ? unitSelectLabel(unit) : 'Choose the unit'}
            </AppText>
            <Icon name="chevron-down" size={18} color={colors.textSecondary} />
          </Pressable>
          {unitId ? (
            <Card>
              <DateRangeCalendar
                month={month}
                today={today}
                blocked={blockedSet}
                checkin={checkin}
                checkout={checkout}
                onChange={({ checkin: a, checkout: b }) => {
                  setCheckin(a);
                  setCheckout(b);
                }}
                onMonthChange={moveMonth}
              />
            </Card>
          ) : null}
          {nights > 0 ? <AppText variant="secondary">{`${checkin} → ${checkout} · ${nights} night${nights === 1 ? '' : 's'}`}</AppText> : null}
        </Section>

        <Section title="Guest">
          <TextInput label="Guest name" value={guest.name} onChangeText={(v) => setGuest((g) => ({ ...g, name: v }))} autoComplete="name" />
          <TextInput label="Mobile *" value={guest.phone} onChangeText={(v) => setGuest((g) => ({ ...g, phone: v }))} keyboardType="phone-pad" autoComplete="tel" />
          <TextInput label="Email" value={guest.email} onChangeText={(v) => setGuest((g) => ({ ...g, email: v }))} keyboardType="email-address" autoCapitalize="none" />
          <TextInput label="Nationality" value={guest.nationality} onChangeText={(v) => setGuest((g) => ({ ...g, nationality: v }))} />
          <Card>
            <Stepper label="Adults" value={adults} min={owner ? 0 : 1} max={30} onChange={setAdults} />
            <Stepper label="Children" value={children} min={0} max={30} onChange={setChildren} />
            <Stepper label="Nannies" value={nannies} min={0} max={10} onChange={setNannies} />
          </Card>
        </Section>

        <Section title="Price">
          <View style={styles.switchRow}>
            <AppText variant="bodyStrong" style={styles.flex}>
              Owner reservation
            </AppText>
            <Switch value={owner} onValueChange={setOwner} trackColor={{ true: colors.primary }} />
          </View>
          <TextInput label={unitMin ? `Price per night (min EGP ${Math.ceil(unitMin).toLocaleString('en-EG')})` : 'Price per night'} value={priceValue} onChangeText={(v) => setPrice(v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" />
          {total > 0 ? <AppText variant="secondary">{`Stay: ${money(total)} for ${nights} night${nights === 1 ? '' : 's'}`}</AppText> : null}
          <TextInput label="Down payment" value={downPayment} onChangeText={(v) => setDownPayment(v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" />
          <TextInput label={hkDefault ? `Housekeeping fee, optional (usual EGP ${hkDefault.toLocaleString('en-EG')})` : 'Housekeeping fee, optional'} value={housekeeping} onChangeText={(v) => setHousekeeping(v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" />
          <TextInput label="Insurance" value={insurance} onChangeText={(v) => setInsurance(v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" />
          {!owner ? (
            <>
              <TextInput label="Utilities per night * (0 if none)" value={utilities} onChangeText={(v) => setUtilities(v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" />
              <TextInput label="Beach access fees (leave empty to calculate)" value={beach} onChangeText={(v) => setBeach(v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" />
            </>
          ) : null}
        </Section>

        <Section title="Booking">
          <AppText variant="index">Source</AppText>
          <View style={styles.chips}>
            {BOOKING_SOURCES.map((s: string) => (
              <Chip key={s} label={s} selected={source === s} onPress={() => setSource(source === s ? '' : s)} />
            ))}
          </View>
          {!owner ? (
            <>
              <AppText variant="index">Sales person *</AppText>
              <View style={styles.chips}>
                {salesUsers.map((u) => (
                  <Chip key={u.id} label={u.full_name || u.username || `#${u.id}`} selected={salesId === String(u.id)} onPress={() => setSalesId(String(u.id))} />
                ))}
              </View>
              <AppText variant="index">Payment method</AppText>
              <View style={styles.chips}>
                {MANUAL_PAYMENT_METHODS.map((m: string) => (
                  <Chip key={m} label={PAYMENT_METHOD_LABELS[m as keyof typeof PAYMENT_METHOD_LABELS] ?? m} selected={method === m} onPress={() => setMethod(m as typeof method)} />
                ))}
              </View>
              {method === 'instapay' ? (
                <View style={styles.chips}>
                  {BANK_ACCOUNTS.map((b: string) => (
                    <Chip key={b} label={`InstaPay to ${BANK_ACCOUNT_LABELS[b as keyof typeof BANK_ACCOUNT_LABELS] ?? b}`} selected={bank === b} onPress={() => setBank(b)} />
                  ))}
                </View>
              ) : null}
              {method === 'other' ? <TextInput label="Payment comment *" value={methodNote} onChangeText={setMethodNote} multiline /> : null}
              {method === 'instapay' ? (
              <Pressable accessibilityRole="button" onPress={() => void (proof ? setProof(null) : pickProof())} style={styles.picker}>
                <Icon name={proof ? 'checkmark-circle' : 'image-outline'} size={18} color={proof ? colors.success : colors.primary} />
                <AppText variant="bodyStrong" style={styles.flex}>
                  {proof ? `Transfer proof: ${proof.name}` : 'Add the InstaPay transfer proof *'}
                </AppText>
                {proof ? <Icon name="close" size={18} color={colors.textSecondary} /> : null}
              </Pressable>
              ) : null}
            </>
          ) : null}
          <TextInput label="Notes" value={notes} onChangeText={setNotes} multiline />
        </Section>
        {formError ? <FormNotice tone="danger" text={formError} /> : null}
        {err ? <FormNotice tone="danger" text={err} /> : null}
      </ScrollView>

      <View style={[styles.bar, { paddingBottom: insets.bottom + spacing.sm }]}>
        <PrimaryButton title="Create reservation" onPress={submit} loading={save.isPending} />
      </View>

      <Modal visible={pickUnit} title="Choose the unit" onClose={() => setPickUnit(false)}>
        <SearchInput value={unitSearch} onChangeText={setUnitSearch} placeholder="Unit number, project…" />
        <FlatList
          style={styles.unitList}
          data={unitList}
          keyExtractor={(u) => String(u.id)}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => (
            <Pressable accessibilityRole="button" onPress={() => choose(item)} style={({ pressed }) => [styles.unitRow, pressed && { backgroundColor: colors.surfaceSelected }]}>
              <View style={styles.flex}>
                <AppText variant="bodyStrong">{unitSelectLabel(item)}</AppText>
                <AppText variant="caption">{[item.property_type, Number(item.price_per_night) > 0 ? `from ${money(Number(item.price_per_night))}` : null].filter(Boolean).join(' · ')}</AppText>
              </View>
              {String(item.id) === String(unitId) ? <Icon name="checkmark" size={18} color={colors.primary} /> : null}
            </Pressable>
          )}
        />
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  flex: { flex: 1 },
  content: { padding: screenPadding, gap: spacing.xl },
  picker: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 52, paddingHorizontal: spacing.md, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  switchRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: screenPadding, paddingTop: spacing.sm, backgroundColor: colors.surface, boxShadow: shadows.raised },
  unitList: { maxHeight: 460, marginTop: spacing.sm },
  unitRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm, paddingHorizontal: spacing.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
});
