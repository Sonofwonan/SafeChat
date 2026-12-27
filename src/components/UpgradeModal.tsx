import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import type {
  BillingDurationMonths,
  CryptoRatesResponse,
  GeoLocationInfo,
  PaymentMethodConfig,
  PlanId,
  PublicAppConfig,
  UserUpgradeHistoryItem,
} from '../../shared/types';
import {
  MAX_GIFT_CARDS_PER_REQUEST,
  computeGiftCardBatchSummary,
  filterPaymentMethodsForRegion,
  getPlanTermQuote,
  getRecommendedCryptoForCountry,
} from '../../shared/types';
import { PaymentPage } from './billing/PaymentPage';
import { PaymentStatusPage } from './billing/PaymentStatusPage';
import { SubscriptionPage } from './billing/SubscriptionPage';
import type { BillingPage, DraftGiftCard } from './billing/billingUtils';
import { extractCryptoAddress, makeDraftGiftCard } from './billing/billingUtils';

interface UpgradeModalProps {
  open: boolean;
  config: PublicAppConfig;
  geo: GeoLocationInfo;
  currentPlanId: PlanId;
  suggestedPlanId?: PlanId;
  initialTab?: BillingPage;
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
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const enabledMethods: PaymentMethodConfig[] = filterPaymentMethodsForRegion(
    config.paymentMethods ?? [],
    geo.regionGroup,
    geo.countryCode
  );
  const recommendedCrypto = getRecommendedCryptoForCountry(geo.countryCode, geo.regionGroup);

