import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Linking, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { guessServers, providerFor, replyDraft, forwardDraft, personLabel, listDate, fullDate, fileSize } from '@pms/mail';
import { toApiError } from '@/api/errors';
import {
  disconnectMail, getAttachmentUrl, getMailAccount, getMailMessage, getMailPage, saveMailAccount, sendMail, setMailNotify,
  type MailAccount, type MailDraft, type MailFile, type MailMessage, type MailSettingsInput,
} from '@/api/endpoints/mail';
import { PageHead, PmsButton, PmsChip } from '@/components/pms/kit';
import { AppText, ConfirmationDialog, EmptyState, Icon, TextInput } from '@/components/ui';
import { useSocketEvent } from '@/realtime/socket';
import { pmsColors, pmsFonts, usePmsTheme } from '@/theme/pms';
import { FormNotice } from '../auth/form';
import { LoadError, PageGate, SkeletonRows, StackScreen } from './shared';

const KEYS = {
  account: ['mail-account'] as const,
  list: ['mail-messages'] as const,
  message: (uid: number) => ['mail-message', uid] as const,
};

// A reply or forward prepared on the email screen, picked up by the compose screen.
let pendingDraft: MailDraft | null = null;
const EMPTY_DRAFT: MailDraft = { to: '', cc: '', bcc: '', subject: '', text: '' };

function useMailAccount() {
  return useQuery({ queryKey: KEYS.account, queryFn: getMailAccount });
}

/** /staff/mail: the inbox, or the connect form when no mailbox is set up yet. */
export function StaffMail() {
  return (
    <PageGate pages={['mail']} what="Mail">
      <MailHome />
    </PageGate>
  );
}

function MailHome() {
  const account = useMailAccount();
  if (account.isLoading) {
    return (
      <StackScreen title="Mail">
        <SkeletonRows />
      </StackScreen>
    );
  }
  if (account.error) {
    return (
      <StackScreen title="Mail">
        <LoadError error={account.error} what="your mail" onRetry={() => void account.refetch()} />
      </StackScreen>
    );
  }
  if (!account.data) {
    return (
      <StackScreen title="Connect mailbox">
        <MailSettingsForm account={null} />
      </StackScreen>
    );
  }
  return <MailInbox account={account.data} />;
}

