import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { startProfile, useProfile, useProfileError } from './localProfile';
import { useAgentsMonitor } from './useAgentsMonitor';
import { agentsApi } from './agentsApi';
import { PulsoSettings } from './PulsoSettings';

export type SettingsSection =
  | 'profile'
  | 'account'
  | 'connections'
  | 'folders'
  | 'memory'
  | 'voice'
  | 'desktop';
export type PendingProfile = Partial<Record<'finance' | 'domains' | 'clients' | 'billing', string>>;
export type SettingsTarget = {
  section: SettingsSection;
  focus?: 'voice' | 'sound';
  detail?: 'chat' | 'google' | 'drive' | 'gmail' | 'calendar' | 'agents' | 'privacy';
};
const Context = createContext<{
  target?: SettingsTarget;
  agentsMonitor: ReturnType<typeof useAgentsMonitor>;
  setPending: (text: PendingProfile) => void;
  openSettings: (target?: SettingsTarget) => void;
} | null>(null);

export function useSettings() {
  const context = useContext(Context);
  if (!context) throw Error('Falta el centro de ajustes de Pulso');
  return context;
}

// Keep one dialog per window, even when invoked by a tray event or a shortcut.
export function SettingsHost({ children, main = false }: { children: ReactNode; main?: boolean }) {
  const [target, openSettings] = useState<SettingsTarget>();
  const [pending, setPending] = useState<PendingProfile>({});
  const profile = useProfile();
  const agentsMonitor = useAgentsMonitor(
    !!profile?.device.agents &&
      profile.welcome !== 'pending' &&
      agentsApi.hasLiveSource() &&
      (main || !!target),
    main
  );
  const failure = useProfileError();
  useEffect(() => {
    void startProfile();
  }, []);
  if (!profile && !failure) return null;
  return (
    <Context.Provider value={{ target, openSettings, setPending, agentsMonitor }}>
      {children}
      {target && <PulsoSettings target={target} pending={pending} onClose={() => openSettings(undefined)} />}
    </Context.Provider>
  );
}
