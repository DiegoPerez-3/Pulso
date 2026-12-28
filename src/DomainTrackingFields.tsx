import { useState } from 'react';
import { useProfile } from './localProfile';
import { Select } from './Select';
import type { DomainTracking } from './finance';

export function DomainTrackingFields({
  tracking,
  onChange,
  disabled,
}: {
  tracking: DomainTracking;
  onChange: (tracking: DomainTracking) => void;
  disabled: boolean;
}) {
  const options = useProfile()?.options;
  const billing = options?.billing;
  const [wasClient] = useState(tracking.clientPays);
  return (
    <div className="account-fields">
      <label className="account-check">
        <input
          type="checkbox"
          checked={tracking.dueDate === null}
          disabled={disabled}
          onChange={(e) => onChange({ ...tracking, dueDate: e.target.checked ? null : '' })}
        />
        Vencimiento desconocido
      </label>
      {tracking.dueDate !== null && (
        <label>
          Vencimiento
          <input
            type="date"
            required
            value={tracking.dueDate}
            disabled={disabled}
            onChange={(e) => onChange({ ...tracking, dueDate: e.target.value })}
          />
        </label>
      )}
      <label>
        Período de renovación (meses)
        <input
          type="number"
          min={1}
          max={1200}
          step={1}
          value={tracking.periodMonths ?? ''}
          placeholder="Opcional"
          disabled={disabled}
          onChange={(e) =>
            onChange({ ...tracking, periodMonths: e.target.value ? e.target.valueAsNumber : null })
          }
        />
      </label>
      {(billing || options?.clients || wasClient) && (
        <Select
          label="Renovación a cargo de"
          value={tracking.clientPays ? 'client' : 'company'}
          options={[
            { value: 'company', label: billing ? 'La empresa' : 'A mi cargo' },
            { value: 'client', label: 'El cliente' },
          ]}
          disabled={disabled}
          onValueChange={(value) => onChange({ ...tracking, clientPays: value === 'client' })}
        />
      )}
      {tracking.clientPays && (
        <p className="account-muted">
          El cliente paga la renovación. Pulso lo muestra en el proyecto y en el registro de dominios.
        </p>
      )}
    </div>
  );
}