function MailInbox({ account }: { account: MailAccount }) {
  const router = useRouter();
  const theme = usePmsTheme();
  const list = useInfiniteQuery({
    queryKey: KEYS.list,
    queryFn: ({ pageParam }) => getMailPage(pageParam),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.has_more ? last.page + 1 : undefined),
  });
  // The server's background check found new mail: reload the list.
  useSocketEvent('mail:changed', () => void list.refetch());
  const items = useMemo(() => (list.data?.pages ?? []).flatMap((p) => p.items), [list.data]);
  const total = list.data?.pages[0]?.total;

  return (
    <StackScreen
      title="Mail"
      trailing={
        <Pressable accessibilityRole="button" accessibilityLabel="Mail settings" hitSlop={12} onPress={() => router.push('/staff/mail/settings')}>
          <Icon name="settings-outline" size={22} color={pmsColors.ink} />
        </Pressable>
      }
    >
      <FlatList
        data={items}
        keyExtractor={(m) => String(m.uid)}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} tintColor={theme.accent} />}
        onEndReachedThreshold={0.4}
        onEndReached={() => {
          if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage();
        }}
        ListHeaderComponent={
          <View style={styles.headWrap}>
            <PageHead title="Inbox" subtitle={total != null ? `${account.email} · ${total} emails` : account.email}>
              <PmsButton
                title="Compose"
                icon="create-outline"
                onPress={() => {
                  pendingDraft = null;
                  router.push('/staff/mail/compose');
                }}
              />
            </PageHead>
            {account.last_error ? <FormNotice tone="danger" text={`The last check failed: ${account.last_error}`} /> : null}
          </View>
        }
        ItemSeparatorComponent={() => <View style={styles.sep} />}
        ListEmptyComponent={
          list.isLoading ? (
            <SkeletonRows />
          ) : list.error ? (
            <ErrorBox error={list.error} what="your inbox" onRetry={() => void list.refetch()} />
          ) : (
            <EmptyState icon="mail-open-outline" title="Your inbox is empty" />
          )
        }
        ListFooterComponent={list.isFetchingNextPage ? <SkeletonRows count={2} /> : undefined}
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${item.seen ? '' : 'Unread: '}${personLabel(item.from)}. ${item.subject || 'No subject'}`}
            onPress={() => router.push(`/staff/mail/${item.uid}`)}
            style={({ pressed }) => [styles.row, !item.seen && { backgroundColor: theme.accentSoft }, pressed && styles.pressed]}
          >
            <View style={styles.flex}>
              <View style={styles.rowTop}>
                <AppText style={[styles.from, !item.seen && styles.strong]} numberOfLines={1}>
                  {personLabel(item.from) || '(unknown sender)'}
                </AppText>
                <AppText style={styles.time}>{listDate(item.date)}</AppText>
              </View>
              <View style={styles.rowTop}>
                <AppText style={[styles.subject, !item.seen && styles.strong]} numberOfLines={1}>
                  {item.subject || '(no subject)'}
                </AppText>
                {item.has_attachments ? <Icon name="attach-outline" size={16} color={pmsColors.muted} /> : null}
              </View>
            </View>
            {!item.seen ? <View style={[styles.dot, { backgroundColor: theme.accent }]} /> : null}
          </Pressable>
        )}
      />
    </StackScreen>
  );
}

/** A server message when there is one (e.g. "Sign-in failed…"), with a retry. */
function ErrorBox({ error, what, onRetry }: { error: unknown; what: string; onRetry: () => void }) {
  const message = toApiError(error).message;
  if (!message) return <LoadError error={error} what={what} onRetry={onRetry} />;
  return (
    <View style={styles.errorBox}>
      <FormNotice tone="danger" text={message} />
      <PmsButton title="Try again" icon="refresh-outline" variant="secondary" onPress={onRetry} />
    </View>
  );
}

/** /staff/mail/[uid]: one email as text, with attachments and reply / forward. */
export function StaffMailMessage() {
  return (
    <PageGate pages={['mail']} what="Mail">
      <MailMessageScreen />
    </PageGate>
  );
}

function MailMessageScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { uid: raw } = useLocalSearchParams<{ uid: string }>();
  const uid = Number(raw);
  const account = useMailAccount();
  const q = useQuery({ queryKey: KEYS.message(uid), queryFn: () => getMailMessage(uid), enabled: Number.isInteger(uid) && uid > 0 });

  // Opening an email marks it read on the server; show that in the list too.
  useEffect(() => {
    if (!q.data) return;
    qc.setQueryData(KEYS.list, (data: { pages: { items: { uid: number; seen: boolean }[] }[] } | undefined) =>
      data ? { ...data, pages: data.pages.map((p) => ({ ...p, items: p.items.map((m) => (m.uid === uid ? { ...m, seen: true } : m)) })) } : data
    );
  }, [q.data, qc, uid]);

  const open = useMutation({
    mutationFn: (index: number) => getAttachmentUrl(uid, index),
    onSuccess: (url) => void Linking.openURL(url),
  });

  const compose = (draft: MailDraft) => {
    pendingDraft = draft;
    router.push('/staff/mail/compose');
  };

  const m: MailMessage | undefined = q.data;
  return (
    <StackScreen title="Email">
      {q.isLoading ? (
        <SkeletonRows count={3} />
      ) : q.error || !m ? (
        <ErrorBox error={q.error} what="this email" onRetry={() => void q.refetch()} />
      ) : (
        <ScrollView contentContainerStyle={styles.reader}>
          <AppText selectable style={styles.readerSubject}>
            {m.subject || '(no subject)'}
          </AppText>
          <View style={styles.meta}>
            <AppText selectable style={styles.metaFrom}>
              {personLabel(m.from)}
              {m.from?.name ? <AppText style={styles.metaMuted}>{`  <${m.from.address}>`}</AppText> : null}
            </AppText>
            <AppText selectable style={styles.metaMuted}>{`To: ${m.to.map((p) => p.address).join(', ') || '—'}`}</AppText>
            {m.cc.length ? <AppText selectable style={styles.metaMuted}>{`Cc: ${m.cc.map((p) => p.address).join(', ')}`}</AppText> : null}
            <AppText style={styles.metaMuted}>{fullDate(m.date)}</AppText>
          </View>
          <View style={styles.actions}>
            <PmsButton title="Reply" icon="arrow-undo-outline" variant="secondary" onPress={() => compose(replyDraft(m, { ownEmail: account.data?.email }))} />
            <PmsButton title="Reply all" icon="arrow-undo-circle-outline" variant="secondary" onPress={() => compose(replyDraft(m, { all: true, ownEmail: account.data?.email }))} />
            <PmsButton title="Forward" icon="arrow-redo-outline" variant="secondary" onPress={() => compose(forwardDraft(m))} />
          </View>
          <AppText selectable style={styles.body}>
            {m.text || '(empty email)'}
          </AppText>
          {m.attachments.length ? (
            <View style={styles.attachments}>
              <AppText style={styles.sectionLabel}>Attachments</AppText>
              {m.attachments.map((a) => (
                <Pressable
                  key={a.index}
                  accessibilityRole="button"
                  accessibilityLabel={`Open attachment ${a.filename}`}
                  onPress={() => open.mutate(a.index)}
                  disabled={open.isPending}
                  style={({ pressed }) => [styles.attachment, pressed && styles.pressed]}
                >
                  <Icon name="document-attach-outline" size={18} color={pmsColors.ink} />
                  <AppText style={[styles.flex, styles.attachName]} numberOfLines={1}>
                    {a.filename}
                  </AppText>
                  <AppText style={styles.metaMuted}>{fileSize(a.size)}</AppText>
                </Pressable>
              ))}
              {open.error ? <FormNotice tone="danger" text={toApiError(open.error).message || 'Could not open the attachment.'} /> : null}
            </View>
          ) : null}
        </ScrollView>
      )}
    </StackScreen>
  );
}

const MAX_TOTAL = 15 * 1024 * 1024;

/** /staff/mail/compose: new email, reply or forward. */
export function StaffMailCompose() {
  return (
    <PageGate pages={['mail']} what="Mail">
      <ComposeScreen />
    </PageGate>
  );
}

function ComposeScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const account = useMailAccount();
  const [draft, setDraft] = useState<MailDraft>(() => pendingDraft ?? EMPTY_DRAFT);
  const [files, setFiles] = useState<MailFile[]>([]);
  const [copies, setCopies] = useState(Boolean(draft.cc || draft.bcc));
  const [fileError, setFileError] = useState<string | null>(null);
  useEffect(() => () => {
    pendingDraft = null;
  }, []);
  const set = (k: keyof MailDraft) => (v: string) => setDraft((d) => ({ ...d, [k]: v }));
  const total = files.reduce((n, f) => n + (f.size || 0), 0);

  const pick = async () => {
    const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: true });
    if (res.canceled) return;
    const next = [...files, ...res.assets.map((a) => ({ uri: a.uri, name: a.name, mimeType: a.mimeType, size: a.size }))].slice(0, 10);
    if (next.reduce((n, f) => n + (f.size || 0), 0) > MAX_TOTAL) {
      setFileError('Attachments can be 15 MB in total at most.');
      return;
    }
    setFileError(null);
    setFiles(next);
  };

  const send = useMutation({
    mutationFn: () => sendMail(draft, files),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEYS.list });
      router.back();
    },
  });

  const ready = draft.to.trim().length > 0 && (draft.subject.trim() || draft.text.trim());
  const from = account.data ? (account.data.display_name ? `${account.data.display_name} <${account.data.email}>` : account.data.email) : '';

  return (
    <StackScreen title={draft.in_reply_to ? 'Reply' : 'New email'}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
          {from ? <AppText style={styles.metaMuted}>{`From: ${from}`}</AppText> : null}
          <TextInput label="To" value={draft.to} onChangeText={set('to')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} placeholder="name@example.com, another@example.com" />
          {copies ? (
            <>
              <TextInput label="Cc" value={draft.cc} onChangeText={set('cc')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
              <TextInput label="Bcc (hidden from others)" value={draft.bcc} onChangeText={set('bcc')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
            </>
          ) : (
            <Pressable accessibilityRole="button" onPress={() => setCopies(true)} hitSlop={8}>
              <AppText style={styles.link}>Add Cc / Bcc</AppText>
            </Pressable>
          )}
          <TextInput label="Subject" value={draft.subject} onChangeText={set('subject')} maxLength={300} />
          <TextInput label="Message" value={draft.text} onChangeText={set('text')} multiline numberOfLines={8} textAlignVertical="top" />
          <PmsButton title="Attach files" icon="attach-outline" variant="secondary" disabled={files.length >= 10} onPress={() => void pick()} />
          {files.map((f, i) => (
            <View key={`${f.uri}-${i}`} style={styles.attachment}>
              <Icon name="document-outline" size={18} color={pmsColors.ink} />
              <AppText style={[styles.flex, styles.attachName]} numberOfLines={1}>
                {f.name}
              </AppText>
              <AppText style={styles.metaMuted}>{fileSize(f.size)}</AppText>
              <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${f.name}`} hitSlop={10} onPress={() => setFiles(files.filter((_, j) => j !== i))}>
                <Icon name="close-outline" size={20} color={pmsColors.muted} />
              </Pressable>
            </View>
          ))}
          {files.length ? <AppText style={styles.metaMuted}>{`${fileSize(total)} of 15 MB`}</AppText> : null}
          {fileError ? <FormNotice tone="danger" text={fileError} /> : null}
          {send.error ? <FormNotice tone="danger" text={toApiError(send.error).message || 'Could not send the email.'} /> : null}
          <PmsButton title={send.isPending ? 'Sending…' : 'Send'} icon="send-outline" loading={send.isPending} disabled={!ready} onPress={() => send.mutate()} />
        </ScrollView>
      </KeyboardAvoidingView>
    </StackScreen>
  );
}

