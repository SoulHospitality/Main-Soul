import { useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, Bell, BellOff, Forward, Image as ImageIcon, Mail, Paperclip, PenSquare, RefreshCw, Reply, ReplyAll, Settings, X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/axios';
import Modal from '../../components/ui/Modal';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import LoadingSpinner from '../../components/ui/LoadingSpinner';
import {
  emailDocument, fileSize, forwardDraft, fullDate, guessServers, hasRemoteImages, listDate, personLabel, providerFor, replyDraft,
} from '../../utils/mail';

const errorText = (err, fallback) => err?.response?.data?.error || fallback;

export default function MailPage() {
  const qc = useQueryClient();
  const accountQuery = useQuery({
    queryKey: ['mail-account'],
    queryFn: () => api.get('/mail/account').then((r) => r.data.account),
  });
  const [editing, setEditing] = useState(false);
  const account = accountQuery.data;

  if (accountQuery.isLoading) return <LoadingSpinner />;
  if (accountQuery.isError) {
    return <div className="card text-sm text-red-600">{errorText(accountQuery.error, 'Could not load your mail settings.')}</div>;
  }

  const header = (
    <div className="page-header mb-0">
      <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-soul-muted">Inbox &amp; CRM</p>
      <h1 className="page-title mt-1">Mail</h1>
      <p className="page-subtitle">
        {account ? `Signed in as ${account.email}` : 'Connect your work email to read and send mail here and get notified of new emails.'}
      </p>
    </div>
  );

  if (!account || editing) {
    return (
      <div className="space-y-6">
        {header}
        <MailSettings
          account={account}
          onCancel={account ? () => setEditing(false) : null}
          onSaved={(saved) => {
            qc.setQueryData(['mail-account'], saved);
            qc.invalidateQueries({ queryKey: ['mail-messages'] });
            qc.invalidateQueries({ queryKey: ['mail-unread'] });
            setEditing(false);
          }}
          onDisconnected={() => {
            qc.setQueryData(['mail-account'], null);
            qc.removeQueries({ queryKey: ['mail-messages'] });
            qc.invalidateQueries({ queryKey: ['mail-unread'] });
            setEditing(false);
          }}
        />
      </div>
    );
  }
  return <Mailbox account={account} header={header} onSettings={() => setEditing(true)} />;
}

function MailSettings({ account, onSaved, onCancel, onDisconnected }) {
  const [form, setForm] = useState(() => ({
    email: account?.email || '',
    display_name: account?.display_name || '',
    username: account?.username || '',
    password: '',
    imap_host: account?.imap_host || '',
    imap_port: account?.imap_port || 993,
    smtp_host: account?.smtp_host || '',
    smtp_port: account?.smtp_port || 465,
    notify: account?.notify ?? true,
  }));
  const [touchedServers, setTouchedServers] = useState(Boolean(account));
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const provider = providerFor(form.email);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  // Fill the servers from the email address until the person edits them.
  useEffect(() => {
    if (touchedServers) return;
    const guess = guessServers(form.email);
    if (guess) setForm((f) => ({ ...f, ...guess }));
  }, [form.email, touchedServers]);

  const save = useMutation({
    mutationFn: () => api.put('/mail/account', { ...form, imap_port: Number(form.imap_port), smtp_port: Number(form.smtp_port) }).then((r) => r.data.account),
    onSuccess: (saved) => {
      toast.success('Mailbox connected');
      onSaved(saved);
    },
  });
  const disconnect = useMutation({
    mutationFn: () => api.delete('/mail/account'),
    onSuccess: () => {
      toast.success('Mailbox disconnected');
      onDisconnected();
    },
    onError: (err) => toast.error(errorText(err, 'Could not disconnect')),
  });

  const serverField = (k, props) => (
    <input
      className="input"
      value={form[k]}
      onChange={(e) => {
        setTouchedServers(true);
        set(k)(e);
      }}
      {...props}
    />
  );

  return (
    <form
      className="card max-w-2xl space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div>
        <h2 className="font-display text-lg text-soul-blue">{account ? 'Mail settings' : 'Connect your mailbox'}</h2>
        <p className="mt-1 text-sm text-soul-muted">
          Your password is stored encrypted and is only used to reach your own mail server. We test the settings before saving.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="label">Email address</span>
          <input className="input" type="email" required autoComplete="email" value={form.email} onChange={set('email')} placeholder="you@soulhospitality.com" />
        </label>
        <label className="block">
          <span className="label">Your name (shown to people you email)</span>
          <input className="input" value={form.display_name} onChange={set('display_name')} placeholder="Optional" maxLength={120} />
        </label>
        <label className="block">
          <span className="label">Username</span>
          <input className="input" value={form.username} onChange={set('username')} placeholder="Usually your email address" autoComplete="username" />
        </label>
        <label className="block">
          <span className="label">Password {account ? '(leave empty to keep the saved one)' : ''}</span>
          <input className="input" type="password" value={form.password} onChange={set('password')} required={!account} autoComplete="new-password" />
        </label>
      </div>
      {provider?.help && <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">{provider.help}</p>}

      <fieldset className="grid gap-4 sm:grid-cols-[1fr_7rem]">
        <legend className="mb-2 text-sm font-semibold text-soul-blue">Incoming mail (IMAP)</legend>
        <label className="block">
          <span className="label">Server</span>
          {serverField('imap_host', { required: true, placeholder: 'imap.example.com' })}
        </label>
        <label className="block">
          <span className="label">Port</span>
          <select className="input" value={form.imap_port} onChange={(e) => { setTouchedServers(true); set('imap_port')(e); }}>
            <option value={993}>993 (SSL)</option>
            <option value={143}>143 (STARTTLS)</option>
          </select>
        </label>
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-[1fr_7rem]">
        <legend className="mb-2 text-sm font-semibold text-soul-blue">Outgoing mail (SMTP)</legend>
        <label className="block">
          <span className="label">Server</span>
          {serverField('smtp_host', { required: true, placeholder: 'smtp.example.com' })}
        </label>
        <label className="block">
          <span className="label">Port</span>
          <select className="input" value={form.smtp_port} onChange={(e) => { setTouchedServers(true); set('smtp_port')(e); }}>
            <option value={465}>465 (SSL)</option>
            <option value={587}>587 (STARTTLS)</option>
            <option value={25}>25 (STARTTLS)</option>
          </select>
        </label>
      </fieldset>

      <label className="flex items-center gap-2 text-sm text-soul-blue">
        <input type="checkbox" checked={form.notify} onChange={set('notify')} />
        Notify me when a new email arrives
      </label>

      {save.isError && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{errorText(save.error, 'Could not connect. Check the settings.')}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn-primary" disabled={save.isPending}>
          {save.isPending ? 'Testing connection…' : account ? 'Save' : 'Connect'}
        </button>
        {onCancel && <button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button>}
        {account && (
          <button type="button" className="ml-auto text-sm font-medium text-red-600 hover:underline" onClick={() => setConfirmDisconnect(true)}>
            Disconnect mailbox
          </button>
        )}
      </div>
      <ConfirmDialog
        open={confirmDisconnect}
        onClose={() => setConfirmDisconnect(false)}
        onConfirm={() => {
          setConfirmDisconnect(false);
          disconnect.mutate();
        }}
        title="Disconnect mailbox?"
        message="Your saved password is deleted from Soul. Your emails stay in your mailbox."
        confirmText="Disconnect"
        danger
      />
    </form>
  );
}

function Mailbox({ account, header, onSettings }) {
  const qc = useQueryClient();
  const [selected, setSelected] = useState(null);
  const [draft, setDraft] = useState(null);

  const list = useInfiniteQuery({
    queryKey: ['mail-messages'],
    queryFn: ({ pageParam }) => api.get('/mail/messages', { params: { page: pageParam } }).then((r) => r.data),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.has_more ? last.page + 1 : undefined),
    refetchInterval: 120000,
  });
  const items = useMemo(() => (list.data?.pages || []).flatMap((p) => p.items), [list.data]);

  const toggleNotify = useMutation({
    mutationFn: (notify) => api.patch('/mail/account', { notify }).then((r) => r.data.account),
    onSuccess: (saved) => {
      qc.setQueryData(['mail-account'], saved);
      toast.success(saved.notify ? 'New-email notifications on' : 'New-email notifications off');
    },
  });

  const markSeen = (uid) => {
    qc.setQueryData(['mail-messages'], (data) =>
      data ? { ...data, pages: data.pages.map((p) => ({ ...p, items: p.items.map((m) => (m.uid === uid ? { ...m, seen: true } : m)) })) } : data
    );
    qc.invalidateQueries({ queryKey: ['mail-unread'] });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        {header}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" onClick={() => setDraft({ to: '', cc: '', bcc: '', subject: '', text: '' })}>
            <PenSquare className="h-4 w-4" /> Compose
          </button>
          <button type="button" className="btn-secondary" onClick={() => list.refetch()} disabled={list.isFetching} title="Check for new mail">
            <RefreshCw className={`h-4 w-4 ${list.isFetching ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => toggleNotify.mutate(!account.notify)}
            title={account.notify ? 'Turn off new-email notifications' : 'Turn on new-email notifications'}
            aria-label={account.notify ? 'Turn off new-email notifications' : 'Turn on new-email notifications'}
          >
            {account.notify ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
          </button>
          <button type="button" className="btn-secondary" onClick={onSettings} title="Mail settings" aria-label="Mail settings">
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </div>

      {account.last_error && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
          The last background check failed: {account.last_error}{' '}
          <button type="button" className="font-semibold underline" onClick={onSettings}>Check settings</button>
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(18rem,24rem)_1fr]">
        <section className={`card overflow-hidden p-0 ${selected ? 'hidden lg:block' : ''}`} aria-label="Inbox">
          <div className="flex items-center justify-between border-b border-soul-line px-4 py-3">
            <h2 className="text-sm font-semibold text-soul-blue">Inbox</h2>
            {list.data && <span className="text-xs text-soul-muted">{list.data.pages[0]?.total ?? 0} emails</span>}
          </div>
          {list.isLoading ? (
            <div className="py-10"><LoadingSpinner /></div>
          ) : list.isError ? (
            <div className="space-y-2 p-4 text-sm">
              <p className="text-red-600">{errorText(list.error, 'Could not load your inbox.')}</p>
              <button type="button" className="btn-secondary btn-sm" onClick={() => list.refetch()}>Try again</button>
            </div>
          ) : !items.length ? (
            <div className="flex flex-col items-center gap-2 px-4 py-12 text-center text-soul-muted">
              <Mail className="h-10 w-10 opacity-30" />
              <p className="text-sm">Your inbox is empty.</p>
            </div>
          ) : (
            <ul className="max-h-[70vh] divide-y divide-soul-line overflow-y-auto">
              {items.map((m) => (
                <li key={m.uid}>
                  <button
                    type="button"
                    onClick={() => setSelected(m.uid)}
                    className={`block w-full px-4 py-3 text-left transition-colors hover:bg-soul-blue-50 ${selected === m.uid ? 'bg-soul-blue-50' : ''}`}
                  >
                    <div className="flex items-baseline gap-2">
                      {!m.seen && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: 'var(--pms-accent, #F28C28)' }} aria-label="Unread" />}
                      <span className={`min-w-0 flex-1 truncate text-sm ${m.seen ? 'text-soul-muted' : 'font-semibold text-soul-blue'}`}>
                        {personLabel(m.from) || '(unknown sender)'}
                      </span>
                      <span className="shrink-0 text-[11px] text-soul-muted">{listDate(m.date)}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <span className={`min-w-0 flex-1 truncate text-sm ${m.seen ? 'text-soul-muted' : 'font-medium text-soul-blue'}`}>
                        {m.subject || '(no subject)'}
                      </span>
                      {m.has_attachments && <Paperclip className="h-3.5 w-3.5 shrink-0 text-soul-muted" aria-label="Has attachments" />}
                    </div>
                  </button>
                </li>
              ))}
              {list.hasNextPage && (
                <li className="p-3 text-center">
                  <button type="button" className="btn-secondary btn-sm" onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>
                    {list.isFetchingNextPage ? 'Loading…' : 'Load older emails'}
                  </button>
                </li>
              )}
            </ul>
          )}
        </section>

        <section className={`card min-h-[60vh] p-0 ${selected ? '' : 'hidden lg:block'}`} aria-label="Email">
          {selected ? (
            <Reader
              key={selected}
              uid={selected}
              ownEmail={account.email}
              onBack={() => setSelected(null)}
              onLoaded={() => markSeen(selected)}
              onCompose={setDraft}
            />
          ) : (
            <div className="flex h-full min-h-[60vh] flex-col items-center justify-center gap-2 text-soul-muted">
              <Mail className="h-12 w-12 opacity-25" />
              <p className="text-sm">Choose an email to read it.</p>
            </div>
          )}
        </section>
      </div>

      {draft && <Composer draft={draft} from={account} onClose={() => setDraft(null)} />}
    </div>
  );
}

function Reader({ uid, ownEmail, onBack, onLoaded, onCompose }) {
  const [showImages, setShowImages] = useState(false);
  const query = useQuery({
    queryKey: ['mail-message', uid],
    queryFn: () => api.get(`/mail/messages/${uid}`).then((r) => r.data.message),
    staleTime: 5 * 60 * 1000,
  });
  const loadedRef = useRef(false);
  useEffect(() => {
    if (query.data && !loadedRef.current) {
      loadedRef.current = true;
      onLoaded();
    }
  }, [query.data, onLoaded]);

  const download = useMutation({
    mutationFn: (index) => api.post(`/mail/messages/${uid}/attachments/${index}/link`).then((r) => r.data.url),
    onSuccess: (url) => {
      const a = document.createElement('a');
      a.href = url;
      a.download = '';
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
    },
    onError: (err) => toast.error(errorText(err, 'Could not download the attachment')),
  });

  const m = query.data;
  const srcDoc = useMemo(() => (m?.html ? emailDocument(m.html, { allowImages: showImages }) : null), [m, showImages]);

  if (query.isLoading) return <div className="py-16"><LoadingSpinner /></div>;
  if (query.isError) {
    return (
      <div className="space-y-3 p-5 text-sm">
        <button type="button" className="btn-secondary btn-sm lg:hidden" onClick={onBack}><ArrowLeft className="h-4 w-4" /> Inbox</button>
        <p className="text-red-600">{errorText(query.error, 'Could not open this email.')}</p>
        <button type="button" className="btn-secondary btn-sm" onClick={() => query.refetch()}>Try again</button>
      </div>
    );
  }

  return (
    <article className="flex h-full flex-col">
      <header className="space-y-3 border-b border-soul-line px-5 py-4">
        <button type="button" className="btn-secondary btn-sm lg:hidden" onClick={onBack}><ArrowLeft className="h-4 w-4" /> Inbox</button>
        <h2 className="break-words text-lg font-semibold text-soul-blue">{m.subject || '(no subject)'}</h2>
        <div className="flex flex-wrap items-start justify-between gap-2 text-sm">
          <div className="min-w-0">
            <p className="font-medium text-soul-blue">
              {personLabel(m.from)} {m.from?.name && <span className="font-normal text-soul-muted">&lt;{m.from.address}&gt;</span>}
            </p>
            <p className="break-words text-xs text-soul-muted">To: {(m.to || []).map((p) => p.address).join(', ') || '—'}</p>
            {m.cc?.length > 0 && <p className="break-words text-xs text-soul-muted">Cc: {m.cc.map((p) => p.address).join(', ')}</p>}
          </div>
          <span className="text-xs text-soul-muted">{fullDate(m.date)}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary btn-sm" onClick={() => onCompose(replyDraft(m, { ownEmail }))}><Reply className="h-4 w-4" /> Reply</button>
          <button type="button" className="btn-secondary btn-sm" onClick={() => onCompose(replyDraft(m, { all: true, ownEmail }))}><ReplyAll className="h-4 w-4" /> Reply all</button>
          <button type="button" className="btn-secondary btn-sm" onClick={() => onCompose(forwardDraft(m))}><Forward className="h-4 w-4" /> Forward</button>
        </div>
      </header>

      {m.html && hasRemoteImages(m.html) && !showImages && (
        <div className="flex items-center gap-2 border-b border-soul-line bg-soul-blue-50 px-5 py-2 text-xs text-soul-muted">
          <ImageIcon className="h-4 w-4" /> Pictures from the internet are hidden to protect your privacy.
          <button type="button" className="font-semibold text-soul-blue underline" onClick={() => setShowImages(true)}>Show pictures</button>
        </div>
      )}

      <div className="flex-1">
        {srcDoc ? (
          <iframe
            title="Email content"
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer"
            srcDoc={srcDoc}
            className="h-[60vh] w-full border-0"
          />
        ) : (
          <pre className="whitespace-pre-wrap break-words px-5 py-4 font-sans text-sm text-gray-800">{m.text || '(empty email)'}</pre>
        )}
      </div>

      {m.attachments?.length > 0 && (
        <footer className="border-t border-soul-line px-5 py-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-soul-muted">Attachments</p>
          <div className="flex flex-wrap gap-2">
            {m.attachments.map((a) => (
              <button
                key={a.index}
                type="button"
                className="btn-secondary btn-sm max-w-full"
                onClick={() => download.mutate(a.index)}
                disabled={download.isPending}
                title={`Download ${a.filename}`}
              >
                <Paperclip className="h-4 w-4 shrink-0" />
                <span className="truncate">{a.filename}</span>
                <span className="shrink-0 text-soul-muted">{fileSize(a.size)}</span>
              </button>
            ))}
          </div>
        </footer>
      )}
    </article>
  );
}

const MAX_TOTAL = 15 * 1024 * 1024;

function Composer({ draft, from, onClose }) {
  const [form, setForm] = useState(draft);
  const [files, setFiles] = useState([]);
  const [showCopies, setShowCopies] = useState(Boolean(draft.cc || draft.bcc));
  const fileInput = useRef(null);
  const total = files.reduce((n, f) => n + f.size, 0);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const send = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      for (const k of ['to', 'cc', 'bcc', 'subject', 'text', 'in_reply_to', 'references']) if (form[k]) fd.append(k, form[k]);
      files.forEach((f) => fd.append('attachments', f, f.name));
      return api.post('/mail/send', fd, { timeout: 120000 }).then((r) => r.data);
    },
    onSuccess: () => {
      toast.success('Email sent');
      onClose();
    },
  });

  const addFiles = (list) => {
    const next = [...files, ...Array.from(list || [])].slice(0, 10);
    if (next.reduce((n, f) => n + f.size, 0) > MAX_TOTAL) {
      toast.error('Attachments can be 15 MB in total at most.');
      return;
    }
    setFiles(next);
  };

  return (
    <Modal
      open
      onClose={() => !send.isPending && onClose()}
      title={draft.in_reply_to ? 'Reply' : 'New email'}
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={send.isPending}>Discard</button>
          <button type="submit" form="mail-compose" className="btn-primary" disabled={send.isPending}>
            {send.isPending ? 'Sending…' : 'Send'}
          </button>
        </>
      }
    >
      <form
        id="mail-compose"
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          send.mutate();
        }}
      >
        <p className="text-xs text-soul-muted">From: {from.display_name ? `${from.display_name} <${from.email}>` : from.email}</p>
        <label className="block">
          <span className="label">To</span>
          <input className="input" required value={form.to} onChange={set('to')} placeholder="name@example.com, another@example.com" autoFocus={!form.to} />
        </label>
        {showCopies ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="label">Cc</span><input className="input" value={form.cc} onChange={set('cc')} /></label>
            <label className="block"><span className="label">Bcc (hidden from others)</span><input className="input" value={form.bcc} onChange={set('bcc')} /></label>
          </div>
        ) : (
          <button type="button" className="text-xs font-semibold text-soul-blue underline" onClick={() => setShowCopies(true)}>Add Cc / Bcc</button>
        )}
        <label className="block">
          <span className="label">Subject</span>
          <input className="input" value={form.subject} onChange={set('subject')} maxLength={300} />
        </label>
        <label className="block">
          <span className="label">Message</span>
          <textarea className="input min-h-[14rem] font-sans" value={form.text} onChange={set('text')} autoFocus={Boolean(form.to)} />
        </label>
        <div className="space-y-2">
          <input ref={fileInput} type="file" multiple className="hidden" onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
          <button type="button" className="btn-secondary btn-sm" onClick={() => fileInput.current?.click()} disabled={files.length >= 10}>
            <Paperclip className="h-4 w-4" /> Attach files
          </button>
          {files.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`} className="flex max-w-full items-center gap-1.5 rounded-lg border border-soul-line bg-white px-2 py-1 text-xs">
                  <span className="truncate">{f.name}</span>
                  <span className="text-soul-muted">{fileSize(f.size)}</span>
                  <button type="button" aria-label={`Remove ${f.name}`} className="rounded p-0.5 text-soul-muted hover:text-red-600" onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
              <li className="self-center text-xs text-soul-muted">{fileSize(total)} of 15 MB</li>
            </ul>
          )}
        </div>
        {send.isError && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{errorText(send.error, 'Could not send the email.')}</p>}
      </form>
    </Modal>
  );
}