  const [page, setPage] = useState<BillingPage>(initialTab);
  const [selectedPlan, setSelectedPlan] = useState<PlanId>(
    suggestedPlanId === 'free' ? 'pro' : suggestedPlanId
  );
  const [durationMonths, setDurationMonths] = useState<BillingDurationMonths>(3);
  const [selectedMethodId, setSelectedMethodId] = useState<string>(enabledMethods[0]?.id ?? '');
  const [proofCode, setProofCode] = useState('');
  const [exactAmountConfirmed, setExactAmountConfirmed] = useState(false);
  const [note, setNote] = useState('');
  const [giftCardDrafts, setGiftCardDrafts] = useState<DraftGiftCard[]>(() => [
    makeDraftGiftCard('50'),
  ]);
  const [giftCardPolicyAccepted, setGiftCardPolicyAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [redeemingCredit, setRedeemingCredit] = useState(false);
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [historyItems, setHistoryItems] = useState<UserUpgradeHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [cryptoRates, setCryptoRates] = useState<CryptoRatesResponse | null>(null);
  const [cryptoQrDataUrl, setCryptoQrDataUrl] = useState('');

  const navigate = useCallback((nextPage: BillingPage) => {
    setErrorMsg(null);
    setPage(nextPage);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, []);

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
    if (!open) return;
    setPage(initialTab);
    setExactAmountConfirmed(false);
    setSelectedPlan(suggestedPlanId === 'free' ? 'pro' : suggestedPlanId);
    setErrorMsg(null);
    setSubmittedMsg(null);
    void loadHistory(false);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [open, suggestedPlanId, initialTab, loadHistory]);

  useEffect(() => {
    if (!open || !sessionToken) return;
    void loadHistory(true);
  }, [upgradeRefreshKey, open, sessionToken, loadHistory]);

  useEffect(() => {
    if (!open || page !== 'status') return;
    const hasPending = historyItems.some((r) => r.status === 'pending');
    if (!hasPending) return;
    const id = window.setInterval(() => {
      void loadHistory(true);
    }, 12000);
    return () => window.clearInterval(id);
  }, [open, page, historyItems, loadHistory]);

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

  const activeMethod =
    enabledMethods.find((m) => m.id === selectedMethodId) ?? enabledMethods[0] ?? null;
  const isCrypto = activeMethod?.type === 'crypto';
  const cryptoAddress = useMemo(
    () => (isCrypto && activeMethod ? extractCryptoAddress(activeMethod.instructions) : ''),
    [isCrypto, activeMethod]
  );

  useEffect(() => {
    if (!open || !isCrypto || !cryptoAddress) {
      setCryptoQrDataUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(cryptoAddress, {
      width: 192,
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

  const activePlanObj =
    config.plans.find((p) => p.id === selectedPlan) ??
    config.plans[1] ??
    config.plans[0];
  const selectedQuote = getPlanTermQuote(activePlanObj, durationMonths);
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

  function updateCardDraft(cardIndex: number, patch: Partial<DraftGiftCard>) {
    setGiftCardDrafts((prev) =>
      prev.map((c, idx) => (idx === cardIndex ? { ...c, ...patch } : c))
    );
    setErrorMsg(null);
  }

  function addGiftCardRow() {
    if (giftCardDrafts.length >= MAX_GIFT_CARDS_PER_REQUEST) return;
    const suggested =
      batchSummary.remainingUsd > 0
        ? String(Math.ceil(batchSummary.remainingUsd / 25) * 25)
        : '50';
    setGiftCardDrafts((prev) => [...prev, makeDraftGiftCard(suggested)]);
    setErrorMsg(null);
  }

  function removeGiftCardRow(cardIndex: number) {
    setGiftCardDrafts((prev) =>
      prev.length <= 1 ? prev : prev.filter((_, idx) => idx !== cardIndex)
    );
    setErrorMsg(null);
  }

  async function handleRedeemCredit() {
    if (!sessionToken || selectedPlan === 'free' || selectedPlan === currentPlanId) return;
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
        `Unlocked ${activePlanObj.name} (${durationMonths}m) using $${selectedQuote.total.toFixed(2)} credit.`
      );
      void loadHistory(true);
      navigate('status');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not redeem credit.');
    } finally {
      setRedeemingCredit(false);
    }
  }

  async function handleSubmitPayment() {
    if (!activeMethod) {
      setErrorMsg('No payment options available.');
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
      setSubmittedMsg('Payment submitted. We will unlock your plan once verified.');
      setProofCode('');
      setGiftCardDrafts([makeDraftGiftCard(String(selectedQuote.total))]);
      setGiftCardPolicyAccepted(false);
      setExactAmountConfirmed(false);
      setNote('');
      void loadHistory(true);
      navigate('status');
    } catch {
      setErrorMsg('Network error. Try again.');
    } finally {
      setSubmitting(false);
    }
  }

  const openSupport = onOpenSupport
    ? () => {
        onClose();
        onOpenSupport();
      }
    : undefined;

  return (
    <div
      ref={scrollRef}
      role="dialog"
      aria-modal="true"
      aria-label={
        page === 'status'
          ? 'Payment history'
          : page === 'pay'
          ? 'Payment checkout'
          : 'Subscription plans'
      }
      className="sc-canvas fixed inset-0 z-50 overflow-y-auto"
    >
      {page === 'plan' && (
        <SubscriptionPage
          config={config}
          geo={geo}
          currentPlanId={currentPlanId}
          selectedPlan={selectedPlan}
          durationMonths={durationMonths}
          creditBalanceUsd={creditBalanceUsd}
          redeemingCredit={redeemingCredit}
          hasStatusNotice={hasStatusNotice}
          pendingCount={pendingCount}
          reason={reason}
          errorMsg={errorMsg}
          onSelectPlan={(planId) => {
            setErrorMsg(null);
            setSelectedPlan(planId);
          }}
          onSelectDuration={(months) => {
            setErrorMsg(null);
            setDurationMonths(months);
          }}
          onRedeemCredit={() => void handleRedeemCredit()}
          onContinueToPay={() => navigate('pay')}
          onOpenStatus={() => {
            void loadHistory(false);
            navigate('status');
          }}
          onOpenSupport={openSupport}
          onClose={onClose}
        />
      )}

      {page === 'pay' && (
        <PaymentPage
          config={config}
          geo={geo}
          activePlanObj={activePlanObj}
          selectedPlan={selectedPlan}
          durationMonths={durationMonths}
          totalUsd={selectedQuote.total}
          enabledMethods={enabledMethods}
          selectedMethodId={selectedMethodId}
          recommendedCryptoSymbol={recommendedCrypto.symbol}
          cryptoRates={cryptoRates}
          cryptoQrDataUrl={cryptoQrDataUrl}
          giftCardDrafts={giftCardDrafts}
          giftCardPolicyAccepted={giftCardPolicyAccepted}
          proofCode={proofCode}
          exactAmountConfirmed={exactAmountConfirmed}
          note={note}
          submitting={submitting}
          errorMsg={errorMsg}
          onSelectMethod={(id) => {
            setSelectedMethodId(id);
            setProofCode('');
            setExactAmountConfirmed(false);
            setErrorMsg(null);
          }}
          onUpdateCardDraft={updateCardDraft}
          onAddGiftCardRow={addGiftCardRow}
          onRemoveGiftCardRow={removeGiftCardRow}
          onToggleGiftCardPolicy={(checked) => {
            setGiftCardPolicyAccepted(checked);
            setErrorMsg(null);
          }}
          onChangeProofCode={(val) => {
            setProofCode(val);
            setErrorMsg(null);
          }}
          onToggleExactConfirmed={(checked) => {
            setExactAmountConfirmed(checked);
            setErrorMsg(null);
          }}
          onChangeNote={setNote}
          onSetError={setErrorMsg}
          onSubmit={() => void handleSubmitPayment()}
          onBackToPlans={() => navigate('plan')}
          onOpenSupport={openSupport}
        />
      )}

      {page === 'status' && (
        <PaymentStatusPage
          sessionToken={sessionToken}
          historyItems={historyItems}
          historyLoading={historyLoading}
          submittedMsg={submittedMsg}
          errorMsg={errorMsg}
          onSetError={setErrorMsg}
          onSetSubmittedMsg={setSubmittedMsg}
          onHistoryUpdated={(items) => {
            setHistoryItems(items);
            onHistorySync?.(items);
          }}
          onRefresh={() => void loadHistory(false)}
          onGoToPlans={() => navigate('plan')}
          onRetryPay={() => navigate('pay')}
          onOpenSupport={openSupport}
          onClose={onClose}
        />
      )}
    </div>
  );
}
