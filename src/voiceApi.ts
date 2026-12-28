import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { webDemo } from './pulsoAgentApi';
import { desktop } from './storage';

export type VoiceActivationMode = 'hold' | 'toggle';
export type OverlayPosition = 'bottom' | 'top';

export type VoiceSettings = {
  enabled: boolean;
  shortcut: string;
  mode: VoiceActivationMode;
  deviceName: string | null;
  overlayPosition: OverlayPosition;
  soundEnabled: boolean;
};

export type VoiceStatus = {
  settings: VoiceSettings;
  modelName: string;
  modelInstalled: boolean;
  modelShared?: boolean;
  modelSizeBytes: number;
  modelExpectedBytes: number;
  modelLoaded: boolean;
  modelLoading: boolean;
  isDownloading: boolean;
  activeBackend: string | null;
  isRecording: boolean;
  isTranscribing: boolean;
  runtimeAvailable: boolean;
  runtimeError: string | null;
  settingsError?: string | null;
  shortcutUnavailable?: boolean;
};

export type VoiceDownloadProgress = {
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  status: 'downloading' | 'completed' | 'cancelled' | 'error';
  error?: string | null;
};

export type PulseDictationResult = { id: string; text: string | null; error: string | null };

const example = webDemo ? new URLSearchParams(location.search).get('integraciones') : null;
const previewKey = 'weekora.voice.preview.v1' + (example ? '.' + example : '');
let installed = example !== 'nuevas';
let timer: number | undefined;
let micChecks = 0;
function previewProgress(percent: number, status: VoiceDownloadProgress['status']) {
  const totalBytes = 739_508_576;
  window.dispatchEvent(
    new CustomEvent<VoiceDownloadProgress>('preview-download', {
      detail: { status, totalBytes, downloadedBytes: (totalBytes * percent) / 100, percent },
    })
  );
  window.dispatchEvent(new Event('weekora-voice-preview-changed'));
}

let previewSettings: VoiceSettings = loadPreviewSettings();

function loadPreviewSettings(): VoiceSettings {
  try {
    const raw = localStorage.getItem(previewKey);
    if (raw) {
      return { ...defaultPreviewSettings(), ...JSON.parse(raw) };
    }
  } catch {
    // Ignore storage read issues in preview mode.
  }
  return defaultPreviewSettings();
}

function defaultPreviewSettings(): VoiceSettings {
  return {
    enabled: !example,
    shortcut: 'CommandOrControl+Space',
    mode: 'hold',
    deviceName: null,
    overlayPosition: 'bottom',
    soundEnabled: true,
  };
}

