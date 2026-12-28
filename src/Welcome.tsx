import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BriefcaseBusiness,
  CalendarDays,
  Check,
  ChevronRight,
  DatabaseBackup,
  FolderClosed,
  FolderPlus,
  HardDrive,
  Inbox,
  Layers,
  ListChecks,
  ListPlus,
  SlidersHorizontal,
  UserRound,
  Wallet,
} from 'lucide-react';
import { Dialog, DialogDismiss } from './Dialog';
import { PulseDevice } from './pulse/PulseDevice';
import { useReducedMotionPreference } from './useReducedMotionPreference';
import { validName, type Profile } from './localProfile';
import { tools, toggleTool, type Tool, type Values } from './profileChoices';
import { newDraft, type Launch, type WelcomeDraft } from './welcomeDraft';
import './welcome.css';

const notes = [
  [HardDrive, 'Tu espacio es local', 'Podés empezar sin crear una cuenta.'],
  [SlidersHorizontal, 'Tus preferencias', 'Podés cambiarlas desde Ajustes.'],
  [ListChecks, 'Siempre disponibles', 'Proyectos, checklists, agenda y avisos.'],
  [Check, 'Todo listo', 'Elegí cómo empezar o explorá Inicio.'],
] as const;
const presets = [
  ['Personal', 'Tareas de casa, estudios y turnos.', UserRound, 'mint'],
  ['Profesional', 'Proyectos, clientes y fechas de entrega.', BriefcaseBusiness, 'ice'],
  ['Ambos', 'Tu vida personal y tu trabajo en un mismo lugar.', Layers, 'violet'],
] as const;
const suggestions = [
  'Empezás con proyectos, checklists, agenda y avisos.',
  <>
    Te sugerimos activar <strong>Clientes</strong>. Podés sumar cobros si los necesitás.
  </>,
  <>
    Te sugerimos <strong>Clientes</strong>. Si sumás Finanzas, podés separar tus cuentas personales de las del
    trabajo.
  </>,
];
const actions = [
  ['list', 'Crear mi primera checklist', ListPlus],
  ['project', 'Crear un proyecto', FolderPlus],
  ['restore', 'Restaurar una copia', DatabaseBackup],
] as const;
type Confirmation = { title: string; text: string; accept: string; apply: () => void };
type Review = {
  current: Values;
  pending: Partial<Record<Tool, string>>;
  onClose: (changes?: Values) => void;
};
type FirstRun = {
  initial: WelcomeDraft;
  saveDraft: (next: WelcomeDraft) => void;
  finish: (draft: WelcomeDraft, destination: Launch | 'skip') => void;
  restore: () => void;
  warning?: string;
  busy: boolean;
};
type Props = { base: Profile } & ({ review: Review; first?: never } | { first: FirstRun; review?: never });

export function WelcomeReview({ base, ...review }: Review & { base: Profile }) {
  const modal = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = modal.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={modal}
      aria-label="Revisar bienvenida"
      className="welcome-review"
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.target === e.currentTarget) review.onClose();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <Welcome base={base} review={review} />
    </dialog>
  );
}

function WelcomeVisual({
  step,
  finance,
  reduced,
  writing,
}: {
  step: number;
  finance: boolean;
  reduced: boolean;
  writing: boolean;
}) {
  const [Icon, title, description] = notes[step];
  const [greeting, setGreeting] = useState(true);
  useEffect(() => {
    if (reduced) return;
    setGreeting(true);
    const timer = setTimeout(() => setGreeting(false), 520);
    return () => clearTimeout(timer);
  }, [step, reduced]);
  return (
    <aside className="visual">
      <div className="brand">
        <img alt="" src="/mark.svg" />
        Pulso
      </div>
      <div className="scene" aria-hidden="true">
        <div className="system">
          <div className="orbit far" />
          <div className="orbit mid" />
          <div className="orbit near" />
          <i className="dot one" />
          <i className="dot two" />
          <i className="dot three" />
          <div className="badge b1">
            <FolderClosed />
          </div>
          <div className="badge b2">
            <ListChecks />
          </div>
          <div className="badge b3">
            <CalendarDays />
          </div>
          <div className={'badge b4' + (step >= 2 && finance ? '' : ' off')}>
            <Wallet />
          </div>
          <div className="device">
            <PulseDevice
              paused={reduced}
              disabled
              onWake={() => {}}
              mode={
                reduced
                  ? 'idle'
                  : writing
                    ? 'writing'
                    : !greeting
                      ? 'idle'
                      : step === 3
                        ? 'happy'
                        : step === 0
                          ? 'right'
                          : 'attentive'
              }
            />
          </div>
        </div>
      </div>
      <div className="footnote" key={step}>
        <div className="notehead">
          <Icon />
          {title}
        </div>
        <span>{description}</span>
      </div>
    </aside>
  );
}

