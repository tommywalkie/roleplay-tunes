import { Check, ChevronDown, LoaderCircle, Search, type LucideIcon } from 'lucide-react';
import {
  useEffect,
  useId,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

/** A media query, kept up to date. jsdom has no `matchMedia`: then it never matches. */
export function useMedia(query: string): boolean {
  const [on, setOn] = useState(
    () => typeof window.matchMedia === 'function' && window.matchMedia(query).matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const onChange = () => setOn(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return on;
}

/** Line icons: one size, one stroke, the color of their text. */
export function Icon({ icon: Glyph, className }: { icon: LucideIcon; className?: string }) {
  return <Glyph size={18} strokeWidth={1.5} aria-hidden className={cx('shrink-0', className)} />;
}

const BUTTON_BASE =
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-[10px] text-[14px] leading-5 font-medium ' +
  'transition-[background-color,border-color,color,transform,opacity] duration-150 ease-out ' +
  'active:scale-[0.97] disabled:opacity-45 disabled:active:scale-100';

const BUTTON_VARIANTS = {
  /** The one main action of a view: off-white on the dark surface. */
  primary: 'bg-ink text-deep hover:bg-white',
  secondary: 'border border-line bg-raised text-ink hover:bg-raised-hover',
  ghost: 'text-ink-2 hover:bg-raised hover:text-ink',
  danger: 'text-danger hover:bg-danger/10',
} as const;

const BUTTON_SIZES = {
  /** The usual control, sized for a finger. */
  default: 'h-11 px-4',
  /** A quieter control for a dense bar, such as a menu's footer. */
  small: 'h-9 px-3 text-[13px]',
} as const;

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof BUTTON_VARIANTS;
  size?: keyof typeof BUTTON_SIZES;
  icon?: LucideIcon;
  busy?: boolean;
}

export function Button({
  variant = 'secondary',
  size = 'default',
  icon,
  busy,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || busy}
      className={cx(BUTTON_BASE, BUTTON_VARIANTS[variant], BUTTON_SIZES[size], className)}
      {...rest}
    >
      {busy ? <Icon icon={LoaderCircle} className="animate-spin" /> : icon && <Icon icon={icon} />}
      {children}
    </button>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  /** Accessible name; icon-only buttons always have one. */
  label: string;
  variant?: keyof typeof BUTTON_VARIANTS;
  /**
   * Spins a loader in the icon's place. The button itself never moves: a rotating button
   * would take its hover and focus ring along with it. Unlike `Button`, this does not
   * disable anything — cancelling a load is a legitimate click.
   */
  busy?: boolean;
}

export function IconButton({
  icon,
  label,
  variant = 'ghost',
  busy,
  className,
  type = 'button',
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cx(BUTTON_BASE, BUTTON_VARIANTS[variant], 'size-11', className)}
      {...rest}
    >
      {busy ? <Icon icon={LoaderCircle} className="animate-spin" /> : <Icon icon={icon} />}
    </button>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-[13px] leading-5 text-ink-2">
        {label}
      </label>
      {children(id)}
      {error ? (
        <p className="text-[13px] leading-5 text-danger">{error}</p>
      ) : (
        hint && <p className="text-[13px] leading-5 text-ink-3">{hint}</p>
      )}
    </div>
  );
}

const INPUT =
  'h-11 w-full rounded-[10px] border border-line bg-raised px-3 text-[15px] text-ink ' +
  'placeholder:text-ink-3 transition-colors duration-150 hover:border-line-strong ' +
  'focus:border-line-strong focus:outline-2 focus:outline-offset-0 focus:outline-lamp';

export function TextInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cx(INPUT, className)} {...rest} />;
}

/** The platform's own select (a wheel on phones), dressed like the text fields. */
/**
 * A styled boolean checkbox: a real input (so it stays keyboard- and AT-accessible), visually a
 * bordered box that fills with the accent lamp and a check when on.
 */
