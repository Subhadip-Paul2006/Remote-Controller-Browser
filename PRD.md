# 📋 Product Requirements Document (PRD)
## PC Remote Lock

| Field | Detail |
|---|---|
| **Product Name** | PC Remote Lock |
| **Version** | 1.0 |
| **Document Type** | Primary PRD — as-built, covering work done till date |
| **Project Start** | 30 July 2026 (first commit) |
| **Document Date** | 04 August 2026 |
| **Platform** | Windows 10/11 (host), any modern browser (client) |
| **Stack** | Python 3 / Flask 3.x, Werkzeug, ctypes (Win32 API), vanilla HTML/CSS/JS |
| **Repository** | Local git repo, 6 commits (30 Jul – 03 Aug 2026) |

---

## 1. 🎯 Purpose & Problem Statement

### 1.1 Problem
Users frequently step away from their Windows PC while working from home and want to:
- Lock the PC quickly without walking back to it.
- Monitor whether the PC is awake, asleep, or offline.
- Power the machine down (or wake it) from bed/another room using a phone.

Existing remote-desktop tools are heavy, require accounts with third-party clouds, and aren't optimized for quick "power actions" on the same LAN.

### 1.2 Solution
A **self-hosted, zero-cloud, single-file-config** Flask web app that runs directly on the target PC and exposes a mobile-first dashboard over the local network. All commands execute on the host via native Windows APIs (`user32`, `powrprof`, `shutdown.exe`) — no agents, no accounts, no internet dependency.

### 1.3 Goals
- ✅ Single-tap lock / sleep / shutdown / wake from any browser on the LAN.
- ✅ Sub-5-second visibility into whether the PC is online or offline.
- ✅ Strong-enough security for a trusted LAN (hashed password, CSRF, session expiry).
- ✅ Works with plain Python + Flask — no build step, no external services.

