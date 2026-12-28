export function normalizePulseText(text: string) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Read the command without changing the spelling of a user-entered task. */
export function parsePulseQuery(input: string) {
  const raw = input.trim().normalize('NFC').replace(/^(?:hola[, ]+)?pulso\b[, :]+/i, '').trim();
  const query = normalizePulseText(raw);
  const capture = query.match(/^(?:(?:anota(?:me|r)?|apunta(?:me|r)?)\b(?:\s+(?:(?:una|la|esta|como)\s+)?tarea\b)?|(?:agrega(?:me|r)?|anade(?:me)?|crea(?:me|r)?)\s+(?:(?:una|la|esta)\s+)?tarea\b|nueva tarea\b)[\s:,-]*/);
  if (!capture) return { query };
  if (/^(un |una |el |la )?(gasto|aviso|recordatorio|proyecto)\b/.test(query.slice(capture[0].length))) {
    return { query, help: 'Para crear un aviso o registrar un gasto, usá «Anotar rápido» en Ctrl+K. Los proyectos se crean desde «Nuevo proyecto».' };
  }
  const task = raw.slice(capture[0].length).trim().replace(/^[«“"]|[»”"]$/g, '').trim();
  if (!task) return { query, help: '¿Qué tarea querés anotar? Por ejemplo, «Anotá revisar la portada».' };
  return { query, task };
}
