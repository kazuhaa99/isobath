import { File, FileArchive, FileCode, FileImage, FileLock, FileSpreadsheet, FileText, FileX, Folder, LockKeyhole, type LucideIcon } from 'lucide-react';
import type { Entry } from '../../../shared/files';
import { secrecyOf } from './secrets';

const KINDS: [RegExp, LucideIcon][] = [
  [/\.(zip|gz|tgz|bz2|xz|zst|7z|rar|tar|deb|rpm)$/i, FileArchive],
  [/\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i, FileImage],
  [/\.(xlsx?|csv|tsv|ods)$/i, FileSpreadsheet],
  [/\.(ya?ml|json|conf|cnf|ini|toml|js|mjs|cjs|ts|tsx|jsx|css|html?|xml|php|py|rb|go|rs|java|c|h|cpp|sh|bash|zsh|sql|ps1|lua|pl)$|^(dockerfile|makefile)$/i, FileCode],
  [/\.(txt|md|log|doc|docx|pdf|rtf)$/i, FileText],
];

export function iconOf({ name, kind, link, locked }: Pick<Entry, 'name' | 'kind' | 'link' | 'locked'>): LucideIcon {
  if (link === 'broken') return FileX;
  if (locked) return LockKeyhole;
  if (kind === 'folder') return Folder;
  if (secrecyOf(name, '')) return FileLock;
  return KINDS.find(([pattern]) => pattern.test(name))?.[1] ?? File;
}
