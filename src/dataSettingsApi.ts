import { invoke } from '@tauri-apps/api/core';
import { localDate } from './model';
import { importFinance, waitForFinanceWrite } from './financeStorage';
import { flush } from './storage';
import { readWorkbook, type InitialImportPayload } from './initialWorkbook';
export type {
  InitialImportPayload,
  InitialExpense,
  InitialIncome,
} from './initialWorkbook';

export interface BackupStatus {
  folder: string | null;
  lastBackupDay: string | null;
  fileName: string;
}
interface BackupPreview {
  snapshotId: string;
  projects: number;
  checklists: number;
  customers: number;
  expenses: number;
  incomes: number;
}
const today = () => localDate(new Date());
const flushWrites = () => Promise.all([flush(), waitForFinanceWrite()]);

export const dataSettingsApi = {
  readWorkbook,
  async importInitial(payload: InitialImportPayload) {
    await importFinance(today(), payload);
    const channel = new BroadcastChannel('weekora-finance');
    channel.postMessage('updated');
    channel.close();
  },
  status: () => invoke<BackupStatus>('backup_status'),
  async chooseFolder() {
    await flushWrites();
    return invoke<BackupStatus | null>('choose_backup_folder', {
      today: today(),
    });
  },
  async backupNow() {
    await flushWrites();
    return invoke<BackupStatus>('run_backup', { today: today(), force: true });
  },
  async chooseRestore() {
    const picked = await invoke<[string, BackupPreview] | null>(
      'choose_restore_file'
    );
    return picked && { path: picked[0], ...picked[1] };
  },
  async restore({ path, snapshotId }: BackupPreview & { path: string }, onRestored?: () => void) {
    await flushWrites();
    await invoke('restore_backup', { path, snapshotId });
    onRestored?.();
    window.location.reload();
  },
};

// The date is local. Waking the PC or opening the app after several days also
// runs a pending copy. Native code serializes the check for all open windows.
export function scheduleDailyBackup(onError: (message: string) => void) {
  let busy = false;
  let active = true;
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      await flushWrites();
      await invoke('run_backup', { today: today(), force: false });
      if (active) onError('');
    } catch (error) {
      if (active) onError(String(error));
    } finally {
      busy = false;
    }
  }
  void tick();
  const timer = window.setInterval(tick, 60_000);
  window.addEventListener('focus', tick);
  return () => {
    active = false;
    window.clearInterval(timer);
    window.removeEventListener('focus', tick);
  };
}
