#!/bin/bash
# Деплой Worker: KV, секрети, вебхук. ACCESS_MODE за замовчуванням allowlist.
set -euo pipefail
cd "$(dirname "$0")"

if [ -z "${CLOUDFLARE_API_TOKEN:-}" ] || [ -z "${CLOUDFLARE_ACCOUNT_ID:-}" ]; then
  echo "Потрібні секрети CLOUDFLARE_API_TOKEN і CLOUDFLARE_ACCOUNT_ID"
  exit 1
fi
if [ -z "${TELEGRAM_BOT_TOKEN:-}" ] || [ -z "${TELEGRAM_CHAT_ID:-}" ]; then
  echo "Потрібні секрети TELEGRAM_BOT_TOKEN і TELEGRAM_CHAT_ID (чат власника)"
  exit 1
fi

MODE="${ACCESS_MODE:-allowlist}"
if [ "$MODE" != "open" ]; then MODE="allowlist"; fi

LIST=$(npx --yes wrangler@4 kv namespace list)
ID=$(node -e '
const raw = process.argv[1];
const i = raw.indexOf("[");
const j = raw.lastIndexOf("]");
const list = i >= 0 && j > i ? JSON.parse(raw.slice(i, j + 1)) : [];
const row = list.find((x) => x.title === "SVITLO_CHATS");
if (row) process.stdout.write(row.id);
' "$LIST")
if [ -z "$ID" ]; then
  CREATED=$(npx --yes wrangler@4 kv namespace create SVITLO_CHATS)
  ID=$(node -e '
    const m = process.argv[1].match(/id = "([^"]+)"/);
    if (!m) { console.error(process.argv[1]); process.exit(1); }
    process.stdout.write(m[1]);
  ' "$CREATED")
  echo "Створено KV SVITLO_CHATS"
else
  echo "KV SVITLO_CHATS вже є"
fi

ME=$(curl -fsS "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getMe")
BOT=$(node -e '
const j = JSON.parse(process.argv[1]);
if (!j.ok || !j.result || !j.result.username) process.exit(1);
process.stdout.write(j.result.username);
' "$ME")

sed -e "s/REPLACE_WITH_KV_ID/${ID}/" \
    -e "s/ACCESS_MODE = \"allowlist\"/ACCESS_MODE = \"${MODE}\"/" \
    -e "s/BOT_USERNAME = \"\"/BOT_USERNAME = \"${BOT}\"/" \
    wrangler.toml > wrangler.deploy.toml

printf '%s' "$TELEGRAM_BOT_TOKEN" | npx --yes wrangler@4 secret put TELEGRAM_BOT_TOKEN
printf '%s' "$TELEGRAM_CHAT_ID" | npx --yes wrangler@4 secret put ADMIN_CHAT_ID
if [ -z "${WEBHOOK_SECRET:-}" ]; then
  WEBHOOK_SECRET=$(openssl rand -hex 32)
fi
printf '%s' "$WEBHOOK_SECRET" | npx --yes wrangler@4 secret put WEBHOOK_SECRET

set +e
OUT=$(npx --yes wrangler@4 deploy --config wrangler.deploy.toml 2>&1)
CODE=$?
set -e
printf '%s\n' "$OUT"
if [ "$CODE" -ne 0 ]; then exit "$CODE"; fi
URL=$(printf '%s\n' "$OUT" | grep -oE 'https://[A-Za-z0-9.-]+\.workers\.dev' | head -1)
if [ -z "$URL" ]; then
  echo "Не знайшов адресу workers.dev у виводі деплою"
  exit 1
fi

WH=$(curl -fsS "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setWebhook" \
  -d "url=${URL}/webhook" \
  -d "secret_token=${WEBHOOK_SECRET}" \
  --data-urlencode 'allowed_updates=["message","callback_query","my_chat_member"]')
node -e 'const j=JSON.parse(process.argv[1]); if(!j.ok){ console.error(j.description||"setWebhook"); process.exit(1); }' "$WH"
echo "Вебхук ${URL}/webhook"

CMD=$(mktemp)
cat > "$CMD" <<'JSON'
{"commands":[
  {"command":"start","description":"Увімкнути нагадування"},
  {"command":"zaraz","description":"Що зараз"},
  {"command":"sohodni","description":"Графік на сьогодні"},
  {"command":"zavtra","description":"Графік на завтра"},
  {"command":"cherha","description":"Черга, наприклад 6.2"},
  {"command":"tykho","description":"Тихі години 23-07"},
  {"command":"pidsumok","description":"Підсумок дня і тиждень"},
  {"command":"misce","description":"dim або robota"},
  {"command":"stop","description":"Вимкнути нагадування"}
]}
JSON
curl -fsS "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setMyCommands" \
  -H "content-type: application/json" \
  --data-binary @"$CMD" >/dev/null
rm -f "$CMD"
echo "Режим доступу: ${MODE}. Власник автодозволений."
