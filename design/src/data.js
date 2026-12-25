/* Выдуманные данные макета. Ни один сервер отсюда не существует. */
const CATS = {
  system: { name: 'Система', color: 'var(--c-system)', ink: '#fff' },
  docker: { name: 'Docker', color: 'var(--c-docker)', ink: '#fff' },
  data: { name: 'Данные', color: 'var(--c-data)', ink: '#12212E' },
  logs: { name: 'Журналы', color: 'var(--c-logs)', ink: '#12212E' },
  home: { name: 'Домашние папки', color: 'var(--c-home)', ink: '#fff' },
  unseen: { name: 'Нет доступа', color: '#93A4B1', ink: '#12212E' },
};

const SERVERS = [
  { group: 'Рабочие', id: 'web-01', note: 'Сайт и магазин', addr: 'deploy@192.0.2.11', key: 'uN4xq8Vb0Zc7RkT2mJdYw5HsLfPa9GeXo1iQ3nBtCzE', on: 'ok', ping: 24, cpu: 18, mem: 62, total: 100, d: { system: 9.2, docker: 31.4, data: 12.8, logs: 5.9, home: 2.1, unseen: 1.1 } },
  { group: 'Рабочие', id: 'db-01', note: 'База данных', addr: 'deploy@192.0.2.12', key: 'Kp2sW9aLrE6yVt0MhXqBn4ZdGj8UfCo7TiRk5NwYb1A', on: 'ok', ping: 26, cpu: 41, mem: 78, total: 500, d: { system: 8, docker: 0, data: 318, logs: 22, home: 4 } },
  { group: 'Рабочие', id: 'mail-01', note: 'Почта', addr: 'admin@192.0.2.15', key: 'c3JmH7vQxD1oPz8LnTe5WyAu6SkBg2FiRr9XhM4tNsU', on: 'off', since: 'Не в сети', last: 'Данные от 23 декабря, 18:40', cpu: 7, mem: 44, total: 60, d: { system: 7.5, docker: 0, data: 21, logs: 3.2, home: 1 } },
  { group: 'Тестовые', id: 'stage', note: 'Проверка перед выкладкой', addr: 'deploy@198.51.100.20', key: 'Zb5TgY1nQw8RsKe3VxLa7MuCd9JhPf0OiXt4WzNq6Gk', on: 'ok', ping: 31, cpu: 4, mem: 35, total: 80, d: { system: 7, docker: 52, data: 3, logs: 9.5, home: 1 } },
  { group: 'Тестовые', id: 'backup', note: 'Резервные копии', addr: 'backup@198.51.100.30', key: 'q0WmRt6YzXc2VbNh5LpKs8JgFd3AeUi9OoTy7QnMx4B', on: 'lost', cpu: 2, mem: 21, total: 1000, d: { system: 6, docker: 0, data: 604, logs: 2, home: 1 } },
];

