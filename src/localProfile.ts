import { useSyncExternalStore } from 'react';
import type { Workspace } from './model';
import { workspaceKey } from './storage';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

export type ProfileOptions = {
  name: string;
  finance: boolean;
  clients: boolean;
  billing: boolean;
  domains: boolean;
};
export type Assistance = { assistant: boolean; agents: boolean };
export type Profile = {
  version: 1;
  generation: string;
  revision: number;
  welcome: 'pending' | 'skipped' | 'completed';
  welcomeVersion?: 1;
  welcomeId?: string;
  options: ProfileOptions;
  device: Assistance;
};
const key = 'pulso.local-profile.v1';
const listeners = new Set<() => void>();
let current: Profile | undefined;
let ticket = 0;
let readError = '';
let started = false;
const notify = () => listeners.forEach((fn) => fn());
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
export const useProfile = () => useSyncExternalStore(subscribe, () => current);
export const useProfileError = () => useSyncExternalStore(subscribe, () => readError);

export function validName(name: string) {
  return typeof name === 'string' && name.length <= 40 && !/[\x00-\x1f\x7f-\x9f]/.test(name);
}
function validate(p: Profile) {
  const o = p?.options;
  if (
    !o ||
    !p.device ||
    p.version !== 1 ||
    !Number.isSafeInteger(p.revision) ||
    p.revision < 1 ||
    !p.generation ||
    typeof p.generation !== 'string' ||
    !['pending', 'skipped', 'completed'].includes(p.welcome) ||
    !validName(o.name) ||
    o.name.trim() !== o.name ||
    ![o.finance, o.clients, o.billing, o.domains, p.device.assistant, p.device.agents].every(
      (v) => typeof v === 'boolean'
    ) ||
    (o.billing && !(o.clients && o.finance))
  ) {
    throw Error('No se pudo validar el perfil local. Revisá la copia antes de continuar.');
  }
  return p;
}

// The browser demo keeps the complete example workspace by default. A disposable
// context can opt into the same first-run defaults as a new native database.
function browserProfile(): Profile {
  const raw = localStorage.getItem(key);
  if (raw !== null) {
    const p = validate(JSON.parse(raw));
    if (p.welcome === 'pending' && p.welcomeVersion === undefined) {
      const upgraded = validate({ ...p, welcomeVersion: 1, welcome: 'skipped', revision: p.revision + 1 });
      localStorage.setItem(key, JSON.stringify(upgraded));
      return upgraded;
    }
    return p;
  }
  const fresh = localStorage.getItem('pulso.fresh-demo.v1');
  const example = !fresh;
  const initial: Profile = {
    version: 1,
    generation: fresh ?? crypto.randomUUID(),
    welcomeVersion: 1,
    revision: 1,
    welcome: example ? 'skipped' : 'pending',
    options: { name: '', finance: example, clients: example, billing: example, domains: example },
    device: { assistant: example, agents: example },
  };
  localStorage.setItem(key, JSON.stringify(initial));
  return initial;
}
async function read(): Promise<Profile> {
  if (!isTauri()) return browserProfile();
  const [space, device] = await Promise.all([
    invoke<Omit<Profile, 'device'>>('read_profile'),
    invoke<Assistance>('profile_assistance'),
  ]);
  return validate({ ...space, device });
}

export async function refreshProfile() {
  const attempt = ++ticket;
  try {
    const next = await read();
    if (attempt !== ticket) return;
    current = next;
    readError = '';
  } catch (e) {
    if (attempt !== ticket) return;
    readError = String(e);
  }
  notify();
}
export async function startProfile() {
  if (!started) {
    started = true;
    if (isTauri())
      await listen('profile-changed', () => void refreshProfile()).catch(() => {
        window.addEventListener('focus', () => void refreshProfile());
      });
    else
      window.addEventListener('storage', (e) => {
        if (e.key === key || e.key === null) void refreshProfile();
      });
  }
  await refreshProfile();
}
export function sameRevision(a: Profile, b: Profile) {
  return (
    a.generation === b.generation &&
    a.revision === b.revision &&
    a.device.agents === b.device.agents &&
    a.device.assistant === b.device.assistant
  );
}
export async function saveProfile(base: Profile, options: ProfileOptions, device: Assistance) {
  validate({ ...base, options, device });
  try {
    if (!isTauri()) {
      const write = () => {
        const live = browserProfile();
        if (!sameRevision(live, base)) throw Error('Otra ventana modificó el perfil.');
        const unchanged = (Object.keys(options) as (keyof ProfileOptions)[]).every(
          (k) => options[k] === base.options[k]
        );
        const revision = unchanged ? base.revision : base.revision + 1;
        localStorage.setItem(key, JSON.stringify(validate({ ...base, options, device, revision })));
      };
      if (navigator.locks) await navigator.locks.request(key, write);
      else write();
    } else {
      await invoke('save_profile', { generation: base.generation, revision: base.revision, options });
      if (device.assistant !== base.device.assistant || device.agents !== base.device.agents) {
        try {
          await invoke('save_assistance', { previous: base.device, next: device });
        } catch (e) {
          throw Error('Se guardó el perfil, pero no los cambios de asistencia en este equipo. ' + String(e));
        }
      }
    }
  } finally {
    await refreshProfile();
  }
  if (readError) throw Error(readError);
}

