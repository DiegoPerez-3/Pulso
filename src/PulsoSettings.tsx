import { EmptyState, StateIcon, LoadingState } from './EmptyState';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  LogIn,
  FolderLock,
  UserRound,
  ArrowUpRight,
  Brain,
  ChevronRight,
  CircleUserRound,
  Folder,
  FolderOpen,
  Monitor,
  Plug,
  Plus,
  AudioLines,
  SlidersHorizontal,
} from 'lucide-react';
import { listen } from '@tauri-apps/api/event';
import { Dialog } from './Dialog';
import { Select } from './Select';
import { SelectionGroup } from './SelectionGroup';
import VoiceSettings from './VoiceSettings';
import { PulsoIntegrations } from './PulsoIntegrations';
import { PulsoGooglePermission } from './PulsoGooglePermission';
import {
  agentApi,
  desktopAction,
  webDemo,
  type Snapshot,
  type Folder as LocalFolder,
  type DesktopPrefs,
  type ModelCatalog,
} from './pulsoAgentApi';
import { desktop } from './storage';
import type { SettingsTarget, SettingsSection, PendingProfile } from './SettingsHost';
import './pulso-settings.css';

import { useAuthorization } from './useAuthorization';
import { IntegrationHub, AssistantSetup, AgentsSetup, ScopeGuide } from './IntegrationHub';
import { Personalization } from './Personalization';
import { saveProfile, refreshProfile, useProfile, useProfileError } from './localProfile';

const sections = [
  { value: 'profile', label: 'Personalización', icon: SlidersHorizontal },
  { value: 'account', label: 'Cuenta', icon: CircleUserRound },
  { value: 'connections', label: 'Integraciones', icon: Plug },
  { value: 'folders', label: 'Carpetas', icon: Folder },
  { value: 'memory', label: 'Memoria', icon: Brain },
  { value: 'voice', label: 'Voz y sonidos', icon: AudioLines },
  { value: 'desktop', label: 'Escritorio', icon: Monitor },
] as const;
const subpages = {
  chat: 'Asistente Pulso',
  agents: 'Agentes locales',
  privacy: 'Qué se comparte y cuándo',
  google: 'Servicios de Google',
  usage: 'Actividad en Pulso',
  manage: 'Administrar cuenta',
  add: 'Agregar carpeta',
  gmail: 'Gmail',
  calendar: 'Google Calendar',
  drive: 'Google Drive',
};
type Subpage = keyof typeof subpages;
type Origin = { section: SettingsSection; page?: Subpage; scroll: number; focus: string };
type AccountState = Pick<
  Snapshot,
  'owner' | 'account' | 'busy' | 'model' | 'memories' | 'usage' | 'googlePermission'
>;
const nameOf = (section: SettingsSection, page?: Subpage) =>
  page ? subpages[page] : sections.find((item) => item.value === section)!.label;
const withAgent = desktop || webDemo;
const availableSections = sections.filter((s) => withAgent || s.value === 'profile' || s.value === 'voice');

function ModelPicker({
  owner,
  selected,
  disabled,
  onChange,
}: {
  owner: string;
  selected: string | null;
  disabled: boolean;
  onChange: () => Promise<void>;
}) {
  const [catalog, setCatalog] = useState<ModelCatalog>();
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setError('');
    agentApi<ModelCatalog>('models', { owner })
      .then((result) => {
        if (active) setCatalog(result);
      })
      .catch((e) => {
        if (active) setError(String(e));
      });
    return () => {
      active = false;
    };
  }, [owner, attempt]);

  async function choose(value: string) {
    setSaving(true);
    setError('');
    try {
      const updated = await agentApi<ModelCatalog>('setModel', {
        owner,
        id: value === 'auto' ? null : value,
      });
      setCatalog(updated);
      await onChange();
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  }

  const options =
    catalog?.models.map((m) => ({
      value: m.id,
      label: m.displayName + (m.supportsImages ? ' · Visión' : ''),
    })) ?? [];
  const suggested = options.find((m) => m.value === catalog?.suggested);
  const unavailable = selected && catalog && !options.some((m) => m.value === selected);
  if (suggested) options.unshift({ value: 'auto', label: `Sugerido · ${suggested.label}` });
  if (unavailable) options.unshift({ value: selected, label: `${selected} · No disponible` });

  return (
    <div className="pa-model-picker">
      <span>Modelo</span>
      {suggested && (
        <Select
          label="Modelo de conversación"
          value={selected ?? 'auto'}
          options={options}
          disabled={disabled || saving}
          onValueChange={(value) => void choose(value)}
        />
      )}
      {unavailable && <p>Elegí un modelo disponible para continuar la conversación.</p>}
      {!catalog && !error && <p role="status">Consultando los modelos de tu cuenta…</p>}
      {catalog && !suggested && <p>Tu cuenta no ofrece modelos en este momento.</p>}
      {error && (
        <p className="pa-error" role="alert">
          {error}
        </p>
      )}
      {(error || (catalog && !suggested)) && (
        <button className="text-link" onClick={() => setAttempt((n) => n + 1)}>
          Actualizar modelos
        </button>
      )}
    </div>
  );
}

