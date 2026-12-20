// Backstage Keychain (#150): the one program that opens Backstage's vault key
// in the macOS login keychain. Backstage.app runs it from
// Contents/Helpers/Backstage Keychain.
//
// Why a separate program. Since macOS 10.12 every keychain item has a
// partition list, and macOS asks for the login password when a program that
// is not on it reads the item. A program signed by Apple or with an Apple Team
// ID is listed by its team; any other signed program, Backstage included (it
// is signed with its own certificate, which has no Team ID), is listed by its
// cdhash, the hash of that exact build. So every Backstage release was a new
// program to the keychain and asked for the password after the update.
//
// This program does not change between releases: the same bytes (the
// committed binary next to this file), signed with the same certificate and
// identifier, have the same cdhash in every release. The item it creates
// stays readable by it, with no prompt, across updates of the app around it.
//
// It serves only its parent process, and only when the parent is Backstage
// signed with the Backstage certificate (PARENT_REQUIREMENT): any other caller
// gets nothing. Other programs that read the item directly still meet the
// keychain's own prompt.
//
// DO NOT CHANGE this file or rebuild the committed binary: a new build has a
// new cdhash and brings the password prompt back, once, for every Mac user.
// The release fails when the signed helper's cdhash is not the pinned one
// (.github/scripts/macos-keychain-helper-check.sh).
//
//   backstage-keychain get <service> <account>     prints the secret as hex
//   backstage-keychain set <service> <account>     reads the secret as hex on stdin
//   backstage-keychain delete <service> <account>
//
// Exit status: 0 done, 3 no such item, 4 the caller is not Backstage, 5 the
// keychain would have asked the user but BACKSTAGE_KEYCHAIN_NO_UI is set (the
// CI tests set it to prove that nothing asks), 1 any other failure (the reason
// on stderr), 64 bad usage.

#define __STDC_WANT_LIB_EXT1__ 1 // memset_s

#include <CoreFoundation/CoreFoundation.h>
#include <Security/Security.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#pragma clang diagnostic ignored "-Wdeprecated-declarations"

#define PARENT_REQUIREMENT                                                     \
  "identifier \"com.backstage.desktop\" and certificate leaf = "               \
  "H\"be8cf1fa5317836a7257d7d45e056414fc718334\""

enum { DONE = 0, FAILED = 1, NOT_FOUND = 3, REFUSED = 4, NEEDS_USER = 5, USAGE = 64 };

enum { MAX_NAME = 512, MAX_SECRET = 4096 };

static int keychain_failure(const char *what, OSStatus status) {
  if (status == errSecItemNotFound) return NOT_FOUND;
  fprintf(stderr, "backstage-keychain: %s failed (OSStatus %d)\n", what, (int)status);
  if (getenv("BACKSTAGE_KEYCHAIN_NO_UI") &&
      (status == errSecInteractionNotAllowed || status == errSecAuthFailed))
    return NEEDS_USER;
  return FAILED;
}

// True when the parent process is Backstage.app signed with the Backstage
// certificate. A parent that exits while it is checked hands its children to
// launchd, so the parent id is read again after the check.
static int parent_is_backstage(void) {
  pid_t parent = getppid();
  if (parent <= 1) return 0;
  int trusted = 0;
  CFNumberRef pid = CFNumberCreate(NULL, kCFNumberIntType, &parent);
  const void *keys[] = {kSecGuestAttributePid};
  const void *values[] = {pid};
  CFDictionaryRef attributes =
      CFDictionaryCreate(NULL, keys, values, 1, &kCFTypeDictionaryKeyCallBacks,
                         &kCFTypeDictionaryValueCallBacks);
  SecCodeRef code = NULL;
  SecRequirementRef requirement = NULL;
  OSStatus status = SecCodeCopyGuestWithAttributes(NULL, attributes, kSecCSDefaultFlags, &code);
  if (status == errSecSuccess)
    status = SecRequirementCreateWithString(CFSTR(PARENT_REQUIREMENT), kSecCSDefaultFlags,
                                            &requirement);
  if (status == errSecSuccess)
    status = SecCodeCheckValidity(code, kSecCSDefaultFlags, requirement);
  if (status == errSecSuccess)
    trusted = getppid() == parent;
  else
    fprintf(stderr, "backstage-keychain: the caller is not Backstage (OSStatus %d)\n", (int)status);
  if (requirement) CFRelease(requirement);
  if (code) CFRelease(code);
  CFRelease(attributes);
  CFRelease(pid);
  return trusted;
}

