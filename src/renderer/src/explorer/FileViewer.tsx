import { Download, FileQuestion, Image, KeyRound, LockKeyhole, Terminal, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type Entry, IMAGE_LIMIT } from '../../../shared/files';
import { bytes, shortMoment } from '../lib/format';
import { nameOf, shellPath, visible } from '../lib/paths';
import { CodeView } from './CodeView';
import { RaiseButton } from './Admin';
import { Empty } from './Empty';
import type { Explorer, FileState } from './explorer';
import { iconOf } from './icons';
import { secrecyOf, secretLine } from './secrets';
import { useRows } from './useRows';

interface Props {
  explorer: Explorer;
  file: FileState;
  entry: Entry | null;
  onSuggest: (command: string) => void;
}

export function FileViewer({ explorer, file, entry, onSuggest }: Props) {
  const { path, meta, content, problem, busy } = file;
  const name = nameOf(path);
  const shown = visible(name);
  const Icon = iconOf(entry ?? { name, kind: 'file', link: null, locked: false });
  const download = (
    <button type="button" className="btn small" onClick={() => void explorer.download(path)}>
      <Download className="i" aria-hidden="true" />
      Скачать
    </button>
  );
  const about = meta && [bytes(meta.size), `изменён ${shortMoment(meta.changed)}`, entry && `владелец ${entry.owner}`].filter(Boolean).join(', ');

  return (
    <>
      <div className="view-head">
        <Icon className="i" aria-hidden="true" />
        <h2 className="ellipsis" title={shown}>{shown}</h2>
        {about && <span className="muted num ellipsis">{about}</span>}
        <span className="grow" />
        {meta && content?.kind !== 'binary' && content?.kind !== 'large-image' && download}
      </div>
      <Body explorer={explorer} file={file} broken={entry?.link === 'broken'} name={name} download={download} onSuggest={onSuggest} />
      {content?.kind === 'text' && content.next !== null && meta && (
        <div className="more" role="status">
          <span className="num">{problem ? problem.message : `Показано начало: ${bytes(content.next)} из ${bytes(meta.size)}`}</span>
          <button type="button" className="btn small" disabled={busy} onClick={() => void explorer.readMore()}>
            {busy ? 'Читаю' : 'Загрузить дальше'}
          </button>
        </div>
      )}
    </>
  );
}

function Body({ explorer, file, broken, name, download, onSuggest }: { explorer: Explorer; file: FileState; broken: boolean; name: string; download: React.ReactNode; onSuggest: (command: string) => void }) {
  const { path, meta, content, problem, busy } = file;
  if (!content && problem) {
    if (broken) return <Empty icon={FileQuestion} title="Ссылка ведёт в никуда" text="Файл, на который она указывала, удалён или переименован." />;
    if (problem.code === 'no-access') {
      return (
        <Empty icon={LockKeyhole} title="Нет прав на этот файл" text={`${problem.message} Администратор может открыть его здесь для чтения. Или приложение подставит команду в терминал, а запустите её вы сами.`}>
          <RaiseButton explorer={explorer} busy={explorer.getSnapshot().raising} />
          <button type="button" className="btn" onClick={() => onSuggest(`sudo less -- ${shellPath(path)}`)}>
            <Terminal className="i" aria-hidden="true" />
            Подставить команду
          </button>
        </Empty>
      );
    }
    return (
      <Empty icon={TriangleAlert} bad title="Файл не открылся" text={problem.message}>
        <button type="button" className="btn" onClick={() => explorer.reload()}>
          Повторить
        </button>
      </Empty>
    );
  }
  if (!content) return busy ? <Slow title={`Читаю ${visible(name)}`} /> : null;

  switch (content.kind) {
    case 'binary':
      return (
        <Empty icon={FileQuestion} title="Это не текст и не картинка" text="Такой файл открывает своя программа. Скачайте его, чтобы посмотреть.">
          {download}
        </Empty>
      );
    case 'large-image': {
      const size = meta?.size ?? 0;
      const fits = size <= IMAGE_LIMIT;
      return (
        <Empty icon={Image} title={`Картинка весит ${bytes(size)}`} text={fits ? 'Чтобы показать, её надо прочитать целиком.' : 'Для просмотра здесь она слишком большая. Скачайте её.'}>
          {fits && (
            <button type="button" className="btn" disabled={busy} onClick={() => explorer.readWhole()}>
              {busy ? 'Читаю' : 'Показать'}
            </button>
          )}
          {download}
        </Empty>
      );
    }
    case 'image':
      return <ImageView key={path} type={content.type} data={content.bytes} name={visible(name)} />;
    case 'text': {
      if (!content.text) return <Empty icon={FileQuestion} title="Файл пустой" text="В нём нет ни одного символа." />;
      const secrecy = secrecyOf(name, content.text);
      const old = content.encoding === 'windows-1251' && <p className="note">Файл записан в старой кодировке Windows-1251.</p>;
      if (secrecy === 'values') return <SecretView key={path} text={content.text} />;
      if (secrecy === 'whole') return <Whole key={path} path={path} text={content.text} />;
      return (
        <>
          {old}
          <CodeView path={path} text={content.text} label={visible(name)} />
        </>
      );
    }
  }
}

