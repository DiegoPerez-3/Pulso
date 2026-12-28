import { createContext, useContext, useState, type ReactNode } from 'react';
import type { DraftFile } from './PulsoAttachments';
import { emptyReferences, type References, type TurnContext } from './pulsoAgentApi';
import { usePulseChatSession, type PulseChatSession } from './usePulseChatSession';
import type { WorkspaceAction } from './pulseAnswers';

const SessionContext = createContext<PulseChatSession<WorkspaceAction> | null>(null);

// Lives above the route. Keep unsent text and files in this window's memory only.
function useDraftState() {
  const [owner, setOwner] = useState('');
  const [draft, setDraft] = useState('');
  const [files, setFiles] = useState<DraftFile[]>([]);
  const [references, setReferences] = useState(emptyReferences);
  // undefined follows the current section. null explicitly excludes it for this turn.
  const [context, setContext] = useState<TurnContext | null>();
  // The automatic destination follows the draft even when the chat is unmounted.
  const [draftScreen, setDraftScreen] = useState<TurnContext>();
  const [edit, setEdit] = useState<{
    id: number;
    draft: string;
    files: DraftFile[];
    references: References;
    context: TurnContext | null | undefined;
    warning: string;
  }>();
  return {
    owner,
    setOwner,
    draft,
    setDraft,
    files,
    setFiles,
    context,
    setContext,
    draftScreen,
    setDraftScreen,
    edit,
    setEdit,
    references,
    setReferences,
  };
}
type Draft = ReturnType<typeof useDraftState>;
const DraftContext = createContext<{ home: Draft; floating: Draft } | null>(null);

export function usePulsoDraft(isolated = false) {
  const drafts = useContext(DraftContext);
  const local = useDraftState();
  if (!drafts) return local;
  return isolated ? drafts.floating : drafts.home;
}

export function PulseSessionProvider({ children }: { children: ReactNode }) {
  const session = usePulseChatSession<WorkspaceAction>();
  // These stay in memory when the assistant is disabled and re-enabled in this window.
  const home = useDraftState();
  const floating = useDraftState();
  return (
    <SessionContext.Provider value={session}>
      <DraftContext.Provider value={{ home, floating }}>{children}</DraftContext.Provider>
    </SessionContext.Provider>
  );
}

export function useWorkspacePulseSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('Falta la sesión de Pulso del espacio.');
  return session;
}
