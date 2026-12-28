import { useCallback, useEffect, useRef, useState } from 'react';
import { readFinance, writeFinance } from './financeStorage';
import { savedMovement } from './financeView';
import type { FinanceAction, FinanceData } from './finance';

export function useFinance(today: string) {
  const [data, setData] = useState<FinanceData | null>(null);
  const [lastMovement, setLastMovement] = useState<{ key: string }>();
  const [reading, setReading] = useState(true);
  const [error, setError] = useState('');
  const generation = useRef(0);
  const inFlight = useRef(false);
  const needsRefresh = useRef(false);
  const currentDay = useRef(today);
  const lastRequest = useRef<{ payload: string; id: string } | null>(null);
  const changes = useRef<BroadcastChannel | null>(null);
  const refresh = useCallback(async () => {
    if (inFlight.current) {
      needsRefresh.current = true;
      return;
    }
    const current = ++generation.current;
    setReading(true);
    try {
      const next = await readFinance(currentDay.current);
      if (generation.current === current) {
        setData(next);
        setError('');
      }
    } catch (err) {
      if (generation.current === current) {
        setError(
          'No se pudieron actualizar las cuentas. ' + (err instanceof Error ? err.message : String(err))
        );
      }
    } finally {
      if (generation.current === current) setReading(false);
    }
  }, []);

  useEffect(() => {
    currentDay.current = today;
    void refresh();
    const channel = new BroadcastChannel('weekora-finance');
    changes.current = channel;
    channel.onmessage = refresh;
    window.addEventListener('focus', refresh);
    return () => {
      generation.current++;
      channel.close();
      changes.current = null;
      window.removeEventListener('focus', refresh);
    };
  }, [refresh, today]);

  async function apply(action: FinanceAction) {
    if (inFlight.current) throw new Error('Hay una operación en curso.');
    inFlight.current = true;
    generation.current++;
    setReading(false);
    const payload = JSON.stringify(action);
    if (lastRequest.current?.payload !== payload) {
      lastRequest.current = { payload, id: crypto.randomUUID() };
    }
    try {
      const next = await writeFinance(today, action, lastRequest.current.id);
      const key = savedMovement(action, next, data);
      setLastMovement(key ? { key } : undefined);
      setData(next);
      setError('');
      lastRequest.current = null;
      changes.current?.postMessage('updated');
    } catch (err) {
      // A competing window may already have confirmed this installment or cycle.
      needsRefresh.current = true;
      throw err instanceof Error ? err : new Error(String(err));
    } finally {
      inFlight.current = false;
      if (needsRefresh.current) {
        needsRefresh.current = false;
        void refresh();
      }
    }
  }
  return { data, error, reading, refresh, apply, lastMovement };
}
