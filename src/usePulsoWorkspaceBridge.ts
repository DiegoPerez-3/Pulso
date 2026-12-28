import { useEffect, useRef } from 'react';
import { listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import { agentApi, type TurnContext } from './pulsoAgentApi';
import { desktop, flush } from './storage';
import { waitForFinanceWrite } from './financeStorage';
import { hiddenScreen } from './assistantProfile';
import { useProfile } from './localProfile';
import { localDate, type Workspace } from './model';

export type Destination = { kind: string; id: string; blockId?: string; sectionId?: string };
export function usePulsoWorkspaceBridge(
  context: TurnContext,
  update: (ws: Workspace) => void,
  open: (to: Destination) => void,
  refresh: () => Promise<void>
) {
  const profile = useProfile();
  const assistant = profile?.device.assistant;
  const shared = JSON.stringify(hiddenScreen(context, profile?.options) ? { page: 'Inicio' } : context);
  const live = useRef({ update, open, refresh });
  live.current = { update, open, refresh };
  useEffect(() => {
    if (!desktop || !assistant) return;
    void agentApi('context', JSON.parse(shared)).catch(console.error);
  }, [assistant, shared]);
  useEffect(() => {
    if (!desktop) return;
    let current = '';
    let queue = Promise.resolve();
    const shell = document.getElementById('root')!;
    const calls = [
      listen<string>('pulso-editor-lock', (event) => {
        queue = queue
          .then(async () => {
            current = event.payload;
            shell.inert = true;
            try {
              await Promise.all([flush(), waitForFinanceWrite()]);
              await agentApi('sync', { key: current, ok: true });
            } catch {
              await agentApi('sync', { key: current, ok: false });
            }
          })
          .catch(console.error);
      }),
      listen<string>('pulso-editor-release', (event) => {
        queue = queue
          .then(async () => {
            if (current !== event.payload) return;
            try {
              const data = await invoke<string>('load_workspace', { today: localDate(new Date()) });
              if (data) live.current.update(JSON.parse(data));
              await live.current.refresh();
            } finally {
              shell.inert = false;
              current = '';
            }
          })
          .catch(console.error);
      }),
      listen<Destination>('pulso-open', (event) => {
        void queue.then(() => live.current.open(event.payload));
      }),
    ];
    return () => {
      shell.inert = false;
      calls.forEach((p) => void p.then((f) => f()));
    };
  }, []);
}
