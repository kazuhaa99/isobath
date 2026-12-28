import type { KeyboardEvent } from 'react';

/**
 * Клавиши ряда вкладок: стрелки переходят между ними, Delete закрывает ту, что можно закрыть.
 * Крестик внутри вкладки – только для мыши: вложенная кнопка сбивала бы чтение с экрана.
 */
export function onTabKeys(event: KeyboardEvent<HTMLElement>): void {
  const tabs = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')];
  const at = tabs.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return;
  if (event.key === 'Delete') tabs[at]?.parentElement?.querySelector<HTMLElement>('.x')?.click();
  else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') tabs[(at + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]?.focus();
  else return;
  event.preventDefault();
  event.stopPropagation();
}
