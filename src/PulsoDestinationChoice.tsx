import { useState } from 'react';
import { agentApi, type DestinationChoice } from './pulsoAgentApi';

export function PulsoDestinationChoice({
  choice,
  onError,
}: {
  choice: DestinationChoice;
  onError: (error: string) => void;
}) {
  const [sending, setSending] = useState(false);
  async function select(id: string | null) {
    setSending(true);
    try {
      await agentApi('chooseDestination', { token: choice.token, id });
    } catch (error) {
      onError(String(error));
      setSending(false);
    }
  }
  return (
    <fieldset className="pa-destination-choice" disabled={sending}>
      <legend>{choice.title}</legend>
      <div className="pa-destination-options">
        {choice.options.map((option) => (
          <button type="button" className="button" key={option.id} onClick={() => void select(option.id)}>
            {option.label}
          </button>
        ))}
      </div>
      <button type="button" className="text-link" onClick={() => void select(null)}>
        Descartar pedido
      </button>
    </fieldset>
  );
}
