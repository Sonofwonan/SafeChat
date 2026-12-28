import { useState } from 'react';
import { Ban, CheckSquare, CreditCard, DollarSign, LogOut, ShieldCheck, X } from 'lucide-react';
import type { PlanId } from '../../../shared/types';

export type BulkAccountAction = 'revoke_sessions' | 'ban' | 'unban' | 'set_plan' | 'grant_credit';

interface AdminBulkActionsBarProps {
  selectedCount: number;
  busy: boolean;
  banReasonDraft: string;
  onClear: () => void;
  onExecute: (payload: {
    action: BulkAccountAction;
    planId?: PlanId;
    creditAmount?: number;
    reason?: string;
  }) => Promise<void>;
}

export function AdminBulkActionsBar({
  selectedCount,
  busy,
  banReasonDraft,
  onClear,
  onExecute,
}: AdminBulkActionsBarProps) {
  const [bulkPlanId, setBulkPlanId] = useState<PlanId>('pro');
  const [creditOpen, setCreditOpen] = useState(false);
  const [creditAmount, setCreditAmount] = useState('10');
  const [creditReason, setCreditReason] = useState('');

  if (selectedCount === 0) return null;

  async function submitCredit(e: React.FormEvent) {
    e.preventDefault();
    const amount = Number(creditAmount);
    if (!Number.isFinite(amount) || amount < 1 || amount > 500 || !creditReason.trim()) return;
    await onExecute({
      action: 'grant_credit',
      creditAmount: Math.round(amount * 100) / 100,
      reason: creditReason.trim(),
    });
    setCreditReason('');
    setCreditOpen(false);
  }

  return (
    <div className="border-b border-[#0084FF]/25 bg-[#0084FF]/[0.06] px-4 py-2.5 dark:bg-[#0084FF]/10">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <CheckSquare className="h-4 w-4 text-[#0084FF]" />
          <span className="font-mono text-xs font-semibold tabular-nums text-[#1C1E21] dark:text-white">
            {selectedCount} selected
          </span>
          <button
            type="button"
            onClick={onClear}
            disabled={busy}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#65676B] hover:bg-black/5 dark:text-[#A0A6AE] dark:hover:bg-white/10"
          >
            <X className="h-3 w-3" />
            Clear
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-lg border border-[#E4E6EB] bg-white p-0.5 dark:border-[#2A2E35] dark:bg-[#14171D]">
            <select
              aria-label="Bulk plan"
              value={bulkPlanId}
              disabled={busy}
              onChange={(e) => setBulkPlanId(e.target.value as PlanId)}
              className="rounded-md bg-transparent px-2 py-1 text-xs font-medium text-[#1C1E21] focus:outline-none dark:text-white"
            >
              <option value="free">Free</option>
              <option value="pro">Standard</option>
              <option value="business">Plus</option>
            </select>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onExecute({ action: 'set_plan', planId: bulkPlanId })}
              className="inline-flex items-center gap-1 rounded-md bg-[#0084FF] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0073E0] disabled:opacity-60"
            >
              <CreditCard className="h-3 w-3" />
              Set plan
            </button>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => setCreditOpen((v) => !v)}
            className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-emerald-500/35 bg-white px-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-60 dark:bg-[#14171D] dark:text-emerald-300 dark:hover:bg-emerald-500/15"
          >
            <DollarSign className="h-3.5 w-3.5" />
            Grant credit
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void onExecute({ action: 'revoke_sessions' })}
            className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-[#E4E6EB] bg-white px-2.5 text-xs font-semibold text-[#1C1E21] hover:bg-[#F0F2F5] disabled:opacity-60 dark:border-[#2A2E35] dark:bg-[#14171D] dark:text-white dark:hover:bg-[#1C1F26]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Revoke sessions
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void onExecute({ action: 'unban' })}
            className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-[#16A34A]/35 bg-white px-2.5 text-xs font-semibold text-[#15803D] hover:bg-[#16A34A]/10 disabled:opacity-60 dark:bg-[#14171D] dark:text-[#4ADE80]"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Unban
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void onExecute({
                action: 'ban',
                reason: banReasonDraft.trim() || 'Violated SafeChat rules',
              })
            }
            className="inline-flex min-h-[30px] items-center gap-1 rounded-lg bg-[#DC2626] px-2.5 text-xs font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-60"
          >
            <Ban className="h-3.5 w-3.5" />
            Ban
          </button>
        </div>
      </div>

      {creditOpen && (
        <form
          onSubmit={(e) => void submitCredit(e)}
          className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-[#0084FF]/15 pt-2.5"
        >
          <input
            type="number"
            min={1}
            max={500}
            step="0.01"
            value={creditAmount}
            onChange={(e) => setCreditAmount(e.target.value)}
            placeholder="USD ($1–$500)"
            required
            className="min-h-[32px] w-28 rounded-lg border border-[#E4E6EB] bg-white px-2.5 font-mono text-xs tabular-nums dark:border-[#2A2E35] dark:bg-[#14171D] dark:text-white"
          />
          <input
            type="text"
            value={creditReason}
            onChange={(e) => setCreditReason(e.target.value)}
            maxLength={160}
            placeholder="Required reason (e.g., promo credit, service apology)"
            required
            className="min-h-[32px] min-w-[220px] flex-1 rounded-lg border border-[#E4E6EB] bg-white px-2.5 text-xs dark:border-[#2A2E35] dark:bg-[#14171D] dark:text-white"
          />
          <button
            type="submit"
            disabled={busy || !creditReason.trim()}
            className="min-h-[32px] rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            Apply credit
          </button>
        </form>
      )}
    </div>
  );
}
