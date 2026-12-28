import type { ShowcaseState } from './types';

export const PROJECT_COLOR_HEX: Record<string, string> = {
  ice: '#AFC9FF',
  violet: '#C4B5FD',
  mint: '#98CFB0',
  sand: '#E5BF88',
  sky: '#7DD3FC',
  teal: '#5EEAD4',
  lime: '#BEF264',
  amber: '#FCD34D',
  orange: '#FDBA74',
  coral: '#FCA5A5',
  rose: '#F9A8D4',
  slate: '#94A3B8',
};

export const VOICE_SAMPLE_PHRASES = [
  {
    committed: 'Recordar confirmar renovación de',
    tentative: 'casanorte.com.ar antes del cierre',
  },
  {
    committed: 'Anotar cobro pendiente de',
    tentative: 'Casa Norte por veinticinco mil pesos',
  },
  {
    committed: 'Revisar la navegación principal en',
    tentative: 'Estudio Atlas antes de la entrega',
  },
];

export function formatArs(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const pesos = Math.floor(abs / 100);
  const rem = abs % 100;
  const formatted = pesos.toLocaleString('es-AR');
  const sign = negative ? '−' : '';
  if (rem === 0) return `${sign}$ ${formatted}`;
  return `${sign}$ ${formatted},${String(rem).padStart(2, '0')}`;
}

export function formatCompactTokens(tokens: number): string {
  if (tokens >= 1000) {
    return `${(tokens / 1000).toFixed(1).replace('.', ',')} k`;
  }
  return String(tokens);
}

