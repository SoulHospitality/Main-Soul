-- Staff mail: each staff member can connect one personal mailbox (IMAP to read, SMTP to send).
-- The password is stored encrypted (AES-256-GCM, see src/lib/mail/secret.js) and is never returned to clients.
-- Emails themselves are not stored here: they are read live from the mailbox.
CREATE TABLE IF NOT EXISTS public.staff_mail_accounts (
  staff_id integer PRIMARY KEY REFERENCES public.staff_users(id) ON DELETE CASCADE,
  email text NOT NULL,
  display_name text,
  username text NOT NULL,
  password_enc text NOT NULL,
  imap_host text NOT NULL,
  imap_port integer NOT NULL,
  imap_security text NOT NULL DEFAULT 'tls',
  smtp_host text NOT NULL,
  smtp_port integer NOT NULL,
  smtp_security text NOT NULL DEFAULT 'tls',
  notify boolean NOT NULL DEFAULT true,
  last_uid bigint,
  uid_validity text,
  unread_count integer,
  last_checked_at timestamptz,
  last_error text,
  last_error_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT staff_mail_accounts_imap_security_check CHECK (imap_security IN ('tls', 'starttls')),
  CONSTRAINT staff_mail_accounts_smtp_security_check CHECK (smtp_security IN ('tls', 'starttls'))
);

ALTER TABLE public.staff_mail_accounts ENABLE ROW LEVEL SECURITY;
