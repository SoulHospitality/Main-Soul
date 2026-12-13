import { useEffect, useRef, useState } from 'react';
import { AlarmClock, BellRing, CheckCircle2, ChevronDown, LogOut, MoreHorizontal, RotateCcw, UserPlus, Contact } from 'lucide-react';
import { PresenceDot } from './ui';
import { CONVERSATION_TYPES, nextCairoTime, toLocalInput, fromLocalInput } from './utils';

function useOutside(ref, onClose) {
  useEffect(() => {
    const h = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose();
    };
    const k = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', k);
    return () => {
      document.removeEventListener('mousedown', h);
      document.removeEventListener('keydown', k);
    };
  }, [ref, onClose]);
}

export function Menu({ open, onClose, children, align = 'right', className = 'w-60' }) {
  const ref = useRef(null);
  useOutside(ref, onClose);
  if (!open) return null;
  return (
    <div ref={ref} className={`absolute top-full z-30 mt-1 ${className} rounded-xl border border-slate-200 bg-white p-1 shadow-xl ${align === 'right' ? 'right-0' : 'left-0'}`}>
      {children}
    </div>
  );
}

function MenuItem({ onClick, children, hint }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-slate-700 hover:bg-slate-50">
      <span className="flex items-center gap-2">{children}</span>
      {hint ? <kbd className="text-[10px] text-slate-400">{hint}</kbd> : null}
    </button>
  );
}

/** Times that fit the team's day: soon, later today, the morning, next week, or any time. */
export function snoozeOptions(businessStart = '11:00') {
  const now = Date.now();
  const morning = nextCairoTime(businessStart);
  return [
    { key: '1h', label: 'In 1 hour', at: now + 3600000 },
    { key: '3h', label: 'In 3 hours', at: now + 3 * 3600000 },
    { key: 'morning', label: `Tomorrow ${businessStart}`, at: morning < now + 12 * 3600000 ? morning + 86400000 : morning },
    { key: 'week', label: `In a week, ${businessStart}`, at: morning + 6 * 86400000 },
  ];
}

export function SnoozeButton({ onSnooze, businessStart, open, setOpen, compact = false, alarm = false, snoozed = false }) {
  const [custom, setCustom] = useState(() => toLocalInput(Date.now() + 2 * 3600000));
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold hover:bg-slate-50 ${alarm ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-slate-200 bg-white text-slate-700'}`}
        title={alarm ? 'Snooze alarm set (S to change)' : 'Snooze (S)'}
      >
        <AlarmClock className="h-4 w-4" />
        {compact ? null : <span className="hidden sm:inline">{snoozed ? 'Snoozed' : 'Snooze'}</span>}
      </button>
      {alarm ? (
        <span className="pointer-events-none absolute -right-1.5 -top-1.5 grid h-4 w-4 place-items-center rounded-full bg-rose-600 text-white shadow ring-2 ring-white" aria-label="Snooze alarm">
          <BellRing className="h-2.5 w-2.5" />
        </span>
      ) : null}
      <Menu open={open} onClose={() => setOpen(false)}>
        <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Bring it back</p>
        {snoozeOptions(businessStart).map((o) => (
          <MenuItem key={o.key} onClick={() => { setOpen(false); onSnooze(o.at); }}>
            {o.label}
          </MenuItem>
        ))}
        <div className="flex items-center gap-1 border-t border-slate-100 p-1.5">
          <input type="datetime-local" className="input h-8 flex-1 py-0 text-xs" value={custom} onChange={(e) => setCustom(e.target.value)} />
          <button
            type="button"
            className="h-8 rounded-lg bg-soul-blue px-2 text-xs font-semibold text-white"
            onClick={() => {
              const at = fromLocalInput(custom);
              if (at && at > Date.now()) {
                setOpen(false);
                onSnooze(at);
              }
            }}
          >
            Set
          </button>
        </div>
      </Menu>
    </div>
  );
}

