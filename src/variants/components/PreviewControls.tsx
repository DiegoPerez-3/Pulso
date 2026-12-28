import { useState } from 'react';
import {
  ArrowUpRight,
  FoldVertical,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';

interface PreviewControlsProps {
  muted: boolean;
  paused: boolean;
  systemReduced: boolean;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onReset: () => void;
}

export function PreviewControls({
  muted,
  paused,
  systemReduced,
  onToggleMute,
  onTogglePause,
  onReset,
}: PreviewControlsProps) {
  const [collapsed, setCollapsed] = useState(false);
  const motionLabel = systemReduced
    ? 'Movimiento reducido del sistema'
    : paused
      ? 'Reanudar movimiento'
      : 'Pausar movimiento';
  const collapseLabel = collapsed ? 'Mostrar controles de la demo' : 'Ocultar controles de la demo';
  return (
    <nav className="preview-controls" data-collapsed={collapsed} aria-label="Controles de la demo">
      <div className="preview-controls-body" id="preview-controls-body" hidden={collapsed}>
        <a className="preview-app-link" href="/">
          Abrir Pulso <ArrowUpRight size={13} aria-hidden="true" />
        </a>
        <button
          type="button"
          onClick={onToggleMute}
          aria-pressed={!muted}
          aria-label="Sonido"
          title={muted ? 'Activar sonido' : 'Silenciar sonido'}
        >
          {muted ? <VolumeX /> : <Volume2 />}
        </button>
        <button
          type="button"
          onClick={onTogglePause}
          disabled={systemReduced}
          aria-label={motionLabel}
          title={motionLabel}
        >
          {paused ? <Play /> : <Pause />}
        </button>
        <button type="button" onClick={onReset} aria-label="Restablecer demo" title="Restablecer demo">
          <RotateCcw />
        </button>
      </div>
      <button
        type="button"
        onClick={() => setCollapsed(!collapsed)}
        aria-label={collapseLabel}
        title={collapseLabel}
        aria-expanded={!collapsed}
        aria-controls="preview-controls-body"
      >
        {collapsed ? <SlidersHorizontal /> : <FoldVertical />}
      </button>
    </nav>
  );
}
