'use client';

import {
  createContext,
  useContext,
  useState,
  useCallback,
  useMemo,
  type ReactNode,
} from 'react';
import { CheckCircle, AlertCircle, Info, X } from 'lucide-react';

// ============================================================================
// Types
// ============================================================================

interface ToastOptions {
  duration?: number;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastMessage {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
  actionLabel?: string;
  onAction?: () => void;
  /** True while the exit animation plays, before the toast unmounts. */
  closing?: boolean;
}

interface ToastContextType {
  showToast: (
    message: string,
    type: 'success' | 'error' | 'info',
    options?: ToastOptions,
  ) => void;
}

interface ToastProviderProps {
  children: ReactNode;
}

// ============================================================================
// Constants
// ============================================================================

const TOAST_DURATION = 3000;

/* Exit is 150ms (duration-150 below, same as --duration-quick): quicker than the 250ms enter. */
const TOAST_EXIT_MS = 150;

const TOAST_STYLES: Record<
  ToastMessage['type'],
  { bg: string; border: string; text: string; icon: string }
> = {
  success: {
    bg: 'bg-success/10',
    border: 'border-success/30',
    text: 'text-foreground',
    icon: 'text-success',
  },
  error: {
    bg: 'bg-destructive/10',
    border: 'border-destructive/30',
    text: 'text-foreground',
    icon: 'text-destructive',
  },
  info: {
    bg: 'bg-muted',
    border: 'border-border',
    text: 'text-foreground',
    icon: 'text-muted-foreground',
  },
};

// ============================================================================
// Context
// ============================================================================

const ToastContext = createContext<ToastContextType | undefined>(undefined);

// ============================================================================
// Toast Component
// ============================================================================

function ToastIcon({ type }: { type: ToastMessage['type'] }) {
  const iconClass = `size-5 ${TOAST_STYLES[type].icon}`;
  
  switch (type) {
    case 'success':
      return <CheckCircle className={iconClass} />;
    case 'error':
      return <AlertCircle className={iconClass} />;
    case 'info':
      return <Info className={iconClass} />;
  }
}

function Toast({
  toast,
  onDismiss,
}: {
  toast: ToastMessage;
  onDismiss: (id: string) => void;
}) {
  const styles = TOAST_STYLES[toast.type];

  return (
    <div
      role="alert"
      // Closing toasts must not take clicks or keyboard activation (a second
      // Enter on "Batalkan" would run the action twice).
      inert={toast.closing}
      className={`
        relative overflow-hidden rounded-xl border bg-background shadow-md
        ${styles.border} ${styles.text}
        ${
          toast.closing
            ? 'pointer-events-none animate-out fade-out-0 slide-out-to-bottom-1 fill-mode-forwards duration-150 ease-out'
            : 'animate-in fade-in-0 slide-in-from-bottom-2 duration-250 ease-out'
        }
      `}
    >
      <div className={`absolute inset-0 pointer-events-none ${styles.bg}`} />
      <div className="relative z-10 flex items-center gap-3 px-4 py-3">
        <ToastIcon type={toast.type} />
        <p className="flex-1 text-sm font-medium">{toast.message}</p>
        {toast.actionLabel && toast.onAction ? (
          <button
            type="button"
            onClick={() => {
              if (toast.closing) return;
              toast.onAction?.();
              onDismiss(toast.id);
            }}
            className="h-8 shrink-0 rounded-lg border bg-background px-3 text-xs font-medium transition-transform outline-none active:scale-[0.98] focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {toast.actionLabel}
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => onDismiss(toast.id)}
          className={`
            flex size-8 items-center justify-center rounded-lg transition-colors
            hover:bg-black/5 dark:hover:bg-white/10
            focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2
          `}
          aria-label="Tutup notifikasi"
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}

function ToastContainer({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Notifications"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm"
    >
      {toasts.map((toast) => (
        <Toast key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

// ============================================================================
// Provider
// ============================================================================

export function ToastProvider({ children }: ToastProviderProps) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismissToast = useCallback((id: string) => {
    // Play the exit, then unmount. A second dismiss (timer after a manual
    // close) is a no-op because the toast is already closing or gone.
    setToasts((prev) =>
      prev.map((toast) =>
        toast.id === id && !toast.closing ? { ...toast, closing: true } : toast,
      ),
    );
    setTimeout(() => {
      setToasts((prev) => prev.filter((toast) => toast.id !== id));
    }, TOAST_EXIT_MS);
  }, []);

  const showToast = useCallback(
    (message: string, type: 'success' | 'error' | 'info', options?: ToastOptions) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      const newToast: ToastMessage = {
        id,
        message,
        type,
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
      };

      setToasts((prev) => [...prev, newToast]);

      setTimeout(() => {
        dismissToast(id);
      }, options?.duration ?? TOAST_DURATION);
    },
    [dismissToast]
  );

  // Stable across toast state changes, so consumers of useToast do not
  // re-render every time a toast appears or closes.
  const value = useMemo<ToastContextType>(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </ToastContext.Provider>
  );
}

// ============================================================================
// Hook
// ============================================================================

export function useToast(): ToastContextType {
  const context = useContext(ToastContext);
  if (context === undefined) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
}
