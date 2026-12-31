#!/bin/sh
# Writes the settings of the relay and starts it. The relay lets everybody in
# when it has no settings file, so this stops at anything that is not right.
set -eu

CONFIG=/tmp/relay.toml

stop() {
  echo "The relay did not start: $1" >&2
  exit 1
}

# Every value goes into the file as it is, so only plain characters pass.
case "${RELAY_HOSTNAME:-}" in
  "" | *[!a-z0-9.-]* | .* | -* | *. | *..*) stop "RELAY_HOSTNAME is not a host name like relay-eu.example.com." ;;
  *.*) ;;
  *) stop "RELAY_HOSTNAME is not a host name like relay-eu.example.com." ;;
esac
case "${RELAY_CONTACT:-}" in
  *[!A-Za-z0-9.@_+-]*) stop "RELAY_CONTACT is not an email address." ;;
  ?*@?*.?*) ;;
  *) stop "RELAY_CONTACT is not an email address." ;;
esac
case "${RELAY_ACCESS_URL:-}" in
  *[!A-Za-z0-9.:/_-]*) stop "RELAY_ACCESS_URL is not an address like https://example.com/api/together/relay-access." ;;
  https://?*) ;;
  *) stop "RELAY_ACCESS_URL does not start with https://." ;;
esac
token="${TOGETHER_RELAY_TOKEN:-}"
case "$token" in
  *[!A-Za-z0-9._~+/=-]*) stop "TOGETHER_RELAY_TOKEN has a character that a token cannot have." ;;
esac
[ "${#token}" -ge 32 ] || stop "TOGETHER_RELAY_TOKEN is shorter than 32 characters."

umask 077
cat > "$CONFIG" << EOF
enable_relay = true
# Tells a computer its own public address, so more sessions need no relay.
enable_quic_addr_discovery = true
enable_metrics = false
# Older versions sign in a way that another relay could use again here.
min_protocol_version = "iroh-relay-v3"

[tls]
cert_mode = "LetsEncrypt"
hostname = "$RELAY_HOSTNAME"
contact = "$RELAY_CONTACT"
cert_dir = "/var/lib/relay"

# The account server says true or false for each computer that connects.
[access.http]
url = "$RELAY_ACCESS_URL"

# What one computer may send: 100 megabits a second, and 25 MB at once.
[limits.client.rx]
bytes_per_second = 12500000
max_burst_bytes = 25000000
EOF
[ -s "$CONFIG" ] || stop "its settings could not be written."

# In the environment and not in the file, so the file holds no secret.
export IROH_RELAY_HTTP_BEARER_TOKEN="$token"
unset TOGETHER_RELAY_TOKEN
exec /iroh-relay --config-path "$CONFIG"
