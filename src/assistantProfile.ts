import type { ProfileOptions } from './localProfile';
import type { TurnContext } from './pulsoAgentApi';
import type { FinanceData } from './finance';

const financeDestinations = new Set([
  'finance',
  'income',
  'expense',
  'transfer',
  'account',
  'payout',
  'plan',
  'obligation',
  'personalPayment',
  'subscription',
]);

export function hiddenDestination(kind: string, options?: ProfileOptions) {
  if (kind === 'domain') return options?.domains ? undefined : 'Dominios';
  if (kind === 'customer') return options?.clients ? undefined : 'Clientes';
  if (kind === 'service' || kind === 'installment')
    return options?.billing ? undefined : 'Cobros y servicios';
  if (financeDestinations.has(kind) && !options?.finance) return 'Finanzas';
}

export function hiddenScreen(view: TurnContext | undefined | null, options?: ProfileOptions) {
  if (view?.page === 'Finanzas') return hiddenDestination('finance', options);
  if (view?.page === 'Vencimientos') {
    if (view.section === 'Clientes') return hiddenDestination('customer', options);
    if (view.section === 'Dominios') return hiddenDestination('domain', options);
    if (view.section === 'Suscripciones personales') return hiddenDestination('subscription', options);
  }
  if (view?.page === 'Proyecto' && view.spaceId) return hiddenDestination('service', options);
}

export function financeReferences(finance?: FinanceData | null) {
  return (
    finance?.spaces
      .filter((s) => !s.archived)
      .flatMap((s) =>
        [...new Set(finance.accounts.filter((a) => a.spaceId === s.id).map((a) => a.currency))].map(
          (currency) => ({
            spaceId: s.id,
            currency,
            section: s.name + (currency === s.currency ? '' : ' · ' + currency),
          })
        )
      ) ?? []
  );
}
