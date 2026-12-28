import type { FileContent, TextEncoding, TextPart } from '../../shared/files';

/** Вид картинки по первым байтам. Расширению верить нельзя. */
export function imageType(head: Buffer): string | null {
  const ascii = (from: number, to: number): string => head.toString('latin1', from, to);
  if (head.length < 12) return null;
  if (ascii(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (/^GIF8[79]a/.test(ascii(0, 6))) return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (ascii(4, 8) === 'ftyp' && /^avi[fs]$/.test(ascii(8, 12))) return 'image/avif';
  if (ascii(0, 2) === 'BM' && head.readUInt32LE(6) === 0) return 'image/bmp';
  if (head.readUInt32BE(0) === 0x00000100 && head.readUInt16LE(4) > 0 && head.readUInt16LE(4) < 64) return 'image/x-icon';
  return null;
}

/** Сколько байтов в конце относится к букве, которая не поместилась целиком. */
function cutLetter(bytes: Buffer): number {
  for (let back = 1; back <= Math.min(3, bytes.length); back += 1) {
    const byte = bytes[bytes.length - back] ?? 0;
    if ((byte & 0xc0) === 0x80) continue;
    const length = byte >= 0xf0 ? 4 : byte >= 0xe0 ? 3 : byte >= 0xc0 ? 2 : 1;
    return length > back ? back : 0;
  }
  return 0;
}

/** Кодировка текста или null, если это не текст. */
export function detectText(bytes: Buffer, whole: boolean): TextEncoding | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes.includes(0)) return null;
  const body = whole ? bytes : bytes.subarray(0, bytes.length - cutLetter(bytes));
  let odd = 0;
  for (const byte of body.subarray(0, 64 * 1024)) if (byte < 32 && !(byte >= 7 && byte <= 13) && byte !== 27) odd += 1;
  if (odd > Math.min(body.length, 64 * 1024) / 100) return null;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(body);
    return 'utf-8';
  } catch {
    /* В русских файлах без UTF-8 почти всегда Windows-1251. */
    return 'windows-1251';
  }
}

/** Байты в текст. Недочитанную букву оставляем следующему куску. */
export function decodePart(bytes: Buffer, from: number, ended: boolean, encoding: TextEncoding): TextPart {
  const cut = ended ? 0 : encoding === 'utf-8' ? cutLetter(bytes) : encoding === 'utf-16le' ? bytes.length % 2 : 0;
  const body = bytes.subarray(0, bytes.length - cut);
  /* Метку порядка байтов убираем только в начале файла. */
  const text = new TextDecoder(encoding, { ignoreBOM: from > 0 }).decode(body);
  return { text, next: ended ? null : from + body.length };
}

export function readContent(bytes: Buffer, ended: boolean): FileContent {
  const type = imageType(bytes);
  if (type) return ended ? { kind: 'image', type, bytes: new Uint8Array(bytes) } : { kind: 'large-image' };
  const encoding = detectText(bytes, ended);
  return encoding ? { kind: 'text', encoding, ...decodePart(bytes, 0, ended, encoding) } : { kind: 'binary' };
}
