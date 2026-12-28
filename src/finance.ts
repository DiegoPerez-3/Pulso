/** Fechas locales ISO, períodos AAAA-MM e importes enteros en centavos. */
export type CollectionMode = 'recurring' | 'once' | 'paused';

export interface Customer {
  id: string;
  name: string;
}
export type BillingMode = 'monthly' | 'oneoff' | 'none';
export interface BillingService {
  id: string;
  customerId: string;
  projectId: string | null;
  mode: BillingMode;
  amountCents: number | null;
  billingDay: number | null;
  firstPeriod: string | null;
  firstDueDate: string | null;
  nextPeriod: string | null;
  paused: boolean;
  firstPaidOn: string | null;
  paidThrough: string | null;
  nextDueDate: string | null;
}
export interface Application {
  incomeId: string | null;
  expenseId?: string | null;
  amountCents: number;
}
export interface Installment {
  applications: Application[];
  remainingCents: number;
  id: string;
  customerId: string;
  serviceId: string;
  period: string;
  dueDate: string;
  amountCents: number;
  incomeId: string | null;
}
export interface Domain {
  id: string;
  name: string;
  projectName: string;
  projectId: string | null;
  dueDate: string | null;
  periodMonths: number | null;
  clientPays: boolean;
}
export type DomainTracking = Pick<Domain, 'dueDate' | 'periodMonths' | 'clientPays'>;
export interface Subscription {
  id: string;
  name: string;
  currency: 'ARS' | 'USD';
  priceCents: number;
  dueDate: string;
  billingDay: number;
  active: boolean;
}
export type Currency = 'ARS' | 'USD';
export interface FinanceScope {
  spaceId: string;
  currency: Currency;
}
export interface FinanceEntity {
  id: string;
  name: string;
  archived: boolean;
}
export interface Space extends FinanceEntity {
  currency: Currency;
}
export interface Account extends FinanceEntity, FinanceScope {
  kind: 'general' | 'bank' | 'cash' | 'wallet' | 'savings';
  openingOn: string | null;
  openingCents: number | null;
  balanceCents: number | null;
}
export interface Category extends FinanceEntity {
  spaceId: string;
}
export interface Transfer extends FinanceScope {
  id: string;
  accountId: string;
  destinationAccountId: string;
  amountCents: number;
  paidOn: string;
  description: string;
}
export interface Budget extends FinanceScope {
  projectId: string;
  amountCents: number;
}
export interface Obligation extends FinanceScope {
  id: string;
  customerId: string | null;
  projectId: string | null;
  payable: boolean;
  party: string;
  description: string;
  dueDate: string;
  amountCents: number;
  remainingCents: number;
  reimbursementId: string | null;
  applications: Application[];
}
export interface Rule extends FinanceScope {
  effectiveOn: string;
  recovery: 'oldest' | 'newest' | 'none';
  participants: { name: string; points: number }[];
}
export interface Payout extends FinanceScope {
  id: string;
  accountId: string;
  person: string;
  paidOn: string;
  amountCents: number;
}
interface Posting extends FinanceScope {
  obligationId: string | null;
  appliedCents: number | null;
  paymentMethod: string | null;
  accountId: string | null;
  categoryId: string | null;
  projectId: string | null;
}
export interface PersonalPayment extends FinanceScope {
  priceCents: number | null;
  priceCurrency: Currency | null;
  accountId: string | null;
  id: string;
  subscriptionId: string;
  dueDate: string;
  paidOn: string;
  amountCents: number;
}
export interface Income extends Posting {
  activityCents: number | null;
  party: string | null;
  allocations: { person: string; amountCents: number; expenseId: string | null }[];
  ruleOn: string | null;
  reimbursementId: string | null;
  datePrecision: 'effective' | 'accumulated';
  firstReceiptCents?: number | null;
  firstPaidOn: string | null;
  id: string;
  customerId: string | null;
  serviceId: string | null;
  description: string;
  paidOn: string;
  amountCents: number;
  recoveredCents: number;
  firstShareCents: number;
  secondShareCents: number;
  isInitial: boolean;
}
export interface Expense extends Posting {
  advancedBy: string | null;
  provider: string | null;
  id: string;
  description: string;
  paidOn: string;
  amountCents: number;
  recoveredCents: number;
  isInitial: boolean;
  renewalDomainId: string | null;
}
export type Exchange = Omit<Transfer, 'description'> & {
  destinationCurrency: Currency;
  receivedCents: number;
  rateMicros: number;
};
export type Rate = { id: string; spaceId: string; quotedOn: string; rateMicros: number };
export type ImportRow = {
  line: number;
  kind: 'income' | 'expense';
  paidOn: string;
  amountCents: number;
  description: string;
  category?: string;
  paymentMethod?: string;
  provider?: string;
  payer?: string;
  customer?: string;
  projectId?: string;
  expectedIds: string[];
  allowDuplicate: boolean;
};
export interface FinanceData {
  legacyDistribution: boolean;
  legacyParticipants: [string, string] | null;
  debts: Array<FinanceScope & { kind: 'plan' | 'obligation'; id: string; name: string; amountCents: number }>;
  rates: Rate[];
  exchanges: Exchange[];
  plans: import('./planning').Plan[];
  planEntries: import('./planning').PlanEntry[];
  forecasts: import('./planning').Forecast[];
  forecastThrough: string;
  rules: Rule[];
  budgets: Budget[];
  payouts: Payout[];
  obligations: Obligation[];
  asOf: string;
  available: Array<FinanceScope & { balanceCents: number | null; missing: number }>;
  monthly: Array<
    FinanceScope & { month: string; incomeCents: number; expenseCents: number; paymentCents: number }
  >;
  accounts: Account[];
  spaces: Space[];
  categories: Category[];
  transfers: Transfer[];
  canImport: boolean;
  initialImport: {
    importedOn: string;
    expenseCents: number;
    incomeCents: number;
    recoveredCents: number;
    remainingCents: number;
  } | null;
  customers: Customer[];
  services: BillingService[];
  installments: Installment[];
  domains: Domain[];
  subscriptions: Subscription[];
  personalPayments: PersonalPayment[];
  incomes: Income[];
  expenses: Expense[];
}
export type Classification = {
  categoryId: string | null;
  paymentMethod: string | null;
  provider: string | null;
};
type ReviewedMovement = { classification?: Classification } & Pick<Income, 'amountCents' | 'paidOn'> &
  Partial<Pick<Income, 'description' | 'appliedCents'>>;