const DISK = {
  used: 62.5, total: 100,
  hidden: [['/root', 'домашняя папка администратора'], ['/var/lib/private', 'закрытые данные служб'], ['/lost+found', 'обломки после сбоя диска']],
  tree: [
    { cat: 'docker', kids: [
      { path: '/var/lib/docker/overlay2', name: 'Образы', gb: 18.6, own: 'root', what: 'Слои образов, из которых запускаются контейнеры.', can: 'Частично', why: 'Образы, которыми никто не пользуется, можно удалить командой docker image prune -a. Саму папку руками не трогайте: контейнеры перестанут запускаться.',
        kids: [['shop-web', 6.2], ['postgres:17', 4.1], ['node:22', 3.9], ['redis:8', 1.3], ['Без имени, 7 шт.', 3.1]] },
      { path: '/var/lib/docker/volumes', name: 'Тома', gb: 9.1, own: 'root', what: 'Постоянные данные контейнеров: файлы, загруженные через сайт, и кеш.', can: 'Нет', why: 'Здесь лежат данные, которых нет больше нигде. Удаление тома нельзя отменить.', kids: [['shop_uploads', 6.4], ['shop_cache', 1.9], ['shop_search', 0.8]] },
      { path: '/var/lib/docker/containers', name: 'Журналы контейнеров', gb: 3.7, own: 'root', what: 'Вывод контейнеров, который копится без ограничения.', can: 'Да', why: 'Старые записи не нужны для работы. Лучше задать предел размера в настройках Docker, тогда папка не вырастет снова.', kids: [['shop-web', 2.8], ['shop-db', 0.6], ['shop-cache', 0.3]] },
    ] },
    { cat: 'data', kids: [
      { path: '/var/lib/postgresql', name: 'База данных', gb: 8.3, own: 'postgres', what: 'Файлы базы PostgreSQL: заказы, товары, покупатели.', can: 'Нет', why: 'Удаление любого файла отсюда повредит базу. Чтобы уменьшить её, удаляйте лишние записи внутри самой базы.', kids: [['base', 7.1], ['pg_wal', 1.0], ['прочее', 0.2]] },
      { path: '/var/www', name: 'Файлы сайта', gb: 4.5, own: 'deploy', what: 'Страницы, картинки и код сайта.', can: 'Частично', why: 'Сам сайт нужен. Старый архив backup-2026-12-20.tar.gz на 1,2 ГБ можно скачать и удалить.', kids: [['shop/public', 2.6], ['shop/backup…tar.gz', 1.2], ['shop/node_modules', 0.7]] },
    ] },
    { cat: 'system', kids: [
      { path: '/usr', name: 'Программы', gb: 6.6, own: 'root', what: 'Установленные программы и библиотеки.', can: 'Нет', why: 'Без этих файлов сервер не запустится. Лишние программы удаляют через apt, а не вручную.', kids: [['lib', 3.9], ['share', 1.6], ['bin', 1.1]] },
      { path: '/opt', name: 'Доп. программы', gb: 1.7, own: 'root', what: 'Программы, поставленные отдельно от системы.', can: 'Частично', why: 'Сначала выясните, что из этого ещё запущено.', kids: [] },
      { path: '/boot', name: 'Ядро', gb: 0.9, own: 'root', what: 'Ядро и загрузчик.', can: 'Нет', why: 'Без них сервер не включится.', kids: [] },
    ] },
    { cat: 'logs', kids: [
      { path: '/var/log/nginx', name: 'Журналы сайта', gb: 3.4, own: 'www-data', what: 'Кто и когда открывал страницы сайта, и какие были ошибки.', can: 'Да', why: 'Сжатые файлы старше месяца обычно не нужны. Файл access.log сейчас используется, его не удаляйте.', kids: [['access.log', 1.9], ['access.log.1', 1.1], ['error.log', 0.4]] },
      { path: '/var/log/journal', name: 'Журнал системы', gb: 2.5, own: 'root', what: 'События самой системы: запуск служб, входы, сбои.', can: 'Да', why: 'Старые записи убирает команда journalctl --vacuum-time=30d.', kids: [] },
    ] },
    { cat: 'home', kids: [
      { path: '/home', name: 'Папки людей', gb: 2.1, own: 'разные', what: 'Личные папки пользователей сервера.', can: 'Спросите владельца', why: 'Что здесь нужно, знает только хозяин папки.', kids: [['deploy', 1.7], ['olga', 0.4]] },
    ] },
  ],
};
/* порядок, в котором du успевает досчитать папки */
const DU_ORDER = ['/boot', '/opt', '/home', '/usr', '/var/log/nginx', '/var/log/journal', '/var/www', '/var/lib/docker/containers', '/var/lib/postgresql', '/var/lib/docker/volumes', '/var/lib/docker/overlay2'];

const D = (name, kids, extra) => ({ name, kids: kids || [], ...extra });
const TREE = D('/', [
  D('etc', [D('nginx', [D('sites-enabled')]), D('ssh'), D('systemd')]),
  D('home', [D('deploy'), D('olga')]),
  D('root', [], { lock: true }),
  D('srv'),
  D('usr', [D('bin'), D('lib'), D('share')]),
  D('var', [D('lib', [D('docker'), D('postgresql'), D('private', [], { lock: true })]), D('log', [D('nginx')]), D('www', [D('shop', [D('config'), D('public'), D('Фото товаров')])])]),
]);

