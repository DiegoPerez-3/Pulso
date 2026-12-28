/** Both identifiers are part of the persisted workspace format. */
export type Theme = 'orbital' | 'mineral';
export const defaultTheme: Theme = 'orbital';
export const isTheme = (value: unknown): value is Theme =>
  value === 'orbital' || value === 'mineral';
