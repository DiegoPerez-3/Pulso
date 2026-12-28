import { useState } from 'react';
import type { ApplyFinance, FinanceScope, FinanceData, Exchange, Currency } from './finance';
import { Editor, dateText } from './ProfessionalForms';
import { Select } from './Select';
import { accountOptions, toCents, formatCents } from './financeView';
import { suggestedAccount } from './financeLedger';
export type FXTask =
  | { type: 'rate'; day?: string }
  | { type: 'exchange' }
  | { type: 'review'; row: Exchange };
export function rateText(n: number) {
  const s = String(n).padStart(7, '0');
  return (s.slice(0, -6) + ',' + s.slice(-6)).replace(/0+$/, '').replace(/,$/, '');
}
function parseRate(text: string) {
  if (!/^\d+(?:[,.]\d{1,6})?$/.test(text.trim())) return 0;
  const [whole, dec = ''] = text.trim().split(/[,.]/);
  const n = Number(whole + dec.padEnd(6, '0'));
  return Number.isSafeInteger(n) ? n : 0;
}
function convert(amount: number, currency: Currency, rate: number) {
  if (!rate || !amount) return 0;
  const [factor, denom] = currency === 'USD' ? [BigInt(rate), 1000000n] : [1000000n, BigInt(rate)];
  const result = Number((BigInt(amount) * factor + denom / 2n) / denom);
  return Number.isSafeInteger(result) ? result : 0;
}
export function CurrencyDialog({
  task,
  scope,
  data,
  apply,
  onClose,
}: {
  task: FXTask;
  scope: FinanceScope;
  data: FinanceData;
  apply: ApplyFinance;
  onClose: () => void;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [rates] = useState(() => data.rates.filter((r) => r.spaceId === scope.spaceId));
  const [day, date] = useState((task.type === 'rate' && task.day) || data.asOf);
  const [quote, edit] = useState<string>();
  const [amount, setAmount] = useState('');
  const [accountId, source] = useState(() => suggestedAccount(data, scope));
  const destinationCurrency = scope.currency === 'ARS' ? 'USD' : 'ARS';
  const target: FinanceScope = { ...scope, currency: destinationCurrency };
  const [destinationAccountId, destination] = useState(() => suggestedAccount(data, target));
  const recent = rates.find((r) => r.quotedOn <= day);
  const previous = recent?.quotedOn === day ? recent : undefined;
  const ref = task.type === 'rate' ? previous : recent;
  const text = quote ?? (ref ? rateText(ref.rateMicros) : '');
  const rateMicros = parseRate(text),
    amountCents = toCents(amount) ?? 0;
  const receivedCents = convert(amountCents, scope.currency, rateMicros);
  if (task.type === 'review') {
    const r = task.row,
      name = (id: string) => data.accounts.find((a) => a.id === id)?.name;
    return (
      <Editor
        title="Detalle de la conversión"
        confirm="Anular conversión"
        {...{ apply, onClose }}
        action={() => ({ type: 'deleteExchange', exchangeId: r.id })}
      >
        <p>
          {dateText(r.paidOn)} · 1 USD = {rateText(r.rateMicros)} ARS
        </p>
        <p>
          {name(r.accountId)} · − {formatCents(r.amountCents, r.currency)}
        </p>
        <p>
          {name(r.destinationAccountId)} · + {formatCents(r.receivedCents, r.destinationCurrency)}
        </p>
        <p className="dialog-description">Al anular se revierten los dos importes.</p>
      </Editor>
    );
  }
  const exchange = task.type === 'exchange';
  return (
    <Editor
      title={exchange ? 'Convertir moneda' : 'Cotización de referencia'}
      confirm={exchange ? 'Registrar conversión' : previous ? 'Corregir cotización' : 'Guardar cotización'}
      {...{ apply, onClose }}
      action={() => {
        if (!rateMicros) return 'Ingresá la cotización sin separador de miles y con hasta seis decimales.';
        if (!exchange)
          return {
            type: 'createRate',
            id,
            spaceId: scope.spaceId,
            quotedOn: day,
            rateMicros,
            previousId: previous?.id,
          };
        if (!receivedCents || !accountId || !destinationAccountId)
          return 'Revisá las cuentas y los importes de la conversión.';
        return {
          type: 'createExchange',
          id,
          spaceId: scope.spaceId,
          currency: scope.currency,
          accountId,
          destinationAccountId,
          destinationCurrency,
          amountCents,
          receivedCents,
          rateMicros,
          paidOn: day,
        };
      }}
    >
      {exchange && (
        <>
          <div className="form-columns">
            <label>
              Origen
              <Select
                label="Cuenta de origen"
                value={accountId}
                options={accountOptions(data, scope)}
                onValueChange={source}
              />
            </label>
            <label>
              Destino
              <Select
                label="Cuenta de destino"
                value={destinationAccountId}
                options={accountOptions(data, target)}
                onValueChange={destination}
              />
            </label>
          </div>
          <label>
            Importe de origen · {scope.currency}
            <input inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
        </>
      )}
      <div className="form-columns">
        <label>
          Fecha
          <input
            type="date"
            max={data.asOf}
            required
            value={day}
            onChange={(e) => {
              date(e.target.value);
              edit(undefined);
            }}
          />
        </label>
        <label>
          ARS por 1 USD
          <input
            required
            placeholder="Ej. 1250,50"
            inputMode="decimal"
            value={text}
            onChange={(e) => edit(e.target.value)}
          />
        </label>
      </div>
      {exchange ? (
        <>
          <p aria-live="polite">Recibís {formatCents(receivedCents, destinationCurrency)}</p>
          <p className="dialog-description">
            {ref && quote === undefined ? 'Referencia del ' + dateText(ref.quotedOn) + '. ' : ''}Verificá el
            cambio real. Esta operación modifica ambas cuentas y queda fuera de ingresos y gastos.
          </p>
        </>
      ) : (
        <>
          <p className="dialog-description">
            Informes usa la última cotización disponible a la fecha de cada movimiento.{' '}
            {previous
              ? 'La corrección conserva la versión anterior y las conversiones registradas.'
              : 'Los saldos de las cuentas se mantienen.'}
          </p>
          {!!rates.length && (
            <details className="finance-disclosure">
              <summary>Historial de cotizaciones</summary>
              {rates.map((r) => (
                <button
                  type="button"
                  key={r.id}
                  className="finance-entry"
                  onClick={() => {
                    date(r.quotedOn);
                    edit(undefined);
                  }}
                >
                  {dateText(r.quotedOn)} · {rateText(r.rateMicros)} ARS{' '}
                  {rates.find((a) => a.quotedOn === r.quotedOn) !== r ? '· anterior' : ''}
                </button>
              ))}
            </details>
          )}
        </>
      )}
    </Editor>
  );
}
