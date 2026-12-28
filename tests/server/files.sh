#!/bin/sh
# Файлы для проверки проводника: вложенность, трудные имена, большой файл, закрытая папка, 10 000 файлов.
set -eu
site=/var/www/shop
mkdir -p "$site/config/nginx/conf.d" "$site/public/img" "$site/Фото товаров/Зима 2026" "$site/пустая"
printf 'services:\n  web:\n    image: shop-web:4.12\n' > "$site/docker-compose.yml"
printf '# Настройки магазина\nAPP_ENV=production\nDB_PASSWORD=vydumannyy-parol\n# OLD_KEY=staryy-parol\n' > "$site/.env"
printf -- '-----BEGIN OPENSSH PRIVATE KEY-----\nvydumannyy-klyuch\n-----END OPENSSH PRIVATE KEY-----\n' > "$site/config/deploy.pem"
printf '\317\360\350\342\345\362\n' > "$site/config/windows.txt"
printf 'iVBORw0KGgoAAAANSUhEUgAAADAAAAAgCAIAAADbtmxLAAAAPElEQVR42u3OQQ0AIAgAQIqYzD5WsglBTEAGf7DddgEu1s5WQkhISEhISEhISGhY6NzXipCQkJCQ0GeoAKvWzsh3twD5AAAAAElFTkSuQmCC' | base64 -d > "$site/public/img/fon.png"
printf 'server {\n    listen 80;\n}\n' > "$site/config/nginx/conf.d/shop.conf"
printf 'Не удаляйте\n' > "$site/won't delete.txt"
printf 'x' > "$site/Прайс «Зима» 2026.xlsx"
printf 'x' > "$site/двойные \"кавычки\".txt"
printf 'x' > "$site/\$(touch hacked) ; rm -rf.txt"
printf 'x' > "$site/<img src=x onerror=alert(1)>.txt"
printf 'x' > "$site/-rf"
printf 'x' > "$site/$(printf 'перенос\nстроки').txt"
ln -s /etc/hostname "$site/ссылка"
ln -s /нет/такого "$site/битая ссылка"
i=0; while [ $i -lt 90000 ]; do echo "2026-12-20 10:00:00 запрос $i GET /tovar/$i 200"; i=$((i + 1)); done > "$site/big.log"
head -c 65536 /dev/urandom > "$site/public/data.bin"
mkdir -p /var/www/many && cd /var/www/many && seq -f 'file-%05g.txt' 1 10000 | xargs touch
chown -R deploy:deploy /var/www
mkdir -p /srv/closed && echo secret > /srv/closed/file && chmod 700 /srv/closed
