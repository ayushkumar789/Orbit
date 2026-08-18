# Orbit

A native, local-first screen-time tracker for Windows — see exactly where your day went, without sending a single byte of it anywhere else.

![platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-0B0F19?style=flat-square)
![license](https://img.shields.io/badge/license-MIT-5EEAD4?style=flat-square)
![stack](https://img.shields.io/badge/stack-Tauri%20%2B%20Rust%20%2B%20React-A78BFA?style=flat-square)

<!-- Replace this with an actual screenshot or short GIF of the Today view once you have one -->
<!-- ![Orbit screenshot](docs/screenshot.png) -->

## Why Orbit

Most screen-time tools on Windows are either bundled parental-control suites, paywalled SaaS
products with a web dashboard you don't need, or free tools that get the basics wrong — counting
idle/AFK time as active use, showing raw process names instead of real app names, or shipping a
UI that looks like it hasn't been touched since Windows 7.

Orbit is none of those. It's a small native app that:

- Tracks active-window time accurately, with real idle detection
- Shows real app names and icons, not `chrome.exe` and `Code`
- Categorizes usage automatically (and lets you override it)
- Keeps every byte of data on your machine — no account, no cloud, no telemetry
- Is fully open source, so you can verify all of the above yourself

## Features

- **Accurate tracking** — polls the active window and system idle time via the Win32 API, so
  time away from the keyboard is never counted as usage.
- **Today / Week / Month views** — a 24-hour "shape of your day" ring, weekly trend charts, and a
  monthly calendar heatmap.
- **Automatic categorization** — apps are sorted into Productivity, Gaming, Communication,
  Entertainment, Social, Browsing, and more, fully reassignable.
- **Focus sessions** — a manual focus/Pomodoro mode that logs its own category.
- **Limits** — optional, per-app or per-category daily limits with a single native notification
  when crossed. No blocking, no nagging.
- **Streaks** — lightweight tracking for goals you actually set yourself.
- **Export** — your data, as CSV or JSON, any time.
- **System tray + autostart** — runs quietly in the background, starts with Windows if you want
  it to.
- **Dark / light / system themes.**
- **Automatic updates** — checks GitHub Releases for signed updates and installs them on your
  say-so. Never auto-installs, never nags about a version you've dismissed.

## Download

Grab the latest installer from the [Releases page](https://github.com/ayushkumar789/orbit/releases/latest).

- `Orbit_x64-setup.exe` — recommended, standard Windows installer (NSIS)
- `Orbit_x64_en-US.msi` — alternative MSI installer

Windows SmartScreen may flag the installer as coming from an unrecognized publisher, since it
isn't code-signed. Click **More info → Run anyway**. You're welcome to read the source and build
it yourself instead if you'd rather not take that on faith.

## macOS

Orbit runs on macOS 11 and later, as a universal build covering both Apple Silicon and Intel.

### Install

Download `Orbit_<version>_universal.dmg` from the
[Releases page](https://github.com/ayushkumar789/Orbit/releases/latest), open it, and drag Orbit
to Applications.

### First launch: getting past the "unidentified developer" warning

Orbit is not signed with an Apple Developer certificate (those cost $99/year), so macOS blocks it
the first time. This is expected, and it only has to be done once.

**The easy way:**

1. Open your **Applications** folder.
2. **Right-click** (or Control-click) **Orbit** → choose **Open**.
   Double-clicking will *not* work here — the right-click menu is what gives you the option to
   continue.
3. A dialog appears saying macOS can't verify the developer. Click **Open**.

That's it. macOS remembers the choice, so from then on Orbit opens normally.

**If you don't see an "Open" button**, macOS Sequoia (15) and later sometimes hide it:

1. Try to open Orbit once (double-click). It will be blocked.
2. Open **System Settings → Privacy & Security**.
3. Scroll down — there will be a message about Orbit being blocked, with an
   **Open Anyway** button. Click it, then confirm.

**Last resort, using Terminal.** Only needed if neither of the above works. Open Terminal
(Applications → Utilities) and paste this, then press Return:

```bash
xattr -dr com.apple.quarantine /Applications/Orbit.app
```

This removes the "downloaded from the internet" flag that triggers the warning. It affects only
Orbit. If you moved Orbit somewhere other than Applications, change the path to match.

### Permissions

macOS keeps active-app information behind permissions, so Orbit asks for two on first run and
explains what each is for before macOS shows its own dialog:

- **Accessibility** — *required.* Lets Orbit see which app is in front. Without it there is
  nothing to track.
- **Screen Recording** — *optional.* Only used to read the **title** of the active window, so you
  can tell one document or tab from another. Orbit tracks apps and time perfectly well without
  it, and it never records or captures your screen.

Grant them in **System Settings → Privacy & Security**. If Orbit was running when you granted
them, quit and reopen it.

### Building from source on macOS

```bash
npm install
npm run tauri dev          # run it
npm run tauri build -- --target universal-apple-darwin --bundles dmg
```

The `.dmg` lands in `src-tauri/target/universal-apple-darwin/release/bundle/dmg/`.

CI builds this automatically on every push to `main` and on release tags — see
`.github/workflows/macos-build.yml`.

## Privacy

Orbit does not have a network layer. It doesn't make outbound requests, doesn't have an account
system, and doesn't collect analytics. All tracked data lives in a local SQLite database at
`%APPDATA%\com.<you>.orbit\orbit.sqlite3`. Nothing leaves your machine unless you export it
yourself.

## Building from source

**Prerequisites**

- [Rust](https://rustup.rs/) (stable toolchain)
- [Node.js](https://nodejs.org/) 18+
- [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) (for
  the Rust/Windows toolchain)
- [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) (preinstalled on
  most up-to-date Windows 10/11 systems)

**Run in development**

```bash
git clone https://github.com/ayushkumar789/orbit.git
cd orbit
npm install
cargo tauri dev
```

**Build a release installer**

```bash
cargo tauri build
```

Installers are output to `src-tauri/target/release/bundle/`.

## Releasing (maintainers)

Orbit updates itself using Tauri's updater plugin. It checks a `latest.json` manifest served
from the GitHub Releases "latest" alias:

```
https://github.com/ayushkumar789/Orbit/releases/latest/download/latest.json
```

Update bundles are signed, and the signature is verified against the public key baked into
`tauri.conf.json`. An unsigned build will produce installers, but **no** update artifacts, and
existing installs will never see it.

**Checklist:** bump version → signed build → generate `latest.json` → upload installers,
`.sig` files and `latest.json` to a GitHub Release tagged `v<version>`.

### 1. Bump the version — always do this first

Set the new version in **both**:

- `src-tauri/tauri.conf.json` → `version`
- `src-tauri/Cargo.toml` → `version`

(and `package.json` to keep them from drifting).

**This is not cosmetic.** The updater compares the version *compiled into the app* against the
`version` field in `latest.json`. It never looks at the GitHub tag name. So if the embedded
version is stale, an installed copy will keep believing it's current and auto-update silently
never fires — no error, no banner, nothing to debug — no matter what the release is tagged.

Orbit shipped six releases while both files still said `0.1.0`, which is exactly this failure
mode. Treat the bump as step one of cutting a release, not an afterthought.

### 2. Build with the signing key

The private key lives at `src-tauri/orbit.key` and is gitignored — it is never committed. Tauri's
CLI reads the key and its password from environment variables, so set both before building.

PowerShell:

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY = (Get-Content -Raw src-tauri/orbit.key)
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "<password chosen when the key was generated>"
npm run tauri build
```

bash / WSL:

```bash
export TAURI_SIGNING_PRIVATE_KEY="$(cat src-tauri/orbit.key)"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="<password chosen when the key was generated>"
npm run tauri build
```

With those set, the build emits the signed update artifacts and a `latest.json` alongside the
normal installers under `src-tauri/target/release/bundle/`.

Because a public key is configured, **an unsigned build now fails on purpose.** Running
`npm run tauri build` without those variables still writes the `.msi` and `.exe` installers, then
exits with:

```
A public key has been found, but no private key. Make sure to set `TAURI_SIGNING_PRIVATE_KEY` environment variable.
```

That's the guard working — it stops a release going out that existing installs could never
update to. Set both variables in the *same* shell as the build and re-run.

### 3. Generate `latest.json`

```bash
npm run generate-update-manifest
```

`tauri build` signs the installers but cannot write this file itself — the manifest has to embed
the final GitHub Release download URL, which the build has no way to know in advance. The script
reads the version from `tauri.conf.json`, pulls the signature from the NSIS installer's `.sig`,
and writes `src-tauri/target/release/bundle/latest.json`.

It refuses to write a manifest it can't stand behind: if the installer or its `.sig` is missing
(i.e. the build wasn't signed), it exits with an error rather than emitting a placeholder.

### 4. Attach everything to the GitHub Release

Create a release tagged `v<version>` and attach:

| File | Purpose |
| --- | --- |
| `Orbit_x64-setup.exe` | NSIS installer (recommended download) |
| `Orbit_x64_en-US.msi` | MSI installer |
| `Orbit_x64-setup.nsis.zip` + `.sig` | the signed update bundle the updater downloads |
| `latest.json` | **required** — the manifest the updater reads |

`latest.json` must be attached to **every** release from now on. Without it the updater's
endpoint 404s and existing installs silently stay on their current version.

### 5. Verify

Install the previous release, launch it, and confirm it offers the new version. The updater
checks a few seconds after launch and also on demand via **Settings → Updates → Check for
updates**.

## Tech stack

- [Tauri v2](https://tauri.app/) — native shell, ~10x smaller footprint than Electron
- Rust — background tracking, Win32 API integration, SQLite storage
- React + TypeScript + Tailwind CSS + Framer Motion — the frontend
- SQLite (via `rusqlite`) — local data storage, no server required

## Roadmap / ideas

- [ ] macOS/Linux support
- [ ] Weekly digest notification
- [ ] Per-monitor / multi-display awareness

Contributions and issues welcome — see [Contributing](#contributing) below.

## Contributing

Issues and pull requests are welcome. For anything non-trivial, please open an issue first to
discuss the change before putting in the work.

## License

[MIT](LICENSE) — do what you want with it, just keep the license notice.