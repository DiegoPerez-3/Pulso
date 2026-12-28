import { useEffect, useRef, useState } from 'react';
import { agentApi } from './pulsoAgentApi';

type Attempt = { id: string; cancel?: Promise<boolean> };
function stop(attempt: Attempt) {
  return (attempt.cancel ??= agentApi<boolean>('cancelAuthorization', { attempt: attempt.id }));
}
export function useAuthorization(owner?: string) {
  const current = useRef<Attempt | undefined>(undefined);
  const [active, setActive] = useState(false);
  const [stopping, setStopping] = useState(false);
  useEffect(
    () => () => {
      if (current.current) void stop(current.current).catch(() => {});
    },
    []
  );
  async function authorize(action: 'login' | 'switch' | 'integrationConnect', args: object = {}) {
    if (!owner || current.current) throw Error('Revisá la cuenta activa antes de continuar.');
    const request: Attempt = { id: crypto.randomUUID() };
    current.current = request;
    setActive(true);
    try {
      await agentApi(action, { ...args, owner, attempt: request.id });
    } catch (reason) {
      if (request.cancel && (await request.cancel.catch(() => false)))
        throw new DOMException('Autorización cancelada.', 'AbortError');
      throw reason;
    } finally {
      current.current = undefined;
      setActive(false);
      setStopping(false);
    }
  }
  async function cancel() {
    const request = current.current;
    if (!request || stopping) return;
    setStopping(true);
    try {
      if (!(await stop(request)))
        throw Error('No se pudo cancelar este intento. Comprobá el estado de la conexión.');
    } catch (e) {
      if (request === current.current) {
        request.cancel = undefined;
        setStopping(false);
        throw e;
      }
    }
  }
  return { active, stopping, authorize, cancel };
}