const PLACES = [
  ['settings-2', 'Настройки сайта', '/etc/nginx'],
  ['globe', 'Файлы сайта', '/var/www/shop'],
  ['scroll-text', 'Журналы', '/var/log'],
  ['database', 'Базы данных', '/var/lib/postgresql'],
  ['container', 'Контейнеры', '/var/lib/docker'],
  ['key-round', 'Ключи', '/home/deploy/.ssh'],
];

const NOTES = {
  '/': 'Корень диска. Всё, что есть на сервере, лежит внутри.',
  '/etc': 'Настройки системы и программ.',
  '/etc/nginx': 'Настройки nginx – программы, которая отдаёт сайт посетителям.',
  '/var': 'Данные, которые меняются во время работы: сайты, базы, журналы.',
  '/var/www': 'Сайты этого сервера.',
  '/var/www/shop': 'Файлы сайта shop. Отсюда его видят посетители.',
  '/var/log': 'Журналы: что происходило на сервере и какие были ошибки.',
  '/home': 'Личные папки пользователей сервера.',
};
const f = (name, size, when, own, icon) => ({ name, size, when, own: own || 'deploy', icon: icon || 'file' });
const FILES = {
  '/var/www/shop': [
    f('.env', '412 Б', '2 дек. 11:08', 'deploy', 'file-lock'),
    f('backup-2026-12-20.tar.gz', '1,2 ГБ', '20 дек. 03:00', 'deploy', 'file-archive'),
    f('docker-compose.yml', '1,1 КБ', '14 дек. 16:22', 'deploy', 'file-code'),
    f('Прайс «Зима» 2026.xlsx', '86 КБ', '19 дек. 10:41', 'olga', 'file-spreadsheet'),
    f("won't delete.txt", '2 КБ', '3 ноя. 09:15', 'olga', 'file-text'),
  ],
  '/etc/nginx': [f('mime.types', '5,2 КБ', '8 окт. 12:00', 'root', 'file-text'), f('nginx.conf', '1,5 КБ', '14 дек. 16:30', 'root', 'file-code')],
  '/var/log': [f('auth.log', '3,8 МБ', 'сегодня 15:40', 'root', 'file-text'), f('syslog', '12 МБ', 'сегодня 15:42', 'root', 'file-text')],
};
const WHEN = { etc: '14 дек. 16:30', nginx: '14 дек. 16:30', config: '14 дек. 16:22', public: '21 дек. 12:04', 'Фото товаров': '18 дек. 17:55', www: '2 дек. 11:02', log: 'сегодня 00:00' };

const TEXTS = {
  'docker-compose.yml': `# Магазин: сайт, база и кеш
services:
  web:
    image: shop-web:4.12
    restart: unless-stopped
    ports:
      - "8080:80"
    env_file: .env
    volumes:
      - uploads:/app/uploads
    depends_on:
      - db
      - cache

  db:
    image: postgres:17
    restart: unless-stopped
    volumes:
      - /var/lib/postgresql:/var/lib/postgresql/data

  cache:
    image: redis:8
    command: redis-server --maxmemory 256mb

volumes:
  uploads:
    name: shop_uploads`,
  'nginx.conf': `user www-data;
worker_processes auto;

events {
    worker_connections 1024;
}

http {
    include mime.types;
    sendfile on;
    # Картинки храним в браузере посетителя месяц
    server {
        listen 80;
        server_name shop.example;
        root /var/www/shop/public;

        location / {
            proxy_pass http://127.0.0.1:8080;
        }
    }
}`,
  '.env': `# Настройки магазина
APP_ENV=production
APP_URL=https://shop.example
DB_PASSWORD=maket-ne-nastoyashchiy
SESSION_SECRET=maket-tozhe-vydumano
SMTP_USER=shop@shop.example`,
  "won't delete.txt": 'Не удаляйте папку «Фото товаров», из неё берёт картинки прайс.\nОльга',
};
const HINTS = { '/': 'весь диск', '/etc': 'настройки', '/home': 'папки людей', '/root': 'администратор', '/srv': 'пусто', '/usr': 'программы', '/var': 'данные', '/var/log': 'журналы', '/var/www': 'сайты', '/var/lib': 'базы, Docker' };