export function AssignButton({ users, people, myId, canAssign, onAssign, onRemove, open, setOpen }) {
  const onIt = new Set(people.map((p) => Number(p.id)));
  const team = (users || []).filter((u) => u.active);
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen(!open)} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50" title="Assign (A = take it yourself)">
        <UserPlus className="h-4 w-4" />
        <span className="hidden max-w-[8rem] truncate sm:inline lg:hidden xl:inline">
          {people.length ? people.map((p) => (Number(p.id) === Number(myId) ? 'You' : p.name)).join(', ') : 'Unassigned'}
        </span>
        <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
      </button>
      <Menu open={open} onClose={() => setOpen(false)}>
        {!onIt.has(Number(myId)) ? (
          <MenuItem hint="A" onClick={() => { setOpen(false); onAssign(myId); }}>
            <span className="font-semibold text-soul-blue">Take it myself</span>
          </MenuItem>
        ) : null}
        {canAssign ? (
          <>
            <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Team</p>
            <div className="max-h-64 overflow-y-auto">
              {team.map((u) => (
                <MenuItem key={u.id} onClick={() => { setOpen(false); if (onIt.has(Number(u.id))) onRemove(u.id); else onAssign(u.id); }}>
                  <PresenceDot presence={u.presence} />
                  <span className={onIt.has(Number(u.id)) ? 'font-semibold' : ''}>{Number(u.id) === Number(myId) ? `${u.name} (you)` : u.name}</span>
                  {onIt.has(Number(u.id)) ? <span className="text-[10px] text-slate-400">on chat · remove</span> : null}
                </MenuItem>
              ))}
            </div>
          </>
        ) : onIt.has(Number(myId)) ? (
          <MenuItem onClick={() => { setOpen(false); onRemove(myId); }}>Leave this chat</MenuItem>
        ) : null}
      </Menu>
    </div>
  );
}

/** The main action: Close an open chat, or Reopen a closed one. */
export function CloseButton({ status, onReopen, onClose }) {
  if (status === 'closed') {
    return (
      <button type="button" onClick={onReopen} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50" title="Reopen this chat">
        <RotateCcw className="h-4 w-4" /> Reopen
      </button>
    );
  }
  return (
    <button type="button" onClick={onClose} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700" title="Close (E)">
      <CheckCircle2 className="h-4 w-4" /> Close
    </button>
  );
}

/**
 * The chat's finishing actions behind one button: Close (or Reopen), the ways to put it aside for now
 * (snooze), and stepping away from it (leave). The header's main button is Classify, not Close.
 */
export function CloseMenu({ status, onClose, onReopen, onSnooze, onLeave, businessStart = '11:00', open, setOpen, alarm = false }) {
  const [custom, setCustom] = useState(() => toLocalInput(Date.now() + 2 * 3600000));
  const pick = (fn) => {
    setOpen(false);
    fn();
  };
  const closed = status === 'closed';
  return (
    <div className="relative flex">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="relative inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:px-2.5"
        aria-label="Close, snooze or leave"
        aria-expanded={open}
        title={alarm ? 'Snooze alarm set (S)' : status === 'snoozed' ? 'Snoozed (S to change)' : 'Close, snooze or leave (S)'}
      >
        <span className="hidden sm:inline">{closed ? 'Closed' : 'Actions'}</span>
        <ChevronDown className="h-4 w-4" />
        {alarm || status === 'snoozed' ? (
          <span className={`pointer-events-none absolute -right-1.5 -top-1.5 grid h-4 w-4 place-items-center rounded-full text-white shadow ring-2 ring-white ${alarm ? 'bg-rose-600' : 'bg-indigo-600'}`} aria-hidden="true">
            {alarm ? <BellRing className="h-2.5 w-2.5" /> : <AlarmClock className="h-2.5 w-2.5" />}
          </span>
        ) : null}
      </button>
      <Menu open={open} onClose={() => setOpen(false)} className="w-64 max-w-[calc(100vw-1rem)]">
        {closed ? (
          <MenuItem onClick={() => pick(onReopen)}>
            <RotateCcw className="h-3.5 w-3.5 text-slate-500" /> Reopen this chat
          </MenuItem>
        ) : (
          <>
            <MenuItem onClick={() => pick(onClose)} hint="E">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Close chat
            </MenuItem>
            <p className="border-t border-slate-100 px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{status === 'snoozed' ? 'Snoozed: bring it back' : 'Snooze: bring it back'}</p>
            {snoozeOptions(businessStart).map((o) => (
              <MenuItem key={o.key} onClick={() => pick(() => onSnooze(o.at))}>
                <AlarmClock className="h-3.5 w-3.5 text-slate-400" /> {o.label}
              </MenuItem>
            ))}
            <div className="flex items-center gap-1 border-t border-slate-100 p-1.5">
              <input type="datetime-local" aria-label="Snooze until" className="input h-8 min-w-0 flex-1 py-0 text-xs" value={custom} onChange={(e) => setCustom(e.target.value)} />
              <button
                type="button"
                className="h-8 rounded-lg bg-soul-blue px-2 text-xs font-semibold text-white"
                onClick={() => {
                  const at = fromLocalInput(custom);
                  if (at && at > Date.now()) pick(() => onSnooze(at));
                }}
              >
                Set
              </button>
            </div>
          </>
        )}
        {onLeave ? (
          <div className="border-t border-slate-100 pt-1">
            <MenuItem onClick={() => pick(onLeave)}>
              <LogOut className="h-3.5 w-3.5 text-slate-400" /> Leave this chat
            </MenuItem>
          </div>
        ) : null}
      </Menu>
    </div>
  );
}

