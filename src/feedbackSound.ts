import { invoke, isTauri } from '@tauri-apps/api/core';
import { sound, type FeedbackCue } from './pulse/sound';

export type AudioMode = 'complete' | 'alerts' | 'silent';
const previewKey = 'pulso.audio.preview';
let previewMode: AudioMode = 'complete';
try {
  const saved = localStorage.getItem(previewKey);
  if (saved === 'alerts' || saved === 'silent') previewMode = saved;
} catch {
  /* Browser storage can be disabled. */
}

export function previewAudioMode() {
  return previewMode;
}

export function savePreviewAudioMode(mode: AudioMode) {
  localStorage.setItem(previewKey, mode);
  previewMode = mode;
}

export function playCue(cue: FeedbackCue) {
  if (isTauri()) {
    if (cue !== 'send' && cue !== 'reply') void invoke('pulso_play_cue', { cue }).catch(() => {});
    return;
  }
  if (
    previewMode === 'silent' ||
    (previewMode === 'alerts' && cue !== 'saved' && cue !== 'pending' && cue !== 'error')
  )
    return;
  sound.play(cue);
}