export function PulsoSettings({
  target,
  onClose,
  pending,
}: {
  target: SettingsTarget;
  onClose: () => void;
  pending: PendingProfile;
}) {
  const profile = useProfile();
  const profileError = useProfileError();
  const [section, setSection] = useState<SettingsSection>(target.section);
  const [page, setPage] = useState<Subpage | undefined>(target.detail);
  const [direction, setDirection] = useState<'section' | 'enter' | 'return'>('section');
  const [initialFocus, setInitialFocus] = useState(target.focus);
  const [state, setState] = useState<AccountState>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [working, setWorking] = useState(false);
  const [savingForm, setSavingForm] = useState(false);
  const auth = useAuthorization(state?.owner);
  const [draft, setDraft] = useState(false);
  const [removing, setRemoving] = useState<string>();
  const [stack, setStack] = useState<Origin[]>([]);
  const origin = stack.at(-1);
  const nav = stack[0]?.section ?? section;
  const locked = working || savingForm || auth.active;
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [folders, setFolders] = useState<LocalFolder[]>();
  const [retryRead, retry] = useState(0);
  const [prefs, setPrefs] = useState<DesktopPrefs>();
  const [shortcut, setShortcut] = useState('');
  const [pref, setPref] = useState('');
  const [edit, setEdit] = useState<number>();
  const [consent, setConsent] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const restoration = useRef<Origin | undefined>(undefined);
  const ticket = useRef(0);
  const account = state?.account.accounts.find((a) => a.id === state.owner && a.signedIn);
  const service = page === 'gmail' || page === 'calendar' || page === 'drive' ? page : undefined;

  const needsAccount =
    ['account', 'folders', 'memory'].includes(section) || !!service || page === 'google' || page === 'chat';
  const memory = section === 'memory';
  const refresh = useCallback(async () => {
    if (!needsAccount) return;
    const id = ++ticket.current;
    try {
      const snapshot = await agentApi<AccountState>('snapshot', { settings: true, memory });
      if (id === ticket.current) setState(snapshot);
    } catch (e) {
      if (id === ticket.current) {
        setState(undefined);
        throw e;
      }
    }
  }, [needsAccount, memory]);
  useEffect(() => {
    if (!withAgent || !needsAccount) {
      setState(undefined);
      return;
    }
    const update = () =>
      void refresh().catch(() => setError('No se pudieron actualizar los ajustes de Pulso.'));
    const sub = listen('pulso-changed', update);
    update();
    return () => {
      ticket.current++;
      void sub.then((off) => off());
    };
  }, [refresh, retryRead, needsAccount]);
  useLayoutEffect(() => {
    setEdit(undefined);
    setPref('');
    setFolders(undefined);
    setConsent(false);
    setConfirmLogout(false);
    setRemoving(undefined);
  }, [state?.owner, state?.account.activeAccountId]);
  useEffect(() => {
    let active = true;
    if (section === 'folders' && state) {
      void agentApi<LocalFolder[]>('folders', { owner: state.owner })
        .then((rows) => {
          if (active) setFolders(rows);
        })
        .catch(() => {
          if (active) setError('No se pudieron consultar las carpetas compartidas.');
        });
    }
    return () => {
      active = false;
    };
  }, [section, state, retryRead]);
  useEffect(() => {
    let active = true;
    if (section === 'desktop') {
      void desktopAction('status')
        .then((next) => {
          if (active) {
            setPrefs(next);
            setShortcut(next.shortcut);
          }
        })
        .catch((e) => {
          if (active) setError(String(e));
        });
    }
    return () => {
      active = false;
    };
  }, [section, retryRead]);
  function show(to: SettingsSection, next?: Subpage) {
    setInitialFocus(undefined);
    setSection(to);
    setPage(next);
    setConsent(false);
    setConfirmLogout(false);
    setRemoving(undefined);
    setNotice('');
    setError('');
  }
  function navigate(to: SettingsSection, next?: Subpage) {
    const parents: Origin[] = [];
    if (next) {
      parents.push({
        section: to,
        scroll: 0,
        focus: ['calendar', 'gmail', 'drive'].includes(next) ? 'google' : next,
      });
      if (['calendar', 'gmail', 'drive'].includes(next))
        parents.push({ section: to, page: 'google', scroll: 0, focus: next });
    }
    setStack(parents);
    setDirection('section');
    show(to, next);
  }
  function push(to: SettingsSection, next?: Subpage) {
    if (locked) return;
    const scroll = body.current?.scrollTop ?? 0;
    setStack((s) => [...s, { section, page, scroll, focus: next ?? to }]);
    setDirection('enter');
    show(to, next);
  }
  function goBack() {
    if (!origin || locked) return;
    restoration.current = origin;
    setStack((s) => s.slice(0, -1));
    setDirection('return');
    show(origin.section, origin.page);
  }
  useEffect(() => {
    navigate(target.section, target.detail);
    setInitialFocus(target.focus);
  }, [target]);
  useLayoutEffect(() => {
    const panel = body.current;
    if (!panel) return;
    const from = restoration.current;
    restoration.current = undefined;
    panel.scrollTop = from?.scroll ?? 0;
    if (!from) {
      if (direction === 'enter' || page) heading.current?.focus({ preventScroll: true });
      return;
    }
    const restore = () => {
      const el = panel.querySelector<HTMLElement>('[data-subpage="' + from.focus + '"]');
      if (!el) return false;
      panel.scrollTop = from.scroll;
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      return true;
    };
    if (restore()) return;
    heading.current?.focus({ preventScroll: true });
    const observer = new MutationObserver(() => {
      if (document.activeElement !== heading.current || restore()) observer.disconnect();
    });
    observer.observe(panel, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [section, page, direction]);
  useLayoutEffect(() => {
    if (state?.googlePermission) {
      body.current?.querySelector<HTMLElement>('.pa-permission button')?.focus();
    }
  }, [state?.googlePermission?.token]);
  async function run(task: () => Promise<unknown>, success = '') {
    if (working) return;
    setError('');
    setNotice('');
    setWorking(true);
    try {
      await task();
      await refresh();
      if (success) setNotice(success);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') {
        setNotice(e.message);
        await refresh().catch(() => setError('Volvé a consultar la cuenta.'));
      } else setError(String(e));
    } finally {
      setWorking(false);
    }
  }
  async function saveSetting(task: () => Promise<unknown>, message = '') {
    if (working) return;
    setSavingForm(true);
    try {
      await run(task, message);
    } finally {
      setSavingForm(false);
    }
  }
  const accountName = account?.name || account?.email || 'Cuenta conectada';
  const accountDetail = [
    account?.name && account.email,
    account?.workspaceLabel || account?.registrationLabel,
  ]
    .filter(Boolean)
    .join(' · ');
  async function updateFolder(action: string, args: object) {
    const owner = state?.owner;
    const result = await agentApi<LocalFolder | null>(action, { ...args, owner });
    setRemoving(undefined);
    if (action !== 'folderRemove') {
      setConsent(false);
      if (result === null) {
        setNotice('No se eligió ninguna carpeta.');
        return;
      }
      goBack();
    }
    // run() refreshes the current owner. Its effect reads the new grants.
  }
  function toggleDevice(key: 'assistant' | 'agents') {
    if (!profile || locked) return;
    if (draft || profileError) {
      setError('Revisá los cambios pendientes en Personalización antes de cambiar esta opción.');
      return;
    }
    const next = !profile.device[key];
    void saveSetting(() => saveProfile(profile, profile.options, { ...profile.device, [key]: next }));
  }
  const toAccount = (
    <button className="button subtle" data-subpage="account" onClick={() => push('account')}>
      <ArrowRight size={15} />
      Ir a Cuenta
    </button>
  );
  const canManage = !!account && !working && !state?.busy;
  const addFolder = !account ? (
    toAccount
  ) : (
    <button
      className={folders?.length ? 'text-link ps-add' : 'button subtle'}
      data-subpage="add"
      onClick={() => push('folders', 'add')}
    >
      <Plus size={15} />
      Agregar carpeta
    </button>
  );
  const connection = (
    <button
      className="button primary"
      disabled={locked || state?.busy}
      onClick={() => void run(() => auth.authorize('login'), 'Conexión actualizada.')}
    >
      {!account && <LogIn size={16} />}
      {account ? 'Conectar otra cuenta' : 'Iniciar sesión con ChatGPT'}
    </button>
  );
  const planButton = account && !account.planEnabled && (
    <button
      disabled={locked || state?.busy}
      className="button primary"
      onClick={() =>
        void run(() => auth.authorize('login', { id: account.id, enablePlan: true }), 'Plan autorizado.')
      }
    >
      Autorizar el plan
    </button>
  );
  const identity = account && (
    <div className="ps-identity">
      <div className="ps-avatar" aria-hidden="true">
        {accountName.slice(0, 1).toUpperCase()}
      </div>
      <div>
        <strong>{accountName}</strong>
        {accountDetail && <small>{accountDetail}</small>}
      </div>
      <span className="ps-status" data-ready={account.planEnabled}>
        {account.planEnabled ? 'Conectada' : 'Falta autorizar'}
      </span>
    </div>
  );

  return (
    <Dialog
      title="Ajustes de Pulso"
      variant="settings"
      locked={locked}
      onClose={onClose}
      onBack={origin ? goBack : undefined}
    >
      <div className="pa-settings" data-profile>
        <nav className="ps-nav" aria-label="Ajustes de Pulso">
          <div className="ps-brand">
            <img src="/mark.svg" alt="" width="25" height="25" />
            Ajustes
          </div>
          {availableSections.length > 1 && (
            <>
              <SelectionGroup className="ps-links" value={nav}>
                {availableSections.map(({ value, label, icon: Icon }) => (
                  <button
                    key={value}
                    type="button"
                    disabled={locked}
                    aria-current={nav === value ? 'page' : undefined}
                    onClick={() => navigate(value)}
                  >
                    <Icon size={16} />
                    {label}
                  </button>
                ))}
              </SelectionGroup>
              <div className="ps-switch">
                <Select
                  label="Sección de ajustes"
                  options={availableSections}
                  disabled={locked}
                  value={nav}
                  onValueChange={(value) => navigate(value)}
                />
              </div>
            </>
          )}
          {webDemo && (
            <small className="ps-demo">{section === 'profile' ? 'Perfil local' : 'Cuenta de ejemplo'}</small>
          )}
        </nav>
        <div className="ps-main">
          <header className="ps-heading">
            {origin && (
              <button
                className="text-link"
                disabled={locked}
                aria-label={'Volver a ' + nameOf(origin.section, origin.page)}
                onClick={goBack}
              >
                <ArrowLeft size={15} />
                {nameOf(origin.section, origin.page)}
              </button>
            )}
            <h3 ref={heading} tabIndex={-1}>
              {nameOf(section, page)}
            </h3>
          </header>
          {section === 'profile' && !profile && (
            <div className="ps-content">
              <p role="alert">{profileError || 'No se pudo abrir el perfil local.'}</p>
              <button className="button subtle" onClick={() => void refreshProfile()}>
                Volver a intentar
              </button>
            </div>
          )}
          {profile && (
            <div hidden={section !== 'profile'} className="profile-body">
              <Personalization
                profile={profile}
                pending={pending}
                locked={savingForm}
                onLock={setSavingForm}
                onDraft={setDraft}
                onClose={onClose}
              />
            </div>
          )}
          <div className="ps-content" ref={body} hidden={section === 'profile'}>
            {state?.googlePermission && (
              <PulsoGooglePermission key={state.googlePermission.token} permission={state.googlePermission} />
            )}
            {error && (
              <p className="pa-error" role="alert">
                {error}
                {(!state || (section === 'folders' && !folders)) && (
                  <button
                    className="text-link"
                    onClick={() => {
                      setError('');
                      retry((value) => value + 1);
                    }}
                  >
                    Volver a intentar
                  </button>
                )}
              </p>
            )}
            {notice && (
              <p className="ps-info" role="status">
                {notice}
              </p>
            )}
            {(auth.active || (working && !savingForm)) && (
              <div className="ps-row" role="status">
                {auth.active ? 'Esperando autorización en el navegador…' : 'Esperando respuesta…'}
                {auth.active && (
                  <button
                    className="text-link"
                    disabled={auth.stopping}
                    onClick={() => void auth.cancel().catch((e) => setError(String(e)))}
                  >
                    {auth.stopping ? 'Cancelando…' : 'Cancelar autorización'}
                  </button>
                )}
              </div>
            )}
            <div className="ps-page" data-direction={direction} key={section + (page || '')}>
              {!state && !error && needsAccount && <LoadingState label="Consultando cuenta…" />}
              {section === 'account' && state && (
                <>
                  {!page && (
                    <>
                      {identity}
                      {!account && (
                        <EmptyState
                          variant="section"
                          icon={<StateIcon icon={UserRound} tone="mint" />}
                          title="Usá el chat con tu cuenta"
                          description="Conectá ChatGPT para consultar a Pulso. Tus proyectos, listas y agenda funcionan sin iniciar sesión."
                        >
                          {connection}
                        </EmptyState>
                      )}
                      {planButton}
                      {account?.planEnabled && (
                        <ModelPicker
                          key={account.id}
                          owner={account.id}
                          selected={state.model}
                          disabled={working || state.busy}
                          onChange={refresh}
                        />
                      )}
                      <button
                        className="ps-row"
                        data-subpage="usage"
                        onClick={() => push('account', 'usage')}
                      >
                        Actividad en Pulso
                        <small>
                          {state.usage.requests.toLocaleString('es-AR')}{' '}
                          {state.usage.requests === 1 ? 'consulta' : 'consultas'}
                        </small>
                        <ChevronRight size={15} />
                      </button>
                      {(account || state.account.accounts.length > 0) && (
                        <button
                          className="ps-row"
                          data-subpage="manage"
                          onClick={() => push('account', 'manage')}
                        >
                          Administrar cuenta
                          <ChevronRight size={15} />
                        </button>
                      )}
                      <p className="ps-note">
                        Pulso comparte con ChatGPT los datos que necesita para responderte.
                      </p>
                    </>
                  )}
                  {page === 'usage' && (
                    <>
                      <div className="ps-row">
                        Consultas al modelo<strong>{state.usage.requests.toLocaleString('es-AR')}</strong>
                      </div>
                      <div className="ps-row">
                        Tokens de entrada<strong>{state.usage.input.toLocaleString('es-AR')}</strong>
                      </div>
                      <div className="ps-row">
                        Tokens de salida<strong>{state.usage.output.toLocaleString('es-AR')}</strong>
                      </div>
                      <p className="ps-note">Los límites y reinicios del plan se consultan en ChatGPT.</p>
                      {!webDemo && (
                        <button className="text-link" onClick={() => void run(() => desktopAction('usage'))}>
                          Gestionar uso en ChatGPT <ArrowUpRight size={14} />
                        </button>
                      )}
                    </>
                  )}
                  {page === 'manage' && (
                    <>
                      {identity}
                      {state.account.accounts
                        .filter((a) => a.id !== state.owner)
                        .map((a) => (
                          <button
                            className="ps-row"
                            disabled={working || state.busy}
                            key={a.id}
                            onClick={() => void run(() => auth.authorize('switch', { id: a.id }))}
                          >
                            Usar {a.email ?? a.name ?? 'cuenta guardada'}
                            <ChevronRight size={15} />
                          </button>
                        ))}
                      <div className="pa-buttons">
                        {(!webDemo || !account) && connection}
                        {account && !confirmLogout && (
                          <button
                            className="text-link ps-danger"
                            disabled={!canManage}
                            onClick={() => setConfirmLogout(true)}
                          >
                            Desconectar
                          </button>
                        )}
                      </div>
                      {account && confirmLogout && (
                        <div className="ps-empty">
                          <p>
                            ¿Desconectar {accountName} de Pulso? Se cierra la sesión de ChatGPT. Los permisos
                            de Google y carpetas se administran por separado.
                          </p>
                          <div className="pa-buttons">
                            <button className="button subtle" onClick={() => setConfirmLogout(false)}>
                              Cancelar
                            </button>
                            <button
                              className="button ps-danger"
                              disabled={!canManage}
                              onClick={() =>
                                void run(async () => {
                                  const result = await agentApi<{ remoteRevocationConfirmed: boolean }>(
                                    'logout',
                                    { id: account.id, owner: state.owner }
                                  );
                                  goBack();
                                  if (!result.remoteRevocationConfirmed) {
                                    await refresh();
                                    throw Error(
                                      'La sesión local se cerró. Revisá la conexión en los ajustes de ChatGPT para confirmar su revocación.'
                                    );
                                  }
                                })
                              }
                            >
                              Confirmar desconexión
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
              {section === 'connections' && !page && (
                <IntegrationHub open={({ section, detail }) => push(section, detail)} close={onClose} />
              )}
              {page === 'privacy' && <ScopeGuide />}
              {page === 'chat' && state && profile && (
                <AssistantSetup
                  key={state.owner}
                  enabled={profile.device.assistant}
                  locked={locked || state.busy}
                  toggle={() => toggleDevice('assistant')}
                  back={goBack}
                  account={account ? accountName : undefined}
                  plan={!!account?.planEnabled}
                  login={account ? planButton : connection}
                  manage={() => push('account')}
                />
              )}
              {page === 'agents' && profile && (
                <AgentsSetup
                  enabled={profile.device.agents}
                  locked={locked}
                  toggle={() => toggleDevice('agents')}
                  back={goBack}
                />
              )}
              {(page === 'google' || service) && state && (
                <PulsoIntegrations
                  key={state.owner}
                  owner={state.owner}
                  signedIn={!!account}
                  accountButton={toAccount}
                  authorize={auth.authorize}
                  busy={state.busy}
                  service={service}
                  onSelect={(next) => (next ? push('connections', next) : goBack())}
                />
              )}
              {section === 'folders' && state && !page && !folders && !error && (
                <LoadingState label="Consultando carpetas…" />
              )}
              {section === 'folders' &&
                state &&
                folders &&
                (!page || !account ? (
                  <>
                    {!account && (
                      <p className="ps-info">
                        Iniciá sesión para compartir nuevas carpetas. Podés revisar y revocar los permisos
                        locales sin una cuenta.
                      </p>
                    )}
                    {!!folders.length && <p>Permisos de {account ? accountName : 'este equipo'}</p>}
                    {!folders.length && (
                      <EmptyState
                        variant="section"
                        icon={<StateIcon icon={FolderLock} />}
                        title="Todavía no compartiste carpetas"
                        description="Elegí una carpeta solo si querés que Pulso trabaje con sus archivos. Antes de compartirla, vas a poder revisar el permiso."
                      >
                        {addFolder}
                      </EmptyState>
                    )}
                    {folders.map((f) => (
                      <div key={f.id}>
                        <div className="ps-row">
                          <FolderOpen size={17} />
                          <span>{f.path || f.name}</span>
                          <button disabled={working} className="text-link" onClick={() => setRemoving(f.id)}>
                            Revocar
                          </button>
                        </div>
                        {removing === f.id && (
                          <div className="ih-step ps-empty">
                            <p>
                              ¿Revocar el acceso a esta carpeta? Los archivos permanecen en su ubicación. Las
                              consultas que usen este permiso podrían interrumpirse.
                            </p>
                            <div className="pa-buttons">
                              <button
                                className="button subtle"
                                disabled={working}
                                onClick={() => setRemoving(undefined)}
                              >
                                Cancelar
                              </button>
                              <button
                                className="button ps-danger"
                                disabled={working}
                                onClick={() =>
                                  void run(
                                    () => updateFolder('folderRemove', { id: f.id }),
                                    'Acceso revocado.'
                                  )
                                }
                              >
                                Confirmar revocación
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                    {folders.length > 0 && addFolder}
                  </>
                ) : (
                  <>
                    <div className="ih-detail">
                      <StateIcon icon={FolderLock} tone="sand" />
                      <h4>Elegí qué carpeta compartir</h4>
                      <p>
                        El permiso queda asociado a {accountName}. Podés retirarlo en cualquier momento sin
                        borrar los archivos.
                      </p>
                    </div>
                    <label className="ps-consent">
                      <input
                        type="checkbox"
                        checked={consent}
                        onChange={(e) => setConsent(e.target.checked)}
                      />
                      Autorizo a Pulso a compartir con ChatGPT los fragmentos que le pida de esta carpeta. Voy
                      a revisar cada escritura.
                    </label>
                    <div className="pa-buttons">
                      {(webDemo
                        ? [['folderSample', 'Conectar ejemplos ficticios']]
                        : [
                            ['folderAdd', 'Elegir carpeta…'],
                            ['folderSample', 'Conectar ejemplos ficticios'],
                          ]
                      ).map(([action, label], i) => (
                        <button
                          key={action}
                          className={i ? 'button subtle' : 'button primary'}
                          disabled={!consent || working || state.busy}
                          onClick={() => void run(() => updateFolder(action, { consent }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </>
                ))}
              {section === 'memory' && state && (
                <>
                  {!state?.memories.length && (
                    <p className="ps-info">
                      Podés guardar cómo querés que te responda Pulso. Por ejemplo, «Usá fechas con el día de
                      la semana».
                    </p>
                  )}
                  {state?.memories.map((m) => (
                    <div className="ps-row ps-memory" key={m.id}>
                      <span>{m.text}</span>
                      <button
                        className="text-link"
                        disabled={working}
                        onClick={() => {
                          setEdit(m.id);
                          setPref(m.text);
                          body.current?.querySelector('textarea')?.focus();
                        }}
                      >
                        Editar
                      </button>
                      <button
                        disabled={working}
                        className="text-link"
                        onClick={() =>
                          void run(async () => {
                            await agentApi('forget', { id: m.id });
                            if (edit === m.id) {
                              setEdit(undefined);
                              setPref('');
                            }
                          }, 'Preferencia olvidada.')
                        }
                      >
                        Olvidar
                      </button>
                    </div>
                  ))}
                  <form
                    className="ps-memory-form"
                    aria-busy={savingForm}
                    onSubmit={(e) => {
                      e.preventDefault();
                      void saveSetting(async () => {
                        await agentApi(edit !== undefined ? 'editMemory' : 'remember', {
                          id: edit,
                          text: pref.trim(),
                        });
                        setEdit(undefined);
                        setPref('');
                      }, 'Preferencia guardada.');
                    }}
                  >
                    <label>
                      {edit ? 'Editar preferencia' : 'Nueva preferencia'}
                      <textarea
                        value={pref}
                        readOnly={savingForm}
                        maxLength={600}
                        placeholder="Recordá que…"
                        onChange={(e) => setPref(e.target.value)}
                      />
                    </label>
                    <div className="pa-buttons">
                      {edit !== undefined && (
                        <button
                          type="button"
                          className="button subtle"
                          disabled={working}
                          onClick={() => {
                            setEdit(undefined);
                            setPref('');
                          }}
                        >
                          Cancelar
                        </button>
                      )}
                      <button disabled={working || !pref.trim()} className="button primary">
                        {savingForm ? 'Guardando…' : 'Guardar preferencia'}
                      </button>
                    </div>
                  </form>
                </>
              )}
              {section === 'voice' && <VoiceSettings focus={initialFocus} />}
              {section === 'desktop' && !profile?.device.assistant && (
                <p className="ps-info">Para usar el chat compacto, activá el asistente en Personalización.</p>
              )}
              {section === 'desktop' && profile?.device.assistant && prefs && (
                <>
                  <form
                    className="ps-row ps-shortcut"
                    aria-busy={savingForm}
                    onSubmit={(e) => {
                      e.preventDefault();
                      void saveSetting(async () => {
                        const next = await desktopAction('shortcut', shortcut.trim());
                        setPrefs(next);
                        setShortcut(next.shortcut);
                      }, 'Atajo actualizado.');
                    }}
                  >
                    <label>
                      Atajo del chat
                      <input
                        value={shortcut}
                        readOnly={savingForm}
                        onChange={(e) => setShortcut(e.target.value)}
                        placeholder="Ctrl+Alt+P"
                      />
                    </label>
                    <button
                      disabled={working || !shortcut.trim() || shortcut === prefs.shortcut}
                      className="button subtle"
                    >
                      {savingForm ? 'Guardando…' : 'Guardar atajo'}
                    </button>
                  </form>
                  {prefs.shortcutError && <p role="status">{prefs.shortcutError}</p>}
                  <div className="ps-row">
                    Acceso flotante
                    <button
                      role="switch"
                      className="wk-toggle"
                      aria-label="Mostrar acceso flotante"
                      aria-checked={prefs.dot}
                      disabled={working}
                      onClick={() =>
                        void run(async () => setPrefs(await desktopAction('dot', String(!prefs.dot))))
                      }
                    />
                  </div>
                  <button
                    className="ps-row"
                    onClick={() =>
                      void run(
                        () => desktopAction('open'),
                        webDemo ? 'El chat compacto está disponible en Windows.' : ''
                      )
                    }
                  >
                    Abrir chat compacto
                    <ArrowUpRight size={16} />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
