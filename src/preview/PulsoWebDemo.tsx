import { useLayoutEffect } from 'react';
import { mockIPC } from '@tauri-apps/api/mocks';
import { emit } from '@tauri-apps/api/event';
import { demoAccount, demoDesktop, demoSettings } from './settings';
import { PulsoAgent } from '../PulsoAgent';
import { imagePreview } from '../PulsoAttachments';
import type {
  ElementVersion,
  TaskGroup,
  Entry,
  Snapshot,
  TurnContext,
  Upload,
  References,
} from '../pulsoAgentApi';
import { financeReferences } from '../assistantProfile';
import { answerScreen, type DemoChange } from './answerScreen';
import type { WorkspaceAgentProps } from '../useWorkspacePresence';
import { flush } from '../storage';
import { playCue } from '../feedbackSound';

const history: (Entry & { at: string })[] = [];
const uploads = new Map<string, Upload>();
const favorites = new Set<number>();
const owner = 'demo';
const groups = new Map<string, TaskGroup & { response: number; run: string }>();
let controls: WorkspaceAgentProps | undefined;
let pending: { id: number; change: DemoChange } | undefined;
let revision = 0;
type DemoTurn = { run: string; draft: string; cancelled: boolean; wake?: () => void };
let active: DemoTurn | undefined;

function demoBlock(id: string): ElementVersion | null {
  for (const list of controls?.demoContext.ws.checklists ?? []) {
    for (const section of [{ blocks: list.loose, id: null, title: 'Sin sección' }, ...list.sections]) {
      const i = section.blocks.findIndex((b) => b.id === id);
      if (i < 0) continue;
      const block = section.blocks[i];
      return {
        target: { kind: 'checklist', id: list.id, blockId: id },
        sectionId: section.id,
        fields: {
          Texto: block.text,
          Estado: block.done ? 'Completada' : 'Pendiente',
          Checklist: list.name,
          Sección: section.title,
          Posición: i + 1,
        },
      };
    }
  }
  return null;
}
function pause(turn: DemoTurn, ms: number) {
  if (turn.cancelled) return;
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, ms);
    turn.wake = () => {
      window.clearTimeout(timer);
      resolve();
    };
  });
}

async function simulateTurn(
  text: string,
  submission: string,
  files: Upload[],
  screen: TurnContext,
  source: WorkspaceAgentProps,
  references?: References
) {
  if (active || pending) throw new Error('Terminá la operación en curso antes de enviar otro mensaje.');
  const run = crypto.randomUUID();
  const turn: DemoTurn = { run, draft: '', cancelled: false };
  active = turn;
  revision++;
  const id = history.length + 1;
  const at = new Date().toISOString();
  const attachments = files.map((file) => {
    const id = crypto.randomUUID();
    uploads.set(id, file);
    return { id, name: file.name, size: atob(file.base64).length, thumbnail: imagePreview(file) ?? null };
  });
  const response = { id: id + 1, run, role: 'assistant', text: '', status: 'working', preview: null, at };
  history.push({
    id,
    run,
    role: 'user',
    text,
    status: 'done',
    preview: {
      contextLabel: screen.label ?? null,
      context: JSON.parse(JSON.stringify(screen)),
      attachments,
      references: references ?? null,
    },
    at,
  });
  const responseIndex = history.push(response) - 1;
  let failed = false;
  try {
    await emit('pulso-turn-accepted', submission);
    await emit('pulso-feedback', { run, phase: 'sent' });
    playCue('send');
    await emit('pulso-changed');
    await pause(turn, 1750);
    if (turn.cancelled) return;
    const reply = files.length
      ? {
          text: 'En la demo podés probar cómo se ven los adjuntos. Los archivos no se envían ni se analizan.',
        }
      : answerScreen(text, screen, source.demoContext, references?.mentions);
    if (turn.cancelled) return;
    await emit('pulso-feedback', { run, phase: 'reply' });
    playCue('reply');
    const chunks = reply.text.match(/\S+\s*|\s+/g) ?? [];
    for (const delta of chunks) {
      if (turn.cancelled) return;
      turn.draft += delta;
      await emit('pulso-delta', { run, delta, revision: ++revision });
      await pause(turn, Math.min(140, 2100 / chunks.length));
    }
    if (!turn.cancelled && reply.change) {
      const change = reply.change;
      pending = { id: id + 2, change };
      history.push({
        id: pending.id,
        run,
        role: 'action',
        at,
        text: change.kind === 'task' ? 'Nueva tarea' : 'Nuevo aviso',
        status: 'pending',
        preview: { title: change.title, Destino: change.destination },
      });
    }
  } catch {
    failed = true;
  } finally {
    history[responseIndex] = failed
      ? { ...response, status: 'failed', text: 'No pude completar la respuesta de prueba.' }
      : turn.cancelled
        ? { ...response, status: 'cancelled', text: 'Se detuvo la respuesta.' }
        : { ...response, status: 'done', text: turn.draft };
    active = undefined;
    revision++;
    await emit('pulso-changed');
  }
}