// The first task and the decision travel in one command. The native receipt is
// reusable if SQLite committed but the webview didn't receive the IPC response.
export async function finishWelcome(
  base: Profile,
  id: string,
  skip: boolean,
  options: ProfileOptions,
  device: Assistance,
  initial: Workspace,
  updated?: Workspace
) {
  const next = validate({
    ...base,
    options,
    device,
    revision: base.revision + 1,
    welcome: skip ? 'skipped' : 'completed',
    welcomeId: id,
  });
  const document = updated ? JSON.stringify(updated) : null;
  if (!isTauri()) {
    const commit = () => {
      const live = browserProfile();
      const previous = localStorage.getItem(workspaceKey);
      if (
        sameRevision(live, next) &&
        live.welcomeId === id &&
        live.welcome === next.welcome &&
        (Object.keys(options) as (keyof ProfileOptions)[]).every((k) => live.options[k] === options[k]) &&
        (!document || previous === document)
      )
        return;
      if (live.welcome !== 'pending' || !sameRevision(base, live) || previous !== JSON.stringify(initial)) {
        throw Error('Otra ventana modificó el espacio. Volvé a abrirlo para revisar los cambios.');
      }
      if (document) localStorage.setItem(workspaceKey, document);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch (e) {
        if (document && previous !== null) localStorage.setItem(workspaceKey, previous);
        throw e;
      }
    };
    if (navigator.locks) await navigator.locks.request(key, commit);
    else commit();
  } else {
    await invoke('finish_welcome', {
      request: {
        generation: base.generation,
        revision: base.revision,
        options,
        skip,
        id,
        document,
        original: document ? initial : null,
      },
    });
  }
  await refreshProfile();
  if (readError) throw Error(readError);
  if (
    current?.generation !== base.generation ||
    current.revision !== next.revision ||
    current.welcome !== next.welcome
  )
    throw Error('Cambió el perfil mientras se guardaba. Volvé a abrir Pulso.');
}

export async function finishAssistance(base: Profile, device: Assistance) {
  if (!isTauri()) return;
  const previous = base.device;
  const live = await read();
  if (live.generation !== base.generation || live.revision !== base.revision + 1)
    throw Error('El perfil cambió en otra ventana.');
  if (live.device.assistant === device.assistant && live.device.agents === device.agents) {
    if (readError || !current || !sameRevision(current, live)) await refreshProfile();
    if (readError) throw Error(readError);
    return;
  }
  await invoke('save_assistance', { previous, next: device });
  await refreshProfile();
  if (readError) throw Error(readError);
}

// Browser-only restore fixture. Switch to a fresh ledger so the example never
// reuses a previous demo's accounts. The desktop always uses restore_backup.
export async function restoreExample(base: Profile, workspace: Workspace) {
  if (isTauri()) throw Error('La copia de ejemplo es exclusiva de la demo web.');
  const restore = () => {
    const live = browserProfile();
    if (!sameRevision(base, live) || live.welcome !== 'pending')
      throw Error('El espacio cambió en otra ventana.');
    const generation = crypto.randomUUID();
    const profile: Profile = {
      ...live,
      generation,
      welcome: 'skipped',
      options: { ...live.options, finance: true, clients: true, domains: true },
    };
    const changes = [
      [workspaceKey, JSON.stringify(workspace)],
      ['weekora.finance.demo-profile.v1', generation],
      ['pulso.fresh-demo.v1', generation],
      [key, JSON.stringify(profile)],
    ];
    const before = changes.map(([k]) => [k, localStorage.getItem(k)] as const);
    try {
      for (const [k, v] of changes) localStorage.setItem(k, v);
    } catch (e) {
      for (const [k, v] of before)
        if (v === null) localStorage.removeItem(k);
        else localStorage.setItem(k, v);
      throw e;
    }
  };
  if (navigator.locks) await navigator.locks.request(key, restore);
  else restore();
}
