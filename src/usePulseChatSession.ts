import { useEffect, useRef, useState } from 'react';

export interface ChatReply<Action> {
  text: string;
  action?: Action;
}

export type AnswerQuestion<Action> = (text: string) => ChatReply<Action> | Promise<ChatReply<Action>>;

export function usePulseChatSession<Action>() {
  const [draft, setDraft] = useState('');
  const [turns, setTurns] = useState<{ id: number; question: string; reply?: ChatReply<Action> }[]>([]);
  const nextId = useRef(0);
  const mounted = useRef(false);
  const timers = useRef(new Set<number>());
  useEffect(() => {
    mounted.current = true;
    const pending = timers.current;
    return () => {
      mounted.current = false;
      pending.forEach(id => window.clearTimeout(id));
      pending.clear();
    };
  }, []);

  async function send(question: string, answer: AnswerQuestion<Action>, pauseMotion: boolean, onReply: () => void) {
    const id = ++nextId.current;
    const started = performance.now();
    setDraft('');
    setTurns(previous => [...previous.slice(-15), { id, question }]);
    let reply: ChatReply<Action>;
    try {
      reply = await answer(question);
    } catch (error) {
      reply = { text: error instanceof Error ? error.message : 'No pude completar la consulta.' };
    }
    if (!mounted.current) return;
    // A slow save already gave the face time to acknowledge the question.
    const timer = window.setTimeout(() => {
      timers.current.delete(timer);
      setTurns(previous => previous.map(turn => turn.id === id ? { ...turn, reply } : turn));
      onReply();
    }, pauseMotion ? 0 : Math.max(0, 370 - (performance.now() - started)));
    timers.current.add(timer);
  }
  return { draft, setDraft, turns, send };
}

export type PulseChatSession<Action> = ReturnType<typeof usePulseChatSession<Action>>;
