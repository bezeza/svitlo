#!/bin/sh
# Одноразове налаштування на роутері OpenWrt: curl, перевірка poe.pl.ua, токен, скрипт, розклад.
set -u
REPO_RAW=https://raw.githubusercontent.com/bezeza/svitlo/main/router/svitlo-poe.sh
echo "1/5 Встановлюю curl і сертифікати…"
# OpenWrt 25.12+ має apk, старіші opkg
if command -v apk >/dev/null 2>&1; then
  command -v curl >/dev/null 2>&1 && apk info -e ca-bundle >/dev/null 2>&1 || {
    apk update >/dev/null 2>&1; apk add curl ca-bundle || { echo "❌ Не вдалося встановити пакети (мало місця чи немає інтернету)"; exit 1; }
  }
else
  command -v curl >/dev/null 2>&1 && opkg list-installed 2>/dev/null | grep -q '^ca-bundle ' || {
    opkg update >/dev/null 2>&1; opkg install curl ca-bundle || { echo "❌ Не вдалося встановити пакети (мало місця чи немає інтернету)"; exit 1; }
  }
fi
echo "2/5 Перевіряю доступ до poe.pl.ua…"
code=$(curl -sS -m 25 -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode "seldate={\"date_in\":\"$(date +%d-%m-%Y)\"}" https://poe.pl.ua/customs/newgpv-info.php 2>/dev/null)
if [ "$code" != "200" ]; then echo "❌ poe.pl.ua відповів кодом $code. Роутер не підходить, далі не йду."; exit 1; fi
echo "   ✅ 200"
echo "3/5 Токен GitHub (вставте і натисніть Enter; на екрані він не показується):"
read -r -s TOKEN; echo
case "$TOKEN" in github_pat_*|ghp_*) ;; *) echo "❌ Це не схоже на токен GitHub"; exit 1;; esac
umask 077; printf '%s\n' "$TOKEN" > /etc/svitlo.token
echo "4/5 Завантажую скрипт…"
curl -fsS "$REPO_RAW" -o /root/svitlo-poe.sh && chmod +x /root/svitlo-poe.sh || { echo "❌ Не вдалося завантажити скрипт"; exit 1; }
echo "   Пробний запуск:"; /root/svitlo-poe.sh
echo "5/5 Ставлю розклад кожні 10 хвилин…"
( crontab -l 2>/dev/null | grep -v svitlo-poe; echo '*/10 * * * * /root/svitlo-poe.sh >/tmp/svitlo-poe.log 2>&1' ) | crontab -
/etc/init.d/cron enable; /etc/init.d/cron start
echo "✅ Готово. Журнал: /tmp/svitlo-poe.log"
