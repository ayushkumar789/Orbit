# Orbit

A native, local-first screen-time tracker for Windows — see exactly where your day went, without sending a single byte of it anywhere else.

![platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0B0F19?style=flat-square)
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

## Download

Grab the latest installer from the [Releases page](https://github.com/ayushkumar789/orbit/releases/latest).

- `Orbit_x64-setup.exe` — recommended, standard Windows installer (NSIS)
- `Orbit_x64_en-US.msi` — alternative MSI installer

Windows SmartScreen may flag the installer as coming from an unrecognized publisher, since it
isn't code-signed. Click **More info → Run anyway**. You're welcome to read the source and build
it yourself instead if you'd rather not take that on faith.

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