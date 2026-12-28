import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { ArrowUpRight, Minus } from 'lucide-react';
import { PulseSessionProvider } from './PulseSessionProvider';
import { useProfile } from './localProfile';
import { SettingsHost } from './SettingsHost';
import { PulsoAgent } from './PulsoAgent';
import { pulsoDemo } from './pulsoAgentApi';
import { useReducedMotionPreference } from './useReducedMotionPreference';
import './theme.css';
import './controls.css';
import './scrollbars.css';
import './pulso-windows.css';

function CompactAgent() {
  const profile = useProfile();
  if (!profile) return null;
  return profile.device.assistant ? (
    <PulsoAgent compact />
  ) : (
    <p className="pulso-compact-off" role="status">
      El asistente está desactivado. Podés reactivarlo en Ajustes → Personalización desde tu espacio.
    </p>
  );
}

function Compact() {
  const reduced = useReducedMotionPreference();
  const [error, setError] = useState('');
  async function desktop(action: string) {
    if (!isTauri()) return;
    try {
      await invoke('pulso_desktop', { action });
      setError('');
    } catch (reason) {
      setError(String(reason));
    }
  }
  useEffect(() => {
    if (!isTauri()) return;
    const focus = () => {
      if (document.querySelector('dialog[open]')) return;
      document.querySelector<HTMLTextAreaElement>('textarea')?.focus({ preventScroll: true });
    };
    const subscription = listen('pulso-focus', focus);
    void subscription.then(() => emit('pulso-compact-ready'));
    const close = getCurrentWindow().onCloseRequested((event) => {
      event.preventDefault();
      void desktop('hide');
    });
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) {
        event.preventDefault();
        void desktop('hide');
      }
    };
    window.addEventListener('keydown', keydown);
    return () => {
      void subscription.then((unlisten) => unlisten());
      void close.then((unlisten) => unlisten());
      window.removeEventListener('keydown', keydown);
    };
  }, []);
  return (
    <MotionConfig reducedMotion={reduced ? 'always' : 'never'}>
      <div className="pulso-compact-shell">
        <header className="pulso-window-bar">
          <div data-tauri-drag-region className="pulso-window-title">
            <img src="/mark.svg" width="22" height="22" alt="" draggable={false} />
            Pulso {pulsoDemo && <span>Pruebas</span>}
          </div>
          <button
            className="icon-button"
            title="Abrir espacio"
            aria-label="Abrir espacio"
            onClick={() => void desktop('workspace')}
          >
            <ArrowUpRight size={17} />
          </button>
          <button
            className="icon-button"
            title="Ocultar conversación"
            aria-label="Ocultar conversación"
            onClick={() => void desktop('hide')}
          >
            <Minus size={17} />
          </button>
        </header>
        {error && (
          <p className="pulso-window-error" role="alert">
            {error}
          </p>
        )}
        <PulseSessionProvider>
          <SettingsHost>
            <CompactAgent />
          </SettingsHost>
        </PulseSessionProvider>
      </div>
    </MotionConfig>
  );
}
document.documentElement.dataset.theme = 'orbital';
document.body.classList.add('pulso-compact-body');
createRoot(document.getElementById('root')!).render(<Compact />);
