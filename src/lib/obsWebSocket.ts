// Lightweight client-side OBS Studio WebSocket v5 connector (pure WebSocket + Web Crypto API).
// Password is never stored or transmitted anywhere except the user's own OBS WebSocket server.

export type ObsConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface ObsSceneInfo {
  name: string;
  index: number;
}

export interface ObsStatusSnapshot {
  state: ObsConnectionState;
  error: string | null;
  obsVersion: string | null;
  virtualCamActive: boolean;
  currentScene: string;
  scenes: ObsSceneInfo[];
}

interface PendingObsRequest {
  resolve: (data: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

async function sha256Base64(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const arr = new Uint8Array(digest);
  let binary = '';
  for (let i = 0; i < arr.length; i += 1) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary);
}

async function computeObsAuth(password: string, salt: string, challenge: string): Promise<string> {
  const secret = await sha256Base64(password + salt);
  return sha256Base64(secret + challenge);
}

export function isValidObsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'ws:' || parsed.protocol === 'wss:';
  } catch {
    return false;
  }
}

export function isMixedContentObsUrl(raw: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const parsed = new URL(raw.trim());
    const isLocalHost = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]';
    return window.location.protocol === 'https:' && parsed.protocol === 'ws:' && !isLocalHost;
  } catch {
    return false;
  }
}

export class ObsWebSocketClient {
  private ws: WebSocket | null = null;
  private reqSeq = 0;
  private pending = new Map<string, PendingObsRequest>();
  private snapshot: ObsStatusSnapshot = {
    state: 'disconnected',
    error: null,
    obsVersion: null,
    virtualCamActive: false,
    currentScene: '',
    scenes: [],
  };
  private onUpdate: (snapshot: ObsStatusSnapshot) => void;

  constructor(onUpdate: (snapshot: ObsStatusSnapshot) => void) {
    this.onUpdate = onUpdate;
  }

  private emit(partial: Partial<ObsStatusSnapshot>) {
    this.snapshot = { ...this.snapshot, ...partial };
    this.onUpdate(this.snapshot);
  }

