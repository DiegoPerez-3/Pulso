import { invoke, isTauri } from '@tauri-apps/api/core';
import type { FinanceAction, FinanceData } from './finance';
import type { InitialImportPayload } from './initialWorkbook';
import { seed } from './model';

const profileKey = 'weekora.finance.demo-profile.v1';
let pendingWrite: Promise<FinanceData> | undefined;

async function request(
  today: string,
  action?: FinanceAction,
  requestId?: string,
  initialImport?: InitialImportPayload
): Promise<FinanceData> {
  if (isTauri()) {
    if (initialImport) return invoke('import_finance', { today, payload: initialImport });
    return action ? invoke('apply_finance', { today, action, requestId }) : invoke('get_finance', { today });
  }
  return preview<FinanceData>({
    today,
    action,
    requestId,
    initialImport,
    workspace: action
      ? (JSON.parse(localStorage.getItem('personal-workspace.preview.v1') ?? 'null') ?? seed)
      : undefined,
  });
}
async function preview<T>(body: object): Promise<T> {
  let profile = localStorage.getItem(profileKey);
  if (!profile) {
    profile = crypto.randomUUID();
    localStorage.setItem(profileKey, profile);
  }
  const response = await fetch('/__weekora/finance', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      profile,
      startEmpty: localStorage.getItem('pulso.fresh-demo.v1') === profile,
      ...body,
    }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? 'No se pudo abrir la demo local.');
  return result;
}

export function readReport(today: string, query: import('./reports').ReportQuery) {
  type Result = import('./reports').Report;
  return isTauri()
    ? invoke<Result>('finance_report', { today, query })
    : preview<Result>({ today, analysis: query });
}
export function readCSV(today: string, text: string, delimiter: string) {
  return isTauri()
    ? invoke<string[][]>('parse_finance_csv', { text, delimiter })
    : preview<string[][]>({ today, csv: [text, delimiter] });
}
export async function exportFinance(
  today: string,
  name: string,
  payload: { format: 'csv' | 'xlsx'; headers: string[]; rows: (string | number | null)[][] }
) {
  if (isTauri()) return invoke<boolean>('export_finance', { payload });
  const { base64 } = await preview<{ base64: string }>({ today, export: payload });
  const bytes = Uint8Array.from(atob(base64), (s) => s.charCodeAt(0));
  const url = URL.createObjectURL(
    new Blob([bytes], {
      type:
        payload.format === 'csv'
          ? 'text/csv'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = name + '.' + payload.format;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return true;
}

export function readFinance(today: string) {
  return request(today);
}

export function writeFinance(today: string, action: FinanceAction, requestId: string) {
  if (pendingWrite) return Promise.reject(new Error('Hay una operación en curso.'));
  pendingWrite = request(today, action, requestId).finally(() => {
    pendingWrite = undefined;
  });
  return pendingWrite;
}

export function waitForFinanceWrite() {
  return pendingWrite;
}

export function importFinance(today: string, payload: InitialImportPayload) {
  if (pendingWrite) return Promise.reject(new Error('Hay una operación en curso.'));
  pendingWrite = request(today, undefined, undefined, payload).finally(() => {
    pendingWrite = undefined;
  });
  return pendingWrite;
}
