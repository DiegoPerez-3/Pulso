export type SectionId = 'Inicio' | 'Proyectos' | 'Checklists' | 'Vencimientos' | 'Finanzas';

export type ProjectColor =
  | 'ice'
  | 'violet'
  | 'mint'
  | 'sand'
  | 'sky'
  | 'teal'
  | 'lime'
  | 'amber'
  | 'orange'
  | 'coral'
  | 'rose'
  | 'slate';

export type PriorityKind = 'Dominio' | 'Cobro' | 'Entrega' | 'Aviso';

export interface ShowcaseProject {
  id: string;
  name: string;
  group: string;
  color: ProjectColor;
  status: 'En desarrollo' | 'En mantenimiento' | 'Pausado';
  domainName?: string;
}

export interface ShowcasePriority {
  id: string;
  kind: PriorityKind;
  name: string;
  detail: string;
  projectId: string;
  projectName: string;
  projectColor: ProjectColor;
  daysLeft: number;
  timingLabel: string;
  urgency: 'late' | 'today' | 'soon';
  amountLabel?: string;
  amountCents?: number;
  resolved: boolean;
}

export interface ShowcaseTask {
  id: string;
  text: string;
  section: string;
  done: boolean;
}

export interface ShowcaseChecklist {
  id: string;
  name: string;
  projectId: string;
  projectName: string;
  projectColor: ProjectColor;
  tasks: ShowcaseTask[];
}

export interface ShowcaseAgentSession {
  id: string;
  provider: 'antigravity' | 'codex';
  title: string;
  status: 'running' | 'waiting' | 'idle';
  workspace: string;
  updatedRel: string;
}

export interface ShowcaseAgentsState {
  codexPlan: string;
  codex7dPercent: number;
  codex7dReset: string;
  codex5hPercent: number;
  codex5hReset: string;
  agSessionsToday: number;
  agInputTokens: number;
  agOutputTokens: number;
  sessions: ShowcaseAgentSession[];
}

export interface ShowcaseSubscription {
  id: string;
  name: string;
  planLabel: string;
  dueLabel: string;
}

export interface ShowcaseFinance {
  toRecoverCents: number;
  recoveredCents: number;
  monthIncomeCents: number;
  monthExpenseCents: number;
  firstProfitCents: number;
  secondProfitCents: number;
  subscriptions: ShowcaseSubscription[];
}

export interface ShowcaseVoiceState {
  listening: boolean;
  committedText: string;
  tentativeText: string;
}

export interface ShowcaseState {
  activeProjectId: string;
  projects: ShowcaseProject[];
  priorities: ShowcasePriority[];
  checklist: ShowcaseChecklist;
  agents: ShowcaseAgentsState;
  finance: ShowcaseFinance;
  voice: ShowcaseVoiceState;
}
