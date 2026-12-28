import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import {
  ArchiveRestore,
  ArrowLeft,
  DatabaseBackup,
  Download,
  FileSpreadsheet,
  FolderOpen,
  Upload,
} from 'lucide-react';
import { Dialog } from './Dialog';
import { desktop } from './storage';
import { collectionOptions, confirmedImport } from './initialWorkbook';
import { formatCents } from './financeView';
import type { FinanceData } from './finance';
import { dataSettingsApi, type BackupStatus, type InitialImportPayload } from './dataSettingsApi';
import { displayDate, importTotals, ImportTotals, InitialImportReview } from './InitialImportReview';
import './data-settings.css';

type Props = {
  data: FinanceData | null;
  onClose: () => void;
  onImported: () => void;
};
export type RestorePreview = NonNullable<Awaited<ReturnType<typeof dataSettingsApi.chooseRestore>>>;
type Step = 'settings' | 'review' | 'confirm-import' | 'confirm-restore';
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function RestoreDetails({
  restore,
  ack,
  busy,
  setAck,
}: {
  restore: RestorePreview;
  ack: boolean;
  busy: boolean;
  setAck: (ack: boolean) => void;
}) {
  return (
    <>
      <p className="data-description">
        Los proyectos, checklists, vencimientos y cuentas locales serán reemplazados por los de la copia
        seleccionada.
      </p>
      <dl className="data-facts">
        <Fact label="Archivo">{restore.path}</Fact>
        <Fact label="Proyectos">{restore.projects}</Fact>
        <Fact label="Checklists">{restore.checklists}</Fact>
        <Fact label="Clientes">{restore.customers}</Fact>
        <Fact label="Gastos">{restore.expenses}</Fact>
        <Fact label="Ingresos">{restore.incomes}</Fact>
      </dl>
      <label className="data-acknowledge">
        <input type="checkbox" checked={ack} disabled={busy} onChange={(e) => setAck(e.target.checked)} />
        Entiendo que se reemplazarán los datos de esta instalación
      </label>
    </>
  );
}

