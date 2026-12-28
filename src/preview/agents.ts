import type { AgentsSnapshot } from '../agentsApi';

export function demoAgents(): AgentsSnapshot {
  const now = Date.now();
  const hour = 3_600_000;
  return {
    generatedAtMs: now,
    activeCount: 1,
    waitingCount: 1,
    sources: { codexPresent: true, antigravityPresent: true },
    agents: [
      {
        id: 'site',
        provider: 'codex',
        title: 'Revisar la portada',
        workspace: 'Casa Norte',
        status: 'running',
        updatedAtMs: now,
        stepCount: 8,
        subagentCount: 0,
      },
      {
        id: 'forms',
        provider: 'antigravity',
        title: 'Probar el formulario de contacto',
        workspace: 'Meridiano',
        status: 'waiting',
        updatedAtMs: now - 120_000,
        stepCount: 3,
        subagentCount: 0,
      },
    ],
    limits: {
      codex: {
        primaryUsedPercent: 18,
        primaryWindowMinutes: 300,
        primaryResetsAtMs: now + 2.25 * hour,
        secondaryUsedPercent: 42,
        secondaryWindowMinutes: 10080,
        secondaryResetsAtMs: now + 76 * hour,
        observedAtMs: now,
        creditsUnlimited: false,
        planType: 'Pro',
      },
      antigravity: {
        todayInputTokens: 14200,
        todayOutputTokens: 3800,
        todaySessions: 2,
        todayCacheReadTokens: 0,
        quotaNote: 'Cuotas de ejemplo',
        quotas: {
          observedAtMs: now,
          groups: [
            {
              name: 'Gemini Pro',
              windows: [{ minutes: 300, remainingPercent: 72, resetsAtMs: now + 1.5 * hour }],
            },
          ],
        },
      },
    },
  };
}
