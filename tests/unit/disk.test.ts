import { describe, expect, it } from 'vitest';
import { deniedPath, parseDisks, ScanReader } from '../../src/main/ssh/disk';
import { busiest, parseProcesses } from '../../src/main/ssh/processes';
import { parseClock } from '../../src/main/ssh/remote';
import { aboutOf, categoryOf } from '../../src/renderer/src/disk/known';
import { buildTree, findNode, tilesOf, weight } from '../../src/renderer/src/disk/tree';
import type { ScanEntry } from '../../src/shared/disk';

const MB = 1024 ** 2;

describe('диски и подсчёт', () => {
  it('в списке только настоящие диски, основной первый', () => {
    const text = [
      'tmpfs 800000 1000 799000 /run',
      '/dev/sdb1 524288000 100 200 /data',
      '/dev/sda1 104857600 62914560 41943040 /',
      '/dev/loop3 65536 65536 0 /snap/core/1',
      '/dev/sda15 106858 6186 100672 /boot/efi',
      '/dev/sdb1 524288000 100 200 /mnt/again',
      '/dev/sdc1 524288000 100 200 /media/Мой диск',
    ].join('\n');
    expect(parseDisks(text).map(({ mount }) => mount)).toEqual(['/', '/data', '/media/Мой диск']);
    expect(parseDisks(text)[0]).toEqual({ mount: '/', total: 100 * 1024 ** 3, used: 60 * 1024 ** 3, free: 40 * 1024 ** 3 });
  });

  it('вывод du собирается из любых кусков, перевод строки в имени не ломает разбор', () => {
    const all = Buffer.from('4242 -0\n12\t/a\nb\0' + '3\t/Фото\0' + '20\t/\0');
    for (let cut = 0; cut <= all.length; cut += 1) {
      const reader = new ScanReader();
      expect([...reader.push(all.subarray(0, cut)), ...reader.push(all.subarray(cut))]).toEqual([['/a\nb', 12288], ['/Фото', 3072], ['/', 20480]]);
      expect(reader.pid).toBe(4242);
    }
  });

  it('закрытые папки читаются из ответа du', () => {
    expect(deniedPath("du: cannot read directory '/root': Permission denied")).toBe('/root');
    expect(deniedPath(`du: cannot read directory "/won't": Permission denied`)).toBe("/won't");
    expect(deniedPath(`du: cannot read directory '/a'$'\\n''b': Permission denied`)).toBe('/a\nb');
    expect(deniedPath('du: /root: Permission denied')).toBe('/root');
    expect(deniedPath("du: cannot access '/proc/1': No such file or directory")).toBeNull();
  });
});

describe('карта', () => {
  const entries: ScanEntry[] = [
    ['/usr/lib', 90 * MB], ['/usr', 100 * MB],
    ['/var/lib/docker/overlay2', 300 * MB], ['/var/lib/docker/volumes', 80 * MB], ['/var/lib/docker', 400 * MB],
    ['/var/lib/myapp', 60 * MB], ['/var/lib', 470 * MB],
    ['/var/log/nginx', 30 * MB], ['/var/log', 50 * MB], ['/var', 530 * MB],
    ['/home', 40 * MB], ['/', 700 * MB],
  ];

  it('сумма прямоугольников равна размеру диска: ничего не потеряно и не посчитано дважды', () => {
    const tiles = tilesOf(buildTree(entries, '/'), null);
    expect(tiles.reduce((sum, { size }) => sum + size, 0)).toBe(700 * MB);
    expect(tiles.find(({ path }) => path === '/var/lib/docker/overlay2')).toMatchObject({ name: 'Образы', category: 'docker', size: 300 * MB });
    expect(tiles.find(({ name }) => name === 'Файлы в корне диска')?.size).toBe(30 * MB);
    expect(tiles.some(({ path }) => path === '/var')).toBe(false);
  });

  it('пока подсчёт идёт, видны уже готовые части', () => {
    const root = buildTree(entries.slice(0, 4), '/');
    expect(weight(root)).toBe(480 * MB);
    expect(tilesOf(root, null).map(({ path }) => path)).toEqual(['/var/lib/docker/overlay2', '/usr', '/var/lib/docker/volumes']);
  });

  it('внутрь папки можно войти, остаток показан отдельно', () => {
    const root = buildTree(entries, '/');
    const usr = findNode(root, '/usr');
    expect(tilesOf(root, usr).map(({ name, size }) => [name, size / MB])).toEqual([['lib', 90], ['Файлы и мелкие папки', 10]]);
    expect(findNode(root, '/нет/такой')).toBeNull();
    expect(findNode(buildTree([['/data/a', 1], ['/data', 2]], '/data'), '/data/a')?.size).toBe(1);
  });

  it('объясняем известное и не выдумываем про незнакомое', () => {
    expect(aboutOf('/var/lib/postgresql')).toMatchObject({ clean: 'Нет', category: 'data' });
    expect(aboutOf('/var/lib/postgresql/17/main')).toMatchObject({ name: 'main', clean: 'Нет' });
    expect(aboutOf('/var/lib/myapp').what).toBe('Про эту папку приложение ничего не знает.');
    expect(aboutOf('/strange')).toMatchObject({ clean: 'Сначала разберитесь' });
    expect(categoryOf('/var/log/nginx/old')).toBe('logs');
    expect(aboutOf('/var/lib/docker/volumes').command).toBeUndefined();
  });
});

describe('программы', () => {
  it('доля считается между замерами, одинаковые имена складываются', () => {
    const before = parseProcesses('cpu 100 0 100 800 0 0 0 0\n10 50 node\n11 5 nginx: worker\n12 9 nginx: worker\n13 7 bash');
    const now = parseProcesses('cpu 200 0 200 1600 0 0 0 0\n10 150 node\n11 15 nginx: worker\n12 19 nginx: worker\n13 7 bash\n14 90 new');
    expect(busiest(before, now)).toEqual([
      { name: 'node', count: 1, cpu: 0.1 },
      { name: 'nginx: worker', count: 2, cpu: 0.02 },
    ]);
  });
  it('номер, который достался другой программе, не даёт ложной нагрузки', () => {
    expect(busiest(parseProcesses('cpu 1 0 0 0\n10 5 a'), parseProcesses('cpu 101 0 0 0\n10 90 b'))).toEqual([]);
  });
});

it('часы сервера: пояс и настоящее расхождение', () => {
  const now = 1_798_000_000_000;
  expect(parseClock('1798000001 +0530', now)).toEqual({ zone: 330, skew: 0 });
  expect(parseClock('1798000600 -0300', now)).toEqual({ zone: -180, skew: 600_000 });
  expect(parseClock('', now)).toBeNull();
});
