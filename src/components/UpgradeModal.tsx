import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  Gift,
  Landmark,
  MapPin,
  Receipt,
  RefreshCw,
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
  CryptoRatesResponse,
  GeoLocationInfo,
  GiftCardBrand,
  PaymentMethodConfig,
  PaymentMethodType,
  PlanId,
  PublicAppConfig,
  UserUpgradeHistoryItem,
} from '../../shared/types';
import {
  BILLING_DURATIONS,
  DEFAULT_CRYPTO_EXCHANGE_GUIDES,
  GIFT_CARD_BRAND_OPTIONS,
  MIN_SUBSCRIPTION_TOTAL,
  filterCryptoExchangesForGeo,
  filterPaymentMethodsForRegion,
  formatLocalPrice,
  getPlanTermQuote,
  getPopularGiftCardCopy,
  getRecommendedCryptoForCountry,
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
  initialTab?: 'plan' | 'pay' | 'status';
  sessionToken?: string;
  upgradeRefreshKey?: number;
  userId: string;
  userName: string;
  roomId: string;
  reason?: string;
  onHistorySync?: (items: UserUpgradeHistoryItem[]) => void;
  onClose: () => void;
  onOpenSupport?: () => void;
}

function extractCryptoAddress(instructions: string): string {
  const text = (instructions || '').trim();
  if (!text) return '';
  const btcMatch = text.match(/\b(bc1[a-zA-Z0-9]{20,62}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})\b/);
  if (btcMatch) return btcMatch[1];
  const evmMatch = text.match(/\b(0x[a-fA-F0-9]{40})\b/);
  if (evmMatch) return evmMatch[1];
  const tronMatch = text.match(/\b(T[a-km-zA-HJ-NP-Z1-9]{33})\b/);
  if (tronMatch) return tronMatch[1];
  const solMatch = text.match(/\b([1-9A-HJ-NP-Za-km-z]{32,44})\b/);
  if (solMatch && !solMatch[1].includes('http')) return solMatch[1];
  return text.split(/\s+/)[0] || '';
}

function detectCryptoSymbol(method: PaymentMethodConfig | null, fallbackSymbol: string): string {
  if (!method || method.type !== 'crypto') return '';
  const explicit = (method.cryptoSymbol || '').toUpperCase().trim();
  if (explicit) return explicit;
  const hay = `${method.label} ${method.networkOrRegion}`.toUpperCase();
  if (hay.includes('USDT') || hay.includes('TETHER')) return 'USDT';
  if (hay.includes('USDC')) return 'USDC';
  if (hay.includes('BTC') || hay.includes('BITCOIN')) return 'BTC';
  if (hay.includes('ETH') || hay.includes('ETHEREUM')) return 'ETH';
  if (hay.includes('SOL') || hay.includes('SOLANA')) return 'SOL';
  return fallbackSymbol || 'USDT';
}

function formatCryptoAmount(usdTotal: number, symbol: string, rate: number): string {
  if (!rate || rate <= 0) return '';
  const raw = usdTotal / rate;
  if (symbol === 'BTC') return raw.toFixed(6);
  if (symbol === 'ETH') return raw.toFixed(5);
  if (symbol === 'SOL') return raw.toFixed(4);
  return raw.toFixed(2);
}