  private clearPending(reason: string) {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
      this.pending.delete(id);
    }
  }

  public disconnect() {
    this.clearPending('Disconnected from OBS.');
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      try {
        this.ws.close();
      } catch {
        // ignore close error
      }
      this.ws = null;
    }
    this.emit({
      state: 'disconnected',
      error: null,
      obsVersion: null,
      virtualCamActive: false,
      currentScene: '',
      scenes: [],
    });
  }

  public connect(rawUrl: string, password: string) {
    this.disconnect();
    const trimmedUrl = rawUrl.trim();
    if (!isValidObsUrl(trimmedUrl)) {
      this.emit({
        state: 'error',
        error: 'Enter a valid WebSocket URL starting with ws:// or wss:// (e.g. ws://127.0.0.1:4455).',
      });
      return;
    }

    this.emit({ state: 'connecting', error: null });

    let ws: WebSocket;
    try {
      ws = new WebSocket(trimmedUrl, 'obswebsocket.json');
    } catch {
      this.emit({
        state: 'error',
        error:
          window.location.protocol === 'https:' && trimmedUrl.startsWith('ws://')
            ? 'Your browser blocked ws:// from an HTTPS page. You can still pick OBS Virtual Camera in the camera list above without connecting WebSocket.'
            : 'Could not open WebSocket connection to OBS Studio.',
      });
      return;
    }

    this.ws = ws;
    let identified = false;

    ws.onmessage = async (event) => {
      let msg: { op?: number; d?: Record<string, unknown> };
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      const op = msg.op;
      const d = msg.d ?? {};

      // Op 0: Hello
      if (op === 0) {
        const obsVersion = typeof d.obsStudioVersion === 'string' ? d.obsStudioVersion : null;
        this.emit({ obsVersion });
        const identifyPayload: Record<string, unknown> = {
          rpcVersion: 1,
          // Subscribe to Scenes (4) and Outputs (64) events
          eventSubscriptions: 4 | 64,
        };
        const auth = d.authentication as { challenge?: string; salt?: string } | undefined;
        if (auth && typeof auth.challenge === 'string' && typeof auth.salt === 'string') {
          if (!password) {
            this.disconnect();
            this.emit({
              state: 'error',
              error: 'OBS WebSocket requires a password. Enter it from Tools → WebSocket Server Settings.',
            });
            return;
          }
          try {
            identifyPayload.authentication = await computeObsAuth(password, auth.salt, auth.challenge);
          } catch {
            this.disconnect();
            this.emit({
              state: 'error',
              error: 'Could not compute OBS authentication challenge in this browser.',
            });
            return;
          }
        }
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ op: 1, d: identifyPayload }));
        }
        return;
      }

      // Op 2: Identified
      if (op === 2) {
        identified = true;
        this.emit({ state: 'connected', error: null });
        void this.refreshState();
        return;
      }

      // Op 5: Event
      if (op === 5) {
        const eventType = typeof d.eventType === 'string' ? d.eventType : '';
        const eventData = (d.eventData ?? {}) as Record<string, unknown>;
        if (eventType === 'VirtualcamStateChanged') {
          this.emit({ virtualCamActive: Boolean(eventData.outputActive) });
        } else if (eventType === 'CurrentProgramSceneChanged' && typeof eventData.sceneName === 'string') {
          this.emit({ currentScene: eventData.sceneName });
        } else if (eventType === 'SceneListChanged' && Array.isArray(eventData.scenes)) {
          const parsedScenes = eventData.scenes
            .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
            .map((s, idx) => ({
              name: String(s.sceneName ?? ''),
              index: typeof s.sceneIndex === 'number' ? s.sceneIndex : idx,
            }))
            .filter((s) => Boolean(s.name));
          this.emit({ scenes: parsedScenes });
        }
        return;
      }

      // Op 7: RequestResponse
      if (op === 7 && typeof d.requestId === 'string') {
        const entry = this.pending.get(d.requestId);
        if (!entry) return;
        clearTimeout(entry.timer);
        this.pending.delete(d.requestId);
        const status = d.requestStatus as { result?: boolean; comment?: string } | undefined;
        if (status?.result === false) {
          entry.reject(new Error(status.comment || 'OBS request failed.'));
        } else {
          entry.resolve((d.responseData ?? {}) as Record<string, unknown>);
        }
      }
    };

    ws.onerror = () => {
      if (!identified) {
        this.emit({
          state: 'error',
          error:
            'Could not reach OBS Studio. Check that OBS is open, WebSocket Server is enabled (port 4455), or select OBS Virtual Camera directly above.',
        });
      }
    };

    ws.onclose = (ev) => {
      this.clearPending('OBS connection closed.');
      this.ws = null;
      if (ev.code === 4009) {
        this.emit({
          state: 'error',
          error: 'Wrong OBS WebSocket password. Check Tools → WebSocket Server Settings in OBS.',
        });
        return;
      }
      if (this.snapshot.state === 'connected') {
        this.emit({
          state: 'disconnected',
          error: null,
          virtualCamActive: false,
          currentScene: '',
          scenes: [],
        });
      } else if (this.snapshot.state === 'connecting') {
        this.emit({
          state: 'error',
          error:
            'Could not connect to OBS Studio. Make sure OBS WebSocket Server is enabled under Tools → WebSocket Server Settings.',
        });
      }
    };
  }

  public request(requestType: string, requestData?: Record<string, unknown>): Promise<Record<string, unknown>> {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('Not connected to OBS Studio.'));
    }
    const requestId = `safechat-obs-${++this.reqSeq}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error(`OBS request timed out: ${requestType}`));
      }, 6000);
      this.pending.set(requestId, { resolve, reject, timer });
      ws.send(
        JSON.stringify({
          op: 6,
          d: {
            requestType,
            requestId,
            ...(requestData ? { requestData } : {}),
          },
        })
      );
    });
  }

  public async refreshState(): Promise<void> {
    try {
      const [vcam, sceneData] = await Promise.all([
        this.request('GetVirtualCamStatus').catch(() => ({} as Record<string, unknown>)),
        this.request('GetSceneList').catch(() => ({} as Record<string, unknown>)),
      ]);
      const rawScenes = Array.isArray(sceneData.scenes) ? sceneData.scenes : [];
      const scenes: ObsSceneInfo[] = rawScenes
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
        .map((s, idx) => ({
          name: String(s.sceneName ?? ''),
          index: typeof s.sceneIndex === 'number' ? s.sceneIndex : idx,
        }))
        .filter((s) => Boolean(s.name));
      this.emit({
        virtualCamActive: Boolean(vcam.outputActive),
        currentScene: typeof sceneData.currentProgramSceneName === 'string' ? sceneData.currentProgramSceneName : '',
        scenes,
      });
    } catch {
      // ignore transient state refresh error
    }
  }

  public async toggleVirtualCam(): Promise<boolean> {
    const res = await this.request('ToggleVirtualCam');
    const active = Boolean(res.outputActive);
    this.emit({ virtualCamActive: active });
    return active;
  }

  public async setScene(sceneName: string): Promise<void> {
    await this.request('SetCurrentProgramScene', { sceneName });
    this.emit({ currentScene: sceneName });
  }
}
