import { useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutDashboard,
  MessageSquare,
  Gauge,
  CreditCard,
  Users,
  Megaphone,
  ScrollText,
  Lock,
  Unlock,
  Trash2,
  Send,
  Download,
  LogOut,
  Search,
  RefreshCw,
  Check,
  X,
  Ban,
  VolumeX,
  Volume2,
  UserX,
  Power,
  Plus,
  Copy,
  ShieldBan,
  ShieldCheck,
} from 'lucide-react';
import type {
  AdminSnapshot,
  ChatMessage,
  GlobalSettings,
  PaymentMethodConfig,
  PaymentMethodType,
  PlanId,
  RateLimitConfig,
  RoomPublicState,
  SubscriptionPlan,
  ThemeId,
} from '../../shared/types';
import { BILLING_DURATIONS, MIN_SUBSCRIPTION_TOTAL, THEME_PRESETS, getPlanTermQuote } from '../../shared/types';
import { formatTime, getWsUrl } from '../lib/ws';
import { Avatar } from './Avatar';

type AdminTab =
  | 'overview'
  | 'monitor'
  | 'rate_limits'
  | 'subscriptions'
  | 'users'
  | 'broadcast'
  | 'audit';

interface AdminConsoleProps {
  token: string;
  onSignOut: () => void;
  onBackToChat: () => void;
  onConfigChanged?: () => void;
}

const NAV_ITEMS: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'monitor', label: 'Live Monitor', icon: MessageSquare },
  { id: 'rate_limits', label: 'Rate Limits', icon: Gauge },
  { id: 'subscriptions', label: 'Subscriptions', icon: CreditCard },
  { id: 'users', label: 'Users & Bans', icon: Users },
  { id: 'broadcast', label: 'Broadcasts', icon: Megaphone },
  { id: 'audit', label: 'Audit Log', icon: ScrollText },
];

