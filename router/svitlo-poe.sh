#!/bin/sh
# Забирає графік poe.pl.ua з домашнього інтернету роутера і кладе в репозиторій (relay/).
# Потрібно: curl, ca-bundle, md5sum, base64 (busybox). Токен лежить у /etc/svitlo.token.
TOKEN=$(cat /etc/svitlo.token 2>/dev/null)
REPO=bezeza/svitlo
STATE=/tmp/svitlo-poe
[ -n "$TOKEN" ] || { echo "немає /etc/svitlo.token"; exit 1; }
mkdir -p "$STATE"
export TZ='EET-2EEST,M3.5.0/3,M10.5.0/4'
now=$(date +%s)
for add in 0 86400; do
  ds=$(date -d "@$((now + add))" +%d-%m-%Y)
  html="$STATE/$ds.html"
  rm -f "$html"
  curl -fsS -m 40 -X POST \
    -H 'Content-Type: application/x-www-form-urlencoded' -H 'X-Requested-With: XMLHttpRequest' \
    --data-urlencode "seldate={\"date_in\":\"$ds\"}" \
    https://poe.pl.ua/customs/newgpv-info.php -o "$html" || { echo "$ds: poe не відповів"; continue; }
  grep -q 'gpv-table' "$html" || { echo "$ds: графіка ще нема"; continue; }
  # підпис таблиці без «минулих» клітинок: змінюється лише коли змінився сам графік
  sum=$(grep -o 'class="gpv-c gpv-s[123][^"]*"' "$html" | sed 's/ gpv-past//' | md5sum | cut -d' ' -f1)
  [ "$(cat "$STATE/$ds.sum" 2>/dev/null)" = "$sum" ] && { echo "$ds: без змін"; continue; }
  url="https://api.github.com/repos/$REPO/contents/relay/poe-$ds.html"
  sha=$(curl -fsS -m 30 -H "Authorization: Bearer $TOKEN" -H 'Accept: application/vnd.github+json' "$url" \
        | grep -m1 '"sha"' | sed 's/.*"sha": *"\([0-9a-f]*\)".*/\1/')
  {
    printf '{"message":"poe %s (роутер)",' "$ds"
    [ -n "$sha" ] && printf '"sha":"%s",' "$sha"
    printf '"content":"'
    base64 "$html" | tr -d '\n'
    printf '"}'
  } > "$STATE/body.json"
  code=$(curl -sS -m 60 -o /dev/null -w '%{http_code}' -X PUT \
    -H "Authorization: Bearer $TOKEN" -H 'Accept: application/vnd.github+json' \
    -H 'Content-Type: application/json' -d "@$STATE/body.json" "$url")
  case "$code" in
    200|201) echo "$sum" > "$STATE/$ds.sum"; echo "$ds: надіслано" ;;
    *) echo "$ds: помилка $code" ;;
  esac
done
