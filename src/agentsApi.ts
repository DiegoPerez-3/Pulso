import { invoke } from '@tauri-apps/api/core';
import { desktop } from './storage';

export type AgentStatus = 'running' | 'waiting' | 'idle';
export type AgentProvider = 'antigravity' | 'codex';

export type AgentSession = {
  id: string;
  provider: AgentProvider | string;
  title: string;
  status: AgentStatus | string;
  workspace?: string | null;
  workspacePath?: string | null;
  model?: string | null;
  updatedAtMs: number;
  stepCount: number;
  subagentCount: number;
  tokensUsed?: number | null;
};

export type CodexLimits = {
  planType?: string | null;
  primaryUsedPercent: number;
  primaryWindowMinutes: number;
  primaryResetsAtMs?: number | null;
  secondaryUsedPercent?: number | null;
  secondaryWindowMinutes?: number | null;
  secondaryResetsAtMs?: number | null;
  creditsBalance?: string | null;
  creditsUnlimited: boolean;
  observedAtMs: number;
};

export type AntigravityUsage = {
  todaySessions: number;
  todayInputTokens: number;
  todayOutputTokens: number;
  todayCacheReadTokens: number;
  lastModel?: string | null;
  quotaNote: string;
  quotas?: AntigravityQuotas | null;
  quotasLoading?: boolean;
};

export type QuotaWindow = {
  minutes: number;
  remainingPercent: number;
  resetsAtMs?: number | null;
};

export type AntigravityQuotas = {
  observedAtMs: number;
  groups: { name: string; windows: QuotaWindow[] }[];
};

export type AgentsSnapshot = {
  unreadable?: AgentProvider[];
  generatedAtMs: number;
  activeCount: number;
  waitingCount: number;
  agents: AgentSession[];
  limits: {
    codex?: CodexLimits | null;
    antigravity: AntigravityUsage;
  };
  sources: {
    antigravityPresent: boolean;
    codexPresent: boolean;
  };
};

declare global {
  interface Window {
    __WEEKORA_AGENTS_MOCK__?: AgentsSnapshot;
  }
}

export function emptyAgentsSnapshot(now = Date.now()): AgentsSnapshot {
  return {
    generatedAtMs: now,
    activeCount: 0,
    waitingCount: 0,
    agents: [],
    limits: {
      codex: null,
      antigravity: {
        todaySessions: 0,
        todayInputTokens: 0,
        todayOutputTokens: 0,
        todayCacheReadTokens: 0,
        lastModel: null,
        quotaNote:
          'Consultá las cuotas en Antigravity con /usage. Los tokens de este equipo corresponden a las últimas 24 horas.',
      },
    },
    sources: {
      antigravityPresent: false,
      codexPresent: false,
    },
  };
}

export const agentsApi = {
  hasLiveSource(): boolean {
    return desktop || Boolean(window.__WEEKORA_AGENTS_MOCK__);
  },
  async snapshot(): Promise<AgentsSnapshot> {
    if (window.__WEEKORA_AGENTS_MOCK__) {
      return window.__WEEKORA_AGENTS_MOCK__;
    }
    if (!desktop) {
      return emptyAgentsSnapshot();
    }
    return invoke<AgentsSnapshot>('get_agents_snapshot');
  },
  async antigravityQuotas(): Promise<AntigravityQuotas | null> {
    if (!desktop || window.__WEEKORA_AGENTS_MOCK__) return null;
    return invoke<AntigravityQuotas | null>('get_antigravity_quotas');
  },
};

export function codexRemainingPercent(usedPercent: number): number {
  return Math.max(0, Math.min(100, 100 - usedPercent));
}

export function formatCompactTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '0';
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(1).replace('.0', '')} M`;
  }
  if (tokens >= 1_000) {
    return `${(tokens / 1_000).toFixed(1).replace('.0', '')} k`;
  }
  return String(Math.round(tokens));
}

export function formatRelativeTime(epochMs: number, nowMs = Date.now()): string {
  if (!epochMs) return 'sin fecha';
  const diffSec = Math.max(0, Math.floor((nowMs - epochMs) / 1000));
  if (diffSec < 45) return 'ahora';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `hace ${min} min`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `hace ${hrs} h`;
  const days = Math.floor(hrs / 24);
  return `hace ${days} d`;
}

export function formatResetCountdown(resetsAtMs?: number | null, nowMs = Date.now()): string {
  if (!resetsAtMs || resetsAtMs <= nowMs) return 'pronto';
  const totalMin = Math.max(1, Math.floor((resetsAtMs - nowMs) / 60000));
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return hours > 0 ? `en ${days} d ${hours} h` : `en ${days} d`;
  if (hours > 0) return mins > 0 ? `en ${hours} h ${mins} m` : `en ${hours} h`;
  return `en ${mins} m`;
}

export function formatWindowLabel(minutes: number): string {
  if (minutes >= 10080) return 'Ventana semanal (7d)';
  if (minutes >= 1440) return `Ventana (${Math.round(minutes / 1440)}d)`;
  if (minutes >= 60) return `Ventana (${Math.round(minutes / 60)}h)`;
  return `Ventana (${minutes}m)`;
}
