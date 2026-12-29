import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@xterm/xterm/css/xterm.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/terminal.css';
import './styles/servers.css';
import './styles/explorer.css';
import './styles/load.css';
import './styles/disk.css';
import './styles/boxes.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { isMac } from './lib/platform';

const root = document.getElementById('root');
if (!root) throw new Error('Нет корневого элемента');
if (isMac) document.documentElement.classList.add('mac');

/* Терминал меряет ширину буквы один раз при открытии, поэтому шрифт должен быть уже загружен. */
const fonts = ['400 13px "IBM Plex Mono"', '500 13px "IBM Plex Mono"'].map((font) => document.fonts.load(font, 'AЖ'));
void Promise.allSettled(fonts).then(() => {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
