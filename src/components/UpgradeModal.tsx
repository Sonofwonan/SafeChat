import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  Clock,
  Copy,
  Gift,
  Landmark,
  Receipt,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  Wallet,
  CreditCard,
  X,
  Phone,
  Video,
  Image as ImageIcon,
  MessageCircle,
  Palette,
  ZoomIn,
} from 'lucide-react';
import type {
  BillingDurationMonths,
  GeoLocationInfo,
  GiftCardBrand,
  PaymentMethodConfig,
  PaymentMethodType,
  PlanId,
  PublicAppConfig,
} from '../../shared/types';
import {
  BILLING_DURATIONS,
  GIFT_CARD_BRAND_OPTIONS,
  MIN_SUBSCRIPTION_TOTAL,
  filterPaymentMethodsForRegion,
  formatLocalPrice,
  getPlanTermQuote,
} from '../../shared/types';
import { compressProofImageFile } from '../lib/ws';
import { CardScanner } from './CardScanner';
import { GIFT_CARD_SAMPLE_IMAGES } from './giftCardAssets';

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

  // Scannable Gift Card state (Apple, Razer Gold, Steam)
  const [giftCardBrand, setGiftCardBrand] = useState<GiftCardBrand | ''>('');
  const [cardFrontImage, setCardFrontImage] = useState('');
  const [cardBackImage, setCardBackImage] = useState('');
  const [receiptImage, setReceiptImage] = useState('');
  const [giftCardPolicyAccepted, setGiftCardPolicyAccepted] = useState(false);
  const [scannerSlot, setScannerSlot] = useState<'front' | 'back' | 'receipt' | null>(null);
  const [previewSample, setPreviewSample] = useState<{ src: string; label: string } | null>(null);
  const [uploadingSlot, setUploadingSlot] = useState<'front' | 'back' | 'receipt' | null>(null);

  const frontInputRef = useRef<HTMLInputElement | null>(null);
  const backInputRef = useRef<HTMLInputElement | null>(null);
  const receiptInputRef = useRef<HTMLInputElement | null>(null);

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
  const isGiftCard = activeMethod?.type === 'gift_card';
  const selectedBrandOption = giftCardBrand
    ? GIFT_CARD_BRAND_OPTIONS.find((b) => b.id === giftCardBrand) ?? null
    : null;
  const selectedBrandSamples = giftCardBrand ? GIFT_CARD_SAMPLE_IMAGES[giftCardBrand] : null;

  function copyInstructions() {
    if (!activeMethod?.instructions) return;
    navigator.clipboard?.writeText(activeMethod.instructions).catch(() => {});
    setCopiedAddr(true);
    setTimeout(() => setCopiedAddr(false), 1800);
  }

  function setSlotImage(slot: 'front' | 'back' | 'receipt', dataUrl: string) {
    if (slot === 'front') setCardFrontImage(dataUrl);
    else if (slot === 'back') setCardBackImage(dataUrl);
    else setReceiptImage(dataUrl);
    setErrorMsg(null);
  }

  async function handleSlotFileSelect(
    slot: 'front' | 'back' | 'receipt',
    e: ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingSlot(slot);
    setErrorMsg(null);
    try {
      const compressed = await compressProofImageFile(file, 380);
      setSlotImage(slot, compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load that photo.');
    } finally {
      setUploadingSlot(null);
    }
  }

  async function handleSubmit() {
    if (!activeMethod) {
      setErrorMsg('No payment methods are available right now.');
      return;
    }
    if (activeMethod.type === 'gift_card') {
      if (!giftCardBrand) {
        setErrorMsg('Please choose Apple, Razer Gold, or Steam Gift Card first.');
        return;
      }
      if (!cardFrontImage) {
        setErrorMsg('Please scan or upload the front of your gift card.');
        return;
      }
      if (!cardBackImage) {
        setErrorMsg('Please scan or upload the back of your gift card showing the code.');
        return;
      }
      if (!receiptImage) {
        setErrorMsg('Please scan or upload the purchase receipt (purchased within the last 12 hours).');
        return;
      }
      if (!giftCardPolicyAccepted) {
        setErrorMsg('Please confirm the card is brand new, unused, and purchased within the last 12 hours.');
        return;
      }
    } else if (activeMethod.requiresProofCode && !proofCode.trim()) {
      setErrorMsg(`Please enter your ${activeMethod.proofLabel}.`);
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setSubmittedMsg(null);
    try {
      const payload: Record<string, unknown> = {
        userId,
        userName: userName || 'Guest',
        roomId,
        requestedPlan: selectedPlan,
        durationMonths,
        paymentMethodId: activeMethod.id,
        note: note.trim(),
      };
      if (activeMethod.type === 'gift_card') {
        payload.giftCardBrand = giftCardBrand;
        payload.cardFrontImage = cardFrontImage;
        payload.cardBackImage = cardBackImage;
        payload.receiptImage = receiptImage;
        payload.giftCardPolicyAccepted = giftCardPolicyAccepted;
      } else {
        payload.proofCode = proofCode.trim();
      }

      const res = await fetch('/api/upgrades/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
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
      const brandLabel = selectedBrandOption ? `${selectedBrandOption.label} ` : '';
      setSubmittedMsg(
        `Request sent via ${brandLabel}${activeMethod.label} for ${planLabel} (${confirmedMonths} months, ${localConfirmed}${
          isUsd ? '' : ` / $${confirmedTotalUsd} USD`
        }). Once verified, your chat unlocks right away.`
      );
      setProofCode('');
      setCardFrontImage('');
      setCardBackImage('');
      setReceiptImage('');
      setGiftCardPolicyAccepted(false);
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

                {activeMethod && activeMethod.type === 'gift_card' ? (
                  <div className="mt-4 space-y-5 rounded-xl border border-[#E4E6EB] bg-[#F8F9FB] p-4 sm:p-5 dark:border-[#2A2E35] dark:bg-[#191C23]">
                    {/* Policy notice — always visible before selecting / uploading */}
                    <div className="rounded-xl border border-[#F59E0B]/40 bg-[#FFFBEB] p-3.5 text-xs text-[#92400E] dark:border-[#F59E0B]/30 dark:bg-[#2A2010] dark:text-[#FDE68A]">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
                        <div className="space-y-1">
                          <p className="font-semibold text-[#78350F] dark:text-[#FEF3C7]">
                            Important gift card rules
                          </p>
                          <ul className="list-disc space-y-0.5 pl-4 text-[11px] leading-relaxed">
                            <li>
                              <strong>No partially used cards accepted.</strong> The card must be brand new and never used or redeemed by anyone.
                            </li>
                            <li>
                              <strong>Receipt within 12 hours.</strong> Upload a clear receipt showing the purchase took place no more than 12 hours ago.
                            </li>
                          </ul>
                        </div>
                      </div>
                    </div>

                    {/* Step 1: Select card brand */}
                    <div>
                      <p className="text-xs font-semibold text-[#1C1E21] dark:text-white">
                        1. Choose the gift card you are using
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                        We only accept Apple Gift Card, Razer Gold, and Steam Gift Card.
                      </p>
                      <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        {GIFT_CARD_BRAND_OPTIONS.map((brand) => {
                          const selected = giftCardBrand === brand.id;
                          const sample = GIFT_CARD_SAMPLE_IMAGES[brand.id];
                          return (
                            <button
                              key={brand.id}
                              type="button"
                              onClick={() => {
                                setGiftCardBrand(brand.id);
                                setErrorMsg(null);
                              }}
                              className={`group flex flex-col overflow-hidden rounded-xl border text-left transition-all ${
                                selected
                                  ? 'border-[#0084FF] bg-[#0084FF]/8 ring-2 ring-[#0084FF]/20 dark:bg-[#0084FF]/15'
                                  : 'border-[#E4E6EB] bg-white hover:border-[#0084FF]/50 dark:border-[#2A2E35] dark:bg-[#111620]'
                              }`}
                            >
                              <div className="relative aspect-[3/2] w-full overflow-hidden bg-[#EEF1F5] dark:bg-[#0B0E14]">
                                <img
                                  src={sample.front}
                                  alt={`${brand.label} sample`}
                                  className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                                />
                                {selected && (
                                  <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-[#0084FF] text-white shadow-sm">
                                    <Check className="h-3.5 w-3.5" />
                                  </span>
                                )}
                              </div>
                              <div className="px-3 py-2.5">
                                <p className="text-xs font-bold text-[#1C1E21] dark:text-white">
                                  {brand.label}
                                </p>
                                <p className="mt-0.5 text-[10px] leading-snug text-[#65676B] dark:text-[#A0A6AE]">
                                  {brand.tagline}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Step 2 & 3 only unlock cleanly once a card brand is picked */}
                    {selectedBrandOption && selectedBrandSamples ? (
                      <>
                        {/* Step 2: Sample front & back reference */}
                        <div className="rounded-xl border border-[#E4E6EB] bg-white p-3.5 dark:border-[#2A2E35] dark:bg-[#111620]">
                          <p className="text-xs font-semibold text-[#1C1E21] dark:text-white">
                            2. Sample {selectedBrandOption.label} (what to buy &amp; capture)
                          </p>
                          <p className="mt-0.5 text-[11px] leading-relaxed text-[#65676B] dark:text-[#A0A6AE]">
                            {selectedBrandOption.codeHint}
                          </p>
                          <div className="mt-3 grid grid-cols-2 gap-3">
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewSample({
                                  src: selectedBrandSamples.front,
                                  label: `${selectedBrandOption.label} — Sample Front`,
                                })
                              }
                              className="group relative overflow-hidden rounded-lg border border-[#E4E6EB] bg-[#F4F6F9] text-left dark:border-[#2A2E35] dark:bg-[#0B0E14]"
                            >
                              <img
                                src={selectedBrandSamples.front}
                                alt={`${selectedBrandOption.label} sample front`}
                                className="aspect-[3/2] w-full object-cover"
                              />
                              <span className="flex items-center justify-between px-2 py-1.5 text-[10px] font-semibold text-[#1C1E21] dark:text-slate-200">
                                <span>Sample Front</span>
                                <ZoomIn className="h-3 w-3 text-[#65676B] group-hover:text-[#0084FF]" />
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewSample({
                                  src: selectedBrandSamples.back,
                                  label: `${selectedBrandOption.label} — Sample Back`,
                                })
                              }
                              className="group relative overflow-hidden rounded-lg border border-[#E4E6EB] bg-[#F4F6F9] text-left dark:border-[#2A2E35] dark:bg-[#0B0E14]"
                            >
                              <img
                                src={selectedBrandSamples.back}
                                alt={`${selectedBrandOption.label} sample back`}
                                className="aspect-[3/2] w-full object-cover"
                              />
                              <span className="flex items-center justify-between px-2 py-1.5 text-[10px] font-semibold text-[#1C1E21] dark:text-slate-200">
                                <span>Sample Back (scratch strip)</span>
                                <ZoomIn className="h-3 w-3 text-[#65676B] group-hover:text-[#0084FF]" />
                              </span>
                            </button>
                          </div>
                        </div>

                        {/* Step 3: 3 required scan / upload slots */}
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <p className="text-xs font-semibold text-[#1C1E21] dark:text-white">
                              3. Scan or upload card front, back &amp; receipt
                            </p>
                            <span className="inline-flex items-center gap-1 text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                              <Clock className="h-3 w-3 text-[#D97706]" />
                              Receipt must be ≤ 12 hours old
                            </span>
                          </div>

                          <input
                            ref={frontInputRef}
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(e) => handleSlotFileSelect('front', e)}
                            className="hidden"
                          />
                          <input
                            ref={backInputRef}
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(e) => handleSlotFileSelect('back', e)}
                            className="hidden"
                          />
                          <input
                            ref={receiptInputRef}
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(e) => handleSlotFileSelect('receipt', e)}
                            className="hidden"
                          />

                          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                            {(
                              [
                                {
                                  slot: 'front' as const,
                                  title: 'Card Front',
                                  desc: 'Full front inside frame',
                                  image: cardFrontImage,
                                  inputRef: frontInputRef,
                                  clear: () => setCardFrontImage(''),
                                  icon: 'card' as const,
                                },
                                {
                                  slot: 'back' as const,
                                  title: 'Card Back',
                                  desc: 'Scratch strip revealed & sharp',
                                  image: cardBackImage,
                                  inputRef: backInputRef,
                                  clear: () => setCardBackImage(''),
                                  icon: 'card' as const,
                                },
                                {
                                  slot: 'receipt' as const,
                                  title: 'Purchase Receipt',
                                  desc: 'Store, total & date ≤ 12h',
                                  image: receiptImage,
                                  inputRef: receiptInputRef,
                                  clear: () => setReceiptImage(''),
                                  icon: 'receipt' as const,
                                },
                              ]
                            ).map((item) => {
                              const done = Boolean(item.image);
                              const busySlot = uploadingSlot === item.slot;
                              return (
                                <div
                                  key={item.slot}
                                  className={`flex flex-col rounded-xl border p-3 transition-colors ${
                                    done
                                      ? 'border-[#16A34A]/50 bg-[#16A34A]/5 dark:bg-[#16A34A]/10'
                                      : 'border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#111620]'
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <p className="flex items-center gap-1.5 text-xs font-semibold text-[#1C1E21] dark:text-white">
                                        {item.icon === 'receipt' ? (
                                          <Receipt className="h-3.5 w-3.5 shrink-0 text-[#0084FF]" />
                                        ) : (
                                          <CreditCard className="h-3.5 w-3.5 shrink-0 text-[#0084FF]" />
                                        )}
                                        <span className="truncate">{item.title}</span>
                                      </p>
                                      <p className="mt-0.5 text-[10px] text-[#65676B] dark:text-[#A0A6AE]">
                                        {item.desc}
                                      </p>
                                    </div>
                                    {done && (
                                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#16A34A] text-white">
                                        <Check className="h-3 w-3" />
                                      </span>
                                    )}
                                  </div>

                                  {item.image ? (
                                    <div className="mt-2.5 overflow-hidden rounded-lg border border-[#E4E6EB] bg-black/5 dark:border-[#2A2E35]">
                                      <img
                                        src={item.image}
                                        alt={`${item.title} captured`}
                                        className="aspect-[3/2] w-full object-cover"
                                      />
                                    </div>
                                  ) : (
                                    <div className="mt-2.5 flex aspect-[3/2] items-center justify-center rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-[#64748B] dark:border-[#2A3342] dark:bg-[#0B0E14] dark:text-[#94A3B8]">
                                      <span className="flex flex-col items-center gap-1 text-[10px] font-medium">
                                        <Camera className="h-4 w-4 opacity-70" />
                                        <span>Not scanned yet</span>
                                      </span>
                                    </div>
                                  )}

                                  <div className="mt-2.5 flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={busySlot}
                                      onClick={() => setScannerSlot(item.slot)}
                                      className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-lg bg-[#0084FF] px-2 text-[11px] font-semibold text-white transition-colors hover:bg-[#0073E0] disabled:opacity-50"
                                    >
                                      <Camera className="h-3.5 w-3.5 shrink-0" />
                                      <span>{done ? 'Rescan' : 'Scan'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busySlot}
                                      onClick={() => item.inputRef.current?.click()}
                                      className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-lg border border-[#E4E6EB] bg-white px-2 text-[11px] font-semibold text-[#1C1E21] transition-colors hover:bg-[#F0F2F5] disabled:opacity-50 dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-slate-100 dark:hover:bg-[#23272F]"
                                    >
                                      <Upload className="h-3.5 w-3.5 shrink-0" />
                                      <span>{busySlot ? '...' : 'Upload'}</span>
                                    </button>
                                    {done && (
                                      <button
                                        type="button"
                                        onClick={item.clear}
                                        className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg border border-[#E4E6EB] text-[#65676B] hover:border-[#DC2626]/40 hover:text-[#DC2626] dark:border-[#2A2E35] dark:text-[#A0A6AE]"
                                        title={`Remove ${item.title}`}
                                        aria-label={`Remove ${item.title}`}
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Step 4: Policy confirmation checkbox */}
                        <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#E4E6EB] bg-white p-3 text-xs text-[#1C1E21] dark:border-[#2A2E35] dark:bg-[#111620] dark:text-slate-200">
                          <input
                            type="checkbox"
                            checked={giftCardPolicyAccepted}
                            onChange={(e) => {
                              setGiftCardPolicyAccepted(e.target.checked);
                              setErrorMsg(null);
                            }}
                            className="mt-0.5 h-4 w-4 shrink-0 accent-[#0084FF]"
                          />
                          <span className="leading-relaxed">
                            <ShieldCheck className="mr-1 inline h-3.5 w-3.5 text-[#16A34A]" />
                            I confirm this <strong>{selectedBrandOption.label}</strong> is brand new, has never been used or partially redeemed, and the receipt shows purchase within the last <strong>12 hours</strong>.
                          </span>
                        </label>

                        <div>
                          <label
                            htmlFor="upgrade-note"
                            className="mb-1 block text-xs font-medium text-[#65676B] dark:text-[#A0A6AE]"
                          >
                            Optional note (e.g. card face value or store name)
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
                      </>
                    ) : (
                      <p className="rounded-xl border border-dashed border-[#CBD5E1] bg-white/70 px-4 py-5 text-center text-xs text-[#64748B] dark:border-[#2A3342] dark:bg-[#111620]/60 dark:text-[#94A3B8]">
                        Select Apple, Razer Gold, or Steam above to view sample photos and open the camera scanner.
                      </p>
                    )}
                  </div>
                ) : activeMethod ? (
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
                          activeMethod.type === 'crypto'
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
                ) : null}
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
                  disabled={
                    submitting ||
                    !activeMethod ||
                    selectedPlan === currentPlanId ||
                    selectedPlan === 'free' ||
                    (isGiftCard &&
                      (!giftCardBrand ||
                        !cardFrontImage ||
                        !cardBackImage ||
                        !receiptImage ||
                        !giftCardPolicyAccepted))
                  }
                  onClick={handleSubmit}
                  className="min-h-[40px] rounded-xl bg-[#0084FF] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#0073E0] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting
                    ? 'Submitting...'
                    : `Submit ${selectedPlan === 'business' ? 'Plus' : 'Standard'} (${formatLocalPrice(
                        selectedQuote.total,
                        geo
                      )})`}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Camera Alignment Scanner Modal */}
      {scannerSlot && selectedBrandOption && selectedBrandSamples && (
        <CardScanner
          open={Boolean(scannerSlot)}
          title={
            scannerSlot === 'front'
              ? `Scan ${selectedBrandOption.label} — Front`
              : scannerSlot === 'back'
              ? `Scan ${selectedBrandOption.label} — Back`
              : 'Scan Purchase Receipt'
          }
          instruction={
            scannerSlot === 'front'
              ? selectedBrandOption.frontHint
              : scannerSlot === 'back'
              ? selectedBrandOption.backHint
              : 'Include store name, card item, total, and purchase date/time within the last 12 hours.'
          }
          guideMode={scannerSlot === 'receipt' ? 'receipt' : 'card'}
          sampleImage={
            scannerSlot === 'front'
              ? selectedBrandSamples.front
              : scannerSlot === 'back'
              ? selectedBrandSamples.back
              : undefined
          }
          sampleLabel={
            scannerSlot === 'front'
              ? 'Sample Front'
              : scannerSlot === 'back'
              ? 'Sample Back'
              : undefined
          }
          onCapture={(dataUrl) => setSlotImage(scannerSlot, dataUrl)}
          onClose={() => setScannerSlot(null)}
        />
      )}

      {/* Sample card zoom preview */}
      {previewSample && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={previewSample.label}
          onClick={() => setPreviewSample(null)}
        >
          <div
            className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-white/15 bg-[#111620] p-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <p className="text-xs font-semibold text-white">{previewSample.label}</p>
              <button
                type="button"
                onClick={() => setPreviewSample(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
                aria-label="Close sample preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={previewSample.src}
              alt={previewSample.label}
              className="max-h-[70vh] w-full rounded-xl object-contain bg-[#F4F6F9]"
            />
          </div>
        </div>
      )}
    </div>
  );
}
