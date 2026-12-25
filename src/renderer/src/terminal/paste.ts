/**
 * Скопированный с сайта текст может нести невидимые управляющие символы: ими подделывают
 * конец вставки, и команда выполняется сама. Оставляем только табуляцию и переводы строк.
 */
export function cleanPaste(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g, '');
}

/** Перевод строки запускает команду, поэтому такой текст сначала показываем. */
export const needsConfirm = (text: string): boolean => text.includes('\n');

export function pasteLines(text: string): string[] {
  return text.replace(/\n+$/, '').split('\n');
}
