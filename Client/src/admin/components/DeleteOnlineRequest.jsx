import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../api/axios';
import Modal from './ui/Modal';

/** Shortest explanation the server accepts (Server/src/services/bookingWorkflow.js DELETE_REASON_MIN). */
export const DELETE_REASON_MIN = 10;

/**
 * Delete button + reason dialog for an online request (website or app). The server keeps the record, hides it from
 * Online requests and logs who deleted it and why; paid requests and accepted ones are refused there.
 */
export default function DeleteOnlineRequest({ booking, className = 'btn-secondary text-xs text-red-600' }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const text = reason.trim();
  const tooShort = text.length < DELETE_REASON_MIN;

  const close = () => {
    setOpen(false);
    setReason('');
  };

  const mutation = useMutation({
    mutationFn: () => api.post(`/website-bookings/${booking.id}/delete`, { reason: text }),
    onSuccess: () => {
      toast.success('Request deleted');
      close();
      qc.invalidateQueries({ queryKey: ['website-bookings-pending'] });
      qc.invalidateQueries({ queryKey: ['website-bookings-unassigned'] });
      qc.invalidateQueries({ queryKey: ['website-bookings-history'] });
    },
    onError: (e) => toast.error(e.response?.data?.error || 'Delete failed'),
  });

  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <Trash2 className="w-3.5 h-3.5" /> Delete
      </button>
      <Modal
        open={open}
        onClose={close}
        title="Delete request"
        size="md"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={close}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary bg-red-600 hover:bg-red-700 border-red-600"
              disabled={mutation.isPending || tooShort}
              onClick={() => mutation.mutate()}
            >
              {mutation.isPending ? 'Deleting…' : 'Delete request'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="text-sm text-gray-600">
            Delete the request from <span className="font-medium text-gray-900">{booking.guest_name || 'this guest'}</span>
            {booking.unit_number ? (
              <>
                {' '}
                · unit <span className="font-medium text-gray-900">{booking.unit_number}</span>
              </>
            ) : null}
            . It leaves Online requests and its dates are released. The guest is not messaged. The record and your
            reason are kept in the audit log.
          </div>
          <div>
            <label className="label" htmlFor={`delete-reason-${booking.id}`}>
              Why is it being deleted? <span className="text-red-500">*</span>
            </label>
            <textarea
              id={`delete-reason-${booking.id}`}
              className="input resize-none"
              rows={4}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Duplicate of another request, test booking, guest asked by phone to drop it…"
              required
            />
            {tooShort ? (
              <p className="mt-1 text-xs text-red-500">Explain what happened (at least {DELETE_REASON_MIN} characters).</p>
            ) : null}
          </div>
        </div>
      </Modal>
    </>
  );
}
