import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDown } from 'lucide-react';
import { motion } from 'motion/react';

type Props = {
  children: ReactNode;
  recent?: boolean;
  expand?: boolean;
  sent: number;
  first?: number;
  previous?: (beforeInsert: () => void) => Promise<void>;
};

export function Transcript({ children, recent, expand, sent, first, previous }: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const contents = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const lastScroll = useRef(0);
  const lastHeight = useRef(0);
  const anchor = useRef<{ element: Element; offset: number } | null>(null);
  const [clipped, setClipped] = useState(false);
  const [away, setAway] = useState(false);

  function toEnd() {
    follow.current = true;
    const box = viewport.current!;
    box.scrollTop = box.scrollHeight;
    lastScroll.current = box.scrollTop;
    setClipped(box.scrollTop > 2);
    setAway(false);
  }
  useLayoutEffect(toEnd, [sent]);

  function readUp() {
    follow.current = false;
    if (viewport.current!.scrollTop <= 2) loadEarlier();
  }

  function loadEarlier() {
    if (!previous) return;
    void previous(() => {
      if (follow.current) return;
      const top = viewport.current!.getBoundingClientRect().top;
      const row = Array.from(contents.current!.children).find(
        (el) => el.matches('article,details') && el.getBoundingClientRect().bottom > top
      );
      if (row) anchor.current = { element: row, offset: row.getBoundingClientRect().top - top };
    });
  }

  useLayoutEffect(() => {
    const saved = anchor.current;
    anchor.current = null;
    if (!saved || !saved.element.isConnected || follow.current) return;
    const box = viewport.current!;
    box.scrollTop +=
      saved.element.getBoundingClientRect().top - box.getBoundingClientRect().top - saved.offset;
    lastScroll.current = box.scrollTop;
  }, [first, !!previous]);

  useLayoutEffect(() => {
    const box = viewport.current!;
    let top = box.getBoundingClientRect().top;
    const sync = () => {
      const nextTop = box.getBoundingClientRect().top;
      // A temporary resize during expansion can leave the entire conversation visible.
      if (recent && box.scrollHeight <= box.clientHeight + 2) follow.current = true;
      if (follow.current) box.scrollTop = box.scrollHeight;
      else if (recent && nextTop !== top) box.scrollTop += nextTop - top;
      top = nextTop;
      lastHeight.current = box.clientHeight;
      lastScroll.current = box.scrollTop;
      setClipped(box.scrollTop > 2);
      setAway(box.scrollHeight - box.clientHeight - box.scrollTop > 24);
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(box);
    observer.observe(contents.current!);
    return () => observer.disconnect();
  }, [recent]);

  return (
    <motion.div
      className={`pa-scroll-frame${recent ? ' pa-home-frame' : ''}`}
      initial={expand ? { height: 0, opacity: 0 } : false}
      animate={expand ? { height: 'auto', opacity: 1 } : undefined}
      exit={expand ? { height: 0, opacity: 0 } : undefined}
      transition={{ duration: 0.36, ease: [0.22, 0.8, 0.22, 1] }}
    >
      <div
        ref={viewport}
        className={`pa-transcript${recent ? ' pa-transcript-recent' : ''}`}
        role="region"
        aria-label={recent ? 'Mensajes recientes' : 'Mensajes de Pulso'}
        tabIndex={0}
        data-clipped-above={clipped}
        onWheel={(e) => {
          if (e.deltaY < 0) readUp();
        }}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && ['ArrowUp', 'PageUp', 'Home'].includes(e.key)) readUp();
        }}
        onClickCapture={(e) => {
          if (
            e.target instanceof Element &&
            e.target.closest('.pa-turn-activity > summary, .pa-changes > summary, .pa-comparison [aria-expanded]')
          )
            follow.current = false;
        }}
        onScroll={(e) => {
          const box = e.currentTarget;
          // WebView2 delivers pending scroll events before the ResizeObserver
          // when the composer grows. Only an actual scroll up should pause follow.
          if (
            follow.current &&
            (box.clientHeight !== lastHeight.current || box.scrollTop >= lastScroll.current)
          )
            return;
          if (box.scrollTop < lastScroll.current - 1) readUp();
          lastScroll.current = box.scrollTop;
          const atEnd = box.scrollHeight - box.clientHeight - box.scrollTop < 3;
          follow.current = atEnd;
          setAway(!atEnd);
          setClipped(box.scrollTop > 2);
          if (!atEnd && box.scrollTop <= 2) loadEarlier();
        }}
      >
        <div ref={contents} className="pa-message-list">
          {previous && (
            <button
              className="text-link pa-earlier"
              onClick={() => {
                follow.current = false;
                loadEarlier();
              }}
            >
              Cargar mensajes anteriores
            </button>
          )}
          {children}
        </div>
      </div>
      {recent && away && (
        <button
          type="button"
          className="pa-to-end"
          onClick={() => {
            toEnd();
            viewport.current?.focus({ preventScroll: true });
          }}
        >
          <ArrowDown size={14} />
          Volver al último mensaje
        </button>
      )}
    </motion.div>
  );
}
