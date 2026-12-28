import { useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { Dialog, DialogDismiss } from './Dialog';
import { Select } from './Select';
import { SaveProblem } from './SaveDialog';
import { localDate } from './model';
import type {
  Account,
  ApplyFinance,
  Currency,
  FinanceAction,
  FinanceData,
  FinanceEntity,
  FinanceScope,
} from './finance';
import { centsInputValue, formatCents, toCents } from './financeView';

const today = () => localDate(new Date());
const units = [
  { value: 'ARS', label: 'Pesos (ARS)' },
  { value: 'USD', label: 'Dólares (USD)' },
] as const;
export const kinds = [
  { value: 'bank', label: 'Banco' },
  { value: 'cash', label: 'Efectivo' },
  { value: 'wallet', label: 'Billetera' },
  { value: 'savings', label: 'Ahorro' },
] as const;
const names = { space: 'espacio', account: 'cuenta', category: 'categoría' };
type Entity = keyof typeof names;
export type Task =
  | { type: 'manage' }
  | { type: Entity; row?: FinanceEntity; fromManager?: boolean }
  | { type: 'opening'; account: Account; fromManager?: boolean };
type Props = {
  data: FinanceData;
  scope: FinanceScope;
  apply: ApplyFinance;
  onScope: (scope: FinanceScope) => void;
};

export function OpeningNote({ account, day }: { account?: Account; day: string }) {
  if (!account?.openingOn || !day || day > account.openingOn) return null;
  return (
    <p className="dialog-description" role="status">
      El saldo de {account.name} al cierre del {account.openingOn.split('-').reverse().join('/')} ya cubre
      esta fecha. El movimiento se conserva en el historial y no cambia el saldo actual.
    </p>
  );
}

export function AccountDialog({
  data,
  scope,
  apply,
  onScope,
  task,
  choose,
  visibility,
}: Props & {
  task: Task;
  choose: (task?: Task) => void;
  visibility: {
    optionalViews: string[];
    hidden: string[];
    showView: (name: string, visible: boolean) => void;
  };
}) {
  const [id] = useState(() => crypto.randomUUID());
  const row = 'row' in task ? task.row : undefined;
  const [name, setName] = useState(row?.name ?? '');
  const [archived, setArchived] = useState(row && 'archived' in row ? row.archived : false);
  const [currency, setCurrency] = useState(scope.currency);
  const [kind, setKind] = useState<Account['kind']>('bank');
  const opening = task.type === 'opening' ? task.account : undefined;
  const [day, setDay] = useState(() => opening?.openingOn ?? today());
  const [amount, setAmount] = useState(() => {
    const cents = opening?.openingCents;
    return cents == null ? '' : (cents < 0 ? '-' : '') + centsInputValue(Math.abs(cents));
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const space = data.spaces.find((s) => s.id === scope.spaceId)!;
  const accounts = data.accounts.filter((a) => a.spaceId === space.id);
  const manage = () => choose({ type: 'manage' });
  const close = () => choose();

  const title =
    task.type === 'manage'
      ? 'Cuentas y categorías'
      : task.type === 'opening'
        ? 'Saldo inicial · ' + task.account.name
        : (task.row ? 'Editar ' : task.type === 'space' ? 'Nuevo ' : 'Nueva ') + names[task.type];
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || task.type === 'manage') return;
    let action: FinanceAction;
    const clean = name.trim();
    if (task.type === 'opening') {
      const raw = amount.trim();
      const cents = /^-?0(?:[,.]0{1,2})?$/.test(raw) ? 0 : toCents(raw.replace(/^-/, ''));
      if (cents === null) return setError('Ingresá el saldo al cierre, aunque sea cero.');
      action = {
        type: 'setOpening',
        accountId: task.account.id,
        spaceId: space.id,
        currency: task.account.currency,
        openingOn: day,
        openingCents: raw.startsWith('-') ? -cents : cents,
        previous: task.account.openingOn
          ? { on: task.account.openingOn, cents: task.account.openingCents! }
          : undefined,
      };
    } else if (!clean) return setError('Ingresá un nombre.');
    else if (task.row)
      action = { type: 'editFinanceEntity', entity: task.type, entityId: task.row.id, name: clean, archived };
    else if (task.type === 'space') action = { type: 'createSpace', id, name: clean, currency };
    else if (task.type === 'account')
      action = { type: 'createAccount', id, spaceId: space.id, name: clean, currency, kind };
    else action = { type: 'createCategory', id, spaceId: space.id, name: clean };
    setBusy(true);
    try {
      await apply(action);
      if (action.type === 'createSpace') onScope({ spaceId: id, currency });
      else if (action.type === 'createAccount') onScope({ spaceId: space.id, currency });
      close();
    } catch (err) {
      setBusy(false);
      setError(err instanceof Error ? err.message : String(err));
    }
  }
  function group(type: Entity, label: string, items: FinanceEntity[]) {
    return (
      <section className="finance-config" aria-label={label}>
        <div className="finance-heading">
          <h3>{label}</h3>
          <button type="button" className="button subtle" onClick={() => choose({ type, fromManager: true })}>
            <Plus size={14} />
            {type === 'space' ? 'Nuevo ' : 'Nueva '}
            {names[type]}
          </button>
        </div>
        {items.map((item) => {
          const account = type === 'account' ? (item as Account) : undefined;
          const kindName = kinds.find((k) => k.value === account?.kind)?.label;
          const fixed = type === 'account' && ['company:general', 'personal:general'].includes(item.id);
          return (
            <div key={item.id} className="finance-config-row">
              <span>
                {item.name}
                {account
                  ? ' · ' + (kindName && kindName !== item.name ? kindName + ' · ' : '') + account.currency
                  : ''}
                {item.archived ? ' · Archivado' : ''}
                {account && (
                  <small>
                    {account.balanceCents === null
                      ? 'Saldo desconocido'
                      : formatCents(account.balanceCents, account.currency) +
                        ' · desde el cierre del ' +
                        account.openingOn!.split('-').reverse().join('/')}
                  </small>
                )}
              </span>
              {account && !account.archived && (
                <button
                  type="button"
                  className="text-link"
                  onClick={() => choose({ type: 'opening', account, fromManager: true })}
                >
                  {account.openingOn ? 'Revisar saldo' : 'Definir saldo'}
                </button>
              )}
              {!fixed && (
                <button
                  type="button"
                  className="text-link"
                  aria-label={'Editar ' + item.name}
                  onClick={() => choose({ type, row: item, fromManager: true })}
                >
                  Editar
                </button>
              )}
            </div>
          );
        })}
      </section>
    );
  }
  return (
    <Dialog title={title} locked={busy} onClose={close}>
      {task.type === 'manage' ? (
        <div className="create-form">
          {group('account', 'Cuentas de ' + space.name, accounts)}
          {group(
            'category',
            'Categorías de ' + space.name,
            data.categories.filter((c) => c.spaceId === space.id)
          )}
          <section className="finance-config" aria-label="Vistas del espacio">
            <h3>Vistas de {space.name}</h3>
            <p className="dialog-description">
              Ocultar una vista conserva su historial y los vencimientos. Podés volver a mostrarla acá.
            </p>
            {visibility.optionalViews.map((v) => (
              <label key={v} className="account-check finance-config-row">
                <input
                  type="checkbox"
                  checked={!visibility.hidden.includes(v)}
                  onChange={(e) => visibility.showView(v, e.target.checked)}
                />
                Mostrar {v}
              </label>
            ))}
          </section>
          {group('space', 'Espacios', data.spaces)}
        </div>
      ) : (
        <form className="create-form" onSubmit={submit} aria-busy={busy}>
          {!opening && (
            <>
              <label htmlFor="finance-name">Nombre</label>
              <input
                id="finance-name"
                autoFocus
                required
                disabled={busy}
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </>
          )}
          {task.type === 'account' && !row && (
            <>
              <label htmlFor="account-kind">Tipo de cuenta</label>
              <Select
                id="account-kind"
                label="Tipo de cuenta"
                options={kinds}
                value={kind}
                onValueChange={setKind}
                disabled={busy}
              />
            </>
          )}
          {(task.type === 'space' || task.type === 'account') && !row && (
            <>
              <label htmlFor="account-currency">Moneda</label>
              <Select
                id="account-currency"
                label="Moneda"
                options={units}
                value={currency}
                onValueChange={setCurrency}
                disabled={busy}
              />
            </>
          )}
          {row &&
            'archived' in row &&
            !(task.type === 'space' && ['personal', 'company'].includes(row.id)) && (
              <label className="account-check">
                <input
                  type="checkbox"
                  checked={archived}
                  disabled={busy}
                  onChange={(e) => setArchived(e.target.checked)}
                />
                Archivar y conservar el historial
              </label>
            )}
          {opening && (
            <p className="dialog-description">
              Indicá el saldo real al cierre del día elegido. Se sumarán solo los movimientos posteriores.{' '}
              {opening.openingOn
                ? 'Confirmar reemplaza la apertura anterior y recalcula el disponible.'
                : 'Dejá la apertura pendiente si todavía no tenés el dato.'}
            </p>
          )}
          {opening && (
            <div className="form-columns">
              <label>
                Fecha de cierre
                <input
                  required
                  type="date"
                  max={today()}
                  disabled={busy}
                  value={day}
                  onChange={(e) => setDay(e.target.value)}
                />
              </label>
              <label>
                Saldo ({opening?.currency ?? currency})
                <input
                  required
                  inputMode="decimal"
                  placeholder="0,00"
                  disabled={busy}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
            </div>
          )}
          {error && <SaveProblem detail={error} />}
          <footer className="dialog-actions">
            {task.fromManager && (
              <button type="button" className="text-link" disabled={busy} onClick={manage}>
                Volver
              </button>
            )}
            <DialogDismiss disabled={busy} />
            <button type="submit" className="button primary" disabled={busy}>
              {busy ? 'Guardando…' : opening ? 'Confirmar saldo' : 'Guardar'}
            </button>
          </footer>
        </form>
      )}
    </Dialog>
  );
}
