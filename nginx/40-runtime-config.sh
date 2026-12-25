#!/bin/sh
set -eu

api_base_url="${API_BASE_URL:-https://api.oms.test}"
case "$api_base_url" in
  https://*|http://localhost*|http://127.0.0.1*) ;;
  *) echo "API_BASE_URL must use HTTPS outside localhost" >&2; exit 1 ;;
esac

case "$api_base_url" in
  *[!A-Za-z0-9:/._-]*) echo "API_BASE_URL contains unsupported characters" >&2; exit 1 ;;
esac

printf 'window.__PWA_CONFIG__ = { API_BASE_URL: "%s" };\n' "$api_base_url" > /tmp/pwa-runtime-config.js
chmod 0644 /tmp/pwa-runtime-config.js