// Simulate the desktop IPC boundary with in-memory data. Attachments stay in the browser.
mockIPC(
  async (command, payload) => {
    const { action, args, text, attachments, submission, value, screen, id, approve, references } =
      (payload ?? {}) as {
        references?: References;
        screen?: TurnContext;
        id?: number;
        approve?: boolean;
        action?: string;
        value?: string;
        args?: {
          element?: string;
          requestId?: string;
          run?: string;
          checklistId?: string;
          sectionId?: string | null;
          texts?: string[];
          owner?: string;
          query?: string;
          offset?: number;
          id?: number;
          value?: boolean;
        };
        text?: string;
        attachments?: Upload[];
        submission?: string;
      };
    if (command === 'pulso_api') {
      switch (action) {
        case 'attachmentDraft':
          return uploads.get(String(args?.id));
        case 'attachmentOpen': {
          const file = uploads.get(String(args?.id));
          if (!file) throw Error('El adjunto no está disponible.');
          const image = imagePreview(file);
          return image ? { image } : { text: file.name };
        }
        case 'currentElement':
          return demoBlock(String(args?.element));
        case 'contextIndex': {
          if (!controls) return { generation: 'demo', financeScopes: [], projects: [], checklists: [] };
          const { ws, finance } = controls.demoContext;
          const financeScopes = financeReferences(finance);
          return {
            generation: 'demo',
            financeScopes,
            projects: ws.projects,
            checklists: ws.checklists.map((c) => ({
              ...c,
              blockIds: [...c.loose, ...c.sections.flatMap((s) => s.blocks)].map((b) => b.id),
            })),
          };
        }
        case 'taskGroups':
          return [...groups.values()].filter((g) => g.response === args?.id && g.run === args.run);
        case 'saveTasks': {
          if (
            !controls ||
            !args?.id ||
            !args.run ||
            !args.requestId ||
            !args.texts?.length ||
            args.owner !== owner
          )
            throw Error('Solicitud inválida.');
          if (groups.has(args.requestId)) return groups.get(args.requestId);
          const list = controls.demoContext.ws.checklists.find((c) => c.id === args.checklistId);
          const section = list?.sections.find((s) => s.id === args.sectionId);
          if (!list || (args.sectionId && !section)) throw Error('Elegí otro destino.');
          const tasks = args.texts.map((text) => ({ id: crypto.randomUUID(), text }));
          const group = {
            response: args.id,
            run: args.run,
            requestId: args.requestId,
            generation: 'demo',
            checklistId: list.id,
            sectionId: args.sectionId ?? null,
            label: [list.name, section?.title].filter(Boolean).join(' · '),
            tasks,
          };
          controls.onDemoTasks(list.id, group.sectionId, tasks);
          await flush();
          groups.set(group.requestId, group);
          await emit('pulso-changed');
          return group;
        }
        case 'snapshot':
          return {
            taskCounts: [...groups.values()].reduce<Record<number, number>>((counts, g) => {
              counts[g.response] = (counts[g.response] ?? 0) + 1;
              return counts;
            }, {}),
            favorites: [...favorites],
            owner,
            history: [...history],
            ...demoAccount(),
            busy: !!active,
            run: active?.run,
            draft: active?.draft ?? '',
            draftRevision: revision,
          } satisfies Snapshot;
        case 'favorite':
          if (args?.id) {
            if (args.value) favorites.add(args.id);
            else favorites.delete(args.id);
            await emit('pulso-changed');
          }
          return;
        case 'favoritesSearch':
        case 'historySearch': {
          const offset = args?.offset ?? 0;
          return history
            .filter((e) => action !== 'favoritesSearch' || favorites.has(e.id))
            .filter((e) => e.text.toLowerCase().includes((args?.query ?? '').toLowerCase()))
            .reverse()
            .slice(offset, offset + 20)
            .map((e) => ({ ...e, records: [] }));
        }
        case 'historyExchange': {
          const run = history.find((e) => e.id === args?.id)?.run;
          return history.filter((e) => e.run === run);
        }
        default: {
          const result = await demoSettings(action, args);
          if (action === 'login' || action === 'logout' || action === 'setModel') await emit('pulso-changed');
          return result;
        }
      }
    }
    if (command === 'pulso_desktop' && action === 'workspace' && value)
      controls?.onDemoOpen(JSON.parse(value));
    if (command === 'pulso_desktop') return demoDesktop(action, value);
    if (command === 'pulso_start' && text && controls && submission) {
      if (!demoAccount().account.activeAccountId) throw Error('Conectá ChatGPT antes de enviar.');

      return simulateTurn(
        text,
        submission,
        attachments ?? [],
        screen ?? { page: 'Inicio' },
        controls,
        references
      );
    }
    if (command === 'pulso_decide' && controls && pending && id === pending.id) {
      const row = history.find((entry) => entry.id === id)!;
      const { change } = pending;
      pending = undefined;
      try {
        if (approve) {
          if (!demoAccount().account.activeAccountId)
            throw Error('La cuenta de la propuesta está desconectada.');
          if (change.kind === 'task') {
            const id = crypto.randomUUID();
            const list = controls.demoContext.ws.checklists.find((c) => c.id === change.checklist);
            if (!list) throw Error('La checklist ya no está disponible.');
            controls.onDemoTasks(change.checklist, null, [{ id, text: change.title }]);
            row.reviews = [
              {
                kind: 'block',
                generation: 'demo',
                id,
                before: null,
                after: {
                  target: { kind: 'checklist', id: list.id, blockId: id },
                  sectionId: null,
                  fields: {
                    Texto: change.title,
                    Estado: 'Pendiente',
                    Checklist: list.name,
                    Sección: 'Sin sección',
                    Posición: list.loose.length + 1,
                  },
                },
              },
            ];
          } else controls.onReminder(change.title, change.date);
          await flush();
        }
        history[id - 1] = { ...row, status: approve ? 'saved' : 'cancelled' };
        if (approve) await emit('pulso-feedback', { run: row.run, phase: 'saved' });
      } catch (error) {
        history[id - 1] = { ...row, status: 'failed', text: String(error) };
      } finally {
        await emit('pulso-changed');
      }
      return;
    }
    if (command === 'pulso_stop') {
      if (active) {
        active.cancelled = true;
        active.wake?.();
      }
      return;
    }
    throw new Error('Esta acción está disponible en Pulso para Windows.');
  },
  { shouldMockEvents: true }
);

export default function PulsoWebDemo(props: WorkspaceAgentProps) {
  useLayoutEffect(() => {
    controls = props;
    return () => {
      controls = undefined;
    };
  }, [props]);
  return <PulsoAgent workspace={props.workspace} />;
}
