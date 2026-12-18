import { ReactNode, useEffect, useRef } from 'react';
import { Button } from './Button';

interface DialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  variant?: 'dialog' | 'sheet';
}

export const OverlayDialog = ({
  open,
  title,
  onClose,
  children,
  variant = 'dialog',
}: DialogProps) => {
  const ref = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', 'true');
      }
    } else if (!open && dialog.open) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      className={`mmw-dialog ${variant === 'sheet' ? 'mmw-dialog--sheet' : ''}`}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="mmw-dialog-inner">
        <div className="mmw-dialog-header">
          <h2>{title}</h2>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label={`Cerrar ${title}`}>
            Cerrar
          </Button>
        </div>
        <div className="mmw-dialog-body">{children}</div>
      </div>
    </dialog>
  );
};
