import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { FlatList, Linking, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Switch, View } from 'react-native';
import { api } from '@/api/client';
import { toApiError } from '@/api/errors';
import { useSession } from '@/auth/session-store';
import { SITE_ORIGIN } from '@/config/contact';
import { PageHead, PillTabs, PmsBadge, PmsButton, PmsCard, StatCard } from '@/components/pms/kit';
import { AppText, ConfirmationDialog, Icon, Modal, TextInput } from '@/components/ui';
import { canWritePage } from '@/pms/access';
import { pmsColors, pmsFonts, usePmsTheme, type PmsTone } from '@/theme/pms';
import { FormNotice } from '../auth/form';
import { LoadError, PageGate, SkeletonRows, StackScreen } from './shared';

interface Job {
  id: number | string;
  title: string;
  description: string | null;
  is_open: boolean;
  application_count?: number;
  pending_count?: number;
}
interface Application {
  id: number;
  full_name?: string | null;
  fullName?: string | null;
  email: string | null;
  phone: string | null;
  job_title: string | null;
  status: string;
  resume_url?: string | null;
  cvUrl?: string | null;
  created_at: string | null;
}

/** Same statuses as the website (Server/src/routes/recruitment.js STATUS_OPTIONS). */
const STATUSES = ['Pending', 'Reviewed', 'Shortlisted', 'Rejected'] as const;
const TONE: Record<string, PmsTone> = { Pending: 'amber', Reviewed: 'sky', Shortlisted: 'green', Rejected: 'red' };
/** A job post is a name and a description; applicants send their name, phone, email and CV. */
const EMPTY = { title: '', description: '', is_open: true };

/** The public link to one job post (the careers page opens on it), for LinkedIn and other job boards. */
export function jobPostLink(job: { id: number | string }) {
  return `${SITE_ORIGIN}/careers/${job.id}`;
}

/** Job posts (website /admin/job-offers): the careers page's openings and the applications they receive. */
export function StaffJobs() {
  return (
    <StackScreen title="Job posts">
      <PageGate pages={['job_offers']} what="Job posts">
        <JobsBody />
      </PageGate>
    </StackScreen>
  );
}

