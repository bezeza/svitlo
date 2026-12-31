#!/usr/bin/env bash
# Підписана версія віджета для людей. Пароль вводиш лише ти, він ніде не зберігається.
set -euo pipefail
cd "$(dirname "$0")"
export JAVA_HOME="${JAVA_HOME:-$HOME/dev-tools/jdk17}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/dev-tools/android-sdk}"
export SVITLO_KEYSTORE="${SVITLO_KEYSTORE:-$HOME/svitlo-key/svitlo.jks}"
out="${SVITLO_OUT:-$HOME}"

if [ ! -f "$SVITLO_KEYSTORE" ]; then
  echo "Ключа ще нема. Створюю: $SVITLO_KEYSTORE"
  if [ -z "${SVITLO_PASSWORD:-}" ]; then
    read -rsp "Придумай пароль (від 6 символів), на екрані його не видно: " SVITLO_PASSWORD; echo
    read -rsp "Ще раз той самий: " again; echo
    [ "$SVITLO_PASSWORD" = "$again" ] || { echo "Паролі різні. Запусти ще раз."; exit 1; }
  fi
  [ "${#SVITLO_PASSWORD}" -ge 6 ] || { echo "Пароль закороткий. Запусти ще раз."; exit 1; }
  export SVITLO_PASSWORD
  (
    umask 077
    mkdir -p "$(dirname "$SVITLO_KEYSTORE")"
    "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$SVITLO_KEYSTORE" -storetype PKCS12 -alias svitlo \
      -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Svitlo Poltavshchyna" -storepass:env SVITLO_PASSWORD
  )
  echo "Ключ створено."
else
  if [ -z "${SVITLO_PASSWORD:-}" ]; then
    read -rsp "Пароль від ключа: " SVITLO_PASSWORD; echo
  fi
  export SVITLO_PASSWORD
  "$JAVA_HOME/bin/keytool" -list -keystore "$SVITLO_KEYSTORE" -storepass:env SVITLO_PASSWORD >/dev/null 2>&1 \
    || { echo "Пароль не підходить."; exit 1; }
fi

echo "Збираю, це хвилина-дві…"
nice -n 19 ./gradlew --no-daemon --quiet --max-workers=2 -Dorg.gradle.jvmargs=-Xmx2g assembleGithubRelease
version=$(sed -n 's/.*versionName = "\(.*\)"/\1/p' app/build.gradle.kts)
cp app/build/outputs/apk/github/release/app-github-release.apk "$out/svitlo-$version.apk"
echo "Готово: $out/svitlo-$version.apk"
echo "Зроби копію ключа $SVITLO_KEYSTORE на флешку і не забудь пароль."
