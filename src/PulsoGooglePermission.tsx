import { useRef, useState } from 'react';
import { PulsoReply } from './PulsoReply';
import { agentApi, type GooglePermission } from './pulsoAgentApi';

const services: Record<string, string> = {
  gmail: 'Gmail',
  drive: 'Google Drive',
  calendar: 'Google Calendar',
};
const operations: Record<string, string> = {
  search_threads: 'Buscar correos',
  get_thread: 'Leer conversación',
  create_draft: 'Crear borrador',
  send_message: 'Enviar correo',
  list_drafts: 'Consultar borradores',
  search_files: 'Buscar archivos',
  read_file_content: 'Leer archivo',
  get_file_metadata: 'Consultar archivo',
  list_events: 'Consultar eventos',
  list_calendars: 'Consultar calendarios',
};

export function PulsoGooglePermission({ permission }: { permission: GooglePermission }) {
  const { token, request } = permission;
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function answer(allow: boolean) {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      await agentApi('googlePermission', { token, allow });
    } catch (e) {
      setError(String(e));
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <fieldset className="pa-permission" data-feedback-entry="-1" tabIndex={-1} disabled={busy}>
      <legend>{services[request.service] ?? 'Google'} pide permiso</legend>
      <p role="status">
        {operations[request.tool] ?? 'Revisar operación'} · {request.email}
      </p>
      <div className="pa-permission-message">
        <PulsoReply text={request.message} />
      </div>
      <div className="pa-buttons">
        <button type="button" className="button primary" onClick={() => void answer(true)}>
          Permitir una vez
        </button>
        <button type="button" className="button" onClick={() => void answer(false)}>
          Descartar
        </button>
      </div>
      {error && (
        <p className="pa-error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}
