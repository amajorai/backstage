# Cutting a desktop release

Backstage desktop releases are built by GitHub Actions from a tag. Nothing is
built or signed on a laptop. This page is the whole procedure and the
checklist to tick before the tag goes out.

## The workflows

| Workflow | Runs on | What it makes |
| --- | --- | --- |
| `checks.yml` (Checks) | every push to master, every pull request | type ratchet, lint of changed files, desktop unit tests, Rust `cargo check` and `cargo test` on Windows |
| `build.yml` (Build) | every push to master (4 targets), every pull request (Windows only), by hand on any branch (4 targets) | installers as workflow artifacts (no updater signature; the macOS app code signed as below), kept 14 days, named `backstage-<version>-<target>` |
| `release.yml` (Release) | a `v*` tag, or a push to a `release/v*` branch | the GitHub release with notes (a pre-release until all 4 targets are on it), signed updater artifacts, `latest.json` for the in-app updater, sha256 files |
| `e2e-tests.yml` (E2E Tests) | nightly, by hand, or called from another workflow | WebDriver specs against a debug build on Windows |
| `no-machine.yml` (No machine, try again) | after each master Build and each Release | starts the jobs again that never got a machine, up to three times |
| `update-release-notes.yml` | by hand | rewrites the notes of an existing release |
| `update-proof-windows.yml`, `update-proof-macos.yml` (Update proof) | by hand, after a release | installs the release before it, lets the app find the new one and clicks its own "Update ready" prompt; checks the version after the restart (screenshots as artifacts) |

The 4 targets (runner, Rust target, `tauri build` arguments) live in one
place, `.github/actions/desktop-targets/targets.json`. Bun, Rust, the Linux
libraries, the Rust cache and `bun install --frozen-lockfile` live in
`.github/actions/setup-desktop/action.yml`. `build.yml` and `release.yml`
both use them, so a target or setup change is made once. `targets.json` also
lists the files each target must put on a release.

| id | Installer | Notes |
| --- | --- | --- |
| `macos-arm64` | `.dmg` (Apple Silicon) | |
| `macos-x64` | `.dmg` (Intel) | built with `--no-default-features`: no ONNX Runtime prebuilt exists for Intel Macs, so local embeddings fall back to Gemini |
| `linux-x64` | `.deb`, `.rpm`, `.AppImage` | ubuntu-24.04 |
| `windows-x64` | NSIS `.exe` and `.msi` | pre-release tags build the `.exe` only (WiX rejects non-numeric pre-release identifiers) |

## Steps

1. Pick the version (SemVer). A major bump needs the owner's go.
2. Set it in all of these places, in one commit on a branch, through a pull
   request:
   - `apps/desktop/package.json` (`version`)
   - `apps/desktop/src-tauri/Cargo.toml` (`[package] version`)
   - `apps/desktop/src-tauri/tauri.conf.json` (`version`; the installers and
     the in-app updater read this one)
   - `apps/desktop/src-tauri/Cargo.lock` (the `backstage` entry; any
     `cargo check` in `apps/desktop/src-tauri` rewrites it)
   - the `plugin:app|version` answer in `apps/desktop/harness/app-mocks.ts`
     (the whole-app harness page shows it on the About screen)
   Then search the repo for the old version string and update any other
   place that names the app version.
3. Wait for Checks and the pull request Build to pass, merge, and wait for the
   master Build run. Its 4 artifacts must be named `backstage-<version>-...`:
   the "Check the installers carry the app version" step fails the run when
   an installer file name does not carry the version.
4. Work through the checklist below on the master Build artifacts.
5. Tag the release commit on master and push the tag:

   ```sh
   gh variable set RELEASE_HOLD -b v2.0.0
   git tag -a v2.0.0 -m "Short title of the release"
   git push origin v2.0.0
   ```

   The tag subject becomes the release title ("v2.0.0 - Short title").
   Pre-release tags (`-beta.N`, `-alpha.N`, `-rc.N`, `-nightly`) are marked as
   pre-releases. A `release/v2.0.0` branch push runs the same workflow, for a
   release that is not on master yet.
