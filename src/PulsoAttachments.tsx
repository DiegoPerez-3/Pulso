import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { Check, CircleAlert, Download, FileText, Paperclip, X } from 'lucide-react';
import { Dialog } from './Dialog';
import { usePulsoDraft } from './PulseSessionProvider';
import {
  agentApi,
  detailObject,
  emptyReferences,
  referencesOf,
  webDemo,
  type Detail,
  type Upload,
  type Entry,
  type TurnContext,
} from './pulsoAgentApi';
import './pulso-attachments.css';

const extensions = '.png,.jpg,.jpeg,.webp,.txt,.md,.markdown,.csv,.docx,.xlsx,.pdf';
const maxSize = 16 * 1024 * 1024;
const maxFiles = 4;
const limitMessage = 'Podés adjuntar hasta cuatro archivos por mensaje.';
export type DraftFile = Upload & { owner: string; id: string; size: number; image?: string };
type StoredFile = { id: string; name: string; size: number; thumbnail?: string };
type OpenFile = { image?: string; text?: string };

function readFile(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('No se pudo leer ' + file.name));
    reader.readAsDataURL(file);
  });
}

export function imagePreview({ name, base64 }: Upload) {
  const ext = name.split('.').pop()?.toLowerCase();
  return ext && ['png', 'jpg', 'jpeg', 'webp'].includes(ext)
    ? 'data:image/' + (ext === 'jpg' ? 'jpeg' : ext) + ';base64,' + base64
    : undefined;
}

