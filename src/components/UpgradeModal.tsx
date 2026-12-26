import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import QRCode from 'qrcode';
import {
  Camera,
  Check,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Gift,
  Image as ImageIcon,
  Info,
  Landmark,
  MapPin,
  MessageCircle,
  Palette,
  Phone,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  Video,
  Wallet,
  X,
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
  GIFT_CARD_VALUE_PRESETS,
  MAX_GIFT_CARDS_PER_REQUEST,
  MIN_SUBSCRIPTION_TOTAL,
  computeGiftCardBatchSummary,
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
  creditBalanceUsd?: number;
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
    default:
      return <CreditCard className="h-4 w-4 shrink-0" />;
  }
}

function InfoButton({
  active,
  onClick,
  label,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-expanded={active}
      title={label}
      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-colors ${
        active
          ? 'border-[#0084FF] bg-[#0084FF] text-white'
          : 'border-[#D1D5DB] bg-white text-[#64748B] hover:border-[#0084FF] hover:text-[#0084FF] dark:border-[#334155] dark:bg-[#191C23] dark:text-[#94A3B8]'
      }`}
    >
      <Info className="h-3.5 w-3.5" />
    </button>
  );
}

function InfoDrawer({ open, children }: { open: boolean; children: ReactNode }) {
  if (!open) return null;
  return (
    <div className="rounded-xl border border-[#0084FF]/25 bg-[#F0F7FF] p-3 text-xs leading-relaxed text-[#1E3A5F] dark:border-[#0084FF]/30 dark:bg-[#101E30] dark:text-[#CFE4FF]">
      {children}
    </div>
  );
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
  creditBalanceUsd = 0,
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

  const [step, setStep] = useState<'plan' | 'pay' | 'status'>(initialTab);
  const [selectedPlan, setSelectedPlan] = useState<PlanId>(
    suggestedPlanId === 'free' ? 'pro' : suggestedPlanId
  );
  const [durationMonths, setDurationMonths] = useState<BillingDurationMonths>(3);
  const [selectedMethodId, setSelectedMethodId] = useState<string>(enabledMethods[0]?.id ?? '');
  const [proofCode, setProofCode] = useState('');
  const [exactAmountConfirmed, setExactAmountConfirmed] = useState(false);
  const [note, setNote] = useState('');
  const [showNoteField, setShowNoteField] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [copiedAmount, setCopiedAmount] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [redeemingCredit, setRedeemingCredit] = useState(false);
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Collapsible info drawers — keeps the checkout clean & uncluttered
  const [openInfo, setOpenInfo] = useState<
    null | 'header' | 'exact' | 'samples' | 'crypto_help' | 'privacy'
  >(null);

  // Payment history & live approval status
  const [historyItems, setHistoryItems] = useState<UserUpgradeHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Crypto live rates & QR code
  const [cryptoRates, setCryptoRates] = useState<CryptoRatesResponse | null>(null);
  const [cryptoQrDataUrl, setCryptoQrDataUrl] = useState('');

  // Gift card proof uploads (supports combining up to 4 cards with declared values)
  type DraftGiftCard = {
    id: string;
    brand: GiftCardBrand | '';
    valueUsd: string;
    cardFrontImage: string;
    cardBackImage: string;
    receiptImage: string;
  };
  const makeDraftCard = (defaultValue = ''): DraftGiftCard => ({
    id: `card-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    brand: '',
    valueUsd: defaultValue,
    cardFrontImage: '',
    cardBackImage: '',
    receiptImage: '',
  });
  const [giftCardDrafts, setGiftCardDrafts] = useState<DraftGiftCard[]>(() => [makeDraftCard('50')]);
  const [giftCardPolicyAccepted, setGiftCardPolicyAccepted] = useState(false);
  const [scannerTarget, setScannerTarget] = useState<{
    cardIndex: number;
    slot: 'front' | 'back' | 'receipt';
  } | null>(null);
  const [uploadingTarget, setUploadingTarget] = useState<{
    cardIndex: number;
    slot: 'front' | 'back' | 'receipt';
  } | null>(null);
  const [previewSample, setPreviewSample] = useState<{ src: string; label: string } | null>(null);
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Inline replacement flow for rejected gift cards on the Status tab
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
    setErrorMsg(null);
    try {
      const compressed = await compressProofImageFile(file, 360);
      setResubmitTarget((prev) => {
        if (!prev) return null;
        const nextCards = prev.cards.map((c, i) => (i === cardIdx ? { ...c, [slot]: compressed } : c));
        return { ...prev, cards: nextCards };
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load replacement photo.');
    }
  }

  async function handleResubmitSubmit() {
    if (!resubmitTarget || !sessionToken) return;
    for (let i = 0; i < resubmitTarget.cards.length; i += 1) {
      const c = resubmitTarget.cards[i];
      const val = Number(c.valueUsd);
      if (!Number.isFinite(val) || val < 5 || val > 5000) {
        setErrorMsg(`Replacement card #${i + 1}: enter a valid value between $5 and $5,000.`);
        return;
      }
      if (!c.cardFrontImage || !c.cardBackImage || !c.receiptImage) {
        setErrorMsg(`Replacement card #${i + 1}: upload Front, Back, and Receipt photos.`);
        return;
      }
    }
    setResubmitBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/upgrades/${encodeURIComponent(resubmitTarget.requestId)}/resubmit`, {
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
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not resubmit replacement cards.');
      }
      if (Array.isArray(data.requests)) {
        setHistoryItems(data.requests as UserUpgradeHistoryItem[]);
        onHistorySync?.(data.requests as UserUpgradeHistoryItem[]);
      }
      setResubmitTarget(null);
      setSubmittedMsg('Replacement gift card submitted for review.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not resubmit replacement cards.');
    } finally {
      setResubmitBusy(false);
    }
  }

  const toggleInfo = (key: NonNullable<typeof openInfo>) =>
    setOpenInfo((prev) => (prev === key ? null : key));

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
        // silent retry next cycle
      } finally {
        if (!quiet) setHistoryLoading(false);
      }
    },
    [sessionToken, onHistorySync]
  );

  useEffect(() => {
    if (open) {
      setStep(initialTab);
      setExactAmountConfirmed(false);
      setOpenInfo(null);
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
    }
  }, [enabledMethods, selectedMethodId, geo.regionGroup]);

  const activeMethod = enabledMethods.find((m) => m.id === selectedMethodId) ?? enabledMethods[0] ?? null;
  const isGiftCard = activeMethod?.type === 'gift_card';
  const isCrypto = activeMethod?.type === 'crypto';
  const activePlanObj = config.plans.find((p) => p.id === selectedPlan) ?? config.plans[1] ?? config.plans[0];
  const selectedQuote = getPlanTermQuote(activePlanObj, durationMonths);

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
      width: 176,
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

  const primaryBrand = giftCardDrafts[0]?.brand || '';
  const selectedBrandOption = primaryBrand
    ? GIFT_CARD_BRAND_OPTIONS.find((b) => b.id === primaryBrand) ?? null
    : null;
  const selectedBrandSamples = primaryBrand ? GIFT_CARD_SAMPLE_IMAGES[primaryBrand] : null;
  const batchSummary = computeGiftCardBatchSummary(
    giftCardDrafts.map((c) => ({ valueUsd: Number(c.valueUsd) })),
    selectedQuote.total
  );
  const pendingCount = historyItems.filter((r) => r.status === 'pending').length;
  const expiringApproved = historyItems.find(
    (r) =>
      r.status === 'approved' &&
      r.planExpiresAt &&
      r.planExpiresAt > Date.now() &&
      r.planExpiresAt - Date.now() <= 7 * 24 * 60 * 60 * 1000
  );
  const hasStatusNotice = pendingCount > 0 || Boolean(expiringApproved);
  const showPrivacyReason =
    geo.regionGroup === 'us' || (geo.regionGroup !== 'asia' && geo.regionGroup !== 'russia');

  function copyInstructions() {
    const value = isCrypto && cryptoAddress ? cryptoAddress : activeMethod?.instructions || '';
    if (!value) return;
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedAddr(true);
    setTimeout(() => setCopiedAddr(false), 1600);
  }

  function copyCoinAmount() {
    if (!cryptoEstimate) return;
    navigator.clipboard?.writeText(cryptoEstimate).catch(() => {});
    setCopiedAmount(true);
    setTimeout(() => setCopiedAmount(false), 1600);
  }

  function updateCardDraft(cardIndex: number, patch: Partial<DraftGiftCard>) {
    setGiftCardDrafts((prev) =>
      prev.map((c, idx) => (idx === cardIndex ? { ...c, ...patch } : c))
    );
    setErrorMsg(null);
  }

  function setCardSlotImage(
    cardIndex: number,
    slot: 'front' | 'back' | 'receipt',
    dataUrl: string
  ) {
    if (slot === 'front') updateCardDraft(cardIndex, { cardFrontImage: dataUrl });
    else if (slot === 'back') updateCardDraft(cardIndex, { cardBackImage: dataUrl });
    else updateCardDraft(cardIndex, { receiptImage: dataUrl });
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
    setErrorMsg(null);
    try {
      const compressed = await compressProofImageFile(file, 360);
      setCardSlotImage(cardIndex, slot, compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load photo.');
    } finally {
      setUploadingTarget(null);
    }
  }

  function addGiftCardRow() {
    if (giftCardDrafts.length >= MAX_GIFT_CARDS_PER_REQUEST) return;
    const suggested = batchSummary.remainingUsd > 0 ? String(Math.ceil(batchSummary.remainingUsd / 25) * 25) : '50';
    setGiftCardDrafts((prev) => [...prev, makeDraftCard(suggested)]);
    setErrorMsg(null);
  }

  function removeGiftCardRow(cardIndex: number) {
    setGiftCardDrafts((prev) => (prev.length <= 1 ? prev : prev.filter((_, idx) => idx !== cardIndex)));
    setErrorMsg(null);
  }

  const allGiftCardsValid =
    giftCardDrafts.length > 0 &&
    giftCardDrafts.every(
      (c) =>
        Boolean(c.brand) &&
        Number.isFinite(Number(c.valueUsd)) &&
        Number(c.valueUsd) >= 5 &&
        Boolean(c.cardFrontImage && c.cardBackImage && c.receiptImage)
    );

  async function handleSubmit() {
    if (!activeMethod) {
      setErrorMsg('No payment options right now.');
      return;
    }
    if (activeMethod.type === 'gift_card') {
      for (let i = 0; i < giftCardDrafts.length; i += 1) {
        const c = giftCardDrafts[i];
        const prefix = giftCardDrafts.length > 1 ? `Card #${i + 1}: ` : '';
        if (!c.brand) return setErrorMsg(`${prefix}Pick Apple, Razer Gold, or Steam.`);
        const val = Number(c.valueUsd);
        if (!Number.isFinite(val) || val < 5 || val > 5000) {
          return setErrorMsg(`${prefix}Enter a valid card value ($5–$5,000).`);
        }
        if (!c.cardFrontImage || !c.cardBackImage || !c.receiptImage) {
          return setErrorMsg(`${prefix}Add all 3 photos: front, back, and receipt.`);
        }
      }
      if (!batchSummary.meetsTotal) {
        return setErrorMsg(
          `Cards total $${batchSummary.totalDeclaredUsd} — add $${batchSummary.remainingUsd} more (use "+ Add another card").`
        );
      }
      if (!giftCardPolicyAccepted) {
        return setErrorMsg('Please confirm the card checkbox.');
      }
    } else {
      if (activeMethod.requiresProofCode && !proofCode.trim()) {
        return setErrorMsg(`Enter your ${activeMethod.proofLabel}.`);
      }
      if (!exactAmountConfirmed) {
        return setErrorMsg('Please confirm the exact amount.');
      }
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
        const serializedCards = giftCardDrafts.map((c) => ({
          brand: c.brand,
          valueUsd: Number(c.valueUsd),
          cardFrontImage: c.cardFrontImage,
          cardBackImage: c.cardBackImage,
          receiptImage: c.receiptImage,
        }));
        payload.giftCards = serializedCards;
        payload.giftCardBrand = serializedCards[0].brand;
        payload.cardFrontImage = serializedCards[0].cardFrontImage;
        payload.cardBackImage = serializedCards[0].cardBackImage;
        payload.receiptImage = serializedCards[0].receiptImage;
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
        setErrorMsg(data.error || 'Could not submit payment.');
        return;
      }
      setSubmittedMsg('Submitted! We will unlock your plan once checked.');
      setProofCode('');
      setGiftCardDrafts([makeDraftCard(String(selectedQuote.total))]);
      setGiftCardPolicyAccepted(false);
      setExactAmountConfirmed(false);
      setNote('');
      setShowNoteField(false);
      setOpenInfo(null);
      void loadHistory(true);
      setStep('status');
    } catch {
      setErrorMsg('Network error. Try again.');
    } finally {
      setSubmitting(false);
    }
  }

  const canSubmit =
    !submitting &&
    Boolean(activeMethod) &&
    selectedPlan !== currentPlanId &&
    selectedPlan !== 'free' &&
    (isGiftCard
      ? Boolean(allGiftCardsValid && batchSummary.meetsTotal && giftCardPolicyAccepted)
      : exactAmountConfirmed && (!activeMethod?.requiresProofCode || Boolean(proofCode.trim())));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-2.5 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upgrade-modal-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#E4E6EB] bg-white shadow-2xl dark:border-[#2A2E35] dark:bg-[#14171D]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Minimal sticky header */}
        <div className="shrink-0 border-b border-[#E4E6EB] bg-white px-4 py-3 dark:border-[#2A2E35] dark:bg-[#14171D]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <h2
                id="upgrade-modal-title"
                className="truncate font-display text-base font-bold text-[#1C1E21] dark:text-white"
              >
                {step === 'status' ? 'Payment status' : step === 'pay' ? 'Checkout' : 'Upgrade'}
              </h2>
              <InfoButton
                active={openInfo === 'header'}
                onClick={() => toggleInfo('header')}
                label="About billing and privacy"
              />
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#A0A6AE] dark:hover:bg-[#23272F]"
              aria-label="Close"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>

          {openInfo === 'header' && (
            <div className="mt-2.5">
              <InfoDrawer open>
                <p>
                  <strong>{geo.country} · {geo.currencyCode}</strong>
                  {geo.city ? ` (${geo.city})` : ''} · Min {formatLocalPrice(MIN_SUBSCRIPTION_TOTAL, geo)}
                  {isUsd ? '' : ` ($${MIN_SUBSCRIPTION_TOTAL} USD)`}.
                </p>
                {reason && <p className="mt-1">{reason}</p>}
                {showPrivacyReason && (
                  <p className="mt-1 flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0084FF]" />
                    <span>No bank or card numbers required.</span>
                  </p>
                )}
              </InfoDrawer>
            </div>
          )}

          {creditBalanceUsd > 0 && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#16A34A]/12 px-2.5 py-1.5 text-[11px] font-semibold text-[#15803D] dark:text-[#4ADE80]">
              <span className="inline-flex items-center gap-1.5">
                <Wallet className="h-3.5 w-3.5" />
                <span>Account credit: ${creditBalanceUsd.toFixed(2)} USD</span>
              </span>
              {selectedPlan !== 'free' &&
                selectedPlan !== currentPlanId &&
                creditBalanceUsd >= selectedQuote.total && (
                  <button
                    type="button"
                    disabled={redeemingCredit}
                    onClick={async () => {
                      if (!sessionToken) return;
                      setRedeemingCredit(true);
                      setErrorMsg(null);
                      try {
                        const res = await fetch('/api/upgrades/redeem-credit', {
                          method: 'POST',
                          credentials: 'same-origin',
                          headers: {
                            'Content-Type': 'application/json',
                            'X-Requested-With': 'SafeChat',
                            Authorization: `Bearer ${sessionToken}`,
                          },
                          body: JSON.stringify({
                            requestedPlan: selectedPlan,
                            durationMonths,
                            roomId,
                          }),
                        });
                        const data = await res.json().catch(() => ({}));
                        if (!res.ok) {
                          throw new Error(data.error || 'Could not redeem credit.');
                        }
                        setSubmittedMsg(
                          `Unlocked ${selectedPlan === 'business' ? 'Plus' : 'Standard'} (${durationMonths}m) instantly using $${selectedQuote.total.toFixed(2)} credit!`
                        );
                        setStep('status');
                      } catch (err) {
                        setErrorMsg(err instanceof Error ? err.message : 'Could not redeem credit.');
                      } finally {
                        setRedeemingCredit(false);
                      }
                    }}
                    className="rounded-md bg-[#16A34A] px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
                  >
                    {redeemingCredit ? 'Redeeming...' : `Redeem $${selectedQuote.total.toFixed(2)} · Unlock now`}
                  </button>
                )}
            </div>
          )}

          {/* Clean 3-tab switcher */}
          <div className="mt-2.5 grid grid-cols-3 gap-1 rounded-xl bg-[#F0F2F5] p-1 dark:bg-[#1D2129]">
            {([
              { id: 'plan' as const, label: 'Plans' },
              { id: 'pay' as const, label: 'Pay', disabled: selectedPlan === 'free' || selectedPlan === currentPlanId },
              { id: 'status' as const, label: 'Status' },
            ]).map((tab) => (
              <button
                key={tab.id}
                type="button"
                disabled={tab.disabled}
                onClick={() => {
                  setErrorMsg(null);
                  setOpenInfo(null);
                  setStep(tab.id);
                  if (tab.id === 'status') void loadHistory(false);
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-colors disabled:opacity-40 ${
                  step === tab.id
                    ? 'bg-white text-[#1C1E21] shadow-xs dark:bg-[#2A2F3A] dark:text-white'
                    : 'text-[#65676B] hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:text-white'
                }`}
              >
                <span>{tab.label}</span>
                {tab.id === 'status' && hasStatusNotice && (
                  <span
                    className={`h-2 w-2 rounded-full ${pendingCount > 0 ? 'bg-[#0084FF]' : 'bg-[#D97706]'}`}
                  />
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="safechat-scroll flex-1 overflow-y-auto px-4 py-3.5">
          {step === 'plan' && (
            <div className="space-y-3">
              {/* Compact Term Selector */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#65676B] dark:text-[#A0A6AE]">
                  Billing cycle
                </span>
                <div className="inline-flex rounded-xl bg-[#F0F2F5] p-0.5 dark:bg-[#1D2129]">
                  {BILLING_DURATIONS.map((months) => {
                    const active = durationMonths === months;
                    const q = getPlanTermQuote(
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
                        className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-white text-[#1C1E21] shadow-xs dark:bg-[#2A2F3A] dark:text-white'
                            : 'text-[#65676B] hover:text-[#1C1E21] dark:text-[#A0A6AE]'
                        }`}
                      >
                        <span>{months}m</span>
                        {q.discountPercent > 0 && (
                          <span className="text-[10px] font-bold text-[#16A34A]">-{q.discountPercent}%</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Clean Plan Cards */}
              <div className="space-y-2">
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
                      className={`flex w-full items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition-all ${
                        isSelected && selectable
                          ? 'border-[#0084FF] bg-[#0084FF]/6 ring-2 ring-[#0084FF]/15 dark:bg-[#0084FF]/12'
                          : 'border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#191C23]'
                      } ${selectable ? 'cursor-pointer hover:border-[#0084FF]/60' : 'cursor-default opacity-70'}`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                            {plan.name}
                          </span>
                          {isCurrent && (
                            <span className="text-[10px] font-semibold text-[#16A34A]">Current</span>
                          )}
                          {!isCurrent && quote.discountPercent > 0 && (
                            <span className="text-[10px] font-semibold text-[#16A34A]">
                              Save {formatLocalPrice(quote.savings, geo)}
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                          <span className="inline-flex items-center gap-1">
                            <MessageCircle className="h-3 w-3 text-[#0084FF]" />
                            {plan.dailyMessageLimit === 0 ? 'Unlimited' : `${plan.dailyMessageLimit}/day`}
                          </span>
                          {plan.allowImages && (
                            <span className="inline-flex items-center gap-1">
                              <ImageIcon className="h-3 w-3 text-[#0084FF]" />
                              Photos
                            </span>
                          )}
                          {plan.allowVoiceCalls && (
                            <span className="inline-flex items-center gap-1">
                              <Phone className="h-3 w-3 text-[#0084FF]" />
                              Voice
                            </span>
                          )}
                          {plan.allowVideoCalls && (
                            <span className="inline-flex items-center gap-1">
                              <Video className="h-3 w-3 text-[#0084FF]" />
                              Video
                            </span>
                          )}
                          {plan.allowCustomThemes && (
                            <span className="inline-flex items-center gap-1">
                              <Palette className="h-3 w-3 text-[#0084FF]" />
                              Themes
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="shrink-0 text-right font-mono tabular-nums">
                        <div className="text-base font-bold text-[#1C1E21] dark:text-white">
                          {plan.id === 'free' ? formatLocalPrice(0, geo) : formatLocalPrice(quote.total, geo)}
                        </div>
                        <div className="text-[10px] text-[#65676B] dark:text-[#A0A6AE]">
                          {plan.id === 'free' ? 'Free' : `${durationMonths} mo`}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 'pay' && (
            <div className="space-y-3">
              {/* Compact Price Summary Bar */}
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E4E6EB] bg-[#F8F9FB] px-3 py-2.5 dark:border-[#2A2E35] dark:bg-[#191C23]">
                <div className="min-w-0">
                  <span className="text-xs font-bold text-[#1C1E21] dark:text-white">
                    {activePlanObj.name} · {durationMonths}m
                  </span>
                  <span className="mx-1.5 text-[#CBD5E1]">·</span>
                  <span className="font-mono text-xs font-bold tabular-nums text-[#0084FF]">
                    {formatLocalPrice(selectedQuote.total, geo)}
                    {!isUsd && ` ($${selectedQuote.total})`}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <InfoButton
                    active={openInfo === 'exact'}
                    onClick={() => toggleInfo('exact')}
                    label="Payment amount rule"
                  />
                  <button
                    type="button"
                    onClick={() => setStep('plan')}
                    className="text-xs font-semibold text-[#0084FF] hover:underline"
                  >
                    Change
                  </button>
                </div>
              </div>

              <InfoDrawer open={openInfo === 'exact'}>
                <p>
                  {isGiftCard ? (
                    <>
                      Plan totals match standard gift card values (<strong>$50</strong>, <strong>$100</strong>,{' '}
                      <strong>$150</strong>). Use a card for{' '}
                      <strong>{formatLocalPrice(selectedQuote.total, geo)}</strong>
                      {!isUsd ? ` ($${selectedQuote.total} USD)` : ''} or the next standard value up—lower amounts delay manual review.
                    </>
                  ) : (
                    <>
                      Send <strong>{formatLocalPrice(selectedQuote.total, geo)}</strong>
                      {!isUsd ? ` ($${selectedQuote.total} USD)` : ''}. Lower amounts delay manual review.
                    </>
                  )}
                </p>
                {showPrivacyReason && (
                  <p className="mt-1">Gift cards and crypto keep your bank details private.</p>
                )}
              </InfoDrawer>

              {/* Method Picker */}
              {enabledMethods.length === 0 ? (
                <p className="py-4 text-center text-xs text-[#65676B]">No payment methods available right now.</p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {enabledMethods.map((method) => {
                    const active = activeMethod?.id === method.id;
                    return (
                      <button
                        key={method.id}
                        type="button"
                        onClick={() => {
                          setSelectedMethodId(method.id);
                          setProofCode('');
                          setExactAmountConfirmed(false);
                          setErrorMsg(null);
                        }}
                        className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                          active
                            ? 'border-[#0084FF] bg-[#0084FF]/10 text-[#0084FF]'
                            : 'border-[#E4E6EB] bg-white text-[#1C1E21] hover:bg-[#F8F9FB] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-[#E5E7EB]'
                        }`}
                      >
                        <PaymentIcon type={method.type} />
                        <span className="min-w-0 flex-1 truncate text-xs font-semibold">{method.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* GIFT CARD — supports combining up to 4 cards with declared values */}
              {activeMethod && isGiftCard && (
                <div className="space-y-3 rounded-xl border border-[#E4E6EB] bg-[#F8F9FB] p-3 dark:border-[#2A2E35] dark:bg-[#191C23]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#1C1E21] dark:text-white">
                      1. Add gift card(s) &amp; values
                    </span>
                    <InfoButton
                      active={openInfo === 'samples'}
                      onClick={() => toggleInfo('samples')}
                      label="View sample photos and photo tips"
                    />
                  </div>

                  {/* Running total progress bar */}
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                      batchSummary.meetsTotal
                        ? 'border-[#16A34A]/40 bg-[#16A34A]/10 text-[#15803D] dark:text-[#4ADE80]'
                        : 'border-[#D97706]/40 bg-[#D97706]/10 text-[#B45309] dark:text-[#FBBF24]'
                    }`}
                  >
                    <span className="font-semibold">
                      Entered: <span className="font-mono">${batchSummary.totalDeclaredUsd}</span> /{' '}
                      <span className="font-mono">${selectedQuote.total}</span> needed
                    </span>
                    <span className="text-[11px] font-medium">
                      {batchSummary.meetsTotal
                        ? batchSummary.overpaymentUsd > 0
                          ? `Covers plan (+$${batchSummary.overpaymentUsd} over)`
                          : 'Matches plan total'
                        : `Add $${batchSummary.remainingUsd} more`}
                    </span>
                  </div>

                  <InfoDrawer open={openInfo === 'samples'}>
                    <p className="font-semibold">Quick tips</p>
                    <p className="mt-0.5">
                      {giftCardCopy.currencyNote} You can combine up to {MAX_GIFT_CARDS_PER_REQUEST} standard cards (e.g. two $50 cards for $100). Receipt must be within 12 hours.
                    </p>
                    {selectedBrandOption && selectedBrandSamples && (
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewSample({
                              src: selectedBrandSamples.front,
                              label: `${selectedBrandOption.label} front sample`,
                            })
                          }
                          className="relative overflow-hidden rounded-lg border border-[#0084FF]/20 bg-white"
                        >
                          <img src={selectedBrandSamples.front} alt="Front sample" className="aspect-[3/2] w-full object-cover" />
                          <span className="flex items-center justify-between px-2 py-1 text-[10px] font-semibold text-[#0F172A]">
                            <span>Front</span>
                            <ZoomIn className="h-3 w-3" />
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewSample({
                              src: selectedBrandSamples.back,
                              label: `${selectedBrandOption.label} back sample`,
                            })
                          }
                          className="relative overflow-hidden rounded-lg border border-[#0084FF]/20 bg-white"
                        >
                          <img src={selectedBrandSamples.back} alt="Back sample" className="aspect-[3/2] w-full object-cover" />
                          <span className="flex items-center justify-between px-2 py-1 text-[10px] font-semibold text-[#0F172A]">
                            <span>Back</span>
                            <ZoomIn className="h-3 w-3" />
                          </span>
                        </button>
                      </div>
                    )}
                  </InfoDrawer>

                  {/* Card rows */}
                  <div className="space-y-2.5">
                    {giftCardDrafts.map((card, cardIndex) => (
                      <div
                        key={card.id}
                        className="space-y-2.5 rounded-xl border border-[#E4E6EB] bg-white p-2.5 dark:border-[#2A2E35] dark:bg-[#111620]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-[#1C1E21] dark:text-white">
                            Card #{cardIndex + 1}
                          </span>
                          {giftCardDrafts.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeGiftCardRow(cardIndex)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#DC2626] hover:underline"
                            >
                              <Trash2 className="h-3 w-3" /> Remove
                            </button>
                          )}
                        </div>

                        {/* Brand selector */}
                        <div className="grid grid-cols-3 gap-1.5">
                          {GIFT_CARD_BRAND_OPTIONS.map((brand) => {
                            const selected = card.brand === brand.id;
                            const sample = GIFT_CARD_SAMPLE_IMAGES[brand.id];
                            return (
                              <button
                                key={brand.id}
                                type="button"
                                onClick={() => updateCardDraft(cardIndex, { brand: brand.id })}
                                className={`overflow-hidden rounded-lg border text-left transition-all ${
                                  selected
                                    ? 'border-[#0084FF] ring-2 ring-[#0084FF]/20'
                                    : 'border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#191C23]'
                                }`}
                              >
                                <div className="relative aspect-[3/2] w-full overflow-hidden bg-[#EEF1F5] dark:bg-[#0B0E14]">
                                  <img
                                    src={sample.front}
                                    alt={brand.label}
                                    className="h-full w-full object-cover"
                                  />
                                  {selected && (
                                    <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#0084FF] text-white">
                                      <Check className="h-2.5 w-2.5" />
                                    </span>
                                  )}
                                </div>
                                <p className="truncate px-1.5 py-1 text-center text-[10.5px] font-bold text-[#1C1E21] dark:text-white">
                                  {brand.label.replace(' Gift Card', '')}
                                </p>
                              </button>
                            );
                          })}
                        </div>

                        {/* Card value presets + custom input */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10.5px] font-semibold text-[#65676B] dark:text-[#A0A6AE]">
                              Card face value (USD)
                            </span>
                            <div className="relative w-24">
                              <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs text-[#65676B]">$</span>
                              <input
                                type="number"
                                min={5}
                                max={5000}
                                value={card.valueUsd}
                                onChange={(e) => updateCardDraft(cardIndex, { valueUsd: e.target.value })}
                                placeholder="50"
                                aria-label={`Card ${cardIndex + 1} value in USD`}
                                className="min-h-[30px] w-full rounded-lg border border-[#E4E6EB] bg-[#F8F9FB] pl-5 pr-2 font-mono text-xs text-[#1C1E21] outline-none focus:border-[#0084FF] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-white"
                              />
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {GIFT_CARD_VALUE_PRESETS.map((preset) => {
                              const active = Number(card.valueUsd) === preset;
                              return (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() => updateCardDraft(cardIndex, { valueUsd: String(preset) })}
                                  className={`rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-semibold transition-colors ${
                                    active
                                      ? 'border-[#0084FF] bg-[#0084FF] text-white'
                                      : 'border-[#E4E6EB] bg-[#F8F9FB] text-[#1C1E21] hover:border-[#0084FF]/50 dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-slate-200'
                                  }`}
                                >
                                  ${preset}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* 3 photos per card */}
                        {card.brand && (
                          <div className="grid grid-cols-3 gap-1.5">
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
                                  className={`flex flex-col rounded-lg border p-1.5 ${
                                    done
                                      ? 'border-[#16A34A]/50 bg-[#16A34A]/5'
                                      : 'border-[#E4E6EB] bg-[#F8F9FB] dark:border-[#2A2E35] dark:bg-[#191C23]'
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
                                  <div className="mb-1 flex items-center justify-between gap-1">
                                    <span className="truncate text-[10px] font-semibold text-[#1C1E21] dark:text-white">
                                      {item.label}
                                    </span>
                                    {done && (
                                      <button
                                        type="button"
                                        onClick={() => setCardSlotImage(cardIndex, item.slot, '')}
                                        aria-label={`Remove card ${cardIndex + 1} ${item.label}`}
                                        className="text-[#DC2626]"
                                      >
                                        <Trash2 className="h-3 w-3" />
                                      </button>
                                    )}
                                  </div>
                                  {item.image ? (
                                    <img
                                      src={item.image}
                                      alt={`Card ${cardIndex + 1} ${item.label}`}
                                      className="aspect-[4/3] w-full rounded object-cover"
                                    />
                                  ) : (
                                    <div className="flex aspect-[4/3] items-center justify-center rounded border border-dashed border-[#CBD5E1] bg-white dark:border-[#334155] dark:bg-[#0B0E14]">
                                      <Camera className="h-3.5 w-3.5 text-[#94A3B8]" />
                                    </div>
                                  )}
                                  <div className="mt-1 flex gap-1">
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => setScannerTarget({ cardIndex, slot: item.slot })}
                                      className="flex h-6 flex-1 items-center justify-center rounded bg-[#0084FF] text-white"
                                      title={`Scan card ${cardIndex + 1} ${item.label}`}
                                      aria-label={`Scan card ${cardIndex + 1} ${item.label}`}
                                    >
                                      <Camera className="h-3 w-3" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => fileInputRefs.current[key]?.click()}
                                      className="flex h-6 flex-1 items-center justify-center rounded border border-[#E4E6EB] bg-white text-[#1C1E21] dark:border-[#334155] dark:bg-[#111620] dark:text-white"
                                      title={`Upload card ${cardIndex + 1} ${item.label}`}
                                      aria-label={`Upload card ${cardIndex + 1} ${item.label}`}
                                    >
                                      <Upload className="h-3 w-3" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {giftCardDrafts.length < MAX_GIFT_CARDS_PER_REQUEST && (
                    <button
                      type="button"
                      onClick={addGiftCardRow}
                      className="flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#0084FF]/60 bg-white px-3 text-xs font-semibold text-[#0084FF] hover:bg-[#0084FF]/5 dark:bg-[#111620]"
                    >
                      + Add another card ({giftCardDrafts.length}/{MAX_GIFT_CARDS_PER_REQUEST})
                    </button>
                  )}

                  <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs text-[#1C1E21] dark:bg-[#111620] dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={giftCardPolicyAccepted}
                      onChange={(e) => {
                        setGiftCardPolicyAccepted(e.target.checked);
                        setErrorMsg(null);
                      }}
                      className="h-4 w-4 shrink-0 accent-[#0084FF]"
                    />
                    <span>
                      New unused card(s) totaling ${batchSummary.totalDeclaredUsd || selectedQuote.total}+, receipt ≤ 12h
                    </span>
                  </label>
                </div>
              )}

              {/* CRYPTO / OTHER — calm, guided 3-step card with details tucked behind info button */}
              {activeMethod && !isGiftCard && (
                <div className="space-y-3 rounded-xl border border-[#E4E6EB] bg-[#F8F9FB] p-3.5 dark:border-[#2A2E35] dark:bg-[#191C23]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-[#1C1E21] dark:text-white">
                        {activeMethod.label}
                      </p>
                      {activeMethod.networkOrRegion && (
                        <p className="truncate text-[11px] font-medium text-[#0084FF]">
                          Network: {activeMethod.networkOrRegion}
                        </p>
                      )}
                    </div>
                    {isCrypto && (
                      <InfoButton
                        active={openInfo === 'crypto_help'}
                        onClick={() => toggleInfo('crypto_help')}
                        label="Where to buy crypto and sending tips"
                      />
                    )}
                  </div>

                  {isCrypto && (
                    <InfoDrawer open={openInfo === 'crypto_help'}>
                      <p className="font-semibold">Need {cryptoSymbol || 'crypto'}? Buy in {geo.country}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {exchangeGuides.map((guide) => (
                          <a
                            key={guide.id}
                            href={guide.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-[#0084FF]/25 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] hover:text-[#0084FF]"
                          >
                            <span>{guide.name}</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ))}
                        <a
                          href={googleMapsAtmUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0084FF] px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          <MapPin className="h-3 w-3" />
                          <span>Nearby ATM</span>
                        </a>
                      </div>
                      <p className="mt-2 text-[11px] opacity-80">
                        Always select the matching network ({activeMethod.networkOrRegion || cryptoSymbol || 'listed above'}) before sending.
                      </p>
                    </InfoDrawer>
                  )}

                  {/* Step 1: Exact amount */}
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E4E6EB] bg-white px-3 py-2.5 dark:border-[#2A2E35] dark:bg-[#111620]">
                    <div className="min-w-0">
                      <p className="text-[10.5px] font-semibold uppercase tracking-wide text-[#65676B] dark:text-[#94A3B8]">
                        1. Send exact amount
                      </p>
                      <p className="truncate font-mono text-base font-bold tabular-nums text-[#1C1E21] dark:text-white">
                        {isCrypto && cryptoEstimate
                          ? `${cryptoEstimate} ${cryptoSymbol}`
                          : `$${selectedQuote.total} USD`}
                      </p>
                    </div>
                    {isCrypto && cryptoEstimate && (
                      <button
                        type="button"
                        onClick={copyCoinAmount}
                        className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg bg-[#F0F2F5] px-3 text-xs font-semibold text-[#1C1E21] transition-colors hover:bg-[#E4E6EB] dark:bg-[#1D2129] dark:text-white"
                      >
                        {copiedAmount ? <Check className="h-3.5 w-3.5 text-[#16A34A]" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedAmount ? 'Copied' : 'Copy'}</span>
                      </button>
                    )}
                  </div>

                  {/* Step 2: Scannable QR & full readable wallet address */}
                  <div className="space-y-2.5 rounded-xl border border-[#E4E6EB] bg-white p-3 dark:border-[#2A2E35] dark:bg-[#111620]">
                    <p className="text-[10.5px] font-semibold uppercase tracking-wide text-[#65676B] dark:text-[#94A3B8]">
                      2. To this {isCrypto ? 'wallet address' : 'destination'}
                    </p>
                    {isCrypto && cryptoQrDataUrl && (
                      <div className="flex justify-center py-1">
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewSample({
                              src: cryptoQrDataUrl,
                              label: `${activeMethod.label} QR`,
                            })
                          }
                          className="group relative rounded-xl bg-white p-2 ring-1 ring-[#E4E6EB] transition-shadow hover:shadow-md"
                          aria-label="Enlarge wallet QR code"
                        >
                          <img
                            src={cryptoQrDataUrl}
                            alt="Wallet QR"
                            className="h-32 w-32 rounded-lg bg-white"
                          />
                          <span className="mt-1 flex items-center justify-center gap-1 text-[10px] font-semibold text-[#64748B]">
                            <ZoomIn className="h-3 w-3" />
                            Tap to enlarge
                          </span>
                        </button>
                      </div>
                    )}
                    <p className="select-all break-all rounded-lg bg-[#F5F6F8] px-2.5 py-2 font-mono text-[11.5px] leading-snug text-[#1C1E21] dark:bg-[#191C23] dark:text-[#E2E8F0]">
                      {isCrypto && cryptoAddress ? cryptoAddress : activeMethod.instructions || 'Not configured'}
                    </p>
                    {activeMethod.instructions && (
                      <button
                        type="button"
                        onClick={copyInstructions}
                        className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#0084FF] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#0073E0]"
                      >
                        {copiedAddr ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedAddr ? 'Address copied' : isCrypto ? 'Copy wallet address' : 'Copy details'}</span>
                      </button>
                    )}
                  </div>

                  {/* Step 3: Paste proof */}
                  <div className="space-y-2 rounded-xl border border-[#E4E6EB] bg-white p-3 dark:border-[#2A2E35] dark:bg-[#111620]">
                    <label
                      htmlFor="upgrade-proof"
                      className="block text-[10.5px] font-semibold uppercase tracking-wide text-[#65676B] dark:text-[#94A3B8]"
                    >
                      3. Paste payment proof
                    </label>
                    <input
                      id="upgrade-proof"
                      type="text"
                      value={proofCode}
                      onChange={(e) => {
                        setProofCode(e.target.value);
                        setErrorMsg(null);
                      }}
                      maxLength={200}
                      placeholder={activeMethod.proofLabel || 'Paste transaction ID / hash'}
                      className="min-h-[40px] w-full rounded-xl border border-[#E4E6EB] bg-[#F8F9FB] px-3 font-mono text-xs text-[#1C1E21] outline-none focus:border-[#0084FF] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-white"
                    />
                    <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-xs text-[#1C1E21] dark:text-slate-200">
                      <input
                        type="checkbox"
                        checked={exactAmountConfirmed}
                        onChange={(e) => {
                          setExactAmountConfirmed(e.target.checked);
                          setErrorMsg(null);
                        }}
                        className="h-4 w-4 shrink-0 accent-[#0084FF]"
                      />
                      <span>I sent the exact amount shown above</span>
                    </label>
                  </div>
                </div>
              )}

              {/* Optional note toggle */}
              {!showNoteField ? (
                <button
                  type="button"
                  onClick={() => setShowNoteField(true)}
                  className="text-xs font-medium text-[#65676B] hover:text-[#0084FF] dark:text-[#94A3B8]"
                >
                  + Add note (optional)
                </button>
              ) : (
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={240}
                  placeholder="Store name or extra detail (optional)"
                  className="min-h-[38px] w-full rounded-xl border border-[#E4E6EB] bg-white px-3 text-xs text-[#1C1E21] outline-none focus:border-[#0084FF] dark:border-[#2A2E35] dark:bg-[#111318] dark:text-white"
                />
              )}

              {errorMsg && (
                <p className="text-xs font-medium text-[#DC2626]" role="alert">
                  {errorMsg}
                </p>
              )}
            </div>
          )}

          {step === 'status' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#65676B] dark:text-[#A0A6AE]">
                  Your requests
                </span>
                <button
                  type="button"
                  onClick={() => void loadHistory(false)}
                  disabled={historyLoading}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E4E6EB] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1C1E21] disabled:opacity-50 dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-white"
                >
                  <RefreshCw className={`h-3 w-3 ${historyLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>

              {submittedMsg && (
                <p className="rounded-xl bg-[#F0FDF4] px-3 py-2 text-xs font-medium text-[#15803D] dark:bg-[#0D2115] dark:text-[#86EFAC]" role="status">
                  {submittedMsg}
                </p>
              )}

              {historyLoading && historyItems.length === 0 ? (
                <p className="py-8 text-center text-xs text-[#65676B]">Loading...</p>
              ) : historyItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#CBD5E1] py-8 text-center dark:border-[#334155]">
                  <Receipt className="mx-auto mb-1.5 h-5 w-5 text-[#94A3B8]" />
                  <p className="text-xs text-[#65676B] dark:text-[#A0A6AE]">No payments yet.</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {historyItems.map((item) => {
                    const planLabel = item.requestedPlan === 'business' ? 'Plus' : item.requestedPlan === 'pro' ? 'Standard' : 'Free';
                    const badgeClass =
                      item.status === 'approved'
                        ? 'bg-[#16A34A]/15 text-[#15803D] dark:text-[#4ADE80]'
                        : item.status === 'declined'
                        ? 'bg-[#DC2626]/12 text-[#DC2626] dark:text-[#F87171]'
                        : 'bg-[#0084FF]/12 text-[#0084FF]';
                    const rejectedCards = (item.giftCards ?? []).filter((c) => c.status === 'rejected');
                    const isEditingResubmit = resubmitTarget?.requestId === item.id;
                    return (
                      <div key={item.id} className="rounded-xl border border-[#E4E6EB] bg-white p-3 dark:border-[#2A2E35] dark:bg-[#191C23]">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#1C1E21] dark:text-white">
                              {planLabel} · {item.durationMonths}m · ${item.quotedTotalUsd}
                            </p>
                            <p className="text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                              {item.paymentMethodLabel}
                              {item.giftCardCount && item.giftCardCount > 1 ? ` · ${item.giftCardCount} cards` : ''}
                              {typeof item.declaredTotalUsd === 'number' ? ` ($${item.declaredTotalUsd} declared)` : ''}
                            </p>
                          </div>
                          <span className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${badgeClass}`}>
                            {item.status}
                          </span>
                        </div>
                        {item.giftCards && item.giftCards.length > 0 && (
                          <div className="mt-2 space-y-1">
                            {item.giftCards.map((gc, gIdx) => {
                              const cTone =
                                gc.status === 'approved'
                                  ? 'bg-[#16A34A]/12 text-[#15803D] dark:text-[#4ADE80]'
                                  : gc.status === 'rejected'
                                  ? 'bg-[#DC2626]/12 text-[#DC2626] dark:text-[#F87171]'
                                  : 'bg-[#0084FF]/10 text-[#0084FF]';
                              const bLabel = gc.brand === 'razer_gold' ? 'Razer Gold' : gc.brand === 'apple' ? 'Apple' : 'Steam';
                              return (
                                <div key={gc.id} className="flex flex-wrap items-center justify-between gap-1 rounded-lg bg-[#F5F6F8] px-2 py-1 text-[10.5px] dark:bg-[#11141B]">
                                  <span className="font-medium text-[#1C1E21] dark:text-[#E4E6EB]">
                                    #{gIdx + 1} {bLabel} · ${gc.valueUsd}
                                    {gc.reviewerNote ? (
                                      <span className="ml-1.5 text-[#DC2626] dark:text-[#F87171]">— {gc.reviewerNote}</span>
                                    ) : null}
                                  </span>
                                  <span className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold uppercase ${cTone}`}>
                                    {gc.status}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                        {isEditingResubmit && resubmitTarget && (
                          <div className="mt-2.5 space-y-2 rounded-xl border border-[#0084FF]/30 bg-[#0084FF]/5 p-2.5">
                            <p className="text-[11px] font-bold text-[#1C1E21] dark:text-white">
                              Replace rejected card{resubmitTarget.cards.length === 1 ? '' : 's'}
                            </p>
                            {resubmitTarget.cards.map((rc, rIdx) => (
                              <div key={rc.id} className="space-y-1.5 rounded-lg border border-[#E4E6EB] bg-white p-2 dark:border-[#2A2E35] dark:bg-[#14171D]">
                                <div className="flex items-center gap-2">
                                  <select
                                    value={rc.brand}
                                    onChange={(e) =>
                                      setResubmitTarget((prev) =>
                                        prev
                                          ? {
                                              ...prev,
                                              cards: prev.cards.map((c, i) =>
                                                i === rIdx ? { ...c, brand: e.target.value as GiftCardBrand } : c
                                              ),
                                            }
                                          : null
                                      )
                                    }
                                    className="rounded-lg border border-[#CBD5E1] bg-white px-2 py-1 text-[11px] text-[#1C1E21] dark:border-[#334155] dark:bg-[#191C23] dark:text-white"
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
                                    className="w-24 rounded-lg border border-[#CBD5E1] bg-white px-2 py-1 text-[11px] text-[#1C1E21] dark:border-[#334155] dark:bg-[#191C23] dark:text-white"
                                    placeholder="Value $"
                                  />
                                </div>
                                <div className="grid grid-cols-3 gap-1.5">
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
                                        className={`flex cursor-pointer items-center justify-center rounded-lg border px-2 py-1.5 text-[10.5px] font-semibold transition-colors ${
                                          hasImg
                                            ? 'border-[#16A34A] bg-[#16A34A]/10 text-[#15803D] dark:text-[#4ADE80]'
                                            : 'border-dashed border-[#CBD5E1] text-[#65676B] hover:border-[#0084FF] dark:border-[#334155] dark:text-[#A0A6AE]'
                                        }`}
                                      >
                                        <input
                                          type="file"
                                          accept="image/jpeg,image/png,image/webp"
                                          className="hidden"
                                          onChange={(e) => void handleResubmitFile(rIdx, slot.key, e)}
                                        />
                                        {hasImg ? `✓ ${slot.label}` : `+ ${slot.label}`}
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
                                className="rounded-lg px-2.5 py-1 text-[11px] font-semibold text-[#65676B] hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:text-white"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={resubmitBusy}
                                onClick={() => void handleResubmitSubmit()}
                                className="rounded-lg bg-[#0084FF] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#0073E0] disabled:opacity-50"
                              >
                                {resubmitBusy ? 'Submitting...' : 'Resubmit card(s)'}
                              </button>
                            </div>
                          </div>
                        )}
                        {(item.receiptExpiresAt || item.planExpiresAt || item.status === 'declined' || rejectedCards.length > 0) && (
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#65676B] dark:text-[#94A3B8]">
                            {item.receiptExpiresAt ? (
                              <span className="inline-flex items-center gap-1 text-[#D97706]">
                                <Clock className="h-3 w-3" />
                                {formatRemainingWindow(item.receiptExpiresAt)}
                              </span>
                            ) : item.planExpiresAt && item.status === 'approved' ? (
                              <span className="text-[#16A34A]">
                                Until {new Date(item.planExpiresAt).toLocaleDateString()}
                              </span>
                            ) : (
                              <span />
                            )}
                            <div className="flex items-center gap-3">
                              {rejectedCards.length > 0 && !isEditingResubmit && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setErrorMsg(null);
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
                                  className="font-semibold text-[#0084FF] hover:underline"
                                >
                                  Replace rejected card{rejectedCards.length === 1 ? '' : 's'}
                                </button>
                              )}
                              {item.status === 'declined' && rejectedCards.length === 0 && (
                                <button
                                  type="button"
                                  onClick={() => setStep('pay')}
                                  className="font-semibold text-[#0084FF] hover:underline"
                                >
                                  Retry
                                </button>
                              )}
                            </div>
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

        {/* Minimal Sticky Footer */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[#E4E6EB] bg-[#F8F9FB] px-4 py-3 dark:border-[#2A2E35] dark:bg-[#111318]">
          <div>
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
                <span>Help</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {step === 'pay' && (
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setStep('plan');
                }}
                className="min-h-[38px] rounded-xl px-3 text-xs font-semibold text-[#65676B] hover:bg-[#E4E6EB]/70 dark:text-[#A0A6AE]"
              >
                Back
              </button>
            )}
            {step === 'plan' ? (
              <button
                type="button"
                disabled={selectedPlan === currentPlanId || selectedPlan === 'free'}
                onClick={() => {
                  setErrorMsg(null);
                  setOpenInfo(null);
                  setStep('pay');
                }}
                className="min-h-[38px] rounded-xl bg-[#0084FF] px-4 text-xs font-semibold text-white hover:bg-[#0073E0] disabled:opacity-45"
              >
                Continue ({formatLocalPrice(selectedQuote.total, geo)})
              </button>
            ) : step === 'pay' ? (
              <button
                type="button"
                disabled={!canSubmit}
                onClick={handleSubmit}
                className="min-h-[38px] rounded-xl bg-[#0084FF] px-4 text-xs font-semibold text-white hover:bg-[#0073E0] disabled:opacity-45"
              >
                {submitting ? 'Sending...' : 'Submit payment'}
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="min-h-[38px] rounded-xl bg-[#0084FF] px-4 text-xs font-semibold text-white hover:bg-[#0073E0]"
              >
                Done
              </button>
            )}
          </div>
        </div>
      </div>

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
              ? GIFT_CARD_SAMPLE_IMAGES[giftCardDrafts[scannerTarget.cardIndex].brand as GiftCardBrand].front
              : scannerTarget.slot === 'back'
              ? GIFT_CARD_SAMPLE_IMAGES[giftCardDrafts[scannerTarget.cardIndex].brand as GiftCardBrand].back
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

      {/* Sample zoom */}
      {previewSample && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4"
          onClick={() => setPreviewSample(null)}
        >
          <div className="relative max-w-md rounded-2xl bg-[#111620] p-3" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPreviewSample(null)}
              aria-label="Close sample preview"
              className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white"
            >
              <X className="h-4 w-4" />
            </button>
            <img src={previewSample.src} alt={previewSample.label} className="max-h-[68vh] w-full rounded-xl bg-[#F4F6F9] object-contain" />
            <p className="mt-2 text-center text-[11px] font-medium text-amber-300">
              Sample only · Standard card matching {formatLocalPrice(selectedQuote.total, geo)} (or next value up)
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