/** Сообщение о долгом чтении. Быстрое не успевает мелькнуть. */
export function Slow({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="empty slow" role="status">
      <h2>{title}</h2>
      {children}
    </div>
  );
}

function ImageView({ type, data, name }: { type: string; data: Uint8Array<ArrayBuffer>; name: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [size, setSize] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    const next = URL.createObjectURL(new Blob([data], { type }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [data, type]);
  if (broken) return <Empty icon={TriangleAlert} bad title="Картинка повреждена" text="Файл начинается как картинка, но прочитать его не получилось." />;
  return (
    <div className="picture">
      {url && <img src={url} alt={name} draggable={false} onLoad={({ currentTarget: img }) => setSize(`${img.naturalWidth} × ${img.naturalHeight}`)} onError={() => setBroken(true)} />}
      <p className="muted num">{size ?? '\u00a0'}</p>
    </div>
  );
}

const LINE = 24;

/** Имена видны, значения скрыты. Каждое открывается отдельно и снова закрывается при уходе из файла. */
function SecretView({ text }: { text: string }) {
  const lines = useMemo(() => text.split(/\r\n|\n|\r/).map(secretLine), [text]);
  const [shown, setShown] = useState<ReadonlySet<number>>(new Set());
  const area = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLOListElement>(null);
  const { first, last } = useRows(area, box, lines.length, LINE);
  const toggle = (index: number): void => {
    const next = new Set(shown);
    if (!next.delete(index)) next.add(index);
    setShown(next);
  };
  return (
    <div className="secrets" ref={area}>
      <p className="note">В этом файле пароли и ключи, поэтому значения скрыты.</p>
      <ol ref={box} style={{ height: lines.length * LINE }}>
        {lines.slice(first, last).map((line, offset) => {
          const index = first + offset;
          const open = shown.has(index);
          return (
            <li key={index} aria-posinset={index + 1} aria-setsize={lines.length} style={{ transform: `translateY(${index * LINE}px)` }}>
              <span className="n" aria-hidden="true">{index + 1}</span>
              {line.kind === 'plain' ? (
                <span className={/^\s*[#;]/.test(line.text) ? 't-com' : ''}>{line.text}</span>
              ) : (
                <>
                  <span className="t-key">{line.before}</span>
                  <span className={open ? 'value' : 'mask'}>{open ? line.value : '••••••••••••'}</span>
                  <button type="button" className="reveal" aria-label={`${open ? 'Скрыть' : 'Показать'} ${line.before.replace(/[=:]\s*$/, '').trim() || `строку ${index + 1}`}`} onClick={() => toggle(index)}>
                    {open ? 'Скрыть' : 'Показать'}
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Whole({ path, text }: { path: string; text: string }) {
  const [open, setOpen] = useState(false);
  if (open) {
    return (
      <>
        <p className="note with-act">
          Не показывайте этот файл на экране другим.
          <button type="button" className="reveal" onClick={() => setOpen(false)}>
            Скрыть
          </button>
        </p>
        <CodeView path={path} text={text} label={visible(nameOf(path))} />
      </>
    );
  }
  return (
    <Empty icon={KeyRound} title="Содержимое скрыто" text="В таких файлах лежат ключи и пароли. Откройте, если рядом никто не смотрит на экран.">
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        Показать
      </button>
    </Empty>
  );
}
