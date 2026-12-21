/** Small shared UI primitives: chips, fields, searchable select, modal, banners. */
import { cloneElement, isValidElement, useEffect, useId, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { IconAlert, IconCheck, IconX } from './icons';

export function StatusChip({ label, state, title, onClick }: {
  label: string; state: 'ok' | 'off' | 'warn' | 'busy'; title?: string; onClick?: () => void;
}) {
  const stateText = state === 'ok' ? 'connected' : state === 'busy' ? 'working…' : state === 'warn' ? 'needs setup' : 'not connected';
  const inner = (<><span className="chip-dot" aria-hidden="true" />{label}: {stateText}</>);
  return onClick ? (
    <button type="button" className={`chip chip-${state} chip-btn`} title={title} onClick={onClick}
      aria-label={`${label}: ${stateText}. Open setup.`}>{inner}</button>
  ) : (
    <span className={`chip chip-${state}`} title={title} role="status" aria-label={`${label}: ${stateText}`}>{inner}</span>
  );
}

export function Field({
  label,
  hint,
  children,
  htmlFor,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  htmlFor?: string;
}) {
  const hintId = useId();
  const child = hint && isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, {
        'aria-describedby': [ (children.props as Record<string, unknown>)['aria-describedby'], hintId ].filter(Boolean).join(' '),
      })
    : children;
  return (
    <div className="field">
      <label className="field-label" htmlFor={htmlFor}>{label}</label>
      {child}
      {hint ? <p className="field-hint" id={hintId}>{hint}</p> : null}
    </div>
  );
}

export function Banner({
  kind,
  title,
  children,
  onDismiss,
}: {
  kind: 'warn' | 'error' | 'info' | 'success';
  title: string;
  children?: ReactNode;
  onDismiss?: () => void;
}) {
  return (
    <div className={`banner banner-${kind}`} role={kind === 'error' || kind === 'warn' ? 'alert' : 'status'}>
      <span className="banner-icon" aria-hidden="true">
        {kind === 'success' ? <IconCheck size={18} /> : <IconAlert size={18} />}
      </span>
      <div className="banner-body">
        <strong>{title}</strong>
        {children ? <div>{children}</div> : null}
      </div>
      {onDismiss ? (
        <button type="button" className="icon-btn" onClick={onDismiss} aria-label="Dismiss">
          <IconX size={16} />
        </button>
      ) : null}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty-state">
      <h3>{title}</h3>
      {children}
    </div>
  );
}

export function Spinner({ label }: { label?: string } = {}) {
  return (
    <span className="spinner-wrap" role="status" aria-label={label ?? 'Loading'}>
      <span className="spinner" aria-hidden="true" />
      {label ? <span>{label}</span> : null}
    </span>
  );
}

/**
 * Searchable dropdown: type to filter, click / Enter to pick, but free
 * text is always allowed (repos and branches can be typed by hand when
 * the GitHub lists have not loaded).
 */
export function SearchSelect({
  id,
  label,
  value,
  options,
  placeholder,
  hint,
  onChange,
  onPick,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  options: Array<string | { value: string; label: string }>;
  placeholder?: string;
  hint?: string;
  onChange: (value: string) => void;
  onPick?: (value: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const listId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);

  const norm = useMemo(
    () => options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o)),
    [options],
  );
  const filtered = useMemo(() => {
    const q = value.trim().toLowerCase();
    const list = q
      ? norm.filter((o) => o.value.toLowerCase().includes(q) || o.label.toLowerCase().includes(q))
      : norm;
    return list.slice(0, 50);
  }, [norm, value]);

  useEffect(() => {
    function onDocClick(event: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  function pick(option: { value: string; label: string }) {
    onChange(option.value);
    onPick?.(option.value);
    setOpen(false);
  }

  return (
    <Field label={label} hint={hint} htmlFor={id}>
      <div className="search-select" ref={wrapRef}>
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && filtered[highlight] ? `${listId}-${highlight}` : undefined}
          autoComplete="off"
          spellCheck={false}
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setHighlight(0);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setOpen(true);
              setHighlight((h) => Math.min(h + 1, filtered.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setHighlight((h) => Math.max(h - 1, 0));
            } else if (e.key === 'Enter' && open && filtered[highlight]) {
              e.preventDefault();
              pick(filtered[highlight]);
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
        />
        {open && filtered.length > 0 ? (
          <ul className="search-select-list" id={listId} role="listbox" aria-label={label}>
            {filtered.map((option, index) => (
              <li key={option.value} id={`${listId}-${index}`} role="option" aria-selected={index === highlight}>
                <button
                  type="button"
                  tabIndex={-1}
                  className={index === highlight ? 'search-option highlighted' : 'search-option'}
                  onMouseEnter={() => setHighlight(index)}
                  onClick={() => pick(option)}
                >
                  {option.label}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Field>
  );
}

export function Modal({ title, onClose, children, footer, wide, closeDisabled }: {
  title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean;
  /** While true, Esc/backdrop/X cannot close (e.g. a push is in flight). */
  closeDisabled?: boolean;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(closeDisabled);
  closeRef.current = closeDisabled;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape' && !closeRef.current) onClose();
      if (event.key === 'Tab' && panelRef.current) {
        const focusables = [...panelRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), textarea, select, a[href], [tabindex]:not([tabindex="-1"])')];
        if (focusables.length === 0) return;
        const first = focusables[0]!; const last = focusables[focusables.length - 1]!;
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      previous?.focus?.();
    };
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !closeDisabled && onClose()}>
      <div
        ref={panelRef}
        className={wide ? 'modal modal-wide' : 'modal'}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="modal-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} disabled={closeDisabled} aria-label="Close dialog">
            <IconX size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

export interface Toast {
  id: string;
  kind: 'success' | 'error' | 'info';
  message: string;
}

export function Toasts({ toasts, dismiss }: { toasts: Toast[]; dismiss: (id: string) => void }) {
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.kind}`} role="status">
          <span>{toast.message}</span>
          <button type="button" className="icon-btn" onClick={() => dismiss(toast.id)} aria-label="Dismiss notification">
            <IconX size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
