import { useState } from 'react';
import toast from 'react-hot-toast';
import { Check, ChevronDown, Tag } from 'lucide-react';
import { useInbox } from './InboxContext';
import { inboxApi, errorMessage } from './api';
import { Menu } from './ChatActions';
import { CONVERSATION_TYPES, stageTone } from './utils';

const OTHER_TYPES = Object.entries(CONVERSATION_TYPES).filter(([k]) => k !== 'unknown' && k !== 'sales_lead');

/** What a chat is, in one place: a sales lead and its status, or another kind of chat. */
export function chatStatus(conversation, lead, stageByKey) {
  const type = conversation?.type || 'unknown';
  if (type === 'sales_lead' && lead) {
    const st = stageByKey(lead.stage_key);
    return { label: st?.name_en || lead.stage_key, tone: stageTone(st), stage: st };
  }
  if (type === 'unknown') return { label: 'Unclassified', tone: 'bg-amber-50 text-amber-800 ring-amber-300' };
  return { label: CONVERSATION_TYPES[type] || type, tone: 'bg-slate-100 text-slate-700' };
}

function Item({ on, onClick, children, disabled }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] hover:bg-slate-50 disabled:opacity-50 ${on ? 'font-semibold text-slate-900' : 'text-slate-700'}`}
    >
      <span>{children}</span>
      {on ? <Check className="h-3.5 w-3.5 text-soul-blue" /> : null}
    </button>
  );
}

function Heading({ children }) {
  return <p className="px-2.5 pb-0.5 pt-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{children}</p>;
}

/**
 * Header control: pick the lead status (this creates the lead when there is none) or, for chats that are not
 * sales, who the person is. Interested leads keep their destination here too.
 */
export default function StatusPicker({ conversation, lead, onChanged, open, setOpen, disabled }) {
  const { me, stageByKey } = useInbox();
  const [busy, setBusy] = useState(false);
  const [destination, setDestination] = useState(lead?.project || '');
  const [lastLead, setLastLead] = useState(lead?.id);
  if (lastLead !== lead?.id) {
    setLastLead(lead?.id);
    setDestination(lead?.project || '');
  }
  const stages = (me?.stages || []).filter((s) => s.active !== 0 && s.active !== false).sort((a, b) => a.position - b.position);
  const openStages = stages.filter((s) => s.kind === 'open');
  const won = stages.filter((s) => s.kind === 'won');
  const lost = stages.filter((s) => s.kind === 'lost');
  const type = conversation.type || 'unknown';
  const isSales = type === 'sales_lead';
  const current = chatStatus(conversation, lead, stageByKey);
  const leadOpen = isSales && lead && stageByKey(lead.stage_key)?.kind === 'open';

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

  const pickStage = (st) =>
    run(async () => {
      setOpen(false);
      if (lead) {
        if (lead.stage_key !== st.key) await inboxApi.post(`/leads/${lead.id}/stage`, { stage: st.key });
      } else {
        await inboxApi.post(`/conversations/${conversation.id}/leads`, { stage_key: st.key });
      }
      if (!isSales) await inboxApi.post(`/conversations/${conversation.id}/type`, { type: 'sales_lead' });
    }, `Lead: ${st.name_en}`);

  const pickType = (key) =>
    run(async () => {
      setOpen(false);
      await inboxApi.post(`/conversations/${conversation.id}/type`, { type: key });
    }, `Marked as ${CONVERSATION_TYPES[key]}`);

  const saveDestination = () => run(() => inboxApi.patch(`/leads/${lead.id}`, { project: destination }), 'Destination saved');

  return (
    <div className="relative">
      <button
        type="button"
        disabled={disabled || busy}
        onClick={() => setOpen(!open)}
        className={`inline-flex h-9 max-w-[13rem] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold ring-1 ring-inset ring-slate-200 disabled:opacity-60 ${current.tone}`}
        title="Lead status, or who this is (T)"
      >
        <Tag className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{current.label}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
      </button>
      <Menu open={open} onClose={() => setOpen(false)} align="left" className="w-64 max-w-[calc(100vw-1rem)] max-h-[70vh] overflow-y-auto">
        {leadOpen ? (
          <div className="border-b border-slate-100 p-1.5 pb-2">
            <p className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Destination</p>
            <div className="flex gap-1">
              <input
                className="input h-8 flex-1 py-0 text-xs"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                onKeyDown={(e) => (e.key === 'Enter' && destination !== (lead.project || '') ? saveDestination() : null)}
                placeholder="e.g. North Coast"
              />
              {destination !== (lead.project || '') ? (
                <button type="button" className="h-8 rounded-lg bg-soul-blue px-2 text-xs font-semibold text-white" disabled={busy} onClick={saveDestination}>
                  Save
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
        <Heading>Sales lead</Heading>
        {[...openStages, ...won].map((st) => (
          <Item key={st.key} on={isSales && lead?.stage_key === st.key} onClick={() => pickStage(st)}>
            {st.kind === 'won' ? `${st.name_en} (booked)` : st.name_en}
          </Item>
        ))}
        <Heading>Lost: why?</Heading>
        {lost.map((st) => (
          <Item key={st.key} on={isSales && lead?.stage_key === st.key} onClick={() => pickStage(st)}>
            {st.name_en}
          </Item>
        ))}
        <Heading>Not a lead</Heading>
        {OTHER_TYPES.map(([key, label]) => (
          <Item key={key} on={type === key} onClick={() => pickType(key)}>
            {label}
          </Item>
        ))}
      </Menu>
    </div>
  );
}
