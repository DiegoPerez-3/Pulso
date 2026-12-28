import { useMemo, useState } from 'react';
import { ChevronDown, FileUp } from 'lucide-react';
import type { FinanceData, ApplyFinance, FinanceScope } from './finance';
import type { Project } from './model';
import { suggestedAccount, type Entry } from './financeLedger';
import { accountOptions, formatCents } from './financeView';
import { readCSV } from './financeStorage';
import { Editor } from './ProfessionalForms';
import { Select } from './Select';
import { PageMotion } from './PageMotion';
import { header, parseRows, review, columns, keys, type Raw, type Mapping } from './movementRows';
type Props = {
  data: FinanceData;
  scope: FinanceScope;
  apply: ApplyFinance;
  projects: Project[];
  entries: Entry[];
  onClose: () => void;
};
type Sheet = { sheet: string; data: unknown[][] };
const PAGE = 20;
export function MovementImport(props: Props) {
  const { scope, apply, onClose } = props;
  const [{ data, entries, projects }] = useState(props);
  const [id] = useState(() => crypto.randomUUID());
  const [file, setFile] = useState<File>();
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [sheet, select] = useState(0);
  const [map, assign] = useState<Mapping>({});
  const [delimiter, sep] = useState(';');
  const [raw, setRaw] = useState<Raw[]>([]);
  const [error, alert] = useState('');
  const [busy, lock] = useState(false);
  const [page, go] = useState(0);
  const [accountId, account] = useState(() => suggestedAccount(data, scope));
  const source = sheets[sheet]?.data;
  const rows = useMemo(
    () => review(raw, entries, projects, scope, data.asOf),
    [raw, entries, projects, scope, data.asOf]
  );
  const chosen = rows.filter((r) => r.include).map((r) => r.row);
  const clients = new Map<string, number>();
  for (const { row } of rows)
    if (row.customer) {
      const key = row.customer.toLowerCase();
      clients.set(key, (clients.get(key) ?? 0) + 1);
    }
  const sum = (income: boolean) =>
    formatCents(
      chosen.reduce((n, r) => n + ((r.kind === 'income') === income ? r.amountCents : 0), 0),
      scope.currency
    );
  function useSheet(list: Sheet[], i: number) {
    const records = list[i]?.data ?? [];
    select(i);
    alert('');
    assign({});
    if (records.length < 2 || records.length > 2001 || records.some((r) => r.length > 128))
      return alert('Elegí una hoja con encabezados, de 1 a 2.000 filas y hasta 128 columnas.');
    assign(header(records[0]));
  }
  async function load(next: File, d?: string) {
    lock(true);
    alert('');
    setFile(next);
    setSheets([]);
    setRaw([]);
    try {
      if (next.size > 5 * 1024 * 1024) throw Error('El archivo supera los 5 MB.');
      let list: Sheet[];
      if (/\.xlsx$/i.test(next.name)) {
        const { default: read } = await import('read-excel-file/browser');
        list = await read(next);
      } else if (/\.csv$/i.test(next.name)) {
        const text = await next.text();
        const first = text.split(/\r?\n/, 1)[0];
        const delimiter =
          d ?? [';', ',', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
        sep(delimiter);
        list = [{ sheet: next.name, data: await readCSV(data.asOf, text, delimiter) }];
      } else throw Error('Elegí un CSV en UTF-8 o Excel (.xlsx).');
      setSheets(list);
      useSheet(list, 0);
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    } finally {
      lock(false);
    }
  }
  function inspect() {
    if (!source || !source.length || source.length > 2001 || source.some((r) => r.length > 128))
      return alert('Revisá la hoja de origen.');
    const used = Object.values(map).filter((v) => v !== undefined);
    if (new Set(used).size !== used.length) return alert('Cada columna se puede usar una sola vez.');
    if (map.paidOn === undefined || map.amount === undefined || map.description === undefined)
      return alert('Asigná fecha, descripción e importe.');
    const next = parseRows(source, map);
    if (!next.length) return alert('El archivo no tiene movimientos.');
    go(0);
    setRaw(next);
    alert('');
  }
  function patch(line: number, values: Partial<Raw>) {
    setRaw(raw.map((r) => (r.line === line ? { ...r, include: undefined, ...values } : r)));
  }
  const categories = data.categories.filter((c) => c.spaceId === scope.spaceId && !c.archived);
  const list = { customer: data.customers, category: categories, project: projects };
  return (
    <Editor
      title="Importar movimientos"
      {...{ apply, onClose }}
      confirm={chosen.length ? 'Importar selección' : undefined}
      action={() =>
        chosen.length
          ? { type: 'importMovements', ...scope, id, accountId, rows: chosen }
          : 'Seleccioná movimientos.'
      }
    >
      <div className="load-review">
        <p className="dialog-description">
          {data.spaces.find((s) => s.id === scope.spaceId)?.name} · {scope.currency}. Solo ingresos y gastos
          efectivos. Los adelantos quedan a nombre del aportante y no debitan la cuenta. La carga inicial se
          realiza desde Configuración.
        </p>
        <label>
          Cuenta para los movimientos
          <Select
            label="Cuenta para los movimientos"
            value={accountId}
            options={accountOptions(data, scope)}
            onValueChange={account}
          />
        </label>
        {!rows.length ? (
          <>
            <label>
              <span>
                <FileUp size={14} /> CSV o Excel
              </span>
              <input
                aria-label="Archivo de movimientos"
                type="file"
                disabled={busy}
                accept=".csv,.xlsx"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void load(f);
                  e.target.value = '';
                }}
              />
            </label>
            {file && /\.csv$/i.test(file.name) && (
              <Select
                label="Separador"
                value={delimiter}
                disabled={busy}
                options={[
                  { value: ';', label: 'Punto y coma' },
                  { value: ',', label: 'Coma' },
                  { value: '\t', label: 'Tabulación' },
                ]}
                onValueChange={(v) => void load(file, v)}
              />
            )}
            {sheets.length > 1 && (
              <Select
                label="Hoja"
                value={String(sheet)}
                options={sheets.map((s, i) => ({ value: String(i), label: s.sheet }))}
                onValueChange={(i) => useSheet(sheets, +i)}
              />
            )}
            {busy ? (
              <p role="status">Leyendo archivo…</p>
            ) : (
              source?.length > 0 && (
                <>
                  <p className="dialog-description">
                    {file?.name} · {source.length - 1} filas. La primera fila contiene los títulos. Sin
                    columna Tipo, los negativos son gastos y los positivos son ingresos.
                  </p>
                  <div className="load-columns">
                    {keys.map((k) => (
                      <label key={k}>
                        {columns[k]}
                        <Select
                          label={'Columna de ' + columns[k]}
                          value={String(map[k] ?? -1)}
                          options={[
                            { value: '-1', label: k === 'kind' ? 'Por signo' : 'Sin asignar' },
                            ...source[0].map((v, i) => ({
                              value: String(i),
                              label: i + 1 + ' · ' + String(v ?? ''),
                            })),
                          ]}
                          onValueChange={(i) => assign({ ...map, [k]: +i < 0 ? undefined : +i })}
                        />
                      </label>
                    ))}
                  </div>
                  <button type="button" className="button subtle" onClick={inspect}>
                    Revisar filas
                  </button>
                </>
              )
            )}
          </>
        ) : (
          <PageMotion stage="content">
            <div className="finance-heading">
              <strong>
                {chosen.length} de {raw.length} filas
              </strong>
              <button type="button" className="text-link" onClick={() => setRaw([])}>
                Volver a columnas
              </button>
            </div>
            <p className="dialog-description">
              Ingresos {sum(true)} · Gastos {sum(false)}
            </p>
            <p className="dialog-description">
              Los nombres iguales comparten ficha. Se crearán las categorías y los clientes nuevos. Revisá
              coincidencias de fecha, tipo e importe antes de incluirlas.
            </p>
            {Object.entries(list).map(([key, items]) => (
              <datalist key={key} id={'load-' + key}>
                {items.map((i) => (
                  <option key={i.id} value={i.name} />
                ))}
              </datalist>
            ))}
            {rows.slice(page * PAGE, (page + 1) * PAGE).map(({ raw: r, row, include, error, matches }) => (
              <div className="load-item" key={r.line}>
                <input
                  type="checkbox"
                  disabled={!!error}
                  aria-label={'Incluir fila ' + r.line}
                  checked={include}
                  onChange={(e) => patch(r.line, { include: e.target.checked })}
                />
                <details className="finance-history">
                  <summary>
                    <ChevronDown size={14} />
                    {r.line} · {r.description || 'Sin descripción'} · {r.kind} ·{' '}
                    {r.currency && r.currency.toUpperCase() !== scope.currency
                      ? r.currency + ' ' + r.amount
                      : formatCents(row.amountCents, scope.currency)}
                    <small>
                      {r.paidOn} · {r.category || 'Sin categoría'}{' '}
                      {row.category &&
                      !categories.some((c) => c.name.toLowerCase() === row.category!.toLowerCase())
                        ? '· nueva'
                        : ''}{' '}
                      {row.customer
                        ? ' · ' +
                          row.customer +
                          (data.customers.some((c) => c.name.toLowerCase() === row.customer!.toLowerCase())
                            ? ' · existente'
                            : ' · nuevo') +
                          ((clients.get(row.customer.toLowerCase()) ?? 0) > 1 ? ' · cliente repetido' : '')
                        : ''}{' '}
                      {row.payer ? ' · Adelanto de ' + row.payer : ''}
                      {row.paymentMethod ? ' · ' + row.paymentMethod : ''}
                    </small>
                    {error ? (
                      <small role="alert">{error}</small>
                    ) : (
                      !!matches.length && (
                        <small>
                          Posible duplicado · {matches.join(', ')} ·{' '}
                          {include ? 'inclusión confirmada' : 'excluido'}
                        </small>
                      )
                    )}
                  </summary>
                  <div className="load-columns">
                    {keys.map((k) => (
                      <label key={k}>
                        {columns[k]}
                        <input
                          list={k in list ? 'load-' + k : undefined}
                          value={r[k]}
                          onChange={(e) => patch(r.line, { [k]: e.target.value })}
                        />
                      </label>
                    ))}
                  </div>
                </details>
              </div>
            ))}
            {rows.length > PAGE && (
              <div className="finance-heading">
                <button type="button" className="text-link" disabled={!page} onClick={() => go(page - 1)}>
                  Anterior
                </button>
                {page + 1} de {Math.ceil(rows.length / PAGE)}
                <button
                  type="button"
                  className="text-link"
                  disabled={(page + 1) * PAGE >= rows.length}
                  onClick={() => go(page + 1)}
                >
                  Siguiente
                </button>
              </div>
            )}
          </PageMotion>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </Editor>
  );
}
