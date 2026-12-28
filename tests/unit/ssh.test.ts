import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseSshConfig } from '../../src/main/ssh/config';
import { softwareName } from '../../src/main/ssh/connect';
import { describeError } from '../../src/main/ssh/problem';
import { quote, viaSh } from '../../src/main/ssh/quote';
import { parseGpus } from '../../src/main/ssh/gpu';
import { parseDiskParts, parseFacts, parseStats } from '../../src/main/ssh/remote';
import { serverDraft } from '../../src/shared/schema';

describe('экранирование', () => {
  it.each(["won't", '$(rm -rf /)', '`id`', 'a\nb', '"; ls', '-rf', ''])('не выпускает за кавычки: %j', (text) => {
    expect(quote(text).replaceAll(`'\\''`, '')).toMatch(/^'[^']*'$/);
  });
  it('оборачивает скрипт для sh', () => {
    expect(viaSh("echo 'a'")).toBe(`sh -c 'echo '\\''a'\\'''`);
  });
});

describe('ответы сервера', () => {
  it('узнаёт права и PowerShell', () => {
    expect(parseFacts('os=Linux\nuid=1000\ngroups=deploy sudo\nshell=bash\nsudo=1\npwsh=1\n')).toEqual({ os: 'Linux', shell: 'bash', admin: 'sudo', pwsh: true, cores: null, clock: null });
    expect(parseFacts('uid=0\n').admin).toBe('root');
    /* группа есть, а самой программы нет */
    expect(parseFacts('uid=1000\ngroups=sudo\n').admin).toBe('none');
  });

  it('не пускает на экран странные ответы', () => {
    expect(parseFacts('os=<img src=x>\nshell=\u001b[31mbash\n')).toMatchObject({ os: '', shell: 'оболочка' });
    expect(softwareName('SSH-2.0-OpenSSH_9.2p1 Debian-2\r\n')).toBe('OpenSSH 9.2p1');
    expect(softwareName('\u001b[31mчто угодно')).toBe('');
  });

  it('считает процессор между двумя замерами', () => {
    const block = (busy: number, idle: number) => `cpu  ${busy} 0 0 ${idle} 0 0 0 0 0 0\nMemTotal: 1000 kB\nMemAvailable: 400 kB\n/dev/vda1 100 60 30 67% /`;
    const first = parseStats(block(100, 900), null, 1);
    expect(first.stats).toEqual({ at: 1, cpu: null, memory: { total: 1_024_000, used: 614_400 }, disk: { total: 102_400, used: 61_440, free: 30_720 } });
    expect(parseStats(block(125, 975), first.sample, 2).stats.cpu).toBeCloseTo(0.25);
  });

  it('без части данных отвечает «неизвестно», а не ноль', () => {
    expect(parseStats('', null, 1).stats).toEqual({ at: 1, cpu: null, memory: null, disk: null });
  });

  it('читает видеокарты NVIDIA и AMD', () => {
    const lspci = '03:00.0 VGA compatible controller: Advanced Micro Devices, Inc. [AMD/ATI] Navi 31 [Radeon RX 7900 XTX] (rev c8)';
    expect(parseGpus(`nvidia, NVIDIA GeForce RTX 4090, 37, 2048, 24576, 61\namd|${lspci}|5|1073741824|25753026560|44000\n`)).toEqual([
      { name: 'GeForce RTX 4090', load: 0.37, memory: { used: 2 * 1024 ** 3, total: 24 * 1024 ** 3 }, heat: 61 },
      { name: 'Radeon RX 7900 XTX', load: 0.05, memory: { used: 1024 ** 3, total: 25753026560 }, heat: 44 },
    ]);
  });

  it('видеокарта без данных – «неизвестно», а сообщение об ошибке – не видеокарта', () => {
    expect(parseGpus('nvidia, Tesla\u001b T4, [N/A], [N/A], [N/A], [N/A]\namd||||| \n')).toEqual([
      { name: 'Tesla T4', load: null, memory: null, heat: null },
      { name: 'AMD', load: null, memory: null, heat: null },
    ]);
    expect(parseGpus('nvidia, NVIDIA-SMI has failed because it could not communicate with the NVIDIA driver.\n')).toEqual([]);
    expect(parseGpus('')).toEqual([]);
  });

  it('складывает папки по видам и не верит неполным', () => {
    const text = 'ok 100\t/usr\nok 20\t/etc\npart 4\t/var/lib/docker\npart \nok 7\t/var/log\nok 9\t/чужая\n';
    expect(parseDiskParts(text)).toEqual({ system: 120 * 1024, logs: 7 * 1024 });
  });
});

describe('импорт ~/.ssh/config', () => {
  const home = path.resolve('/home/u');
  const read = (text: string) => parseSshConfig(text, home, 'я');

  it('берёт имена, а шаблоны применяет к ним', () => {
    const [web, db] = read('Host web db\n  User deploy\nHost web\n  HostName 192.0.2.1\n  User other\nHost *\n  Port 2222\n  IdentityFile "~/.ssh/my key"\nHost *.internal !x\n  User нет\n');
    expect(web).toEqual({ name: 'web', host: '192.0.2.1', port: 2222, user: 'deploy', keyPath: path.join(home, '.ssh', 'my key'), blocked: null });
    expect(db).toMatchObject({ name: 'db', host: 'db', user: 'deploy' });
  });

  it('не читает блоки Match: в них бывают команды', () => {
    expect(read('Host a\nMatch host a exec "calc.exe"\n  User взломщик\nHost b\n  User b\n')).toMatchObject([{ name: 'a', user: 'я' }, { name: 'b', user: 'b' }]);
  });

  it('помечает подключение через другой сервер', () => {
    expect(read('Host a\n ProxyJump b\nHost c\n ProxyCommand none\n').map(({ blocked }) => blocked !== null)).toEqual([true, false]);
  });

  it('понимает знак равенства, комментарии и пустой файл', () => {
    expect(read('# Host нет\nhost=a\nhostname = 192.0.2.9\nport=99999\n')).toMatchObject([{ name: 'a', host: '192.0.2.9', port: 22 }]);
    expect(read('')).toEqual([]);
  });
});

describe('ошибки', () => {
  it('различают временное и окончательное', () => {
    expect(describeError({ code: 'ECONNREFUSED' }, 2222)).toMatchObject({ kind: 'network', message: expect.stringContaining('2222') });
    expect(describeError({ level: 'client-authentication' }, 22).kind).toBe('stop');
    expect(describeError({ level: 'handshake', message: 'Handshake failed: no matching cipher' }, 22).kind).toBe('stop');
    expect(describeError(null, 22).kind).toBe('network');
  });
});

describe('данные сервера из окна', () => {
  const good = { name: 'web', group: '', host: 'example.com', port: 22, user: 'deploy', auth: 'agent', keyPath: null };
  it('проверяются до сохранения', () => {
    expect(serverDraft.safeParse(good).success).toBe(true);
    for (const bad of [{ host: 'a b' }, { host: 'u@h' }, { host: '' }, { port: 0 }, { user: 'a b' }, { name: 'a\u001b[31m' }, { auth: 'key' }, { extra: 1 }]) {
      expect(serverDraft.safeParse({ ...good, ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
  });
});
