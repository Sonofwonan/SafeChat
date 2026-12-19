import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Gift,
  Landmark,
  Smartphone,
  Wallet,
  CreditCard,
  X,
  Phone,
  Video,
  Image as ImageIcon,
  MessageCircle,
  Palette,
} from 'lucide-react';
import type {
  BillingDurationMonths,
  GeoLocationInfo,
  PaymentMethodConfig,
  PaymentMethodType,
  PlanId,
  PublicAppConfig,
} from '../../shared/types';
import {
  BILLING_DURATIONS,
  MIN_SUBSCRIPTION_TOTAL,
  filterPaymentMethodsForRegion,
  formatLocalPrice,
  getPlanTermQuote,
} from '../../shared/types';

interface UpgradeModalProps {
  open: boolean;
  config: PublicAppConfig;
  geo: GeoLocationInfo;
  currentPlanId: PlanId;
  suggestedPlanId?: PlanId;
  userId: string;
  userName: string;
  roomId: string;
  reason?: string;
  onClose: () => void;
}

function PaymentIcon({ type }: { type: PaymentMethodType }) {
  switch (type) {
    case 'crypto':
      return <Wallet className="h-4 w-4 shrink-0" />;
    case 'gift_card':
      return <Gift className="h-4 w-4 shrink-0" />;
    case 'bank_transfer':
      return <Landmark className="h-4 w-4 shrink-0" />;
    case 'mobile_money':
      return <Smartphone className="h-4 w-4 shrink-0" />;
    case 'card':
      return <CreditCard className="h-4 w-4 shrink-0" />;
    default:
      return <CreditCard className="h-4 w-4 shrink-0" />;
  }
}

