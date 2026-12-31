# The relay of Backstage Together: the official iroh-relay with our settings.
# README.md says how to run it.
#
# Pinned by digest, so nobody can put another program behind the same name.
# To update: README.md, "Update".
FROM n0computer/iroh-relay:v1.7.0@sha256:078355bb51c14833cdf023563767df6e76d72d08f19c47e983c27608b4f229c0

COPY --chmod=755 start.sh /usr/local/bin/start-relay

# The certificate stays here, so a restart does not ask for a new one.
RUN mkdir -p /var/lib/relay && chown 65532:65532 /var/lib/relay && chmod 700 /var/lib/relay
VOLUME /var/lib/relay

# Errors only, and warnings of the relay itself, such as an account server that
# does not answer. Addresses of clients are in "info" lines: do not turn those
# on for longer than a problem takes to find.
ENV RUST_LOG=error,iroh_relay=warn

USER 65532:65532
EXPOSE 80 443 7842/udp
# The relay stops by itself only on this signal.
STOPSIGNAL SIGINT

# Healthy means that there is a certificate and the relay answers over HTTPS.
HEALTHCHECK --interval=30s --timeout=5s --retries=3 --start-period=120s --start-interval=2s \
  CMD wget -q -T 4 --no-check-certificate -O /dev/null https://127.0.0.1/healthz || exit 1

ENTRYPOINT ["/usr/local/bin/start-relay"]
