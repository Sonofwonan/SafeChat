import { ArrowLeft, ArrowRight, Check, MessageCircle, Receipt, Wallet } from 'lucide-react';
import type {
  BillingDurationMonths,
  GeoLocationInfo,
  PlanId,
  PublicAppConfig,
} from '../../../shared/types';
import {
  BILLING_DURATIONS,
  formatLocalPrice,
  getPlanTermQuote,
} from '../../../shared/types';

interface SubscriptionPageProps {
  config: PublicAppConfig;
  geo: GeoLocationInfo;
  currentPlanId: PlanId;
  selectedPlan: PlanId;
  durationMonths: BillingDurationMonths;
  creditBalanceUsd: number;
  redeemingCredit: boolean;
  hasStatusNotice: boolean;
  pendingCount: number;
  reason?: string;
  errorMsg: string | null;
  onSelectPlan: (planId: PlanId) => void;
  onSelectDuration: (months: BillingDurationMonths) => void;
  onRedeemCredit: () => void;
  onContinueToPay: () => void;
  onOpenStatus: () => void;
  onOpenSupport?: () => void;
  onClose: () => void;
}

export function SubscriptionPage({
  config,
  geo,
  currentPlanId,
  selectedPlan,
  durationMonths,
  creditBalanceUsd,
  redeemingCredit,
  hasStatusNotice,
  pendingCount,
  reason,
  errorMsg,
  onSelectPlan,
  onSelectDuration,
  onRedeemCredit,
  onContinueToPay,
  onOpenStatus,
  onOpenSupport,
  onClose,
}: SubscriptionPageProps) {
  const activePlanObj =
    config.plans.find((p) => p.id === selectedPlan) ??
    config.plans[1] ??
    config.plans[0];
  const selectedQuote = getPlanTermQuote(activePlanObj, durationMonths);
  const canContinue = selectedPlan !== 'free' && selectedPlan !== currentPlanId;
  const canRedeemFull =
    canContinue && creditBalanceUsd > 0 && creditBalanceUsd >= selectedQuote.total;

  return (
    <div className="flex min-h-dvh flex-col">
      {/* Calm full-width page header */}
      <header className="sc-surface-header sc-border sticky top-0 z-20 border-b backdrop-blur-sm">
        <div className="mx-auto flex h-14 w-full max-w-4xl items-center justify-between gap-4 px-4 sm:h-16 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[38px] items-center gap-2 whitespace-nowrap rounded-xl px-2.5 text-sm font-medium text-[#475569] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E2430] dark:hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back</span>
          </button>

          <span className="font-display text-sm font-bold text-[#0F172A] sm:text-base dark:text-white">
            Subscription
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenStatus}
              className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] sm:text-sm dark:text-[#94A3B8] dark:hover:bg-[#1E2430] dark:hover:text-white"
            >
              <Receipt className="h-4 w-4" />
              <span className="hidden sm:inline">History</span>
              {hasStatusNotice && (
                <span
                  className={`h-2 w-2 rounded-full ${pendingCount > 0 ? 'bg-[#0084FF]' : 'bg-[#D97706]'}`}
                  aria-label="Active status update"
                />
              )}
            </button>
            {onOpenSupport && (
              <button
                type="button"
                onClick={onOpenSupport}
                className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-xs font-semibold text-[#0084FF] transition-colors hover:bg-[#0084FF]/10 sm:text-sm"
              >
                <MessageCircle className="h-4 w-4" />
                <span className="hidden sm:inline">Help</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-4 py-8 sm:px-6 sm:py-12">
        <div className="max-w-xl">
          <p className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
            Step 1 of 2 · Choose your plan
          </p>
          <h1 className="mt-2 text-balance font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl dark:text-white">
            Pick a simple plan.
          </h1>
          <p className="mt-2 text-sm text-[#475569] dark:text-[#94A3B8]">
            {reason || 'No bank card required. Switch or renew anytime.'}
          </p>
        </div>

        {/* Account credit callout */}
        {creditBalanceUsd > 0 && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#16A34A]/30 bg-[#F0FDF4] px-4 py-3.5 dark:border-[#16A34A]/35 dark:bg-[#0D2115]">
            <div className="flex items-center gap-2.5 text-sm font-medium text-[#15803D] dark:text-[#86EFAC]">
              <Wallet className="h-4.5 w-4.5 shrink-0" />
              <span>
                Available credit:{' '}
                <strong className="font-mono tabular-nums">${creditBalanceUsd.toFixed(2)} USD</strong>
              </span>
            </div>
            {canRedeemFull && (
              <button
                type="button"
                disabled={redeemingCredit}
                onClick={onRedeemCredit}
                className="min-h-[38px] whitespace-nowrap rounded-xl bg-[#16A34A] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#15803D] disabled:opacity-50"
              >
                {redeemingCredit
                  ? 'Unlocking...'
                  : `Use $${selectedQuote.total.toFixed(2)} credit now`}
              </button>
            )}
          </div>
        )}

        {/* Billing cycle selector */}
        <section className="mt-8">
          <p className="text-xs font-semibold text-[#475569] dark:text-[#94A3B8]">
            How long?
          </p>
          <div className="mt-2.5 inline-flex flex-wrap gap-1 rounded-xl bg-[#E9EDF2] p-1 dark:bg-[#1B2029]">
            {BILLING_DURATIONS.map((months) => {
              const active = durationMonths === months;
              const quote = getPlanTermQuote(
                config.plans.find((p) => p.id === (selectedPlan === 'free' ? 'pro' : selectedPlan)) ??
                  config.plans[1] ??
                  config.plans[0],
                months
              );
              return (
                <button
                  key={months}
                  type="button"
                  onClick={() => onSelectDuration(months)}
                  className={`flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg px-4 text-sm font-semibold transition-colors ${
                    active
                      ? 'bg-white text-[#0F172A] shadow-xs dark:bg-[#2A313E] dark:text-white'
                      : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white'
                  }`}
                >
                  <span>{months} months</span>
                  {quote.discountPercent > 0 && (
                    <span className="font-mono text-xs font-semibold tabular-nums text-[#16A34A]">
                      -{quote.discountPercent}%
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* Clean side-by-side plan cards */}
        <section className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-3">
          {config.plans.map((plan) => {
            const isCurrent = plan.id === currentPlanId;
            const selectable = plan.id !== 'free' && plan.id !== currentPlanId;
            const isSelected = selectable && plan.id === selectedPlan;
            const quote = getPlanTermQuote(plan, durationMonths);
            const highlights = [
              plan.dailyMessageLimit === 0
                ? 'Unlimited messages'
                : `${plan.dailyMessageLimit} messages / day`,
              plan.allowImages ? 'Photos & media' : 'Text messaging',
              plan.allowVoiceCalls || plan.allowVideoCalls
                ? 'Voice & video calls'
                : 'No voice or video calls',
              plan.allowCustomThemes ? 'Custom themes & wallpapers' : 'Standard wallpaper',
            ];

            return (
              <button
                key={plan.id}
                type="button"
                disabled={!selectable}
                onClick={() => onSelectPlan(plan.id)}
                className={`flex flex-col rounded-2xl border p-5 text-left transition-all ${
                  isSelected
                    ? 'border-[#0084FF] bg-white ring-2 ring-[#0084FF]/20 dark:bg-[#131924]'
                    : 'border-[#E2E6EC] bg-white dark:border-[#242C3A] dark:bg-[#11151E]'
                } ${
                  selectable
                    ? 'cursor-pointer hover:border-[#0084FF]/70'
                    : 'cursor-default opacity-75'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-display text-lg font-bold text-[#0F172A] dark:text-white">
                    {plan.name}
                  </h2>
                  {isCurrent ? (
                    <span className="text-xs font-semibold text-[#16A34A]">Current</span>
                  ) : isSelected ? (
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0084FF] text-white">
                      <Check className="h-3.5 w-3.5" />
                    </span>
                  ) : null}
                </div>

                <div className="mt-4 font-mono tabular-nums">
                  <span className="text-3xl font-bold text-[#0F172A] dark:text-white">
                    {plan.id === 'free'
                      ? formatLocalPrice(0, geo)
                      : formatLocalPrice(quote.total, geo)}
                  </span>
                  <span className="ml-1.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                    {plan.id === 'free' ? 'forever' : `/ ${durationMonths} mo`}
                  </span>
                </div>

                {!isCurrent && plan.id !== 'free' && quote.savings > 0 && (
                  <p className="mt-1 text-xs font-semibold text-[#16A34A]">
                    Save {formatLocalPrice(quote.savings, geo)}
                  </p>
                )}

                <ul className="mt-5 flex-1 space-y-2.5 border-t border-[#E2E6EC] pt-4 text-sm text-[#475569] dark:border-[#242C3A] dark:text-[#94A3B8]">
                  {highlights.map((line) => (
                    <li key={line} className="flex items-center gap-2">
                      <Check className="h-4 w-4 shrink-0 text-[#0084FF]" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </button>
            );
          })}
        </section>

        {errorMsg && (
          <p className="mt-5 text-sm font-medium text-[#DC2626]" role="alert">
            {errorMsg}
          </p>
        )}
      </main>

      {/* Calm sticky footer action bar */}
      <footer className="sc-surface-header sc-border sticky bottom-0 z-20 border-t backdrop-blur-sm">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="min-w-0">
            {canContinue ? (
              <>
                <p className="truncate text-sm font-semibold text-[#0F172A] dark:text-white">
                  {activePlanObj.name} · {durationMonths} months
                </p>
                <p className="font-mono text-xs tabular-nums text-[#64748B] dark:text-[#94A3B8]">
                  Total: {formatLocalPrice(selectedQuote.total, geo)}
                  {geo.currencyCode !== 'USD' ? ` ($${selectedQuote.total} USD)` : ''}
                </p>
              </>
            ) : (
              <p className="text-sm text-[#64748B] dark:text-[#94A3B8]">
                Select a plan to continue
              </p>
            )}
          </div>

          <button
            type="button"
            disabled={!canContinue}
            onClick={onContinueToPay}
            className="sc-accent-bg inline-flex min-h-[46px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-6 text-sm font-semibold transition-colors disabled:opacity-45"
          >
            <span>Continue to payment</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </footer>
    </div>
  );
}
