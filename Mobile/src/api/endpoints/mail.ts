import { api } from '../client';
import { env } from '@/config/env';

/**
 * Staff mail: each staff member's own mailbox, read and sent through the server
 * (Server/src/routes/pms/mail.js). The password goes to the server once and is never sent back.
 */

export interface MailAccount {
  email: string;
  display_name: string | null;
  username: string;
  imap_host: string;
  imap_port: number;
  smtp_host: string;
  smtp_port: number;
  notify: boolean;
  unread_count: number | null;
  last_error: string | null;
}

export interface MailPerson {
  name: string;
  address: string;
}

export interface MailSummary {
  uid: number;
  from: MailPerson | null;
  subject: string;
  date: string | null;
  seen: boolean;
  has_attachments: boolean;
}

export interface MailPage {
  items: MailSummary[];
  total: number;
  page: number;
  has_more: boolean;
}

export interface MailAttachment {
  index: number;
  filename: string;
  content_type: string;
  size: number;
}

export interface MailMessage {
  uid: number;
  subject: string;
  from: MailPerson | null;
  to: MailPerson[];
  cc: MailPerson[];
  reply_to: MailPerson[];
  date: string | null;
  message_id: string | null;
  references: string;
  text: string;
  attachments: MailAttachment[];
}

export interface MailSettingsInput {
  email: string;
  display_name: string;
  username: string;
  password: string;
  imap_host: string;
  imap_port: number;
  smtp_host: string;
  smtp_port: number;
  notify: boolean;
}

export interface MailDraft {
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  text: string;
  in_reply_to?: string;
  references?: string;
}

export interface MailFile {
  uri: string;
  name: string;
  mimeType?: string | null;
  size?: number | null;
}

export async function getMailAccount(): Promise<MailAccount | null> {
  return (await api.get<{ account: MailAccount | null }>('/pms/mail/account')).data.account;
}

export async function saveMailAccount(input: MailSettingsInput): Promise<MailAccount> {
  return (await api.put<{ account: MailAccount }>('/pms/mail/account', input, { timeout: 60_000 })).data.account;
}

export async function setMailNotify(notify: boolean): Promise<MailAccount> {
  return (await api.patch<{ account: MailAccount }>('/pms/mail/account', { notify })).data.account;
}

export async function disconnectMail(): Promise<void> {
  await api.delete('/pms/mail/account');
}

export async function getMailPage(page: number): Promise<MailPage> {
  return (await api.get<MailPage>('/pms/mail/messages', { params: { page }, timeout: 45_000 })).data;
}

export async function getMailMessage(uid: number): Promise<MailMessage> {
  return (await api.get<{ message: MailMessage }>(`/pms/mail/messages/${uid}`, { timeout: 45_000 })).data.message;
}

/** A 2-minute download link for one attachment, opened in the phone's browser. */
export async function getAttachmentUrl(uid: number, index: number): Promise<string> {
  const { url } = (await api.post<{ url: string }>(`/pms/mail/messages/${uid}/attachments/${index}/link`)).data;
  return `${env.apiUrl}${url}`;
}

export async function sendMail(draft: MailDraft, files: MailFile[]): Promise<{ sent: boolean }> {
  const body = new FormData();
  for (const key of ['to', 'cc', 'bcc', 'subject', 'text', 'in_reply_to', 'references'] as const) {
    const value = draft[key];
    if (value) body.append(key, value);
  }
  for (const f of files) {
    body.append('attachments', { uri: f.uri, name: f.name || 'attachment', type: f.mimeType || 'application/octet-stream' } as unknown as Blob);
  }
  return (await api.post('/pms/mail/send', body, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120_000 })).data;
}
