/** Один аргумент для оболочки POSIX. Внутри одинарных кавычек ничего не раскрывается. */
export const quote = (argument: string): string => `'${argument.replaceAll("'", `'\\''`)}'`;

/**
 * Папка для команды, которую разбирает оболочка пользователя. fish понимает кавычки по-своему,
 * и имя папки вроде «\\'; команда» могло бы выполниться. Поэтому имя едет в base64: в нём нет особых знаков.
 * Буква x в конце сохраняет переводы строк, которые иначе отрезала бы подстановка.
 */
export const decodeInto = (name: string, value: string): string => `${name}=$(echo ${Buffer.from(value).toString('base64')} | base64 -d; echo x); ${name}=\${${name}%x}`;

export const shellIn = (folder: string): string => viaSh(`${decodeInto('d', folder)}; cd -- "$d"; exec "\${SHELL:-/bin/sh}" -l`);

/** Скрипт через sh, какой бы ни была оболочка пользователя: fish и csh не понимают обычный синтаксис. */
export const viaSh = (script: string): string => `sh -c ${quote(script)}`;
