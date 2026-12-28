import { useId, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import {
  Bot,
  ChevronRight,
  HardDrive,
  Mic,
  Search,
  Settings2,
  SlidersHorizontal,
  UserRound,
  Volume2,
} from 'lucide-react';
import { webDemo } from './pulsoAgentApi';
import { useSettings } from './SettingsHost';
import { useProfile } from './localProfile';
import { playCue } from './feedbackSound';
import { CalendarDays, ClipboardList, FolderOpen, House, Wallet } from './icons/NavigationIcons';
import { desktop, flush, getSaveState, subscribeSave } from './storage';
import './floating-navigation.css';

const destinations = [
  { name: 'Inicio', icon: House },
  { name: 'Proyectos', icon: FolderOpen },
  { name: 'Checklists', icon: ClipboardList },
  { name: 'Vencimientos', icon: CalendarDays },
  { name: 'Finanzas', icon: Wallet },
] as const;

type Destination = (typeof destinations)[number]['name'];

interface FloatingNavigationProps {
  active: Destination;
  onNavigate: (destination: Destination) => void;
  voiceEnabled: boolean;
  onToggleVoice: () => void;
  onVoice: () => void;
  onSound: () => void;
  onPalette: () => void;
  onData: () => void;
  onAgents?: () => void;
  backupFailure: string;
}

export function FloatingNavigation({
  active,
  onNavigate,
  voiceEnabled,
  onToggleVoice,
  onVoice,
  onSound,
  onPalette,
  onData,
  onAgents,
  backupFailure,
}: FloatingNavigationProps) {
  const profileId = useId();
  const profile = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLButtonElement>(null);
  const save = useSyncExternalStore(subscribeSave, getSaveState);
  const [hovered, setHovered] = useState<Destination | null>(null);
  const needsAttention = save === 'error' || Boolean(backupFailure);

  const { openSettings } = useSettings();
  const local = useProfile();
  const name = local?.options.name;
  const label = name ? 'Perfil de ' + name : 'Mi perfil';
  const initial = name && Array.from(name)[0].toLocaleUpperCase('es-AR');
  const visible = destinations.filter(
    (d) => d.name !== 'Finanzas' || local?.options.finance || active === d.name
  );

  function closeProfile() {
    panel.current?.hidePopover();
    profile.current?.focus({ preventScroll: true });
  }

  function openFromProfile(open: () => void) {
    closeProfile();
    open();
  }

  return (
    <div className="floating-navigation">
      <nav
        className="floating-nav-pill"
        aria-label="Navegación principal"
        onKeyDown={(event) => {
          const links = Array.from(event.currentTarget.querySelectorAll('button'));
          const index = links.indexOf(event.target as HTMLButtonElement);
          if (index < 0) return;
          const to =
            event.key === 'ArrowDown'
              ? (index + 1) % links.length
              : event.key === 'ArrowUp'
                ? (index + links.length - 1) % links.length
                : event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? links.length - 1
                    : -1;
          if (to >= 0) {
            event.preventDefault();
            links[to].focus({ preventScroll: true });
          }
        }}
        style={{ '--selected-index': visible.findIndex((d) => d.name === active) } as CSSProperties}
      >
        <span className="floating-nav-marker" aria-hidden="true" />
        {visible.map(({ name, icon: Icon }) => (
          <button
            type="button"
            key={name}
            className="floating-nav-link"
            aria-current={active === name ? 'page' : undefined}
            aria-label={name === 'Vencimientos' ? 'Agenda' : name}
            data-hovered={hovered === name || undefined}
            onPointerEnter={(e) => setHovered(e.pointerType === 'touch' ? null : name)}
            onPointerLeave={() => setHovered(null)}
            onPointerCancel={() => setHovered(null)}
            onClick={() => {
              if (name !== active) playCue('navigate');
              onNavigate(name);
            }}
          >
            <Icon />
            <span className="floating-nav-tip" aria-hidden="true">
              {name === 'Vencimientos' ? 'Agenda' : name}
            </span>
          </button>
        ))}
        <button
          type="button"
          className="floating-nav-link floating-search"
          aria-label="Buscar o anotar"
          aria-keyshortcuts="Control+k"
          onClick={onPalette}
        >
          <Search size={19} strokeWidth={1.65} aria-hidden="true" />
          <span className="floating-nav-tip" aria-hidden="true">
            Buscar o anotar · Ctrl + K
          </span>
        </button>
      </nav>

      <button
        type="button"
        ref={profile}
        className="floating-profile-button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-controls={profileId}
        popoverTarget={profileId}
        aria-description={needsAttention ? 'Revisar guardado y copias' : undefined}
        data-attention={needsAttention || undefined}
      >
        {initial ? (
          <strong aria-hidden="true">{initial}</strong>
        ) : (
          <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="12" cy="7" r="4.4" />
            <path d="M12 13c-4.8 0-8.4 2.8-8.4 6.4 0 1 .7 1.6 1.7 1.6h13.4c1 0 1.7-.6 1.7-1.6C20.4 15.8 16.8 13 12 13Z" />
          </svg>
        )}
        <span className="floating-nav-tip" aria-hidden="true">
          {needsAttention ? 'Revisar guardado y copias' : label}
        </span>
      </button>

      <div
        id={profileId}
        ref={panel}
        className="floating-profile-panel"
        popover="auto"
        role="dialog"
        aria-label={label}
        onToggle={(e) => {
          playCue(e.newState === 'open' ? 'open' : 'close');
          if (e.newState === 'open') search.current?.focus({ preventScroll: true });
        }}
        onBlur={(e) => {
          const next = e.relatedTarget;
          if (next instanceof Node && next !== profile.current && !e.currentTarget.contains(next))
            panel.current?.hidePopover();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            closeProfile();
          } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
            closeProfile();
          }
        }}
      >
        <header className="floating-profile-heading">
          <span className="floating-profile-monogram" aria-hidden="true">
            {initial || <UserRound size={18} />}
          </span>
          <span>
            <strong>{name || 'Mi perfil'}</strong>
            <small>Espacio personal</small>
          </span>
        </header>
        <div className="floating-profile-actions">
          <button
            type="button"
            ref={search}
            className="floating-profile-search"
            onClick={() => openFromProfile(onPalette)}
          >
            <Search aria-hidden="true" />
            <span>Buscar o anotar</span>
            <kbd aria-hidden="true">Ctrl K</kbd>
          </button>
          <button type="button" onClick={() => openFromProfile(() => openSettings({ section: 'profile' }))}>
            <SlidersHorizontal aria-hidden="true" />
            <span>Personalización</span>
            <ChevronRight className="floating-profile-arrow" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() =>
              openFromProfile(() =>
                openSettings({
                  section: desktop || webDemo ? 'connections' : 'voice',
                })
              )
            }
          >
            <Settings2 aria-hidden="true" />
            <span>Ajustes</span>
            <ChevronRight className="floating-profile-arrow" aria-hidden="true" />
          </button>
          <div className="floating-profile-voice">
            <button type="button" onClick={() => openFromProfile(onVoice)}>
              <Mic aria-hidden="true" />
              <span>Dictado por voz</span>
            </button>
            <button
              type="button"
              className="floating-profile-switch"
              role="switch"
              aria-label="Activar o desactivar dictado por voz"
              aria-checked={voiceEnabled}
              onClick={onToggleVoice}
            >
              <span aria-hidden="true" />
            </button>
          </div>
          {onAgents && (
            <button type="button" onClick={() => openFromProfile(onAgents)}>
              <Bot aria-hidden="true" />
              <span>Agentes locales</span>
              <ChevronRight className="floating-profile-arrow" aria-hidden="true" />
            </button>
          )}
          <button type="button" onClick={() => openFromProfile(onSound)}>
            <Volume2 aria-hidden="true" />
            <span>Sonidos</span>
            <ChevronRight className="floating-profile-arrow" aria-hidden="true" />
          </button>
          <button type="button" onClick={() => openFromProfile(onData)}>
            <HardDrive aria-hidden="true" />
            <span>Datos y copias</span>
            <ChevronRight className="floating-profile-arrow" aria-hidden="true" />
          </button>
        </div>
        <footer className="floating-profile-status">
          {save === 'error' ? (
            <button
              type="button"
              className="save-indicator failure"
              onClick={() => void flush().catch(() => {})}
            >
              Error al guardar · Reintentar
            </button>
          ) : (
            <span
              className="save-indicator"
              role="status"
              title={
                desktop
                  ? 'Contenido guardado en SQLite en esta PC'
                  : 'Vista de prueba guardada en este navegador'
              }
            >
              <i className={save === 'saving' ? 'saving' : ''} aria-hidden="true" />
              {save === 'saving' ? 'Guardando…' : 'Guardado local'}
            </span>
          )}
          {backupFailure && (
            <button
              type="button"
              className="floating-backup-warning"
              title={backupFailure}
              onClick={() => openFromProfile(onData)}
            >
              Copia pendiente
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