export function Checkbox({
  label,
  checked,
  onChange,
  className,
  ...rest
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'checked' | 'onChange'>) {
  return (
    <label
      className={cx(
        'flex w-fit cursor-pointer items-center gap-2 text-[13px] leading-5 text-ink-2',
        className,
      )}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
        {...rest}
      />
      <span
        aria-hidden
        className={cx(
          'flex size-5 shrink-0 items-center justify-center rounded-[6px] border border-line-strong bg-deep text-transparent transition-colors duration-150',
          'peer-checked:border-lamp peer-checked:bg-lamp peer-checked:text-lamp-ink',
          'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-lamp',
        )}
      >
        <Icon icon={Check} className="size-3.5" />
      </span>
      {label}
    </label>
  );
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className="relative block">
      <select className={cx(INPUT, 'appearance-none pr-10', className)} {...rest}>
        {children}
      </select>
      <ChevronDown
        size={18}
        strokeWidth={1.5}
        aria-hidden
        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-3"
      />
    </span>
  );
}

export function SearchField({
  value,
  onChange,
  label,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  className?: string;
}) {
  return (
    <div className={cx('relative', className)}>
      <Icon
        icon={Search}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3"
      />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={label}
        aria-label={label}
        className={cx(INPUT, 'pl-10 [&::-webkit-search-cancel-button]:appearance-none')}
      />
    </div>
  );
}

/** A small set of exclusive choices, shown all at once. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string; icon?: LucideIcon }[];
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="scroll-quiet flex max-w-full gap-1 overflow-x-auto rounded-[12px] border border-line bg-deep p-1 sm:grid sm:auto-cols-fr sm:grid-flow-col sm:overflow-visible"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cx(
            'flex h-9 min-w-fit flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-[8px] px-2 text-[14px] leading-5 sm:min-w-0 sm:flex-none sm:whitespace-normal',
            'transition-[background-color,color] duration-150',
            o.value === value
              ? 'bg-raised text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.08)]'
              : 'text-ink-2 hover:text-ink',
          )}
        >
          {o.icon && <Icon icon={o.icon} className="shrink-0" />}
          <span className="whitespace-nowrap">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/** A volume fader, 0..1. `lit` paints the filled part in the lamp color. */
export function Fader({
  value,
  onChange,
  label,
  lit,
  disabled,
  id,
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  lit?: boolean;
  disabled?: boolean;
  id?: string;
}) {
  const style = {
    '--v': value,
    ...(lit ? { '--fader-fill': 'var(--color-lamp)' } : {}),
  } as CSSProperties;
  return (
    <input
      id={id}
      type="range"
      className={cx('fader', disabled && 'opacity-45')}
      min={0}
      max={1}
      step={0.01}
      value={value}
      disabled={disabled}
      aria-label={label}
      aria-valuetext={`${Math.round(value * 100)}%`}
      onChange={(e) => onChange(Number(e.target.value))}
      style={style}
    />
  );
}

/** Percentage in tabular mono figures, fixed width so rows never shift. */
export function Percent({ value }: { value: number }) {
  return (
    <span className="w-8 shrink-0 text-right font-mono text-[12px] leading-4 text-ink-3 tabular-nums">
      {Math.round(value * 100)}
    </span>
  );
}

/** The signature detail: a small lamp, lit only while something makes sound. */
export function Lamp({ on, className }: { on: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      data-on={on || undefined}
      className={cx(
        'block size-2 shrink-0 rounded-full bg-line-strong transition-colors duration-150 data-[on]:bg-lamp',
        className,
      )}
    />
  );
}

export function Spinner({ label }: { label: string }) {
  return (
    <div role="status" className="flex h-40 items-center justify-center text-ink-3">
      <Icon icon={LoaderCircle} className="animate-spin" />
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: LucideIcon;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-4 rounded-[16px] border border-dashed border-line-strong px-6 py-10">
      <Icon icon={icon} className="text-ink-3" />
      <div className="flex flex-col gap-1">
        <h2 className="text-[16px] leading-6 font-medium text-ink">{title}</h2>
        {body && <p className="max-w-[44ch] text-[14px] leading-5 text-ink-2">{body}</p>}
      </div>
      {action}
    </div>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-[10px] bg-danger/10 px-3 py-2 text-[14px] leading-5 text-danger">
      {children}
    </p>
  );
}
