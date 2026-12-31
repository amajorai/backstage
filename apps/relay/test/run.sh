#!/usr/bin/env bash
# Tests the image of the relay on this computer, with nothing from outside: its
# own certificate authority and an account server that is a stub.
#   bash apps/relay/test/run.sh backstage-relay:<tag>
# It needs Docker with Compose and openssl, and uses the ports 80, 443 and 7842.
set -euo pipefail
cd "$(dirname "$0")/.."

image="$1"
WORK="$(mktemp -d)"
export WORK
export RELAY_TAG="${image#backstage-relay:}"
export RELAY_HOSTNAME=relay.test
export RELAY_CONTACT=ops@relay.test
export RELAY_ACCESS_URL=https://gateway.test/api/together/relay-access
TOGETHER_RELAY_TOKEN="$(openssl rand -hex 32)"
export TOGETHER_RELAY_TOKEN
failed=0

compose() {
  docker compose -p backstage-relay-test -f compose.yml -f test/compose.yml "$@"
}
finish() {
  compose --profile client down --volumes --timeout 2 > /dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap finish EXIT

# is <what> <expected> <got>
is() {
  if [ "$2" = "$3" ]; then
    echo "ok   $1"
  else
    echo "FAIL $1: expected \"$2\", got \"$3\""
    failed=1
  fi
}
client() {
  compose run --rm -T --no-deps client "$@" < /dev/null 2> /dev/null || true
}
relay_id() {
  compose ps -a -q relay
}
healthy() {
  for _ in $(seq 60); do
    if [ "$(docker inspect -f '{{.State.Health.Status}}' "$(relay_id)")" = healthy ]; then
      echo yes
      return
    fi
    sleep 1
  done
  echo no
}

# ── It does not start with settings that are not right ──────────────────────
# starts_with NAME=value...: the good settings, with these instead
starts_with() {
  local args=()
  for name in RELAY_HOSTNAME RELAY_CONTACT RELAY_ACCESS_URL TOGETHER_RELAY_TOKEN; do
    args+=(-e "$name=${!name}")
  done
  for change in "$@"; do
    args+=(-e "$change")
  done
  if timeout 10 docker run --rm "${args[@]}" "$image" > /dev/null 2>&1; then
    echo yes
  elif [ $? -eq 1 ]; then
    echo no
  else
    echo yes
  fi
}
is "no start without a name" no "$(starts_with RELAY_HOSTNAME=)"
is "no start with a name that adds settings" no "$(starts_with 'RELAY_HOSTNAME=a.test"
enable_metrics = true
x = "')"
is "no start without a contact" no "$(starts_with RELAY_CONTACT=ops)"
is "no start without an account server" no "$(starts_with RELAY_ACCESS_URL=)"
is "no start with an account server on http" no \
  "$(starts_with RELAY_ACCESS_URL=http://gateway.test/api/together/relay-access)"
is "no start with a short token" no "$(starts_with TOGETHER_RELAY_TOKEN=short)"

# ── Certificates for the stub and for pebble ────────────────────────────────
curve=(-newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes)
openssl req -x509 "${curve[@]}" -days 2 -subj "/CN=Relay test" \
  -keyout "$WORK/ca.key" -out "$WORK/ca.pem" 2> /dev/null
openssl req "${curve[@]}" -subj "/CN=gateway.test" \
  -addext "subjectAltName=DNS:gateway.test,DNS:pebble.test" \
  -keyout "$WORK/leaf.key" -out "$WORK/leaf.csr" 2> /dev/null
openssl x509 -req -in "$WORK/leaf.csr" -CA "$WORK/ca.pem" -CAkey "$WORK/ca.key" \
  -CAcreateserial -days 2 -copy_extensions copy -out "$WORK/leaf.pem" 2> /dev/null
cat > "$WORK/pebble.json" << 'EOF'
{
  "pebble": {
    "listenAddress": "0.0.0.0:14000",
    "managementListenAddress": "0.0.0.0:15000",
    "certificate": "/work/leaf.pem",
    "privateKey": "/work/leaf.key",
    "httpPort": 80,
    "tlsPort": 443
  }
}
EOF
cp "$WORK/ca.pem" "$WORK/trust.pem"
chmod -R a+rX "$WORK"
chmod a+r "$WORK"/*

# ── It gets a certificate by itself and becomes healthy ─────────────────────
compose up -d pebble gateway
for _ in $(seq 30); do
  root="$(client get https://pebble.test:15000/roots/0)"
  case "$root" in 200*) break ;; esac
  sleep 1
done
compose up -d relay
is "healthy with a certificate it asked for" yes "$(healthy)"
printf '%s\n' "${root#200 }" >> "$WORK/trust.pem"

# ── Who gets in ─────────────────────────────────────────────────────────────
is "an allowed computer gets in" in "$(client join ann)"
is "a refused computer does not" denied "$(client join eve)"
is "two allowed computers reach each other" arrived "$(client send ann ben)"
is "the stub was asked with the right token" 1 \
  "$(compose logs --no-log-prefix gateway | grep -c ' false$')"
is "port 80 answers the network check" 204 \
  "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/generate_204)"
is "it answers from outside, with its certificate" 200 \
  "$(curl -s -o /dev/null -w '%{http_code}' --cacert "$WORK/trust.pem" \
    --resolve relay.test:443:127.0.0.1 https://relay.test/healthz)"
# 1EA2 is 7842.
is "address discovery listens on 7842" yes \
  "$(docker exec "$(relay_id)" grep -qi ':1EA2 ' /proc/net/udp6 && echo yes || echo no)"
is "no numbers for everybody on 9090" no \
  "$(docker exec "$(relay_id)" grep -qi ':2382 ' /proc/net/tcp6 && echo yes || echo no)"
is "it does not run as root" 65532 "$(docker exec "$(relay_id)" id -u)"

# ── A restart needs no new certificate, and an account server that is down
#    lets nobody in ─────────────────────────────────────────────────────────
compose stop -t 2 pebble gateway > /dev/null 2>&1
compose stop -t 10 relay > /dev/null 2>&1
is "it stops by itself" 0 "$(docker inspect -f '{{.State.ExitCode}}' "$(relay_id)")"
compose start relay > /dev/null 2>&1
is "healthy again with the certificate it has" yes "$(healthy)"
is "nobody gets in while the account server is down" denied "$(client join ann)"

# ── What it writes down ─────────────────────────────────────────────────────
log="$(docker logs "$(relay_id)" 2>&1)"
network="$(client address | head -n 1 | cut -d. -f1-3)"
is "its log says that the account server is down" yes \
  "$(grep -q 'HTTP access check' <<< "$log" && echo yes || echo no)"
is "no address of a client in its log" no \
  "$(grep -qF "$network." <<< "$log" && echo yes || echo no)"
is "no token in its log" no \
  "$(grep -qF "$TOGETHER_RELAY_TOKEN" <<< "$log" && echo yes || echo no)"

if [ "$failed" -ne 0 ]; then
  echo "── The log of the relay"
  tail -n 40 <<< "$log"
  echo "── The logs of the others"
  compose logs --tail 20 pebble gateway || true
fi
exit "$failed"
