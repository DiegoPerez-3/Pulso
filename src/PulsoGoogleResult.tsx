import { ArrowUpRight } from 'lucide-react';
import { useState } from 'react';
import { agentApi, detailObject, type Detail } from './pulsoAgentApi';

type Fields = Record<string, Detail>;
function text(field: Detail | undefined): string {
  return Array.isArray(field)
    ? field.map(text).filter(Boolean).join(', ')
    : typeof field === 'string'
      ? field
      : '';
}

export function gmailPreview(preview: Fields) {
  const candidates = [preview, detailObject(preview.detail ?? null)];
  return candidates.find(
    (item) =>
      typeof item.cuenta === 'string' && typeof item.cuerpo === 'string' && typeof item.asunto === 'string'
  );
}

export function GmailPreview({ fields }: { fields: Fields }) {
  const rows = [
    ['De', 'cuenta'],
    ['Para', 'para'],
    ['Cc', 'cc'],
    ['Cco', 'cco'],
    ['Asunto', 'asunto'],
  ] as const;
  return (
    <section className="pa-mail-preview" aria-label="Vista previa de Gmail">
      <dl>
        {rows.map(([label, key]) => {
          const value = text(fields[key]);
          return (
            value && (
              <div key={key}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            )
          );
        })}
      </dl>
      <p className="pa-mail-body">{text(fields.cuerpo)}</p>
    </section>
  );
}

export function VerifyGmail({
  owner,
  id,
  onError,
}: {
  owner: string;
  id: number;
  onError: (message: string) => void;
}) {
  const [checking, setChecking] = useState(false);
  return (
    <button
      type="button"
      className="button"
      disabled={checking}
      onClick={async () => {
        setChecking(true);
        try {
          await agentApi('integrationVerifyMail', { owner, id });
        } catch (reason) {
          onError(String(reason));
        } finally {
          setChecking(false);
        }
      }}
    >
      {checking ? 'Comprobando…' : 'Comprobar en Gmail'}
    </button>
  );
}

export function GoogleResultLinks({
  preview,
  owner,
  onError,
}: {
  preview: Fields;
  owner: string;
  onError: (message: string) => void;
}) {
  const links = new Map<string, string>();
  for (const data of [preview, detailObject(preview.receipt ?? null), detailObject(preview.detail ?? null)]) {
    if (Array.isArray(data.links)) {
      for (const raw of data.links) {
        const entry = detailObject(raw);
        if (typeof entry.url === 'string' && typeof entry.label === 'string')
          links.set(entry.url, entry.label);
      }
    }
    if (typeof data.externalUrl === 'string' && !links.has(data.externalUrl))
      links.set(data.externalUrl, 'Abrir en Google');
  }
  if (!links.size) return null;
  return (
    <div className="pa-google-links">
      {[...links].map(([url, label]) => (
        <button
          className="text-link"
          type="button"
          key={url}
          onClick={() =>
            void agentApi('integrationOpen', { owner, url }).catch((reason) => onError(String(reason)))
          }
        >
          {label} <ArrowUpRight size={13} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}