function formatRemainingWindow(targetMs: number): string {
  const diff = targetMs - Date.now();
  if (diff <= 0) return 'Expired';
  const totalMinutes = Math.floor(diff / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;
  if (days >= 1) return `${days}d ${hours}h left`;
  if (hours >= 1) return `${hours}h ${mins}m left`;
  return `${Math.max(1, mins)}m left`;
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
  initialTab = 'plan',
  sessionToken = '',
  upgradeRefreshKey = 0,
  userId,
  userName,
  roomId,
  reason,
  onHistorySync,
  onClose,
  onOpenSupport,
}: UpgradeModalProps) {
  const enabledMethods: PaymentMethodConfig[] = filterPaymentMethodsForRegion(
    config.paymentMethods ?? [],
    geo.regionGroup,
    geo.countryCode
  );
  const recommendedCrypto = getRecommendedCryptoForCountry(geo.countryCode, geo.regionGroup);
  const giftCardCopy = getPopularGiftCardCopy(geo);
  const isUsd = geo.currencyCode === 'USD';
  const regionNote =
    geo.regionGroup === 'us'
      ? `Popular gift cards are available for ${geo.country} (${geo.currencyCode}).`
      : geo.regionGroup === 'asia' || geo.regionGroup === 'russia'
      ? `Card payment is the active payment option for ${geo.country} (${geo.currencyCode}).`
      : `Choose a popular gift card or crypto option for ${geo.country} (${geo.currencyCode}). Top crypto: ${recommendedCrypto.label}.`;

  const [step, setStep] = useState<'plan' | 'pay' | 'status'>(initialTab);
  const [planView, setPlanView] = useState<'cards' | 'compare'>('cards');
  const [selectedPlan, setSelectedPlan] = useState<PlanId>(
    suggestedPlanId === 'free' ? 'pro' : suggestedPlanId
  );
  const [durationMonths, setDurationMonths] = useState<BillingDurationMonths>(3);
  const [selectedMethodId, setSelectedMethodId] = useState<string>(enabledMethods[0]?.id ?? '');
  const [proofCode, setProofCode] = useState('');
  const [note, setNote] = useState('');
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [copiedAmount, setCopiedAmount] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showPhotoTips, setShowPhotoTips] = useState(false);

  // Payment history & live approval status
  const [historyItems, setHistoryItems] = useState<UserUpgradeHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Crypto live rates & QR code
  const [cryptoRates, setCryptoRates] = useState<CryptoRatesResponse | null>(null);
  const [cryptoQrDataUrl, setCryptoQrDataUrl] = useState('');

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

  const loadHistory = useCallback(
    async (quiet = false) => {
      if (!sessionToken) return;
      if (!quiet) setHistoryLoading(true);
      try {
        const res = await fetch('/api/upgrades/mine', {
          credentials: 'same-origin',
          headers: {
            'X-Requested-With': 'SafeChat',
            Authorization: `Bearer ${sessionToken}`,
          },
        });
        if (!res.ok) return;
        const data = (await res.json()) as { requests?: UserUpgradeHistoryItem[] };
        if (Array.isArray(data.requests)) {
          setHistoryItems(data.requests);
          onHistorySync?.(data.requests);
        }
      } catch {
        // quiet retry next cycle
      } finally {
        if (!quiet) setHistoryLoading(false);
      }
    },
    [sessionToken, onHistorySync]
  );

  useEffect(() => {
    if (open) {
      setStep(initialTab);
      setSelectedPlan(suggestedPlanId === 'free' ? 'pro' : suggestedPlanId);
      setErrorMsg(null);
      setSubmittedMsg(null);
      void loadHistory(false);
    }
  }, [open, suggestedPlanId, initialTab, loadHistory]);

  useEffect(() => {
    if (!open || !sessionToken) return;
    void loadHistory(true);
  }, [upgradeRefreshKey, open, sessionToken, loadHistory]);

  useEffect(() => {
    if (!open || step !== 'status') return;
    const hasPending = historyItems.some((r) => r.status === 'pending');
    if (!hasPending) return;
    const id = window.setInterval(() => {
      void loadHistory(true);
    }, 12000);
    return () => window.clearInterval(id);
  }, [open, step, historyItems, loadHistory]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch('/api/crypto-rates')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: CryptoRatesResponse | null) => {
        if (active && d?.rates) setCryptoRates(d);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open]);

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

  const activeMethod = enabledMethods.find((m) => m.id === selectedMethodId) ?? enabledMethods[0] ?? null;
  const activePlanObj = config.plans.find((p) => p.id === selectedPlan) ?? config.plans[1] ?? config.plans[0];
  const selectedQuote = getPlanTermQuote(activePlanObj, durationMonths);
  const isGiftCard = activeMethod?.type === 'gift_card';
  const isCrypto = activeMethod?.type === 'crypto';
  const cryptoSymbol = useMemo(
    () => detectCryptoSymbol(activeMethod, recommendedCrypto.symbol),
    [activeMethod, recommendedCrypto.symbol]
  );
  const cryptoAddress = useMemo(
    () => (isCrypto && activeMethod ? extractCryptoAddress(activeMethod.instructions) : ''),
    [isCrypto, activeMethod]
  );
  const cryptoEstimate = useMemo(() => {
    if (!isCrypto || !cryptoSymbol || !cryptoRates?.rates) return '';
    const rate = cryptoRates.rates[cryptoSymbol];
    return rate ? formatCryptoAmount(selectedQuote.total, cryptoSymbol, rate) : '';
  }, [isCrypto, cryptoSymbol, cryptoRates, selectedQuote.total]);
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

  useEffect(() => {
    if (!open || !isCrypto || !cryptoAddress) {
      setCryptoQrDataUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(cryptoAddress, {
      width: 196,
      margin: 1,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setCryptoQrDataUrl(url);
      })
      .catch(() => {
        if (active) setCryptoQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [open, isCrypto, cryptoAddress]);

  if (!open) return null;

  const selectedBrandOption = giftCardBrand
    ? GIFT_CARD_BRAND_OPTIONS.find((b) => b.id === giftCardBrand) ?? null
    : null;
  const selectedBrandSamples = giftCardBrand ? GIFT_CARD_SAMPLE_IMAGES[giftCardBrand] : null;
  const pendingCount = historyItems.filter((r) => r.status === 'pending').length;
  const expiringApproved = historyItems.find(
    (r) =>
      r.status === 'approved' &&
      r.planExpiresAt &&
      r.planExpiresAt > Date.now() &&
      r.planExpiresAt - Date.now() <= 7 * 24 * 60 * 60 * 1000
  );
  const hasStatusNotice = pendingCount > 0 || Boolean(expiringApproved);

  function copyInstructions() {
    const value = isCrypto && cryptoAddress ? cryptoAddress : activeMethod?.instructions || '';
    if (!value) return;
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedAddr(true);
    setTimeout(() => setCopiedAddr(false), 1800);
  }

  function copyCoinAmount() {
    if (!cryptoEstimate) return;
    navigator.clipboard?.writeText(cryptoEstimate).catch(() => {});
    setCopiedAmount(true);
    setTimeout(() => setCopiedAmount(false), 1800);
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
      void loadHistory(true);
      setStep('status');
    } catch {
      setErrorMsg('Network error while sending payment request.');
    } finally {
      setSubmitting(false);
    }
  }

  const showPrivacyReason =
    geo.regionGroup === 'us' || (geo.regionGroup !== 'asia' && geo.regionGroup !== 'russia');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-2.5 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upgrade-modal-title"
    >
      <div className="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E4E6EB] bg-white shadow-2xl dark:border-[#2A2E35] dark:bg-[#14171D]">
        {/* Compact sticky header */}
        <div className="shrink-0 border-b border-[#E4E6EB] bg-white px-4 py-3 sm:px-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="upgrade-modal-title"
                className="font-display text-base font-bold tracking-tight text-[#1C1E21] sm:text-lg dark:text-white"
              >
                {config.settings.upgradeHeadline}
              </h2>
              <p className="mt-0.5 text-[11px] font-medium text-[#0084FF]">
                {geo.country} · {geo.currencyCode}
                {geo.city ? ` (${geo.city})` : ''}
                {showPrivacyReason ? ' · No bank details needed' : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#65676B] transition-colors hover:bg-[#F0F2F5] hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:bg-[#23272F] dark:hover:text-white"
              aria-label="Close upgrade modal"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>

          {/* Clean 3 step switcher */}
          <div className="mt-2.5 grid grid-cols-3 gap-1 rounded-xl bg-[#F0F2F5] p-1 dark:bg-[#1D2129]">
            <button
              type="button"
              onClick={() => setStep('plan')}
              className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                step === 'plan'
                  ? 'bg-white text-[#1C1E21] shadow-xs dark:bg-[#2A2F3A] dark:text-white'
                  : 'text-[#65676B] hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:text-white'
              }`}
            >
              1. Plan
            </button>
            <button
              type="button"
              disabled={selectedPlan === 'free' || selectedPlan === currentPlanId}
              onClick={() => setStep('pay')}
              className={`rounded-lg py-1.5 text-xs font-semibold transition-colors disabled:opacity-45 ${
                step === 'pay'
                  ? 'bg-white text-[#1C1E21] shadow-xs dark:bg-[#2A2F3A] dark:text-white'
                  : 'text-[#65676B] hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:text-white'
              }`}
            >
              2. Pay
            </button>
            <button
              type="button"
              onClick={() => {
                setStep('status');
                void loadHistory(false);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                step === 'status'
                  ? 'bg-white text-[#1C1E21] shadow-xs dark:bg-[#2A2F3A] dark:text-white'
                  : 'text-[#65676B] hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:text-white'
              }`}
            >
              <span>3. Status</span>
              {hasStatusNotice && (
                <span
                  className={`h-2 w-2 rounded-full ${
                    pendingCount > 0 ? 'bg-[#0084FF]' : 'bg-[#D97706]'
                  }`}
                />
              )}
            </button>
          </div>
        </div>

        {/* Compact scrollable body */}
        <div className="safechat-scroll flex-1 overflow-y-auto px-4 py-3.5 sm:px-5 sm:py-4">
          {step === 'plan' ? (
            <div className="space-y-3.5">
              {/* Compact duration selector */}
              <div className="flex flex-col items-start justify-between gap-2 sm:flex-row sm:items-center">
                <p className="text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                  {reason || `Starts at 3 months with savings on every plan. Minimum ${formatLocalPrice(MIN_SUBSCRIPTION_TOTAL, geo)}${isUsd ? '' : ` ($${MIN_SUBSCRIPTION_TOTAL} USD)`}.`}
                </p>
                <div className="flex shrink-0 items-center gap-2">
                  <div className="inline-flex rounded-xl bg-[#F0F2F5] p-0.5 sm:hidden dark:bg-[#1D2129]">
                    <button
                      type="button"
                      onClick={() => setPlanView('cards')}
                      className={`rounded-lg px-2 py-1 text-[10.5px] font-semibold transition-colors ${
                        planView === 'cards'
                          ? 'bg-white text-[#1C1E21] shadow-xs dark:bg-[#2A2F3A] dark:text-white'
                          : 'text-[#65676B] dark:text-[#A0A6AE]'
                      }`}
                    >
                      Cards
                    </button>
                    <button
                      type="button"
                      onClick={() => setPlanView('compare')}
                      className={`rounded-lg px-2 py-1 text-[10.5px] font-semibold transition-colors ${
                        planView === 'compare'
                          ? 'bg-white text-[#1C1E21] shadow-xs dark:bg-[#2A2F3A] dark:text-white'
                          : 'text-[#65676B] dark:text-[#A0A6AE]'
                      }`}
                    >
                      Compare
                    </button>
                  </div>
                  <div className="inline-flex shrink-0 rounded-xl bg-[#F0F2F5] p-0.5 dark:bg-[#1D2129]">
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
                          className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                            active
                              ? 'bg-white text-[#1C1E21] shadow-xs dark:bg-[#2A2F3A] dark:text-white'
                              : 'text-[#65676B] hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:text-white'
                          }`}
                        >
                          <span>{months}m</span>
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
              </div>

              {/* Mobile compact comparison table */}
              {planView === 'compare' ? (
                <div className="overflow-hidden rounded-xl border border-[#E4E6EB] bg-white sm:hidden dark:border-[#2A2E35] dark:bg-[#191C23]">
                  <table className="w-full text-left text-[11px]">
                    <thead className="border-b border-[#E4E6EB] bg-[#F8F9FB] dark:border-[#2A2E35] dark:bg-[#14171D]">
                      <tr>
                        <th className="px-2.5 py-2 font-semibold text-[#65676B] dark:text-[#A0A6AE]">
                          Feature
                        </th>
                        {config.plans.map((p) => {
                          const selectable = p.id !== 'free' && p.id !== currentPlanId;
                          const isSelected = p.id === selectedPlan;
                          return (
                            <th key={p.id} className="px-2 py-2 text-center">
                              <button
                                type="button"
                                disabled={!selectable}
                                onClick={() => setSelectedPlan(p.id)}
                                className={`rounded-md px-1.5 py-0.5 font-bold ${
                                  isSelected && selectable
                                    ? 'bg-[#0084FF] text-white'
                                    : 'text-[#1C1E21] dark:text-white'
                                }`}
                              >
                                {p.name}
                              </button>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                      <tr>
                        <td className="px-2.5 py-2 font-medium text-[#1C1E21] dark:text-[#E5E7EB]">
                          Total ({durationMonths}m)
                        </td>
                        {config.plans.map((p) => {
                          const q = getPlanTermQuote(p, durationMonths);
                          return (
                            <td key={p.id} className="px-2 py-2 text-center font-mono font-semibold tabular-nums text-[#1C1E21] dark:text-white">
                              {p.id === 'free' ? formatLocalPrice(0, geo) : formatLocalPrice(q.total, geo)}
                            </td>
                          );
                        })}
                      </tr>
                      <tr>
                        <td className="px-2.5 py-2 text-[#1C1E21] dark:text-[#E5E7EB]">Daily texts</td>
                        {config.plans.map((p) => (
                          <td key={p.id} className="px-2 py-2 text-center tabular-nums text-[#65676B] dark:text-[#CBD5E1]">
                            {p.dailyMessageLimit === 0 ? 'All' : p.dailyMessageLimit}
                          </td>
                        ))}
                      </tr>
                      {[
                        { label: 'Clear photos', check: (p: typeof config.plans[0]) => p.allowImages },
                        { label: 'Voice calls', check: (p: typeof config.plans[0]) => p.allowVoiceCalls },
                        { label: 'Video calls', check: (p: typeof config.plans[0]) => p.allowVideoCalls },
                        { label: 'Custom colors', check: (p: typeof config.plans[0]) => p.allowCustomThemes },
                      ].map((row) => (
                        <tr key={row.label}>
                          <td className="px-2.5 py-2 text-[#1C1E21] dark:text-[#E5E7EB]">{row.label}</td>
                          {config.plans.map((p) => (
                            <td key={p.id} className="px-2 py-2 text-center">
                              {row.check(p) ? (
                                <Check className="mx-auto h-3.5 w-3.5 text-[#16A34A]" />
                              ) : (
                                <span className="text-[#94A3B8]">No</span>
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}

              {/* Compact plan cards */}
              <div className={`${planView === 'compare' ? 'hidden sm:grid' : 'grid'} grid-cols-1 gap-2.5 sm:grid-cols-3`}>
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
                      className={`flex flex-col rounded-xl border p-3 text-left transition-all ${
                        isSelected && selectable
                          ? 'border-[#0084FF] bg-[#0084FF]/6 ring-2 ring-[#0084FF]/15 dark:bg-[#0084FF]/12'
                          : 'border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#191C23]'
                      } ${selectable ? 'cursor-pointer hover:border-[#0084FF]/60' : 'cursor-default opacity-80'}`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                          {plan.name}
                        </span>
                        {isCurrent ? (
                          <span className="text-[10px] font-semibold text-[#16A34A]">Current</span>
                        ) : quote.discountPercent > 0 ? (
                          <span className="text-[10px] font-semibold text-[#16A34A]">
                            Save {formatLocalPrice(quote.savings, geo)}
                          </span>
                        ) : null}
                      </div>

                      {plan.id === 'free' ? (
                        <div className="mt-1.5 flex items-baseline gap-1 font-mono tabular-nums">
                          <span className="text-xl font-bold text-[#1C1E21] dark:text-white">
                            {formatLocalPrice(0, geo)}
                          </span>
                          <span className="text-[10px] text-[#65676B] dark:text-[#A0A6AE]">forever</span>
                        </div>
                      ) : (
                        <div className="mt-1.5">
                          <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                            <span className="text-xl font-bold text-[#1C1E21] dark:text-white">
                              {formatLocalPrice(quote.total, geo)}
                            </span>
                            {quote.regularTotal > quote.total && (
                              <span className="text-[11px] text-[#65676B] line-through dark:text-[#8E95A0]">
                                {formatLocalPrice(quote.regularTotal, geo)}
                              </span>
                            )}
                          </div>
                          <p className="text-[10.5px] text-[#65676B] dark:text-[#A0A6AE]">
                            {formatLocalPrice(quote.monthly, geo)}/mo · {durationMonths} months
                            {!isUsd && ` · $${quote.total} USD`}
                          </p>
                        </div>
                      )}

                      <ul className="mt-2.5 space-y-1 text-[11px] text-[#1C1E21] dark:text-[#D5D9DF]">
                        <li className="flex items-center gap-1.5">
                          <MessageCircle className="h-3 w-3 shrink-0 text-[#0084FF]" />
                          <span className="tabular-nums">
                            {plan.dailyMessageLimit === 0
                              ? 'Unlimited texts'
                              : `${plan.dailyMessageLimit} texts a day`}
                          </span>
                        </li>
                        <li
                          className={`flex items-center gap-1.5 ${
                            plan.allowImages ? '' : 'text-[#65676B] line-through dark:text-[#6B7280]'
                          }`}
                        >
                          <ImageIcon
                            className={`h-3 w-3 shrink-0 ${plan.allowImages ? 'text-[#0084FF]' : 'opacity-30'}`}
                          />
                          <span>Clear photos</span>
                        </li>
                        <li
                          className={`flex items-center gap-1.5 ${
                            plan.allowVoiceCalls ? '' : 'text-[#65676B] line-through dark:text-[#6B7280]'
                          }`}
                        >
                          <Phone
                            className={`h-3 w-3 shrink-0 ${plan.allowVoiceCalls ? 'text-[#0084FF]' : 'opacity-30'}`}
                          />
                          <span>Voice calls</span>
                        </li>
                        <li
                          className={`flex items-center gap-1.5 ${
                            plan.allowVideoCalls ? '' : 'text-[#65676B] line-through dark:text-[#6B7280]'
                          }`}
                        >
                          <Video
                            className={`h-3 w-3 shrink-0 ${plan.allowVideoCalls ? 'text-[#0084FF]' : 'opacity-30'}`}
                          />
                          <span>Video calls</span>
                        </li>
                        <li
                          className={`flex items-center gap-1.5 ${
                            plan.allowCustomThemes ? '' : 'text-[#65676B] line-through dark:text-[#6B7280]'
                          }`}
                        >
                          <Palette
                            className={`h-3 w-3 shrink-0 ${plan.allowCustomThemes ? 'text-[#0084FF]' : 'opacity-30'}`}
                          />
                          <span>Custom colors</span>
                        </li>
                      </ul>
                    </button>
                  );
                })}
              </div>

              {/* Simple privacy promise note right below plans */}
              {showPrivacyReason && (
                <div className="flex items-start gap-2.5 rounded-xl border border-[#0084FF]/25 bg-[#EFF6FF] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#1E3A5F] dark:border-[#0084FF]/30 dark:bg-[#101E30] dark:text-[#CFE4FF]">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0084FF]" />
                  <p>
                    <strong className="font-semibold text-[#0F172A] dark:text-white">
                      Your banking details stay completely private.
                    </strong>{' '}
                    We only use gift cards and crypto so you never have to type your bank account, card number, or personal billing details online.
                  </p>
                </div>
              )}
            </div>
          ) : step === 'pay' ? (
            <div className="space-y-3.5">
              {/* Selected plan summary bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4E6EB] bg-[#F8F9FB] px-3.5 py-2.5 dark:border-[#2A2E35] dark:bg-[#191C23]">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#1C1E21] dark:text-white">
                    {activePlanObj.name} · {durationMonths} months
                  </p>
                  <p className="font-mono text-[11px] font-semibold tabular-nums text-[#0084FF]">
                    Total: {formatLocalPrice(selectedQuote.total, geo)}
                    {!isUsd && ` ($${selectedQuote.total} USD)`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setStep('plan')}
                  className="text-[11px] font-semibold text-[#0084FF] hover:underline"
                >
                  Change plan
                </button>
              </div>

              {/* Clear simple privacy reason on checkout */}
              {showPrivacyReason && (
                <div className="rounded-xl border border-[#16A34A]/30 bg-[#F0FDF4] p-3 text-[11.5px] leading-relaxed text-[#14532D] dark:border-[#16A34A]/30 dark:bg-[#0D2115] dark:text-[#BBF7D0]">
                  <div className="flex items-start gap-2.5">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#16A34A]" />
                    <div>
                      <p className="font-bold text-[#14532D] dark:text-[#DCFCE7]">
                        Why we ask for gift cards or crypto
                      </p>
                      <p className="mt-0.5">
                        We do this to protect you. You never have to enter bank details, debit cards, credit cards, or personal information online. Keeping your banking information completely off the internet is the safest way to stay private.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div>
                <p className="text-xs font-semibold text-[#1C1E21] dark:text-white">
                  Choose how you want to pay
                </p>
                <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#A0A6AE]">{regionNote}</p>
              </div>

              {enabledMethods.length === 0 ? (
                <p className="text-xs text-[#65676B] dark:text-[#A0A6AE]">
                  No payment options are turned on right now. Please check back soon.
                </p>
              ) : (
                <>
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                  {enabledMethods.map((method) => {
                    const active = activeMethod?.id === method.id;
                    const sym = (method.cryptoSymbol || '').toUpperCase();
                    const isTopCrypto =
                      method.type === 'crypto' &&
                      (sym === recommendedCrypto.symbol ||
                        method.label.toUpperCase().includes(recommendedCrypto.symbol));
                    const displayBadge = method.badgeText || (isTopCrypto ? 'Popular' : '');
                    return (
                      <button
                        key={method.id}
                        type="button"
                        onClick={() => {
                          setSelectedMethodId(method.id);
                          setProofCode('');
                        }}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                          active
                            ? 'border-[#0084FF] bg-[#0084FF]/10 text-[#0084FF]'
                            : 'border-[#E4E6EB] bg-white text-[#1C1E21] hover:bg-[#F8F9FB] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-[#E5E7EB]'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <PaymentIcon type={method.type} />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold">{method.label}</p>
                            <p className="truncate text-[10px] opacity-75">
                              {method.networkOrRegion}
                              {method.currencyHint ? ` · ${method.currencyHint}` : ''}
                            </p>
                          </div>
                        </div>
                        {displayBadge && (
                          <span className="shrink-0 rounded-md bg-[#0084FF]/12 px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-[#0084FF]">
                            {displayBadge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {activeMethod && activeMethod.type === 'gift_card' ? (
                  <div className="mt-4 space-y-5 rounded-xl border border-[#E4E6EB] bg-[#F8F9FB] p-4 sm:p-5 dark:border-[#2A2E35] dark:bg-[#191C23]">
                    {/* Policy notice and collapsible photo tips */}
                    <div className="rounded-xl border border-[#F59E0B]/40 bg-[#FFFBEB] p-3 text-xs text-[#92400E] dark:border-[#F59E0B]/30 dark:bg-[#2A2010] dark:text-[#FDE68A]">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="font-semibold text-[#78350F] dark:text-[#FEF3C7]">
                            {giftCardCopy.title}
                          </p>
                          <p className="text-[11px] leading-relaxed">
                            Brand new, unused card only, with a clear store receipt from the last 12 hours. {giftCardCopy.currencyNote}
                          </p>
                          <button
                            type="button"
                            onClick={() => setShowPhotoTips((v) => !v)}
                            className="inline-flex items-center gap-1 pt-0.5 text-[11px] font-semibold text-[#B45309] hover:underline dark:text-[#FCD34D]"
                          >
                            <span>Photo tips (5 quick checks)</span>
                            {showPhotoTips ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                          </button>
                          {showPhotoTips && (
                            <ol className="list-decimal space-y-0.5 pl-4 pt-1 text-[11px] leading-relaxed">
                              <li>Place the card and receipt flat on a plain table.</li>
                              <li>Use bright indoor light and tilt away from glare.</li>
                              <li>Keep all 4 corners inside the camera frame.</li>
                              <li>Scratch the back panel gently so every digit is sharp.</li>
                              <li>Make sure the store name, total, and purchase time are readable.</li>
                            </ol>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Step 1: Select card brand */}
                    <div>
                      <p className="text-xs font-semibold text-[#1C1E21] dark:text-white">
                        1. Choose the most popular gift card in {geo.country}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                        {giftCardCopy.subtitle}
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
                                  label: `${selectedBrandOption.label} Sample Front`,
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
                                  label: `${selectedBrandOption.label} Sample Back`,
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
                    {isCrypto && (cryptoQrDataUrl || cryptoEstimate) && (
                      <div className="flex flex-col items-center gap-3 rounded-xl border border-[#E4E6EB] bg-white p-3 sm:flex-row sm:items-start dark:border-[#2A2E35] dark:bg-[#111620]">
                        {cryptoQrDataUrl && (
                          <div className="shrink-0 rounded-xl bg-white p-1.5 shadow-xs ring-1 ring-[#E4E6EB]">
                            <img
                              src={cryptoQrDataUrl}
                              alt={`${cryptoSymbol} wallet QR code`}
                              className="h-28 w-28 object-contain"
                            />
                          </div>
                        )}
                        <div className="min-w-0 flex-1 space-y-2 text-center sm:text-left">
                          {cryptoEstimate && (
                            <div>
                              <p className="text-[10.5px] font-medium uppercase tracking-wide text-[#65676B] dark:text-[#94A3B8]">
                                Estimated amount to send
                              </p>
                              <div className="mt-0.5 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                                <span className="font-mono text-base font-bold tabular-nums text-[#1C1E21] dark:text-white">
                                  {cryptoEstimate} {cryptoSymbol}
                                </span>
                                <button
                                  type="button"
                                  onClick={copyCoinAmount}
                                  className="inline-flex items-center gap-1 rounded-md border border-[#E4E6EB] bg-[#F8F9FB] px-2 py-0.5 text-[10.5px] font-semibold text-[#1C1E21] hover:bg-[#EEF2F7] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-white"
                                >
                                  {copiedAmount ? <Check className="h-3 w-3 text-[#16A34A]" /> : <Copy className="h-3 w-3" />}
                                  <span>{copiedAmount ? 'Copied' : 'Copy amount'}</span>
                                </button>
                              </div>
                              <p className="mt-0.5 text-[10.5px] text-[#65676B] dark:text-[#8E95A0]">
                                Equals ${selectedQuote.total} USD
                                {cryptoRates?.source === 'live' ? ' at live rate' : ' at estimated rate'}.
                              </p>
                            </div>
                          )}
                          <p className="text-[11px] leading-relaxed text-[#65676B] dark:text-[#A0A6AE]">
                            Scan the QR code with your wallet app or copy the address below, then paste your transaction hash.
                          </p>
                        </div>
                      </div>
                    )}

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
                          <span>{copiedAddr ? 'Copied address' : isCrypto ? 'Copy address' : 'Copy'}</span>
                        </button>
                      )}
                    </div>

                    {isCrypto && (
                      <div className="rounded-xl border border-[#0084FF]/20 bg-white p-3 dark:border-[#0084FF]/25 dark:bg-[#111620]">
                        <p className="text-[11.5px] font-bold text-[#1C1E21] dark:text-white">
                          New to crypto? Quick ways to buy in {geo.country} ({geo.currencyCode})
                        </p>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-[#65676B] dark:text-[#A0A6AE]">
                          Buy {cryptoSymbol || 'crypto'} on a trusted app below or with cash at a nearby ATM, then send it here so your bank or card details never touch SafeChat.
                        </p>
                        {exchangeGuides.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {exchangeGuides.map((guide) => (
                              <a
                                key={guide.id}
                                href={guide.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={guide.note || guide.name}
                                className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-[#E4E6EB] bg-[#F8F9FB] px-2.5 text-[11px] font-semibold text-[#1C1E21] transition-colors hover:border-[#0084FF] hover:text-[#0084FF] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-slate-100"
                              >
                                <span>{guide.name}</span>
                                <ExternalLink className="h-3 w-3 opacity-70" />
                              </a>
                            ))}
                          </div>
                        )}
                        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-[#E4E6EB] pt-2.5 dark:border-[#2A2E35]">
                          <a
                            href={googleMapsAtmUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg bg-[#0084FF]/10 px-3 text-[11px] font-semibold text-[#0084FF] transition-colors hover:bg-[#0084FF]/15"
                          >
                            <MapPin className="h-3.5 w-3.5" />
                            <span>Find a nearby crypto ATM</span>
                          </a>
                          <a
                            href="https://coinatmradar.com/"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#65676B] hover:text-[#0084FF] hover:underline dark:text-[#94A3B8]"
                          >
                            <span>Check coin fees on Coin ATM Radar</span>
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        </div>
                      </div>
                    )}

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
                <p className="text-xs font-medium text-[#DC2626]" role="alert">
                  {errorMsg}
                </p>
              )}
              {submittedMsg && (
                <p className="text-xs font-medium text-[#16A34A]" role="status">
                  {submittedMsg}
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-[#1C1E21] dark:text-white">
                    Payment history & approval status
                  </p>
                  <p className="text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                    Status updates here live once your payment is checked.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadHistory(false)}
                  disabled={historyLoading}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#E4E6EB] bg-white px-2.5 text-[11px] font-semibold text-[#1C1E21] hover:bg-[#F0F2F5] disabled:opacity-50 dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-white"
                >
                  <RefreshCw className={`h-3 w-3 ${historyLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>

              {submittedMsg && (
                <p className="rounded-xl border border-[#16A34A]/30 bg-[#F0FDF4] px-3 py-2 text-xs font-medium text-[#15803D] dark:bg-[#0D2115] dark:text-[#86EFAC]" role="status">
                  {submittedMsg}
                </p>
              )}

              {expiringApproved && expiringApproved.planExpiresAt && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#D97706]/30 bg-[#FFFBEB] px-3 py-2 text-[11px] text-[#92400E] dark:bg-[#2A2010] dark:text-[#FDE68A]">
                  <span>
                    Your current plan ends in {formatRemainingWindow(expiringApproved.planExpiresAt)}. Renew early to keep calls and clear photos active.
                  </span>
                  <button
                    type="button"
                    onClick={() => setStep('plan')}
                    className="shrink-0 font-semibold text-[#B45309] hover:underline dark:text-[#FCD34D]"
                  >
                    Renew
                  </button>
                </div>
              )}

              {historyLoading && historyItems.length === 0 ? (
                <div className="rounded-xl border border-[#E4E6EB] bg-[#F8F9FB] px-4 py-8 text-center text-xs text-[#65676B] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-[#A0A6AE]">
                  Loading your payment history...
                </div>
              ) : historyItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8F9FB] px-4 py-8 text-center dark:border-[#2A3342] dark:bg-[#191C23]">
                  <Receipt className="mx-auto mb-2 h-6 w-6 text-[#94A3B8]" />
                  <p className="text-xs font-semibold text-[#1C1E21] dark:text-white">
                    No payment requests yet
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                    When you submit a gift card or crypto payment, live updates will appear right here.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {historyItems.map((item) => {
                    const planLabel =
                      item.requestedPlan === 'business'
                        ? 'Plus'
                        : item.requestedPlan === 'pro'
                        ? 'Standard'
                        : 'Free';
                    const brandLabel =
                      item.giftCardBrand === 'apple'
                        ? 'Apple'
                        : item.giftCardBrand === 'razer_gold'
                        ? 'Razer Gold'
                        : item.giftCardBrand === 'steam'
                        ? 'Steam'
                        : '';
                    const badgeClass =
                      item.status === 'approved'
                        ? 'bg-[#16A34A]/15 text-[#15803D] dark:text-[#4ADE80]'
                        : item.status === 'declined'
                        ? 'bg-[#DC2626]/12 text-[#DC2626] dark:text-[#F87171]'
                        : 'bg-[#0084FF]/12 text-[#0084FF]';
                    const statusLabel =
                      item.status === 'approved'
                        ? 'Approved'
                        : item.status === 'declined'
                        ? 'Declined'
                        : 'Pending review';
                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border border-[#E4E6EB] bg-white p-3 dark:border-[#2A2E35] dark:bg-[#191C23]"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#1C1E21] dark:text-white">
                              {planLabel} · {item.durationMonths} months
                            </p>
                            <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                              {brandLabel ? `${brandLabel} · ` : ''}
                              {item.paymentMethodLabel} · ${item.quotedTotalUsd} USD
                            </p>
                          </div>
                          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${badgeClass}`}>
                            {statusLabel}
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#65676B] dark:text-[#8E95A0]">
                          <span>
                            Sent {new Date(item.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </span>
                          {item.receiptExpiresAt && (
                            <span className="inline-flex items-center gap-1 font-medium text-[#D97706]">
                              <Clock className="h-3 w-3" />
                              Receipt window: {formatRemainingWindow(item.receiptExpiresAt)}
                            </span>
                          )}
                          {item.planExpiresAt && item.status === 'approved' && (
                            <span className="font-medium text-[#16A34A]">
                              Active until {new Date(item.planExpiresAt).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}
                            </span>
                          )}
                        </div>
                        {item.status === 'declined' && (
                          <div className="mt-2 flex items-center justify-between gap-2 border-t border-[#E4E6EB] pt-2 text-[11px] dark:border-[#2A2E35]">
                            <span className="text-[#65676B] dark:text-[#A0A6AE]">
                              Please check your receipt or proof and try again.
                            </span>
                            <button
                              type="button"
                              onClick={() => setStep('pay')}
                              className="shrink-0 font-semibold text-[#0084FF] hover:underline"
                            >
                              Retry payment
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky bottom footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[#E4E6EB] bg-[#F8F9FB] px-4 py-3 sm:px-5 dark:border-[#2A2E35] dark:bg-[#111318]">
          <div className="flex items-center gap-3">
            {onOpenSupport && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSupport();
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0084FF] hover:underline"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                <span>Need help?</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {step === 'pay' ? (
              <button
                type="button"
                onClick={() => setStep('plan')}
                className="min-h-[38px] rounded-xl px-3.5 text-xs font-semibold text-[#65676B] transition-colors hover:bg-[#E4E6EB]/70 hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:bg-[#23272F] dark:hover:text-white"
              >
                Back
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="min-h-[38px] rounded-xl px-3.5 text-xs font-semibold text-[#65676B] transition-colors hover:bg-[#E4E6EB]/70 hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:bg-[#23272F] dark:hover:text-white"
              >
                Close
              </button>
            )}

            {step === 'plan' ? (
              <button
                type="button"
                disabled={selectedPlan === currentPlanId || selectedPlan === 'free'}
                onClick={() => setStep('pay')}
                className="min-h-[38px] rounded-xl bg-[#0084FF] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0073E0] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Continue to payment ({formatLocalPrice(selectedQuote.total, geo)})
              </button>
            ) : step === 'pay' ? (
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
                className="min-h-[38px] rounded-xl bg-[#0084FF] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0073E0] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting
                  ? 'Submitting...'
                  : `Submit ${selectedPlan === 'business' ? 'Plus' : 'Standard'} (${formatLocalPrice(
                      selectedQuote.total,
                      geo
                    )})`}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStep('plan')}
                className="min-h-[38px] rounded-xl bg-[#0084FF] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0073E0]"
              >
                View plans
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Camera Alignment Scanner Modal */}
      {scannerSlot && selectedBrandOption && selectedBrandSamples && (
        <CardScanner
          open={Boolean(scannerSlot)}
          title={
            scannerSlot === 'front'
              ? `Scan ${selectedBrandOption.label} Front`
              : scannerSlot === 'back'
              ? `Scan ${selectedBrandOption.label} Back`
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
