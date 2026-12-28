import { useLayoutEffect, useRef } from 'react';
import { useReducedMotionPreference } from './useReducedMotionPreference';
import { Clock3, X, Repeat2 } from 'lucide-react';
import type { Schedule, Repeat } from './model';
import { dateLabel, fromISO } from './model';
import { frequencies, timeLabel, validDate } from './reminderSchedule';
import { Select } from './Select';
import './reminder.css';

type Draft = Schedule & { date: string };
const options = [
  { value: 'none' as const, label: 'No repetir' },
  ...(Object.keys(frequencies) as Repeat[]).map((value) => ({ value, label: frequencies[value] })),
];
const fullDate = (d: string) => dateLabel(fromISO(d), { day: 'numeric', month: 'short', year: 'numeric' });

export function ReminderFields({
  value,
  change,
  autoFocus,
  series,
  occurrence,
}: {
  value: Draft;
  change: (draft: Draft) => void;
  autoFocus?: boolean;
  series?: boolean;
  occurrence?: string;
}) {
  const { date, time, duration, repeat, until, skipped = [] } = value;
  const timed = time !== undefined;
  const reduced = useReducedMotionPreference();
  const container = useRef<HTMLDivElement>(null);
  const height = useRef<number>(0);
  useLayoutEffect(() => {
    const node = container.current!;
    const before = height.current;
    const after = node.offsetHeight;
    height.current = after;
    if (reduced || !before || before === after) return;
    const resize = node.animate(
      [
        { height: before + 'px', overflow: 'clip' },
        { height: after + 'px', overflow: 'clip' },
      ],
      { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)' }
    );
    return () => resize.cancel();
  }, [timed, !!repeat, duration !== undefined, skipped.length, reduced]);
  const update = (delta: Partial<Draft>) => change({ ...value, ...delta });
  const restore = (day: string) => {
    const rest = skipped.filter((d) => d !== day);
    update({ skipped: rest.length ? rest : undefined });
  };
  const day = Number(date.slice(-2));
  const shortMonth =
    validDate(date) &&
    ((repeat === 'monthly' && day > 28) || (repeat === 'yearly' && date.endsWith('-02-29')));
  return (
    <div ref={container} className="reminder-fields">
      {series && (
        <div className="reminder-series">
          <Repeat2 size={15} aria-hidden="true" />
          <div>
            <strong>{occurrence ? 'Aviso del ' + fullDate(occurrence) : 'Aviso recurrente'}</strong>
            <span>Los cambios se aplican a toda la serie.</span>
            {occurrence && repeat && (
              <button
                type="button"
                className="text-link"
                onClick={() =>
                  skipped.includes(occurrence)
                    ? restore(occurrence)
                    : update({ skipped: [...skipped, occurrence].sort() })
                }
              >
                {skipped.includes(occurrence) ? 'Fecha omitida · Deshacer' : 'Omitir solo esta fecha'}
              </button>
            )}
          </div>
        </div>
      )}
      <div className="reminder-grid">
        <label>
          {repeat ? 'Primera fecha' : 'Fecha'}
          <input
            type="date"
            id="reminder-date"
            autoFocus={autoFocus}
            required
            min="0001-01-01"
            max="9999-12-31"
            value={date}
            onChange={(e) => update({ date: e.target.value })}
          />
        </label>
        <div className="reminder-repeat">
          <span>Repetir</span>
          <Select
            label="Repetir"
            value={repeat ?? 'none'}
            options={options}
            onValueChange={(v) =>
              v === 'none'
                ? update({ repeat: undefined, until: undefined, skipped: undefined })
                : update({ repeat: v })
            }
          />
        </div>
      </div>
      {repeat && (
        <div className="reminder-grid reminder-reveal">
          <label>
            Hasta (opcional)
            <input
              type="date"
              min={date || '0001-01-01'}
              max="9999-12-31"
              value={until ?? ''}
              onChange={(e) => update({ until: e.target.value || undefined })}
            />
          </label>
          <small>
            {until && until < date
              ? 'El final debe ser igual o posterior al inicio.'
              : shortMonth
                ? 'Si falta ese día, se usa el último del mes.'
                : until
                  ? 'Se incluye el último día.'
                  : 'Dejalo vacío para repetir sin fecha de fin.'}
          </small>
        </div>
      )}
      {!!repeat && skipped.some((d) => d !== occurrence) && (
        <details className="reminder-omitted">
          <summary>Fechas omitidas</summary>
          {skipped
            .filter((d) => d !== occurrence)
            .map((day) => (
              <button type="button" className="text-link" key={day} onClick={() => restore(day)}>
                Recuperar el {fullDate(day)}
              </button>
            ))}
        </details>
      )}
      {timed ? (
        <div className="reminder-clock reminder-reveal">
          <label>
            Hora
            <input
              type="time"
              value={time}
              autoFocus={!time}
              required
              onChange={(e) => update({ time: e.target.value })}
            />
          </label>
          <label>
            Duración (min)
            <input
              type="number"
              min={1}
              max={1440}
              step={1}
              placeholder="Opcional"
              value={duration ?? ''}
              onChange={(e) => update({ duration: e.target.value ? e.target.valueAsNumber : undefined })}
            />
          </label>
          <button
            type="button"
            className="tiny-button"
            title="Quitar horario"
            aria-label="Quitar horario"
            onClick={() => update({ time: undefined, duration: undefined })}
          >
            <X size={16} />
          </button>
          {time && duration !== undefined && (
            <small>
              {Number.isInteger(duration) && duration >= 1 && duration <= 1440
                ? timeLabel(value) + ' · Hora local'
                : 'Ingresá de 1 a 1440 minutos.'}
            </small>
          )}
        </div>
      ) : (
        <div className="reminder-all-day">
          <button type="button" className="text-link" onClick={() => update({ time: '' })}>
            <Clock3 size={14} /> Añadir hora
          </button>
          <small>Todo el día</small>
        </div>
      )}
    </div>
  );
}