export default function DataSettings({ data, onClose, onImported }: Props) {
  const [step, setStep] = useState<Step>('settings');
  const [draft, setDraft] = useState<InitialImportPayload | null>(null);
  const [filename, setFilename] = useState('');
  const [backup, setBackup] = useState<BackupStatus | null>(null);
  const [backupError, setBackupError] = useState('');
  const [restore, setRestore] = useState<RestorePreview | null>(null);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [importDone, setImportDone] = useState(false);
  const lock = useRef(false);
  const statusRevision = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const stepTitle = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!desktop) return;
    let active = true;
    const refresh = () => {
      if (lock.current) return;
      const ver = ++statusRevision.current;
      void dataSettingsApi
        .status()
        .then((status) => {
          if (active && ver === statusRevision.current) {
            setBackup(status);
            setBackupError('');
          }
        })
        .catch((problem) => {
          if (active && ver === statusRevision.current) setBackupError(errorText(problem));
        });
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
    };
  }, []);

  // A restore or import must finish before the native modal closes.
  useEffect(() => {
    const dialog = content.current?.closest('dialog');
    const guard = (event: Event) => {
      if (lock.current) event.preventDefault();
    };
    dialog?.addEventListener('cancel', guard);
    return () => dialog?.removeEventListener('cancel', guard);
  }, []);
  useLayoutEffect(() => {
    const dialog = content.current?.closest('dialog');
    if (dialog) dialog.scrollTop = 0;
    if (step.startsWith('confirm')) stepTitle.current?.focus({ preventScroll: true });
  }, [step]);

  function go(next: Step) {
    setError('');
    setMessage('');
    setAck(false);
    setStep(next);
  }
  async function run(job: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await job();
    } catch (problem) {
      setError(errorText(problem));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function openFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void run(async () => {
      const imported = await dataSettingsApi.readWorkbook(file);
      setDraft(imported);
      setFilename(file.name);
      go('review');
    });
  }
  const receipt = data?.initialImport;
  const waitingStatus = backupError ? 'No disponible' : 'Consultando…';
  function updateBackup(status: BackupStatus) {
    ++statusRevision.current;
    setBackup(status);
    setBackupError('');
  }
  const allowed = Boolean(data?.canImport && !receipt && !importDone);
  const hasSampleAccounts = !!(
    data &&
    (data.customers.length ||
      data.domains.length ||
      data.subscriptions.length ||
      data.expenses.length ||
      data.incomes.length)
  );

  function commitImport() {
    if (!draft || !ack || !allowed) return;
    void run(async () => {
      await dataSettingsApi.importInitial(confirmedImport(draft));
      setImportDone(true);
      setDraft(null);
      go('settings');
      setMessage('Carga inicial guardada. Los próximos cobros usan las fechas que confirmaste.');
      onImported();
    });
  }
  function chooseRestore() {
    void run(async () => {
      const inspected = await dataSettingsApi.chooseRestore();
      if (inspected) {
        setRestore(inspected);
        go('confirm-restore');
      }
    });
  }
  function commitRestore() {
    if (!restore || !ack) return;
    void run(async () => {
      await dataSettingsApi.restore(restore);
      setRestore(null);
      go('settings');
      setMessage('Copia restaurada.');
    });
  }

  return (
    <Dialog
      title="Datos y copias"
      locked={busy}
      onClose={() => {
        if (!lock.current) onClose();
      }}
    >
      <div ref={content} className="data-settings" data-step={step} aria-busy={busy}>
        {step === 'settings' ? (
          <>
            <p className="data-description">
              <strong>Tu espacio se guarda en este equipo.</strong> Podés crear, buscar y editar tu trabajo
              sin conexión. Las integraciones externas son opcionales.
            </p>
            <section className="data-section" aria-label="Copia de seguridad">
              <div className="data-heading">
                <DatabaseBackup size={19} aria-hidden="true" />
                <h3>Copia de seguridad</h3>
              </div>
              {desktop ? (
                <>
                  <p className="data-description">
                    Con Pulso abierto, se guarda una copia diaria en la carpeta elegida.
                  </p>
                  <dl className="data-facts">
                    <Fact label="Carpeta">{backup ? backup.folder || 'Sin configurar' : waitingStatus}</Fact>
                    {backup?.folder && <Fact label="Archivo">{backup.fileName}</Fact>}
                    <Fact label="Última copia">
                      {backup?.lastBackupDay
                        ? displayDate(backup.lastBackupDay)
                        : backup
                          ? 'Sin copia registrada'
                          : waitingStatus}
                    </Fact>
                  </dl>
                  {backupError && (
                    <p className="data-feedback" role="alert">
                      {backupError}
                    </p>
                  )}
                  <div className="data-actions">
                    <button
                      className="button subtle"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          const chosen = await dataSettingsApi.chooseFolder();
                          if (chosen) {
                            updateBackup(chosen);
                            setMessage('Carpeta de copias actualizada.');
                          }
                        })
                      }
                    >
                      <FolderOpen size={15} />
                      {backup?.folder ? 'Cambiar carpeta' : 'Elegir carpeta'}
                    </button>
                    <button
                      className="button subtle"
                      disabled={busy || !backup?.folder}
                      onClick={() =>
                        void run(async () => {
                          const updated = await dataSettingsApi.backupNow();
                          updateBackup(updated);
                          setMessage(`Copia guardada y verificada: ${updated.fileName}.`);
                        })
                      }
                    >
                      Crear copia ahora
                    </button>
                    <button className="button subtle" disabled={busy} onClick={chooseRestore}>
                      <ArchiveRestore size={15} />
                      Restaurar copia
                    </button>
                  </div>
                </>
              ) : (
                <p className="data-description">Para hacer o restaurar copias, abrí Pulso en Windows.</p>
              )}
            </section>
            <section className="data-section" aria-label="Carga inicial de cuentas">
              <div className="data-heading">
                <FileSpreadsheet size={19} aria-hidden="true" />
                <h3>Carga inicial de cuentas</h3>
              </div>
              <p className="data-description">
                Para sumar ingresos y gastos de un CSV o Excel, usá Finanzas → Movimientos → Importar
                movimientos.
              </p>
              {receipt ? (
                <>
                  <p className="data-description">
                    Historial inicial importado el {displayDate(receipt.importedOn)}.
                  </p>
                  <ImportTotals
                    expense={receipt.expenseCents}
                    income={receipt.incomeCents}
                    recovered={receipt.recoveredCents}
                    remaining={receipt.remainingCents}
                  />
                </>
              ) : importDone ? (
                <p className="data-description">El historial inicial ya se guardó.</p>
              ) : !data ? (
                <p className="data-description">Consultando las cuentas…</p>
              ) : !allowed ? (
                <p className="data-description">
                  Este espacio ya tiene operaciones registradas. La carga inicial está disponible al comenzar
                  con cuentas vacías o con los datos de muestra intactos.
                </p>
              ) : (
                <>
                  <p className="data-description">
                    Los gastos se importan como adelantos. Revisá quién pagó cada uno y elegí cómo cobrarle a
                    cada cliente.
                  </p>
                  <div className="data-actions">
                    <input
                      hidden
                      ref={fileInput}
                      type="file"
                      accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                      aria-label="Elegir archivo Excel"
                      onChange={openFile}
                    />
                    <button
                      className="button primary"
                      disabled={busy}
                      onClick={() => fileInput.current?.click()}
                    >
                      <Upload size={15} />
                      Elegir archivo Excel
                    </button>
                    <a
                      className="button subtle"
                      href="/ejemplo-carga-inicial.xlsx"
                      download="ejemplo-carga-inicial.xlsx"
                    >
                      <Download size={15} />
                      Descargar Excel de ejemplo
                    </a>
                  </div>
                </>
              )}
            </section>
          </>
        ) : step === 'review' && draft ? (
          <InitialImportReview
            payload={draft}
            filename={filename}
            onChange={setDraft}
            onBack={() => go('settings')}
            onConfirm={() => go('confirm-import')}
          />
        ) : step === 'confirm-import' && draft ? (
          <section className="data-confirm" aria-label="Confirmar carga inicial">
            <button type="button" className="data-back" disabled={busy} onClick={() => go('review')}>
              <ArrowLeft size={15} /> Volver a la revisión
            </button>
            <h3 ref={stepTitle} tabIndex={-1} className="data-step-title">
              Confirmar carga inicial
            </h3>
            <p className="data-description">
              Se guardarán los {draft.expenses.length} gastos y los {draft.incomes.length} registros de
              ingresos de <strong>{filename}</strong>. La carga se realiza una única vez en esta instalación.
            </p>
            <ImportTotals {...importTotals(draft)} />
            {draft.expenses.length > 0 && (
              <dl className="data-facts" aria-label="Adelantos confirmados">
                {draft.expenses.map((expense, index) => (
                  <Fact key={index} label={expense.description}>
                    {expense.advancedBy?.trim()} · {formatCents(expense.amountCents)}
                  </Fact>
                ))}
              </dl>
            )}
            <dl className="data-facts" aria-label="Modos de cobro confirmados">
              {draft.incomes.map((income, index) => {
                const mode = income.collectionMode ?? 'recurring';
                const label = collectionOptions.find((option) => option.value === mode)?.label;
                return (
                  <Fact key={index} label={income.customerName}>
                    {label}
                    {mode === 'once'
                      ? ` · ${displayDate(income.firstPaidOn)}`
                      : ` · pagado hasta ${income.paidThrough} · vence el ${displayDate(income.nextDueDate)}`}
                    {mode !== 'once' &&
                      income.datePrecision !== 'effective' &&
                      income.firstReceiptCents !== undefined && (
                        <> · primer cobro de {formatCents(income.firstReceiptCents)}</>
                      )}
                  </Fact>
                );
              })}
            </dl>
            {hasSampleAccounts && (
              <p className="data-description">
                Se reemplazarán las cuentas de muestra, incluidos sus cobros, dominios y suscripciones. Tus
                proyectos y checklists se conservarán.
              </p>
            )}
            {!allowed && (
              <p className="data-feedback" role="alert">
                Las cuentas cambiaron y ya no admiten una carga inicial. Volvé a Datos y copias.
              </p>
            )}
            <label className="data-acknowledge">
              <input
                type="checkbox"
                checked={ack}
                disabled={busy || !allowed}
                onChange={(e) => setAck(e.target.checked)}
              />
              Confirmo los períodos y los totales de la carga inicial
            </label>
            <footer className="dialog-actions">
              <button className="button subtle" disabled={busy} onClick={() => go('review')}>
                Volver
              </button>
              <button className="button primary" disabled={!ack || busy || !allowed} onClick={commitImport}>
                {busy ? 'Guardando…' : 'Confirmar carga inicial'}
              </button>
            </footer>
          </section>
        ) : step === 'confirm-restore' && restore ? (
          <section className="data-confirm" aria-label="Restauración de copia">
            <h3 ref={stepTitle} tabIndex={-1} className="data-step-title">
              Restaurar copia
            </h3>
            <RestoreDetails restore={restore} ack={ack} busy={busy} setAck={setAck} />
            <footer className="dialog-actions">
              <button
                className="button subtle"
                disabled={busy}
                onClick={() => {
                  setRestore(null);
                  go('settings');
                }}
              >
                Cancelar
              </button>
              <button className="button primary" disabled={!ack || busy} onClick={commitRestore}>
                {busy ? 'Restaurando…' : 'Confirmar restauración'}
              </button>
            </footer>
          </section>
        ) : null}
        {error && (
          <p className="data-feedback" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className="data-feedback" role="status">
            {message}
          </p>
        )}
      </div>
    </Dialog>
  );
}
