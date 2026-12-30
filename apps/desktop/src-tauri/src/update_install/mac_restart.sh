# backstage-mac-restart: starts Backstage again once the old process is gone
# (`mac_restart.rs` hands this text to /bin/sh; the update proof runs the file).
# usage: <pid of the old process> <program in the bundle> <bundle> [arguments]
pid=$1 exe=$2 bundle=$3
shift 3
i=0
while kill -0 "$pid" 2>/dev/null && [ "$i" -lt 200 ]; do
  sleep 0.05
  i=$((i + 1))
done
# The Dock hears of the end up to a third of a second after the process is
# gone. A start before that still gets an icon of its own.
sleep 1
/usr/bin/open -n "$bundle" --args "$@" || exec "$exe" "$@"