export function AdminConsole({ token, onSignOut, onBackToChat, onConfigChanged }: AdminConsoleProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [snapshot, setSnapshot] = useState<AdminSnapshot | null>(null);
  const [wsLive, setWsLive] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);

  // Live Monitor state
  const [roomSearch, setRoomSearch] = useState('');
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [inspectedRoom, setInspectedRoom] = useState<RoomPublicState | null>(null);
  const [systemMsgDraft, setSystemMsgDraft] = useState('');

  // Editable forms state
  const [rateDraft, setRateDraft] = useState<RateLimitConfig | null>(null);
  const [blockedWordsInput, setBlockedWordsInput] = useState('');
  const [settingsDraft, setSettingsDraft] = useState<GlobalSettings | null>(null);
  const [plansDraft, setPlansDraft] = useState<Record<PlanId, SubscriptionPlan> | null>(null);
  const [methodsDraft, setMethodsDraft] = useState<PaymentMethodConfig[] | null>(null);
  const [newMethod, setNewMethod] = useState<{
    type: PaymentMethodType;
    label: string;
    networkOrRegion: string;
    instructions: string;
    proofLabel: string;
  }>({
    type: 'crypto',
    label: '',
    networkOrRegion: '',
    instructions: '',
    proofLabel: 'Transaction Hash / Reference',
  });

  // Users & Bans state
  const [userSearch, setUserSearch] = useState('');
  const [banReasonDraft, setBanReasonDraft] = useState('Repeated policy violation');

  // Broadcast state
  const [bcastMsg, setBcastMsg] = useState('');
  const [bcastTarget, setBcastTarget] = useState('');
  const [bcastTone, setBcastTone] = useState<'info' | 'warning' | 'promo'>('info');

  // Audit filter state
  const [auditSearch, setAuditSearch] = useState('');
  const [auditCat, setAuditCat] = useState<string>('all');

  const selectedRoomRef = useRef<string | null>(null);
  selectedRoomRef.current = selectedRoomId;

  function showToast(text: string, tone: 'success' | 'error' = 'success') {
    setToast({ text, tone });
    setTimeout(() => setToast(null), 3500);
  }

  async function adminFetch(path: string, init?: RequestInit) {
    const res = await fetch(path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init?.headers ?? {}),
      },
    });
    if (res.status === 401) {
      onSignOut();
      throw new Error('Admin session expired.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed.');
    return data;
  }

  function hydrateDrafts(next: AdminSnapshot) {
    setRateDraft((prev) => prev ?? { ...next.rateLimits, blockedWords: [...next.rateLimits.blockedWords] });
    setBlockedWordsInput((prev) => prev || next.rateLimits.blockedWords.join(', '));
    setSettingsDraft((prev) => prev ?? { ...next.settings });
    setPlansDraft((prev) => prev ?? {
      free: { ...next.plans.free, termPrices: { ...next.plans.free.termPrices } },
      pro: { ...next.plans.pro, termPrices: { ...next.plans.pro.termPrices } },
      business: { ...next.plans.business, termPrices: { ...next.plans.business.termPrices } },
    });
    setMethodsDraft((prev) => prev ?? next.paymentMethods.map((pm) => ({ ...pm })));
  }

  // Initial fetch + live Admin WebSocket stream (authenticates via first message, never URL query)
  useEffect(() => {
    let closed = false;
    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    adminFetch('/api/admin/snapshot')
      .then((snap: AdminSnapshot) => {
        if (closed) return;
        setSnapshot(snap);
        hydrateDrafts(snap);
        if (!selectedRoomRef.current && snap.rooms.length > 0) {
          setSelectedRoomId(snap.rooms[0].id);
        }
      })
      .catch(() => {});

    function connectWs() {
      if (closed) return;
      ws = new WebSocket(getWsUrl('/ws-admin'));
      ws.onopen = () => {
        ws?.send(JSON.stringify({ type: 'admin:auth', token }));
      };
      ws.onmessage = (event) => {
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(event.data) as Record<string, unknown>;
        } catch {
          return;
        }
        if (data.type === 'admin:authed' || data.type === 'admin:snapshot') {
          setWsLive(true);
          const snap = data.snapshot as AdminSnapshot;
          setSnapshot(snap);
          hydrateDrafts(snap);
        } else if (data.type === 'admin:room_message' && data.message) {
          const msg = data.message as ChatMessage;
          if (selectedRoomRef.current === msg.roomId) {
            setInspectedRoom((prev) => {
              if (!prev || prev.id !== msg.roomId) return prev;
              if (prev.messages.some((m) => m.id === msg.id)) return prev;
              return { ...prev, messages: [...prev.messages, msg] };
            });
          }
        }
      };
      ws.onclose = () => {
        setWsLive(false);
        if (!closed) {
          timer = setTimeout(connectWs, 2500);
        }
      };
    }

    connectWs();

    return () => {
      closed = true;
      if (timer) clearTimeout(timer);
      ws?.close();
    };
  }, [token]);

  // Load selected room transcript whenever room selection changes
  useEffect(() => {
    if (!selectedRoomId) {
      setInspectedRoom(null);
      return;
    }
    let active = true;
    adminFetch(`/api/admin/rooms/${encodeURIComponent(selectedRoomId)}/messages`)
      .then((data) => {
        if (active) setInspectedRoom(data.room as RoomPublicState);
      })
      .catch(() => {
        if (active) setInspectedRoom(null);
      });
    return () => {
      active = false;
    };
  }, [selectedRoomId, snapshot?.rooms.length]);

  async function refreshSnapshot() {
    try {
      const snap: AdminSnapshot = await adminFetch('/api/admin/snapshot');
      setSnapshot(snap);
      onConfigChanged?.();
      if (selectedRoomId) {
        adminFetch(`/api/admin/rooms/${encodeURIComponent(selectedRoomId)}/messages`)
          .then((d) => setInspectedRoom(d.room))
          .catch(() => setInspectedRoom(null));
      }
    } catch {
      // handled
    }
  }

  // --- Action Handlers ---
  async function updateSettingsPatch(patch: Partial<GlobalSettings>, label: string) {
    try {
      const data = await adminFetch('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setSettingsDraft(data.settings);
      await refreshSnapshot();
      showToast(label);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update settings.', 'error');
    }
  }

  async function saveRateLimits() {
    if (!rateDraft) return;
    try {
      const words = blockedWordsInput
        .split(',')
        .map((w) => w.trim().toLowerCase())
        .filter(Boolean);
      const data = await adminFetch('/api/admin/rate-limits', {
        method: 'PATCH',
        body: JSON.stringify({ ...rateDraft, blockedWords: words }),
      });
      setRateDraft(data.rateLimits);
      setBlockedWordsInput(data.rateLimits.blockedWords.join(', '));
      await refreshSnapshot();
      showToast('Rate limits and safety rules applied live.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save rate limits.', 'error');
    }
  }

  async function savePlan(planId: PlanId) {
    if (!plansDraft) return;
    try {
      const data = await adminFetch(`/api/admin/plans/${planId}`, {
        method: 'PUT',
        body: JSON.stringify(plansDraft[planId]),
      });
      setPlansDraft((prev) => (prev ? { ...prev, [planId]: data.plan } : prev));
      await refreshSnapshot();
      showToast(`${data.plan.name} plan updated live.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update plan.', 'error');
    }
  }

  async function resolveUpgrade(id: string, decision: 'approve' | 'decline') {
    try {
      await adminFetch(`/api/admin/upgrades/${encodeURIComponent(id)}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      await refreshSnapshot();
      showToast(`Upgrade request ${decision === 'approve' ? 'approved' : 'declined'}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to process request.', 'error');
    }
  }

  async function savePaymentMethod(method: PaymentMethodConfig) {
    try {
      await adminFetch(`/api/admin/payment-methods/${encodeURIComponent(method.id)}`, {
        method: 'PUT',
        body: JSON.stringify(method),
      });
      await refreshSnapshot();
      showToast(`${method.label} updated live.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save payment method.', 'error');
    }
  }

  async function addPaymentMethod(e: React.FormEvent) {
    e.preventDefault();
    if (!newMethod.label.trim()) return;
    try {
      const data = await adminFetch('/api/admin/payment-methods', {
        method: 'POST',
        body: JSON.stringify({ ...newMethod, enabled: true, requiresProofCode: true }),
      });
      setMethodsDraft((prev) => [...(prev ?? []), data.paymentMethod as PaymentMethodConfig]);
      setNewMethod({
        type: 'crypto',
        label: '',
        networkOrRegion: '',
        instructions: '',
        proofLabel: 'Transaction Hash / Reference',
      });
      await refreshSnapshot();
      showToast(`Added ${data.paymentMethod.label}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add payment method.', 'error');
    }
  }

  async function deletePaymentMethod(id: string) {
    try {
      await adminFetch(`/api/admin/payment-methods/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setMethodsDraft((prev) => (prev ? prev.filter((m) => m.id !== id) : prev));
      await refreshSnapshot();
      showToast('Payment method removed.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not remove payment method.', 'error');
    }
  }

  function copyProofCode(code: string) {
    navigator.clipboard?.writeText(code).catch(() => {});
    showToast('Payment code copied.');
  }

  async function sendRoomSystemMsg(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedRoomId || !systemMsgDraft.trim()) return;
    try {
      await adminFetch(`/api/admin/rooms/${encodeURIComponent(selectedRoomId)}/system-message`, {
        method: 'POST',
        body: JSON.stringify({ text: systemMsgDraft.trim() }),
      });
      setSystemMsgDraft('');
      showToast('Admin notice sent into room.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to send notice.', 'error');
    }
  }

  async function handleRoomAction(roomId: string, action: 'lock' | 'unlock' | 'clear' | 'close') {
    try {
      if (action === 'lock' || action === 'unlock') {
        await adminFetch(`/api/admin/rooms/${encodeURIComponent(roomId)}/lock`, {
          method: 'POST',
          body: JSON.stringify({ locked: action === 'lock' }),
        });
        showToast(action === 'lock' ? `Room ${roomId} locked.` : `Room ${roomId} unlocked.`);
      } else if (action === 'clear') {
        await adminFetch(`/api/admin/rooms/${encodeURIComponent(roomId)}/clear`, { method: 'POST' });
        showToast(`Cleared history in ${roomId}.`);
      } else {
        await adminFetch(`/api/admin/rooms/${encodeURIComponent(roomId)}/close`, { method: 'POST' });
        setSelectedRoomId(null);
        setInspectedRoom(null);
        showToast(`Closed room ${roomId}.`);
      }
      await refreshSnapshot();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Room action failed.', 'error');
    }
  }

  async function handleSetRoomPlan(roomId: string, planId: PlanId) {
    try {
      await adminFetch(`/api/admin/rooms/${encodeURIComponent(roomId)}/plan`, {
        method: 'POST',
        body: JSON.stringify({ planId }),
      });
      await refreshSnapshot();
      showToast(`Room ${roomId} set to ${planId.toUpperCase()}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update room plan.', 'error');
    }
  }

  async function handleDeleteMessage(roomId: string, messageId: string) {
    try {
      await adminFetch(
        `/api/admin/rooms/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(messageId)}`,
        { method: 'DELETE' }
      );
      setInspectedRoom((prev) =>
        prev ? { ...prev, messages: prev.messages.filter((m) => m.id !== messageId) } : prev
      );
      showToast('Message removed.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete message.', 'error');
    }
  }

  async function handleUserAction(
    userId: string,
    userName: string,
    action: 'mute' | 'unmute' | 'restrict' | 'unrestrict' | 'kick' | 'ban' | 'plan',
    extra?: { minutes?: number; planId?: PlanId }
  ) {
    try {
      if (action === 'mute') {
        await adminFetch(`/api/admin/users/${encodeURIComponent(userId)}/mute`, {
          method: 'POST',
          body: JSON.stringify({ minutes: extra?.minutes ?? 5 }),
        });
        showToast(`Muted ${userName} for ${extra?.minutes ?? 5} min.`);
      } else if (action === 'unmute') {
        await adminFetch(`/api/admin/users/${encodeURIComponent(userId)}/unmute`, { method: 'POST' });
        showToast(`Unmuted ${userName}.`);
      } else if (action === 'restrict' || action === 'unrestrict') {
        const restricted = action === 'restrict';
        await adminFetch(`/api/admin/users/${encodeURIComponent(userId)}/restrict`, {
          method: 'POST',
          body: JSON.stringify({ restricted }),
        });
        showToast(restricted ? `Restricted ${userName} from messaging.` : `Allowed ${userName} to message again.`);
      } else if (action === 'kick') {
        await adminFetch(`/api/admin/users/${encodeURIComponent(userId)}/kick`, { method: 'POST' });
        showToast(`Kicked ${userName}.`);
      } else if (action === 'ban') {
        await adminFetch(`/api/admin/users/${encodeURIComponent(userId)}/ban`, {
          method: 'POST',
          body: JSON.stringify({ userName, reason: banReasonDraft.trim() || 'Violated SafeChat rules' }),
        });
        showToast(`Banned ${userName}.`);
      } else if (action === 'plan' && extra?.planId) {
        await adminFetch(`/api/admin/users/${encodeURIComponent(userId)}/plan`, {
          method: 'POST',
          body: JSON.stringify({ planId: extra.planId }),
        });
        showToast(
          extra.planId === 'free'
            ? `${userName} set to Unsubscribed (Free).`
            : `${userName} set to Subscribed (${extra.planId === 'business' ? 'Plus' : 'Standard'}).`
        );
      }
      await refreshSnapshot();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'User action failed.', 'error');
    }
  }

  async function handleUnban(userId: string) {
    try {
      await adminFetch(`/api/admin/bans/${encodeURIComponent(userId)}`, { method: 'DELETE' });
      await refreshSnapshot();
      showToast('User unbanned.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not unban user.', 'error');
    }
  }

  async function handlePushBroadcast(e: React.FormEvent) {
    e.preventDefault();
    if (!bcastMsg.trim()) return;
    try {
      await adminFetch('/api/admin/broadcast', {
        method: 'POST',
        body: JSON.stringify({
          message: bcastMsg.trim(),
          targetRoomId: bcastTarget.trim() || null,
          tone: bcastTone,
        }),
      });
      setBcastMsg('');
      await refreshSnapshot();
      showToast('Broadcast pushed live.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not send broadcast.', 'error');
    }
  }

  async function handleClearBroadcast() {
    try {
      await adminFetch('/api/admin/broadcast', { method: 'DELETE' });
      await refreshSnapshot();
      showToast('Broadcast cleared.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to clear broadcast.', 'error');
    }
  }

  async function handleExportJson() {
    try {
      const data = await adminFetch('/api/admin/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `safechat-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Snapshot exported as JSON.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Export failed.', 'error');
    }
  }

  // Filtered lists
  const filteredRooms = useMemo(() => {
    const q = roomSearch.trim().toLowerCase();
    const list = snapshot?.rooms ?? [];
    if (!q) return list;
    return list.filter(
      (r) =>
        r.id.toLowerCase().includes(q) ||
        r.members.some((m) => m.name.toLowerCase().includes(q))
    );
  }, [snapshot?.rooms, roomSearch]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    const list = snapshot?.users ?? [];
    if (!q) return list;
    return list.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.roomId.toLowerCase().includes(q) ||
        u.planId.toLowerCase().includes(q)
    );
  }, [snapshot?.users, userSearch]);

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    const list = snapshot?.auditLog ?? [];
    return list.filter((entry) => {
      if (auditCat !== 'all' && entry.category !== auditCat) return false;
      if (!q) return true;
      return (
        entry.summary.toLowerCase().includes(q) ||
        entry.actor.toLowerCase().includes(q) ||
        (entry.roomId?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [snapshot?.auditLog, auditSearch, auditCat]);

  const pendingUpgrades = snapshot?.kpis.pendingUpgrades ?? 0;

  return (
    <div className="flex h-[calc(100vh-3.5rem)] w-full flex-col bg-[#F5F6F8] lg:flex-row dark:bg-[#0B0D10]">
      {/* Sidebar Navigation (256px desktop, scrollable row on mobile) */}
      <aside className="shrink-0 border-b border-[#E4E6EB] bg-white lg:flex lg:w-64 lg:flex-col lg:border-b-0 lg:border-r dark:border-[#2A2E35] dark:bg-[#111318]">
        <div className="hidden border-b border-[#E4E6EB] px-5 py-4 lg:block dark:border-[#2A2E35]">
          <p className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">Admin Control</p>
          <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
            {wsLive ? 'Live stream connected' : 'Connecting stream...'}
          </p>
        </div>

        <nav className="flex gap-1 overflow-x-auto p-2 lg:flex-1 lg:flex-col lg:p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex shrink-0 items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[#0084FF]/10 text-[#0084FF]'
                    : 'text-[#65676B] hover:bg-[#F0F2F5] hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:bg-[#1C1F26] dark:hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.id === 'subscriptions' && pendingUpgrades > 0 && (
                  <span className="font-mono text-xs font-semibold tabular-nums text-[#D97706]">
                    {pendingUpgrades}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="hidden border-t border-[#E4E6EB] p-3 lg:block dark:border-[#2A2E35]">
          <button
            type="button"
            onClick={onBackToChat}
            className="mb-1 flex w-full items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium text-[#65676B] transition-colors hover:bg-[#F0F2F5] hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:bg-[#1C1F26] dark:hover:text-white"
          >
            <MessageSquare className="h-4 w-4" />
            <span>Open Messenger</span>
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="flex w-full items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium text-[#DC2626] transition-colors hover:bg-[#DC2626]/10"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <main className="safechat-scroll flex-1 overflow-y-auto">
        {/* Contextual Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E6EB] bg-white px-5 py-3.5 dark:border-[#2A2E35] dark:bg-[#111318]">
          <div>
            <p className="text-xs text-[#65676B] dark:text-[#A0A6AE]">
              Admin / {NAV_ITEMS.find((i) => i.id === tab)?.label}
            </p>
            <h1 className="font-display text-lg font-bold text-[#1C1E21] dark:text-white">
              {NAV_ITEMS.find((i) => i.id === tab)?.label}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={refreshSnapshot}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E4E6EB] bg-white px-3 text-xs font-medium text-[#1C1E21] transition-colors hover:bg-[#F0F2F5] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-white dark:hover:bg-[#23272F]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#0084FF] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#0073E0]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export JSON</span>
            </button>
          </div>
        </div>

        {/* Toast confirmation */}
        {toast && (
          <div
            className={`mx-5 mt-4 rounded-xl border px-4 py-2.5 text-sm font-medium ${
              toast.tone === 'error'
                ? 'border-[#DC2626]/30 bg-[#DC2626]/10 text-[#DC2626]'
                : 'border-[#16A34A]/30 bg-[#16A34A]/10 text-[#15803D] dark:text-[#4ADE80]'
            }`}
            role="status"
          >
            {toast.text}
          </div>
        )}

        <div className="p-5">
          {!snapshot ? (
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-24 animate-pulse rounded-xl bg-white dark:bg-[#14171D]" />
              ))}
            </div>
          ) : tab === 'overview' ? (
            <div className="space-y-6">
              {/* Live KPI Strip */}
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                {[
                  { label: 'Active rooms', value: snapshot.kpis.activeRooms, tone: 'default' },
                  { label: 'Connected users', value: snapshot.kpis.connectedUsers, tone: 'green' },
                  { label: 'Messages / min', value: snapshot.kpis.messagesPerMinute, tone: 'default' },
                  { label: 'Rate limits hit', value: snapshot.kpis.rateLimitHits, tone: snapshot.kpis.rateLimitHits > 0 ? 'amber' : 'default' },
                  { label: 'Blocked words', value: snapshot.kpis.blockedMessages, tone: snapshot.kpis.blockedMessages > 0 ? 'red' : 'default' },
                  { label: 'Pending upgrades', value: snapshot.kpis.pendingUpgrades, tone: snapshot.kpis.pendingUpgrades > 0 ? 'amber' : 'default' },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#2A2E35] dark:bg-[#14171D]"
                  >
                    <p className="text-xs text-[#65676B] dark:text-[#A0A6AE]">{kpi.label}</p>
                    <p
                      className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${
                        kpi.tone === 'green'
                          ? 'text-[#16A34A]'
                          : kpi.tone === 'amber'
                          ? 'text-[#D97706]'
                          : kpi.tone === 'red'
                          ? 'text-[#DC2626]'
                          : 'text-[#1C1E21] dark:text-white'
                      }`}
                    >
                      {kpi.value}
                    </p>
                  </div>
                ))}
              </div>

              {/* Global Quick Switches */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                  Instant platform controls
                </h2>
                <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                  Changes push over WebSockets to every connected user right away.
                </p>
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {[
                    {
                      key: 'maintenanceMode' as const,
                      title: 'Maintenance mode',
                      desc: 'Pause all chat joins and show notice',
                      value: snapshot.settings.maintenanceMode,
                    },
                    {
                      key: 'pauseNewRooms' as const,
                      title: 'Pause new rooms',
                      desc: 'Existing rooms keep chatting',
                      value: snapshot.settings.pauseNewRooms,
                    },
                    {
                      key: 'imageUploadsEnabled' as const,
                      title: 'Photo uploads',
                      desc: 'Global switch for image messages',
                      value: snapshot.settings.imageUploadsEnabled,
                    },
                    {
                      key: 'showUpgradePrompts' as const,
                      title: 'Auto upgrade prompts',
                      desc: 'Show plan sheet when limits hit',
                      value: snapshot.settings.showUpgradePrompts,
                    },
                    {
                      key: 'allowGuestAccess' as const,
                      title: 'Guest entry',
                      desc: 'Allow joining without accounts',
                      value: snapshot.settings.allowGuestAccess,
                    },
                    {
                      key: 'blurUnpaidContent' as const,
                      title: 'Blur unpaid room content',
                      desc: 'Partially blur messages for unsubscribed users',
                      value: snapshot.settings.blurUnpaidContent,
                    },
                  ].map((toggle) => (
                    <button
                      key={toggle.key}
                      type="button"
                      onClick={() =>
                        updateSettingsPatch(
                          { [toggle.key]: !toggle.value },
                          `${toggle.title} ${!toggle.value ? 'enabled' : 'disabled'}.`
                        )
                      }
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                        toggle.value
                          ? 'border-[#0084FF]/40 bg-[#0084FF]/5 dark:bg-[#0084FF]/10'
                          : 'border-[#E4E6EB] bg-white hover:bg-[#F8F9FB] dark:border-[#2A2E35] dark:bg-[#191C23]'
                      }`}
                    >
                      <div>
                        <p className="text-xs font-semibold text-[#1C1E21] dark:text-white">{toggle.title}</p>
                        <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#A0A6AE]">{toggle.desc}</p>
                      </div>
                      <span
                        className={`text-xs font-semibold ${
                          toggle.value ? 'text-[#0084FF]' : 'text-[#65676B] dark:text-[#8E95A0]'
                        }`}
                      >
                        {toggle.value ? 'On' : 'Off'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Recent Audit Feed */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="flex items-center justify-between border-b border-[#E4E6EB] px-5 py-3.5 dark:border-[#2A2E35]">
                  <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">Recent activity</h2>
                  <button
                    type="button"
                    onClick={() => setTab('audit')}
                    className="text-xs font-semibold text-[#0084FF] hover:underline"
                  >
                    View all
                  </button>
                </div>
                {snapshot.auditLog.length === 0 ? (
                  <p className="px-5 py-8 text-center text-xs text-[#65676B] dark:text-[#A0A6AE]">
                    No events recorded yet. Activity will appear here live as users join rooms and send messages.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                    {snapshot.auditLog.slice(0, 8).map((entry) => (
                      <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-xs">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="font-mono text-[11px] tabular-nums text-[#65676B] dark:text-[#8E95A0]">
                            {formatTime(entry.timestamp)}
                          </span>
                          <span className="font-semibold text-[#1C1E21] dark:text-white">{entry.actor}</span>
                          <span className="truncate text-[#65676B] dark:text-[#A0A6AE]">{entry.summary}</span>
                        </div>
                        <span
                          className={`text-[11px] font-medium ${
                            entry.severity === 'critical'
                              ? 'text-[#DC2626]'
                              : entry.severity === 'warning'
                              ? 'text-[#D97706]'
                              : 'text-[#65676B] dark:text-[#A0A6AE]'
                          }`}
                        >
                          {entry.category}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : tab === 'monitor' ? (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
              {/* Active Rooms List */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white xl:col-span-4 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="border-b border-[#E4E6EB] p-3.5 dark:border-[#2A2E35]">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#65676B]" />
                    <input
                      type="text"
                      value={roomSearch}
                      onChange={(e) => setRoomSearch(e.target.value)}
                      placeholder="Filter rooms or names..."
                      className="min-h-[38px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] pl-9 pr-3 text-xs text-[#1C1E21] outline-none focus:border-[#0084FF] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    />
                  </div>
                </div>
                <div className="safechat-scroll max-h-[560px] divide-y divide-[#E4E6EB] overflow-y-auto dark:divide-[#2A2E35]">
                  {filteredRooms.length === 0 ? (
                    <p className="p-6 text-center text-xs text-[#65676B] dark:text-[#A0A6AE]">
                      No active rooms yet. Active chats will appear here live as users create or join rooms.
                    </p>
                  ) : (
                    filteredRooms.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setSelectedRoomId(r.id)}
                        className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                          selectedRoomId === r.id
                            ? 'bg-[#0084FF]/10'
                            : 'hover:bg-[#F8F9FB] dark:hover:bg-[#1C1F26]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-sm font-bold text-[#1C1E21] dark:text-white">
                              {r.id}
                            </span>
                            {r.locked && <Lock className="h-3.5 w-3.5 text-[#DC2626]" />}
                          </div>
                          <p className="mt-0.5 truncate text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                            {r.onlineCount} online · {r.messageCount} msgs · {r.planId.toUpperCase()}
                          </p>
                        </div>
                        <span
                          className={`text-[11px] font-semibold ${
                            r.locked ? 'text-[#DC2626]' : r.onlineCount > 0 ? 'text-[#16A34A]' : 'text-[#65676B]'
                          }`}
                        >
                          {r.locked ? 'Locked' : r.onlineCount > 0 ? 'Live' : 'Idle'}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>

              {/* Live Room Inspector */}
              <div className="flex flex-col rounded-xl border border-[#E4E6EB] bg-white xl:col-span-8 dark:border-[#2A2E35] dark:bg-[#14171D]">
                {!inspectedRoom ? (
                  <div className="flex min-h-[380px] flex-col items-center justify-center p-8 text-center">
                    <MessageSquare className="h-8 w-8 text-[#65676B]/50" />
                    <p className="mt-3 font-display text-sm font-semibold text-[#1C1E21] dark:text-white">
                      Select a room to inspect live
                    </p>
                    <p className="mt-1 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                      Watch messages stream in real time, remove offending messages, lock the room, or send official notices.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E6EB] px-4 py-3 dark:border-[#2A2E35]">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-base font-bold text-[#1C1E21] dark:text-white">
                            {inspectedRoom.id}
                          </span>
                          <span className="text-xs text-[#65676B] dark:text-[#A0A6AE]">
                            {inspectedRoom.members.length} member(s) · {inspectedRoom.messages.length} msgs
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          aria-label="Room plan tier"
                          value={inspectedRoom.planId}
                          onChange={(e) => handleSetRoomPlan(inspectedRoom.id, e.target.value as PlanId)}
                          className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-2.5 text-xs font-medium text-[#1C1E21] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                        >
                          <option value="free">Plan: Free</option>
                          <option value="pro">Plan: Standard</option>
                          <option value="business">Plan: Plus</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            handleRoomAction(inspectedRoom.id, inspectedRoom.locked ? 'unlock' : 'lock')
                          }
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E4E6EB] px-2.5 text-xs font-medium text-[#1C1E21] hover:bg-[#F0F2F5] dark:border-[#2A2E35] dark:text-white dark:hover:bg-[#23272F]"
                        >
                          {inspectedRoom.locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                          <span>{inspectedRoom.locked ? 'Unlock' : 'Lock'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRoomAction(inspectedRoom.id, 'clear')}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E4E6EB] px-2.5 text-xs font-medium text-[#D97706] hover:bg-[#D97706]/10 dark:border-[#2A2E35]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Clear</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRoomAction(inspectedRoom.id, 'close')}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#DC2626]/30 bg-[#DC2626]/10 px-2.5 text-xs font-semibold text-[#DC2626] hover:bg-[#DC2626]/20"
                        >
                          <Power className="h-3.5 w-3.5" />
                          <span>Close Room</span>
                        </button>
                      </div>
                    </div>

                    <div className="safechat-scroll max-h-[420px] flex-1 space-y-2.5 overflow-y-auto p-4">
                      {inspectedRoom.messages.length === 0 ? (
                        <p className="py-12 text-center text-xs text-[#65676B] dark:text-[#A0A6AE]">
                          No messages in this room yet.
                        </p>
                      ) : (
                        inspectedRoom.messages.map((m) => (
                          <div
                            key={m.id}
                            className="flex items-start justify-between gap-3 rounded-lg border border-[#E4E6EB] p-3 text-xs dark:border-[#2A2E35]"
                          >
                            <div className="flex min-w-0 items-start gap-2.5">
                              {m.kind === 'system' ? (
                                <span className="mt-0.5 font-mono text-[10px] font-semibold text-[#0084FF]">SYS</span>
                              ) : (
                                <Avatar name={m.senderName} color={m.senderColor} size="sm" />
                              )}
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-semibold text-[#1C1E21] dark:text-white">
                                    {m.senderName}
                                  </span>
                                  <span className="font-mono text-[11px] tabular-nums text-[#65676B] dark:text-[#8E95A0]">
                                    {formatTime(m.createdAt)}
                                  </span>
                                  {m.moderated && (
                                    <span className="text-[10px] font-medium text-[#D97706]">Filtered</span>
                                  )}
                                </div>
                                {m.kind === 'image' && m.imageData ? (
                                  <img
                                    src={m.imageData}
                                    alt="Room image"
                                    referrerPolicy="no-referrer"
                                    className="mt-1.5 max-h-40 rounded-lg border border-[#E4E6EB] dark:border-[#2A2E35]"
                                  />
                                ) : (
                                  <p className="mt-1 whitespace-pre-wrap break-words text-[#1C1E21] dark:text-[#E5E7EB]">
                                    {m.text}
                                  </p>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDeleteMessage(inspectedRoom.id, m.id)}
                              className="shrink-0 rounded p-1.5 text-[#65676B] hover:bg-[#DC2626]/10 hover:text-[#DC2626]"
                              title="Delete message"
                              aria-label="Delete message"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>

                    <form
                      onSubmit={sendRoomSystemMsg}
                      className="flex items-center gap-2 border-t border-[#E4E6EB] p-3 dark:border-[#2A2E35]"
                    >
                      <input
                        type="text"
                        value={systemMsgDraft}
                        onChange={(e) => setSystemMsgDraft(e.target.value)}
                        placeholder={`Send official admin notice to ${inspectedRoom.id}...`}
                        className="min-h-[40px] flex-1 rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs text-[#1C1E21] outline-none focus:border-[#0084FF] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                      />
                      <button
                        type="submit"
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0084FF] px-4 text-xs font-semibold text-white hover:bg-[#0073E0]"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Send Notice</span>
                      </button>
                    </form>
                  </>
                )}
              </div>
            </div>
          ) : tab === 'rate_limits' && rateDraft ? (
            <div className="max-w-4xl space-y-5">
              <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                  Rate limiting &amp; capacity
                </h2>
                <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                  Enforced authoritatively on the WebSocket server before any message broadcasts.
                </p>

                <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {[
                    { label: 'Max messages / window', key: 'maxMessagesPerWindow' as const, min: 1, max: 100 },
                    { label: 'Window duration (sec)', key: 'windowSeconds' as const, min: 1, max: 120 },
                    { label: 'Slow mode cooldown (sec)', key: 'slowModeSeconds' as const, min: 0, max: 120 },
                    { label: 'Max message length (chars)', key: 'maxMessageLength' as const, min: 40, max: 5000 },
                    { label: 'Max image size (KB)', key: 'maxImageKB' as const, min: 50, max: 2048 },
                    { label: 'Max concurrent chats', key: 'maxConcurrentRooms' as const, min: 1, max: 500 },
                    { label: 'Auto mute strike threshold', key: 'autoMuteStrikes' as const, min: 0, max: 50 },
                    { label: 'Auto mute duration (min)', key: 'autoMuteMinutes' as const, min: 1, max: 1440 },
                  ].map((field) => (
                    <label key={field.key} className="block">
                      <span className="mb-1.5 block text-xs font-medium text-[#65676B] dark:text-[#A0A6AE]">
                        {field.label}
                      </span>
                      <input
                        type="number"
                        min={field.min}
                        max={field.max}
                        value={rateDraft[field.key]}
                        onChange={(e) =>
                          setRateDraft({ ...rateDraft, [field.key]: Number(e.target.value) })
                        }
                        className="min-h-[40px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 font-mono text-sm tabular-nums text-[#1C1E21] outline-none focus:border-[#0084FF] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                      />
                    </label>
                  ))}
                  <div className="flex flex-col justify-center rounded-lg border border-dashed border-[#E4E6EB] px-3.5 py-2.5 text-xs text-[#65676B] dark:border-[#2A2E35] dark:text-[#A0A6AE]">
                    <span className="font-semibold text-[#1C1E21] dark:text-white">People per chat</span>
                    <span className="mt-0.5">Chats are fixed to 2 people</span>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                      Word &amp; spam filter
                    </h2>
                    <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                      Mask matching words with asterisks or block the message completely.
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <select
                      aria-label="Filter mode"
                      value={rateDraft.wordFilterMode}
                      onChange={(e) =>
                        setRateDraft({
                          ...rateDraft,
                          wordFilterMode: e.target.value === 'block' ? 'block' : 'mask',
                        })
                      }
                      className="min-h-[36px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs font-medium text-[#1C1E21] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    >
                      <option value="mask">Mode: Mask (***)</option>
                      <option value="block">Mode: Block message</option>
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        setRateDraft({ ...rateDraft, wordFilterEnabled: !rateDraft.wordFilterEnabled })
                      }
                      className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold ${
                        rateDraft.wordFilterEnabled
                          ? 'bg-[#16A34A]/15 text-[#15803D] dark:text-[#4ADE80]'
                          : 'bg-[#F0F2F5] text-[#65676B] dark:bg-[#1C1F26]'
                      }`}
                    >
                      {rateDraft.wordFilterEnabled ? 'Filter On' : 'Filter Off'}
                    </button>
                  </div>
                </div>
                <textarea
                  rows={3}
                  value={blockedWordsInput}
                  onChange={(e) => setBlockedWordsInput(e.target.value)}
                  placeholder="Enter words separated by commas..."
                  className="mt-4 w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] p-3 text-xs text-[#1C1E21] outline-none focus:border-[#0084FF] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                />
                <div className="mt-4 flex justify-end">
                  <button
                    type="button"
                    onClick={saveRateLimits}
                    className="min-h-[42px] rounded-xl bg-[#0084FF] px-5 text-sm font-semibold text-white hover:bg-[#0073E0]"
                  >
                    Apply Rate Limits Live
                  </button>
                </div>
              </div>
            </div>
          ) : tab === 'subscriptions' && plansDraft && settingsDraft ? (
            <div className="space-y-6">
              {/* Paid room reply access rules */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                  Paid room reply access
                </h2>
                <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                  Control how a room behaves when 1 user pays and texts a free user.
                </p>
                <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
                  {[
                    {
                      key: 'allowFreeReplyToPaid' as const,
                      title: 'Allow free user to reply to paid user',
                      desc: 'Once a paid member sends a message in a room, the other user can reply freely without hitting the Free daily cap.',
                      value: snapshot.settings.allowFreeReplyToPaid,
                    },
                    {
                      key: 'sponsorSharesFeatures' as const,
                      title: 'Share paid room features',
                      desc: 'Both people in the room benefit from the paid member’s higher rate limits, photos, and themes.',
                      value: snapshot.settings.sponsorSharesFeatures,
                    },
                    {
                      key: 'blurUnpaidContent' as const,
                      title: 'Blur room content for unpaid users',
                      desc: 'Messages remain visible but partially blurred until the user subscribes or a paid member unlocks replies in that room.',
                      value: snapshot.settings.blurUnpaidContent,
                    },
                  ].map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() =>
                        updateSettingsPatch(
                          { [item.key]: !item.value },
                          `${item.title} ${!item.value ? 'enabled' : 'disabled'}.`
                        )
                      }
                      className={`flex items-center justify-between gap-3 rounded-xl border p-4 text-left transition-colors ${
                        item.value
                          ? 'border-[#0084FF]/40 bg-[#0084FF]/5 dark:bg-[#0084FF]/10'
                          : 'border-[#E4E6EB] bg-white hover:bg-[#F8F9FB] dark:border-[#2A2E35] dark:bg-[#191C23]'
                      }`}
                    >
                      <div>
                        <p className="text-xs font-semibold text-[#1C1E21] dark:text-white">{item.title}</p>
                        <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#A0A6AE]">{item.desc}</p>
                      </div>
                      <span
                        className={`shrink-0 text-xs font-semibold ${
                          item.value ? 'text-[#0084FF]' : 'text-[#65676B]'
                        }`}
                      >
                        {item.value ? 'On' : 'Off'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Pending Upgrade Requests Queue */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="border-b border-[#E4E6EB] px-5 py-3.5 dark:border-[#2A2E35]">
                  <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                    Payment &amp; upgrade requests ({snapshot.upgradeRequests.length})
                  </h2>
                </div>
                {snapshot.upgradeRequests.length === 0 ? (
                  <p className="px-5 py-8 text-center text-xs text-[#65676B] dark:text-[#A0A6AE]">
                    No payment requests yet. Gift card, crypto, and transfer submissions appear here privately for verification.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#E4E6EB] text-[#65676B] dark:border-[#2A2E35] dark:text-[#A0A6AE]">
                        <tr>
                          <th className="px-4 py-2.5 font-medium">User</th>
                          <th className="px-4 py-2.5 font-medium">Room</th>
                          <th className="px-4 py-2.5 font-medium">Plan</th>
                          <th className="px-4 py-2.5 font-medium">Method</th>
                          <th className="px-4 py-2.5 font-medium">Proof / Code</th>
                          <th className="px-4 py-2.5 font-medium">Status</th>
                          <th className="px-4 py-2.5 text-right font-medium">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                        {snapshot.upgradeRequests.map((req) => (
                          <tr key={req.id}>
                            <td className="px-4 py-3 font-semibold text-[#1C1E21] dark:text-white">{req.userName}</td>
                            <td className="px-4 py-3 font-mono text-[#65676B] dark:text-[#A0A6AE]">{req.roomId || 'None'}</td>
                            <td className="px-4 py-3 font-medium text-[#0084FF]">
                              {req.requestedPlan === 'business' ? 'PLUS' : req.requestedPlan === 'pro' ? 'STANDARD' : 'FREE'}
                              {req.durationMonths ? ` · ${req.durationMonths} mo` : ''}
                              {req.quotedTotalUsd ? ` · $${req.quotedTotalUsd}` : ''}
                            </td>
                            <td className="px-4 py-3 text-[#1C1E21] dark:text-[#E5E7EB]">
                              {req.paymentMethodLabel || 'Manual'}
                            </td>
                            <td className="px-4 py-3">
                              {req.proofCode ? (
                                <div className="flex items-center gap-1.5">
                                  <span className="max-w-[180px] truncate font-mono text-[11px] text-[#1C1E21] dark:text-white" title={req.proofCode}>
                                    {req.proofCode}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => copyProofCode(req.proofCode)}
                                    className="rounded p-1 text-[#65676B] hover:bg-[#F0F2F5] dark:hover:bg-[#23272F]"
                                    title="Copy code"
                                    aria-label="Copy payment code"
                                  >
                                    <Copy className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[#65676B]">None</span>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`font-semibold ${
                                  req.status === 'approved'
                                    ? 'text-[#16A34A]'
                                    : req.status === 'declined'
                                    ? 'text-[#DC2626]'
                                    : 'text-[#D97706]'
                                }`}
                              >
                                {req.status}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right">
                              {req.status === 'pending' ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => resolveUpgrade(req.id, 'approve')}
                                    className="inline-flex items-center gap-1 rounded-lg bg-[#16A34A] px-2.5 py-1.5 font-semibold text-white hover:bg-[#15803D]"
                                  >
                                    <Check className="h-3.5 w-3.5" /> Approve
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => resolveUpgrade(req.id, 'decline')}
                                    className="inline-flex items-center gap-1 rounded-lg border border-[#E4E6EB] px-2.5 py-1.5 font-medium text-[#DC2626] hover:bg-[#DC2626]/10 dark:border-[#2A2E35]"
                                  >
                                    <X className="h-3.5 w-3.5" /> Decline
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[#65676B] dark:text-[#8E95A0]">Done</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Payment Methods Manager (Crypto, Gift Cards, Bank Transfer, Mobile Money, Custom) */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                  Accepted payment methods
                </h2>
                <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                  Add wallet addresses, accepted gift card brands, bank details, or custom methods. Only enabled methods show to users.
                </p>

                <div className="mt-4 space-y-3">
                  {(methodsDraft ?? []).map((method, idx) => (
                    <div
                      key={method.id}
                      className="rounded-xl border border-[#E4E6EB] p-4 dark:border-[#2A2E35]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={method.label}
                            onChange={(e) =>
                              setMethodsDraft((prev) =>
                                prev ? prev.map((m, i) => (i === idx ? { ...m, label: e.target.value } : m)) : prev
                              )
                            }
                            className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs font-semibold dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                          />
                          <select
                            aria-label="Payment method type"
                            value={method.type}
                            onChange={(e) =>
                              setMethodsDraft((prev) =>
                                prev
                                  ? prev.map((m, i) =>
                                      i === idx ? { ...m, type: e.target.value as PaymentMethodType } : m
                                    )
                                  : prev
                              )
                            }
                            className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-2.5 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                          >
                            <option value="crypto">Crypto</option>
                            <option value="gift_card">Gift Card</option>
                            <option value="bank_transfer">Bank Transfer</option>
                            <option value="mobile_money">Mobile Money</option>
                            <option value="card">Card / Link</option>
                            <option value="custom">Custom</option>
                          </select>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setMethodsDraft((prev) =>
                                prev ? prev.map((m, i) => (i === idx ? { ...m, enabled: !m.enabled } : m)) : prev
                              )
                            }
                            className={`min-h-[32px] rounded-lg px-2.5 text-xs font-semibold ${
                              method.enabled
                                ? 'bg-[#16A34A]/15 text-[#15803D] dark:text-[#4ADE80]'
                                : 'bg-[#F0F2F5] text-[#65676B] dark:bg-[#1C1F26]'
                            }`}
                          >
                            {method.enabled ? 'Enabled' : 'Disabled'}
                          </button>
                          <button
                            type="button"
                            onClick={() => deletePaymentMethod(method.id)}
                            className="rounded-lg p-1.5 text-[#DC2626] hover:bg-[#DC2626]/10"
                            title="Delete payment method"
                            aria-label={`Delete ${method.label}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
                        <input
                          type="text"
                          value={method.networkOrRegion}
                          onChange={(e) =>
                            setMethodsDraft((prev) =>
                              prev
                                ? prev.map((m, i) => (i === idx ? { ...m, networkOrRegion: e.target.value } : m))
                                : prev
                            )
                          }
                          placeholder="Network / accepted brands (e.g., TRC20 or Apple/Amazon)"
                          className="min-h-[36px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                        />
                        <input
                          type="text"
                          value={method.proofLabel}
                          onChange={(e) =>
                            setMethodsDraft((prev) =>
                              prev
                                ? prev.map((m, i) => (i === idx ? { ...m, proofLabel: e.target.value } : m))
                                : prev
                            )
                          }
                          placeholder="Proof input label (e.g., Gift Card Code)"
                          className="min-h-[36px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                        />
                      </div>
                      <textarea
                        rows={2}
                        value={method.instructions}
                        onChange={(e) =>
                          setMethodsDraft((prev) =>
                            prev
                              ? prev.map((m, i) => (i === idx ? { ...m, instructions: e.target.value } : m))
                              : prev
                          )
                        }
                        placeholder="Wallet address, accepted gift card brands, or transfer instructions..."
                        className="mt-2.5 w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] p-2.5 font-mono text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                      />
                      <div className="mt-2.5 flex justify-end">
                        <button
                          type="button"
                          onClick={() => savePaymentMethod(method)}
                          className="min-h-[34px] rounded-lg bg-[#0084FF] px-3.5 text-xs font-semibold text-white hover:bg-[#0073E0]"
                        >
                          Save Method
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Add New Payment Method Form */}
                <form
                  onSubmit={addPaymentMethod}
                  className="mt-5 rounded-xl border border-dashed border-[#E4E6EB] p-4 dark:border-[#2A2E35]"
                >
                  <p className="text-xs font-semibold text-[#1C1E21] dark:text-white">Add new payment method</p>
                  <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-3">
                    <input
                      type="text"
                      value={newMethod.label}
                      onChange={(e) => setNewMethod({ ...newMethod, label: e.target.value })}
                      placeholder="Name (Ethereum, Steam Card, Mobile Wallet)"
                      className="min-h-[36px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    />
                    <select
                      aria-label="New payment method type"
                      value={newMethod.type}
                      onChange={(e) =>
                        setNewMethod({ ...newMethod, type: e.target.value as PaymentMethodType })
                      }
                      className="min-h-[36px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    >
                      <option value="crypto">Crypto</option>
                      <option value="gift_card">Gift Card</option>
                      <option value="bank_transfer">Bank Transfer</option>
                      <option value="mobile_money">Mobile Money</option>
                      <option value="card">Card / Link</option>
                      <option value="custom">Custom</option>
                    </select>
                    <input
                      type="text"
                      value={newMethod.networkOrRegion}
                      onChange={(e) => setNewMethod({ ...newMethod, networkOrRegion: e.target.value })}
                      placeholder="Network / Region"
                      className="min-h-[36px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    />
                  </div>
                  <div className="mt-2.5 grid grid-cols-1 gap-2.5 md:grid-cols-3">
                    <input
                      type="text"
                      value={newMethod.instructions}
                      onChange={(e) => setNewMethod({ ...newMethod, instructions: e.target.value })}
                      placeholder="Wallet address or payment instructions"
                      className="min-h-[36px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 font-mono text-xs md:col-span-2 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    />
                    <button
                      type="submit"
                      className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg bg-[#0084FF] px-4 text-xs font-semibold text-white hover:bg-[#0073E0]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add Method</span>
                    </button>
                  </div>
                </form>
              </div>

              {/* Editable Plan Tier Cards */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                {(['free', 'pro', 'business'] as PlanId[]).map((planId) => {
                  const p = plansDraft[planId];
                  return (
                    <div
                      key={planId}
                      className="flex flex-col rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]"
                    >
                      <div className="flex items-center justify-between">
                        <h3 className="font-display text-base font-bold text-[#1C1E21] dark:text-white">
                          {p.name}
                        </h3>
                        <span className="font-mono text-xs tabular-nums text-[#65676B] dark:text-[#A0A6AE]">
                          {planId}
                        </span>
                      </div>

                      <div className="mt-4 space-y-3 text-xs">
                        {planId !== 'free' && (
                          <>
                            <label className="block">
                              <span className="mb-1 block text-[#65676B] dark:text-[#A0A6AE]">
                                Regular list price / mo ($)
                              </span>
                              <input
                                type="number"
                                min={0}
                                value={p.listPriceMonthly}
                                onChange={(e) =>
                                  setPlansDraft({
                                    ...plansDraft,
                                    [planId]: { ...p, listPriceMonthly: Number(e.target.value) },
                                  })
                                }
                                className="min-h-[36px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 font-mono tabular-nums dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                              />
                            </label>
                            <div className="space-y-2 rounded-lg border border-[#E4E6EB] bg-[#F8F9FB] p-3 dark:border-[#2A2E35] dark:bg-[#191C23]">
                              <p className="text-[11px] font-semibold text-[#1C1E21] dark:text-white">
                                Discounted term totals (${MIN_SUBSCRIPTION_TOTAL} min)
                              </p>
                              {BILLING_DURATIONS.map((months) => {
                                const q = getPlanTermQuote(p, months);
                                return (
                                  <label key={months} className="block">
                                    <span className="mb-1 flex items-center justify-between text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                                      <span>{months} mo total ($)</span>
                                      <span className="font-mono text-[#16A34A]">
                                        ${q.monthly}/mo ({q.discountPercent}% off)
                                      </span>
                                    </span>
                                    <input
                                      type="number"
                                      min={MIN_SUBSCRIPTION_TOTAL}
                                      value={p.termPrices?.[months] ?? q.total}
                                      onChange={(e) =>
                                        setPlansDraft({
                                          ...plansDraft,
                                          [planId]: {
                                            ...p,
                                            termPrices: {
                                              ...p.termPrices,
                                              [months]: Number(e.target.value),
                                            },
                                          },
                                        })
                                      }
                                      className="min-h-[34px] w-full rounded-lg border border-[#E4E6EB] bg-white px-3 font-mono tabular-nums dark:border-[#2A2E35] dark:bg-[#111318] dark:text-white"
                                    />
                                  </label>
                                );
                              })}
                            </div>
                          </>
                        )}

                        <label className="block">
                          <span className="mb-1 block text-[#65676B] dark:text-[#A0A6AE]">
                            Daily message limit (0 = unlimited)
                          </span>
                          <input
                            type="number"
                            min={0}
                            value={p.dailyMessageLimit}
                            onChange={(e) =>
                              setPlansDraft({
                                ...plansDraft,
                                [planId]: { ...p, dailyMessageLimit: Number(e.target.value) },
                              })
                            }
                            className="min-h-[36px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 font-mono tabular-nums dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                          />
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-[#65676B] dark:text-[#A0A6AE]">Rate multiplier</span>
                          <input
                            type="number"
                            step="0.5"
                            min={0.5}
                            max={10}
                            value={p.rateLimitMultiplier}
                            onChange={(e) =>
                              setPlansDraft({
                                ...plansDraft,
                                [planId]: { ...p, rateLimitMultiplier: Number(e.target.value) },
                              })
                            }
                            className="min-h-[36px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 font-mono tabular-nums dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                          />
                        </label>

                        <div className="space-y-2 pt-2">
                          {[
                            { key: 'allowImages' as const, label: 'Allow photo sharing' },
                            { key: 'allowVoiceCalls' as const, label: 'Allow voice calls' },
                            { key: 'allowVideoCalls' as const, label: 'Allow video calls' },
                            { key: 'allowCustomThemes' as const, label: 'Allow custom themes' },
                            { key: 'allowReactions' as const, label: 'Allow emoji reactions' },
                          ].map((feat) => (
                            <label key={feat.key} className="flex cursor-pointer items-center justify-between">
                              <span className="text-[#1C1E21] dark:text-[#E5E7EB]">{feat.label}</span>
                              <input
                                type="checkbox"
                                checked={p[feat.key]}
                                onChange={(e) =>
                                  setPlansDraft({
                                    ...plansDraft,
                                    [planId]: { ...p, [feat.key]: e.target.checked },
                                  })
                                }
                                className="h-4 w-4 accent-[#0084FF]"
                              />
                            </label>
                          ))}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => savePlan(planId)}
                        className="mt-5 min-h-[38px] w-full rounded-lg bg-[#0084FF] px-4 text-xs font-semibold text-white hover:bg-[#0073E0]"
                      >
                        Save {p.name} Tier
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Upgrade Prompt Copy */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                  Upgrade prompt messaging
                </h2>
                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                  <input
                    type="text"
                    value={settingsDraft.upgradeHeadline}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, upgradeHeadline: e.target.value })
                    }
                    placeholder="Headline"
                    className="min-h-[40px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                  />
                  <input
                    type="text"
                    value={settingsDraft.upgradeSubtitle}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, upgradeSubtitle: e.target.value })
                    }
                    placeholder="Subtitle"
                    className="min-h-[40px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                  />
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      updateSettingsPatch(
                        {
                          upgradeHeadline: settingsDraft.upgradeHeadline,
                          upgradeSubtitle: settingsDraft.upgradeSubtitle,
                        },
                        'Upgrade prompt copy saved.'
                      )
                    }
                    className="min-h-[38px] rounded-lg border border-[#E4E6EB] bg-white px-4 text-xs font-semibold text-[#1C1E21] hover:bg-[#F0F2F5] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                  >
                    Save Prompt Copy
                  </button>
                </div>
              </div>
            </div>
          ) : tab === 'users' ? (
            <div className="space-y-6">
              <div className="rounded-xl border border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E6EB] px-4 py-3 dark:border-[#2A2E35]">
                  <div className="relative w-full max-w-xs">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#65676B]" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search users or rooms..."
                      className="min-h-[36px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] pl-9 pr-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    />
                  </div>
                  <input
                    type="text"
                    value={banReasonDraft}
                    onChange={(e) => setBanReasonDraft(e.target.value)}
                    placeholder="Ban reason (optional)"
                    className="min-h-[36px] w-full max-w-xs rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                  />
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E4E6EB] text-[#65676B] dark:border-[#2A2E35] dark:text-[#A0A6AE]">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">User</th>
                        <th className="px-4 py-2.5 font-medium">Room</th>
                        <th className="px-4 py-2.5 font-medium">Subscription</th>
                        <th className="px-4 py-2.5 font-medium">Plan</th>
                        <th className="px-4 py-2.5 text-right font-medium">Msgs Today</th>
                        <th className="px-4 py-2.5 text-right font-medium">Hits</th>
                        <th className="px-4 py-2.5 font-medium">State</th>
                        <th className="px-4 py-2.5 text-right font-medium">Controls</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                      {filteredUsers.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="px-4 py-8 text-center text-[#65676B] dark:text-[#A0A6AE]">
                            No users in active rooms yet.
                          </td>
                        </tr>
                      ) : (
                        filteredUsers.map((u) => {
                          const muted = Boolean(u.mutedUntil && u.mutedUntil > Date.now());
                          const subscribed = Boolean(u.isSubscribed ?? u.planId !== 'free');
                          const restricted = Boolean(u.restrictedFromMessaging);
                          return (
                            <tr key={`${u.roomId}_${u.id}`}>
                              <td className="px-4 py-2.5">
                                <div className="flex items-center gap-2">
                                  <Avatar name={u.name} color={u.avatarColor} size="sm" online={u.online} showPresence />
                                  <span className="font-semibold text-[#1C1E21] dark:text-white">{u.name}</span>
                                </div>
                              </td>
                              <td className="px-4 py-2.5 font-mono text-[#65676B] dark:text-[#A0A6AE]">{u.roomId}</td>
                              <td className="px-4 py-2.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUserAction(u.id, u.name, 'plan', {
                                      planId: subscribed ? 'free' : 'pro',
                                    })
                                  }
                                  className={`min-h-[28px] whitespace-nowrap rounded-lg border px-2.5 text-[11px] font-semibold transition-colors ${
                                    subscribed
                                      ? 'border-[#16A34A]/35 bg-[#16A34A]/10 text-[#15803D] hover:bg-[#16A34A]/15 dark:text-[#4ADE80]'
                                      : 'border-[#E4E6EB] bg-[#F5F6F8] text-[#65676B] hover:bg-[#E4E6EB] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-[#A0A6AE]'
                                  }`}
                                  title={subscribed ? 'Click to unsubscribe user' : 'Click to mark user subscribed (Standard)'}
                                >
                                  {subscribed ? 'Subscribed' : 'Unsubscribed'}
                                </button>
                              </td>
                              <td className="px-4 py-2.5">
                                <select
                                  aria-label={`Plan for ${u.name}`}
                                  value={u.planId}
                                  onChange={(e) =>
                                    handleUserAction(u.id, u.name, 'plan', { planId: e.target.value as PlanId })
                                  }
                                  className="rounded border border-[#E4E6EB] bg-[#F5F6F8] px-2 py-1 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                                >
                                  <option value="free">Free</option>
                                  <option value="pro">Standard</option>
                                  <option value="business">Plus</option>
                                </select>
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#1C1E21] dark:text-white">
                                {u.messagesSentToday}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#D97706]">
                                {u.rateLimitHits}
                              </td>
                              <td className="px-4 py-2.5">
                                <span
                                  className={`font-medium ${
                                    restricted
                                      ? 'text-[#DC2626]'
                                      : muted
                                      ? 'text-[#D97706]'
                                      : u.online
                                      ? 'text-[#16A34A]'
                                      : 'text-[#65676B]'
                                  }`}
                                >
                                  {restricted ? 'Restricted' : muted ? 'Muted' : u.online ? 'Online' : 'Offline'}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUserAction(u.id, u.name, restricted ? 'unrestrict' : 'restrict')
                                    }
                                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors ${
                                      restricted
                                        ? 'border-[#16A34A]/35 bg-[#16A34A]/10 text-[#15803D] hover:bg-[#16A34A]/15 dark:text-[#4ADE80]'
                                        : 'border-[#DC2626]/30 bg-[#DC2626]/10 text-[#DC2626] hover:bg-[#DC2626]/20'
                                    }`}
                                    title={restricted ? 'Allow user to send messages' : 'Restrict user from messaging'}
                                  >
                                    {restricted ? (
                                      <>
                                        <ShieldCheck className="h-3.5 w-3.5" />
                                        <span>Allow</span>
                                      </>
                                    ) : (
                                      <>
                                        <ShieldBan className="h-3.5 w-3.5" />
                                        <span>Restrict</span>
                                      </>
                                    )}
                                  </button>
                                  {muted ? (
                                    <button
                                      type="button"
                                      onClick={() => handleUserAction(u.id, u.name, 'unmute')}
                                      className="rounded p-1.5 text-[#16A34A] hover:bg-[#16A34A]/10"
                                      title="Unmute"
                                    >
                                      <Volume2 className="h-4 w-4" />
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => handleUserAction(u.id, u.name, 'mute', { minutes: 5 })}
                                      className="rounded p-1.5 text-[#D97706] hover:bg-[#D97706]/10"
                                      title="Mute 5 min"
                                    >
                                      <VolumeX className="h-4 w-4" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleUserAction(u.id, u.name, 'kick')}
                                    className="rounded p-1.5 text-[#65676B] hover:bg-[#F0F2F5] dark:hover:bg-[#23272F]"
                                    title="Kick from room"
                                  >
                                    <UserX className="h-4 w-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleUserAction(u.id, u.name, 'ban')}
                                    className="rounded p-1.5 text-[#DC2626] hover:bg-[#DC2626]/10"
                                    title="Ban user"
                                  >
                                    <Ban className="h-4 w-4" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Banned List */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="border-b border-[#E4E6EB] px-4 py-3 dark:border-[#2A2E35]">
                  <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                    Banned users ({snapshot.bans.length})
                  </h2>
                </div>
                {snapshot.bans.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-[#65676B] dark:text-[#A0A6AE]">
                    No banned users.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                    {snapshot.bans.map((b) => (
                      <li key={b.id} className="flex items-center justify-between gap-3 px-4 py-3 text-xs">
                        <div>
                          <span className="font-semibold text-[#1C1E21] dark:text-white">{b.userName}</span>
                          <span className="ml-2 text-[#65676B] dark:text-[#A0A6AE]">· {b.reason}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleUnban(b.userId)}
                          className="font-semibold text-[#0084FF] hover:underline"
                        >
                          Unban
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : tab === 'broadcast' && settingsDraft ? (
            <div className="max-w-3xl space-y-6">
              <form
                onSubmit={handlePushBroadcast}
                className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                      Push live broadcast banner
                    </h2>
                    <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                      Appears instantly at the top of every room (or one specific room code).
                    </p>
                  </div>
                  {snapshot.broadcast && (
                    <button
                      type="button"
                      onClick={handleClearBroadcast}
                      className="text-xs font-semibold text-[#DC2626] hover:underline"
                    >
                      Clear active banner
                    </button>
                  )}
                </div>

                <textarea
                  rows={2}
                  value={bcastMsg}
                  onChange={(e) => setBcastMsg(e.target.value)}
                  maxLength={240}
                  placeholder="e.g., Welcome to SafeChat. Standard unlocks photos and voice calls."
                  className="mt-4 w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] p-3 text-xs text-[#1C1E21] outline-none focus:border-[#0084FF] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                />

                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <input
                    type="text"
                    value={bcastTarget}
                    onChange={(e) => setBcastTarget(e.target.value.toUpperCase())}
                    placeholder="All rooms (or room code)"
                    className="min-h-[38px] flex-1 rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 font-mono text-xs uppercase dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                  />
                  <select
                    aria-label="Broadcast tone"
                    value={bcastTone}
                    onChange={(e) => setBcastTone(e.target.value as 'info' | 'warning' | 'promo')}
                    className="min-h-[38px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                  >
                    <option value="info">Info banner</option>
                    <option value="warning">Warning banner</option>
                    <option value="promo">Upgrade / Promo</option>
                  </select>
                  <button
                    type="submit"
                    className="min-h-[38px] rounded-lg bg-[#0084FF] px-4 text-xs font-semibold text-white hover:bg-[#0073E0]"
                  >
                    Push Live
                  </button>
                </div>
              </form>

              <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                  Global SafeChat defaults
                </h2>
                <div className="mt-4 space-y-4 text-xs">
                  <label className="block">
                    <span className="mb-1 block text-[#65676B] dark:text-[#A0A6AE]">Welcome message</span>
                    <input
                      type="text"
                      value={settingsDraft.welcomeNotice}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, welcomeNotice: e.target.value })
                      }
                      className="min-h-[40px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[#65676B] dark:text-[#A0A6AE]">Default room theme</span>
                    <select
                      value={settingsDraft.defaultTheme}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, defaultTheme: e.target.value as ThemeId })
                      }
                      className="min-h-[40px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    >
                      {THEME_PRESETS.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        updateSettingsPatch(
                          {
                            welcomeNotice: settingsDraft.welcomeNotice,
                            defaultTheme: settingsDraft.defaultTheme,
                          },
                          'Global defaults saved.'
                        )
                      }
                      className="min-h-[38px] rounded-lg bg-[#0084FF] px-4 font-semibold text-white hover:bg-[#0073E0]"
                    >
                      Save Defaults
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : tab === 'audit' ? (
            <div className="rounded-xl border border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#14171D]">
              <div className="flex flex-wrap items-center gap-3 border-b border-[#E4E6EB] p-4 dark:border-[#2A2E35]">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#65676B]" />
                  <input
                    type="text"
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                    placeholder="Search audit events..."
                    className="min-h-[36px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] pl-9 pr-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                  />
                </div>
                <select
                  aria-label="Filter by category"
                  value={auditCat}
                  onChange={(e) => setAuditCat(e.target.value)}
                  className="min-h-[36px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                >
                  <option value="all">All categories</option>
                  <option value="room">Room</option>
                  <option value="message">Message</option>
                  <option value="rate_limit">Rate limit</option>
                  <option value="moderation">Moderation</option>
                  <option value="subscription">Subscription</option>
                  <option value="settings">Settings</option>
                  <option value="broadcast">Broadcast</option>
                  <option value="auth">Auth</option>
                </select>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E4E6EB] text-[#65676B] dark:border-[#2A2E35] dark:text-[#A0A6AE]">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Time</th>
                      <th className="px-4 py-2.5 font-medium">Category</th>
                      <th className="px-4 py-2.5 font-medium">Severity</th>
                      <th className="px-4 py-2.5 font-medium">Actor</th>
                      <th className="px-4 py-2.5 font-medium">Event</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                    {filteredAudit.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-[#65676B] dark:text-[#A0A6AE]">
                          No matching audit entries.
                        </td>
                      </tr>
                    ) : (
                      filteredAudit.map((entry) => (
                        <tr key={entry.id}>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono tabular-nums text-[#65676B] dark:text-[#8E95A0]">
                            {formatTime(entry.timestamp)}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-[#1C1E21] dark:text-white">
                            {entry.category}
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`font-semibold ${
                                entry.severity === 'critical'
                                  ? 'text-[#DC2626]'
                                  : entry.severity === 'warning'
                                  ? 'text-[#D97706]'
                                  : 'text-[#65676B] dark:text-[#A0A6AE]'
                              }`}
                            >
                              {entry.severity}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-[#1C1E21] dark:text-[#E5E7EB]">{entry.actor}</td>
                          <td className="px-4 py-2.5 text-[#65676B] dark:text-[#A0A6AE]">{entry.summary}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}
