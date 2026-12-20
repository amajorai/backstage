// Test stand-in for Backstage.app (keychain-helper-test.sh). Signed like the
// app (identifier com.backstage.desktop, the Backstage certificate), it runs
// the keychain helper as its child, the way the app does:
//   parent <helper> get|set|delete <service> <account>
// or opens an item itself, the way Backstage 2.0.20 and older did:
//   parent direct-get|direct-set <service> <account>   (hex on stdout / stdin)
// Each build is given another VARIANT, so each is a different program (a
// different cdhash) to the keychain, like two releases of the app.
#include <Security/Security.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>

#pragma clang diagnostic ignored "-Wdeprecated-declarations"

extern char **environ;

const char *variant = "keychain helper test parent " VARIANT;

static int direct(const char *mode, const char *service, const char *account) {
  if (getenv("BACKSTAGE_KEYCHAIN_NO_UI")) SecKeychainSetUserInteractionAllowed(false);
  OSStatus status;
  if (strcmp(mode, "direct-get") == 0) {
    UInt32 length = 0;
    void *data = NULL;
    status = SecKeychainFindGenericPassword(NULL, (UInt32)strlen(service), service,
                                            (UInt32)strlen(account), account, &length, &data,
                                            NULL);
    if (status == errSecSuccess) {
      for (UInt32 i = 0; i < length; i++) printf("%02x", ((unsigned char *)data)[i]);
      printf("\n");
      SecKeychainItemFreeContent(NULL, data);
    }
  } else {
    char line[256];
    unsigned char bytes[128];
    size_t n = 0;
    if (!fgets(line, sizeof line, stdin)) return 64;
    for (; n < sizeof bytes && sscanf(line + 2 * n, "%2hhx", &bytes[n]) == 1; n++) {}
    status = SecKeychainAddGenericPassword(NULL, (UInt32)strlen(service), service,
                                           (UInt32)strlen(account), account, (UInt32)n, bytes,
                                           NULL);
  }
  if (status != errSecSuccess) fprintf(stderr, "%s: OSStatus %d\n", mode, (int)status);
  return status == errSecSuccess ? 0 : 10;
}

int main(int argc, char **argv) {
  if (argc == 4 && strncmp(argv[1], "direct-", 7) == 0) return direct(argv[1], argv[2], argv[3]);
  if (argc < 2) {
    puts(variant);
    return 64;
  }
  pid_t child;
  if (posix_spawn(&child, argv[1], NULL, NULL, argv + 1, environ) != 0) return 70;
  int status = 0;
  if (waitpid(child, &status, 0) < 0) return 71;
  return WIFEXITED(status) ? WEXITSTATUS(status) : 72;
}