export function useAttachmentDraft(owner?: string, isolated = false, sending = false) {
  const {
    owner: draftOwner,
    setOwner,
    draft,
    setDraft,
    files: staged,
    setFiles,
    context,
    setContext,
    draftScreen,
    setDraftScreen,
    edit,
    setEdit,
    references,
    setReferences,
  } = usePulsoDraft(isolated);
  const files = staged.filter((file) => file.owner === owner);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<DraftFile>();
  const picker = useRef<HTMLInputElement>(null);
  const activeOwner = useRef(owner);
  const loading = useRef(false);
  activeOwner.current = owner;
  useEffect(() => {
    if (!owner || owner === draftOwner) return;
    setOwner(owner);
    setContext(undefined);
    setDraftScreen(undefined);
    setEdit(undefined);
    setReferences(emptyReferences);
    setDraft('');
    setFiles([]);
    setError('');
    setExpanded(undefined);
  }, [owner, draftOwner, setOwner, setDraft, setFiles, setContext, setDraftScreen, setEdit, setReferences]);

  function beginEdit(entry: Entry, original: TurnContext | null, warning: string) {
    if (!owner || draftOwner !== owner || loading.current || edit) return;
    setEdit({ id: entry.id, draft, files, context, warning, references });
    setReferences(referencesOf(entry));
    setDraft(entry.text);
    setContext(original);
    setError('');
    setFiles([]);
    const saved = savedFiles(entry.preview);
    if (!saved.length) return;
    loading.current = true;
    setReading(true);
    void Promise.allSettled(
      saved.map(async (file): Promise<DraftFile> => {
        const upload = await agentApi<Upload>('attachmentDraft', { owner, id: file.id });
        if (!upload?.base64) throw Error(file.name);
        return { ...upload, id: crypto.randomUUID(), size: file.size, owner, image: imagePreview(upload) };
      })
    )
      .then((results) => {
        if (activeOwner.current !== owner) return;
        setFiles(results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])));
        const missing = saved.filter((_, i) => results[i].status === 'rejected');
        if (missing.length)
          setError(
            'No se recuperaron estos adjuntos. Volvé a agregarlos si los necesitás: ' +
              missing.map((f) => f.name).join(', ')
          );
      })
      .finally(() => {
        loading.current = false;
        setReading(false);
      });
  }

  function finishEdit() {
    if (!edit || activeOwner.current !== owner || loading.current) return;
    setDraft(edit.draft);
    setReferences(edit.references);
    setContext(edit.context);
    setFiles(edit.files);
    setEdit(undefined);
    setError('');
    setExpanded(undefined);
  }

  async function add(incoming: File[]) {
    if (!incoming.length || loading.current || !owner || sending) return;
    loading.current = true;
    setReading(true);
    setError('');
    try {
      if (files.length + incoming.length > maxFiles) throw Error(limitMessage);
      const total = [...files, ...incoming].reduce((sum, f) => sum + f.size, 0);
      if (total > 24 * 1024 * 1024) throw Error('Los adjuntos superan 24 MB en total.');
      const added: DraftFile[] = [];
      for (const f of incoming) {
        const ext = '.' + f.name.split('.').pop()?.toLowerCase();
        if (!extensions.split(',').includes(ext))
          throw Error('El formato de «' + f.name + '» no está disponible.');
        if (!f.size || f.size > maxSize)
          throw Error('«' + f.name + '» debe tener contenido y pesar hasta 16 MB.');
        const base64 = await readFile(f);
        added.push({
          owner,
          id: crypto.randomUUID(),
          name: f.name,
          size: f.size,
          base64,
          image: imagePreview({ name: f.name, base64 }),
        });
      }
      if (activeOwner.current === owner) setFiles((previous) => [...previous, ...added]);
    } catch (e) {
      if (activeOwner.current === owner) setError(e instanceof Error ? e.message : String(e));
    } finally {
      loading.current = false;
      setReading(false);
    }
  }
  function onPaste(event: ClipboardEvent) {
    const pasted = event.clipboardData.files.length
      ? Array.from(event.clipboardData.files)
      : Array.from(event.clipboardData.items).flatMap((item) =>
          item.kind === 'file' ? (item.getAsFile() ?? []) : []
        );
    if (pasted.length) {
      event.preventDefault();
      const clipboardFormats: Record<string, string> = {
        'image/png': 'png',
        'image/jpeg': 'jpg',
        'image/webp': 'webp',
      };
      void add(
        pasted.map((f) =>
          !f.name.includes('.') && clipboardFormats[f.type]
            ? new File([f], 'Captura.' + clipboardFormats[f.type], { type: f.type })
            : f
        )
      );
    }
  }
  function clear(ids: string[]) {
    setFiles((previous) => previous.filter((file) => !ids.includes(file.id)));
    setError('');
  }
  const pick = (
    <>
      <input
        hidden
        ref={picker}
        type="file"
        accept={extensions}
        multiple
        aria-label="Archivos para el mensaje"
        onChange={(e) => {
          void add(Array.from(e.currentTarget.files ?? []));
          e.currentTarget.value = '';
        }}
      />
      <button
        type="button"
        className="icon-button"
        aria-label="Adjuntar archivos"
        title="Adjuntar archivos"
        disabled={reading || !owner || sending}
        onClick={() => picker.current?.click()}
      >
        <Paperclip size={17} />
      </button>
    </>
  );
  const tray = (
    <>
      {files.length > 0 && (
        <div className="pa-attachments">
          <small role="status">
            <span className="pa-attached">
              <Check size={14} aria-hidden="true" />
              {files.length === 1 ? '1 archivo adjuntado' : files.length + ' archivos adjuntados'}
            </span>{' '}
            {webDemo ? 'Los adjuntos se quedan en esta pestaña.' : 'Se compartirán con el modelo al enviar'}
          </small>
          <ul>
            {files.map((f) => (
              <li key={f.id} className={f.image ? 'pa-attachment-image' : undefined}>
                {f.image ? (
                  <button
                    type="button"
                    className="pa-attachment-file"
                    onClick={() => setExpanded(f)}
                    aria-label={'Ampliar ' + f.name}
                  >
                    <img src={f.image} alt="" />
                  </button>
                ) : (
                  <span className="pa-attachment-file">
                    <FileText size={16} />
                    <span>{f.name}</span>
                  </span>
                )}
                <button
                  type="button"
                  className="pa-attachment-remove"
                  disabled={sending}
                  aria-label={'Quitar ' + f.name}
                  onClick={() => clear([f.id])}
                >
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {reading && <small role="status">Leyendo los adjuntos…</small>}
      {error && (
        <small className="pa-error" role="alert">
          {error}
        </small>
      )}
    </>
  );
  const preview = expanded && expanded.owner === owner && (
    <Dialog title={expanded.name} onClose={() => setExpanded(undefined)}>
      <img className="pa-attachment-preview" src={expanded.image} alt={expanded.name} />
    </Dialog>
  );
  return {
    owner,
    draft: draftOwner === owner ? draft : '',
    references: draftOwner === owner ? references : emptyReferences,
    setReferences,
    context: draftOwner === owner ? context : undefined,
    setContext,
    draftScreen: draftOwner === owner ? draftScreen : undefined,
    setDraftScreen,
    edit: draftOwner === owner ? edit : undefined,
    beginEdit,
    finishEdit,
    setDraft,
    files,
    reading,
    clear,
    pick,
    tray,
    preview,
    onPaste,
    add,
  };
}

export function useAttachmentDrop(draft: ReturnType<typeof useAttachmentDraft>, enabled: boolean) {
  const [dragging, setDragging] = useState(false);
  const expiry = useRef<number>(0);
  const remaining = maxFiles - draft.files.length;
  const available = enabled && !!draft.owner && !draft.reading;

  function reset() {
    window.clearTimeout(expiry.current);
    setDragging(false);
  }

  useEffect(() => {
    if (!available) {
      reset();
      return;
    }
    // Dropping just outside the chat must not navigate away from the draft.
    function outside(event: globalThis.DragEvent) {
      if (event.defaultPrevented || !event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'none';
      reset();
    }
    window.addEventListener('blur', reset);
    window.addEventListener('dragend', reset);
    window.addEventListener('dragover', outside);
    window.addEventListener('drop', outside);
    return () => {
      window.clearTimeout(expiry.current);
      window.removeEventListener('blur', reset);
      window.removeEventListener('dragend', reset);
      window.removeEventListener('dragover', outside);
      window.removeEventListener('drop', outside);
    };
  }, [available]);

  function accept(event: DragEvent) {
    if (!event.dataTransfer.types.includes('Files')) return false;
    event.preventDefault();
    // Dialogs can bubble through the React tree even when rendered in a portal.
    if (!available || (event.target instanceof Element && event.target.closest('dialog'))) {
      event.dataTransfer.dropEffect = 'none';
      return false;
    }
    return true;
  }
  function over(event: DragEvent) {
    if (!accept(event)) return reset();
    event.dataTransfer.dropEffect = remaining ? 'copy' : 'none';
    setDragging(true);
    // External drags can stop without sending dragleave or dragend to the webview.
    window.clearTimeout(expiry.current);
    expiry.current = window.setTimeout(reset, 1500);
  }
  const events = {
    onDragEnter: over,
    onDragOver: over,
    onDragLeave(event: DragEvent) {
      if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
      reset();
    },
    onDrop(event: DragEvent) {
      reset();
      if (accept(event)) void draft.add(Array.from(event.dataTransfer.files));
    },
  };
  const hint = dragging && available && (
    <div className="pa-file-drop" role="status">
      {remaining ? (
        <>
          <Paperclip size={24} aria-hidden="true" />
          <strong>Soltá para adjuntar</strong>
          <small>
            {remaining === 1 ? '1 archivo' : 'Hasta ' + remaining + ' archivos'} · 16 MB por archivo
          </small>
        </>
      ) : (
        <>
          <CircleAlert size={24} aria-hidden="true" />
          <strong>Ya hay cuatro archivos</strong>
          <small>Quitá uno para adjuntar otro.</small>
        </>
      )}
    </div>
  );
  return { events, hint };
}

function savedFiles(preview: Detail): StoredFile[] {
  const raw = detailObject(preview).attachments;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const f = detailObject(item);
    if (typeof f.id !== 'string' || typeof f.name !== 'string' || typeof f.size !== 'number') return [];
    return [
      {
        id: f.id,
        name: f.name,
        size: f.size,
        thumbnail: typeof f.thumbnail === 'string' ? f.thumbnail : undefined,
      },
    ];
  });
}

export function MessageAttachments({ preview, owner }: { preview: Detail; owner: string }) {
  const files = savedFiles(preview);
  const [opened, setOpened] = useState<StoredFile>();
  const [content, setContent] = useState<OpenFile>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!opened) return;
    let active = true;
    setContent(undefined);
    setError('');
    void agentApi<OpenFile>('attachmentOpen', { owner, id: opened.id })
      .then((next) => {
        if (active) setContent(next);
      })
      .catch((e) => {
        if (active) setError(String(e));
      });
    return () => {
      active = false;
    };
  }, [opened, owner]);
  if (!files.length) return null;
  return (
    <div className="pa-attachments">
      <ul>
        {files.map((file) => (
          <li key={file.id} className={file.thumbnail ? 'pa-attachment-image' : undefined}>
            <button
              className="pa-attachment-file"
              type="button"
              onClick={() => setOpened(file)}
              aria-label={'Abrir ' + file.name}
            >
              {file.thumbnail ? (
                <img loading="lazy" src={file.thumbnail} alt="" />
              ) : (
                <>
                  <FileText size={16} />
                  <span>{file.name}</span>
                </>
              )}
            </button>
          </li>
        ))}
      </ul>
      {opened && (
        <Dialog title={opened.name} onClose={() => setOpened(undefined)}>
          {content?.image && <img className="pa-attachment-preview" src={content.image} alt={opened.name} />}
          {content?.text != null && <pre className="pa-attachment-text">{content.text}</pre>}
          {!content && !error && <p role="status">Abriendo adjunto…</p>}
          {error && (
            <p role="alert" className="pa-error">
              {error}
            </p>
          )}
          {!webDemo && (
            <button
              type="button"
              className="button"
              onClick={() =>
                void agentApi('attachmentSaveAs', { owner, id: opened.id }).catch((e) => setError(String(e)))
              }
            >
              <Download size={16} /> Guardar una copia
            </button>
          )}
        </Dialog>
      )}
    </div>
  );
}