static int hex_value(int c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}

// Reads one line of hex from stdin into bytes. Returns the byte count, or -1.
static long read_hex_secret(unsigned char *bytes, size_t capacity) {
  static char line[2 * MAX_SECRET + 3];
  if (!fgets(line, sizeof line, stdin)) return -1;
  size_t length = strcspn(line, "\r\n");
  long result = -1;
  if (length > 0 && length % 2 == 0 && length / 2 <= capacity) {
    result = (long)(length / 2);
    for (size_t i = 0; i < length / 2; i++) {
      int high = hex_value(line[2 * i]), low = hex_value(line[2 * i + 1]);
      if (high < 0 || low < 0) {
        result = -1;
        break;
      }
      bytes[i] = (unsigned char)(high << 4 | low);
    }
  }
  memset_s(line, sizeof line, 0, sizeof line);
  return result;
}

static int get(const char *service, const char *account) {
  UInt32 length = 0;
  void *data = NULL;
  OSStatus status = SecKeychainFindGenericPassword(NULL, (UInt32)strlen(service), service,
                                                   (UInt32)strlen(account), account, &length,
                                                   &data, NULL);
  if (status != errSecSuccess) return keychain_failure("read", status);
  const unsigned char *bytes = data;
  for (UInt32 i = 0; i < length; i++) printf("%02x", bytes[i]);
  printf("\n");
  memset_s(data, length, 0, length);
  SecKeychainItemFreeContent(NULL, data);
  return fflush(stdout) == 0 ? DONE : FAILED;
}

static int set(const char *service, const char *account) {
  static unsigned char secret[MAX_SECRET];
  long length = read_hex_secret(secret, sizeof secret);
  if (length < 0) {
    fprintf(stderr, "backstage-keychain: set expects one line of hex on stdin\n");
    return USAGE;
  }
  SecKeychainItemRef item = NULL;
  OSStatus status = SecKeychainFindGenericPassword(NULL, (UInt32)strlen(service), service,
                                                   (UInt32)strlen(account), account, NULL,
                                                   NULL, &item);
  if (status == errSecSuccess) {
    status = SecKeychainItemModifyAttributesAndData(item, NULL, (UInt32)length, secret);
    CFRelease(item);
  } else if (status == errSecItemNotFound) {
    // A new item: the keychain makes this program its owner, trusts it and
    // puts its cdhash on the partition list.
    status = SecKeychainAddGenericPassword(NULL, (UInt32)strlen(service), service,
                                           (UInt32)strlen(account), account, (UInt32)length,
                                           secret, NULL);
  }
  memset_s(secret, sizeof secret, 0, sizeof secret);
  return status == errSecSuccess ? DONE : keychain_failure("write", status);
}

static int delete(const char *service, const char *account) {
  SecKeychainItemRef item = NULL;
  OSStatus status = SecKeychainFindGenericPassword(NULL, (UInt32)strlen(service), service,
                                                   (UInt32)strlen(account), account, NULL,
                                                   NULL, &item);
  if (status == errSecSuccess) {
    status = SecKeychainItemDelete(item);
    CFRelease(item);
  }
  return status == errSecSuccess ? DONE : keychain_failure("delete", status);
}

int main(int argc, char **argv) {
  if (argc != 4 || !argv[2][0] || !argv[3][0] || strlen(argv[2]) > MAX_NAME ||
      strlen(argv[3]) > MAX_NAME) {
    fprintf(stderr, "usage: backstage-keychain get|set|delete <service> <account>\n");
    return USAGE;
  }
  if (!parent_is_backstage()) return REFUSED;
  if (getenv("BACKSTAGE_KEYCHAIN_NO_UI")) SecKeychainSetUserInteractionAllowed(false);
  if (strcmp(argv[1], "get") == 0) return get(argv[2], argv[3]);
  if (strcmp(argv[1], "set") == 0) return set(argv[2], argv[3]);
  if (strcmp(argv[1], "delete") == 0) return delete(argv[2], argv[3]);
  fprintf(stderr, "usage: backstage-keychain get|set|delete <service> <account>\n");
  return USAGE;
}
