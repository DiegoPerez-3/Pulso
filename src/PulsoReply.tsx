import { createContext, memo, useContext, useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import Markdown, { type Components } from 'react-markdown';
import type { Detail } from './pulsoAgentApi';
import type { Destination } from './usePulsoWorkspaceBridge';
import { destinationLabel, replySources } from './pulsoReplySources';
import { ReplyList } from './PulsoTasks';
import './pulso-reply.css';

export const ReplyNavigation = createContext<((target: Destination) => void) | null>(null);

const components: Components = {
  button: function ReplyLink({ node, children }) {
    const open = useContext(ReplyNavigation);
    const source = node?.data?.pulsoSource;
    if (!open || !source) return <>{children}</>;
    const { target, label } = source;
    const action = destinationLabel(target);
    const title = label && label !== action ? action + ' · ' + label : action;
    const named = !!node?.children.length;
    return (
      <button
        type="button"
        className={named ? 'pa-source-name' : 'pa-source-view'}
        data-task-ui={!named || undefined}
        title={title}
        aria-label={title}
        onClick={() => open(target)}
      >
        {named ? children : target.kind === 'message' ? 'Ver conversación' : 'Ver'}
        <ArrowUpRight size={12} aria-hidden="true" />
      </button>
    );
  },
  ul: ({ node, children }) => (
    <ReplyList node={node} offset={node?.position?.start.offset}>
      {children}
    </ReplyList>
  ),
  ol: ({ node, children, start }) => (
    <ReplyList node={node} ordered start={start} offset={node?.position?.start.offset}>
      {children}
    </ReplyList>
  ),
  a: ({ children }) => <>{children}</>,
  img: ({ alt }) => <>{alt}</>,
};

export const PulsoReply = memo(function PulsoReply({
  text,
  sources,
  prompt = '',
}: {
  text: string;
  sources?: Detail;
  prompt?: string;
}) {
  const plugins = Array.isArray(sources) && sources.length ? [replySources(text, sources, prompt)] : [];
  return (
    <div className="pa-rich-reply">
      <Markdown components={components} rehypePlugins={plugins}>
        {text}
      </Markdown>
    </div>
  );
});

export function HomeReply({ text }: { text: string }) {
  const id = useId();
  const viewport = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useLayoutEffect(() => {
    const box = viewport.current;
    if (!box || expanded) return;
    const measure = () => setOverflows(box.scrollHeight > box.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(box.firstElementChild!);
    return () => observer.disconnect();
  }, [expanded]);

  return (
    <section className="pa-home-reply" aria-label="Última respuesta de Pulso">
      <div
        id={id}
        ref={viewport}
        data-expanded={expanded}
        className="pa-reply-viewport"
        aria-hidden={(!expanded && overflows) || undefined}
      >
        <PulsoReply text={text} />
      </div>
      {(overflows || expanded) && (
        <button
          type="button"
          className="text-link pa-reply-toggle"
          aria-controls={id}
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? 'Mostrar menos' : 'Ver respuesta completa'} <ChevronDown size={15} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}
