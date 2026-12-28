import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import * as RadixSelect from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';
import { motion } from 'motion/react';
import { statuses, type Status } from './model';
import { useReducedMotionPreference } from './useReducedMotionPreference';
import './select.css';

type Option<T extends string> = {
  value: T;
  label: string;
  tone?: 'success' | 'ice' | 'sand';
};

const tones = {
  Planificado: 'ice',
  'En curso': 'success',
  'En pausa': 'sand',
  Finalizado: 'ice',
  'En desarrollo': 'success',
  'En mantenimiento': 'ice',
  Pausado: 'sand',
} as const;
export const statusOptions: Option<Status>[] = statuses.map((value) => ({
  value,
  label: value,
  tone: tones[value],
}));

type Props<T extends string> = {
  id?: string;
  label: string;
  value: T;
  options: ReadonlyArray<Option<T>>;
  onValueChange: (value: T) => void;
  variant?: 'field' | 'filter' | 'status' | 'menu';
  disabled?: boolean;
};

export function Select<T extends string>({
  id,
  label,
  value,
  options,
  onValueChange,
  variant = 'field',
  disabled = false,
}: Props<T>) {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const tabbingAway = useRef(false);
  const reduced = useReducedMotionPreference();
  const selected = options.find((option) => option.value === value);
  const dialog = trigger?.closest('dialog');
  // A native modal only accepts focus in its own subtree. A block's menu also
  // owns outside-click/blur handling, so its list stays within that menu.
  const portal = dialog ?? (variant === 'menu' ? trigger?.parentElement : undefined);
  const boundary = dialog ?? trigger?.closest<HTMLElement>('.workspace') ?? undefined;
  return (
    <RadixSelect.Root
      disabled={disabled}
      value={value}
      open={open}
      onOpenChange={setOpen}
      onValueChange={(next) => {
        const choice = options.find((option) => option.value === next);
        if (choice) onValueChange(choice.value);
      }}
    >
      <RadixSelect.Trigger
        ref={setTrigger}
        id={id}
        aria-label={label}
        className="select-trigger"
        data-variant={variant}
      >
        {selected?.tone && <i className="select-dot" data-tone={selected.tone} aria-hidden="true" />}
        <span className="select-value">
          <RadixSelect.Value>{selected?.label}</RadixSelect.Value>
        </span>
        <RadixSelect.Icon asChild>
          <ChevronDown className="select-chevron" size={14} aria-hidden="true" />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      <RadixSelect.Portal container={portal}>
        <RadixSelect.Content
          position="popper"
          sideOffset={5}
          align="start"
          collisionPadding={8}
          collisionBoundary={boundary}
          className="select-popup"
          aria-label={label}
          onEscapeKeyDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
          }}
          onKeyDownCapture={(event) => {
            if (event.key !== 'Tab') return;
            // Let the browser perform Tab/Shift+Tab starting at the trigger.
            event.stopPropagation();
            tabbingAway.current = true;
            flushSync(() => setOpen(false));
            trigger?.focus({ preventScroll: true });
          }}
          onKeyDown={(event) => {
            // The option already handled selection. Its destination may now be
            // an editable block; do not insert the confirming keystroke there.
            if (event.key === 'Enter' || event.key === ' ') event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            if (tabbingAway.current || !trigger?.isConnected) event.preventDefault();
            tabbingAway.current = false;
          }}
        >
          <RadixSelect.Viewport className="select-viewport">
            <motion.div
              className="select-enter"
              initial={reduced ? false : { opacity: 0.8, y: -2 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: reduced ? 0 : 0.12,
                ease: [0.22, 0.8, 0.22, 1],
              }}
            >
              {options.map((option) => (
                <RadixSelect.Item
                  value={option.value}
                  key={option.value}
                  textValue={option.label}
                  className="select-option"
                >
                  {option.tone && <i className="select-dot" data-tone={option.tone} aria-hidden="true" />}
                  <RadixSelect.ItemText>{option.label}</RadixSelect.ItemText>
                  <RadixSelect.ItemIndicator className="select-check">
                    <Check size={14} aria-hidden="true" />
                  </RadixSelect.ItemIndicator>
                </RadixSelect.Item>
              ))}
            </motion.div>
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  );
}
