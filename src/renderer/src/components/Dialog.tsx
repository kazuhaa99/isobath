import { type ReactNode, type RefObject, useLayoutEffect, useRef } from 'react';

interface Props {
  title: string;
  onCancel: () => void;
  /** На чём стоит фокус при открытии. */
  focus?: RefObject<HTMLElement | null>;
  children: ReactNode;
}

export function Dialog({ title, onCancel, focus, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);

  /* close() до удаления из страницы сам возвращает фокус туда, где он был. */
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    focus?.current?.focus();
    return () => element?.close();
  }, [focus]);

  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <h2>{title}</h2>
      {children}
    </dialog>
  );
}
