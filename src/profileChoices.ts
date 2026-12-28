import type { Profile, ProfileOptions, Assistance } from './localProfile';

export const tools = {
  finance: ['Finanzas', 'Cuentas, movimientos, planificación e informes.'],
  clients: ['Clientes', 'Contactos y relaciones en los proyectos.'],
  billing: ['Cobros y servicios', 'Cuotas y pagos vinculados a clientes.'],
  domains: ['Dominios', 'Renovaciones y avisos de vencimiento.'],
  assistant: ['Asistente Pulso', 'Chat, consultas en contexto y acceso flotante.'],
  agents: ['Agentes locales', 'Consultar actividad y límites en este equipo.'],
};
export type Tool = keyof typeof tools;
export type Values = ProfileOptions & Assistance;
export type Confirm = { title: string; text: string; accept: string; changes: Partial<Values> };
export const values = (profile: Profile): Values => ({ ...profile.options, ...profile.device });

export function toggleTool(
  key: Tool,
  draft: Values,
  base: Profile,
  pending: Partial<Record<Tool, string>>,
  review = false
): Confirm | Partial<Values> {
  if (key === 'billing' && !draft.billing && !(draft.clients && draft.finance)) {
    return {
      title: '¿Mostrar Clientes y Finanzas?',
      text: 'Para registrar un cobro necesitás identificar al cliente y elegir dónde guardar el ingreso.',
      accept: 'Mostrar herramientas',
      changes: { billing: true, clients: true, finance: true },
    };
  } else if (
    draft[key] &&
    key !== 'assistant' &&
    key !== 'agents' &&
    (base.options[key] || (review && draft.billing && (key === 'finance' || key === 'clients')))
  ) {
    const dependent = (key === 'finance' || key === 'clients') && draft.billing;
    return {
      title: '¿Ocultar ' + tools[key][0] + '?',
      text: [
        pending[key],
        dependent && 'También se ocultará Cobros y servicios.',
        'Los compromisos siguen en la agenda. Podés volver a mostrar la sección desde Ajustes.',
      ]
        .filter(Boolean)
        .join(' '),
      accept: 'Ocultar',
      changes: { [key]: false, ...(dependent && { billing: false }) },
    };
  } else {
    const disableBilling = (key === 'finance' || key === 'clients') && draft[key];
    return { [key]: !draft[key], ...(disableBilling && { billing: false }) };
  }
}
