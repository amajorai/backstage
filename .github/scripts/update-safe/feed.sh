#!/usr/bin/env bash
# Makes this throwaway test machine offer the installed app an update: github.com
# leads to feed.py here, whose certificate is made here and trusted only here.
# Nothing is signed or published: the update is an old release as it is (feed.py).
#   FEED      work folder        FEED_TAG  the old release        FEED_FILE  its file for this system
# Needs GH_TOKEN and must come after every other download from GitHub.
set -euo pipefail
: "${FEED:?}" "${FEED_TAG:?}" "${FEED_FILE:?}" "${GITHUB_ACTIONS:?only on a GitHub test machine}"
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$FEED"
cd "$FEED"
gh release download "$FEED_TAG" -R "$GITHUB_REPOSITORY" -p latest.json -p "$FEED_FILE" -D files
ls -l files

config() { # config <common name>
  printf '%s\n' '[req]' 'distinguished_name=dn' 'prompt=no' 'x509_extensions=ca' '[dn]' "CN=$1" \
    '[ca]' 'basicConstraints=critical,CA:TRUE' 'keyUsage=critical,keyCertSign,cRLSign' 'subjectKeyIdentifier=hash' \
    '[site]' 'basicConstraints=critical,CA:FALSE' 'keyUsage=critical,digitalSignature,keyEncipherment' \
    'extendedKeyUsage=serverAuth' 'subjectAltName=DNS:github.com'
}
config "Update test throwaway" >ca.cnf
config github.com >site.cnf
openssl req -x509 -newkey rsa:2048 -nodes -days 5 -config ca.cnf -keyout ca.key -out ca.crt
openssl req -newkey rsa:2048 -nodes -config site.cnf -keyout site.key -out site.csr
openssl x509 -req -in site.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 3 -extfile site.cnf -extensions site -out site.crt

case "$(uname -s)" in
Darwin)
  sw_vers -productVersion
  sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain ca.crt || echo "not trusted: exit $?"
  security verify-cert -c site.crt -c ca.crt -p ssl -n github.com || echo "this Mac does not trust the certificate of the feed"
  echo "127.0.0.1 github.com" | sudo tee -a /etc/hosts
  sudo dscacheutil -flushcache
  sudo killall -HUP mDNSResponder || true
  ;;
Linux)
  sudo cp ca.crt /usr/local/share/ca-certificates/update-test.crt
  sudo update-ca-certificates
  echo "127.0.0.1 github.com" | sudo tee -a /etc/hosts
  ;;
*) # Windows: windows.ps1 starts the server
  certutil -addstore -f Root ca.crt
  printf '\r\n127.0.0.1 github.com\r\n' >>/c/Windows/System32/drivers/etc/hosts
  ipconfig //flushdns
  exit 0
  ;;
esac
touch asked.txt
sudo nohup python3 "$HERE/feed.py" "$FEED" >server.log 2>&1 </dev/null &
for _ in $(seq 1 20); do
  if curl -s --cacert ca.crt https://github.com/ready | grep -q "update test feed"; then echo "feed ready"; exit 0; fi
  sleep 1
done
cat server.log
echo "the feed does not answer"
exit 1
