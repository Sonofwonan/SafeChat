import { useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  MapPin,
  MessageCircle,
  Trash2,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import type {
  BillingDurationMonths,
  CryptoRatesResponse,
  GeoLocationInfo,
  GiftCardBrand,
  PaymentMethodConfig,
  PlanId,
  PublicAppConfig,
  SubscriptionPlan,
} from '../../../shared/types';
import {
  DEFAULT_CRYPTO_EXCHANGE_GUIDES,
  GIFT_CARD_BRAND_OPTIONS,
  GIFT_CARD_VALUE_PRESETS,
  MAX_GIFT_CARDS_PER_REQUEST,
  computeGiftCardBatchSummary,
  filterCryptoExchangesForGeo,
  formatLocalPrice,
  getPopularGiftCardCopy,
} from '../../../shared/types';
import { compressProofImageFile } from '../../lib/ws';
import { CardScanner } from '../CardScanner';
import { GIFT_CARD_SAMPLE_IMAGES } from '../giftCardAssets';
import type { DraftGiftCard } from './billingUtils';
import {
  PaymentIcon,
  detectCryptoSymbol,
  extractCryptoAddress,
  formatCryptoAmount,
  getPaymentMethodSubtitle,
} from './billingUtils';

type PaySubStep = 'method' | 'details' | 'review';

const SUB_STEPS: Array<{ id: PaySubStep; label: string }> = [
  { id: 'method', label: '1. Method' },
  { id: 'details', label: '2. Pay' },
  { id: 'review', label: '3. Confirm' },
];

interface PaymentPageProps {
  config: PublicAppConfig;
  geo: GeoLocationInfo;
  activePlanObj: SubscriptionPlan;
  selectedPlan: PlanId;
  durationMonths: BillingDurationMonths;
  totalUsd: number;
  enabledMethods: PaymentMethodConfig[];
  selectedMethodId: string;
  recommendedCryptoSymbol: string;
  cryptoRates: CryptoRatesResponse | null;
  cryptoQrDataUrl: string;
  giftCardDrafts: DraftGiftCard[];
  giftCardPolicyAccepted: boolean;
  proofCode: string;
  exactAmountConfirmed: boolean;
  note: string;
  submitting: boolean;
  errorMsg: string | null;
  onSelectMethod: (id: string) => void;
  onUpdateCardDraft: (cardIndex: number, patch: Partial<DraftGiftCard>) => void;
  onAddGiftCardRow: () => void;
  onRemoveGiftCardRow: (cardIndex: number) => void;
  onToggleGiftCardPolicy: (checked: boolean) => void;
  onChangeProofCode: (value: string) => void;
  onToggleExactConfirmed: (checked: boolean) => void;
  onChangeNote: (value: string) => void;
  onSetError: (msg: string | null) => void;
  onSubmit: () => void;
  onBackToPlans: () => void;
  onOpenSupport?: () => void;
}

export function PaymentPage({
  config,
  geo,
  activePlanObj,
  durationMonths,
  totalUsd,
  enabledMethods,
  selectedMethodId,
  recommendedCryptoSymbol,
  cryptoRates,
  cryptoQrDataUrl,
  giftCardDrafts,
  giftCardPolicyAccepted,
  proofCode,
  exactAmountConfirmed,
  note,
  submitting,
  errorMsg,
  onSelectMethod,
  onUpdateCardDraft,
  onAddGiftCardRow,
  onRemoveGiftCardRow,
  onToggleGiftCardPolicy,
  onChangeProofCode,
  onToggleExactConfirmed,
  onChangeNote,
  onSetError,
  onSubmit,
  onBackToPlans,
  onOpenSupport,
}: PaymentPageProps) {
  const [subStep, setSubStep] = useState<PaySubStep>('method');
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [copiedAmount, setCopiedAmount] = useState(false);
  const [showCryptoHelp, setShowCryptoHelp] = useState(false);
  const [showSampleDrawer, setShowSampleDrawer] = useState(false);
  const [showNoteField, setShowNoteField] = useState(Boolean(note));
  const [uploadingTarget, setUploadingTarget] = useState<{
    cardIndex: number;
    slot: 'front' | 'back' | 'receipt';
  } | null>(null);
  const [scannerTarget, setScannerTarget] = useState<{
    cardIndex: number;
    slot: 'front' | 'back' | 'receipt';
  } | null>(null);
  const [previewSample, setPreviewSample] = useState<{ src: string; label: string } | null>(null);
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const isUsd = geo.currencyCode === 'USD';
  const activeMethod =
    enabledMethods.find((m) => m.id === selectedMethodId) ?? enabledMethods[0] ?? null;
  const isGiftCard = activeMethod?.type === 'gift_card';
  const isCrypto = activeMethod?.type === 'crypto';
  const giftCardCopy = getPopularGiftCardCopy(geo);

  const cryptoSymbol = useMemo(
    () => detectCryptoSymbol(activeMethod, recommendedCryptoSymbol),
    [activeMethod, recommendedCryptoSymbol]
  );
  const cryptoAddress = useMemo(
    () => (isCrypto && activeMethod ? extractCryptoAddress(activeMethod.instructions) : ''),
    [isCrypto, activeMethod]
  );
  const cryptoEstimate = useMemo(() => {
    if (!isCrypto || !cryptoSymbol || !cryptoRates?.rates) return '';
    const rate = cryptoRates.rates[cryptoSymbol];
    return rate ? formatCryptoAmount(totalUsd, cryptoSymbol, rate) : '';
  }, [isCrypto, cryptoSymbol, cryptoRates, totalUsd]);
  const exchangeGuides = useMemo(() => {
    const source =
      Array.isArray(config.cryptoExchangeGuides) && config.cryptoExchangeGuides.length > 0
        ? config.cryptoExchangeGuides
        : DEFAULT_CRYPTO_EXCHANGE_GUIDES;
    return filterCryptoExchangesForGeo(source, geo.regionGroup, geo.countryCode);
  }, [config.cryptoExchangeGuides, geo.regionGroup, geo.countryCode]);

  const atmLocationLabel = geo.city ? `${geo.city}, ${geo.country}` : geo.country;
  const googleMapsAtmUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `crypto ATM near ${atmLocationLabel}`
  )}`;

  const batchSummary = computeGiftCardBatchSummary(
    giftCardDrafts.map((c) => ({ valueUsd: Number(c.valueUsd) })),
    totalUsd
  );
  const primaryBrand = giftCardDrafts[0]?.brand || '';
  const selectedBrandOption = primaryBrand
    ? GIFT_CARD_BRAND_OPTIONS.find((b) => b.id === primaryBrand) ?? null
    : null;
  const selectedBrandSamples = primaryBrand ? GIFT_CARD_SAMPLE_IMAGES[primaryBrand] : null;

  function setCardSlotImage(
    cardIndex: number,
    slot: 'front' | 'back' | 'receipt',
    dataUrl: string
  ) {
    if (slot === 'front') onUpdateCardDraft(cardIndex, { cardFrontImage: dataUrl });
    else if (slot === 'back') onUpdateCardDraft(cardIndex, { cardBackImage: dataUrl });
    else onUpdateCardDraft(cardIndex, { receiptImage: dataUrl });
  }

  async function handleCardSlotFileSelect(
    cardIndex: number,
    slot: 'front' | 'back' | 'receipt',
    e: ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingTarget({ cardIndex, slot });
    onSetError(null);
    try {
      const compressed = await compressProofImageFile(file, 360);
      setCardSlotImage(cardIndex, slot, compressed);
    } catch (err) {
      onSetError(err instanceof Error ? err.message : 'Could not load photo.');
    } finally {
      setUploadingTarget(null);
    }
  }

  function copyAddress() {
    const value = isCrypto && cryptoAddress ? cryptoAddress : activeMethod?.instructions || '';
    if (!value) return;
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedAddr(true);
    setTimeout(() => setCopiedAddr(false), 1600);
  }

  function copyAmount() {
    if (!cryptoEstimate) return;
    navigator.clipboard?.writeText(cryptoEstimate).catch(() => {});
    setCopiedAmount(true);
    setTimeout(() => setCopiedAmount(false), 1600);
  }

  function validateDetails(): boolean {
    if (!activeMethod) {
      onSetError('Choose a payment method first.');
      return false;
    }
    if (isGiftCard) {
      for (let i = 0; i < giftCardDrafts.length; i += 1) {
        const c = giftCardDrafts[i];
        const prefix = giftCardDrafts.length > 1 ? `Card #${i + 1}: ` : '';
        if (!c.brand) {
          onSetError(`${prefix}Select Apple, Razer Gold, or Steam.`);
          return false;
        }
        const val = Number(c.valueUsd);
        if (!Number.isFinite(val) || val < 5 || val > 5000) {
          onSetError(`${prefix}Enter a card value between $5 and $5,000.`);
          return false;
        }
        if (!c.cardFrontImage || !c.cardBackImage || !c.receiptImage) {
          onSetError(`${prefix}Add all 3 photos (Front, Back, Receipt).`);
          return false;
        }
      }
      if (!batchSummary.meetsTotal) {
        onSetError(
          `Cards total $${batchSummary.totalDeclaredUsd} — add $${batchSummary.remainingUsd} more.`
        );
        return false;
      }
      if (!giftCardPolicyAccepted) {
        onSetError('Please confirm the card checkbox.');
        return false;
      }
      return true;
    }
    if (activeMethod.requiresProofCode && !proofCode.trim()) {
      onSetError(`Enter your ${activeMethod.proofLabel || 'transaction ID'}.`);
      return false;
    }
    if (!exactAmountConfirmed) {
      onSetError('Please confirm you sent the exact amount.');
      return false;
    }
    return true;
  }

  function handleBack() {
    onSetError(null);
    if (subStep === 'review') setSubStep('details');
    else if (subStep === 'details') setSubStep('method');
    else onBackToPlans();
  }

  function handleNext() {
    onSetError(null);
    if (subStep === 'method') {
      if (!activeMethod) {
        onSetError('Select a payment method.');
        return;
      }
      setSubStep('details');
      return;
    }
    if (subStep === 'details') {
      if (!validateDetails()) return;
      setSubStep('review');
    }
  }

  const subStepIdx = SUB_STEPS.findIndex((s) => s.id === subStep);

  return (
    <div className="flex min-h-dvh flex-col">
      {/* Slim page header */}
      <header className="sc-surface-header sc-border sticky top-0 z-20 border-b backdrop-blur-sm">
        <div className="mx-auto flex h-14 w-full max-w-2xl items-center justify-between gap-4 px-4 sm:h-16 sm:px-6">
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex min-h-[38px] items-center gap-2 whitespace-nowrap rounded-xl px-2.5 text-sm font-medium text-[#475569] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E2430] dark:hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>{subStep === 'method' ? 'Plans' : 'Back'}</span>
          </button>

          <div className="min-w-0 text-center">
            <p className="truncate font-display text-sm font-bold text-[#0F172A] dark:text-white">
              Payment
            </p>
            <p className="truncate font-mono text-[11px] tabular-nums text-[#64748B] dark:text-[#94A3B8]">
              {activePlanObj.name} · {durationMonths}m · {formatLocalPrice(totalUsd, geo)}
            </p>
          </div>

          <div className="flex shrink-0 items-center justify-end">
            {onOpenSupport ? (
              <button
                type="button"
                onClick={onOpenSupport}
                className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-xs font-semibold text-[#0084FF] hover:bg-[#0084FF]/10 sm:text-sm"
              >
                <MessageCircle className="h-4 w-4" />
                <span className="hidden sm:inline">Help</span>
              </button>
            ) : (
              <span className="w-12" aria-hidden="true" />
            )}
          </div>
        </div>

        {/* Calm step progress bar */}
        <div className="mx-auto flex w-full max-w-2xl items-center gap-2 px-4 pb-3 sm:px-6">
          {SUB_STEPS.map((s, idx) => {
            const done = idx < subStepIdx;
            const active = idx === subStepIdx;
            const clickable = idx < subStepIdx;
            return (
              <button
                key={s.id}
                type="button"
                disabled={!clickable}
                onClick={() => {
                  if (clickable) {
                    onSetError(null);
                    setSubStep(s.id);
                  }
                }}
                className="flex flex-1 flex-col gap-1.5 text-left disabled:cursor-default"
              >
                <span
                  className={`h-1 w-full rounded-full transition-colors ${
                    done || active ? 'bg-[#0084FF]' : 'bg-[#E2E6EC] dark:bg-[#242C3A]'
                  }`}
                />
                <span
                  className={`text-[11px] font-semibold ${
                    active
                      ? 'text-[#0084FF]'
                      : done
                      ? 'text-[#0F172A] dark:text-[#E2E8F0]'
                      : 'text-[#94A3B8]'
                  }`}
                >
                  {s.label}
                </span>
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        {/* SUB-STEP 1: CHOOSE METHOD */}
        {subStep === 'method' && (
          <div>
            <h1 className="text-balance font-display text-2xl font-bold tracking-tight text-[#0F172A] dark:text-white">
              How would you like to pay?
            </h1>
            <p className="mt-1.5 text-sm text-[#475569] dark:text-[#94A3B8]">
              Pick one option to see simple instructions.
            </p>

            {enabledMethods.length === 0 ? (
              <div className="mt-8 rounded-2xl border border-dashed border-[#CBD5E1] px-6 py-10 text-center text-sm text-[#64748B] dark:border-[#334155]">
                No payment methods are available right now.
              </div>
            ) : (
              <div className="mt-6 space-y-3">
                {enabledMethods.map((method) => {
                  const active = activeMethod?.id === method.id;
                  return (
                    <button
                      key={method.id}
                      type="button"
                      onClick={() => {
                        onSelectMethod(method.id);
                        onSetError(null);
                      }}
                      className={`flex w-full items-center gap-4 rounded-2xl border p-4 text-left transition-all sm:p-5 ${
                        active
                          ? 'border-[#0084FF] bg-white ring-2 ring-[#0084FF]/20 dark:bg-[#131924]'
                          : 'border-[#E2E6EC] bg-white hover:border-[#0084FF]/60 dark:border-[#242C3A] dark:bg-[#11151E]'
                      }`}
                    >
                      <span
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                          active
                            ? 'bg-[#0084FF] text-white'
                            : 'bg-[#F1F5F9] text-[#475569] dark:bg-[#1D2430] dark:text-[#CBD5E1]'
                        }`}
                      >
                        <PaymentIcon type={method.type} className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-display text-base font-bold text-[#0F172A] dark:text-white">
                          {method.label}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-[#64748B] dark:text-[#94A3B8]">
                          {getPaymentMethodSubtitle(method)}
                        </p>
                      </div>
                      {active && (
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0084FF] text-white">
                          <Check className="h-3.5 w-3.5" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* SUB-STEP 2: PAYMENT DETAILS */}
        {subStep === 'details' && activeMethod && (
          <div className="space-y-6">
            <div>
              <h1 className="text-balance font-display text-2xl font-bold tracking-tight text-[#0F172A] dark:text-white">
                {isGiftCard ? 'Add your gift card' : `Pay with ${activeMethod.label}`}
              </h1>
              <p className="mt-1.5 text-sm text-[#475569] dark:text-[#94A3B8]">
                {isGiftCard
                  ? `Upload cards totaling ${formatLocalPrice(totalUsd, geo)}${!isUsd ? ` ($${totalUsd} USD)` : ''}.`
                  : `Send the exact amount below, then paste your payment proof.`}
              </p>
            </div>

            {isGiftCard ? (
              <div className="space-y-4">
                {/* Clean running total */}
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-sm ${
                    batchSummary.meetsTotal
                      ? 'border-[#16A34A]/35 bg-[#F0FDF4] text-[#15803D] dark:bg-[#0D2115] dark:text-[#4ADE80]'
                      : 'border-[#D97706]/35 bg-[#FFFBEB] text-[#B45309] dark:bg-[#231B0B] dark:text-[#FBBF24]'
                  }`}
                >
                  <span className="font-semibold">
                    Entered{' '}
                    <span className="font-mono tabular-nums">${batchSummary.totalDeclaredUsd}</span>{' '}
                    of <span className="font-mono tabular-nums">${totalUsd}</span>
                  </span>
                  <span className="text-xs font-medium">
                    {batchSummary.meetsTotal
                      ? batchSummary.overpaymentUsd > 0
                        ? `Ready (+$${batchSummary.overpaymentUsd} credit)`
                        : 'Ready to review'
                      : `Add $${batchSummary.remainingUsd} more`}
                  </span>
                </div>

                {/* Collapsible sample photos help */}
                <div className="border-b border-[#E2E6EC] pb-3 dark:border-[#242C3A]">
                  <button
                    type="button"
                    onClick={() => setShowSampleDrawer((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0084FF] hover:underline"
                  >
                    <span>Sample photos &amp; tips</span>
                    {showSampleDrawer ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                  {showSampleDrawer && (
                    <div className="mt-3 space-y-2.5 text-xs text-[#475569] dark:text-[#94A3B8]">
                      <p>
                        {giftCardCopy.currencyNote} Combine up to {MAX_GIFT_CARDS_PER_REQUEST} cards.
                        Receipt must be from the last 12 hours.
                      </p>
                      {selectedBrandOption && selectedBrandSamples && (
                        <div className="grid grid-cols-2 gap-3">
                          {[
                            { src: selectedBrandSamples.front, label: 'Front sample' },
                            { src: selectedBrandSamples.back, label: 'Back sample' },
                          ].map((s) => (
                            <button
                              key={s.label}
                              type="button"
                              onClick={() =>
                                setPreviewSample({
                                  src: s.src,
                                  label: `${selectedBrandOption.label} ${s.label}`,
                                })
                              }
                              className="overflow-hidden rounded-xl border border-[#E2E6EC] bg-white text-left dark:border-[#242C3A] dark:bg-[#11151E]"
                            >
                              <img
                                src={s.src}
                                alt={s.label}
                                className="aspect-[3/2] w-full object-cover"
                              />
                              <span className="flex items-center justify-between px-2.5 py-1.5 text-[11px] font-semibold text-[#0F172A] dark:text-white">
                                <span>{s.label}</span>
                                <ZoomIn className="h-3.5 w-3.5 text-[#64748B]" />
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Spacious card editors */}
                {giftCardDrafts.map((card, cardIndex) => (
                  <div
                    key={card.id}
                    className="space-y-4 rounded-2xl border border-[#E2E6EC] bg-white p-4 sm:p-5 dark:border-[#242C3A] dark:bg-[#11151E]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-display text-sm font-bold text-[#0F172A] dark:text-white">
                        Card #{cardIndex + 1}
                      </span>
                      {giftCardDrafts.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onRemoveGiftCardRow(cardIndex)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#DC2626] hover:underline"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>

                    {/* Brand picker */}
                    <div>
                      <p className="mb-2 text-xs font-semibold text-[#64748B] dark:text-[#94A3B8]">
                        Brand
                      </p>
                      <div className="grid grid-cols-3 gap-2.5">
                        {GIFT_CARD_BRAND_OPTIONS.map((brand) => {
                          const selected = card.brand === brand.id;
                          const sample = GIFT_CARD_SAMPLE_IMAGES[brand.id];
                          return (
                            <button
                              key={brand.id}
                              type="button"
                              onClick={() => onUpdateCardDraft(cardIndex, { brand: brand.id })}
                              className={`overflow-hidden rounded-xl border text-left transition-all ${
                                selected
                                  ? 'border-[#0084FF] ring-2 ring-[#0084FF]/20'
                                  : 'border-[#E2E6EC] bg-white dark:border-[#242C3A] dark:bg-[#161B26]'
                              }`}
                            >
                              <div className="relative aspect-[3/2] w-full overflow-hidden bg-[#EEF1F5] dark:bg-[#0B0E14]">
                                <img
                                  src={sample.front}
                                  alt={brand.label}
                                  className="h-full w-full object-cover"
                                />
                                {selected && (
                                  <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#0084FF] text-white">
                                    <Check className="h-3 w-3" />
                                  </span>
                                )}
                              </div>
                              <p className="truncate px-2 py-1.5 text-center text-xs font-semibold text-[#0F172A] dark:text-white">
                                {brand.label.replace(' Gift Card', '')}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Value presets + input */}
                    <div>
                      <div className="mb-2 flex items-center justify-between gap-3">
                        <p className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8]">
                          Card value (USD)
                        </p>
                        <div className="relative w-28">
                          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-[#64748B]">
                            $
                          </span>
                          <input
                            type="number"
                            min={5}
                            max={5000}
                            value={card.valueUsd}
                            onChange={(e) =>
                              onUpdateCardDraft(cardIndex, { valueUsd: e.target.value })
                            }
                            placeholder="50"
                            aria-label={`Card ${cardIndex + 1} value in USD`}
                            className="min-h-[38px] w-full rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] pl-6 pr-3 font-mono text-sm text-[#0F172A] outline-none focus:border-[#0084FF] dark:border-[#242C3A] dark:bg-[#191E29] dark:text-white"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {GIFT_CARD_VALUE_PRESETS.map((preset) => {
                          const active = Number(card.valueUsd) === preset;
                          return (
                            <button
                              key={preset}
                              type="button"
                              onClick={() =>
                                onUpdateCardDraft(cardIndex, { valueUsd: String(preset) })
                              }
                              className={`min-h-[34px] rounded-lg border px-3 font-mono text-xs font-semibold transition-colors ${
                                active
                                  ? 'border-[#0084FF] bg-[#0084FF] text-white'
                                  : 'border-[#E2E6EC] bg-[#F8FAFC] text-[#0F172A] hover:border-[#0084FF]/60 dark:border-[#242C3A] dark:bg-[#191E29] dark:text-slate-200'
                              }`}
                            >
                              ${preset}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 3 photo slots */}
                    {card.brand && (
                      <div>
                        <p className="mb-2 text-xs font-semibold text-[#64748B] dark:text-[#94A3B8]">
                          Photos (front, back, receipt)
                        </p>
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                          {(
                            [
                              { slot: 'front' as const, label: 'Front', image: card.cardFrontImage },
                              { slot: 'back' as const, label: 'Back', image: card.cardBackImage },
                              { slot: 'receipt' as const, label: 'Receipt', image: card.receiptImage },
                            ] as const
                          ).map((item) => {
                            const key = `${card.id}-${item.slot}`;
                            const done = Boolean(item.image);
                            const busy =
                              uploadingTarget?.cardIndex === cardIndex &&
                              uploadingTarget?.slot === item.slot;
                            return (
                              <div
                                key={key}
                                className={`flex flex-col rounded-xl border p-2.5 ${
                                  done
                                    ? 'border-[#16A34A]/45 bg-[#16A34A]/5'
                                    : 'border-[#E2E6EC] bg-[#F8FAFC] dark:border-[#242C3A] dark:bg-[#161B26]'
                                }`}
                              >
                                <input
                                  ref={(el) => {
                                    fileInputRefs.current[key] = el;
                                  }}
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp"
                                  onChange={(e) => handleCardSlotFileSelect(cardIndex, item.slot, e)}
                                  className="hidden"
                                />
                                <div className="mb-1.5 flex items-center justify-between">
                                  <span className="text-xs font-semibold text-[#0F172A] dark:text-white">
                                    {item.label}
                                  </span>
                                  {done && (
                                    <button
                                      type="button"
                                      onClick={() => setCardSlotImage(cardIndex, item.slot, '')}
                                      aria-label={`Remove card ${cardIndex + 1} ${item.label}`}
                                      className="text-[#DC2626]"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                                {item.image ? (
                                  <img
                                    src={item.image}
                                    alt={`Card ${cardIndex + 1} ${item.label}`}
                                    className="aspect-[4/3] w-full rounded-lg object-cover"
                                  />
                                ) : (
                                  <div className="flex aspect-[4/3] items-center justify-center rounded-lg border border-dashed border-[#CBD5E1] bg-white dark:border-[#334155] dark:bg-[#0B0E14]">
                                    <Camera className="h-4.5 w-4.5 text-[#94A3B8]" />
                                  </div>
                                )}
                                <div className="mt-2 flex gap-1.5">
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setScannerTarget({ cardIndex, slot: item.slot })}
                                    className="flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-lg bg-[#0084FF] px-2 text-xs font-semibold text-white"
                                  >
                                    <Camera className="h-3.5 w-3.5" />
                                    <span>Scan</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => fileInputRefs.current[key]?.click()}
                                    className="flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-lg border border-[#E2E6EC] bg-white px-2 text-xs font-semibold text-[#0F172A] dark:border-[#334155] dark:bg-[#111620] dark:text-white"
                                  >
                                    <Upload className="h-3.5 w-3.5" />
                                    <span>File</span>
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                ))}

                {giftCardDrafts.length < MAX_GIFT_CARDS_PER_REQUEST && (
                  <button
                    type="button"
                    onClick={onAddGiftCardRow}
                    className="flex min-h-[44px] w-full items-center justify-center rounded-2xl border border-dashed border-[#0084FF]/60 bg-white text-sm font-semibold text-[#0084FF] hover:bg-[#0084FF]/5 dark:bg-[#11151E]"
                  >
                    + Add another card ({giftCardDrafts.length}/{MAX_GIFT_CARDS_PER_REQUEST})
                  </button>
                )}

                <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-[#E2E6EC] bg-white px-4 py-3.5 text-sm text-[#0F172A] dark:border-[#242C3A] dark:bg-[#11151E] dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={giftCardPolicyAccepted}
                    onChange={(e) => onToggleGiftCardPolicy(e.target.checked)}
                    className="h-4.5 w-4.5 shrink-0 accent-[#0084FF]"
                  />
                  <span>
                    New unused card(s) totaling ${batchSummary.totalDeclaredUsd || totalUsd}+ with receipt from the last 12 hours.
                  </span>
                </label>
              </div>
            ) : (
              /* CRYPTO / BANK / MOBILE / OTHER */
              <div className="space-y-4">
                {/* Amount card */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2E6EC] bg-white p-5 dark:border-[#242C3A] dark:bg-[#11151E]">
                  <div>
                    <p className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8]">
                      Send exact amount
                    </p>
                    <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#0F172A] dark:text-white">
                      {isCrypto && cryptoEstimate
                        ? `${cryptoEstimate} ${cryptoSymbol}`
                        : `$${totalUsd} USD`}
                    </p>
                    {activeMethod.networkOrRegion && (
                      <p className="mt-1 text-xs font-medium text-[#0084FF]">
                        Network: {activeMethod.networkOrRegion}
                      </p>
                    )}
                  </div>
                  {isCrypto && cryptoEstimate && (
                    <button
                      type="button"
                      onClick={copyAmount}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#F1F5F9] px-4 text-xs font-semibold text-[#0F172A] hover:bg-[#E2E8F0] dark:bg-[#1E2430] dark:text-white"
                    >
                      {copiedAmount ? (
                        <Check className="h-4 w-4 text-[#16A34A]" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                      <span>{copiedAmount ? 'Copied' : 'Copy amount'}</span>
                    </button>
                  )}
                </div>

                {/* Address / QR card */}
                <div className="space-y-4 rounded-2xl border border-[#E2E6EC] bg-white p-5 dark:border-[#242C3A] dark:bg-[#11151E]">
                  <p className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8]">
                    {isCrypto ? 'Wallet address' : 'Payment details'}
                  </p>
                  {isCrypto && cryptoQrDataUrl && (
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewSample({
                            src: cryptoQrDataUrl,
                            label: `${activeMethod.label} QR`,
                          })
                        }
                        className="rounded-2xl border border-[#E2E6EC] bg-white p-3 transition-shadow hover:shadow-md"
                      >
                        <img
                          src={cryptoQrDataUrl}
                          alt="Wallet QR code"
                          className="h-36 w-36 rounded-lg bg-white"
                        />
                        <span className="mt-1.5 flex items-center justify-center gap-1 text-[11px] font-semibold text-[#64748B]">
                          <ZoomIn className="h-3.5 w-3.5" />
                          <span>Enlarge QR</span>
                        </span>
                      </button>
                    </div>
                  )}
                  <p className="select-all break-all rounded-xl bg-[#F8FAFC] px-3.5 py-3 font-mono text-xs leading-relaxed text-[#0F172A] dark:bg-[#191E29] dark:text-[#E2E8F0]">
                    {isCrypto && cryptoAddress
                      ? cryptoAddress
                      : activeMethod.instructions || 'Not configured'}
                  </p>
                  {activeMethod.instructions && (
                    <button
                      type="button"
                      onClick={copyAddress}
                      className="sc-accent-bg inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold"
                    >
                      {copiedAddr ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                      <span>
                        {copiedAddr
                          ? 'Copied'
                          : isCrypto
                          ? 'Copy wallet address'
                          : 'Copy payment details'}
                      </span>
                    </button>
                  )}

                  {isCrypto && (
                    <div className="border-t border-[#E2E6EC] pt-3 dark:border-[#242C3A]">
                      <button
                        type="button"
                        onClick={() => setShowCryptoHelp((v) => !v)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#0084FF] hover:underline"
                      >
                        <span>Need {cryptoSymbol || 'crypto'}? Buy in {geo.country}</span>
                        {showCryptoHelp ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>
                      {showCryptoHelp && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {exchangeGuides.map((guide) => (
                            <a
                              key={guide.id}
                              href={guide.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:border-[#0084FF] dark:border-[#242C3A] dark:bg-[#191E29] dark:text-white"
                            >
                              <span>{guide.name}</span>
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          ))}
                          <a
                            href={googleMapsAtmUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0084FF] px-3 py-1.5 text-xs font-semibold text-white"
                          >
                            <MapPin className="h-3.5 w-3.5" />
                            <span>Nearby ATM</span>
                          </a>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Proof code input */}
                <div className="space-y-3 rounded-2xl border border-[#E2E6EC] bg-white p-5 dark:border-[#242C3A] dark:bg-[#11151E]">
                  <label
                    htmlFor="pay-proof-input"
                    className="block text-xs font-semibold text-[#64748B] dark:text-[#94A3B8]"
                  >
                    {activeMethod.proofLabel || 'Transaction ID / reference'}
                  </label>
                  <input
                    id="pay-proof-input"
                    type="text"
                    value={proofCode}
                    onChange={(e) => onChangeProofCode(e.target.value)}
                    maxLength={200}
                    placeholder="Paste your payment reference"
                    className="min-h-[44px] w-full rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] px-3.5 font-mono text-sm text-[#0F172A] outline-none focus:border-[#0084FF] dark:border-[#242C3A] dark:bg-[#191E29] dark:text-white"
                  />
                  <label className="flex cursor-pointer items-center gap-3 pt-1 text-sm text-[#0F172A] dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={exactAmountConfirmed}
                      onChange={(e) => onToggleExactConfirmed(e.target.checked)}
                      className="h-4.5 w-4.5 shrink-0 accent-[#0084FF]"
                    />
                    <span>I sent the exact amount shown above.</span>
                  </label>
                </div>
              </div>
            )}
          </div>
        )}

        {/* SUB-STEP 3: REVIEW & CONFIRM */}
        {subStep === 'review' && activeMethod && (
          <div className="space-y-5">
            <div>
              <h1 className="text-balance font-display text-2xl font-bold tracking-tight text-[#0F172A] dark:text-white">
                Confirm and submit
              </h1>
              <p className="mt-1.5 text-sm text-[#475569] dark:text-[#94A3B8]">
                Check your order below. We'll unlock your plan once verified.
              </p>
            </div>

            <div className="divide-y divide-[#E2E6EC] rounded-2xl border border-[#E2E6EC] bg-white px-5 dark:divide-[#242C3A] dark:border-[#242C3A] dark:bg-[#11151E]">
              <div className="flex items-center justify-between gap-4 py-4 text-sm">
                <span className="text-[#64748B] dark:text-[#94A3B8]">Plan</span>
                <span className="font-semibold text-[#0F172A] dark:text-white">
                  {activePlanObj.name} · {durationMonths} months
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 py-4 text-sm">
                <span className="text-[#64748B] dark:text-[#94A3B8]">Total</span>
                <span className="font-mono font-bold tabular-nums text-[#0084FF]">
                  {formatLocalPrice(totalUsd, geo)}
                  {!isUsd ? ` ($${totalUsd} USD)` : ''}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 py-4 text-sm">
                <span className="text-[#64748B] dark:text-[#94A3B8]">Method</span>
                <span className="font-semibold text-[#0F172A] dark:text-white">
                  {activeMethod.label}
                </span>
              </div>
              {isGiftCard ? (
                <div className="flex items-center justify-between gap-4 py-4 text-sm">
                  <span className="text-[#64748B] dark:text-[#94A3B8]">Cards uploaded</span>
                  <span className="font-mono font-semibold tabular-nums text-[#0F172A] dark:text-white">
                    {giftCardDrafts.length} card{giftCardDrafts.length === 1 ? '' : 's'} · $
                    {batchSummary.totalDeclaredUsd}
                  </span>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-4 py-4 text-sm">
                  <span className="text-[#64748B] dark:text-[#94A3B8]">Reference</span>
                  <span className="max-w-[220px] truncate font-mono text-xs font-semibold text-[#0F172A] dark:text-white">
                    {proofCode.trim() || 'Provided'}
                  </span>
                </div>
              )}
            </div>

            {!showNoteField ? (
              <button
                type="button"
                onClick={() => setShowNoteField(true)}
                className="text-xs font-semibold text-[#64748B] hover:text-[#0084FF] dark:text-[#94A3B8]"
              >
                + Add note (optional)
              </button>
            ) : (
              <div>
                <label
                  htmlFor="pay-note-input"
                  className="mb-1.5 block text-xs font-semibold text-[#64748B] dark:text-[#94A3B8]"
                >
                  Optional note
                </label>
                <input
                  id="pay-note-input"
                  type="text"
                  value={note}
                  onChange={(e) => onChangeNote(e.target.value)}
                  maxLength={240}
                  placeholder="Store name or extra detail"
                  className="min-h-[42px] w-full rounded-xl border border-[#E2E6EC] bg-white px-3.5 text-sm text-[#0F172A] outline-none focus:border-[#0084FF] dark:border-[#242C3A] dark:bg-[#11151E] dark:text-white"
                />
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <p className="mt-5 text-sm font-medium text-[#DC2626]" role="alert">
            {errorMsg}
          </p>
        )}
      </main>

      {/* Calm sticky footer navigation */}
      <footer className="sc-surface-header sc-border sticky bottom-0 z-20 border-t backdrop-blur-sm">
        <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <button
            type="button"
            onClick={handleBack}
            className="min-h-[46px] rounded-xl px-4 text-sm font-semibold text-[#475569] hover:bg-[#F1F5F9] dark:text-[#94A3B8] dark:hover:bg-[#1E2430]"
          >
            {subStep === 'review' ? 'Edit' : 'Back'}
          </button>

          {subStep === 'review' ? (
            <button
              type="button"
              disabled={submitting}
              onClick={onSubmit}
              className="sc-accent-bg inline-flex min-h-[46px] items-center gap-2 whitespace-nowrap rounded-xl px-7 text-sm font-semibold disabled:opacity-50"
            >
              <span>{submitting ? 'Sending...' : 'Submit payment'}</span>
              {!submitting && <Check className="h-4 w-4" />}
            </button>
          ) : (
            <button
              type="button"
              disabled={subStep === 'method' && !activeMethod}
              onClick={handleNext}
              className="sc-accent-bg inline-flex min-h-[46px] items-center gap-2 whitespace-nowrap rounded-xl px-6 text-sm font-semibold disabled:opacity-45"
            >
              <span>{subStep === 'details' ? 'Review order' : 'Continue'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </footer>

      {/* Camera scanner */}
      {scannerTarget && giftCardDrafts[scannerTarget.cardIndex]?.brand && (
        <CardScanner
          open={Boolean(scannerTarget)}
          title={
            scannerTarget.slot === 'front'
              ? `Scan card #${scannerTarget.cardIndex + 1} front`
              : scannerTarget.slot === 'back'
              ? `Scan card #${scannerTarget.cardIndex + 1} back`
              : `Scan card #${scannerTarget.cardIndex + 1} receipt`
          }
          instruction={
            scannerTarget.slot === 'receipt'
              ? 'Keep store, total & date readable.'
              : 'Place card inside the frame.'
          }
          guideMode={scannerTarget.slot === 'receipt' ? 'receipt' : 'card'}
          sampleImage={
            scannerTarget.slot === 'front'
              ? GIFT_CARD_SAMPLE_IMAGES[
                  giftCardDrafts[scannerTarget.cardIndex].brand as GiftCardBrand
                ].front
              : scannerTarget.slot === 'back'
              ? GIFT_CARD_SAMPLE_IMAGES[
                  giftCardDrafts[scannerTarget.cardIndex].brand as GiftCardBrand
                ].back
              : undefined
          }
          sampleLabel={
            scannerTarget.slot === 'front'
              ? 'Front sample'
              : scannerTarget.slot === 'back'
              ? 'Back sample'
              : undefined
          }
          onCapture={(dataUrl) => {
            setCardSlotImage(scannerTarget.cardIndex, scannerTarget.slot, dataUrl);
            setScannerTarget(null);
          }}
          onClose={() => setScannerTarget(null)}
        />
      )}

      {/* Sample / QR zoom lightbox */}
      {previewSample && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4"
          onClick={() => setPreviewSample(null)}
        >
          <div
            className="relative max-w-md rounded-2xl bg-[#111620] p-3"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setPreviewSample(null)}
              aria-label="Close preview"
              className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={previewSample.src}
              alt={previewSample.label}
              className="max-h-[68vh] w-full rounded-xl bg-[#F4F6F9] object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
