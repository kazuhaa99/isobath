import { describe, expect, it } from 'vitest';
import type { Container } from '../../src/shared/containers';
import { parseContainers, parsePorts, parseUsage } from '../../src/main/ssh/containers';
import { explainGit, parseDetails, parseRepos, withoutSecrets } from '../../src/main/ssh/git';
import { cleanLog, describeContainer, timeWords } from '../../src/renderer/src/containers/status';

const ID = 'a'.repeat(64);

describe('контейнеры', () => {
  it('читает список, а предупреждения Docker пропускает', () => {
    const [web, ...rest] = parseContainers(`WARNING: что-то\n${ID}\trunning\tshop-web-1\tshop:4.12\tUp 3 hours (healthy)\t0.0.0.0:8080->80/tcp, [::]:8080->80/tcp, 5432/tcp\tshop`);
    expect(rest).toEqual([]);
    expect(web).toMatchObject({ name: 'shop-web-1', state: 'running', health: 'healthy', exitCode: null, since: '3 hours', ports: ['8080 → 80'], project: 'shop' });
    expect(parseContainers(`${ID}\texited\tjob\tjob\tExited (1) 2 days ago\t\t`)[0]).toMatchObject({ exitCode: 1, since: '2 days', project: null, ports: [] });
    expect(parseContainers('$(rm)\trunning\ta\tb\tUp\t\t')).toEqual([]);
  });

  it('порты: закрытые снаружи отмечены, внутренние не показаны', () => {
    expect(parsePorts('127.0.0.1:5432->5432/tcp, 0.0.0.0:53->53/udp, 9000/tcp')).toEqual(['только сервер: 5432', '53 udp']);
    expect(parsePorts('')).toEqual([]);
  });

  it('нагрузка: незнакомое остаётся неизвестным', () => {
    expect(parseUsage(`${ID}\t150.5%\t12.5MiB / 1.9GiB`).get(ID)).toEqual({ cpu: 1.505, memory: 13107200 });
    expect(parseUsage(`${ID}\t--\t-- / --`).get(ID)).toEqual({ cpu: null, memory: null });
  });

  it('состояние словами', () => {
    const box = (change: Partial<Container>): Container => ({ id: ID, name: 'a', image: 'b', state: 'running', health: null, exitCode: null, since: '', ports: [], project: null, cpu: null, memory: null, ...change });
    expect(describeContainer(box({ since: '3 hours' }))).toEqual({ mood: 'good', title: 'Работает', note: '3 часа' });
    expect(describeContainer(box({ health: 'unhealthy' })).mood).toBe('bad');
    expect(describeContainer(box({ state: 'exited', exitCode: 1, since: '2 days' }))).toEqual({ mood: 'bad', title: 'Упал с кодом 1', note: '2 дня назад' });
    expect(describeContainer(box({ state: 'exited', exitCode: 137 })).title).toBe('Остановлен');
    expect([timeWords('About a minute'), timeWords('Less than a second'), timeWords('чушь')]).toEqual(['минуту', 'меньше секунды', '']);
  });

  it('журнал без цветов и управляющих знаков', () => {
    expect(cleanLog('\u001b[31mошибка\u001b[0m\r\nдальше\u0007')).toBe('ошибка\nдальше');
  });
});

describe('git', () => {
  it('читает репозитории и прячет токен', () => {
    const [shop, foreign, empty] = parseRepos([
      'repo\t/srv/shop', '# branch.oid abc', '# branch.head main', '# branch.upstream origin/main', '# branch.ab +1 -3', 'changed\t2', 'last\tabc1234\t1700000000\tАнна\t\tПравки\tс табуляцией', 'remote\thttps://anna:ghp_secret@github.com/a/shop.git',
      'repo\t/srv/чужой', "bad\tfatal: detected dubious ownership in repository at '/srv/чужой'", 'repo\t/srv/новый', '# branch.head (detached)', 'changed\t0', 'remote\t',
    ].join('\n'));
    expect(shop).toMatchObject({ branch: 'main', ahead: 1, behind: 3, changed: 2, remote: 'https://github.com/a/shop.git', problem: null, last: { author: 'Анна', at: 1.7e12, subject: 'Правки\tс табуляцией' } });
    expect(foreign?.problem).toBe('foreign');
    expect(empty).toMatchObject({ branch: null, ahead: 0, behind: 0, last: null, remote: null });
    expect(withoutSecrets("fatal: unable to access 'https://x:tok@host/a'")).toBe("fatal: unable to access 'https://host/a'");
  });

  it('читает историю и изменения', () => {
    expect(parseDetails('abc\t1700000000\tАнна\tHEAD -> main, origin/main, origin/HEAD\tПервый\n\n\0\n M app.js\n?? новый файл.txt\n')).toEqual({
      commits: [{ hash: 'abc', at: 1.7e12, author: 'Анна', subject: 'Первый', refs: ['HEAD -> main', 'origin/main'] }],
      changes: [{ code: ' M', path: 'app.js' }, { code: '??', path: 'новый файл.txt' }],
    });
  });

  it('объясняет отказ', () => {
    expect(explainGit('hint: x\nfatal: Not possible to fast-forward, aborting.')).toContain('Ветки разошлись');
    expect(explainGit('git@github.com: Permission denied (publickey).')).toContain('нужен ключ или токен');
    expect(explainGit('fatal: странное')).toBe('Git отказал: fatal: странное');
  });
});
