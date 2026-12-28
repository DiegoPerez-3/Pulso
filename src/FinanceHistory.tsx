import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

export function FinanceHistory({
  title,
  period,
  children,
}: {
  title: string;
  period?: string;
  children: ReactNode;
}) {
  return (
    <details className="finance-history" open>
      <summary>
        {period ? <h2>{title}</h2> : <h3>{title}</h3>}
        <ChevronDown size={15} aria-hidden="true" />
        {period && <span className="finance-context">{period}</span>}
      </summary>
      {children}
    </details>
  );
}
