import { useRef, useMemo, useState } from 'react';
import { ArrowUpRight, RefreshCw, Settings2 } from 'lucide-react';
import { Dialog, DialogDismiss } from './Dialog';
import { moveTabFocus } from './toolTabs';
import { useSettings } from './SettingsHost';
import { desktop } from './storage';
import { pulsoDemo } from './pulsoAgentApi';
import {
  codexRemainingPercent,
  formatCompactTokens,
  formatRelativeTime,
  formatResetCountdown,
  type AgentSession,
  type AgentsSnapshot,
  type AntigravityQuotas,
} from './agentsApi';
import './agents.css';

type ProviderFilter = 'all' | 'antigravity' | 'codex';
const INITIAL_VISIBLE_ROWS = 5;

function statusLabel(status: string): string {
  if (status === 'running') return 'Trabajando';
  if (status === 'waiting') return 'Esperando';
  return 'Inactivo';
}

function providerShort(provider: string): string {
  return provider === 'codex' ? 'Codex' : 'Antigravity';
}

function quotaLevel(remaining: number): 'high' | 'warn' | 'normal' {
  if (remaining <= 10) return 'high';
  if (remaining <= 25) return 'warn';
  return 'normal';
}

function shortWindow(minutes: number): string {
  if (minutes >= 10080) return '7d';
  if (minutes >= 1440) return `${Math.round(minutes / 1440)}d`;
  if (minutes >= 60) return `${Math.round(minutes / 60)}h`;
  return `${minutes}m`;
}

function quotaWindowLabel(minutes?: number | null): string {
  return minutes == null ? 'Otra ventana' : shortWindow(minutes).replace(/h$/, ' h').replace(/d$/, ' días');
}

