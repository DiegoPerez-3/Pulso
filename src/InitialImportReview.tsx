import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { formatCents } from './financeView';
import { dateLabel, fromISO } from './model';
import type { InitialImportPayload } from './dataSettingsApi';
import { collectionOptions } from './initialWorkbook';
import { Select } from './Select';

export const displayDate = (iso: string) =>
  dateLabel(fromISO(iso), { day: 'numeric', month: 'short', year: 'numeric' });
export function importTotals(data: InitialImportPayload) {
  const expense = data.expenses.reduce((sum, row) => sum + row.amountCents, 0);
  const income = data.incomes.reduce((sum, row) => sum + row.amountCents, 0);
  const recovered = Math.min(expense, income);
  return { expense, income, recovered, remaining: expense - recovered };
}
export function ImportTotals({
  expense,
  income,
  recovered,
  remaining,
}: ReturnType<typeof importTotals>) {
  return (
    <dl className="data-metrics" aria-label="Totales de la carga en pesos">
      {(
        [
          ['Gastos', expense],
          ['Ingresos', income],
          ['Reintegrado', recovered],
          ['Por recuperar', remaining],
        ] as const
      ).map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{formatCents(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

type Props = {
  payload: InitialImportPayload;
  filename: string;
  onChange: (draft: InitialImportPayload) => void;
  onBack: () => void;
  onConfirm: () => void;
};
export function InitialImportReview({
  payload,
  filename,
  onChange,
  onBack,
  onConfirm,
}: Props) {
  const title = useRef<HTMLHeadingElement>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);
  function change(
    index: number,
    updates: Partial<InitialImportPayload['incomes'][number]>
  ) {
    setError('');
    onChange({
      ...payload,
      incomes: payload.incomes.map((item, i) =>
        i === index ? { ...item, ...updates } : item
      ),
    });
  }
  function validate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const invalid = payload.incomes.findIndex(
      (row) =>
        row.collectionMode !== 'once' &&
        (!/^\d{4}-(0[1-9]|1[0-2])$/.test(row.paidThrough) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(row.nextDueDate) ||
          row.nextDueDate.slice(0, 7) <= row.paidThrough)
    );
    if (invalid !== -1) {
      setError(
        `Revisá las fechas de ${payload.incomes[invalid].customerName}. El próximo cobro debe ser posterior al último mes pagado.`
      );
      event.currentTarget
        .querySelector<HTMLInputElement>(`#next-due-${invalid}`)
        ?.focus();
      return;
    }
    onConfirm();
  }
  return (
    <form className="data-review" onSubmit={validate}>
      <button className="data-back" type="button" onClick={onBack}>
        <ArrowLeft size={14} /> Volver a Datos y copias
      </button>
      <h3 ref={title} tabIndex={-1} className="data-step-title">
        Revisar carga inicial
      </h3>
      <p className="data-description">
        <strong>{filename}</strong> · {payload.expenses.length} gastos y {payload.incomes.length}{' '}
        registros de ingresos.
      </p>
      <ImportTotals {...importTotals(payload)} />
      <p className="data-description">
        Los gastos se registran como adelantos en Empresa (ARS) y se reintegran en el orden de la planilla.
        El excedente queda en Empresa sin repartir.
      </p>
      <section aria-label="Gastos de la planilla">
        <table className="data-review-table">
          <caption>Gastos de la planilla</caption>
          <thead>
            <tr>
              <th scope="col">Fecha</th>
              <th scope="col">Concepto</th>
              <th scope="col" className="data-contributor">Aportante</th>
              <th scope="col" className="data-number">
                Importe
              </th>
            </tr>
          </thead>
          <tbody>
            {payload.expenses.map((expense, i) => (
              <tr key={i}>
                <td>{displayDate(expense.paidOn)}</td>
                <td>
                  {expense.description}
                  <small>
                    {[
                      expense.provider,
                      expense.category,
                      expense.paymentMethod,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </td>
                <td>
                  <input
                    required
                    maxLength={100}
                    pattern=".*\S.*"
                    aria-label={`Aportante · ${expense.description}`}
                    value={expense.advancedBy ?? ''}
                    placeholder="Nombre"
                    onChange={(event) => {
                      const advancedBy = event.target.value;
                      onChange({
                        ...payload,
                        expenses: payload.expenses.map((item, index) =>
                          i === index ? { ...item, advancedBy } : item
                        ),
                      });
                    }}
                  />
                </td>
                <td className="data-number">
                  {formatCents(expense.amountCents)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section aria-label="Ingresos y próximos cobros">
        <h3>Ingresos y próximos cobros</h3>
        <p className="data-description">
          Un pago único se contabiliza en su fecha efectiva. Para un acumulado,
          completá el importe del primer cobro si lo conocés. El resto queda sin
          distribuir por mes.
        </p>
        {payload.incomes.map((income, index) => (
          <div
            className="data-review-fields"
            role="group"
            aria-label={income.customerName}
            key={index}
          >
            <div className="data-income-heading">
              <div>
                <strong>
                  {income.customerName} · {formatCents(income.amountCents)}
                </strong>
                {income.description && <small>{income.description}</small>}
                <small>
                  {income.collectionMode === 'once'
                    ? 'Pago efectivo'
                    : 'Primer pago'}{' '}
                  · {displayDate(income.firstPaidOn)}
                </small>
              </div>
              <div className="data-field">
                <span>Modo de cobro</span>
                <Select
                  label={`Modo de cobro · ${income.customerName}`}
                  value={income.collectionMode ?? 'recurring'}
                  options={collectionOptions}
                  onValueChange={(collectionMode) =>
                    change(index, {
                      collectionMode,
                      ...(collectionMode === 'once'
                        ? { firstReceiptCents: undefined }
                        : {}),
                    })
                  }
                />
              </div>
            </div>
            {income.collectionMode !== 'once' && (
              <>
                <div className="data-field">
                  <span>Tipo de ingreso</span>
                  <Select
                    label={`Tipo de ingreso · ${income.customerName}`}
                    value={income.datePrecision ?? 'accumulated'}
                    options={[
                      { value: 'effective', label: 'Pago único' },
                      { value: 'accumulated', label: 'Acumulado' },
                    ]}
                    onValueChange={(value) =>
                      change(index, {
                        datePrecision: value,
                        ...(value === 'effective'
                          ? { firstReceiptCents: undefined }
                          : {}),
                      })
                    }
                  />
                </div>
                <label>
                  Cuota mensual (ARS)
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="0.01"
                    aria-label={`Cuota mensual · ${income.customerName}`}
                    defaultValue={
                      income.monthlyCents ? income.monthlyCents / 100 : ''
                    }
                    onChange={(e) =>
                      change(index, {
                        monthlyCents: Number.isFinite(e.target.valueAsNumber)
                          ? Math.round(e.target.valueAsNumber * 100)
                          : 0,
                      })
                    }
                  />
                </label>
                <label>
                  Pagado hasta
                  <input
                    type="month"
                    required
                    aria-label={`Pagado hasta · ${income.customerName}`}
                    value={income.paidThrough}
                    onChange={(e) =>
                      change(index, { paidThrough: e.target.value })
                    }
                  />
                </label>
                <label>
                  Próximo cobro
                  <input
                    id={`next-due-${index}`}
                    type="date"
                    required
                    aria-label={`Próximo cobro · ${income.customerName}`}
                    value={income.nextDueDate}
                    onChange={(e) =>
                      change(index, { nextDueDate: e.target.value })
                    }
                  />
                </label>
                {income.datePrecision !== 'effective' && (
                  <label>
                    Importe del primer cobro (ARS, opcional)
                    <input
                      type="number"
                      min="0.01"
                      max={income.amountCents / 100}
                      step="0.01"
                      aria-label={`Importe del primer cobro (ARS) · ${income.customerName}`}
                      defaultValue={
                        income.firstReceiptCents === undefined
                          ? ''
                          : income.firstReceiptCents / 100
                      }
                      onChange={(e) =>
                        change(index, {
                          firstReceiptCents: Number.isFinite(
                            e.target.valueAsNumber
                          )
                            ? Math.round(e.target.valueAsNumber * 100)
                            : undefined,
                        })
                      }
                    />
                  </label>
                )}
              </>
            )}
            {income.collectionMode === 'paused' && (
              <small className="data-mode-note">
                El vencimiento queda pendiente en la ficha del cliente. Los
                avisos se retoman cuando reanudes los cobros.
              </small>
            )}
          </div>
        ))}
      </section>
      {error && (
        <p role="alert" className="data-feedback">
          {error}
        </p>
      )}
      <footer className="data-actions data-review-actions">
        <button type="submit" className="button primary">
          Revisar confirmación <ChevronRight size={14} />
        </button>
        <button type="button" className="button subtle" onClick={onBack}>
          Cancelar carga
        </button>
      </footer>
    </form>
  );
}
