import type { DesktopPrefs, Folder, ModelCatalog, Snapshot } from '../pulsoAgentApi';

// All mutations stay inside one browser tab. No OAuth, file access or shell commands.
const email = 'demo@example.test';
const account = { id: 'demo', name: 'Alex', email, signedIn: true, planEnabled: true };
const catalog: ModelCatalog = {
  suggested: 'general',
  models: [
    { id: 'general', displayName: 'General', supportsImages: true },
    { id: 'fast', displayName: 'Rápido' },
  ],
};
const scenario = new URLSearchParams(location.search).get('integraciones');
const fresh = scenario === 'nuevas' || scenario === 'faltan';
let signedIn = !fresh;
account.planEnabled = !fresh;
const pending = new Map<string, () => void>();
let expired = scenario === 'recuperar';
const available = scenario !== 'faltan';
let model: string | null = null;
let nextId = 2;
let memories = [{ id: 1, text: 'Mostrame los importes en pesos argentinos.' }];
let folders: Folder[] = fresh ? [] : [{ id: 'projects', path: 'D:/Trabajo/Proyectos' }];
const desktop: DesktopPrefs = { shortcut: 'Ctrl+Alt+P', dot: true, audioMode: 'complete' };
const services = ['gmail', 'calendar', 'drive'].map((id) => ({
  id,
  email,
  connected: !fresh,
  epoch: 0,
  enabled: !fresh && (id !== 'drive' || expired),
  mode: 'read',
  selected: fresh ? [] : id === 'calendar' ? ['personal', 'trabajo'] : id === 'drive' ? ['clientes'] : [],
  selectedNames: { personal: 'Personal', trabajo: 'Trabajo', clientes: 'Clientes' } as Record<string, string>,
}));
export function demoAccount(): Pick<Snapshot, 'model' | 'account' | 'memories' | 'usage'> {
  return structuredClone({
    account: { activeAccountId: signedIn ? account.id : undefined, accounts: signedIn ? [account] : [] },
    model,
    memories,
    usage: { requests: 24, input: 18420, output: 4150 },
  });
}
export function demoDesktop(action?: string, value?: string) {
  if (action === 'shortcut' && value) desktop.shortcut = value;
  if (action === 'dot') desktop.dot = value === 'true';
  return { ...desktop };
}
type Args = {
  attempt?: string;
  enablePlan?: boolean;
  epoch?: number;
  id?: string | number | null;
  text?: string;
  service?: string;
  mode?: string;
  enabled?: boolean;
  query?: string;
  selected?: string[];
  selectedNames?: Record<string, string>;
  consent?: boolean;
};
export async function demoSettings(action?: string, args: Args = {}) {
  const attempt = args.attempt;
  if (action === 'cancelAuthorization' && attempt) {
    const cancel = pending.get(attempt);
    cancel?.();
    return !!cancel;
  }
  if (scenario && attempt && ['integrationConnect', 'login'].includes(action ?? '')) {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(resolve, 850);
      pending.set(attempt, () => {
        clearTimeout(timeout);
        reject(Error('Cancelado'));
      });
    }).finally(() => pending.delete(attempt));
  }
  switch (action) {
    case 'integrationSummary':
      return {
        signedIn,
        planEnabled: signedIn && account.planEnabled,
        folders: signedIn ? folders.length : 0,
        google: {
          available,
          items: signedIn
            ? services.map(({ id, connected, enabled, selected }) => ({
                id,
                connected,
                enabled,
                count: selected.length,
              }))
            : [],
        },
      };
    case 'models':
      return catalog;
    case 'setModel':
      model = typeof args.id === 'string' ? args.id : null;
      return catalog;
    case 'login':
      if (args.enablePlan) account.planEnabled = true;
      signedIn = true;
      return;
    case 'logout':
      signedIn = false;
      return { remoteRevocationConfirmed: true };
    case 'folders':
      return signedIn ? folders : [];
    case 'folderSample':
      if (!signedIn) throw Error('Iniciá sesión para compartir.');
      if (!args.consent) throw Error('Confirmá el acceso a la carpeta.');
      folders = [...folders, { id: crypto.randomUUID(), path: 'D:/Trabajo/Ejemplo ' + nextId++ }];
      return folders.at(-1);
    case 'folderRemove':
      folders = folders.filter((f) => f.id !== args.id);
      return;
    case 'remember':
      memories = [...memories, { id: nextId++, text: args.text ?? '' }];
      return;
    case 'editMemory':
      memories = memories.map((m) => (m.id === args.id ? { ...m, text: args.text ?? '' } : m));
      return;
    case 'forget':
      memories = memories.filter((m) => m.id !== args.id);
      return;
    case 'integrations':
      return { items: signedIn ? structuredClone(services) : [], available };
  }
  const item = services.find((s) => s.id === args.service);
  if (!item) throw Error('Esta acción está disponible en Pulso para Windows.');
  if (args.epoch !== undefined && item.epoch !== args.epoch) throw Error('Cambió el permiso.');
  if (action !== 'integrationChoices') item.epoch++;
  switch (action) {
    case 'integrationConnect':
      expired = false;
      item.connected = true;
      item.enabled = true;
      item.mode = args.mode ?? 'read';
      return;
    case 'integrationMode':
      item.mode = args.mode ?? 'read';
      return;
    case 'integrationToggle':
      item.enabled = !!args.enabled;
      return;
    case 'integrationDisconnect':
      item.connected = false;
      item.enabled = false;
      item.mode = 'read';
      item.selected = [];
      item.selectedNames = {};
      return;
    case 'integrationChoices': {
      if (expired && item.id === 'drive') return { cause: 'authorizationRequired' };
      const names =
        item.id === 'calendar'
          ? ['Personal', 'Trabajo', 'Cumpleaños', 'Reuniones']
          : ['Clientes', 'Presupuestos', 'Facturas', 'Diseño'];
      return {
        items: names
          .filter((n) => n.toLowerCase().includes(args.query?.toLowerCase() ?? ''))
          .map((name) => ({ id: name.toLowerCase(), name })),
      };
    }
    case 'integrationSelection':
      item.selected = args.selected ?? [];
      item.selectedNames = args.selectedNames ?? {};
      return;
    default:
      throw Error('La demo no admite esa operación.');
  }
}
