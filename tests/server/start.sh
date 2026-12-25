#!/bin/sh
# Ключ сервера создаётся при первом запуске, поэтому у каждого контейнера он свой.
set -eu
mkdir -p /etc/ssh/keys /etc/ssh/authorized
[ -f /etc/ssh/keys/ssh_host_ed25519_key ] || ssh-keygen -q -t ed25519 -N '' -f /etc/ssh/keys/ssh_host_ed25519_key
[ -z "${AUTHORIZED_KEY:-}" ] || printf '%s\n' "$AUTHORIZED_KEY" > /etc/ssh/authorized/deploy
printf 'LANG=ru_RU.UTF-8\n' > /etc/environment
echo 'export LANG=ru_RU.UTF-8' > /etc/profile.d/lang.sh
exec /usr/sbin/sshd -D -e
