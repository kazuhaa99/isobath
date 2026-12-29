# Тестовый SSH-сервер. Слушает только 127.0.0.1, настоящих данных внутри нет.
FROM debian:bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends openssh-server sudo git vim-tiny vim htop procps less locales \
 && sed -i 's/^# *\(ru_RU.UTF-8\|en_US.UTF-8\)/\1/' /etc/locale.gen && locale-gen \
 && rm -rf /var/lib/apt/lists/* /etc/ssh/ssh_host_* \
 && useradd -m -s /bin/bash -G sudo deploy \
 && useradd -m -s /bin/bash guest \
 && echo 'deploy:pristan-7' | chpasswd && echo 'guest:gost-7' | chpasswd \
 && mkdir -p /run/sshd

COPY files.sh /tmp/files.sh
RUN sh /tmp/files.sh && rm /tmp/files.sh

# Заглушка: настоящий PowerShell весит сотни мегабайт, а проверяем только то, что его предлагают открыть.
RUN printf '#!/bin/sh\necho "PowerShell 7 (заглушка)"\nexec sh\n' > /usr/local/bin/pwsh && chmod +x /usr/local/bin/pwsh

COPY sshd_config /etc/ssh/sshd_config
COPY start.sh /start.sh
CMD ["sh", "/start.sh"]