export type AppliedPart = {
  installmentId?: string;
  obligationId?: string;
  expectedRemainingCents: number;
  amountCents: number;
};
export type FinanceAction =
  | ({ type: 'createRate'; previousId?: string } & Rate)
  | ({ type: 'createExchange' } & Exchange)
  | { type: 'deleteExchange'; exchangeId: string }
  | ({ type: 'importMovements'; id: string; accountId: string; rows: ImportRow[] } & FinanceScope)
  | import('./planning').PlanAction
  | ({ type: 'createObligation' } & Omit<
      Obligation,
      'customerId' | 'applications' | 'remainingCents' | 'reimbursementId'
    >)
  | { type: 'cancelObligation'; obligationId: string }
  | ({
      type: 'settle';
      id: string;
      paidOn: string;
      accountId: string;
      incomeId?: string;
      confirmNew?: boolean;
      amountCents: number;
      parts: {
        installmentId?: string;
        obligationId?: string;
        expectedRemainingCents: number;
        amountCents: number;
      }[];
    } & FinanceScope)
  | ({
      type: 'setBudget';
      projectId: string;
      amountCents: number | null;
      expectedAmountCents: number | null;
    } & FinanceScope)
  | ({ type: 'createRule' } & Rule)
  | ({ type: 'createPayout' } & Payout)
  | { type: 'deletePayout'; payoutId: string }
  | { type: 'createSpace'; id: string; name: string; currency: Currency }
  | ({ type: 'createAccount'; id: string; name: string; kind: Account['kind'] } & FinanceScope)
  | { type: 'createCategory'; id: string; name: string; spaceId: string }
  | {
      type: 'editFinanceEntity';
      entity: 'space' | 'account' | 'category';
      entityId: string;
      name: string;
      archived: boolean;
    }
  | ({
      type: 'setOpening';
      accountId: string;
      openingOn: string;
      openingCents: number;
      previous?: { on: string; cents: number };
    } & FinanceScope)
  | ({ type: 'createTransfer' } & Transfer)
  | { type: 'deleteTransfer'; transferId: string }
  | { type: 'unlinkIncome'; incomeId: string; installmentIds: string[] }
  | { type: 'setBillingDay'; serviceId: string; billingDay: number; fromPeriod: string }
  | {
      type: 'collect';
      expectedAmountCents: number;
      accountId?: string;
      incomeId?: string;
      confirmNew?: boolean;
      installmentId: string;
      additionalInstallmentId?: string;
      paidOn: string;
    }
  | { type: 'setPaused'; serviceId: string; paused: boolean }
  | { type: 'createCustomer'; id: string; name: string }
  | { type: 'updateCustomer'; customerId: string; name: string }
  | { type: 'deleteCustomer'; customerId: string }
  | {
      type: 'createService';
      id: string;
      customerId: string;
      projectId?: string | null;
      mode: BillingMode;
      amountCents?: number;
      billingDay?: number;
      firstPeriod?: string;
      firstDueDate?: string;
    }
  | { type: 'setServiceProject'; serviceId: string; projectId: string | null }
  | {
      type: 'updateService';
      serviceId: string;
      mode: BillingMode;
      amountCents?: number | null;
      billingDay?: number | null;
      fromPeriod?: string | null;
      firstDueDate?: string | null;
    }
  | { type: 'deleteService'; serviceId: string }
  | { type: 'associateService'; serviceId: string; projectId: string }
  | ({ type: 'createDomain'; id: string; name: string; projectId?: string | null } & DomainTracking)
  | ({ type: 'updateDomainTracking'; domainId: string; expectedDueDate?: string } & DomainTracking)
  | ({ type: 'updateDomain'; domainId: string; name: string; projectId: string | null } & DomainTracking)
  | { type: 'deleteDomain'; domainId: string }
  | { type: 'associateDomain'; domainId: string; projectId: string }
  | { type: 'unlinkProjectRelations'; projectId: string }
  | {
      type: 'renew';
      payer?: string;
      domainId: string;
      dueDate: string;
      nextDate: string;
      periodMonths: number;
      paidOn: string;
      amountCents: number;
    }
  | {
      type: 'createSubscription';
      id: string;
      name: string;
      currency: 'ARS' | 'USD';
      priceCents: number;
      dueDate: string;
      billingDay: number;
    }
  | {
      type: 'updateSubscription';
      subscriptionId: string;
      name: string;
      currency: 'ARS' | 'USD';
      priceCents: number;
      dueDate: string;
      billingDay: number;
      active: boolean;
    }
  | { type: 'deleteSubscription'; subscriptionId: string }
  | {
      type: 'paySubscription';
      accountId: string;
      subscriptionId: string;
      dueDate: string;
      paidOn: string;
      amountCents: number;
    }
  | { type: 'stopSubscription'; subscriptionId: string; dueDate: string }
  | {
      type: 'updatePersonalPayment';
      reviewed: ReviewedMovement;
      paymentId: string;
      paidOn: string;
      amountCents: number;
    }
  | { type: 'deletePersonalPayment'; reviewed: ReviewedMovement; paymentId: string }
  | ({
      type: 'createExpense';
      cost?: { projectId: string | null; payer?: string; reimburseBy?: string; dueDate?: string };
      classification?: Classification;
      id: string;
      description: string;
      paidOn: string;
      amountCents: number;
      treatment: 'advance' | 'operating';
      accountId: string | null;
      categoryId: string | null;
    } & FinanceScope)
  | {
      type: 'updateExpense';
      applications?: AppliedPart[];
      assignment?: { previous: string | null; projectId: string | null };
      classification?: Classification;
      reviewed: ReviewedMovement;
      expenseId: string;
      description: string;
      paidOn: string;
      amountCents: number;
    }
  | { type: 'deleteExpense'; reviewed: ReviewedMovement; expenseId: string }
  | {
      type: 'createIncome';
      classification?: Classification;
      spaceId: string;
      currency: Currency;
      accountId: string;
      categoryId: string | null;
      id: string;
      customerId?: string | null;
      newCustomerId?: string | null;
      newCustomerName?: string | null;
      serviceId?: string | null;
      projectId?: string | null;
      description: string;
      paidOn: string;
      amountCents: number;
    }
  | {
      type: 'updateIncome';
      applications?: AppliedPart[];
      assignment?: { previous: string | null; projectId: string | null };
      classification?: Classification;
      reviewed: ReviewedMovement;
      incomeId: string;
      description: string;
      paidOn: string;
      amountCents: number;
    }
  | { type: 'deleteIncome'; reviewed: ReviewedMovement; incomeId: string };
export type ApplyFinance = (action: FinanceAction) => Promise<void>;
export type FinanceTarget =
  | { kind: 'plan'; id: string; dueDate?: string; party?: string; entryId?: string }
  | { kind: 'obligation'; id: string }
  | {
      kind: 'customer';
      id: string;
      serviceId?: string;
      installmentId?: string;
      collection?: { paidOn: string; accountId: string };
    }
  | { kind: 'domain'; id: string }
  | { kind: 'subscription'; id: string; paymentId?: string };
