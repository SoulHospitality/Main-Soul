import { useMutation, useQuery } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { toApiError } from '@/api/errors';
import { useCatalog } from '@/api/guest-queries';
import { Chip } from '@/components/guest';
import { AppHeader, AppText, Card, EmptyState, Icon, LoadingIndicator, PrimaryButton, SecondaryButton, TextInput } from '@/components/ui';
import { useSiteT } from '@/i18n/site';
import { colors, screenPadding, spacing } from '@/theme';
import { FormNotice } from '../auth/form';

/** Same choices the website form sends (Client/src/pages/BecomeAHostPage.jsx; the server checks them). */
const FURNISHING = [
  { value: 'Fully Furnished', key: 'fullyFurnished' },
  { value: 'Semi Furnished', key: 'semiFurnished' },
  { value: 'Unfurnished', key: 'unfurnished' },
  { value: 'Negotiable', key: 'negotiable' },
];
const CONTACT_TIMES = [
  { value: 'Morning (9am–12pm)', key: 'morning' },
  { value: 'Afternoon (12pm–5pm)', key: 'afternoon' },
  { value: 'Evening (5pm–9pm)', key: 'evening' },
  { value: 'Anytime', key: 'anytime' },
];
const COUNTRY_CODES = ['+20', '+966', '+971', '+974', '+965', '+973', '+968', '+962', '+961', '+212', '+1', '+44', '+33', '+49'];
const UNIT_TYPES = ['Apartment', 'Studio', 'Villa', 'Penthouse', 'Chalet', 'Duplex', 'Hotel Room'];
const FALLBACK_AREAS = ['North Coast', 'Red Sea', 'Ain Sokhna'];

function Screen({ title, children }: { title: string; children: React.ReactNode }) {
  const router = useRouter();
  return (
    <View style={styles.root}>
      <AppHeader title={title} onBack={() => (router.canGoBack() ? router.back() : router.replace('/guest'))} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </View>
  );
}

function Choice({ label, options, value, onChange }: { label: string; options: { value: string; label: string }[]; value: string; onChange: (v: string) => void }) {
  return (
    <View style={styles.choice}>
      <AppText variant="label">{label}</AppText>
      <View style={styles.chips}>
        {options.map((o) => (
          <Chip key={o.value} label={o.label} selected={value === o.value} onPress={() => onChange(o.value)} />
        ))}
      </View>
    </View>
  );
}

