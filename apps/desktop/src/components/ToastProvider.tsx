import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

export type ToastTone = 'success' | 'warning' | 'error' | 'info';

export interface ToastInput {
  tone: ToastTone;
  title: string;
  detail?: string;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

interface ToastItem extends ToastInput {
  id: string;
}

interface ToastContextValue {
  pushToast: (toast: ToastInput) => void;
  dismissToast: (id: string) => void;
}

const NOOP_TOAST: ToastContextValue = {
  pushToast: () => undefined,
  dismissToast: () => undefined,
};

const ToastContext = createContext<ToastContextValue>(NOOP_TOAST);

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}

const TONE_STYLES: Record<ToastTone, { box: string; icon: ReactNode }> = {
  success: {
    box: 'border-[#45B692]/55 bg-[#182B26] text-[#F5F5F6]',
    icon: <CheckCircle2 className="h-4 w-4 shrink-0 text-[#45B692]" aria-hidden="true" />,
  },
  warning: {
    box: 'border-[#E0AF5A]/55 bg-[#2E2618] text-[#F5F5F6]',
    icon: <AlertTriangle className="h-4 w-4 shrink-0 text-[#E0AF5A]" aria-hidden="true" />,
  },
  error: {
    box: 'border-[#F36C70]/60 bg-[#351B1E] text-[#F5F5F6]',
    icon: <XCircle className="h-4 w-4 shrink-0 text-[#F36C70]" aria-hidden="true" />,
  },
  info: {
    box: 'border-[#434754] bg-[#202229] text-[#F5F5F6]',
    icon: <Info className="h-4 w-4 shrink-0 text-[#7DC8F0]" aria-hidden="true" />,
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timers = useRef<Record<string, number>>({});

  const dismissToast = useCallback((id: string) => {
    const timer = timers.current[id];
    if (timer !== undefined) {
      window.clearTimeout(timer);
      delete timers.current[id];
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (input: ToastInput) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => {
        const duplicate = prev.some(
          (item) => item.tone === input.tone && item.title === input.title && item.detail === input.detail,
        );
        if (duplicate) return prev;
        const next = [...prev, { ...input, id }];
        return next.slice(-3);
      });
      const autoMs = input.durationMs ?? (input.tone === 'error' ? 7500 : 4500);
      if (autoMs > 0) {
        timers.current[id] = window.setTimeout(() => {
          dismissToast(id);
        }, autoMs);
      }
    },
    [dismissToast],
  );

  const value = useMemo(() => ({ pushToast, dismissToast }), [pushToast, dismissToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <section
        aria-live="polite"
        aria-label="Workspace notifications"
        className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2"
      >
        {toasts.map((toast) => {
          const style = TONE_STYLES[toast.tone];
          return (
            <div
              key={toast.id}
              className={`ws-modal-enter pointer-events-auto flex items-start justify-between gap-2.5 rounded-xl border p-3 shadow-xl ${style.box}`}
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <div className="mt-0.5">{style.icon}</div>
                <div className="min-w-0">
                  <p className="text-[12px] font-semibold text-[#F5F5F6]">{toast.title}</p>
                  {toast.detail && (
                    <p className="mt-0.5 break-words text-[11px] text-[#A5A8B1]">{toast.detail}</p>
                  )}
                  {toast.actionLabel && toast.onAction && (
                    <button
                      type="button"
                      onClick={() => {
                        toast.onAction?.();
                        dismissToast(toast.id);
                      }}
                      className="ws-btn mt-1.5 min-h-8 rounded-md border border-[#434754] bg-[#17191E] px-2.5 text-[11px] font-medium text-[#F5F5F6] hover:bg-[#272A34]"
                    >
                      {toast.actionLabel}
                    </button>
                  )}
                </div>
              </div>
              <button
                type="button"
                aria-label={`Dismiss notification ${toast.title}`}
                onClick={() => dismissToast(toast.id)}
                className="ws-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#A5A8B1] hover:bg-[#272A34] hover:text-[#F5F5F6]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </section>
    </ToastContext.Provider>
  );
}
