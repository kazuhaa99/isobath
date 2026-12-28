import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebglAddon } from '@xterm/addon-webgl';
import { Terminal } from '@xterm/xterm';
import type { OpenedShell, Result, ServerProgram, TerminalSize } from '../../../shared/ipc';
import { isMac } from '../lib/platform';
import { parseFolder } from './folder';
import { cleanPaste, needsConfirm } from './paste';
import { terminalTheme } from './theme';

/** Где выполняются команды этого терминала. */
export type Place = { kind: 'local' } | { kind: 'server'; serverId: string; program: ServerProgram; /** С какой папки начать. */ folder: string | null };

export type SessionStatus =
  /** Ждёт связи с сервером. */
  | { kind: 'waiting' }
  | { kind: 'opening' }
  | { kind: 'running'; title: string }
  | { kind: 'exited'; title: string; exitCode: number | null }
  /** Связь пропала вместе с оболочкой. */
  | { kind: 'lost' }
  | { kind: 'failed'; message: string };

export interface SearchResult {
  /** Номер текущего совпадения с единицы, 0 – ничего не выбрано. */
  current: number;
  total: number;
}

interface Snapshot {
  status: SessionStatus;
  /** Текст, который ждёт подтверждения перед вставкой. */
  pendingPaste: string | null;
  searchOpen: boolean;
  search: SearchResult;
  /** Оболочка сообщает, в какой она папке. */
  tellsFolder: boolean;
}

const INPUT_CHUNK = 100_000;
const ACK_STEP = 20_000;
const HIGHLIGHT = {
  matchBackground: '#6B4A1E',
  activeMatchBackground: '#E8852B',
  matchOverviewRuler: '#E8852B',
  activeMatchColorOverviewRuler: '#FFFFFF',
};

/* Выключить мышь и вставку в скобках, вернуть курсор и цвет: это могла оставить оборванная программа. */
const RESET_MODES = '\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?2004l\x1b[?1l\x1b[?25h\x1b[0m';

Terminal.strings.promptLabel = 'Ввод команд';
Terminal.strings.tooMuchOutput = 'Слишком много текста, чтобы прочитать вслух. Просмотрите строки вручную.';

/**
 * Один терминал вместе с экраном. Живёт отдельно от React: окно можно свернуть
 * или перенести, а программа внутри и вся история вывода останутся.
 */
export class TerminalSession {
  private readonly term = new Terminal({
    allowProposedApi: true,
    fontFamily: '"IBM Plex Mono", Consolas, monospace',
    /* 13,34 даёт букву шириной ровно 8 точек. Видеокарта округляет ширину вниз, и при 13 буквы слипались бы. */
    fontSize: 13.34,
    lineHeight: 1.15,
    fontWeightBold: 500,
    cursorBlink: false,
    scrollback: 10_000,
    theme: terminalTheme(),
  });
  private readonly fitter = new FitAddon();
  private readonly searcher = new SearchAddon();
  private readonly host = document.createElement('div');
  private readonly observer = new ResizeObserver(() => this.scheduleFit());
  private readonly listeners = new Set<() => void>();
  private snapshot: Snapshot = { status: { kind: 'opening' }, pendingPaste: null, searchOpen: false, search: { current: 0, total: 0 }, tellsFolder: false };
  private id = '';
  private unsubscribe: (() => void)[] = [];
  private frame = 0;
  private unacked = 0;
  private started = false;
  private shellFolder: { host: string; path: string } | null = null;
  /** Текст, который ждёт приглашения оболочки. */
  private pendingInsert: string | null = null;
  private printed = false;
  /** Человек сменил папку в этом терминале. */
  onFolder: ((path: string) => void) | null = null;

