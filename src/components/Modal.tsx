import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  title: string;
  description?: string;
  icon?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  labelledBy?: string;
  /** Écran large (lecteur vidéo) : le modal de base est étroit. */
  size?: 'large';
}

export function Modal({
  title,
  description,
  icon,
  onClose,
  children,
  footer,
  size,
}: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = `modal-${title.replace(/\s+/g, '-').toLowerCase()}`;
  // `onClose` change d'identité à chaque rendu du dialogue (fonction
  // définie dans le composant parent) : on la lit au moment du clavier
  // sans faire de ce rappel une dépendance de l'effet.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Focalisation au **montage** uniquement. Avec `onClose` en dépendance,
  // chaque frappe dans un champ (rendu → nouvel `onClose` → nouvel effet)
  // volait le focus30 ms plus tard vers le premier champ : dans la
  // connexion Telegram, les chiffres du numéro atterrissaient dans l'API ID.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    const timer = window.setTimeout(() => {
      const target = panelRef.current?.querySelector<HTMLElement>(
        'input, select, textarea, button[data-autofocus]',
      );
      target?.focus();
    }, 30);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <div
      className="overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={`modal${size === 'large' ? ' modal--large' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        ref={panelRef}
      >
        <div className="modal__head">
          {icon ? <span className="modal__icon">{icon}</span> : null}
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 className="modal__title" id={titleId}>
              {title}
            </h2>
            {description ? <p className="modal__desc">{description}</p> : null}
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Fermer"
            style={{ marginTop: -2 }}
          >
            <X size={15} />
          </button>
        </div>
        <div className="modal__body">{children}</div>
        {footer ? <div className="modal__foot">{footer}</div> : null}
      </div>
    </div>
  );
}