/** Classification types a person can pick (Unclassified is where chats start, not a choice). */
export const CLASSIFY_TYPES = Object.entries(CONVERSATION_TYPES).filter(([k]) => k !== 'unknown');

/** The header's main button: who this person is. Sales lead here; its lead status is set next to it. */
export function ClassifyMenu({ type = 'unknown', onPick, open, setOpen, busy }) {
  const unclassified = !type || type === 'unknown';
  return (
    <div className="relative flex">
      <button
        type="button"
        disabled={busy}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        title="Classify: who is this? (C)"
        className={`inline-flex h-9 max-w-[8.5rem] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold disabled:opacity-60 sm:max-w-[12rem] sm:px-3 ${
          unclassified ? 'bg-soul-blue text-white hover:bg-soul-blue/90' : 'border border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
        }`}
      >
        <Contact className="h-4 w-4 shrink-0" />
        <span className="truncate">{unclassified ? 'Classify' : CONVERSATION_TYPES[type] || type}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
      </button>
      <Menu open={open} onClose={() => setOpen(false)} className="w-56">
        <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Who is this?</p>
        {CLASSIFY_TYPES.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setOpen(false);
              if (key !== type) onPick(key);
            }}
            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-slate-50 ${key === type ? 'font-semibold text-slate-900' : 'text-slate-700'}`}
          >
            {label}
            {key === type ? <CheckCircle2 className="h-3.5 w-3.5 text-soul-blue" /> : null}
          </button>
        ))}
      </Menu>
    </div>
  );
}

/** Less frequent actions, kept out of the way. Replying already marks a chat "waiting on guest". */
export function MoreMenu({ status, open, setOpen, onNeedsReply, onWaiting, onSummary, aiAvailable }) {
  const items = [
    status !== 'needs_reply' && status !== 'closed'
      ? { key: 'nr', label: 'Needs a reply', hint: 'Put it back at the top of the queue', onClick: onNeedsReply }
      : null,
    status === 'needs_reply' ? { key: 'w', label: 'Waiting on guest', hint: 'No reply needed from us now (W)', onClick: onWaiting } : null,
    aiAvailable ? { key: 'ai', label: 'AI summary', hint: 'Who they are and what they need', onClick: onSummary } : null,
  ].filter(Boolean);
  if (!items.length) return null;
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen(!open)} className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50" aria-label="More actions" title="More">
        <MoreHorizontal className="h-4 w-4" />
      </button>
      <Menu open={open} onClose={() => setOpen(false)}>
        {items.map((it) => (
          <button
            key={it.key}
            type="button"
            onClick={() => {
              setOpen(false);
              it.onClick();
            }}
            className="flex w-full flex-col items-start rounded-lg px-2.5 py-2 text-left hover:bg-slate-50"
          >
            <span className="text-sm font-medium text-slate-800">{it.label}</span>
            <span className="text-[11px] text-slate-500">{it.hint}</span>
          </button>
        ))}
      </Menu>
    </div>
  );
}

const CLOSE_TYPES = Object.entries(CONVERSATION_TYPES).filter(([k]) => k !== 'unknown');

/** What happened to an open sales lead, asked when its chat closes: Booked, Lost (why), or a follow-up date. */
function LeadOutcome({ stages, value, onChange, many }) {
  const won = stages.filter((s) => s.kind === 'won');
  const lost = stages.filter((s) => s.kind === 'lost');
  const keep = stages.find((s) => s.kind === 'open');
  const pick = (stage) => onChange({ ...value, stage });
  const chip = (st, tone) => (
    <button
      key={st.key}
      type="button"
      onClick={() => pick(st.key)}
      className={`rounded-lg border px-2 py-1.5 text-left text-xs font-medium ${value.stage === st.key ? tone : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}
    >
      {st.kind === 'won' ? `${st.name_en} (booked)` : st.name_en}
    </button>
  );
  const keepOpen = Boolean(value.stage) && stages.find((s) => s.key === value.stage)?.kind === 'open';
  return (
    <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/60 p-3">
      <p className="text-xs font-semibold text-slate-800">{many ? 'Lead outcome (for leads still open)' : 'What happened to this lead?'}</p>
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        {won.map((st) => chip(st, 'border-emerald-500 bg-emerald-600 text-white'))}
        {keep ? (
          <button
            type="button"
            onClick={() => pick(keep.key)}
            className={`rounded-lg border px-2 py-1.5 text-left text-xs font-medium ${keepOpen ? 'border-soul-blue bg-soul-blue text-white' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}
          >
            Still interested: follow up
          </button>
        ) : null}
      </div>
      <p className="mt-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Lost: why?</p>
      <div className="mt-1 grid grid-cols-2 gap-1.5">{lost.map((st) => chip(st, 'border-rose-500 bg-rose-600 text-white'))}</div>
      {keepOpen ? (
        <div className="mt-3 space-y-1.5">
          <label className="block text-xs font-semibold text-slate-600">
            Follow up on
            <input type="datetime-local" className="input mt-1 h-9 py-1 text-xs" value={value.at} onChange={(e) => onChange({ ...value, at: e.target.value })} />
          </label>
          <input className="input h-9 py-1 text-xs" maxLength={300} value={value.note} onChange={(e) => onChange({ ...value, note: e.target.value })} placeholder="What to do then, e.g. send prices" />
        </div>
      ) : null}
    </div>
  );
}

/**
 * Close with a reason: who this was (required), what happened to an open sales lead (required),
 * and an optional closing note for the team.
 */
export function CloseDialog({ count = 1, currentType, onCancel, onConfirm, busy, onSummarize, stages = [], leadOpen = true }) {
  const [type, setType] = useState(currentType && currentType !== 'unknown' ? currentType : '');
  const [note, setNote] = useState('');
  const [outcome, setOutcome] = useState(() => ({ stage: '', at: toLocalInput(nextCairoTime('11:00')), note: '' }));
  const [summarizing, setSummarizing] = useState(false);
  const activeStages = stages.filter((s) => s.active !== 0 && s.active !== false).sort((a, b) => a.position - b.position);
  const askOutcome = type === 'sales_lead' && (count > 1 || leadOpen) && activeStages.length > 0;
  const outcomeStage = activeStages.find((s) => s.key === outcome.stage);
  const outcomeReady = !askOutcome || (outcomeStage && (outcomeStage.kind !== 'open' || fromLocalInput(outcome.at) > Date.now()));
  const confirm = () =>
    onConfirm({
      type,
      note,
      outcome: askOutcome
        ? { stage: outcome.stage, ...(outcomeStage?.kind === 'open' ? { follow_up_at: fromLocalInput(outcome.at), follow_up_note: outcome.note || undefined } : {}) }
        : undefined,
    });
  return (
    <div className="fixed inset-0 z-[200] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onClick={onCancel}>
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-base font-bold text-slate-900">{count > 1 ? `Close ${count} chats` : 'Close this chat'}</h2>
        <p className="mt-0.5 text-xs text-slate-500">Pick who this was so reports stay accurate. If they write again, the chat reopens on its own.</p>
        <div className="mt-4 grid grid-cols-2 gap-1.5">
          {CLOSE_TYPES.map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setType(key)}
              className={`rounded-lg border px-2.5 py-2 text-left text-xs font-medium ${type === key ? 'border-soul-blue bg-soul-blue text-white' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}
            >
              {label}
            </button>
          ))}
        </div>
        {askOutcome ? <LeadOutcome stages={activeStages} value={outcome} onChange={setOutcome} many={count > 1} /> : null}
        {count === 1 ? (
          <div className="mt-4">
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-600">Closing note (optional)</label>
              {onSummarize ? (
                <button
                  type="button"
                  disabled={summarizing}
                  className="text-[11px] font-semibold text-indigo-600 hover:underline disabled:opacity-50"
                  onClick={async () => {
                    setSummarizing(true);
                    try {
                      const text = await onSummarize();
                      if (text) setNote(text);
                    } finally {
                      setSummarizing(false);
                    }
                  }}
                >
                  {summarizing ? 'Writing…' : '✨ Write it with AI'}
                </button>
              ) : null}
            </div>
            <textarea className="input min-h-[80px] text-sm" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What was agreed, what's next…" />
          </div>
        ) : null}
        <div className="mt-5 flex items-center justify-end gap-2">
          {askOutcome && !outcomeReady ? <span className="mr-auto text-[11px] text-amber-700">{outcomeStage ? 'Pick a follow-up time in the future' : 'Choose what happened to the lead'}</span> : null}
          <button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button>
          <button type="button" className="btn-primary bg-emerald-600 hover:bg-emerald-700" disabled={!type || !outcomeReady || busy} onClick={confirm}>
            {busy ? 'Closing…' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
}