export function UpgradeModal({
  open,
  config,
  geo,
  currentPlanId,
  suggestedPlanId = 'pro',
  userId,
  userName,
  roomId,
  reason,
  onClose,
}: UpgradeModalProps) {
  const enabledMethods: PaymentMethodConfig[] = filterPaymentMethodsForRegion(
    config.paymentMethods ?? [],
    geo.regionGroup
  );
  const isUsd = geo.currencyCode === 'USD';
  const regionNote =
    geo.regionGroup === 'us'
      ? `Gift cards are the available payment option for ${geo.country}.`
      : geo.regionGroup === 'asia' || geo.regionGroup === 'russia'
      ? `Card payment is the active payment option for ${geo.country}.`
      : `Card payments are turned off in ${geo.country}. Choose an option below.`;

  const [selectedPlan, setSelectedPlan] = useState<PlanId>(
    suggestedPlanId === 'free' ? 'pro' : suggestedPlanId
  );
  const [durationMonths, setDurationMonths] = useState<BillingDurationMonths>(3);
  const [selectedMethodId, setSelectedMethodId] = useState<string>(enabledMethods[0]?.id ?? '');
  const [proofCode, setProofCode] = useState('');
  const [note, setNote] = useState('');
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSelectedPlan(suggestedPlanId === 'free' ? 'pro' : suggestedPlanId);
      setErrorMsg(null);
      setSubmittedMsg(null);
    }
  }, [open, suggestedPlanId]);

  useEffect(() => {
    if (enabledMethods.length === 0) {
      if (selectedMethodId !== '') setSelectedMethodId('');
      return;
    }
    if (!enabledMethods.some((m) => m.id === selectedMethodId)) {
      setSelectedMethodId(enabledMethods[0].id);
      setProofCode('');
    }
  }, [enabledMethods, selectedMethodId, geo.regionGroup]);

  if (!open) return null;

  const activeMethod = enabledMethods.find((m) => m.id === selectedMethodId) ?? enabledMethods[0] ?? null;
  const activePlanObj = config.plans.find((p) => p.id === selectedPlan) ?? config.plans[1] ?? config.plans[0];
  const selectedQuote = getPlanTermQuote(activePlanObj, durationMonths);

  function copyInstructions() {
    if (!activeMethod?.instructions) return;
    navigator.clipboard?.writeText(activeMethod.instructions).catch(() => {});
    setCopiedAddr(true);
    setTimeout(() => setCopiedAddr(false), 1800);
  }

  async function handleSubmit() {
    if (!activeMethod) {
      setErrorMsg('No payment methods are available right now.');
      return;
    }
    if (activeMethod.requiresProofCode && !proofCode.trim()) {
      setErrorMsg(`Please enter your ${activeMethod.proofLabel}.`);
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setSubmittedMsg(null);
    try {
      const res = await fetch('/api/upgrades/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          userName: userName || 'Guest',
          roomId,
          requestedPlan: selectedPlan,
          durationMonths,
          paymentMethodId: activeMethod.id,
          proofCode: proofCode.trim(),
          note: note.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Could not submit payment request.');
        return;
      }
      const planLabel = selectedPlan === 'business' ? 'Plus' : 'Standard';
      const confirmedTotalUsd =
        typeof data.request?.quotedTotalUsd === 'number'
          ? data.request.quotedTotalUsd
          : typeof data.quotedTotalUsd === 'number'
          ? data.quotedTotalUsd
          : selectedQuote.total;
      const confirmedMonths =
        typeof data.request?.durationMonths === 'number'
          ? data.request.durationMonths
          : typeof data.durationMonths === 'number'
          ? data.durationMonths
          : durationMonths;
      const localConfirmed = formatLocalPrice(confirmedTotalUsd, geo);
      setSubmittedMsg(
        `Request sent via ${activeMethod.label} for ${planLabel} (${confirmedMonths} months, ${localConfirmed}${
          isUsd ? '' : ` / $${confirmedTotalUsd} USD`
        }). Once verified, your chat unlocks right away.`
      );
      setProofCode('');
      setNote('');
    } catch {
      setErrorMsg('Network error while sending payment request.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upgrade-modal-title"
    >
      <div className="safechat-scroll max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[#E4E6EB] bg-white shadow-xl dark:border-[#2A2E35] dark:bg-[#14171D]">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-[#E4E6EB] bg-white px-6 py-4 dark:border-[#2A2E35] dark:bg-[#14171D]">
          <div>
            <h2
              id="upgrade-modal-title"
              className="font-display text-xl font-bold tracking-tight text-[#1C1E21] dark:text-white"
            >
              {config.settings.upgradeHeadline}
            </h2>
            <p className="mt-1 text-xs text-[#65676B] dark:text-[#A0A6AE]">
              {reason || config.settings.upgradeSubtitle}
            </p>
            <p className="mt-1 text-[11px] font-medium text-[#0084FF]">
              Showing options for {geo.country} · {geo.currencyCode}
              {geo.city ? ` (${geo.city})` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#65676B] transition-colors hover:bg-[#F0F2F5] hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:bg-[#23272F] dark:hover:text-white"
            aria-label="Close upgrade modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-6 p-6">
          {/* Duration selector */}
          <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <p className="text-xs font-semibold text-[#1C1E21] dark:text-white">
                Billing length
              </p>
              <p className="text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                Starts at 3 months with discount applied to every plan. Minimum{' '}
                {formatLocalPrice(MIN_SUBSCRIPTION_TOTAL, geo)}
                {isUsd ? '' : ` ($${MIN_SUBSCRIPTION_TOTAL} USD)`}.
              </p>
            </div>
            <div className="inline-flex rounded-xl bg-[#F0F2F5] p-1 dark:bg-[#1D2129]">
              {BILLING_DURATIONS.map((months) => {
                const active = durationMonths === months;
                const sampleQuote = getPlanTermQuote(
                  config.plans.find((p) => p.id === (selectedPlan === 'free' ? 'pro' : selectedPlan)) ??
                    config.plans[1] ??
                    config.plans[0],
                  months
                );
                return (
                  <button
                    key={months}
                    type="button"
                    onClick={() => setDurationMonths(months)}
                    className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-white text-[#1C1E21] shadow-xs dark:bg-[#2A2F3A] dark:text-white'
                        : 'text-[#65676B] hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:text-white'
                    }`}
                  >
                    <span>{months} mo</span>
                    {sampleQuote.discountPercent > 0 && (
                      <span className="text-[10px] font-bold text-[#16A34A]">
                        {sampleQuote.discountPercent}% off
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Plan cards */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {config.plans.map((plan) => {
              const isCurrent = plan.id === currentPlanId;
              const isSelected = plan.id === selectedPlan;
              const selectable = plan.id !== 'free' && plan.id !== currentPlanId;
              const quote = getPlanTermQuote(plan, durationMonths);

              return (
                <button
                  key={plan.id}
                  type="button"
                  disabled={!selectable}
                  onClick={() => setSelectedPlan(plan.id)}
                  className={`flex flex-col rounded-xl border p-4 text-left transition-colors ${
                    isSelected && selectable
                      ? 'border-[#0084FF] bg-[#0084FF]/5 dark:bg-[#0084FF]/10'
                      : 'border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#191C23]'
                  } ${selectable ? 'cursor-pointer hover:border-[#0084FF]/60' : 'cursor-default opacity-85'}`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-display text-base font-bold text-[#1C1E21] dark:text-white">
                      {plan.name}
                    </span>
                    {isCurrent ? (
                      <span className="text-xs font-medium text-[#16A34A]">Current</span>
                    ) : quote.discountPercent > 0 ? (
                      <span className="text-[11px] font-semibold text-[#16A34A]">
                        Save {formatLocalPrice(quote.savings, geo)}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">{plan.tagline}</p>

                  {plan.id === 'free' ? (
                    <div className="mt-3 flex items-baseline gap-1 font-mono tabular-nums">
                      <span className="text-2xl font-bold text-[#1C1E21] dark:text-white">
                        {formatLocalPrice(0, geo)}
                      </span>
                      <span className="text-xs text-[#65676B] dark:text-[#A0A6AE]">forever</span>
                    </div>
                  ) : (
                    <div className="mt-3">
                      <div className="flex items-baseline gap-2 font-mono tabular-nums">
                        <span className="text-2xl font-bold text-[#1C1E21] dark:text-white">
                          {formatLocalPrice(quote.total, geo)}
                        </span>
                        {quote.regularTotal > quote.total && (
                          <span className="text-xs text-[#65676B] line-through dark:text-[#8E95A0]">
                            {formatLocalPrice(quote.regularTotal, geo)}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                        {formatLocalPrice(quote.monthly, geo)} a month for {durationMonths} months (
                        {quote.discountPercent}% off)
                        {!isUsd && <span className="ml-1 opacity-75">· ${quote.total} USD</span>}
                      </p>
                    </div>
                  )}

                  <ul className="mt-4 space-y-2 text-xs text-[#1C1E21] dark:text-[#D5D9DF]">
                    <li className="flex items-center gap-2">
                      <MessageCircle className="h-3.5 w-3.5 shrink-0 text-[#0084FF]" />
                      <span className="tabular-nums">
                        {plan.dailyMessageLimit === 0
                          ? 'Unlimited messages'
                          : `${plan.dailyMessageLimit} messages a day`}
                      </span>
                    </li>
                    <li
                      className={`flex items-center gap-2 ${
                        plan.allowImages ? '' : 'text-[#65676B] line-through dark:text-[#6B7280]'
                      }`}
                    >
                      <ImageIcon
                        className={`h-3.5 w-3.5 shrink-0 ${plan.allowImages ? 'text-[#0084FF]' : 'opacity-30'}`}
                      />
                      <span>Photos and media</span>
                    </li>
                    <li
                      className={`flex items-center gap-2 ${
                        plan.allowVoiceCalls ? '' : 'text-[#65676B] line-through dark:text-[#6B7280]'
                      }`}
                    >
                      <Phone
                        className={`h-3.5 w-3.5 shrink-0 ${
                          plan.allowVoiceCalls ? 'text-[#0084FF]' : 'opacity-30'
                        }`}
                      />
                      <span>Voice calls</span>
                    </li>
                    <li
                      className={`flex items-center gap-2 ${
                        plan.allowVideoCalls ? '' : 'text-[#65676B] line-through dark:text-[#6B7280]'
                      }`}
                    >
                      <Video
                        className={`h-3.5 w-3.5 shrink-0 ${
                          plan.allowVideoCalls ? 'text-[#0084FF]' : 'opacity-30'
                        }`}
                      />
                      <span>Video calls</span>
                    </li>
                    <li
                      className={`flex items-center gap-2 ${
                        plan.allowCustomThemes ? '' : 'text-[#65676B] line-through dark:text-[#6B7280]'
                      }`}
                    >
                      <Palette
                        className={`h-3.5 w-3.5 shrink-0 ${
                          plan.allowCustomThemes ? 'text-[#0084FF]' : 'opacity-30'
                        }`}
                      />
                      <span>Custom colors</span>
                    </li>
                    {plan.id !== 'free' && config.settings.allowFreeReplyToPaid && (
                      <li className="flex items-center gap-2 font-medium text-[#16A34A]">
                        <Check className="h-3.5 w-3.5 shrink-0" />
                        <span>Partner replies and answers freely</span>
                      </li>
                    )}
                  </ul>
                </button>
              );
            })}
          </div>

          {/* Payment Method Selector */}
          <div className="border-t border-[#E4E6EB] pt-5 dark:border-[#2A2E35]">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                  Choose payment method
                </h3>
                <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#A0A6AE]">{regionNote}</p>
              </div>
              {selectedPlan !== 'free' && (
                <span className="font-mono text-xs font-semibold tabular-nums text-[#0084FF]">
                  Total: {formatLocalPrice(selectedQuote.total, geo)} for {durationMonths} months
                  {!isUsd && ` ($${selectedQuote.total} USD)`}
                </span>
              )}
            </div>

            {enabledMethods.length === 0 ? (
              <p className="mt-3 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                No payment options are turned on right now. Please check back soon.
              </p>
            ) : (
              <>
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                  {enabledMethods.map((method) => {
                    const active = activeMethod?.id === method.id;
                    return (
                      <button
                        key={method.id}
                        type="button"
                        onClick={() => {
                          setSelectedMethodId(method.id);
                          setProofCode('');
                        }}
                        className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                          active
                            ? 'border-[#0084FF] bg-[#0084FF]/10 text-[#0084FF]'
                            : 'border-[#E4E6EB] bg-white text-[#1C1E21] hover:bg-[#F8F9FB] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-[#E5E7EB]'
                        }`}
                      >
                        <PaymentIcon type={method.type} />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold">{method.label}</p>
                          {method.networkOrRegion && (
                            <p className="truncate text-[10px] opacity-75">{method.networkOrRegion}</p>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {activeMethod && (
                  <div className="mt-4 space-y-3 rounded-xl border border-[#E4E6EB] bg-[#F8F9FB] p-4 dark:border-[#2A2E35] dark:bg-[#191C23]">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#1C1E21] dark:text-white">
                          Payment instructions · {activeMethod.label}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap break-all font-mono text-xs text-[#65676B] dark:text-[#D5D9DF]">
                          {activeMethod.instructions || 'Details will appear here once added.'}
                        </p>
                      </div>
                      {activeMethod.instructions && (
                        <button
                          type="button"
                          onClick={copyInstructions}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E4E6EB] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#1C1E21] hover:bg-[#F0F2F5] dark:border-[#2A2E35] dark:bg-[#14171D] dark:text-white"
                        >
                          {copiedAddr ? <Check className="h-3 w-3 text-[#16A34A]" /> : <Copy className="h-3 w-3" />}
                          <span>{copiedAddr ? 'Copied' : 'Copy'}</span>
                        </button>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="upgrade-proof"
                        className="mb-1 block text-xs font-medium text-[#1C1E21] dark:text-[#E5E7EB]"
                      >
                        {activeMethod.proofLabel}
                        {activeMethod.requiresProofCode ? ' *' : ' (optional)'}
                      </label>
                      <input
                        id="upgrade-proof"
                        type="text"
                        value={proofCode}
                        onChange={(e) => setProofCode(e.target.value)}
                        maxLength={200}
                        placeholder={
                          activeMethod.type === 'gift_card'
                            ? 'Enter gift card code'
                            : activeMethod.type === 'crypto'
                            ? 'Paste transaction hash'
                            : activeMethod.type === 'card'
                            ? 'Enter card payment reference / receipt ID'
                            : 'Enter payment reference'
                        }
                        className="min-h-[42px] w-full rounded-lg border border-[#E4E6EB] bg-white px-3.5 font-mono text-xs text-[#1C1E21] outline-none focus:border-[#0084FF] dark:border-[#2A2E35] dark:bg-[#111318] dark:text-white"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="upgrade-note"
                        className="mb-1 block text-xs font-medium text-[#65676B] dark:text-[#A0A6AE]"
                      >
                        Optional note
                      </label>
                      <input
                        id="upgrade-note"
                        type="text"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        maxLength={240}
                        placeholder={roomId ? `Chat ${roomId} upgrade` : 'Any extra details'}
                        className="min-h-[40px] w-full rounded-lg border border-[#E4E6EB] bg-white px-3.5 text-xs text-[#1C1E21] outline-none focus:border-[#0084FF] dark:border-[#2A2E35] dark:bg-[#111318] dark:text-white"
                      />
                    </div>
                  </div>
                )}
              </>
            )}

            {errorMsg && (
              <p className="mt-3 text-sm text-[#DC2626]" role="alert">
                {errorMsg}
              </p>
            )}
            {submittedMsg && (
              <p className="mt-3 text-sm text-[#16A34A]" role="status">
                {submittedMsg}
              </p>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[#65676B] dark:text-[#A0A6AE]">
                Payment proofs are checked privately before your plan turns on.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[40px] rounded-xl px-4 py-2 text-sm font-medium text-[#65676B] transition-colors hover:bg-[#F0F2F5] hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:bg-[#23272F] dark:hover:text-white"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={submitting || !activeMethod || selectedPlan === currentPlanId || selectedPlan === 'free'}
                  onClick={handleSubmit}
                  className="min-h-[40px] rounded-xl bg-[#0084FF] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#0073E0] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting
                    ? 'Submitting...'
                    : `Pay ${formatLocalPrice(selectedQuote.total, geo)} for ${
                        selectedPlan === 'business' ? 'Plus' : 'Standard'
                      }`}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
