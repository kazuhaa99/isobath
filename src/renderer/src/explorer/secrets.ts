/** values – скрыты только значения, whole – скрыт весь файл. */
export type Secrecy = 'values' | 'whole' | null;

const VALUES = /^(\.env(?![a-z0-9]).*|\.envrc|.+\.env|\.my\.cnf|\.npmrc|\.pypirc|\.s3cfg|credentials|secrets?\.(ini|conf|properties|ya?ml|toml))$/i;
const WHOLE = /^(id_[a-z0-9_-]+|.+\.(pem|key|ppk|p12|pfx|jks|kdbx)|\.netrc|\.pgpass|\.htpasswd|\.git-credentials|g?shadow-?|wp-config\.php|secrets?\.json|ssh_host_[a-z0-9]+_key)$/i;
const KEY_TEXT = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|^PuTTY-User-Key-File/m;

/** Надо ли прятать содержимое. Смотрим на имя, а закрытый ключ узнаём и по тексту. */
export function secrecyOf(name: string, text: string): Secrecy {
  if (WHOLE.test(name) || KEY_TEXT.test(text.slice(0, 100_000))) return 'whole';
  return VALUES.test(name) ? 'values' : null;
}

export type SecretLine =
  | { kind: 'plain'; text: string }
  | { kind: 'hidden'; before: string; value: string };

/** Скрываем всё, кроме имён, пустых строк и пояснений. Непонятная строка тоже может быть частью пароля. */
export function secretLine(line: string): SecretLine {
  if (!line.trim() || /^\s*\[[^\]]*\]\s*$/.test(line)) return { kind: 'plain', text: line };
  const pair = /^(\s*(?:[#;]\s*)?(?:export\s+)?[\w.-]+\s*[=:]\s*)(.*)$/s.exec(line);
  if (pair) return pair[2] ? { kind: 'hidden', before: pair[1] ?? '', value: pair[2] } : { kind: 'plain', text: line };
  if (/^\s*[#;]/.test(line)) return { kind: 'plain', text: line };
  return { kind: 'hidden', before: '', value: line };
}
