import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../api/axios';
import LoadingSpinner from './ui/LoadingSpinner';

/** Soul Points rate: how many points equal how many EGP when a guest spends points at booking. */
export default function SoulPointsRateSection() {
  const qc = useQueryClient();
  const [points, setPoints] = useState('');
  const [egp, setEgp] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['soul-points-rate'],
    queryFn: () => api.get('/promo-codes/points-rate').then((r) => r.data),
  });
  const rate = data?.rate || null;

  useEffect(() => {
    setPoints(rate ? String(rate.points) : '');
    setEgp(rate ? String(rate.egp) : '');
  }, [rate?.points, rate?.egp]);

  const save = useMutation({
    mutationFn: (body) => api.put('/promo-codes/points-rate', body).then((r) => r.data),
    onSuccess: (res) => {
      qc.setQueryData(['soul-points-rate'], res);
      toast.success(res?.rate ? 'Soul Points rate saved' : 'Spending points is switched off');
    },
    onError: (e) => toast.error(e.response?.data?.error || 'Could not save the rate'),
  });

  function onSave(e) {
    e.preventDefault();
    const p = Number(points);
    const v = Number(egp);
    if (!(p > 0) || !(v > 0)) {
      toast.error('Enter how many points equal how many EGP (both above 0).');
      return;
    }
    save.mutate({ points: p, egp: v });
  }

  return (
    <section className="space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-900">
          <Sparkles className="h-5 w-5 text-emerald-600" /> Soul Points
        </h2>
        <p className="mt-1 text-sm text-gray-500">
          Guests earn 1 point per EGP when they check out. Set what points are worth when a guest uses them for a
          discount at booking.
        </p>
      </div>
      {isLoading ? (
        <LoadingSpinner />
      ) : (
        <form onSubmit={onSave} className="card flex flex-wrap items-end gap-3">
          <div>
            <label className="label" htmlFor="sp-points">Points</label>
            <input
              id="sp-points"
              type="number"
              min="1"
              step="1"
              inputMode="numeric"
              className="input w-32"
              value={points}
              onChange={(e) => setPoints(e.target.value)}
              placeholder="100"
            />
          </div>
          <span className="pb-2.5 text-sm font-semibold text-gray-500">=</span>
          <div>
            <label className="label" htmlFor="sp-egp">EGP</label>
            <input
              id="sp-egp"
              type="number"
              min="0.01"
              step="0.01"
              inputMode="decimal"
              className="input w-32"
              value={egp}
              onChange={(e) => setEgp(e.target.value)}
              placeholder="10"
            />
          </div>
          <button type="submit" className="btn-primary" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save rate'}
          </button>
          {rate ? (
            <button
              type="button"
              className="btn-secondary"
              disabled={save.isPending}
              onClick={() => save.mutate({ enabled: false })}
            >
              Switch off
            </button>
          ) : null}
          <p className="basis-full text-xs text-gray-500">
            {rate
              ? `Now: ${rate.points.toLocaleString('en-US')} points = EGP ${rate.egp.toLocaleString('en-US')}. Example: 10,000 points = EGP ${Math.floor((10000 * rate.egp) / rate.points).toLocaleString('en-US')}.`
              : 'Spending points is off until a rate is saved. Guests still earn points.'}
          </p>
        </form>
      )}
    </section>
  );
}