  constructor(readonly place: Place) {
    this.host.className = 'term-host';
    this.term.loadAddon(this.fitter);
    this.term.loadAddon(this.searcher);
    this.term.loadAddon(new Unicode11Addon());
    this.term.unicode.activeVersion = '11';
    this.term.onData((data) => this.send(data));
    this.term.onBinary((data) => this.send(data));
    this.term.onResize(({ cols, rows }) => { if (this.running) window.isobath.terminal.resize(this.id, { cols, rows }); });
    this.term.attachCustomKeyEventHandler((event) => this.onKey(event));
    this.term.parser.registerOscHandler(7, (data) => {
      this.folderReported(data);
      return true;
    });
    this.searcher.onDidChangeResults(({ resultIndex, resultCount }) => this.update({ search: { current: resultIndex + 1, total: resultCount } }));
    /* Любая вставка идёт через нашу проверку, в том числе из меню и средств ввода. */
    this.host.addEventListener('paste', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.requestPaste(event.clipboardData?.getData('text/plain') ?? '');
    }, true);
    this.host.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      if (this.term.hasSelection()) this.copy();
      else void this.pasteFromClipboard();
    });
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): Snapshot => this.snapshot;

  attach(container: HTMLElement): () => void {
    container.append(this.host);
    if (!this.term.element) {
      this.term.open(this.host);
      this.useGpu();
    }
    this.fitter.fit();
    this.observer.observe(container);
    if (!this.started) {
      this.started = true;
      void this.start();
    }
    this.term.focus();
    return () => {
      this.observer.disconnect();
      this.host.remove();
    };
  }

  /** Запускает оболочку заново после закрытия или ошибки. */
  restart(): void {
    if (this.snapshot.status.kind === 'opening' || this.running) return;
    this.leaveProgram();
    void this.start();
    this.term.focus();
  }

  /**
   * Связь с сервером появилась. Открываем новую оболочку и отмечаем это в выводе.
   * То, что набиралось до обрыва, не отправляется: ввод без связи отбрасывается сразу.
   */
  serverIsOnline(): void {
    const { kind } = this.snapshot.status;
    if (!this.started || (kind !== 'waiting' && kind !== 'lost')) return;
    if (kind === 'lost') this.term.write('\x1b[90mСвязь восстановлена, это новая оболочка\x1b[0m\r\n');
    void this.start();
  }

  /** Окно закрыли насовсем. */
  dispose(): void {
    this.unsubscribe.forEach((off) => off());
    if (this.running) window.isobath.terminal.close(this.id);
    this.id = '';
    this.observer.disconnect();
    this.term.dispose();
    this.host.remove();
  }

  focus(): void {
    this.term.focus();
  }

  copy(): void {
    const text = this.term.getSelection();
    if (!text) return;
    void window.isobath.clipboard.writeText(text);
    this.term.clearSelection();
  }

  async pasteFromClipboard(): Promise<void> {
    const result = await window.isobath.clipboard.readText();
    if (result.ok) this.requestPaste(result.value);
  }

  confirmPaste(): void {
    const text = this.snapshot.pendingPaste;
    this.update({ pendingPaste: null });
    if (text) this.term.paste(text);
  }

  cancelPaste(): void {
    this.update({ pendingPaste: null });
  }

  /** Программа на весь экран, например vim: подставлять туда текст нельзя. */
  get busyScreen(): boolean {
    return this.term.buffer.active.type === 'alternate';
  }

  /** Набирает команду, но не запускает её. Enter нажимает человек. */
  insert(command: string): void {
    const text = command.replace(/\p{Cc}/gu, '');
    if (this.running && this.printed) this.send(text);
    else {
      this.pendingInsert = text;
      /* Необычное приглашение можем не узнать, поэтому долго не ждём. */
      setTimeout(() => this.flushInsert(true), 2500);
    }
    this.term.focus();
  }

  openSearch(): void {
    this.update({ searchOpen: true });
  }

  closeSearch(): void {
    this.searcher.clearDecorations();
    this.update({ searchOpen: false, search: { current: 0, total: 0 } });
    this.term.focus();
  }

  find(query: string, direction: 'next' | 'previous' | 'typing'): void {
    if (!query) {
      this.searcher.clearDecorations();
      this.update({ search: { current: 0, total: 0 } });
      return;
    }
    const options = { decorations: HIGHLIGHT, incremental: direction === 'typing' };
    if (direction === 'next') this.searcher.findNext(query, options);
    else this.searcher.findPrevious(query, options);
  }

  private get running(): boolean {
    return this.snapshot.status.kind === 'running';
  }

  private async start(): Promise<void> {
    this.unsubscribe.forEach((off) => off());
    if (this.snapshot.tellsFolder) this.update({ tellsFolder: false });
    const id = crypto.randomUUID();
    this.id = id;
    this.unacked = 0;
    this.shellFolder = null;
    this.printed = false;
    let ended = false;
    this.unsubscribe = [
      window.isobath.terminal.onData((from, data) => { if (from === id) this.print(id, data); }),
      window.isobath.terminal.onExit((from, { exitCode, lost }) => {
        if (from !== id) return;
        ended = true;
        const { status } = this.snapshot;
        if (lost) {
          this.leaveProgram();
          this.update({ status: { kind: 'lost' }, pendingPaste: null });
        } else {
          this.update({ status: { kind: 'exited', title: status.kind === 'running' ? status.title : '', exitCode }, pendingPaste: null });
        }
      }),
    ];
    this.update({ status: { kind: 'opening' }, pendingPaste: null });

    const size = { cols: this.term.cols, rows: this.term.rows };
    const result = await this.open(id, size);
    if (this.id !== id) return;
    if (!result.ok) {
      this.update({ status: result.error.code === 'offline' ? { kind: 'waiting' } : { kind: 'failed', message: result.error.message } });
      return;
    }
    const { title, windowsBuild } = result.value;
    if (windowsBuild) this.term.options.windowsPty = { backend: 'conpty', buildNumber: windowsBuild };
    if (ended) return;
    this.update({ status: { kind: 'running', title } });
    /* Пока оболочка запускалась, окно могли растянуть. */
    if (size.cols !== this.term.cols || size.rows !== this.term.rows) {
      window.isobath.terminal.resize(id, { cols: this.term.cols, rows: this.term.rows });
    }
  }

  /**
   * Приводит экран в порядок после оборванной программы. Из полноэкранного режима выходим,
   * только если он включён: иначе та же команда вернула бы курсор на старое место, поверх вывода.
   */
  private leaveProgram(): void {
    this.term.write('', () => {
      const full = this.term.buffer.active.type === 'alternate';
      this.term.write(`${full ? '\x1b[?1049l' : ''}${RESET_MODES}\r\n`);
    });
  }

  private open(id: string, size: TerminalSize): Promise<Result<OpenedShell>> {
    const { place } = this;
    if (place.kind === 'local') return window.isobath.terminal.openLocal(id, size);
    return window.isobath.terminal.openServer(id, place.serverId, place.program, size, place.folder);
  }

  private print(id: string, data: string): void {
    this.term.write(data, () => {
      if (this.id !== id) return;
      this.printed = true;
      this.flushInsert();
      this.unacked += data.length;
      if (this.unacked < ACK_STEP) return;
      window.isobath.terminal.ack(id, this.unacked);
      this.unacked = 0;
    });
  }

  /** Подставляем, когда оболочка напечатала приглашение: раньше текст смешался бы с приветствием. */
  private flushInsert(force = false): void {
    if (this.pendingInsert === null || !this.running) return;
    const { active } = this.term.buffer;
    const line = active.getLine(active.baseY + active.cursorY)?.translateToString(true, 0, active.cursorX) ?? '';
    if (!force && !/[$#%>❯]\s*$/.test(line)) return;
    this.send(this.pendingInsert);
    this.pendingInsert = null;
  }

  /**
   * Первая папка новой оболочки – не команда человека, поэтому за ней не идём.
   * Другое имя сервера значит, что внутри терминала зашли ещё куда-то: там свои папки.
   */
  private folderReported(data: string): void {
    const next = parseFolder(data);
    if (!next) return;
    const before = this.shellFolder;
    if (before && before.host !== next.host) return;
    this.shellFolder = next;
    if (!this.snapshot.tellsFolder) this.update({ tellsFolder: true });
    if (before && before.path !== next.path) this.onFolder?.(next.path);
  }

  private send(data: string): void {
    if (!this.running) return;
    for (let i = 0; i < data.length; i += INPUT_CHUNK) window.isobath.terminal.input(this.id, data.slice(i, i + INPUT_CHUNK));
  }

  private requestPaste(raw: string): void {
    const text = cleanPaste(raw);
    if (!text || !this.running) return;
    if (needsConfirm(text)) this.update({ pendingPaste: text });
    else this.term.paste(text);
  }

  /** Возвращает false, когда клавишу обработали сами и в оболочку она не идёт. */
  private onKey(event: KeyboardEvent): boolean {
    if (event.type !== 'keydown') return true;
    const ctrl = event.ctrlKey && !event.altKey && !event.metaKey;
    const own = (action: () => void): false => {
      event.preventDefault();
      action();
      return false;
    };
    if (ctrl && event.shiftKey && event.code === 'KeyF') return own(() => this.openSearch());
    if (ctrl && event.shiftKey && event.code === 'KeyC') return own(() => this.copy());
    if (ctrl && event.shiftKey && event.code === 'KeyV') return own(() => void this.pasteFromClipboard());
    if (event.shiftKey && !event.ctrlKey && event.code === 'Insert') return own(() => void this.pasteFromClipboard());
    /* На Mac копируют и вставляют через Cmd, это делает меню «Правка». Ctrl+C и Ctrl+V целиком достаются оболочке. */
    if (isMac) return event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && event.code === 'KeyF' ? own(() => this.openSearch()) : true;
    /* Ctrl+C копирует выделенное, а без выделения прерывает программу. */
    if (ctrl && !event.shiftKey && event.code === 'KeyC' && this.term.hasSelection()) return own(() => this.copy());
    /* В vim и похожих программах Ctrl+V – их собственная команда, там вставка через Ctrl+Shift+V. */
    if (ctrl && !event.shiftKey && event.code === 'KeyV' && this.term.buffer.active.type === 'normal') {
      return own(() => void this.pasteFromClipboard());
    }
    return true;
  }

  private scheduleFit(): void {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => { if (this.host.isConnected) this.fitter.fit(); });
  }

  /** Рисуем видеокартой, а если она недоступна, xterm сам остаётся на обычной отрисовке. */
  private useGpu(): void {
    try {
      const gpu = new WebglAddon();
      gpu.onContextLoss(() => gpu.dispose());
      this.term.loadAddon(gpu);
    } catch {
      /* обычная отрисовка уже работает */
    }
  }

  private update(change: Partial<Snapshot>): void {
    this.snapshot = { ...this.snapshot, ...change };
    this.listeners.forEach((listener) => listener());
  }
}
