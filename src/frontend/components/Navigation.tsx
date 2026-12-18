import { useEffect, type Dispatch, type SetStateAction } from 'react';

/**
 * Comportamento compartilhado da gaveta (drawer) de navegação mobile,
 * usado pelo ERP da empresa e pelo Painel do Dono:
 * - Esc fecha a gaveta;
 * - enquanto aberta no mobile (< lg), trava a rolagem do fundo.
 */
export function useDrawerBehavior(
  open: boolean,
  setOpen: Dispatch<SetStateAction<boolean>>,
) {
  useEffect(() => {
    if (!open) return;

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('keydown', onKeyDown);

    const previousOverflow = document.body.style.overflow;
    if (window.innerWidth < 1024) {
      document.body.style.overflow = 'hidden';
    }

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, setOpen]);
}

/** Iniciais do usuário para o avatar (ex.: "Gustavo Cordeiro" -> "GC"). */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0][0] || '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] || '' : '';
  return (first + last).toUpperCase();
}

/** Avatar circular com as iniciais do usuário. */
export function UserAvatar({
  name,
  className = 'bg-blue-600 text-white',
}: {
  name: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold ${className}`}
    >
      {initialsOf(name)}
    </span>
  );
}

/** Foco visível consistente para itens sobre fundo escuro (gaveta/sidebar). */
export const darkFocusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-400';

/** Foco visível consistente para botões sobre fundo claro (barra superior). */
export const lightFocusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1';
