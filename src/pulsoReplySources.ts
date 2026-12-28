import type { Element, Root, Text } from 'hast';
import { detailObject, type Detail } from './pulsoAgentApi';
import { normalizePulseText } from './pulseQuery';
import type { Destination } from './usePulsoWorkspaceBridge';

export function destinationLabel(target: Destination) {
  if (target.kind === 'checklist' && target.blockId) return 'Abrir bloque';
  const labels: Record<string, string> = {
    message: 'Ver conversación',
    project: 'Abrir proyecto',
    checklist: 'Abrir checklist',
    income: 'Abrir cobro',
    expense: 'Abrir gasto',
    transfer: 'Abrir transferencia',
    plan: 'Abrir planificación',
    obligation: 'Abrir obligación',
    payout: 'Abrir entrega',
    account: 'Abrir cuenta',
    installment: 'Abrir cuota',
    service: 'Abrir servicio',
    customer: 'Abrir cliente',
    event: 'Abrir vencimiento',
    domain: 'Abrir dominio',
    subscription: 'Abrir suscripción',
    personalPayment: 'Abrir débito',
    finance: 'Ver cuentas',
  };
  return labels[target.kind] ?? 'Abrir detalle';
}

export type ReplySource = { target: Destination; label: string; offset?: number };
declare module 'hast' {
  interface ElementData {
    pulsoSource?: ReplySource;
  }
}
type Part = { node: Text; parent: Element; start: number; end: number };
type Link = { from: number; to: number; source: ReplySource };

function sourcesOf(items: Detail[], text: string) {
  const sources: ReplySource[] = [];
  const counts = new Map<number, number>();
  for (const item of items) {
    const { target, label, offset } = detailObject(item);
    const dest = detailObject(target);
    if (typeof dest.kind !== 'string' || typeof dest.id !== 'string' || !dest.id) continue;
    let at = typeof offset === 'number' && offset > 0 && offset <= text.length ? offset : undefined;
    if (at !== undefined) {
      while (at > 0 && /\s/.test(text[at - 1])) at--;
      if (dest.kind !== 'message') counts.set(at, (counts.get(at) ?? 0) + 1);
    }
    sources.push({
      target: dest as Destination,
      label: typeof label === 'string' ? label : '',
      offset: at,
    });
  }
  // Some replies collect all markers after the final sentence. Treat those
  // records like old replies and require an unambiguous name in the text.
  for (const source of sources) {
    if (source.target.kind !== 'message' && (counts.get(source.offset ?? 0) ?? 0) > 1)
      source.offset = undefined;
  }
  return sources;
}

// Work on rendered text only. Markdown link URLs and code cannot provide navigation targets.
function textParts(tree: Root) {
  const parts: Part[] = [];
  function visit(parent: Root | Element) {
    for (const node of parent.children) {
      if (node.type === 'element' && !['code', 'pre'].includes(node.tagName)) visit(node);
      if (parent.type !== 'element' || node.type !== 'text' || !node.position) continue;
      const { start, end } = node.position;
      if (start.offset === undefined || end.offset === undefined) continue;
      parts.push({ node, parent, start: start.offset, end: end.offset });
    }
  }
  visit(tree);
  return parts;
}

function insertLinks(part: Part, links: Link[]) {
  const { parent, node } = part;
  const result: Element['children'] = [];
  let cursor = 0;
  for (const { from, to, source } of links.sort((a, b) => a.from - b.from || b.to - a.to)) {
    if (from < cursor) continue;
    if (from > cursor) result.push({ type: 'text', value: node.value.slice(cursor, from) });
    result.push({
      type: 'element',
      tagName: 'button',
      properties: {},
      data: { pulsoSource: source },
      children: from === to ? [] : [{ type: 'text', value: node.value.slice(from, to) }],
    });
    cursor = to;
  }
  if (cursor < node.value.length) result.push({ type: 'text', value: node.value.slice(cursor) });
  parent.children.splice(parent.children.indexOf(node), 1, ...result);
}

function nameMatches(parts: Part[], source: ReplySource, start: number, end: number) {
  const matches: { part: Part; index: number }[] = [];
  const { label, target } = source;
  if (!label || label === destinationLabel(target)) return matches;
  const escaped = label.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
  const name = new RegExp('(?<![\\p{L}\\p{N}])' + escaped + '(?![\\p{L}\\p{N}])', 'giu');
  for (const part of parts) {
    for (const match of part.node.value.matchAll(name)) {
      const pos = part.start + match.index;
      if (pos >= start && pos < end) matches.push({ part, index: match.index });
    }
  }
  return matches;
}

export function replySources(text: string, items: Detail[], prompt: string) {
  const sources = sourcesOf(items, text);
  const lookup =
    /\b(donde|en que (?:checklist|lista|seccion)|ubicacion|ubica(?:me|r)?|busca(?:me|r)?|encontra(?:me|r)?|localiza(?:me|r)?|lleva(?:me|r)|abri(?:me|r)?|ir a|mostrame (?:la tarea|el bloque))\b/.test(
      normalizePulseText(prompt)
    );
  return () => (tree: Root) => {
    const parts = textParts(tree);
    const edits = new Map<Part, Link[]>();
    for (const source of sources) {
      const { target, offset, label } = source;
      if (target.blockId && !lookup) continue;
      const named = target.kind === 'project' || (target.kind === 'checklist' && !target.blockId);
      const anchored = offset !== undefined && offset > 0;
      const start = anchored ? text.lastIndexOf('\n', offset - 1) + 1 : 0;
      const end = anchored ? offset : text.length;
      const line = parts.filter((p) => p.start < end && p.end > start);
      const matches = named || !anchored ? nameMatches(line, source, start, end) : [];
      // Older messages only have labels. Never assign two homonyms by their order.
      if (
        !anchored &&
        (matches.length !== 1 ||
          sources.some((s) => s !== source && normalizePulseText(s.label) === normalizePulseText(label)))
      )
        continue;
      const match = matches.at(-1);
      let part: Part | undefined;
      let from: number, to: number;
      if (named && match) {
        part = match.part;
        from = match.index;
        to = from + label.length;
      } else {
        let at = end;
        if (!anchored && match) {
          const next = text.indexOf('\n', match.part.start + match.index);
          if (next >= 0) at = next;
        }
        part = line.reverse().find((p) => p.start < at && p.node.value.slice(0, at - p.start).trim());
        if (!part) continue;
        const value = part.node.value;
        from = to = (at >= part.end ? value : value.slice(0, at - part.start)).trimEnd().length;
      }
      const links = edits.get(part) ?? [];
      links.push({ from, to, source });
      edits.set(part, links);
    }
    for (const [part, links] of edits) insertLinks(part, links);
  };
}