function JobsBody() {
  const qc = useQueryClient();
  const theme = usePmsTheme();
  const canEdit = useSession((s) => canWritePage(s.staffUser, 'job_offers'));
  const [tab, setTab] = useState<'jobs' | 'applications'>('jobs');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [editing, setEditing] = useState<(typeof EMPTY & { id?: number | string }) | null>(null);
  const [deleting, setDeleting] = useState<Job | null>(null);
  const summary = useQuery({ queryKey: ['recruitment', 'summary'], queryFn: async () => (await api.get('/recruitment/summary')).data as { openJobs: number; pendingApplications: number; totalApplications: number } });
  const jobs = useQuery({ queryKey: ['recruitment', 'jobs'], queryFn: async () => ((await api.get('/recruitment/jobs/manage')).data?.items ?? []) as Job[] });
  const apps = useQuery({
    queryKey: ['recruitment', 'applications', statusFilter],
    queryFn: async () => ((await api.get('/recruitment/applications', { params: { status: statusFilter || undefined } })).data?.items ?? []) as Application[],
    enabled: tab === 'applications',
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['recruitment'] });

  const toggle = useMutation({ mutationFn: (j: Job) => api.patch(`/recruitment/jobs/${j.id}`, { is_open: !j.is_open }), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (j: Job) => api.delete(`/recruitment/jobs/${j.id}`), onSuccess: refresh });
  const setStatus = useMutation({ mutationFn: ({ id, status }: { id: number; status: string }) => api.patch(`/recruitment/applications/${id}/status`, { status }), onSuccess: refresh });

  const header = (
    <View style={styles.header}>
      <PageHead eyebrow="HR" title="Job posts" subtitle="Openings on the careers page and the applications they receive.">
        {canEdit && tab === 'jobs' ? <PmsButton title="New job post" icon="add" onPress={() => setEditing({ ...EMPTY })} /> : null}
      </PageHead>
      {summary.data ? (
        <View style={styles.stats}>
          <View style={styles.flex}>
            <StatCard label="Open jobs" value={summary.data.openJobs} />
          </View>
          <View style={styles.flex}>
            <StatCard label="Pending" value={summary.data.pendingApplications} tone="amber" />
          </View>
        </View>
      ) : null}
      <PillTabs
        items={[
          { key: 'jobs', label: 'Job posts', count: jobs.data?.length },
          { key: 'applications', label: 'Applications', count: summary.data?.totalApplications },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'applications' ? (
        <PillTabs items={[{ key: '', label: 'All' }, ...STATUSES.map((s) => ({ key: s, label: s }))]} value={statusFilter} onChange={setStatusFilter} />
      ) : null}
    </View>
  );

  return (
    <>
      {tab === 'jobs' ? (
        <FlatList
          data={jobs.data ?? []}
          keyExtractor={(j) => String(j.id)}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => <View style={styles.gap} />}
          ListHeaderComponent={header}
          refreshControl={<RefreshControl refreshing={jobs.isRefetching} onRefresh={refresh} tintColor={theme.accent} />}
          ListEmptyComponent={jobs.isLoading ? <SkeletonRows /> : jobs.error ? <LoadError error={jobs.error} what="job posts" onRetry={refresh} /> : <AppText variant="secondary">No job posts yet.</AppText>}
          renderItem={({ item: j }) => (
            <PmsCard style={styles.cardGap}>
              <View style={styles.row}>
                <View style={styles.flex}>
                  <AppText style={styles.title}>{j.title}</AppText>
                  {j.description ? (
                    <AppText variant="secondary" numberOfLines={3}>
                      {j.description}
                    </AppText>
                  ) : null}
                </View>
                <PmsBadge label={j.is_open ? 'Open' : 'Closed'} tone={j.is_open ? 'green' : 'slate'} />
              </View>
              <AppText variant="secondary">{`${j.application_count ?? 0} applications · ${j.pending_count ?? 0} pending`}</AppText>
              <View style={styles.row}>
                <AppText variant="caption" selectable style={styles.flex} numberOfLines={1}>
                  {jobPostLink(j)}
                </AppText>
                <PmsButton
                  title="Copy link"
                  icon="link-outline"
                  variant="secondary"
                  onPress={() => void Share.share({ message: jobPostLink(j), url: jobPostLink(j), title: j.title }).catch(() => {})}
                />
              </View>
              {canEdit ? (
                <View style={styles.actions}>
                  <View style={[styles.row, styles.flex]}>
                    <Switch value={j.is_open} onValueChange={() => toggle.mutate(j)} accessibilityLabel={`${j.title} open`} />
                    <AppText variant="label">{j.is_open ? 'Accepting applications' : 'Closed'}</AppText>
                  </View>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${j.title}`} onPress={() => setEditing({ id: j.id, title: j.title, description: j.description ?? '', is_open: j.is_open })} hitSlop={8}>
                    <Icon name="create-outline" color={pmsColors.ink} />
                  </Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${j.title}`} onPress={() => setDeleting(j)} hitSlop={8}>
                    <Icon name="trash-outline" color={pmsColors.red.fg} />
                  </Pressable>
                </View>
              ) : null}
            </PmsCard>
          )}
        />
      ) : (
        <FlatList
          data={apps.data ?? []}
          keyExtractor={(a) => String(a.id)}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => <View style={styles.gap} />}
          ListHeaderComponent={header}
          refreshControl={<RefreshControl refreshing={apps.isRefetching} onRefresh={refresh} tintColor={theme.accent} />}
          ListEmptyComponent={apps.isLoading ? <SkeletonRows /> : apps.error ? <LoadError error={apps.error} what="applications" onRetry={refresh} /> : <AppText variant="secondary">No applications.</AppText>}
          renderItem={({ item: a }) => {
            const cv = a.resume_url || a.cvUrl;
            return (
              <PmsCard style={styles.cardGap}>
                <View style={styles.row}>
                  <View style={styles.flex}>
                    <AppText style={styles.title}>{a.full_name || a.fullName || 'Applicant'}</AppText>
                    <AppText variant="secondary">{a.job_title || ''}</AppText>
                  </View>
                  <PmsBadge label={a.status} tone={TONE[a.status] ?? 'slate'} />
                </View>
                <AppText variant="secondary" selectable>
                  {[a.phone, a.email].filter(Boolean).join(' · ')}
                </AppText>
                <View style={styles.actions}>
                  {cv ? <PmsButton title="Open CV" icon="document-attach-outline" variant="secondary" onPress={() => void Linking.openURL(cv)} /> : null}
                  {a.phone ? <PmsButton title="Call" icon="call-outline" variant="secondary" onPress={() => void Linking.openURL(`tel:${a.phone}`)} /> : null}
                </View>
                {canEdit ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.statusRow}>
                    {STATUSES.map((s) => (
                      <Pressable
                        key={s}
                        accessibilityRole="button"
                        accessibilityState={{ selected: a.status === s }}
                        onPress={() => a.status !== s && setStatus.mutate({ id: a.id, status: s })}
                        style={[styles.statusChip, a.status === s && { backgroundColor: pmsColors.ink, borderColor: pmsColors.ink }]}
                      >
                        <AppText style={[styles.statusText, a.status === s && { color: pmsColors.white }]}>{s}</AppText>
                      </Pressable>
                    ))}
                  </ScrollView>
                ) : null}
              </PmsCard>
            );
          }}
        />
      )}
      <JobForm value={editing} onClose={() => setEditing(null)} onSaved={refresh} />
      <ConfirmationDialog
        visible={!!deleting}
        title="Delete this job post?"
        message={deleting ? `"${deleting.title}" is removed from the careers page.` : ''}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        destructive
        onConfirm={() => {
          if (deleting) remove.mutate(deleting);
          setDeleting(null);
        }}
        onCancel={() => setDeleting(null)}
      />
    </>
  );
}

