import { useState } from 'react';
import type { ChangeEvent } from 'react';
import { ArrowLeft, Clock, MessageCircle, Receipt, RefreshCw } from 'lucide-react';
import type { GiftCardBrand, UserUpgradeHistoryItem } from '../../../shared/types';
import { GIFT_CARD_BRAND_OPTIONS } from '../../../shared/types';
import { compressProofImageFile } from '../../lib/ws';
import { formatRemainingWindow } from './billingUtils';

interface PaymentStatusPageProps {
  sessionToken: string;
  historyItems: UserUpgradeHistoryItem[];
  historyLoading: boolean;
  submittedMsg: string | null;
  errorMsg: string | null;
  onSetError: (msg: string | null) => void;
  onSetSubmittedMsg: (msg: string | null) => void;
  onHistoryUpdated: (items: UserUpgradeHistoryItem[]) => void;
  onRefresh: () => void;
  onGoToPlans: () => void;
  onRetryPay: () => void;
  onOpenSupport?: () => void;
  onClose: () => void;
}

export function PaymentStatusPage({
  sessionToken,
  historyItems,
  historyLoading,
  submittedMsg,
  errorMsg,
  onSetError,
  onSetSubmittedMsg,
  onHistoryUpdated,
  onRefresh,
  onGoToPlans,
  onRetryPay,
  onOpenSupport,
  onClose,
}: PaymentStatusPageProps) {
  const [resubmitTarget, setResubmitTarget] = useState<{
    requestId: string;
    cards: Array<{
      id: string;
      brand: GiftCardBrand;
      valueUsd: string;
      cardFrontImage: string;
      cardBackImage: string;
      receiptImage: string;
      reviewerNote?: string;
    }>;
  } | null>(null);
  const [resubmitBusy, setResubmitBusy] = useState(false);

  async function handleResubmitFile(
    cardIdx: number,
    slot: 'cardFrontImage' | 'cardBackImage' | 'receiptImage',
    e: ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    onSetError(null);
    try {
      const compressed = await compressProofImageFile(file, 360);
      setResubmitTarget((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          cards: prev.cards.map((c, i) => (i === cardIdx ? { ...c, [slot]: compressed } : c)),
        };
      });
    } catch (err) {
      onSetError(err instanceof Error ? err.message : 'Could not load replacement photo.');
    }
  }

  async function handleResubmitSubmit() {
    if (!resubmitTarget || !sessionToken) return;
    for (let i = 0; i < resubmitTarget.cards.length; i += 1) {
      const c = resubmitTarget.cards[i];
      const val = Number(c.valueUsd);
      if (!Number.isFinite(val) || val < 5 || val > 5000) {
        onSetError(`Replacement card #${i + 1}: enter a valid value ($5–$5,000).`);
        return;
      }
      if (!c.cardFrontImage || !c.cardBackImage || !c.receiptImage) {
        onSetError(`Replacement card #${i + 1}: add Front, Back, and Receipt photos.`);
        return;
      }
    }
    setResubmitBusy(true);
    onSetError(null);
    try {
      const res = await fetch(
        `/api/upgrades/${encodeURIComponent(resubmitTarget.requestId)}/resubmit`,
        {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'SafeChat',
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify({
            cards: resubmitTarget.cards.map((c) => ({
              id: c.id,
              brand: c.brand,
              valueUsd: Number(c.valueUsd),
              cardFrontImage: c.cardFrontImage,
              cardBackImage: c.cardBackImage,
              receiptImage: c.receiptImage,
            })),
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not resubmit replacement cards.');
      }
      if (Array.isArray(data.requests)) {
        onHistoryUpdated(data.requests as UserUpgradeHistoryItem[]);
      }
      setResubmitTarget(null);
      onSetSubmittedMsg('Replacement card sent for review.');
    } catch (err) {
      onSetError(err instanceof Error ? err.message : 'Could not resubmit replacement cards.');
    } finally {
      setResubmitBusy(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sc-surface-header sc-border sticky top-0 z-20 border-b backdrop-blur-sm">
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-between gap-4 px-4 sm:h-16 sm:px-6">
          <button
            type="button"
            onClick={onGoToPlans}
            className="inline-flex min-h-[38px] items-center gap-2 whitespace-nowrap rounded-xl px-2.5 text-sm font-medium text-[#475569] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E2430] dark:hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Plans</span>
          </button>

          <span className="font-display text-sm font-bold text-[#0F172A] sm:text-base dark:text-white">
            Payment history
          </span>

          <div className="flex items-center gap-2">
            {onOpenSupport && (
              <button
                type="button"
                onClick={onOpenSupport}
                className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-xs font-semibold text-[var(--sc-accent)] hover:bg-[var(--sc-accent)]/10 sm:text-sm"
              >
                <MessageCircle className="h-4 w-4" />
                <span className="hidden sm:inline">Help</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] dark:text-white">
              Your payments
            </h1>
            <p className="mt-1 text-sm text-[#475569] dark:text-[#94A3B8]">
              Pending requests update automatically every few seconds.
            </p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={historyLoading}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#E2E6EC] bg-white px-3.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50 dark:border-[#242C3A] dark:bg-[#11151E] dark:text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${historyLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {submittedMsg && (
          <div
            role="status"
            className="mt-5 rounded-2xl border border-[#16A34A]/30 bg-[#F0FDF4] px-4 py-3 text-sm font-medium text-[#15803D] dark:border-[#16A34A]/35 dark:bg-[#0D2115] dark:text-[#86EFAC]"
          >
            {submittedMsg}
          </div>
        )}

        {errorMsg && (
          <p className="mt-4 text-sm font-medium text-[#DC2626]" role="alert">
            {errorMsg}
          </p>
        )}

        <div className="mt-6 space-y-3">
          {historyLoading && historyItems.length === 0 ? (
            <p className="py-12 text-center text-sm text-[#64748B]">Loading payments...</p>
          ) : historyItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#CBD5E1] px-6 py-12 text-center dark:border-[#334155]">
              <Receipt className="mx-auto h-7 w-7 text-[#94A3B8]" />
              <p className="mt-3 text-sm font-medium text-[#0F172A] dark:text-white">
                No payments yet
              </p>
              <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
                Choose a plan to get started.
              </p>
              <button
                type="button"
                onClick={onGoToPlans}
                className="sc-accent-bg mt-4 inline-flex min-h-[40px] items-center rounded-xl px-5 text-sm font-semibold"
              >
                View plans
              </button>
            </div>
          ) : (
            historyItems.map((item) => {
              const planLabel =
                item.requestedPlan === 'business'
                  ? 'Plus'
                  : item.requestedPlan === 'pro'
                  ? 'Standard'
                  : 'Free';
              const statusTone =
                item.status === 'approved'
                  ? 'text-[#15803D] dark:text-[#4ADE80]'
                  : item.status === 'declined'
                  ? 'text-[#DC2626] dark:text-[#F87171]'
                  : 'text-[var(--sc-accent)]';
              const rejectedCards = (item.giftCards ?? []).filter((c) => c.status === 'rejected');
              const isEditingResubmit = resubmitTarget?.requestId === item.id;

              return (
                <div
                  key={item.id}
                  className="sc-surface sc-border rounded-2xl border p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-display text-base font-bold text-[#0F172A] dark:text-white">
                        {planLabel} · {item.durationMonths} months ·{' '}
                        <span className="font-mono tabular-nums">${item.quotedTotalUsd}</span>
                      </p>
                      <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                        {item.paymentMethodLabel}
                        {item.giftCardCount && item.giftCardCount > 1
                          ? ` · ${item.giftCardCount} cards`
                          : ''}
                        {typeof item.declaredTotalUsd === 'number'
                          ? ` ($${item.declaredTotalUsd} declared)`
                          : ''}
                      </p>
                    </div>
                    <span className={`text-xs font-bold capitalize ${statusTone}`}>
                      {item.status}
                    </span>
                  </div>

                  {item.giftCards && item.giftCards.length > 0 && (
                    <div className="mt-3 divide-y divide-[#E2E6EC] border-t border-[#E2E6EC] dark:divide-[#242C3A] dark:border-[#242C3A]">
                      {item.giftCards.map((gc, idx) => {
                        const bLabel =
                          gc.brand === 'razer_gold'
                            ? 'Razer Gold'
                            : gc.brand === 'apple'
                            ? 'Apple'
                            : 'Steam';
                        const cTone =
                          gc.status === 'approved'
                            ? 'text-[#15803D] dark:text-[#4ADE80]'
                            : gc.status === 'rejected'
                            ? 'text-[#DC2626] dark:text-[#F87171]'
                            : 'text-[var(--sc-accent)]';
                        return (
                          <div
                            key={gc.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                          >
                            <span className="text-[#0F172A] dark:text-[#E2E8F0]">
                              Card #{idx + 1} · {bLabel} ·{' '}
                              <span className="font-mono tabular-nums">${gc.valueUsd}</span>
                              {gc.reviewerNote && (
                                <span className="ml-2 text-[#DC2626] dark:text-[#F87171]">
                                  ({gc.reviewerNote})
                                </span>
                              )}
                            </span>
                            <span className={`font-semibold capitalize ${cTone}`}>
                              {gc.status}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {isEditingResubmit && resubmitTarget && (
                    <div className="mt-4 space-y-3 rounded-xl border border-[var(--sc-accent)]/30 bg-[var(--sc-accent)]/5 p-3.5">
                      <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                        Upload replacement card{resubmitTarget.cards.length === 1 ? '' : 's'}
                      </p>
                      {resubmitTarget.cards.map((rc, rIdx) => (
                        <div
                          key={rc.id}
                          className="space-y-2.5 rounded-xl border border-[#E2E6EC] bg-white p-3 dark:border-[#242C3A] dark:bg-[#141923]"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={rc.brand}
                              onChange={(e) =>
                                setResubmitTarget((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        cards: prev.cards.map((c, i) =>
                                          i === rIdx
                                            ? { ...c, brand: e.target.value as GiftCardBrand }
                                            : c
                                        ),
                                      }
                                    : null
                                )
                              }
                              className="min-h-[38px] rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs text-[#0F172A] dark:border-[#334155] dark:bg-[#191C23] dark:text-white"
                            >
                              {GIFT_CARD_BRAND_OPTIONS.map((opt) => (
                                <option key={opt.id} value={opt.id}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                            <input
                              type="number"
                              min={5}
                              max={5000}
                              value={rc.valueUsd}
                              onChange={(e) =>
                                setResubmitTarget((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        cards: prev.cards.map((c, i) =>
                                          i === rIdx ? { ...c, valueUsd: e.target.value } : c
                                        ),
                                      }
                                    : null
                                )
                              }
                              placeholder="Value ($)"
                              className="min-h-[38px] w-28 rounded-xl border border-[#CBD5E1] bg-white px-3 font-mono text-xs text-[#0F172A] dark:border-[#334155] dark:bg-[#191C23] dark:text-white"
                            />
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            {(
                              [
                                { key: 'cardFrontImage', label: 'Front' },
                                { key: 'cardBackImage', label: 'Back' },
                                { key: 'receiptImage', label: 'Receipt' },
                              ] as const
                            ).map((slot) => {
                              const hasImg = Boolean(rc[slot.key]);
                              return (
                                <label
                                  key={slot.key}
                                  className={`flex min-h-[40px] cursor-pointer items-center justify-center rounded-xl border px-2 text-xs font-semibold transition-colors ${
                                    hasImg
                                      ? 'border-[#16A34A] bg-[#16A34A]/10 text-[#15803D] dark:text-[#4ADE80]'
                                      : 'border-dashed border-[#CBD5E1] text-[#64748B] hover:border-[var(--sc-accent)] dark:border-[#334155] dark:text-[#94A3B8]'
                                  }`}
                                >
                                  <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    className="hidden"
                                    onChange={(e) => void handleResubmitFile(rIdx, slot.key, e)}
                                  />
                                  {hasImg ? `${slot.label} ready` : `+ ${slot.label}`}
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setResubmitTarget(null)}
                          className="min-h-[38px] rounded-xl px-3.5 text-xs font-semibold text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={resubmitBusy}
                          onClick={() => void handleResubmitSubmit()}
                          className="sc-accent-bg min-h-[38px] rounded-xl px-4 text-xs font-semibold disabled:opacity-50"
                        >
                          {resubmitBusy ? 'Sending...' : 'Submit replacement'}
                        </button>
                      </div>
                    </div>
                  )}

                  {(item.receiptExpiresAt ||
                    item.planExpiresAt ||
                    item.status === 'declined' ||
                    rejectedCards.length > 0) && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B] dark:text-[#94A3B8]">
                      {item.receiptExpiresAt ? (
                        <span className="inline-flex items-center gap-1 text-[#D97706]">
                          <Clock className="h-3.5 w-3.5" />
                          {formatRemainingWindow(item.receiptExpiresAt)}
                        </span>
                      ) : item.planExpiresAt && item.status === 'approved' ? (
                        <span className="text-[#16A34A]">
                          Active until {new Date(item.planExpiresAt).toLocaleDateString()}
                        </span>
                      ) : (
                        <span />
                      )}

                      <div className="flex items-center gap-3">
                        {rejectedCards.length > 0 && !isEditingResubmit && (
                          <button
                            type="button"
                            onClick={() => {
                              onSetError(null);
                              setResubmitTarget({
                                requestId: item.id,
                                cards: rejectedCards.map((c) => ({
                                  id: c.id,
                                  brand: c.brand,
                                  valueUsd: String(c.valueUsd),
                                  cardFrontImage: '',
                                  cardBackImage: '',
                                  receiptImage: '',
                                  reviewerNote: c.reviewerNote,
                                })),
                              });
                            }}
                            className="font-semibold text-[var(--sc-accent)] hover:underline"
                          >
                            Replace rejected card{rejectedCards.length === 1 ? '' : 's'}
                          </button>
                        )}
                        {item.status === 'declined' && rejectedCards.length === 0 && (
                          <button
                            type="button"
                            onClick={onRetryPay}
                            className="font-semibold text-[var(--sc-accent)] hover:underline"
                          >
                            Try again
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </main>

      <footer className="sc-surface-header sc-border sticky bottom-0 z-20 border-t backdrop-blur-sm">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-end gap-3 px-4 py-3.5 sm:px-6">
          <button
            type="button"
            onClick={onGoToPlans}
            className="min-h-[44px] rounded-xl border border-[#E2E6EC] bg-white px-4 text-sm font-semibold text-[#0F172A] hover:bg-[#F8FAFC] dark:border-[#242C3A] dark:bg-[#11151E] dark:text-white"
          >
            View plans
          </button>
          <button
            type="button"
            onClick={onClose}
            className="sc-accent-bg min-h-[44px] rounded-xl px-6 text-sm font-semibold"
          >
            Done
          </button>
        </div>
      </footer>
    </div>
  );
}
