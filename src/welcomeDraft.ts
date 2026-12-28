import { validName, type Profile } from './localProfile';
import { tools, values, type Tool, type Values } from './profileChoices';

export type Launch = 'home' | 'task' | 'list' | 'project';
export type WelcomeDraft = {
  step: number;
  kind: number;
  choices: Values;
  clientsEdited: boolean;
  task: string;
  ids: { task: string; list: string };
  id: string;
};

const key = 'pulso.welcome-draft.v1';
export function newDraft(choices: Values): WelcomeDraft {
  return {
    step: 0,
    kind: choices.clients ? 1 : 0,
    choices,
    clientsEdited: choices.clients,
    task: '',
    ids: { task: crypto.randomUUID(), list: crypto.randomUUID() },
    id: crypto.randomUUID(),
  };
}
const identifier = (v: unknown) => typeof v === 'string' && /^[a-f0-9-]{36}$/.test(v);

export function resumeDraft(base: Profile) {
  const clean = newDraft(values(base));
  try {
    const data = localStorage.getItem(key);
    if (!data) return { draft: clean };
    const { generation, revision, draft }: { generation: string; revision: number; draft: WelcomeDraft } =
      JSON.parse(data);
    if (generation !== base.generation || revision !== base.revision) return { draft: clean };
    const c = draft.choices;
    if (
      ![0, 1, 2, 3].includes(draft.step) ||
      ![0, 1, 2].includes(draft.kind) ||
      !validName(c.name) ||
      typeof draft.task !== 'string' ||
      typeof draft.clientsEdited !== 'boolean' ||
      !identifier(draft.id) ||
      !identifier(draft.ids.task) ||
      !identifier(draft.ids.list) ||
      (Object.keys(tools) as Tool[]).some((k) => typeof c[k] !== 'boolean') ||
      (c.billing && (!c.finance || !c.clients))
    )
      throw Error();
    return { draft };
  } catch {
    return {
      draft: clean,
      warning: 'No se pudo recuperar el borrador de la bienvenida. Revisá tus opciones.',
    };
  }
}
export function remember(base: Profile, draft: WelcomeDraft) {
  try {
    localStorage.setItem(
      key,
      JSON.stringify({ generation: base.generation, revision: base.revision, draft })
    );
    return '';
  } catch {
    return 'Por ahora los cambios solo se conservan en esta ventana.';
  }
}
export function forgetDraft() {
  try {
    localStorage.removeItem(key);
  } catch {
    /* A completed profile never resumes a draft. */
  }
}
