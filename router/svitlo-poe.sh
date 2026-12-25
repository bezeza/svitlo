#!/bin/sh
# Забирає графік poe.pl.ua з домашнього інтернету роутера і кладе в репозиторій (relay/).
# Потрібно: curl, ca-bundle, md5sum, base64 або ucode (є в OpenWrt). Токен лежить у /etc/svitlo.token.
TOKEN=$(cat /etc/svitlo.token 2>/dev/null)
REPO=bezeza/svitlo
STATE=/tmp/svitlo-poe
[ -n "$TOKEN" ] || { echo "немає /etc/svitlo.token"; exit 1; }
mkdir -p "$STATE"
export TZ='EET-2EEST,M3.5.0/3,M10.5.0/4'
now=$(date +%s)
# Не вдалося з сьогоднішнім (break) — завтрашній не шлемо: інакше старе сьогодні виглядало б свіжим.
for add in 0 86400; do
  ds=$(date -d "@$((now + add))" +%d-%m-%Y)
  html="$STATE/$ds.html"
  rm -f "$html"
  curl -fsS -m 40 -X POST \
    -H 'Content-Type: application/x-www-form-urlencoded' -H 'X-Requested-With: XMLHttpRequest' \
    --data-urlencode "seldate={\"date_in\":\"$ds\"}" \
    https://poe.pl.ua/customs/newgpv-info.php -o "$html" || { echo "$ds: poe не відповів"; [ "$add" = 0 ] && break; continue; }
  grep -q 'gpv-table' "$html" || { echo "$ds: графіка ще нема"; [ "$add" = 0 ] && break; continue; }
  # стислий стабільний вигляд: дата доби + стани клітинок (без годинника, позицій «зараз» тощо)
  mini="$STATE/$ds.mini"
  {
    grep -o '<b>[^<]* року</b>' "$html" | head -1
    echo '<table class="gpv-table"><tbody>'
    # відповідь на сьогодні містить і наступну добу: на повторі черги (1.1 вдруге) зупиняємось
    grep -o 'class="gpv-q"[^>]*>[0-9]\.[0-9]<\|class="gpv-c gpv-s[123]' "$html" \
      | awk '/gpv-q/ { if (seen[$0]++) exit } { print }' \
      | sed -e 's/^class="gpv-q"[^>]*>\([0-9.]*\)</<\/tr><tr><td class="gpv-q">\1<\/td>/' \
            -e 's/^class="gpv-c gpv-s\([123]\)/<td class="gpv-c gpv-s\1"><\/td>/'
    echo '</tr></tbody></table>'
    # позначка часу для сьогодні: раз на годину файл міняється, і сайт бачить, що дані свіжі
    [ "$add" = 0 ] && echo "<!-- перевірено $(date '+%d-%m-%Y %H') год -->"
  } > "$mini"
  grep -q 'gpv-q' "$mini" || { echo "$ds: не вдалося розібрати"; [ "$add" = 0 ] && break; continue; }
  sum=$(md5sum < "$mini" | cut -d' ' -f1)
  [ "$(cat "$STATE/$ds.sum" 2>/dev/null)" = "$sum" ] && { echo "$ds: без змін"; continue; }
  url="https://api.github.com/repos/$REPO/contents/relay/poe-$ds.html"
  # у OpenWrt 25 busybox не має base64, тоді кодує вбудований ucode
  if command -v base64 >/dev/null 2>&1; then
    content=$(base64 "$mini" | tr -d '\n')
  else
    content=$(ucode -e "print(b64enc(require(\"fs\").readfile(\"$mini\")))")
  fi
  # без цієї перевірки в репозиторій пішов би порожній файл
  [ -n "$content" ] || { echo "$ds: не вдалося закодувати"; [ "$add" = 0 ] && break; continue; }
  # відповідь спершу в змінну: інакше grep -m1 рве канал і curl пише помилку 23
  meta=$(curl -fsS -m 30 -H "Authorization: Bearer $TOKEN" -H 'Accept: application/vnd.github+json' "$url")
  sha=$(printf '%s\n' "$meta" | grep -m1 '"sha"' | sed 's/.*"sha": *"\([0-9a-f]*\)".*/\1/')
  {
    printf '{"message":"poe %s (роутер)",' "$ds"
    [ -n "$sha" ] && printf '"sha":"%s",' "$sha"
    printf '"content":"%s"}' "$content"
  } > "$STATE/body.json"
  code=$(curl -sS -m 60 -o /dev/null -w '%{http_code}' -X PUT \
    -H "Authorization: Bearer $TOKEN" -H 'Accept: application/vnd.github+json' \
    -H 'Content-Type: application/json' -d "@$STATE/body.json" "$url")
  case "$code" in
    200|201) echo "$sum" > "$STATE/$ds.sum"; echo "$ds: надіслано" ;;
    *) echo "$ds: помилка $code"; [ "$add" = 0 ] && break ;;
  esac
done
