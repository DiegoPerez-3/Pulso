/// <reference types="vite/client" />
import { invoke, isTauri } from '@tauri-apps/api/core';
import type { AudioMode } from './feedbackSound';
import type { Screen } from './useWorkspacePresence';

export const pulsoDemo = import.meta.env.VITE_PULSO_DEMO === '1';
export const webDemo = import.meta.env.DEV && pulsoDemo && !isTauri();
export type Detail = null | boolean | number | string | Detail[] | { [name: string]: Detail };
export type Summary = {
  id: string;
  email?: string;
  name?: string;
  workspaceLabel?: string;
  registrationLabel?: string;
  signedIn: boolean;
  planEnabled: boolean;
};
export type ElementVersion = {
  target: import('./usePulsoWorkspaceBridge').Destination;
  sectionId?: string | null;
  projectId?: string | null;
  fields: Record<string, string | number>;
};
export type ElementReview = {
  kind: 'block' | 'section' | 'checklist';
  id: string;
  generation: string;
  before: ElementVersion | null;
  after: ElementVersion | null;
};
export type TaskGroup = {
  requestId: string;
  generation: string;
  checklistId: string;
  sectionId: string | null;
  label: string;
  tasks: { id: string; text: string }[];
};
export type Entry = {
  reviews?: ElementReview[] | null;
  id: number;
  run: string;
  role: string;
  text: string;
  status: string;
  preview: Detail;
};
export type ModelCatalog = {
  models: { id: string; displayName: string; supportsImages?: boolean }[];
  suggested: string | null;
};
export type Upload = { name: string; base64: string };
export type Mention = { kind: 'project' | 'checklist'; id: string; name: string; start: number };
export type Quote = { id: number; role: string; text: string };
export type References = {
  mentions: Mention[];
  quotes: Quote[];
  screens: TurnContext[];
  openedFrom?: TurnContext;
  sentFrom?: TurnContext;
};
export const emptyReferences: References = { mentions: [], quotes: [], screens: [] };
export function referencesOf(entry: Entry): References {
  const refs = detailObject(detailObject(entry.preview).references ?? null);
  return {
    mentions: Array.isArray(refs.mentions) ? (refs.mentions as Mention[]) : [],
    quotes: Array.isArray(refs.quotes) ? (refs.quotes as Quote[]) : [],
    screens: Array.isArray(refs.screens) ? (refs.screens as TurnContext[]) : [],
    openedFrom: refs.openedFrom as TurnContext | undefined,
    sentFrom: refs.sentFrom as TurnContext | undefined,
  };
}
export type Snapshot = {
  taskCounts?: Record<number, number>;
  favorites?: number[];
  owner: string;
  model: string | null;
  account: { activeAccountId?: string; accounts: Summary[] };
  history: Entry[];
  destinationChoice?: DestinationChoice | null;
  googlePermission?: GooglePermission | null;
  memories: { id: number; text: string }[];
  usage: { requests: number; input: number; output: number };
  busy: boolean;
  draft: string;
  draftRevision: number;
  run?: string;
};
export type Folder = { id: string; path: string; name?: string };
export type GooglePermission = {
  token: string;
  request: { service: string; tool: string; email: string; message: string };
};
export type DestinationChoice = { token: string; title: string; options: { id: string; label: string }[] };
export type DesktopPrefs = { dot: boolean; shortcut: string; shortcutError?: string; audioMode: AudioMode };

export function agentApi<T = void>(action: string, args: object = {}) {
  return invoke<T>('pulso_api', { action, args });
}
export function desktopAction(action: string, value?: string) {
  return invoke<DesktopPrefs>('pulso_desktop', { action, value });
}
export type TurnContext = Screen & { label?: string };
export function sendTurn(
  text: string,
  attachments: Upload[],
  expectedOwner: string,
  submission: string,
  screen?: TurnContext,
  references?: References
) {
  return invoke<void>('pulso_start', { text, attachments, expectedOwner, submission, screen, references });
}
export function stopTurn() {
  return invoke<void>('pulso_stop');
}
export function decide(id: number, approve: boolean) {
  return invoke<void>('pulso_decide', { id, approve });
}
export const detailObject = (item: Detail): Record<string, Detail> =>
  item && typeof item === 'object' && !Array.isArray(item) ? item : {};
