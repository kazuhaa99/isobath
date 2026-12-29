import type { Client } from 'ssh2';
import type { Gpu } from '../../shared/servers';
import { viaSh } from './quote';

/*
 * Отдельно от остальных показателей: если драйвер видеокарты завис, процессор и память это не остановит.
 * Без видеокарты команда сразу завершается. Файлы AMD читаем из /sys, программа для них не нужна.
 */
const GPUS = `
: isobath gpus
export LC_ALL=C PATH="$PATH:/usr/bin:/sbin:/usr/sbin:/usr/lib/wsl/lib"
nvidia=; amd=
command -v nvidia-smi >/dev/null 2>&1 && nvidia=1
for card in /sys/class/drm/card[0-9]*/device/gpu_busy_percent; do [ -r "$card" ] && amd=1; done
[ -n "$nvidia$amd" ] || exit 0
limit=; command -v timeout >/dev/null 2>&1 && limit="timeout 10"
while :; do
  [ -n "$nvidia" ] && $limit nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits 2>/dev/null | sed "s/^/nvidia, /"
  [ -n "$amd" ] && for card in /sys/class/drm/card[0-9]*/device; do
    [ -r "$card/gpu_busy_percent" ] || continue
    name=$(cat "$card/product_name" 2>/dev/null)
    [ -n "$name" ] || name=$(lspci -s "$(basename "$(readlink -f "$card")")" 2>/dev/null)
    heat=$(cat "$card"/hwmon/hwmon*/temp1_input 2>/dev/null | head -n1)
    echo "amd|$name|$(cat "$card/gpu_busy_percent" 2>/dev/null)|$(cat "$card/mem_info_vram_used" 2>/dev/null)|$(cat "$card/mem_info_vram_total" 2>/dev/null)|$heat"
  done
  echo .
  sleep 5
done`;

const MAX_GPUS = 32;
/** Пустое поле и «[N/A]» – это «неизвестно», а не ноль. */
const number = (text: string | undefined): number | null => (text && /^\d+(\.\d+)?$/.test(text.trim()) ? Number(text) : null);

function describe(name: string, maker: string, load: number | null, used: number | null, total: number | null, heat: number | null): Gpu {
  /* lspci пишет «… Navi 31 [Radeon RX 7900 XTX] (rev c8)»: человеку нужно то, что в последних скобках. */
  const model = (/^[\da-f:.]+ .*\[([^\]]+)\][^[\]]*$/i.exec(name)?.[1] ?? name).replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/^NVIDIA\s+/, '').trim().slice(0, 60);
  return {
    name: model || maker,
    load: load === null ? null : Math.min(1, load / 100),
    memory: total && used !== null ? { used: Math.min(used, total), total } : null,
    heat: heat === null ? null : Math.round(heat),
  };
}

export function parseGpus(block: string): Gpu[] {
  const MB = 1024 ** 2;
  const scaled = (value: number | null, by: number): number | null => (value === null ? null : value * by);
  return block.split('\n').flatMap((line): Gpu[] => {
    if (line.startsWith('nvidia, ')) {
      const parts = line.split(', ');
      if (parts.length !== 6) return [];
      const [, name = '', load, used, total, heat] = parts;
      return [describe(name, 'NVIDIA', number(load), scaled(number(used), MB), scaled(number(total), MB), number(heat))];
    }
    if (line.startsWith('amd|')) {
      const parts = line.split('|');
      if (parts.length !== 6) return [];
      const [, name = '', load, used, total, heat] = parts;
      return [describe(name, 'AMD', number(load), number(used), number(total), scaled(number(heat), 1 / 1000))];
    }
    return [];
  }).slice(0, MAX_GPUS);
}

/** Видеокарты раз в пять секунд. Если их нет, слушатель один раз получит пустой список. */
export function watchGpus(client: Client, listener: (gpus: Gpu[]) => void): void {
  client.exec(viaSh(GPUS), (error, channel) => {
    if (error) return;
    let buffer = '';
    let heard = false;
    channel.setEncoding('utf8');
    channel.stderr.resume();
    channel.on('data', (chunk: string) => {
      buffer += chunk;
      for (let end = buffer.search(/^\.\n/m); end >= 0; end = buffer.search(/^\.\n/m)) {
        heard = true;
        listener(parseGpus(buffer.slice(0, end)));
        buffer = buffer.slice(end + 2);
      }
      if (buffer.length > 16_384) buffer = '';
    });
    channel.on('exit', (code: number | null) => { if (code === 0 && !heard) listener([]); });
  });
}
