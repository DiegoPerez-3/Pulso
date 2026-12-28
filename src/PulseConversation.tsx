import type { DueEvent } from './model';
import { PulseChat } from './PulseChat';
import { useWorkspacePulseSession } from './PulseSessionProvider';
import { usePulseDictation } from './usePulseDictation';
import { answerWorkspacePulse, type PulseContext, type WorkspaceAction } from './pulseAnswers';
import { flush } from './storage';

interface Props extends PulseContext {
  paused: boolean;
  listening: boolean;
  onQuickTask: (checklistId: string, text: string) => void;
  onChecklist: (id: string) => void;
  onProject: (id: string) => void;
  onInspect: (event: DueEvent) => void;
  onCreateChecklist: () => void;
  onCalendar: () => void;
  onOpenAgents: () => void;
  onFinance: () => void;
  onVoiceSettings: () => void;
  onInteractionSound?: (cue: 'open' | 'send') => void;
  onReplySound?: () => void;
}

export function PulseConversation(props: Props) {
  const session = useWorkspacePulseSession();
  const voice = usePulseDictation((text) => {
    session.setDraft((draft) => [draft.trimEnd(), text].filter(Boolean).join(' ').slice(0, 500));
  }, props.onVoiceSettings);
  async function answer(question: string) {
    const result = answerWorkspacePulse(question, props);
    if (result.capture) {
      props.onQuickTask(result.capture.checklistId, result.capture.text);
      try {
        await flush();
      } catch {
        return {
          text: 'La tarea quedó en tu checklist, pendiente de guardar. Podés reintentar el guardado desde tu perfil.',
          action: result.action,
        };
      }
    }
    return result;
  }

  function open(action: WorkspaceAction) {
    switch (action.type) {
      case 'event': {
        const event = props.events?.find((e) => e.id === action.id);
        if (event) props.onInspect(event);
        else props.onCalendar();
        return;
      }
      case 'checklist':
        props.onChecklist(action.id);
        return;
      case 'project':
        props.onProject(action.id);
        return;
      case 'newChecklist':
        props.onCreateChecklist();
        return;
      case 'agents':
        props.onOpenAgents();
        return;
      case 'agenda':
        props.onCalendar();
        return;
      case 'finance':
        props.onFinance();
        return;
    }
  }
  return (
    <PulseChat
      session={session}
      paused={props.paused}
      listening={props.listening}
      onAnswer={answer}
      onAction={open}
      onInteractionSound={props.onInteractionSound}
      onReplySound={props.onReplySound}
      voice={voice}
    />
  );
}
