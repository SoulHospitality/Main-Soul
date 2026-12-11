import { useState } from 'react';
import toast from 'react-hot-toast';
import { Check, Pencil, Plus, X } from 'lucide-react';
import { useInbox } from './InboxContext';
import { inboxApi, errorMessage } from './api';
import { Chip } from './ui';
import { CHANNELS, fmtDateTime, fromLocalInput, nextCairoTime, phoneDisplay, stageTone, toLocalInput } from './utils';

/** Open follow-ups of this lead: see them, tick them off, add the next one. */
function FollowUps({ lead, followUps, onChanged }) {
  const { me } = useInbox();
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ at: '', note: '' });
  const [busy, setBusy] = useState(false);
  const now = Date.now();
  const open = (followUps || []).filter((f) => Number(f.lead_id) === Number(lead.id) && f.status === 'open').sort((a, b) => Number(a.due_at) - Number(b.due_at));

  const run = async (fn, ok) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.success(ok);
      onChanged?.();
      return true;
    } catch (err) {
      toast.error(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const add = async () => {
    const at = fromLocalInput(form.at);
    if (!at || at <= Date.now()) return toast.error('Pick a time in the future');
    if (await run(() => inboxApi.post('/follow-ups', { lead_id: lead.id, due_at: at, note: form.note || undefined }), 'Follow-up added')) setAdding(false);
    return null;
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Follow-ups</p>
        {!adding ? (
          <button
            type="button"
            className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-soul-blue hover:underline"
            onClick={() => {
              setForm({ at: toLocalInput(nextCairoTime(me?.rules?.business_start || '11:00')), note: '' });
              setAdding(true);
            }}
          >
            <Plus className="h-3 w-3" /> Add
          </button>
        ) : null}
      </div>
      {adding ? (
        <div className="space-y-1.5 rounded-lg border border-slate-200 p-2">
          <input type="datetime-local" className="input h-9 py-1 text-xs" value={form.at} onChange={(e) => setForm({ ...form, at: e.target.value })} aria-label="Follow up at" />
          <input className="input h-9 py-1 text-xs" maxLength={300} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="What to do, e.g. send prices" />
          <div className="flex gap-1.5">
            <button type="button" className="btn-primary btn-sm flex-1 justify-center" disabled={busy} onClick={add}>Save</button>
            <button type="button" className="btn-secondary btn-sm" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </div>
      ) : null}
      {!open.length && !adding ? <p className="text-[11px] text-slate-400">None scheduled.</p> : null}
      {open.map((f) => {
        const overdue = Number(f.due_at) < now;
        return (
          <div key={f.id} className={`flex items-start gap-1.5 rounded-lg border px-2 py-1.5 text-xs ${overdue ? 'border-rose-200 bg-rose-50' : 'border-slate-200'}`}>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-slate-800">
                {fmtDateTime(f.due_at)} {overdue ? <Chip className="bg-rose-100 text-rose-700">Overdue</Chip> : null}
              </p>
              {f.note ? <p className="text-[11px] text-slate-500">{f.note}</p> : null}
            </div>
            <button type="button" className="rounded p-1 text-emerald-700 hover:bg-emerald-100" title="Done" aria-label="Mark follow-up done" disabled={busy} onClick={() => run(() => inboxApi.post(`/follow-ups/${f.id}/done`, {}), 'Follow-up done')}>
              <Check className="h-3.5 w-3.5" />
            </button>
            <button type="button" className="rounded p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-700" title="Cancel" aria-label="Cancel follow-up" disabled={busy} onClick={() => run(() => inboxApi.post(`/follow-ups/${f.id}/done`, { cancel: true }))}>
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** The person behind a chat (name + phone) and, for sales chats, the lead's details and follow-ups. */
export default function LeadBox({ conversation, customer, lead, followUps, onChanged }) {
  const { stageByKey } = useInbox();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [contact, setContact] = useState({ name: customer?.name || conversation.customer_name || '', phone: customer?.phone ? phoneDisplay(customer.phone) : '' });
  const [destination, setDestination] = useState(lead?.project || '');

  const channel = CHANNELS[conversation.channel_kind]?.label || conversation.channel_kind;
  const stage = lead ? stageByKey(lead.stage_key) : null;
  const run = async (fn, ok) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.success(ok);
      onChanged?.();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const saveContact = () =>
    run(async () => {
      await inboxApi.patch(`/customers/${customer.id}`, { name: contact.name, phone: contact.phone || null });
      setEditing(false);
    }, 'Contact saved');

  return (
    <div className="space-y-2.5">
      <div className="rounded-lg border border-slate-200 p-2.5">
        {editing ? (
          <div className="space-y-1.5">
            <input className="input h-9 py-1 text-xs" value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} placeholder="Name" />
            <input className="input h-9 py-1 text-xs" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} placeholder="Phone, e.g. 01012345678" inputMode="tel" />
            <div className="flex gap-1.5">
              <button type="button" className="btn-primary btn-sm flex-1 justify-center" disabled={busy} onClick={saveContact}>
                <Check className="h-3.5 w-3.5" /> Save
              </button>
              <button type="button" className="btn-secondary btn-sm" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 text-xs">
              <p className="truncate font-semibold text-slate-800">{customer?.name || conversation.customer_name || 'No name yet'}</p>
              <p className="text-slate-600">{customer?.phone ? phoneDisplay(customer.phone) : <span className="text-amber-700">No phone yet</span>}</p>
              <p className="text-[11px] text-slate-400">{channel} account</p>
            </div>
            {customer?.id ? (
              <button type="button" className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Edit contact" onClick={() => setEditing(true)}>
                <Pencil className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        )}
      </div>

      {lead ? (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500">Lead #{lead.id}</span>
            <Chip className={stageTone(stage)}>{stage?.name_en || lead.stage_key}</Chip>
          </div>
          {stage?.kind === 'open' ? (
            <div className="flex gap-1.5">
              <input className="input h-9 flex-1 py-1 text-xs" value={destination} onChange={(e) => setDestination(e.target.value)} placeholder={lead.stage_key === 'different_project' ? 'Which project they asked for' : 'Destination, e.g. North Coast'} aria-label="Destination" />
              {destination !== (lead.project || '') ? (
                <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => run(() => inboxApi.patch(`/leads/${lead.id}`, { project: destination }), 'Saved')}>
                  Save
                </button>
              ) : null}
            </div>
          ) : lead.project ? (
            <p className="text-xs text-slate-600">Destination: <b>{lead.project}</b></p>
          ) : null}
          {stage?.kind === 'open' ? <FollowUps lead={lead} followUps={followUps} onChanged={onChanged} /> : null}
        </div>
      ) : (
        <p className="text-[11px] leading-snug text-slate-500">No lead yet. Pick a lead status at the top of the chat to start one.</p>
      )}
    </div>
  );
}
