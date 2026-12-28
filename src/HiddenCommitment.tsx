import { Dialog } from './Dialog';
import { useSettings } from './SettingsHost';
import type { ProfileOptions } from './localProfile';
import { dateLabel, fromISO, type DueEvent } from './model';
import { formatCents } from './financeView';

export function hiddenTool(event: DueEvent, options?: ProfileOptions) {
  if (event.kind === 'Dominio') return options?.domains ? undefined : 'Dominios';
  if (event.kind === 'Aviso' || event.kind === 'Entrega') return;
  if (event.serviceId) return options?.billing ? undefined : 'Cobros y servicios';
  return options?.finance ? undefined : 'Finanzas';
}

export function HiddenCommitment({
  event,
  tool,
  onClose,
}: {
  event: DueEvent;
  tool: string;
  onClose: () => void;
}) {
  const { openSettings } = useSettings();
  return (
    <Dialog title={event.name} onClose={onClose}>
      <div className="ph-origin">
        <strong>
          {event.kind} · {dateLabel(fromISO(event.date), { day: 'numeric', month: 'long', year: 'numeric' })}
        </strong>
        {event.detail && <span>{event.detail}</span>}
        {event.amount != null && (
          <strong>{formatCents(event.amountCents ?? Math.round(event.amount * 100), event.currency)}</strong>
        )}
        <p>
          Para ver el historial o hacer cambios, activá <b>{tool}</b> en Personalización. Al guardar, se
          abrirá esta misma ficha.
        </p>
      </div>
      <footer className="dialog-actions">
        <button type="button" className="button subtle" onClick={onClose}>
          Cerrar
        </button>
        <button type="button" className="button primary" onClick={() => openSettings({ section: 'profile' })}>
          Personalización
        </button>
      </footer>
    </Dialog>
  );
}
