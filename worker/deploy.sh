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

# Меню команд у Telegram бере список із scripts/svitlo-text.js (MENU)
MENU_JSON=$(node -e 'process.stdout.write(JSON.stringify({ commands: require("../scripts/svitlo-text.js").menuCommands() }))')
curl -fsS -X POST -H "content-type: application/json" -d "$MENU_JSON" \
  "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setMyCommands" >/dev/null && echo "Меню команд оновлено"

sed -e "s/REPLACE_WITH_KV_ID/${ID}/" \
    -e "s/ACCESS_MODE = \"allowlist\"/ACCESS_MODE = \"${MODE}\"/" \
    -e "s/BOT_USERNAME = \"\"/BOT_USERNAME = \"${BOT}\"/" \
    wrangler.toml > wrangler.deploy.toml

printf '%s' "$TELEGRAM_BOT_TOKEN" | npx --yes wrangler@4 secret put TELEGRAM_BOT_TOKEN
printf '%s' "$TELEGRAM_CHAT_ID" | npx --yes wrangler@4 secret put ADMIN_CHAT_ID
if [ -n "${VIBER_TOKEN:-}" ]; then
  printf '%s' "$VIBER_TOKEN" | npx --yes wrangler@4 secret put VIBER_TOKEN
fi
if [ -z "${WEBHOOK_SECRET:-}" ]; then
  WEBHOOK_SECRET=$(openssl rand -hex 32)
fi
printf '%s' "$WEBHOOK_SECRET" | npx --yes wrangler@4 secret put WEBHOOK_SECRET

# Акаунт ще без піддомену *.workers.dev — wrangler у CI відмовляється питати назву.
node <<'JS'
const crypto = require("crypto");
const token = process.env.CLOUDFLARE_API_TOKEN;
const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const base = "https://api.cloudflare.com/client/v4/accounts/" + account + "/workers";
function scrub(s){ return String(s || "").split(account).join("***"); }
async function cf(path, opts){
  const r = await fetch(base + path, Object.assign({
    headers: { Authorization: "Bearer " + token, "content-type": "application/json" }
  }, opts || {}));
  return r.json();
}
(async function(){
  const current = await cf("/subdomain");
  if (current.success && current.result && current.result.subdomain) {
    console.log("workers.dev subdomain already set");
    return;
  }
  const suffix = crypto.createHash("sha256").update(account).digest("hex").slice(0, 6);
  const names = ["bezeza-svitlo", "svitlo-" + suffix];
  for (const name of names) {
    const check = await cf("/subdomains/" + name);
    const code = check.errors && check.errors[0] && check.errors[0].code;
    if (!check.success && code === 10031) continue;
    const put = await cf("/subdomain", { method: "PUT", body: JSON.stringify({ subdomain: name }) });
    if (put.success) {
      console.log("workers.dev subdomain registered");
      return;
    }
    const pcode = put.errors && put.errors[0] && put.errors[0].code;
    const pmsg = put.errors && put.errors[0] && put.errors[0].message;
    if (pcode === 10031) continue;
    console.error("Не вдалося створити піддомен workers.dev: " + scrub(pcode) + " " + scrub(pmsg));
    console.error("Відкрийте Cloudflare → Workers & Pages і завершіть onboarding: оберіть піддомен *.workers.dev. Потім ще раз запустіть Deploy Cloudflare Worker.");
    process.exit(2);
  }
  console.error("Вільну назву піддомену workers.dev не знайдено. Оберіть її в Cloudflare → Workers & Pages → onboarding, потім запустіть деплой ще раз.");
  process.exit(2);
})().catch(function(e){
  console.error(scrub(e && e.message));
  process.exit(2);
});
JS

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
  {"command":"cherha","description":"Обрати чергу кнопками"},
  {"command":"zavchasno","description":"За скільки хвилин попереджати"},
  {"command":"vyhlyad","description":"Вигляд графіка: смужки, кружок, стовпчики, усі черги"},
  {"command":"tykho","description":"Тихі години: вибір кнопками"},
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

# Viber: вебхук і перевірка токена. Йде останнім, щоб помилка тут не заважала Telegram.
if [ -n "${VIBER_TOKEN:-}" ]; then
  URL="$URL" node viber-setup.mjs
fi
