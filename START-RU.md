# SEO Inspector · запуск на сервере

Архив содержит исходники всего проекта. Этот сценарий запускает публичную форму с собственным API и воркером. Для отдельной административной панели и постоянного хранилища см. [развёртывание](docs/deployment.md). Не публикуйте директорию исходников как веб-сайт.

## 1. Подготовка

Нужны Linux, Docker Engine с Compose v2, unzip, curl, свободный локальный порт 8080 и исходящий доступ к Docker Hub, npm, DNS и проверяемым сайтам. Node.js 24 устанавливается внутри образа. Скопируйте ZIP в новую папку вне корня сайта. Если рядом есть файл контрольной суммы, выполните `sha256sum -c seo-inspector.zip.sha256`.

```bash
docker compose version
unzip seo-inspector.zip
cd seo-inspector
umask 077
cp -n deploy/public.env.example .env
nano .env
```

В AUDIT_HOSTS замените примеры на разрешённые домены через запятую без схем, путей и портов. Для версии с www нужна отдельная запись. Вводите конечный HTTPS-адрес без перехода на другой домен. Для первого запуска оставьте PAGESPEED_API_KEY пустым. Ключ можно добавить позже. Файл .env должен оставаться на сервере, не отправляйте его в Git.

## 2. Сборка и запуск

Из каталога seo-inspector выполните

```bash
docker compose --env-file .env -p seo-public -f deploy/compose.public.yaml config -q
docker compose --env-file .env -p seo-public -f deploy/compose.public.yaml up -d --build --wait
docker compose --env-file .env -p seo-public -f deploy/compose.public.yaml ps
curl -fsS http://127.0.0.1:8080/ | grep 'SEO Inspector'
```

Ожидается статус healthy и HTML с названием приложения. При ошибке смотрите журнал командой `docker compose --env-file .env -p seo-public -f deploy/compose.public.yaml logs --tail 100 audit`. Для запуска после перезагрузки включите автозапуск Docker. Контейнер использует restart unless-stopped.

## 3. Доступ с рабочего компьютера

Для закрытого пилота на своём компьютере откройте SSH-туннель, заменив user и server на логин и адрес сервера.

```bash
ssh -N -L 18080:127.0.0.1:8080 user@server
```

Пока соединение открыто, перейдите на http://127.0.0.1:18080/. Для доступа через домен настройте HTTPS и обратный прокси на http://127.0.0.1:8080/ с передачей заголовка Authorization. Оставьте порт 8080 локальным. Форма доступна любому посетителю прокси. Для пилота ограничьте доступ и частоту запросов на прокси, не журналируйте ключи и тела запросов. Подробности в [инструкции модуля](public-audit/README.md).

## 4. Проверка и обновление

Сначала выберите одну страницу разрешённого сайта без Google. Скачайте оба JSON и проверьте discovery.fetched и coverageComplete. Для теста Google включите Mobile. Адрес уйдёт в Google. Проверьте pagespeed[0].scores.performance или поле error. Для регулярной работы включите PageSpeed Insights API в Google Cloud и запишите ограниченный ключ в PAGESPEED_API_KEY. После изменения .env повторите запуск из шага 2. ИИ подключается вручную по [плану пилота](public-audit/PILOT.md).

Перед обновлением дождитесь окончания проверок и сохраните отчёты. Публичная очередь и кеш находятся в памяти, отчёты доступны десять минут. Распакуйте новую версию отдельно, перенесите .env с правами 600, повторите шаг 2 с тем же именем проекта. Для отката повторите шаг 2 в предыдущей папке. Для остановки выполните

```bash
docker compose --env-file .env -p seo-public -f deploy/compose.public.yaml down
```
