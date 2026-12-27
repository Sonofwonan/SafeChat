import { CreditCard, Gift, Landmark, Smartphone, Wallet } from 'lucide-react';
import type { GiftCardBrand, PaymentMethodConfig, PaymentMethodType } from '../../../shared/types';

export type BillingPage = 'plan' | 'pay' | 'status';

export interface DraftGiftCard {
  id: string;
  brand: GiftCardBrand | '';
  valueUsd: string;
  cardFrontImage: string;
  cardBackImage: string;
  receiptImage: string;
}

export function makeDraftGiftCard(defaultValue = ''): DraftGiftCard {
  return {
    id: `card-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    brand: '',
    valueUsd: defaultValue,
    cardFrontImage: '',
    cardBackImage: '',
    receiptImage: '',
  };
}

export function extractCryptoAddress(instructions: string): string {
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

export function detectCryptoSymbol(method: PaymentMethodConfig | null, fallbackSymbol: string): string {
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

export function formatCryptoAmount(usdTotal: number, symbol: string, rate: number): string {
  if (!rate || rate <= 0) return '';
  const raw = usdTotal / rate;
  if (symbol === 'BTC') return raw.toFixed(6);
  if (symbol === 'ETH') return raw.toFixed(5);
  if (symbol === 'SOL') return raw.toFixed(4);
  return raw.toFixed(2);
}

export function formatRemainingWindow(targetMs: number): string {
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

export function getPaymentMethodSubtitle(method: PaymentMethodConfig): string {
  if (method.type === 'gift_card') return 'Apple, Razer Gold, or Steam';
  if (method.type === 'crypto') return method.networkOrRegion ? `Network: ${method.networkOrRegion}` : 'Send via wallet or QR';
  if (method.type === 'bank_transfer') return method.networkOrRegion || 'Direct transfer';
  if (method.type === 'mobile_money') return method.networkOrRegion || 'Mobile wallet transfer';
  return method.networkOrRegion || 'Standard payment';
}

export function PaymentIcon({ type, className = 'h-5 w-5 shrink-0' }: { type: PaymentMethodType; className?: string }) {
  switch (type) {
    case 'crypto':
      return <Wallet className={className} />;
    case 'gift_card':
      return <Gift className={className} />;
    case 'bank_transfer':
      return <Landmark className={className} />;
    case 'mobile_money':
      return <Smartphone className={className} />;
    default:
      return <CreditCard className={className} />;
  }
}