6. Watch the Release run:
   - "Make the release page" makes the page with its notes, as a pre-release.
     The site and the in-app update still offer the release before it.
   - The 4 Release jobs upload their installers, the signed updater files and
     the sha256 files, and add their system to `latest.json`.
   - "Make it the current release" runs when all 4 are green. It checks that
     every file of `targets.json` is there and that `latest.json` offers each
     system this release with the right signature. Only then do the site and
     every installed copy, which reads
     `releases/latest/download/latest.json`, get the new version. A
     pre-release tag stays a pre-release, and so does the tag that the
   repository variable `RELEASE_HOLD` names: that leaves time to test the
   released files and the in-app update before anyone is offered them. When
   the tests pass:

   ```sh
   gh variable delete RELEASE_HOLD
   gh release edit v2.0.0 --prerelease=false --latest
   ```

   A job that got no machine is started again by itself, up to three times.
   After any other failure, start the failed jobs again
   (`gh run rerun <run id> --failed`): the last job then runs too. What is
   missing from a release is printed by
   `bash .github/scripts/release-files.sh amajorai/backstage v2.0.0`.
7. When the notes need fixing, run "Update Release Notes" by hand with the
   tag.

Release signing uses the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. The public key in `tauri.conf.json`
(`plugins.updater.pubkey`) must match it, or no installed copy accepts the
update. Only `release.yml` uses these secrets; `build.yml` turns the updater
artifacts off.

### A tag behind master

