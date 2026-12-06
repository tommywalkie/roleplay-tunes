import { CircleAlert, CircleCheck, Info } from 'lucide-react';
import { createContext, useCallback, useContext, type ReactNode } from 'react';
import { Slide, toast as show, ToastContainer } from 'react-toastify';
import { Icon } from './ui';

/** `success` confirms what the user just did; `error` says what failed; `info` the rest. */
export type ToastTone = 'info' | 'success' | 'error';

type Push = (text: string, tone?: ToastTone) => void;

const ToastContext = createContext<Push>(() => {});

const ICONS = { info: Info, success: CircleCheck, error: CircleAlert } as const;
const TONES = { info: 'text-ink-2', success: 'text-ok', error: 'text-danger' } as const;

/**
 * Short messages at the top right, above every dialog and menu (react-toastify). The same
 * message twice is shown once; an error stays a little longer than a confirmation.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const push = useCallback<Push>((text, tone = 'info') => {
    show(text, {
      // The text is the id: a message already on screen is not stacked again.
      toastId: `${tone}:${text}`,
      type: tone === 'info' ? 'default' : tone,
      autoClose: tone === 'error' ? 7000 : 4000,
      icon: <Icon icon={ICONS[tone]} className={TONES[tone]} />,
      role: tone === 'error' ? 'alert' : 'status',
    });
  }, []);

  return (
    <ToastContext.Provider value={push}>
      {children}
      <ToastContainer
        position="top-right"
        theme="dark"
        transition={Slide}
        limit={4}
        newestOnTop
        closeOnClick
        pauseOnFocusLoss={false}
        hideProgressBar
        className="app-toasts"
        toastClassName="app-toast"
      />
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
