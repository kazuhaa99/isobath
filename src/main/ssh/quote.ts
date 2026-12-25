/** Один аргумент для оболочки POSIX. Внутри одинарных кавычек ничего не раскрывается. */
export const quote = (argument: string): string => `'${argument.replaceAll("'", `'\\''`)}'`;

/** Скрипт через sh, какой бы ни была оболочка пользователя: fish и csh не понимают обычный синтаксис. */
export const viaSh = (script: string): string => `sh -c ${quote(script)}`;
