import { useId, useMemo } from 'react';
import type { FinanceData, FinanceScope } from './finance';
import { inheritedParticipants } from './professional';

type Props = {
  data: FinanceData;
  scope: FinanceScope;
  value: string;
  onChange: (value: string) => void;
};

export function ContributorField({ data, scope, value, onChange }: Props) {
  const id = useId();
  const { spaceId, currency } = scope;
  const names = useMemo(() => {
    const same = (item: FinanceScope) => item.spaceId === spaceId && item.currency === currency;
    const rule = data.rules.filter((r) => same(r) && r.effectiveOn <= data.asOf).at(-1);
    const people = rule?.participants ?? inheritedParticipants(data, { spaceId, currency });
    const known = new Set(people.map((person) => person.name));
    for (const expense of data.expenses) {
      if (expense.advancedBy && same(expense)) known.add(expense.advancedBy);
    }
    return [...known];
  }, [data, spaceId, currency]);
  return (
    <label>
      Aportante
      <input
        required
        placeholder="Nombre"
        value={value}
        maxLength={100}
        onChange={(e) => onChange(e.target.value)}
        list={names.length ? id : undefined}
      />
      {!!names.length && (
        <datalist id={id}>
          {names.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      )}
    </label>
  );
}