export const voiceApi = {
  async status(): Promise<VoiceStatus> {
    if (!desktop) {
      return {
        settings: previewSettings,
        modelName: 'NVIDIA Parakeet TDT 0.6B v3',
        modelInstalled: installed,
        modelSizeBytes: 739_508_576,
        modelExpectedBytes: 739_508_576,
        modelLoaded: previewSettings.enabled,
        modelLoading: false,
        isDownloading: timer !== undefined,
        activeBackend: previewSettings.enabled ? 'Vulkan GPU (vista previa)' : null,
        isRecording: false,
        isTranscribing: false,
        runtimeAvailable: example !== 'faltan',
        runtimeError: null,
      };
    }
    return invoke<VoiceStatus>('voice_status');
  },

  async listMicrophones(): Promise<string[]> {
    if (example === 'recuperar' && micChecks++ === 0) throw 'microphonePermissionDenied';
    if (example === 'microfono') return [];
    if (!desktop) return ['Micrófono integrado (vista previa)'];
    return invoke<string[]>('list_voice_microphones');
  },

  async saveSettings(settings: VoiceSettings): Promise<VoiceSettings> {
    if (!desktop) {
      if (example === 'recuperar' && settings.enabled && settings.shortcut === 'CommandOrControl+Space')
        throw Error('El atajo está ocupado. Probá otra combinación.');
      previewSettings = settings;
      try {
        localStorage.setItem(previewKey, JSON.stringify(settings));
      } catch {
        // Ignore storage write errors in preview mode.
      }
      window.dispatchEvent(new Event('weekora-voice-preview-changed'));
      return settings;
    }
    return invoke<VoiceSettings>('save_voice_settings', { settings });
  },

  async setEnabled(enabled: boolean): Promise<VoiceSettings> {
    if (!desktop) {
      if (
        enabled &&
        (!installed || example === 'faltan' || example === 'microfono' || example === 'recuperar')
      )
        throw Error('Revisá el dictado en Ajustes.');
      return voiceApi.saveSettings({ ...previewSettings, enabled });
    }
    return invoke<VoiceSettings>('set_voice_enabled', { enabled });
  },

  async unloadModel(): Promise<boolean> {
    if (!desktop) return false;
    return invoke<boolean>('unload_voice_model');
  },

  async pauseShortcut(paused: boolean): Promise<void> {
    if (!desktop) return;
    await invoke('pause_voice_shortcut', { paused });
  },

  async downloadModel(): Promise<void> {
    if (example === 'nuevas' && !installed && timer === undefined) {
      let percent = 0;
      timer = window.setInterval(() => {
        percent += 5;
        if (percent >= 100) {
          window.clearInterval(timer);
          timer = undefined;
          installed = true;
        }
        previewProgress(percent, installed ? 'completed' : 'downloading');
      }, 160);
      previewProgress(0, 'downloading');
      return;
    }
    if (!desktop) return;
    await invoke('download_voice_model');
  },

  async cancelDownload(): Promise<void> {
    if (example && timer !== undefined) {
      window.clearInterval(timer);
      timer = undefined;
      previewProgress(0, 'cancelled');
      return;
    }
    if (!desktop) return;
    await invoke('cancel_voice_download');
  },

  async triggerDictation(): Promise<void> {
    if (!desktop) return;
    await invoke('trigger_voice_dictation');
  },

  setPulseDictation(id: string, finish: boolean) {
    return invoke<void>('trigger_voice_dictation', { pulseId: id, finish });
  },

  cancelPulseDictation(id: string) {
    return invoke<void>('cancel_voice_recording', { pulseId: id });
  },

  onPulseDictationResult(cb: (result: PulseDictationResult) => void) {
    return listen<PulseDictationResult>('pulse-dictation-result', (event) => cb(event.payload));
  },

  onStateChanged(cb: () => void): () => void {
    if (!desktop) {
      const handler = () => cb();
      window.addEventListener('weekora-voice-preview-changed', handler);
      return () => window.removeEventListener('weekora-voice-preview-changed', handler);
    }
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen('voice-state-changed', () => {
      if (!disposed) cb();
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  },

  onDownloadProgress(cb: (p: VoiceDownloadProgress) => void): () => void {
    if (example) {
      const listener = (e: Event) => cb((e as CustomEvent<VoiceDownloadProgress>).detail);
      window.addEventListener('preview-download', listener);
      return () => window.removeEventListener('preview-download', listener);
    }
    if (!desktop) return () => {};
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<VoiceDownloadProgress>('voice-download-progress', (e) => {
      if (!disposed) cb(e.payload);
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  },

  onLastTranscript(cb: (text: string) => void): () => void {
    if (!desktop) return () => {};
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<string>('voice-last-transcript', (e) => {
      if (!disposed) cb(e.payload);
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  },

  onError(cb: (msg: string) => void): () => void {
    if (!desktop) return () => {};
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<string>('voice-error', (e) => {
      if (!disposed) cb(e.payload);
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  },
};

export function formatShortcutLabel(shortcut: string): string {
  return shortcut
    .split('+')
    .map((part) => {
      const p = part.trim();
      if (p === 'CommandOrControl' || p === 'Control') return 'Ctrl';
      if (p === 'Space') return 'Espacio';
      if (p === 'Backquote') return '|';
      return p;
    })
    .join(' + ');
}

export function eventToShortcut(e: KeyboardEvent): string | null {
  const mods: string[] = [];
  if (e.ctrlKey || e.metaKey) mods.push('CommandOrControl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');

  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) {
    return null;
  }

  let keyPart: string | null = null;
  if (e.code === 'Space') keyPart = 'Space';
  else if (e.code === 'Backquote') keyPart = 'Backquote';
  else if (/^Key[A-Z]$/.test(e.code)) keyPart = e.code.slice(3);
  else if (/^Digit[0-9]$/.test(e.code)) keyPart = e.code.slice(5);
  else if (/^F([1-9]|1[0-2])$/.test(e.code)) keyPart = e.code;
  else if (['Insert', 'Pause', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
    keyPart = e.key;
  }

  if (!keyPart) return null;
  // Require at least one modifier or a function key so ordinary typing isn't captured globally.
  if (mods.length === 0 && !/^F([1-9]|1[0-2])$/.test(keyPart)) {
    return null;
  }
  return [...mods, keyPart].join('+');
}
