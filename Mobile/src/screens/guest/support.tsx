import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Linking, Platform, Pressable, StyleSheet, TextInput as RNTextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getChat, sendChatMessage, startChat } from '@/api/endpoints/guest';
import { toApiError } from '@/api/errors';
import { useChatConfig } from '@/api/guest-queries';
import { tokenStorage } from '@/auth/token-storage';
import { AppHeader, AppText, Card, ErrorState, Icon, LoadingIndicator, PrimaryButton, ScreenContainer } from '@/components/ui';
import { CONTACT } from '@/config/contact';
import { useT } from '@/i18n';
import { colors, radii, screenPadding, sizes, spacing, type } from '@/theme';
import { Display } from '@/components/site/editorial';

/** Contact options and, when the team has it switched on, the website chat. */
export function GuestSupport() {
  const t = useT();
  const router = useRouter();
  const config = useChatConfig();
  const contacts = [
    { icon: 'logo-whatsapp' as const, label: t('support.whatsapp'), detail: CONTACT.phoneDisplay, url: CONTACT.whatsappUrl },
    { icon: 'mail-outline' as const, label: t('support.email'), detail: CONTACT.email, url: `mailto:${CONTACT.email}` },
    { icon: 'call-outline' as const, label: t('support.call'), detail: CONTACT.phoneDisplay, url: `tel:${CONTACT.phone}` },
  ];
  return (
    <ScreenContainer scroll>
      <Display lead={t('support.title')} size={44} />
      <Card>
        <AppText variant="bodyStrong">{t('support.chatTitle')}</AppText>
        <AppText variant="secondary">{config.data?.enabled === false ? t('support.chatOff') : t('support.chatBody')}</AppText>
        {config.data?.enabled ? <PrimaryButton title={t('support.startChat')} icon="chatbubbles-outline" onPress={() => router.push('/guest/chat')} /> : null}
        {config.isLoading ? <LoadingIndicator label={t('common.loading')} /> : null}
      </Card>
      <AppText variant="heading">{t('support.reach')}</AppText>
      <View style={styles.group}>
        {contacts.map((c, i) => (
          <Pressable
            key={c.label}
            accessibilityRole="link"
            accessibilityLabel={`${c.label}: ${c.detail}`}
            onPress={() => Linking.openURL(c.url)}
            style={({ pressed }) => [styles.item, i > 0 && styles.divider, pressed && { backgroundColor: colors.surfaceSelected }]}
          >
            <Icon name={c.icon} color={colors.primary} />
            <View style={styles.flex}>
              <AppText variant="bodyStrong">{c.label}</AppText>
              <AppText variant="secondary">{c.detail}</AppText>
            </View>
            <Icon name="open-outline" size={sizes.iconSm} color={colors.textSecondary} />
          </Pressable>
        ))}
      </View>
    </ScreenContainer>
  );
}

const POLL_MS = 5000;