/** /staff/mail/settings: change or disconnect the mailbox. */
export function StaffMailSettings() {
  const account = useMailAccount();
  return (
    <PageGate pages={['mail']} what="Mail">
      <StackScreen title="Mail settings">
        {account.isLoading ? <SkeletonRows count={3} /> : <MailSettingsForm account={account.data ?? null} />}
      </StackScreen>
    </PageGate>
  );
}

const IMAP_PORTS = [993, 143];
const SMTP_PORTS = [465, 587, 25];

function MailSettingsForm({ account }: { account: MailAccount | null }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [form, setForm] = useState<MailSettingsInput>(() => ({
    email: account?.email ?? '',
    display_name: account?.display_name ?? '',
    username: account?.username ?? '',
    password: '',
    imap_host: account?.imap_host ?? '',
    imap_port: account?.imap_port ?? 993,
    smtp_host: account?.smtp_host ?? '',
    smtp_port: account?.smtp_port ?? 465,
    notify: account?.notify ?? true,
  }));
  const [touched, setTouched] = useState(Boolean(account));
  const [confirm, setConfirm] = useState(false);
  const provider = providerFor(form.email);

  // Fill the servers from the email address until the person edits them.
  const setEmail = (email: string) => {
    const guess = touched ? null : guessServers(email);
    setForm((f) => ({ ...f, email, ...(guess ?? {}) }));
  };

  const server = <K extends keyof MailSettingsInput>(k: K, v: MailSettingsInput[K]) => {
    setTouched(true);
    setForm((f) => ({ ...f, [k]: v }));
  };

  const save = useMutation({
    mutationFn: () => saveMailAccount(form),
    onSuccess: (saved) => {
      qc.setQueryData(KEYS.account, saved);
      void qc.invalidateQueries({ queryKey: KEYS.list });
      if (account) router.back();
    },
  });
  const notify = useMutation({
    mutationFn: (on: boolean) => setMailNotify(on),
    onSuccess: (saved) => qc.setQueryData(KEYS.account, saved),
  });
  const disconnect = useMutation({
    mutationFn: disconnectMail,
    onSuccess: () => {
      qc.setQueryData(KEYS.account, null);
      qc.removeQueries({ queryKey: KEYS.list });
      router.back();
    },
  });

  const ready = form.email.trim() && form.imap_host.trim() && form.smtp_host.trim() && (account || form.password);

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <AppText style={styles.metaMuted}>
          Your password is stored encrypted and only used to reach your own mail server. The settings are tested before saving.
        </AppText>
        <TextInput label="Email address" value={form.email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" autoCorrect={false} />
        <TextInput label="Your name (shown to people you email)" value={form.display_name} onChangeText={(v) => setForm((f) => ({ ...f, display_name: v }))} maxLength={120} />
        <TextInput label="Username" value={form.username} onChangeText={(v) => setForm((f) => ({ ...f, username: v }))} autoCapitalize="none" autoCorrect={false} placeholder="Usually your email address" />
        <TextInput label={account ? 'Password (leave empty to keep the saved one)' : 'Password'} value={form.password} onChangeText={(v) => setForm((f) => ({ ...f, password: v }))} secure autoCapitalize="none" autoComplete="password" />
        {provider?.help ? <FormNotice tone="info" text={provider.help} /> : null}

        <AppText style={styles.sectionLabel}>Incoming mail (IMAP)</AppText>
        <TextInput label="Server" value={form.imap_host} onChangeText={(v) => server('imap_host', v)} autoCapitalize="none" autoCorrect={false} placeholder="imap.example.com" />
        <View style={styles.chips}>
          {IMAP_PORTS.map((p) => (
            <PmsChip key={p} label={`${p} ${p === 993 ? '(SSL)' : '(STARTTLS)'}`} selected={form.imap_port === p} onPress={() => server('imap_port', p)} />
          ))}
        </View>
        <AppText style={styles.sectionLabel}>Outgoing mail (SMTP)</AppText>
        <TextInput label="Server" value={form.smtp_host} onChangeText={(v) => server('smtp_host', v)} autoCapitalize="none" autoCorrect={false} placeholder="smtp.example.com" />
        <View style={styles.chips}>
          {SMTP_PORTS.map((p) => (
            <PmsChip key={p} label={`${p} ${p === 465 ? '(SSL)' : '(STARTTLS)'}`} selected={form.smtp_port === p} onPress={() => server('smtp_port', p)} />
          ))}
        </View>

        <View style={styles.switchRow}>
          <AppText style={[styles.flex, styles.switchLabel]}>Notify me when a new email arrives</AppText>
          <Switch
            accessibilityLabel="Notify me when a new email arrives"
            value={account ? account.notify : form.notify}
            onValueChange={(on) => (account ? notify.mutate(on) : setForm((f) => ({ ...f, notify: on })))}
          />
        </View>

        {save.error ? <FormNotice tone="danger" text={toApiError(save.error).message || 'Could not connect. Check the settings.'} /> : null}
        <PmsButton title={save.isPending ? 'Testing connection…' : account ? 'Save' : 'Connect'} icon="checkmark-outline" loading={save.isPending} disabled={!ready} onPress={() => save.mutate()} />
        {account ? <PmsButton title="Disconnect mailbox" icon="log-out-outline" variant="secondary" onPress={() => setConfirm(true)} /> : null}
      </ScrollView>
      <ConfirmationDialog
        visible={confirm}
        title="Disconnect mailbox?"
        message="Your saved password is deleted from Soul. Your emails stay in your mailbox."
        confirmLabel="Disconnect"
        destructive
        onConfirm={() => {
          setConfirm(false);
          disconnect.mutate();
        }}
        onCancel={() => setConfirm(false)}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { padding: 16, paddingBottom: 48 },
  headWrap: { gap: 10, marginBottom: 12 },
  sep: { height: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: pmsColors.line, backgroundColor: pmsColors.card },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pressed: { opacity: 0.85 },
  from: { flex: 1, fontFamily: pmsFonts.regular, fontSize: 14, color: pmsColors.muted },
  subject: { flex: 1, fontFamily: pmsFonts.regular, fontSize: 13, color: pmsColors.muted, marginTop: 2 },
  strong: { fontFamily: pmsFonts.semibold, color: pmsColors.ink },
  time: { fontFamily: pmsFonts.regular, fontSize: 11, color: pmsColors.muted },
  dot: { width: 8, height: 8, borderRadius: 4 },
  errorBox: { gap: 10, padding: 4 },
  reader: { padding: 16, paddingBottom: 48, gap: 14 },
  readerSubject: { fontFamily: pmsFonts.semibold, fontSize: 19, lineHeight: 25, color: pmsColors.ink },
  meta: { gap: 2 },
  metaFrom: { fontFamily: pmsFonts.semibold, fontSize: 14, color: pmsColors.ink },
  metaMuted: { fontFamily: pmsFonts.regular, fontSize: 12, color: pmsColors.muted },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  body: { fontFamily: pmsFonts.regular, fontSize: 15, lineHeight: 22, color: pmsColors.ink },
  attachments: { gap: 8 },
  sectionLabel: { fontFamily: pmsFonts.semibold, fontSize: 13, color: pmsColors.ink, marginTop: 6 },
  attachment: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: pmsColors.line, backgroundColor: pmsColors.card },
  attachName: { fontFamily: pmsFonts.regular, fontSize: 14, color: pmsColors.ink },
  form: { padding: 16, paddingBottom: 48, gap: 12 },
  link: { fontFamily: pmsFonts.semibold, fontSize: 13, color: pmsColors.ink, textDecorationLine: 'underline' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  switchLabel: { fontFamily: pmsFonts.regular, fontSize: 14, color: pmsColors.ink },
});
