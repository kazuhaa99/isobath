const PROGRAMS: [RegExp, string][] = [
  [/^(postgres|postmaster)/, 'база данных PostgreSQL'],
  [/^(mysqld|mariadbd)/, 'база данных MySQL'],
  [/^mongod/, 'база данных MongoDB'],
  [/^redis/, 'быстрая база в памяти'],
  [/^clickhouse/, 'база данных ClickHouse'],
  [/^(nginx|apache2|httpd|caddy|haproxy|traefik)/, 'отдаёт страницы посетителям'],
  [/^(node|npm|bun|deno)/, 'программа на JavaScript'],
  [/^(python|gunicorn|uvicorn|celery)/, 'программа на Python'],
  [/^php/, 'программа на PHP'],
  [/^java/, 'программа на Java'],
  [/^(dockerd|containerd|runc)/, 'запускает контейнеры'],
  [/^sshd/, 'подключения по SSH'],
  [/^systemd-journal/, 'пишет журнал системы'],
  [/^systemd/, 'управляет службами'],
  [/^(cron|crond|atd)$/, 'задания по расписанию'],
  [/^(apt|apt-get|dpkg|yum|dnf|unattended-upgr)/, 'ставит обновления'],
  [/^(rsync|tar|gzip|xz|zstd)/, 'копирует или сжимает файлы'],
  [/^du$/, 'считает размеры папок, в том числе для карты диска'],
  [/^(kworker|ksoftirqd|rcu_|migration|kswapd)/, 'работа самой системы'],
];

/** Простое объяснение программы. Пусто, если её не знаем. */
export const programNote = (name: string): string => PROGRAMS.find(([pattern]) => pattern.test(name))?.[1] ?? '';