function JobForm({ value, onClose, onSaved }: { value: (typeof EMPTY & { id?: number | string }) | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState(value ?? EMPTY);
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value) setForm(value);
  }
  const save = useMutation({
    mutationFn: async () => {
      const { id, ...payload } = form as typeof EMPTY & { id?: number | string };
      return id ? api.patch(`/recruitment/jobs/${id}`, payload) : api.post('/recruitment/jobs', payload);
    },
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  const set = (k: keyof typeof EMPTY) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  return (
    <Modal visible={!!value} title={(value as { id?: number | string } | null)?.id ? 'Edit job post' : 'New job post'} onClose={onClose}>
      <ScrollView style={styles.sheet} contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <TextInput label="Name *" value={form.title} onChangeText={set('title')} />
        <TextInput label="Description *" value={form.description} onChangeText={set('description')} multiline />
        <View style={styles.row}>
          <AppText variant="bodyStrong" style={styles.flex}>
            Open for applications
          </AppText>
          <Switch value={form.is_open} onValueChange={(v) => setForm((f) => ({ ...f, is_open: v }))} />
        </View>
        {save.error ? <FormNotice tone="danger" text={toApiError(save.error).message} /> : null}
        <PmsButton title="Save" icon="checkmark" loading={save.isPending} disabled={!form.title.trim() || !form.description.trim()} onPress={() => save.mutate()} />
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { padding: 16, paddingBottom: 48 },
  header: { gap: 12, paddingBottom: 12 },
  gap: { height: 10 },
  stats: { flexDirection: 'row', gap: 10 },
  cardGap: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontFamily: pmsFonts.semibold, fontSize: 16, color: pmsColors.ink },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  statusRow: { gap: 8 },
  statusChip: { minHeight: 34, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: pmsColors.line, justifyContent: 'center', backgroundColor: pmsColors.white },
  statusText: { fontFamily: pmsFonts.medium, fontSize: 13, color: pmsColors.ink },
  sheet: { maxHeight: 620 },
  form: { gap: 12, paddingBottom: 12 },
});
