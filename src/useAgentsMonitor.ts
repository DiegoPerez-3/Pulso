import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  agentsApi,
  emptyAgentsSnapshot,
  type AgentSession,
  type AgentsSnapshot,
  type AntigravityQuotas,
} from './agentsApi';
import { desktop } from './storage';

export type AgentToast = {
  id: string;
  title: string;
  providerLabel: string;
};

const POLL_MS = 6000;
const QUOTA_POLL_MS = 5 * 60 * 1000;

function providerName(provider: string): string {
  return provider === 'codex' ? 'Codex' : 'Antigravity';
}

export function useAgentsMonitor(enabled = true, poll = true) {
  const epoch = useRef(0);
  const activity = useRef(0);
  const [failed, setFailed] = useState(false);
  const [snapshot, setSnapshot] = useState<AgentsSnapshot>(() => emptyAgentsSnapshot());
  const [loading, setLoading] = useState<boolean>(() => agentsApi.hasLiveSource());
  const [toast, setToast] = useState<AgentToast | null>(null);
  const [quotas, setQuotas] = useState<AntigravityQuotas | null>();
  const quotaPending = useRef<Promise<void> | null>(null);
  const quotaRequestedAt = useRef(0);
  const prevStatus = useRef<Map<string, AgentSession>>(new Map());
  const toastTimer = useRef<number | undefined>(undefined);

  const dismissToast = useCallback(() => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast(null);
  }, []);

  const refreshActivity = useCallback(async () => {
    if (!enabled || !agentsApi.hasLiveSource()) {
      setLoading(false);
      return;
    }
    const version = ++activity.current;
    try {
      const next = await agentsApi.snapshot();
      if (version !== activity.current) return;
      setFailed(!!next.unreadable?.length);
      const map = prevStatus.current;
      for (const agent of next.agents) {
        const previous = map.get(agent.id);
        if (
          previous &&
          (previous.status === 'running' || previous.status === 'waiting') &&
          agent.status === 'idle'
        ) {
          const item: AgentToast = {
            id: agent.id,
            title: agent.title,
            providerLabel: providerName(agent.provider),
          };
          setToast(item);
          if (toastTimer.current) window.clearTimeout(toastTimer.current);
          toastTimer.current = window.setTimeout(() => setToast(null), 6000);
          if (
            typeof Notification !== 'undefined' &&
            Notification.permission === 'granted' &&
            document.visibilityState === 'hidden'
          ) {
            try {
              new Notification(`${item.providerLabel} terminó`, {
                body: item.title,
              });
            } catch {
              // Ignore OS notification denial
            }
          }
        }
      }
      const updated = new Map<string, AgentSession>();
      for (const agent of next.agents) updated.set(agent.id, agent);
      prevStatus.current = updated;
      setSnapshot((previous) => {
        const missing = next.unreadable;
        if (!missing?.length) return next;
        // Retain the last sessions for just the unavailable providers.
        const agents = [
          ...next.agents,
          ...previous.agents.filter((item) => missing.some((id) => item.provider === id)),
        ];
        return {
          ...next,
          agents,
          activeCount: agents.filter((a) => a.status === 'running').length,
          waitingCount: agents.filter((a) => a.status === 'waiting').length,
        };
      });
    } catch {
      if (version === activity.current) setFailed(true);
    } finally {
      if (version === activity.current) setLoading(false);
    }
  }, [enabled]);

  const refreshQuotas = useCallback(() => {
    if (!enabled) return Promise.resolve();
    const version = epoch.current;
    if (quotaPending.current) return quotaPending.current;
    quotaRequestedAt.current = Date.now();
    quotaPending.current = agentsApi
      .antigravityQuotas()
      .then((next) => {
        if (version === epoch.current) setQuotas(next);
      })
      .catch(() => {
        if (version === epoch.current) setQuotas(null);
      })
      .finally(() => {
        if (version === epoch.current) quotaPending.current = null;
      });
    return quotaPending.current;
  }, [enabled]);

  const refresh = useCallback(async () => {
    await Promise.all([refreshActivity(), refreshQuotas()]);
  }, [refreshActivity, refreshQuotas]);

  useEffect(() => {
    if (!enabled) {
      setFailed(false);
      setSnapshot(emptyAgentsSnapshot());
      setLoading(false);
      setToast(null);
      setQuotas(undefined);
      prevStatus.current.clear();
      return;
    }
    const pollWhenVisible = () => {
      if (document.visibilityState !== 'visible') return;
      void refreshActivity();
      if (Date.now() - quotaRequestedAt.current >= QUOTA_POLL_MS) void refreshQuotas();
    };
    setLoading(true);
    void refresh();
    const timer = poll ? window.setInterval(pollWhenVisible, POLL_MS) : undefined;
    if (poll) document.addEventListener('visibilitychange', pollWhenVisible);
    return () => {
      epoch.current++;
      activity.current++;
      quotaPending.current = null;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', pollWhenVisible);
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, [enabled, poll, refresh, refreshActivity, refreshQuotas]);

  const snapshotWithQuotas = useMemo(
    () =>
      desktop && !window.__WEEKORA_AGENTS_MOCK__
        ? {
            ...snapshot,
            limits: {
              ...snapshot.limits,
              antigravity: { ...snapshot.limits.antigravity, quotas, quotasLoading: quotas === undefined },
            },
          }
        : snapshot,
    [snapshot, quotas]
  );

  return {
    snapshot: snapshotWithQuotas,
    loading,
    failed,
    toast,
    dismissToast,
    refresh,
  };
}