A tag does not have to be on the newest commit of master, but when files in
`.github/workflows` have changed on master since that commit, GitHub can refuse
to let the workflow make the page: "Resource not accessible by integration"
(v2.0.25, #345). The workflow no longer names the commit when it makes the
page, which should prevent this. If "Make the release page" still fails with
that message, nothing was built. Make the page with your own sign-in, as a
pre-release and with empty notes (the workflow fills them in), then start the
run again:

```sh
gh release create v2.0.0 --verify-tag --prerelease --title "v2.0.0 - Short title" --notes ""
gh run rerun <run id> --failed
```

A tag runs the workflow files of its own commit. A tag on a commit from before
the change of #345 therefore still publishes with its first finished job: hold
it by hand as a pre-release until all 4 jobs are done.

### macOS code signing (keeps the keychain from asking after updates)

Every macOS build of `release.yml` and `build.yml` is code signed with one
fixed, free, self-signed certificate, "Backstage Self-Signed" (SHA-1
`BE8CF1FA5317836A7257D7D45E056414FC718334`, valid to 2051). No Apple
certificate and no notarization. The keychain item with the storage key trusts
the app by its designated requirement,
`identifier "com.backstage.desktop" and certificate root = H"<sha1>"`, which is
the same in every release; with an ad-hoc signature it was the build's cdhash,
so macOS asked for the login password after every update.

- `.github/actions/macos-signing` imports the p12 from the secrets
  `MACOS_SIGNING_P12_BASE64` and `MACOS_SIGNING_P12_PASSWORD` and refuses any
  other certificate. A release without them fails.
- `.github/scripts/macos-signature-check.sh` fails a build whose app lacks the
  requirement.
- The p12 and its password are kept on the Mac mini in `~/.backstage-signing`
  (owner only). Never commit them and never make a new certificate: a new one
  changes the requirement and brings the prompt back for every Mac user.
- The certificate alone was not enough (#150): the keychain also keeps a
  partition list on each item, and a program with no Apple Team ID is on it
  by its cdhash, which changes with every build. So from 2.0.21 the vault key
  lives in an item owned by Backstage Keychain
  (`Contents/Helpers/Backstage Keychain`, source in
  `apps/desktop/src-tauri/macos/keychain-helper`), a small program that is the
  same signed binary in every release and serves only Backstage. The
  committed binary is shipped as it is; never rebuild or re-sign it.
  `.github/scripts/macos-keychain-helper-check.sh` (run by
  `macos-signature-check.sh`) fails a build whose helper does not have the
  pinned cdhashes, and `keychain-helper.yml` tests it on a runner.
- Updating from 2.0.20 or older asks one last time: the app reads its old
  item (`encryption-key-<hash>`) once and copies the key to the helper's item
  (`vault-key-<hash>`, service `Backstage`). Updates after that ask nothing.
  From 2.0.13 or older (no fixed certificate yet) macOS asks twice when the
  user clicks Allow: once for the item's trusted apps, once for its partition
  list. Always Allow at the first question answers both.

## Checklist before the tag

- [ ] Checks is green on the release commit on master.
- [ ] The master Build run on the release commit is green, with 4 artifacts
      named `backstage-<version>-macos-arm64`, `-macos-x64`, `-linux-x64` and
      `-windows-x64`.
- [ ] The version is the same in all the files of step 2, and the About screen
      of the installed build shows it.
- [ ] The Windows installer from the master Build installs over the last
      released version and the app starts with the user's data in place
      (gallery, recordings, settings).
- [ ] "Installed app test" passes with `build_run_id` set to that Build run:
      captures, a recording, image and video import and export, and the
      ffmpeg picker, on Windows and macOS runners. Try by hand what it lists
      as "not tested here" (camera, microphone, the YouTube sign-in, and on
      macOS the captures when the runner refuses the permission).
- [ ] The macOS Apple Silicon `.dmg` from the master Build opens and the app
      starts (it is self-signed, not notarized, so open it with right click,
      Open).
- [ ] Saved logins (the credential vault) survive the upgrade from v1.5.3, on
      Windows AND on macOS (Security, 2 Dec): install v1.5.3, save at least
      one login, upgrade to the new build, and check that the saved logins are
      still listed and still sign in. The vault key moved from the `.mk` file
      to the OS keyring (`src-tauri/src/storage_key.rs`), so this is the step
      most likely to lose data. Do not tag until both platforms pass. The
      "Vault upgrade test" workflow runs both on GitHub runners, on a Build
      run or, with `new_tag`, on a published release.
- [ ] The released build takes no browser switches from the environment
      (Security, 3 Dec): `webview_args` is compiled into debug builds only.
      On the release commit, `git grep -n -B1 webview_args -- apps/desktop/src-tauri/src/lib.rs`
      must show `#[cfg(debug_assertions)]` on the line before `mod webview_args;`
      and the call inside a `#[cfg(debug_assertions)]` block. Do not tag
      without both.
- [ ] E2E Tests: the last run on master is green, or the cause of its failure
      is known and written in the pull request of the release commit.
- [ ] Release notes: the generated list is readable; write a one line tag
      subject that says what the release is about.
- [ ] While the release is held: the previous version offers the update and
      installs it, on Windows AND on macOS. Run "Update proof (Windows)" and
      "Update proof (macOS)" with `from_tag` set to the previous release,
      `to_version` set to the new one and `update_endpoint` set to
      `https://github.com/amajorai/backstage/releases/download/v2.0.0/latest.json`
      (the new tag); both must pass. Once it is the current release, run both
      again without `update_endpoint`. Also run "Launch proof" with the new tag (the published Windows
      installer starts) and "Vault upgrade test" with `new_tag`.

## Exceptions to the checklist

Every exception needs the owner's go and is written here and in its issue.

- **v2.0.19 (17 Dec 2026):** tagged while the Windows half of the 1.5.3 vault
  upgrade check failed: a YouTube key saved in 1.5.3 is still on disk but is
  not read back after the upgrade (#142). v2.0.18, already released, fails the
  same way and the code involved did not change, so holding v2.0.19 protected
  no one. macOS passed. The check stays in force for the next release.
- **v2.0.25 (31 Dec 2026):** tagged without the steps that need a person: a
  real camera or microphone, the YouTube sign-in, and the installed app on an
  Intel Mac. "Installed app test" had passed on an earlier candidate, not on
  the release commit's own Build; only the version number and Mac test scripts
  differ between the last tested build and the release. It passed again on the
  released files. The CEO agent decided this under the rule to ship finished
  work once its checks pass, because v2.0.24 loses pictures on new Macs (#252,
  #230) and removes paid licenses (#232). The tag was behind master, so the
  release page had to be made by hand (#345).
- **v2.0.26 (1 Jan 2027):** the same steps that need a person were not done: a
  real camera or microphone, the YouTube sign-in, and the installed app on an
  Intel Mac (#107). Everything else of the checklist passed on the released
  files, with the release held until then. Decided by the engineer in charge
  under the team's standing rules, as for v2.0.25. The tests also found two
  faults that v2.0.25 has too, so they did not hold the release: a library from
  1.5.3 can lack tables (#346), and on Windows the chosen display is forgotten
  after it was unplugged (#347). Their fixes go into the next release, and both
  tests must pass there.