/** Become a host (website /owners): an owner asks the team to call them about listing a home. */
export function BecomeAHost() {
  const st = useSiteT();
  const catalog = useCatalog();
  const empty = { fullName: '', email: '', countryCode: '+20', phone: '', destination: '', project: '', furnishing: '', propertyType: '', contactTime: '' };
  const [form, setForm] = useState(empty);
  const set = (k: keyof typeof empty) => (v: string) => setForm((f) => (k === 'destination' ? { ...f, destination: v, project: '' } : { ...f, [k]: v }));
  const destinations = catalog.data?.destinations?.length ? catalog.data.destinations : FALLBACK_AREAS;
  const projects = form.destination && form.destination !== 'Other' ? (catalog.data?.projectsByDestination?.[form.destination] ?? []) : [];
  const ready = Boolean(form.fullName.trim() && /^\S+@\S+\.\S+$/.test(form.email.trim()) && form.phone.trim() && form.destination && form.project && form.furnishing && form.propertyType && form.contactTime);
  const send = useMutation({
    mutationFn: async () =>
      (
        await api.post('/host-requests', {
          full_name: form.fullName.trim(),
          email: form.email.trim(),
          country_code: form.countryCode,
          phone: form.phone.trim(),
          destination: form.destination,
          project: form.project,
          furnishing_status: form.furnishing,
          property_type: form.propertyType,
          preferred_contact_time: form.contactTime,
        })
      ).data,
    onSuccess: () => setForm({ ...empty, countryCode: form.countryCode }),
  });
  return (
    <Screen title={st('nav.becomeAHost')}>
      <AppText variant="index">{st('owners.eyebrow')}</AppText>
      <AppText variant="title">{st('owners.title')}</AppText>
      <AppText variant="secondary">{st('owners.subtitle')}</AppText>
      {[0, 1, 2].map((i) => (
        <View key={i} style={styles.bullet}>
          <Icon name="checkmark-circle-outline" size={18} color={colors.primary} />
          <AppText style={styles.flex}>{st(`owners.bullet${i}`)}</AppText>
        </View>
      ))}
      <Card>
        <AppText variant="heading">{st('owners.formTitle')}</AppText>
        <AppText variant="secondary">{st('owners.formBody')}</AppText>
        <TextInput label={st('owners.fullName')} value={form.fullName} onChangeText={set('fullName')} autoComplete="name" />
        <TextInput label={st('owners.email')} value={form.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
        <Choice label={st('owners.countryCode')} options={COUNTRY_CODES.map((c) => ({ value: c, label: c }))} value={form.countryCode} onChange={set('countryCode')} />
        <TextInput label={st('owners.phone')} value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad" autoComplete="tel" />
        <Choice label={st('owners.destination')} options={[...destinations, 'Other'].map((d) => ({ value: d, label: d === 'Other' ? st('owners.other') : d }))} value={form.destination} onChange={set('destination')} />
        {form.destination ? (
          <Choice label={st('owners.project')} options={[...projects, 'Other'].map((p) => ({ value: p, label: p === 'Other' ? st('owners.other') : p }))} value={form.project} onChange={set('project')} />
        ) : null}
        <Choice label={st('owners.propertyType')} options={UNIT_TYPES.map((u) => ({ value: u, label: u }))} value={form.propertyType} onChange={set('propertyType')} />
        <Choice label={st('owners.furnishing')} options={FURNISHING.map((o) => ({ value: o.value, label: st(`owners.${o.key}`) }))} value={form.furnishing} onChange={set('furnishing')} />
        <Choice label={st('owners.contactTime')} options={CONTACT_TIMES.map((o) => ({ value: o.value, label: st(`owners.${o.key}`) }))} value={form.contactTime} onChange={set('contactTime')} />
        {send.isSuccess ? <FormNotice tone="info" text={st('owners.success')} /> : null}
        {send.error ? <FormNotice tone="danger" text={toApiError(send.error).message || st('owners.error')} /> : null}
        <PrimaryButton title={send.isPending ? st('owners.sending') : st('owners.submit')} disabled={!ready} loading={send.isPending} onPress={() => send.mutate()} />
      </Card>
    </Screen>
  );
}

/** A job post: a name (title) and a description. */
interface Job {
  id: number | string;
  title: string;
  description?: string | null;
}

/** Careers (website /careers): open positions and the application with a CV (PDF or photo). */
export function Careers() {
  const st = useSiteT();
  const jobs = useQuery({ queryKey: ['careers', 'jobs'], queryFn: async () => (await api.get<{ items: Job[] }>('/recruitment/jobs')).data.items ?? [] });
  const [applying, setApplying] = useState<Job | null>(null);
  return (
    <Screen title={st('careers.eyebrow')}>
      <AppText variant="title">{st('careers.title')}</AppText>
      <AppText variant="secondary">{st('careers.subtitle')}</AppText>
      {jobs.isLoading ? (
        <LoadingIndicator label={st('careers.loading')} />
      ) : jobs.error ? (
        <EmptyState icon="cloud-offline-outline" title={st('careers.failed')} />
      ) : !jobs.data?.length ? (
        <EmptyState icon="briefcase-outline" title={st('careers.empty')} />
      ) : (
        jobs.data.map((j) => (
          <Card key={j.id}>
            <AppText variant="heading">{j.title}</AppText>
            {j.description ? <AppText selectable>{j.description}</AppText> : null}
            {applying?.id === j.id ? <ApplyForm job={j} onDone={() => setApplying(null)} /> : <PrimaryButton title={st('careers.applyNow')} onPress={() => setApplying(j)} />}
          </Card>
        ))
      )}
    </Screen>
  );
}

/** 7 to 15 digits, with an optional +, spaces or dashes (the server checks the same). */
export function isPhone(v: string) {
  const digits = v.replace(/\D/g, '');
  return /^\+?[\d\s-]+$/.test(v.trim()) && digits.length >= 7 && digits.length <= 15;
}

function ApplyForm({ job, onDone }: { job: Job; onDone: () => void }) {
  const st = useSiteT();
  const [form, setForm] = useState({ fullName: '', email: '', phone: '' });
  const [cv, setCv] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  // Name, phone, email and a CV are all required (Server/src/routes/recruitment.js applicantError).
  const ready = useMemo(() => Boolean(form.fullName.trim() && isPhone(form.phone) && /^\S+@\S+\.\S+$/.test(form.email.trim()) && cv), [form, cv]);
  const pick = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/*'],
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (!res.canceled && res.assets[0]) setCv(res.assets[0]);
  };
  const send = useMutation({
    mutationFn: async () => {
      const body = new FormData();
      body.append('job_id', String(job.id));
      body.append('full_name', form.fullName.trim());
      body.append('email', form.email.trim());
      body.append('phone', form.phone.trim());
      body.append('resume', { uri: cv!.uri, name: cv!.name || 'cv.pdf', type: cv!.mimeType || 'application/pdf' } as unknown as Blob);
      return (await api.post('/recruitment/apply', body, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60_000 })).data;
    },
  });
  if (send.isSuccess) {
    return (
      <View style={styles.choice}>
        <FormNotice tone="info" text={st('careers.success')} />
        <SecondaryButton title={st('careers.cancel')} onPress={onDone} />
      </View>
    );
  }
  return (
    <View style={styles.choice}>
      <AppText variant="bodyStrong">{`${st('careers.applyFor')} ${job.title}`}</AppText>
      <TextInput label={st('careers.fullName')} value={form.fullName} onChangeText={(v) => setForm((f) => ({ ...f, fullName: v }))} autoComplete="name" />
      <TextInput label={st('careers.phone')} value={form.phone} onChangeText={(v) => setForm((f) => ({ ...f, phone: v }))} keyboardType="phone-pad" autoComplete="tel" />
      <TextInput label={st('careers.email')} value={form.email} onChangeText={(v) => setForm((f) => ({ ...f, email: v }))} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
      <SecondaryButton title={cv ? cv.name : st('careers.cv')} icon="document-attach-outline" onPress={() => void pick()} />
      {!cv ? <AppText variant="caption">{st('careers.needCv')}</AppText> : null}
      {send.error ? <FormNotice tone="danger" text={toApiError(send.error).message || st('careers.submitFail')} /> : null}
      <PrimaryButton title={send.isPending ? st('careers.submitting') : st('careers.submit')} disabled={!ready} loading={send.isPending} onPress={() => send.mutate()} />
      <SecondaryButton title={st('careers.cancel')} onPress={onDone} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  body: { padding: screenPadding, gap: spacing.md, paddingBottom: spacing.xxxl },
  flex: { flex: 1 },
  bullet: { flexDirection: 'row', gap: spacing.xs, alignItems: 'flex-start' },
  choice: { gap: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
});
