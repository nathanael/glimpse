import { useEffect } from 'react';

// Bottom toast for bulk actions: acts immediately, offers Undo (and optional extra actions) for a few seconds.
// toast: { message, detail?, onUndo?, actions?: [{ label, onClick }] }
export default function UndoToast({ toast, onDismiss, isDesktop }) {
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(onDismiss, toast.detail ? 10000 : 8000);
    return () => clearTimeout(timer);
  }, [toast, onDismiss]);

  if (!toast) return null;

  const buttons = [
    ...(toast.actions || []),
    ...(toast.onUndo ? [{ label: 'Undo', onClick: toast.onUndo }] : []),
  ];

  return (
    <div className={`lr-toast ${isDesktop ? '' : 'lr-toast-mobile'}${toast.detail ? ' lr-toast-detail' : ''}`} role="status">
      <span className="lr-toast-text">
        <span>{toast.message}</span>
        {toast.detail && <span className="lr-toast-sub">{toast.detail}</span>}
      </span>
      {buttons.length > 0 && (
        <span className="lr-toast-btns">
          {buttons.map((b) => (
            <button
              key={b.label}
              className="lr-toast-undo"
              onClick={() => {
                b.onClick();
                onDismiss();
              }}
            >
              {b.label}
            </button>
          ))}
        </span>
      )}
    </div>
  );
}