const resetTime = new Intl.DateTimeFormat('es-AR', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function QuotaMeter({
  source,
  value,
  label,
  resets,
  detail = false,
}: {
  source: string;
  value: number;
  label: string;
  resets?: number | null;
  detail?: boolean;
}) {
  const pct = Math.round(value);
  const reset = resets ? `Reinicia ${formatResetCountdown(resets)}` : 'Reinicio sin fecha disponible';
  return (
    <div className={detail ? 'agent-quota-detail' : 'ph-quota'}>
      <div>
        <span>{label}</span>
        <strong>{pct}% restante</strong>
      </div>
      <div
        className={detail ? 'limit-bar' : 'ph-quota-track'}
        data-level={quotaLevel(pct)}
        role="meter"
        tabIndex={detail ? undefined : 0}
        aria-label={`Cuota de ${source} · ${label}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-valuetext={`${pct}% restante. ${reset}`}
      >
        <span style={{ width: `${pct}%` }} />
      </div>
      {detail ? (
        <small>{reset}</small>
      ) : (
        <span className="ph-reset" aria-hidden="true">
          {reset}
          {resets != null && resets > Date.now() && (
            <time dateTime={new Date(resets).toISOString()}>{resetTime.format(resets)}</time>
          )}
        </span>
      )}
    </div>
  );
}

function AntigravityQuotaGroups({ quotas, detail = false }: { quotas: AntigravityQuotas; detail?: boolean }) {
  return (
    <div className="agent-quota-groups">
      {quotas.groups.map((group) => (
        <section key={group.name} className="agent-quota-group" aria-label={group.name}>
          <h4>{group.name}</h4>
          {group.windows.map((window) => (
            <QuotaMeter
              key={window.minutes}
              source={`Antigravity · ${group.name}`}
              label={window.minutes === 10080 ? 'Semanal' : quotaWindowLabel(window.minutes)}
              value={window.remainingPercent}
              resets={window.resetsAtMs}
              detail={detail}
            />
          ))}
        </section>
      ))}
    </div>
  );
}

export function AgentsCard({
  snapshot,
  loading,
  onOpenDetail,
}: {
  snapshot: AgentsSnapshot;
  loading: boolean;
  onOpenDetail?: () => void;
}) {
  const { codex, antigravity } = snapshot.limits;
  const agPresent =
    snapshot.sources.antigravityPresent ||
    antigravity.todayInputTokens + antigravity.todayOutputTokens > 0 ||
    snapshot.agents.some((agent) => agent.provider === 'antigravity');
  function providerStatus(provider: 'codex' | 'antigravity') {
    if (snapshot.agents.some((agent) => agent.provider === provider && agent.status === 'running'))
      return 'running';
    if (snapshot.agents.some((agent) => agent.provider === provider && agent.status === 'waiting'))
      return 'waiting';
    return 'idle';
  }
  const codexStatus = providerStatus('codex');
  const agStatus = providerStatus('antigravity');
  const noData = loading
    ? 'Leyendo datos locales…'
    : onOpenDetail
      ? 'Sin datos locales.'
      : 'Disponible en Windows.';

  return (
    <section className="ph-agents" aria-label="Agentes locales y límites">
      <div className="ph-section-heading">
        <h2>{pulsoDemo ? 'Agentes locales · Demo' : 'Agentes locales'}</h2>
        {onOpenDetail && (
          <button
            type="button"
            className="ph-detail icon-button"
            aria-label="Detalle"
            title="Detalle de agentes"
            onClick={onOpenDetail}
          >
            <ArrowUpRight size={16} />
          </button>
        )}
      </div>
      <div className="ph-providers">
        <div>
          <div className="ph-provider">
            <h3>Codex</h3>
            <small data-state={codexStatus}>{statusLabel(codexStatus)}</small>
          </div>
          {codex ? (
            <div className="ph-quotas">
              <QuotaMeter
                source="Codex"
                value={codexRemainingPercent(codex.primaryUsedPercent)}
                label={quotaWindowLabel(codex.primaryWindowMinutes)}
                resets={codex.primaryResetsAtMs}
              />
              {codex.secondaryUsedPercent != null && (
                <QuotaMeter
                  source="Codex"
                  value={codexRemainingPercent(codex.secondaryUsedPercent)}
                  label={quotaWindowLabel(codex.secondaryWindowMinutes)}
                  resets={codex.secondaryResetsAtMs}
                />
              )}
            </div>
          ) : (
            <p className="ph-empty">{snapshot.sources.codexPresent ? 'Sin cuota registrada.' : noData}</p>
          )}
        </div>
        <div>
          <div className="ph-provider">
            <h3>Antigravity</h3>
            <small data-state={agStatus}>{statusLabel(agStatus)}</small>
          </div>
          {antigravity.quotas && <AntigravityQuotaGroups quotas={antigravity.quotas} />}
          {!antigravity.quotas && (
            <p className="ph-empty">
              {antigravity.quotasLoading
                ? 'Consultando cuotas…'
                : agPresent
                  ? 'Cuotas no disponibles.'
                  : noData}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function SessionRow({ agent }: { agent: AgentSession }) {
  const active = agent.status === 'running' || agent.status === 'waiting';
  return (
    <div className="agent-detail-row">
      <div className="agent-detail-main">
        <span className="agent-dot" data-state={agent.status} aria-hidden="true" />
        <div className="agent-detail-copy">
          <strong title={agent.title}>{agent.title}</strong>
          <p className="agent-detail-meta">
            {providerShort(agent.provider)}
            {' · '}
            {agent.workspace ?? 'Sin proyecto'}
            {agent.model ? ` · ${agent.model}` : ''}
            {agent.subagentCount > 0
              ? ` · ${agent.subagentCount} subagente${agent.subagentCount === 1 ? '' : 's'}`
              : ''}
          </p>
        </div>
      </div>
      <div className="agent-detail-side">
        {active && (
          <span className="agent-status-text" data-state={agent.status}>
            {statusLabel(agent.status)}
          </span>
        )}
        <small>{formatRelativeTime(agent.updatedAtMs)}</small>
      </div>
    </div>
  );
}

export function AgentsDialog({
  snapshot,
  onRefresh,
  onClose,
}: {
  snapshot: AgentsSnapshot;
  onRefresh: () => Promise<void> | void;
  onClose: () => void;
}) {
  const [providerFilter, setProviderFilter] = useState<ProviderFilter>('all');
  const [showAll, setShowAll] = useState(false);
  const { target, openSettings } = useSettings();

  const codex = snapshot.limits.codex;
  const ag = snapshot.limits.antigravity;
  const agTotal = ag.todayInputTokens + ag.todayOutputTokens;
  const codexPct = codex ? Math.round(codexRemainingPercent(codex.primaryUsedPercent)) : 0;

  const allSessions = useRef<HTMLButtonElement>(null);
  const filteredAgents = useMemo(() => {
    if (providerFilter === 'all') return snapshot.agents;
    return snapshot.agents.filter((a) => a.provider === providerFilter);
  }, [snapshot.agents, providerFilter]);

  const displayedAgents = showAll ? filteredAgents : filteredAgents.slice(0, INITIAL_VISIBLE_ROWS);

  if (target) return null;
  return (
    <Dialog title={desktop ? 'Agentes de esta PC' : 'Agentes y límites'} onClose={onClose}>
      <div className="agents-dialog">
        <div className="agents-dialog-bar">
          {(desktop || pulsoDemo) && (
            <button
              type="button"
              className="agents-refresh-btn"
              onClick={() => openSettings({ section: 'account' })}
            >
              <Settings2 size={14} />
              Ajustes
            </button>
          )}
          <small>
            {pulsoDemo ? 'Datos ficticios' : 'Lectura local'} · actualizado{' '}
            {formatRelativeTime(snapshot.generatedAtMs)}
          </small>
          <button type="button" className="agents-refresh-btn" onClick={() => void onRefresh()}>
            <RefreshCw size={12} />
            Actualizar
          </button>
        </div>

        <div className="agents-detail-section">
          <div className="agents-detail-header">
            <h3 className="agents-detail-heading">
              Sesiones recientes <small>{filteredAgents.length}</small>
            </h3>
            <div
              className="agents-filter-tabs"
              role="tablist"
              onKeyDown={moveTabFocus}
              aria-label="Filtrar sesiones por proveedor"
            >
              {(
                [
                  ['all', 'Todos'],
                  ['antigravity', 'Antigravity'],
                  ['codex', 'Codex'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  ref={value === 'all' ? allSessions : undefined}
                  aria-selected={providerFilter === value}
                  tabIndex={providerFilter === value ? 0 : -1}
                  className="agents-filter-tab"
                  onClick={() => {
                    setProviderFilter(value);
                    setShowAll(false);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {displayedAgents.length === 0 ? (
            <p className="agents-empty">
              {snapshot.agents.length ? (
                <>
                  {'No hay sesiones de ' +
                    (providerFilter === 'codex' ? 'Codex' : 'Antigravity') +
                    ' para mostrar. '}
                  <button
                    className="text-link"
                    onClick={() => {
                      setProviderFilter('all');
                      setShowAll(false);
                      allSessions.current?.focus();
                    }}
                  >
                    Ver todas
                  </button>
                </>
              ) : !snapshot.sources.codexPresent && !snapshot.sources.antigravityPresent ? (
                'No se detectaron datos de Codex ni de Antigravity en este equipo.'
              ) : (
                'Todavía no hay sesiones recientes en este equipo.'
              )}
            </p>
          ) : (
            <div className="agents-detail-list">
              {displayedAgents.map((agent) => (
                <SessionRow key={agent.id} agent={agent} />
              ))}
            </div>
          )}

          {filteredAgents.length > INITIAL_VISIBLE_ROWS && (
            <button
              type="button"
              className="text-link agents-more-btn"
              onClick={() => setShowAll((prev) => !prev)}
            >
              {showAll ? 'Mostrar menos' : `Mostrar todas (${filteredAgents.length})`}
            </button>
          )}
        </div>

        <div className="limits-grid">
          <section className="limit-panel" aria-label="Límites de Codex">
            <div className="limit-panel-head">
              <h3>Codex</h3>
              {codex?.planType && <small>{codex.planType}</small>}
            </div>
            {codex ? (
              <div className="limit-metrics">
                <div className="limit-hero-row">
                  <span className="limit-hero">{codexPct}%</span>
                  <small className="limit-hero-sub">
                    restante · {quotaWindowLabel(codex.primaryWindowMinutes)}
                  </small>
                </div>
                <div className="limit-bar" data-level={quotaLevel(codexPct)} aria-hidden="true">
                  <span style={{ width: `${codexPct}%` }} />
                </div>
                <small className="limit-reset">
                  {codex.primaryResetsAtMs
                    ? `Reinicia ${formatResetCountdown(codex.primaryResetsAtMs)}`
                    : 'Reinicio sin fecha disponible'}
                  {codex.creditsUnlimited
                    ? ' · Créditos ilimitados'
                    : codex.creditsBalance && codex.creditsBalance !== '0'
                      ? ` · Créditos ${codex.creditsBalance}`
                      : ''}
                </small>
                {codex.secondaryUsedPercent != null && (
                  <div className="limit-secondary">
                    <small>
                      {quotaWindowLabel(codex.secondaryWindowMinutes)} ·{' '}
                      {Math.round(codexRemainingPercent(codex.secondaryUsedPercent))}% restante
                    </small>
                    {codex.secondaryResetsAtMs != null && (
                      <small>Reinicia {formatResetCountdown(codex.secondaryResetsAtMs)}</small>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <p className="agents-empty">
                {snapshot.sources.codexPresent
                  ? 'No hay datos recientes de uso de Codex.'
                  : 'No se detectaron datos de Codex en este equipo.'}
              </p>
            )}
          </section>

          <section className="limit-panel" aria-label="Límites y actividad de Antigravity">
            <div className="limit-panel-head">
              <h3>Antigravity</h3>
              {ag.lastModel && <small title={ag.lastModel}>{ag.lastModel}</small>}
            </div>
            {ag.quotas ? (
              <>
                <AntigravityQuotaGroups quotas={ag.quotas} detail />
                <small className="limit-note">
                  {pulsoDemo ? 'Cuotas de ejemplo' : 'Cuenta de la CLI de Antigravity'} · actualizado{' '}
                  {formatRelativeTime(ag.quotas.observedAtMs)}
                </small>
              </>
            ) : (
              <small className="limit-note">
                {ag.quotasLoading
                  ? 'Consultando cuotas…'
                  : 'Cuotas no disponibles. Consultalas en Antigravity con /usage.'}
              </small>
            )}
            {snapshot.sources.antigravityPresent ? (
              <div className="limit-metrics">
                <div className="limit-hero-row">
                  <span className="limit-hero">{formatCompactTokens(agTotal)}</span>
                  <small className="limit-hero-sub">tokens · últimas 24 h</small>
                </div>
                {agTotal > 0 && (
                  <div className="agent-token-strip" aria-hidden="true">
                    <i style={{ width: `${(ag.todayInputTokens / agTotal) * 100}%` }} />
                  </div>
                )}
                <dl className="agent-token-facts">
                  <div>
                    <dt>Entrada</dt>
                    <dd>{formatCompactTokens(ag.todayInputTokens)}</dd>
                  </div>
                  <div>
                    <dt>Salida</dt>
                    <dd>{formatCompactTokens(ag.todayOutputTokens)}</dd>
                  </div>
                </dl>
                <small className="limit-note">
                  {ag.todaySessions} {ag.todaySessions === 1 ? 'sesión' : 'sesiones'} · Consumo registrado en
                  este equipo
                </small>
              </div>
            ) : (
              !ag.quotas && (
                <p className="agents-empty">No se detectaron datos de Antigravity en este equipo.</p>
              )
            )}
          </section>
        </div>

        <footer className="dialog-actions">
          <DialogDismiss className="button primary">Listo</DialogDismiss>
        </footer>
      </div>
    </Dialog>
  );
}
