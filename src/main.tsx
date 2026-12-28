import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import { PulseSessionProvider } from './PulseSessionProvider';
import { SettingsHost } from './SettingsHost';
import { WelcomeEntry } from './WelcomeEntry';
import { startWorkspace } from './storage';
import { webDemo } from './pulsoAgentApi';
import { useReducedMotionPreference } from './useReducedMotionPreference';
import type { Workspace } from './model';
import './theme.css';
import './controls.css';
import './scrollbars.css';

function Root({ initial }: { initial: Workspace }) {
  const reduced = useReducedMotionPreference();
  return (
    <MotionConfig reducedMotion={reduced ? 'always' : 'never'}>
      <PulseSessionProvider>
        <SettingsHost main>
          <WelcomeEntry initial={initial} />
        </SettingsHost>
      </PulseSessionProvider>
    </MotionConfig>
  );
}
const root = createRoot(document.getElementById('root')!);
startWorkspace()
  .then(async (initial) => {
    if (webDemo) {
      await import('./preview/PulsoWebDemo');
      const { demoAgents } = await import('./preview/agents');
      window.__WEEKORA_AGENTS_MOCK__ ??= demoAgents();
    }
    root.render(<Root initial={initial} />);
  })
  .catch((error) => {
    console.error('No se pudo abrir el espacio local:', error);
    root.render(
      <main className="load-error">
        <img src="/mark.svg" width="36" alt="Pulso" />
        <h1>No se pudo abrir tu espacio.</h1>
        <p>No se modificaron tus datos. Comprobá que la carpeta local esté disponible y volvé a intentar.</p>
        <button className="button primary" onClick={() => location.reload()}>
          Volver a intentar
        </button>
      </main>
    );
  });