### 1.4 Non-Goals (explicitly out of scope for v1.0)
- ❌ Multi-user support / role-based access.
- ❌ Internet exposure without a user-managed reverse proxy.
- ❌ Controlling machines other than the one the server runs on (except WoL broadcast).
- ❌ Real process/app management (it's power control, not a full RMM).

---

## 2. 👥 Target Users & Personas

| Persona | Need | How the product serves it |
|---|---|---|
| **WFH professional** | Quickly lock PC when family/roommates walk in | One tap on the phone dashboard → `LockWorkStation()` |
| **Power user with PC in another room** | Check if PC finished rendering/compiling before going over | Landing page shows live online/offline + uptime, no login required |
| **Energy-conscious user** | Shut the PC down from bed | One-tap shutdown/sleep |
| **User with headless/media PC** | Wake the machine without pressing the power button | Wake-on-LAN button |

---

## 3. ✨ Feature Set (as shipped)

### 3.1 Authentication & Security
| Feature | Implementation | Status |
|---|---|---|
| Password login | Werkzeug hash (`scrypt:32768:8:1`) verified via `check_password_hash()` | ✅ Shipped |
| CSRF protection | Per-session 64-hex token in form body or `X-CSRF-Token` header | ✅ Shipped |
| Session timeout | Configurable permanent session (default 15 min) | ✅ Shipped |
| Session fixation defense | `session.clear()` before creating authenticated session | ✅ Shipped |
| Brute-force visibility | Failed/closed attempts logged to `web/app.log` | ✅ Shipped |
| Reverse-proxy support | `werkzeug.middleware.proxy_fix.ProxyFix` (X-Forwarded-For/Proto/Host/Port/Prefix) | ✅ Shipped |
| TLS/HTTPS | ❌ Not built-in (documented as hardening step) | ❌ Out of scope |

### 3.2 Power Control (core feature)
| Command | Endpoint | Mechanism | Status |
|---|---|---|---|
| 🔒 Lock screen | `POST /api/lock` | `ctypes.windll.user32.LockWorkStation()` | ✅ |
| 😴 Sleep | `POST /api/sleep` | `ctypes.windll.powrprof.SetSuspendState(0, 1, 0)` — wakes events left **enabled** so WoL still works | ✅ |
| ❌ Shutdown | `POST /api/shutdown` | `shutdown /s /t 1 /f` via `os.system` | ✅ |
| ⚡ Wake-on-LAN | `POST /api/wake` | UDP broadcast `255.255.255.255:9` with 6×`0xFF` + 16× target MAC | ✅ |
| 🔄 Restart | — | Not implemented (dropped in v1) | ❌ |

### 3.3 Live Presence System
| Component | Detail | Status |
|---|---|---|
| Heartbeat writer | Daemon thread in `presence.py` rewrites `status.json` every 5 s while app runs | ✅ |
| Session-started tracking | Persists `sessionStarted` across heartbeats until offline | ✅ |
| Shutdown detection | Hidden Win32 window listening for `WM_QUERYENDSESSION` / `WM_ENDSESSION` → writes `offline` | ✅ |
| Sleep detection | Listens for `WM_POWERBROADCAST` + `PBT_APMSUSPEND` → writes `offline` | ✅ |
| Graceful exit | Handles `SIGINT`, `SIGBREAK`, and `atexit` → writes `offline` | ✅ |
| Public status endpoint | `GET /status.json` (unauthenticated, powers the landing page live card) | ✅ |

### 3.4 User Interface
| Page | Features | Status |
|---|---|---|
| **Landing** (`/`) | Boot-sequence animation, live server readout (device, IP, time, uptime), live presence card, CTA to login | ✅ |
| **Login** (`/login`) | Password field, CSRF hidden token, error feedback, Matrix background | ✅ |
| **Dashboard** (`/dashboard`) | Live presence card, server-info card (3 s polling), power control card, theme toggle, logout, success overlays | ✅ |
| **Theme** | Light/dark toggle persisted in `localStorage` | ✅ |
| **Aesthetic** | "Matrix" digital-rain canvas + glassmorphism + terminal typography | ✅ |
| **Reduced motion** | Respects `prefers-reduced-motion` for the Matrix canvas | ✅ |

### 3.5 Resilience / Failure Handling
| Feature | Detail | Status |
|---|---|---|
| Fallback-domain redirect | When `fallback_domain` is configured, the dashboard HEAD-probes it every 5 s; on 502/503/504/530 or 2 consecutive network failures, the browser redirects there — useful behind tunnels like Cloudflare | ✅ |
| Offline redirect | When `/status.json` flips to `offline` and a fallback is set, the dashboard redirects | ✅ |
| Disconnected badge | If `/api/status` fails, UI shows `Disconnected` state instead of crashing | ✅ |
| Head-probe endpoint | Any `HEAD` request short-circuits with `200` for uptime monitors | ✅ |

---

## 4. 🏗️ Technical Architecture

### 4.1 Layout
```
D:\remote
├── config.json               # secrets + runtime config (gitignored)
├── config.json.example       # public template
├── status.json               # presence heartbeat (gitignored)
├── requirements.txt          # Flask>=3.0.0 (only dependency)
├── start.bat                 # autodetects Python from registry, runs web\app.py
├── README.md                 # end-user documentation
├── WORKFLOW.md               # Hinglish internals walkthrough
├── PRD.md                    # this file
└── web/
    ├── app.py                # 306 LoC — Flask app, auth, routes, Win32 calls
    ├── presence.py           # 211 LoC — presence daemon + hidden Win32 listener
    ├── app.log               # runtime log (gitignored)
    ├── static/
    │   ├── css/style.css     # 320 LoC — glass / terminal theme
    │   └── js/main.js        # 527 LoC — polling, commands, presence formatting
    └── templates/
        ├── landing.html      # public status page
        ├── login.html        # auth form
        └── dashboard.html    # main control UI
```

### 4.2 Request Lifecycle (every request)
1. `@before_request` runs:
   - `HEAD` → short-circuit `200`.
   - Page routes get a CSRF token if missing.
   - Logged-in sessions are marked permanent (rolling 15-min expiry).
   - `POST` → CSRF verified (form field or header).
   - Non-public route + no session → `401` (API) or redirect to `/login` (browser).
2. Route executes the actual work and returns JSON or HTML.
3. All significant events (logins, command invocations, errors) go to `web/app.log` and stdout.

### 4.3 REST API Surface
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/` | Public | Landing page |
| GET/POST | `/login` | Public | Login form + handler |
| GET/POST | `/logout` | Authed | Clear session |
| GET | `/dashboard` | Authed | Main UI |
| GET | `/status.json` | Public | Presence heartbeat |
| GET | `/api/status` | Authed | Time (IST), uptime, device, IP, MAC |
| POST | `/api/lock` | Authed+CSRF | Lock workstation |
| POST | `/api/sleep` | Authed+CSRF | Suspend system |
| POST | `/api/shutdown` | Authed+CSRF | Forced shutdown |
| POST | `/api/wake` | Authed+CSRF | WoL broadcast to `target_mac` |

### 4.4 Data Model
There is **no database**. State lives in two small JSON files plus the Flask session cookie.

**`config.json`** (user-managed, sensitive, gitignored)
```json
{
  "password_hash": "scrypt:32768:8:1$...",
  "secret_key": "5c98c1b5...",
  "session_timeout_minutes": 15,
  "port": 5000,
  "target_mac": "98:BD:80:BF:36:63",
  "fallback_domain": ""
}
```
`target_mac` auto-populates on first run via `uuid.getnode()` if left empty.

**`status.json`** (machine-managed, rewritten every 5 s)
```json
{
  "status": "online",
  "sessionStarted": "2026-08-03T21:08:15+05:30",
  "lastSeen": "2026-08-03T21:22:24+05:30",
  "activity": "Working on laptop",
  "device": "Destructive-LOQ",
  "version": "1.0"
}
```

### 4.5 Concurrency Model
- Flask's built-in threaded dev server handles HTTP requests.
- `presence.py` runs 2 daemon threads alongside:
  - `PresenceDaemon` — heartbeat loop.
  - `WindowsMessageListener` — Win32 message pump for session/power events.
- No locks are needed: threads only *write* `status.json`; the HTTP layer only *reads* it.

---

## 5. ✅ What's Been Done (changelog from git history)

| Commit | Date | Work |
|---|---|---|
| `789f197` | 30 Jul 2026 | First commit — initial project skeleton |
| `63fd2a6` | — | Addition of core files (Flask app, templates, presence) |
| `09ee5aa` | — | Moved project files to repo root; excluded `venv/` from git |
| `7975577` | — | Additional feature files |
| `4ce6fda` | 03 Aug 2026 | README rewritten to match as-built behavior |
| `13ee152` | 03 Aug 2026 | WORKFLOW.md written (Hinglish internals doc) |

### Delivered by v1.0
- ✅ Full auth flow (login/logout/CSRF/session expiry).
- ✅ 4 working power commands via native Windows APIs.
- ✅ Presence system that survives Ctrl+C, logoff, shutdown, and sleep.
- ✅ Mobile-responsive Matrix-themed UI with dark/light mode.
- ✅ Fallback-domain redirect logic for tunnel-based deployments.
- ✅ Self-documenting ops files (`README.md`, `WORKFLOW.md`, this PRD).

---

## 6. 🚫 Known Limitations (as of this PRD)

| # | Limitation | Impact | Mitigation today |
|---|---|---|---|
| 1 | Plain HTTP only | Credentials/session sniffable on hostile LANs | Use a TLS-terminating reverse proxy (Caddy/Nginx/Cloudflare Tunnel) |
| 2 | Single shared password | No per-user audit trail | Treat as single-admin tool |
| 3 | No login rate limiting | Weak passwords brute-forceable if exposed | Keep bound to LAN / proxy-side rate limit |
| 4 | Dev server (Werkzeug) | Not meant for high traffic — fine for 1 user on LAN | Documented; swap for waitress if needed |
| 5 | Windows-only | No Linux/macOS support | Out of scope |
| 6 | No restart command | User must power-on manually after shutdown | Wake-on-LAN covers powered-off case if BIOS allows |
| 7 | `shutdown /f` is forceful | Unsaved work is lost | Documented behavior; deliberate |
| 8 | Auto-detected MAC may be wrong on multi-NIC machines | WoL may target the wrong adapter | Manually edit `config.json` |
| 9 | Session secret not persisted in `config.json.example` docs | Sessions invalidate on restart unless user sets `secret_key` | Documented in README |

---

## 7. 🛣️ Future Roadmap (not committed)

| Priority | Idea | Notes |
|---|---|---|
| P1 | Hibernate command (`/api/hibernate`) | Same pattern as sleep via `SetSuspendState(1,1,0)` |
| P1 | Restart command (`/api/restart`) | `shutdown /r /t 1 /f` — symmetrical to shutdown |
| P2 | Switch to `waitress` for production-grade WSGI | One-line change, better stability |
| P2 | Config UI (change password/MAC from dashboard) | Eliminates manual JSON edits |
| P3 | Optional token-based API for scripting | For cron / Task Scheduler integration |
| P3 | Mobile home-screen PWA manifest | "Add to home screen" for one-tap access |

---

## 8. 📏 Success Metrics (how we know it's working)

Since this is a personal/self-hosted tool, "success" is operational, not commercial:

| Metric | Target | How to observe |
|---|---|---|
| Command round-trip time | < 1 s on LAN | UI success overlay shows immediately |
| Presence freshness | ≤ 5 s staleness | `lastSeen` in `status.json` |
| Offline detection on shutdown/sleep | Immediate | Dashboard flips to redirect/unavailable before PC fully off |
| Failed login visibility | 100% logged | Entries appear in `web/app.log` |
| Setup time on a new PC | < 5 min | Follow README steps |

---

## 9. 📚 Related Documents

- [`README.md`](./README.md) — user-facing install/run/usage guide.
- [`WORKFLOW.md`](./WORKFLOW.md) — Hinglish walkthrough of the internal flow.
- [`config.json.example`](./config.json.example) — configuration template.
- [`requirements.txt`](./requirements.txt) — single dependency: `Flask>=3.0.0`.

---

*Document ends. v1.0 of PC Remote Lock is feature-complete per Section 3 and running in production on the author's primary workstation.*
