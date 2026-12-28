import { bracketMatching, HighlightStyle, StreamLanguage, type StreamParser, syntaxHighlighting } from '@codemirror/language';
import { c, cpp, java, kotlin } from '@codemirror/legacy-modes/mode/clike';
import { css } from '@codemirror/legacy-modes/mode/css';
import { diff } from '@codemirror/legacy-modes/mode/diff';
import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile';
import { go } from '@codemirror/legacy-modes/mode/go';
import { javascript, json, typescript } from '@codemirror/legacy-modes/mode/javascript';
import { lua } from '@codemirror/legacy-modes/mode/lua';
import { nginx } from '@codemirror/legacy-modes/mode/nginx';
import { perl } from '@codemirror/legacy-modes/mode/perl';
import { powerShell } from '@codemirror/legacy-modes/mode/powershell';
import { properties } from '@codemirror/legacy-modes/mode/properties';
import { python } from '@codemirror/legacy-modes/mode/python';
import { ruby } from '@codemirror/legacy-modes/mode/ruby';
import { rust } from '@codemirror/legacy-modes/mode/rust';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { standardSQL } from '@codemirror/legacy-modes/mode/sql';
import { toml } from '@codemirror/legacy-modes/mode/toml';
import { html, xml } from '@codemirror/legacy-modes/mode/xml';
import { yaml } from '@codemirror/legacy-modes/mode/yaml';
import { EditorState } from '@codemirror/state';
import { EditorView, highlightSpecialChars, lineNumbers } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { useLayoutEffect, useRef } from 'react';

const MODES: [RegExp, StreamParser<unknown>][] = ([
  [/(^|\/)(nginx|sites-(available|enabled)|conf\.d)\/.*|nginx.*\.conf$/i, nginx],
  [/\.ya?ml$/i, yaml],
  [/\.(json|map|webmanifest)$/i, json],
  [/\.[cm]?jsx?$/i, javascript],
  [/\.[cm]?tsx?$/i, typescript],
  [/\.(css|scss|less)$/i, css],
  [/\.(html?|vue|svelte)$/i, html],
  [/\.(xml|svg|plist)$/i, xml],
  [/\.toml$/i, toml],
  [/\/dockerfile[^/]*$|\.dockerfile$/i, dockerFile],
  [/\.(sh|bash|zsh|profile)$|\/\.?(bashrc|bash_\w+|zshrc|profile|crontab)$/i, shell],
  [/\.(ini|conf|cfg|cnf|properties|service|timer|socket|desktop|list)$|\/(sshd?_config|\.gitconfig|\.editorconfig)$/i, properties],
  [/\.py$/i, python],
  [/\.rb$|\/(gemfile|rakefile)$/i, ruby],
  [/\.go$/i, go],
  [/\.rs$/i, rust],
  [/\.sql$/i, standardSQL],
  [/\.lua$/i, lua],
  [/\.(pl|pm)$/i, perl],
  [/\.ps[md]?1$/i, powerShell],
  [/\.(diff|patch)$/i, diff],
  [/\.[ch]$/i, c],
  [/\.(cpp|cc|hpp|cxx)$/i, cpp],
  [/\.java$/i, java],
  [/\.kts?$/i, kotlin],
] as [RegExp, StreamParser<unknown>][]);

/** Первые строки помогают там, где у файла нет расширения. */
export function modeOf(path: string, text: string): StreamParser<unknown> | null {
  if (/^#!.*\b(ba|z|da|k)?sh\b/.test(text)) return shell as StreamParser<unknown>;
  if (/^#!.*\bpython/.test(text)) return python as StreamParser<unknown>;
  return MODES.find(([pattern]) => pattern.test(path))?.[1] ?? null;
}

/* Цвета – классами, сами значения лежат в tokens.css. */
const colours = HighlightStyle.define([
  { tag: [tags.keyword, tags.atom, tags.propertyName, tags.attributeName, tags.tagName, tags.definition(tags.propertyName)], class: 't-key' },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], class: 't-str' },
  { tag: [tags.comment, tags.meta], class: 't-com' },
  { tag: [tags.number, tags.bool, tags.unit], class: 't-num' },
  { tag: tags.inserted, class: 't-str' },
  { tag: tags.deleted, class: 't-num' },
]);

/** Просмотр текста. Рисуются только видимые строки, поэтому большой файл не тормозит. */
export function CodeView({ path, text, label }: { path: string; text: string; label: string }) {
  const place = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const shown = useRef('');

  useLayoutEffect(() => {
    if (!place.current) return undefined;
    const mode = modeOf(path, text);
    const editor = new EditorView({
      parent: place.current,
      state: EditorState.create({
        doc: text,
        extensions: [
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          EditorState.phrases.of({ 'Control character': 'Невидимый символ' }),
          EditorView.contentAttributes.of({ tabindex: '0', 'aria-label': label }),
          lineNumbers(),
          highlightSpecialChars(),
          bracketMatching(),
          syntaxHighlighting(colours),
          mode ? StreamLanguage.define(mode) : [],
        ],
      }),
    });
    view.current = editor;
    shown.current = text;
    return () => {
      view.current = null;
      editor.destroy();
    };
    /* Продолжение файла дописывает следующий эффект: пересоздавать просмотр ради него нельзя, собьётся прокрутка. */
  }, [path, label]);

  useLayoutEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const { length } = editor.state.doc;
    const before = shown.current;
    if (text === before) return;
    shown.current = text;
    /* Дописываем только новое: прочитанное и прокрутка остаются на месте. */
    if (text.startsWith(before)) editor.dispatch({ changes: { from: length, insert: text.slice(before.length) } });
    else editor.dispatch({ changes: { from: 0, to: length, insert: text } });
  }, [text]);

  return <div className="code" ref={place} />;
}
