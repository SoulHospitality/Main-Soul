import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { inboxApi } from './api';
import StayRequest from './StayRequest';
import LeadBox from './LeadBox';
import { Avatar } from './ui';
import { CHANNELS, fmtDate, fmtMoney } from './utils';

function Label({ children }) {
  return <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{children}</p>;
}

/** Guest record beside the thread: who they are, their lead, their stays and the stay request. The lead status lives in the header. */
export default function GuestRail({ conversation, customer, lead, followUps, onChanged }) {
  const { data: history } = useQuery({
    queryKey: ['inbox-guest-history', conversation.id],
    queryFn: () => inboxApi.get(`/conversations/${conversation.id}/guest`),
    enabled: Boolean(conversation?.phone),
    staleTime: 60000,
  });

  const stays = [...(history?.reservations || []), ...(history?.bookings || [])].slice(0, 4);
  const channelLabel = CHANNELS[conversation.channel_kind]?.label || conversation.channel_kind;

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <Avatar name={conversation.customer_name} url={conversation.avatar_url} />
        <div className="min-w-0">
          <h2 className="truncate text-sm font-bold text-slate-900">{conversation.customer_name || 'Guest'}</h2>
          <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500">
            {channelLabel}
            {conversation.phone ? ` · ${conversation.phone}` : ''}
          </p>
        </div>
      </div>

      {history?.profile?.visits ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
          <div className="font-bold">Returning guest</div>
          <div className="mt-1 grid grid-cols-2 gap-1">
            <span>Stays: <b>{history.profile.visits}</b></span>
            <span>Spent: <b>EGP {Number(history.profile.total_spent || 0).toLocaleString('en-US')}</b></span>
          </div>
          {history.profile.favourite_unit ? (
            <div className="mt-1">Usual unit: <b>{history.profile.favourite_unit.unit_number || history.profile.favourite_unit.title}</b> ({history.profile.favourite_unit.stays}×)</div>
          ) : null}
          {history.profile.usual_gap_days ? <div className="mt-1">Comes back about every {history.profile.usual_gap_days} days</div> : null}
        </div>
      ) : null}

      {stays.length > 0 ? (
        <div>
          <Label>Stays on this number</Label>
          <div className="space-y-1.5">
            {stays.map((stay) => (
              <Link
                key={`${stay.id}-${stay.check_in}`}
                to={stay.unit_id ? `/admin/reservations?view=${stay.id}` : '/admin/website-bookings'}
                className="block rounded-lg border border-slate-200 px-2.5 py-2 hover:bg-slate-50"
              >
                <p className="truncate text-xs font-semibold text-slate-800">{stay.unit_title || stay.compound || 'Stay'}</p>
                <p className="text-[11px] text-slate-500">
                  {fmtDate(stay.check_in)} – {fmtDate(stay.check_out)}
                  {stay.status ? ` · ${stay.status}` : ''}
                  {stay.total_amount ? ` · ${fmtMoney(stay.total_amount)}` : stay.total_egp ? ` · ${fmtMoney(stay.total_egp)}` : ''}
                </p>
              </Link>
            ))}
          </div>
        </div>
      ) : null}

      <div className="border-t border-slate-200 pt-3">
        <Label>Lead</Label>
        <LeadBox key={`${lead?.id || 'none'}-${lead?.project || ''}`} conversation={conversation} customer={customer} lead={lead} followUps={followUps} onChanged={onChanged} />
      </div>

      <div className="border-t border-slate-200 pt-3">
        <Label>Stay request</Label>
        <StayRequest key={lead?.id || 'new'} conversationId={conversation.id} lead={lead} customer={customer} onChanged={onChanged} />
      </div>
    </div>
  );
}