/** The website chat (bot, then the team after a hand-off). The visitor's chat token stays in secure storage. */
export function GuestChat() {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [text, setText] = useState('');
  const list = useRef<FlatList>(null);

  useEffect(() => {
    tokenStorage.get('chatToken').then(setToken, () => setToken(null));
  }, []);

  const start = useMutation({
    mutationFn: startChat,
    onSuccess: async (view) => {
      await tokenStorage.set('chatToken', view.token);
      setToken(view.token);
    },
  });

  const chat = useQuery({
    queryKey: ['chat', token],
    // A chat the server no longer knows (null) starts fresh: its stored token is dropped.
    queryFn: async () => {
      try {
        return await getChat(token!);
      } catch (e) {
        if (toApiError(e).kind !== 'notFound') throw e;
        await tokenStorage.remove('chatToken').catch(() => {});
        return null;
      }
    },
    enabled: !!token,
    // A light poll while the screen is open; there is no guest socket.
    refetchInterval: POLL_MS,
    retry: (n, e) => toApiError(e).kind !== 'notFound' && n < 2,
  });


  const send = useMutation({
    mutationFn: (body: string) => sendChatMessage(token!, body),
    onSuccess: () => {
      setText('');
      chat.refetch();
    },
  });

  const messages = chat.data?.messages ?? [];
  const canSend = !!text.trim() && !send.isPending && !!token;

  return (
    <View style={styles.root}>
      <AppHeader title={t('support.chatTitle')} onBack={() => (router.canGoBack() ? router.back() : router.replace('/guest/support'))} />
      {token === undefined ? (
        <LoadingIndicator label={t('common.loading')} />
      ) : !token || chat.data === null ? (
        <View style={styles.startPad}>
          <AppText variant="secondary">{t('support.chatBody')}</AppText>
          {start.error ? <AppText variant="secondary" style={styles.error}>{toApiError(start.error).message}</AppText> : null}
          <PrimaryButton title={t('support.startChat')} loading={start.isPending} onPress={() => !start.isPending && start.mutate()} />
        </View>
      ) : (
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={insets.top + 52}>
          <FlatList
            ref={list}
            data={messages}
            keyExtractor={(m) => String(m.id)}
            contentContainerStyle={styles.messages}
            onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
            ListHeaderComponent={chat.data?.status === 'team' ? <AppText variant="caption" style={styles.note}>{t('support.team')}</AppText> : undefined}
            ListEmptyComponent={chat.isLoading ? <LoadingIndicator label={t('common.loading')} /> : chat.error ? <ErrorState title={t('common.offlineError')} message={toApiError(chat.error).message} onRetry={() => chat.refetch()} /> : undefined}
            renderItem={({ item }) => {
              const mine = item.role === 'user';
              return (
                <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
                  <AppText variant="body" style={mine ? { color: colors.onPrimary } : undefined} selectable>
                    {item.body}
                  </AppText>
                </View>
              );
            }}
            ListFooterComponent={chat.data?.bot_typing ? <AppText variant="caption" style={styles.note}>{t('support.typing')}</AppText> : undefined}
          />
          {send.error ? <AppText variant="secondary" style={[styles.error, styles.sendError]}>{toApiError(send.error).message}</AppText> : null}
          <View style={[styles.composer, { paddingBottom: insets.bottom + spacing.xs }]}>
            <RNTextInput
              accessibilityLabel={t('support.placeholder')}
              value={text}
              onChangeText={setText}
              placeholder={t('support.placeholder')}
              placeholderTextColor={colors.placeholder}
              multiline
              maxLength={2000}
              style={[type.body, styles.input]}
            />
            <Pressable accessibilityRole="button" accessibilityLabel={t('support.send')} accessibilityState={{ disabled: !canSend, busy: send.isPending }} disabled={!canSend} onPress={() => send.mutate(text.trim())} style={[styles.sendBtn, !canSend && styles.sendOff]}>
              <Icon name="send" size={sizes.iconSm} color={colors.onPrimary} />
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  flex: { flex: 1 },
  group: { backgroundColor: colors.surface, borderRadius: radii.lg, borderCurve: 'continuous', overflow: 'hidden' },
  item: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: sizes.controlHeight, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  startPad: { flex: 1, justifyContent: 'center', padding: screenPadding, gap: spacing.md },
  messages: { padding: screenPadding, gap: spacing.xs, flexGrow: 1 },
  bubble: { maxWidth: '82%', paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radii.lg, borderCurve: 'continuous' },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.primary },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.surface },
  note: { textAlign: 'center', marginVertical: spacing.xs },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.xs, paddingHorizontal: screenPadding, paddingTop: spacing.xs, backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  input: { flex: 1, maxHeight: 120, minHeight: sizes.touchTarget, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, backgroundColor: colors.surfaceMuted, borderRadius: radii.lg },
  sendBtn: { width: sizes.touchTarget, height: sizes.touchTarget, borderRadius: radii.full, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  sendOff: { opacity: 0.4 },
  error: { color: colors.danger },
  sendError: { paddingHorizontal: screenPadding },
});