export function Welcome({ base, first, review }: Props) {
  const [draft, setDraft] = useState(() => (review ? newDraft(review.current) : first.initial));
  const { step, choices, kind, clientsEdited, task } = draft;
  const [back, setBack] = useState(false);
  const [writing, setWriting] = useState(false);
  const [confirm, setConfirm] = useState<Confirmation>();
  const reduced = useReducedMotionPreference();
  const heading = useRef<HTMLHeadingElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const count = review ? 3 : 4;
  const name = choices.name.trim();
  const invalid = !validName(choices.name);
  useLayoutEffect(() => {
    const node = scroll.current!;
    heading.current?.focus({ preventScroll: true });
    node.scrollTop = 0;
    const hint = () =>
      node.classList.toggle('under', node.scrollHeight - node.clientHeight - node.scrollTop > 6);
    const observer = new ResizeObserver(hint);
    observer.observe(node);
    observer.observe(node.firstElementChild!);
    node.addEventListener('scroll', hint);
    hint();
    return () => {
      observer.disconnect();
      node.removeEventListener('scroll', hint);
    };
  }, [step]);

  function update(changes: Partial<WelcomeDraft>) {
    const next = { ...draft, ...changes };
    setDraft(next);
    first?.saveDraft(next);
  }
  function go(to: number) {
    setBack(to < step);
    setWriting(false);
    update({ step: to });
  }
  function select(i: number) {
    update({ kind: i, choices: clientsEdited ? choices : { ...choices, clients: i > 0 } });
  }
  function toggle(key: Tool) {
    const result = toggleTool(key, choices, base, review?.pending ?? {}, true);
    const apply = (changes: Partial<Values>) =>
      update({
        choices: { ...choices, ...changes },
        clientsEdited: clientsEdited || changes.clients !== undefined,
      });
    if ('accept' in result) setConfirm({ ...result, apply: () => apply(result.changes) });
    else apply(result);
  }
  function leave(destination: Launch | 'skip' | 'restore') {
    if (!first) return;
    const apply = () => (destination === 'restore' ? first.restore() : first.finish(draft, destination));
    if (
      destination === 'skip' &&
      (name || kind !== 0 || Object.keys(tools).some((k) => choices[k as Tool]) || task.trim())
    ) {
      setConfirm({
        title: '¿Omitir la bienvenida?',
        text: 'Se descartarán tus cambios y entrarás con lo básico. Podés revisar la bienvenida desde Ajustes.',
        accept: 'Omitir',
        apply,
      });
    } else if (destination !== 'task' && task.trim()) {
      setConfirm({
        title: 'Tenés una tarea sin guardar',
        text: 'Si continuás sin guardarla, la tarea se descartará al salir de la bienvenida.',
        accept: 'Continuar sin guardar',
        apply,
      });
    } else apply();
  }
  const option = (key: Tool) => (
    <button
      type="button"
      className="row"
      role="switch"
      key={key}
      aria-label={tools[key][0]}
      aria-checked={choices[key]}
      aria-describedby={'about-' + key}
      onClick={() => toggle(key)}
    >
      <span className="rowcopy">
        <strong>{tools[key][0]}</strong>
        <small id={'about-' + key}>
          {key === 'assistant'
            ? 'Chat con ChatGPT. Podés conectar tu cuenta después.'
            : key === 'agents'
              ? 'Actividad y límites de agentes compatibles en este equipo.'
              : tools[key][1]}
        </small>
      </span>
      <span className="switch" aria-hidden="true" />
    </button>
  );
  const titles = [
    'Bienvenido a Pulso',
    '¿Cómo querés usar Pulso?',
    'Elegí tus herramientas',
    'Empezá a organizarte',
  ];
  const descriptions = [
    'Organizá tus proyectos, tareas y fechas en un solo lugar.',
    'Vamos a sugerirte herramientas según lo que elijas.',
    review
      ? 'Para guardar los cambios, confirmá con Listo en Personalización.'
      : clientsEdited
        ? 'Revisá tu selección. Después podés cambiarla en Personalización.'
        : [
            'Podés sumar finanzas personales sin activar Clientes.',
            'Te sugerimos Clientes. Podés usarlo sin registrar cobros.',
            'Te sugerimos Clientes. Si sumás Finanzas, podés separar tus cuentas.',
          ][kind],
    <>
      {name ? (
        <>
          <strong>{name}</strong>, anotá
        </>
      ) : (
        'Anotá'
      )}{' '}
      tu primera tarea o elegí dónde querés empezar.
    </>,
  ];
  return (
    <>
      <main className={'welcome' + (reduced ? ' still' : '')} inert={first?.busy} aria-busy={first?.busy}>
        <div className="welcome-stage">
          <WelcomeVisual step={step} finance={choices.finance} reduced={reduced} writing={writing} />
          <section className="flow" aria-labelledby="welcome-title">
            <div className="top">
              <div className="progress">
                <div className="bars" aria-hidden="true">
                  {titles.slice(0, count).map((t, i) => (
                    <i key={t} className={i <= step ? 'lit' : ''} />
                  ))}
                </div>
                <span aria-live="polite">
                  Paso {step + 1} de {count}
                </span>
              </div>
              {review ? (
                <button className="quiet" type="button" onClick={() => review.onClose()}>
                  Cancelar
                </button>
              ) : (
                step < 3 && (
                  <button type="button" className="quiet" onClick={() => leave('skip')}>
                    Omitir
                  </button>
                )
              )}
            </div>
            <div className="content" ref={scroll}>
              <div
                key={step}
                className={'body motion ' + ['first', 'usage', 'opts', 'finish'][step]}
                style={{ '--dir': back ? -1 : 1 } as CSSProperties}
              >
                <h1 id="welcome-title" ref={heading} tabIndex={-1}>
                  {titles[step]}
                </h1>
                <p className="sub">{descriptions[step]}</p>
                {first?.warning && (
                  <p className="notice" role="alert">
                    {first.warning}
                  </p>
                )}
                <div className="details">
                  {step === 0 && (
                    <div className="name">
                      <label htmlFor="welcome-name">
                        ¿Cómo te llamamos? <span>Opcional</span>
                      </label>
                      <input
                        id="welcome-name"
                        autoComplete="off"
                        maxLength={40}
                        placeholder="Tu nombre"
                        value={choices.name}
                        aria-invalid={invalid}
                        aria-describedby="namehint"
                        onChange={(e) => {
                          setWriting(true);
                          update({ choices: { ...choices, name: e.target.value } });
                        }}
                        onBlur={() => setWriting(false)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing && !invalid) {
                            e.preventDefault();
                            go(1);
                          }
                        }}
                      />
                      <span className="hint" id="namehint">
                        {invalid
                          ? 'Usá hasta 40 caracteres en una línea.'
                          : 'Este nombre solo se usa en tu espacio.'}
                      </span>
                      <p className="hint mobile local" hidden>
                        Tus datos se guardan en este equipo. Podés trabajar sin cuenta y sin conexión.
                      </p>
                    </div>
                  )}
                  {step === 1 && <Usage kind={kind} clientsEdited={clientsEdited} select={select} />}
                  {step === 2 && (
                    <>
                      <p className="hint mobile" hidden>
                        Proyectos, checklists, agenda y avisos siempre disponibles.
                      </p>
                      <h3>Organización y trabajo</h3>
                      {option('finance')}
                      {option('clients')}
                      {option('billing')}
                      {option('domains')}
                      <h3>Asistencia en este equipo</h3>
                      {option('assistant')}
                      {option('agents')}
                    </>
                  )}
                  {step === 3 && (
                    <FirstAction task={task} setTask={(task) => update({ task })} leave={leave} />
                  )}
                </div>
              </div>
            </div>
            <div className="bottom">
              {step > 0 ? (
                <button type="button" className="back" onClick={() => go(step - 1)}>
                  <ArrowLeft />
                  Volver
                </button>
              ) : first ? (
                <button type="button" className="quiet" onClick={() => leave('restore')}>
                  <DatabaseBackup />
                  Restaurar una copia
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                className="cta"
                disabled={invalid}
                onClick={() =>
                  step < count - 1
                    ? go(step + 1)
                    : review
                      ? review.onClose({ ...choices, name })
                      : leave('home')
                }
              >
                {step < count - 1 ? 'Continuar' : review ? 'Usar selección' : 'Ir a Inicio'}
                <ArrowRight />
              </button>
            </div>
          </section>
        </div>
      </main>
      {confirm && (
        <Dialog title={confirm.title} onClose={() => setConfirm(undefined)}>
          <p className="profile-confirm">{confirm.text}</p>
          <footer className="dialog-actions">
            <DialogDismiss />
            <button
              type="button"
              className="button primary"
              onClick={() => {
                setConfirm(undefined);
                confirm.apply();
              }}
            >
              {confirm.accept}
            </button>
          </footer>
        </Dialog>
      )}
    </>
  );
}

