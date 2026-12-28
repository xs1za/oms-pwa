#!/bin/sh
set -eu

api_base_url="${API_BASE_URL:-https://api.oms.test}"
config_path="${PWA_RUNTIME_CONFIG_PATH:-/tmp/pwa-runtime-config.js}"

case "$api_base_url" in
  *://*)
    scheme="${api_base_url%%://*}"
    rest="${api_base_url#*://}"
    ;;
  *)
    echo "API_BASE_URL must be an absolute http(s) URL" >&2
    exit 1
    ;;
esac

case "$scheme" in
  http|HTTP|https|HTTPS) ;;
  *) echo "API_BASE_URL must be an absolute http(s) URL" >&2; exit 1 ;;
esac

case "$rest" in
  ""|/*|\\*)
    echo "API_BASE_URL must include a hostname" >&2
    exit 1
    ;;
esac

case "$rest" in
  *@*) echo "API_BASE_URL must not contain credentials" >&2; exit 1 ;;
  *\?*|*\#*) echo "API_BASE_URL must not contain query or fragment" >&2; exit 1 ;;
esac

authority="${rest%/}"
case "$authority" in
  "") echo "API_BASE_URL must include a hostname" >&2; exit 1 ;;
  */*) echo "API_BASE_URL must not contain a path" >&2; exit 1 ;;
  *:*:*)
    echo "API_BASE_URL must include a valid host and port" >&2
    exit 1
    ;;
esac

host="${authority%%:*}"
has_port=0
port=""
case "$authority" in
  *:*) has_port=1; port="${authority#*:}" ;;
esac

case "$host" in
  ""|.*|*.|*..*|-*|*-)
    echo "API_BASE_URL must include a valid hostname" >&2
    exit 1
    ;;
  *[!A-Za-z0-9.-]*)
    echo "API_BASE_URL must include a valid hostname" >&2
    exit 1
    ;;
esac

if [ "$has_port" = "1" ]; then
  case "$port" in
    ""|*[!0-9]*)
      echo "API_BASE_URL must include a valid port" >&2
      exit 1
      ;;
  esac
  port_number=$(printf '%s' "$port" | sed 's/^0*//')
  case "$port_number" in
    ""|??????*)
      echo "API_BASE_URL must include a valid port" >&2
      exit 1
      ;;
  esac
  if [ "$port_number" -lt 1 ] || [ "$port_number" -gt 65535 ]; then
    echo "API_BASE_URL must include a valid port" >&2
    exit 1
  fi
  authority="${host}:${port_number}"
fi

case "$scheme" in
  http|HTTP)
    case "$host" in
      [Ll][Oo][Cc][Aa][Ll][Hh][Oo][Ss][Tt]|127.0.0.1) ;;
      *) echo "API_BASE_URL must use HTTPS outside localhost" >&2; exit 1 ;;
    esac
    ;;
esac

normalized_url="${scheme}://${authority}"
case "$normalized_url" in
  *[!A-Za-z0-9:/._-]*)
    echo "API_BASE_URL contains unsupported characters" >&2
    exit 1
    ;;
esac

printf 'window.__PWA_CONFIG__ = { API_BASE_URL: "%s" };\n' "$normalized_url" > "$config_path"
chmod 0644 "$config_path"
