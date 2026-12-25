// Собирает design/isobath-maket.html: один файл, открывается без интернета. Запуск: node design/src/build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url)), rd = f => readFileSync(join(here, f), 'utf8');
const RANGE = { cyrillic: 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116', latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' };
const fonts = [['sans', 'IBM Plex Sans', [400, 500, 600]], ['mono', 'IBM Plex Mono', [400, 500]]].flatMap(([k, n, ws]) => ws.flatMap(w => Object.entries(RANGE).map(([s, r]) => `@font-face{font-family:"${n}";font-weight:${w};src:url(data:font/woff2;base64,${readFileSync(join(here, `vendor/fonts/ibm-plex-${k}-${s}-${w}-normal.woff2`)).toString('base64')}) format("woff2");unicode-range:${r}}`))).join('\n');
const js = ['vendor/d3-array.min.js', 'vendor/d3-contour.min.js', 'vendor/d3-hierarchy.min.js', 'vendor/icons.js', 'data.js', 'app.js'].map(rd).join('\n').replaceAll('</script', '<\\/script');
const html = rd('index.html').replace('/*FONTS*/', () => fonts).replace('/*CSS*/', () => rd('styles.css')).replace('/*JS*/', () => js);
writeFileSync(join(here, '..', 'isobath-maket.html'), html); console.log(Math.round(html.length / 1024) + ' КБ');