export function createInitialShowcaseState(): ShowcaseState {
  const billingDate = new Date();
  billingDate.setDate(billingDate.getDate() - 4);
  const installment = 'Cuota de ' + billingDate.toLocaleDateString('es-AR', { month: 'long' });
  return {
    activeProjectId: 'atlas',
    projects: [
      {
        id: 'atlas',
        name: 'Estudio Atlas',
        group: 'Programas',
        color: 'ice',
        status: 'En desarrollo',
        domainName: 'estudioatlas.com',
      },
      {
        id: 'pulso',
        name: 'Pulso App',
        group: 'Programas',
        color: 'sky',
        status: 'En desarrollo',
      },
      {
        id: 'norte',
        name: 'Casa Norte',
        group: 'Landings',
        color: 'mint',
        status: 'En mantenimiento',
        domainName: 'casanorte.com.ar',
      },
      {
        id: 'meridiano',
        name: 'Meridiano',
        group: 'Landings',
        color: 'violet',
        status: 'En desarrollo',
        domainName: 'meridiano.studio',
      },
      {
        id: 'forma',
        name: 'Archivo Forma',
        group: 'Sin grupo',
        color: 'sand',
        status: 'Pausado',
      },
    ],
    priorities: [
      {
        id: 'prio-cob-norte',
        kind: 'Cobro',
        name: 'Casa Norte · ' + installment,
        detail: 'Mantenimiento mensual del sitio',
        projectId: 'norte',
        projectName: 'Casa Norte',
        projectColor: 'mint',
        daysLeft: -4,
        timingLabel: '4 días de atraso',
        urgency: 'late',
        amountLabel: '$ 25.000',
        amountCents: 2500000,
        resolved: false,
      },
      {
        id: 'prio-cob-meridiano',
        kind: 'Cobro',
        name: 'Meridiano · ' + installment,
        detail: 'Servicio mensual de diseño',
        projectId: 'meridiano',
        projectName: 'Meridiano',
        projectColor: 'violet',
        daysLeft: -4,
        timingLabel: '4 días de atraso',
        urgency: 'late',
        amountLabel: '$ 25.000',
        amountCents: 2500000,
        resolved: false,
      },
      {
        id: 'prio-aviso-dns',
        kind: 'Aviso',
        name: 'Confirmar DNS y renovación SSL',
        detail: 'Revisión previa al cambio de servidor',
        projectId: 'norte',
        projectName: 'Casa Norte',
        projectColor: 'mint',
        daysLeft: 0,
        timingLabel: 'Vence hoy',
        urgency: 'today',
        resolved: false,
      },
      {
        id: 'prio-dom-norte',
        kind: 'Dominio',
        name: 'casanorte.com.ar',
        detail: 'NIC.ar · Renovación anual',
        projectId: 'norte',
        projectName: 'Casa Norte',
        projectColor: 'mint',
        daysLeft: 1,
        timingLabel: 'En 1 día',
        urgency: 'soon',
        amountLabel: '$ 24.500',
        amountCents: 2450000,
        resolved: false,
      },
      {
        id: 'prio-ent-atlas',
        kind: 'Entrega',
        name: 'Estudio Atlas · Entrega fase 1',
        detail: 'Hito de entrega del proyecto',
        projectId: 'atlas',
        projectName: 'Estudio Atlas',
        projectColor: 'ice',
        daysLeft: 5,
        timingLabel: 'En 5 días',
        urgency: 'soon',
        resolved: false,
      },
      {
        id: 'prio-dom-atlas',
        kind: 'Dominio',
        name: 'estudioatlas.com',
        detail: 'Cloudflare · Renovación anual',
        projectId: 'atlas',
        projectName: 'Estudio Atlas',
        projectColor: 'ice',
        daysLeft: 6,
        timingLabel: 'En 6 días',
        urgency: 'soon',
        amountLabel: 'US$ 14',
        resolved: false,
      },
    ],
    checklist: {
      id: 'legacy-checklist:atlas',
      name: 'Checklist principal',
      projectId: 'atlas',
      projectName: 'Estudio Atlas',
      projectColor: 'ice',
      tasks: [
        {
          id: 't1',
          text: 'Revisar la navegación principal en pantallas de escritorio',
          section: 'Alta',
          done: false,
        },
        {
          id: 't2',
          text: 'Ajustar la portada en móvil y validar contraste',
          section: 'Alta',
          done: false,
        },
        {
          id: 't3',
          text: 'Ordenar el archivo de imágenes de la galería',
          section: 'Media',
          done: false,
        },
        {
          id: 't4',
          text: 'Preparar el mapa del sitio',
          section: 'Alta',
          done: true,
        },
        {
          id: 't5',
          text: 'Definir la paleta semántica del estudio',
          section: 'Media',
          done: true,
        },
        {
          id: 't6',
          text: 'Revisar la tipografía e interlineado base',
          section: 'Media',
          done: true,
        },
      ],
    },
    agents: {
      codexPlan: 'Pro',
      codex7dPercent: 68,
      codex7dReset: '3d 4h',
      codex5hPercent: 18,
      codex5hReset: '2h 15m',
      agSessionsToday: 2,
      agInputTokens: 14200,
      agOutputTokens: 3800,
      sessions: [
        {
          id: 'antigravity:conv-1',
          provider: 'antigravity',
          title: 'Rediseño visual de Inicio en Pulso',
          status: 'running',
          workspace: 'Pulso',
          updatedRel: 'ahora',
        },
        {
          id: 'codex:cx-1',
          provider: 'codex',
          title: 'Auditoría SQLite solo lectura y FIFO',
          status: 'waiting',
          workspace: 'Pulso',
          updatedRel: 'hace 2 min',
        },
        {
          id: 'antigravity:conv-2',
          provider: 'antigravity',
          title: 'Calibración cápsula Parakeet Vulkan',
          status: 'idle',
          workspace: 'Pulso',
          updatedRel: 'hace 1 h',
        },
        {
          id: 'codex:cx-2',
          provider: 'codex',
          title: 'Verificación de suscripciones ARS/USD',
          status: 'idle',
          workspace: 'Estudio Atlas',
          updatedRel: 'hace 3 h',
        },
      ],
    },
    finance: {
      toRecoverCents: 6250000,
      recoveredCents: 11750000,
      monthIncomeCents: 12500000,
      monthExpenseCents: 3840000,
      firstProfitCents: 2400000,
      secondProfitCents: 2400000,
      subscriptions: [
        {
          id: 'sub-cloud',
          name: 'Nube personal',
          planLabel: 'US$ 8 / mes',
          dueLabel: 'Vence hoy',
        },
        {
          id: 'sub-read',
          name: 'Lectura digital',
          planLabel: '$ 12.500 / mes',
          dueLabel: 'En 3 días',
        },
      ],
    },
    voice: {
      listening: false,
      committedText: 'Recordar confirmar renovación de',
      tentativeText: 'casanorte.com.ar antes del cierre',
    },
  };
}