function Usage({
  kind,
  clientsEdited,
  select,
}: {
  kind: number;
  clientsEdited: boolean;
  select: (i: number) => void;
}) {
  return (
    <>
      <div className="choices" role="radiogroup" aria-labelledby="welcome-title">
        {presets.map(([label, info, Icon, tint], i) => (
          <button
            key={label}
            type="button"
            role="radio"
            className="row"
            aria-checked={kind === i}
            tabIndex={kind === i ? 0 : -1}
            onClick={() => select(i)}
            onKeyDown={(e) => {
              const next = (
                {
                  ArrowDown: (i + 1) % 3,
                  ArrowRight: (i + 1) % 3,
                  ArrowLeft: (i + 2) % 3,
                  ArrowUp: (i + 2) % 3,
                  Home: 0,
                  End: 2,
                } as Record<string, number>
              )[e.key];
              if (next === undefined) return;
              e.preventDefault();
              select(next);
              e.currentTarget.parentElement?.querySelectorAll('button')[next].focus();
            }}
          >
            <span className="glyph" style={{ '--tint': 'var(--' + tint + ')' } as CSSProperties}>
              <Icon />
            </span>
            <span className="rowcopy">
              <strong>{label}</strong>
              <small>{info}</small>
            </span>
            <span className="radio" />
          </button>
        ))}
      </div>
      <p className="tip" aria-live="polite">
        {clientsEdited ? 'Vamos a conservar tu selección de Clientes.' : suggestions[kind]}
      </p>
    </>
  );
}

function FirstAction({
  task,
  setTask,
  leave,
}: {
  task: string;
  setTask: (next: string) => void;
  leave: (dest: Launch | 'restore') => void;
}) {
  return (
    <>
      <form
        className="capture"
        onSubmit={(e) => {
          e.preventDefault();
          if (task.trim()) leave('task');
        }}
      >
        <input
          aria-label="Primera tarea"
          autoComplete="off"
          value={task}
          placeholder="¿Qué tenés que hacer?"
          onChange={(e) => setTask(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              setTask('');
            }
          }}
        />
        <div className="capfoot">
          <span>
            <Inbox />
            Bandeja de entrada
          </span>
          <button className="round" disabled={!task.trim()} aria-label="Guardar tarea" title="Guardar tarea">
            <ArrowUp />
          </button>
        </div>
      </form>
      <div className="more">
        {actions.map(([dest, label, Icon]) => (
          <button key={dest} type="button" className="row" onClick={() => leave(dest)}>
            <Icon />
            <span className="rowcopy">
              <strong>{label}</strong>
            </span>
            <ChevronRight />
          </button>
        ))}
      </div>
    </>
  );
}
