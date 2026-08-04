# 🔄 PC Remote Lock — Workflow (Hinglish)

Yeh document explain karta hai ki **PC Remote Lock** project kaam kaise karta hai — server start se lekar phone se PC lock karne tak. Poora flow step-by-step, Hinglish me.

---

## 🎯 Project Kya Hai?

Ek chhota sa **Flask web server** jo tumhare Windows PC par chalta hai. Phone ya kisi bhi device ke browser se us PC ko **lock, sleep, shutdown, ya wake (Wake-on-LAN)** kar sakte ho — sab same Wi-Fi / LAN network par.

---

## 📂 Files Ka Overview

```
├── config.json          → password hash, secret key, port, MAC, timeout
├── status.json          → live presence state (har 5 sec update hota hai)
├── start.bat            → launcher script (Python detect karke app.py chalaata hai)
└── web/
    ├── app.py           → main Flask app (routes + auth + power commands + SSE endpoint /api/events)
    ├── presence.py      → background presence tracker (online/offline detect) + in-process SSE broadcaster
    ├── app.log          → server logs
    ├── templates/       → landing.html, login.html, dashboard.html
    └── static/          → CSS + main.js (SSE client with polling fallback)
```

---

## 🚦 End-to-End Workflow

### 1️⃣ Server Start (`start.bat` → `web/app.py`)

- `start.bat` pehle Windows registry me se Python detect karta hai, phir `web/app.py` run karta hai.
- `app.py` start hote hi ye kaam hota hai:
  1. **`config.json` load hota hai.** Agar missing ya corrupt hai to server turant exit (sirf log me error).
  2. **`target_mac` check.** Agar config me MAC khaali hai, to `uuid.getnode()` se **current machine ka MAC auto-detect** karke config me wapas likh diya jaata hai.
  3. **Flask secret key set** hoti hai (config se, warna random).
  4. **Presence system start hota hai** (`presence.py` ka `start_presence_system()` call hota hai) — iske baare me neeche detail hai.
  5. Server **`0.0.0.0:5000`** par listen karta hai, matlab LAN ke saare devices se accessible.

### 2️⃣ Presence System Kya Karta Hai? (`web/presence.py`)

Ye ek alag background system hai jo batata hai ki **"PC zinda hai ya band ho raha"**:

- **Heartbeat thread:** Har **5 second** me `status.json` ko overwrite karta hai with:
  - `status: "online"`
  - `sessionStarted` (pehle (pehli baar set hote hi fix rehta hai)
  - `lastSeen` (current time, IST)
  - `activity: "Working on laptop"`, `device`, `version`
- **Hidden Win32 window:** `ctypes` se ek invisible Windows window banaata hai jo OS ke messages sunta hai:
  - `WM_QUERYENDSESSION` / `WM_ENDSESSION` → Windows **shutdown/sign-out** ho raha → turant `status: "offline"` likhta hai.
  - `WM_POWERBROADCAST` + `PBT_APMSUSPEND` → PC **sleep** me jaa raha → `offline` likhta hai.
- **Exit handlers:** `Ctrl+C` (`SIGINT`), `SIGBREAK`, aur normal `atexit` — sab par `offline` status likh ke exit hota hai.

> 💡 **Iska fayda:** Dashboard agar 5+ second tak `online` heartbeat nahi dekhta (matlab `status.json` stale hai ya `offline` likha hai), to samajh jaata hai PC band/so gaya.

### 3️⃣ User Browser Kholta Hai (Landing Page)

- `GET /` par **landing.html** render hota hai (login ke bina bhi dikhta hai — public page):
  - Ek chhota **"boot sequence" animation** (taaki terminal jaisa lage).
  - **SYSTEM READOUT card**: device name, IP address, server time, uptime.
  - **LIVE presence card**: `status.json` ka data dikhata hai (yeh card har 5 sec me refresh hota hai — isse koi bhi, bina login kiye, dekh sakta hai ki PC online hai ya nahi).
- Neeche **"access_terminal"** button → `/login` par le jaata hai.

### 4️⃣ Login (Authentication)

- `GET /login` → login form. Pehli baar page load pe session me ek **CSRF token** ban jaata hai.
- `POST /login` par ye hota hai:
  1. **CSRF check** — form ka `csrf_token` session ke token se match ho, warna `400` error.
  2. Password ko `config.json` ke `password_hash` se **`check_password_hash()`** (Werkzeug scrypt/PBKDF2) se verify kiya jaata hai — **plaintext kabhi store/compare nahi hota**.
  3. Sahi password → `session.clear()` (session fixation attack se bachne ke liye) → `logged_in = True` + naya CSRF token → **dashboard redirect**.
  4. Galat password → log file me warning + "Invalid password" message.

### 5️⃣ Dashboard (`/dashboard`)

Login ke baad dashboard dikhta hai jisme 3 cards hote hain:

| Card | Kya dikhata hai | Data ka source |
|---|---|---|
| **Live Presence** | Online/Offline status, activity, session start time, live duration | `/status.json` (har 5 sec poll) |
| **Server Info** | Device, IP, uptime, server time (IST), MAC, connection badge | `/api/status` (har 3 sec poll) |
| **System Commands** | Lock / Sleep / Shutdown / Wake-on-LAN buttons | `/api/*` POST calls |

Saath me ek **theme toggle** (light/dark) aur Matrix-style background bhi hai — pure aesthetic ke liye.

### 6️⃣ Har Request Pe Security Check (`@app.before_request`)

Koi bhi request aaye, ye pipeline chalti hai:

1. **`HEAD` request?** → turant `200` return (uptime monitoring probes ke liye).
2. **CSRF token initialize** ho jaata hai jab `/`, `/login`, ya `/dashboard` render ho raha ho.
3. **Logged-in session** hai to `session.permanent = True` → Flask usko `session_timeout_minutes` (default 15 min) baad auto-expire karega.
4. **POST request?** → `csrf_token` (form body ya `X-CSRF-Token` header se) session ke token se match hona chahiye. Match nahi → `400 CSRF violation`.
5. **Auth guard** — public endpoints ke alawa (landing, login, static, `status.json`) baaki sab me `logged_in` hona zaroori hai:
   - API request hai (`/api/...`) → `401` JSON error
   - Browser request hai → `/login` redirect

### 7️⃣ Power Commands (Dashboard Buttons)

Har button ek **authenticated POST** bhejta hai CSRF token ke saath:

| Button | Endpoint | Backend me kya hota hai |
|---|---|---|
| 🔒 **lockscreen** | `POST /api/lock` | `ctypes.windll.user32.LockWorkStation()` — Windows API ka native call, turant lock screen aa jaata hai |
| 😴 **sleep** | `POST /api/sleep` | `ctypes.windll.powrprof.SetSuspendState(0, 1, 0)` — PC suspend mode me; **wake events enabled rehte hain** taaki Wake-on-LAN kaam kare |
| ❌ **poweroff** | `POST /api/shutdown` | `os.system("shutdown /s /t 1 /f")` — 1 second me forced shutdown |
| ⚡ **wake_on_lan** | `POST /api/wake` | `config.target_mac` ka **magic packet** (6×`0xFF` + 16× MAC) UDP broadcast `255.255.255.255:9` par bheja jaata hai |

- Success hone par ek **terminal-style success overlay** 3 second dikhta hai.
- Error hone par alert popup + `app.log` me detail log ho jaata hai.
- Sleep/Shutdown ke andar hi presence system ke Win32 listener ko `PBT_APMSUSPEND` / `WM_ENDSESSION` milta hai aur vo `status.json` ko `offline` mark kar deta hai — **isliye dashboard ko pata chal jaata hai PC gaya**.

### 8️⃣ Live Updates (SSE push + polling fallback)

Pehle `static/js/main.js` teen alag **polling loops** chalata tha. Ab wo
**Server-Sent Events (SSE)** pe switch ho gaya hai, polling sirf fallback ke
liye bacha hai:

1. **SSE stream (`GET /api/events`)** — browser ka native `EventSource` ek
   long-lived HTTP connection kholta hai. Server do tarah ke events push
   karta hai:
   - `event: telemetry` — har 1 second me time/uptime/IP/MAC (server info
     card isse update hota hai);
   - `event: presence` — har consistency write pe (matlab 5-second heartbeat
     ya koi bhi shutdown/sleep-triggered `status.json` update) turant push —
     presence card isse live hota hai.
   Connection tootne pe `EventSource` khud reconnect karta hai aur
   `Last-Event-ID` bhejta hai, jisse server missed presence snapshot replay
   kar deta hai.
2. **Polling fallback** — agar `EventSource` browser me ho hi na, ya stream
   establish na ho paye (koi strict proxy strip kar de), to `main.js` apne
   purane 3-second `/api/status` aur 5-second `/status.json` polling loops
   chala deta hai. Stream error teeno events pe `Disconnected` badge dikhata
   hai, aur thik hote hi `open` pe polling timers band ho jaate hain.
3. **Fallback check har 5 sec** (sirf jab `fallback_domain` set ho) → agar
   tunnel/broadcast fail hua (502/503/504/530 ya 2 baar network error), to
   browser ko `fallback_domain` par **redirect** kar deta hai. Ye tab useful
   hai jab server Cloudflare Tunnel ke peeche ho aur tunnel gir gaya ho.

> 💡 **Kaise kaam karta hai andar:** `presence.py` me har `write_status()`
> call ek monotonically-badhte version ke saath payload ko in-process
> subscriber queues me fan-out karti hai. Flask route `GET /api/events` ek
> generator chala ke un queues ko `text/event-stream` format me yield karta
> hai, aur connection band hone pe `finally` me queue unregister kar deta
> hai — koi memory leak nahi. Sab kuch sirf Python standard library
> (`queue`, `threading`) se hai — koi naya pip package nahi.

### 9️⃣ Logout

- `/logout` par `session.clear()` → sab kuch wipe → landing page par wapas.

---

## 🔁 Summary Flow Diagram

```
Phone Browser                    Flask Server (web/app.py + presence.py)
─────────────                    ────────────────────────────────────────
    │                                         │
    │  GET /  ──────────────────────────────► │ landing page (public)
    │  ◄─────────── HTML + boot anim          │ presence stream/polling starts
    │                                         │
    │  POST /login (password + CSRF) ───────► │ check_password_hash()
    │  ◄─────────── redirect /dashboard       │ session create (15 min timeout)
    │                                         │
    │  GET /api/events (SSE, stay open) ────► │ ┌ stream starts ──────────────┐
    │  ◄── event: telemetry (har 1s)          │ │ time/uptime/IP/MAC push     │
    │  ◄── event: presence  (on each write)   │ │ status.json payload push    │
    │                                         │ └─────────────────────────────┘
    │  (agar SSE fail → 3s + 5s polling       │   ▲ presence daemon har 5s
    │   loops same kaam karte hain)           │     status.json likhta hai +
    │                                         │     publish() SSE events bhejta
    │                                         │   ▲ Win32 listener shutdown/sleep detect
    │  POST /api/lock (+CSRF) ──────────────► │ LockWorkStation() → PC locked 🔒
    │  POST /api/sleep (+CSRF) ─────────────► │ SetSuspendState() → PC sleeps 😴
    │  POST /api/shutdown (+CSRF) ──────────► │ shutdown /s /t 1 /f → PC off ❌
    │  POST /api/wake (+CSRF) ──────────────► │ WoL magic packet broadcast ⚡
    │                                         │
    │  (PC offline → presence event offline)  │
    │  dashboard auto-redirect → fallback     │
```

---

## 🧠 Key Takeaways

1. **Koi database nahi** — sab kuch 2 JSON files (`config.json`, `status.json`) aur Flask session cookies me hai.
2. **Security 3 layers me**: password hash (scrypt), per-session CSRF token, time-limited sessions.
3. **Presence system alag thread me** chalta hai aur OS-level shutdown/sleep ko catch karta hai — isliye status accurate rehta hai.
4. **Windows-only project** — `ctypes.windll` calls (lock/sleep) aur `shutdown` command sab Windows-specific hain.
5. **LAN-first design** — default me plain HTTP, isliye internet pe expose karna ho to pehle reverse proxy + HTTPS lagao.

---

*Ab tum samajh gaye PC Remote Lock andar se kaise chalta hai. Lock karo, so jao, phir phone se wapas jaaga do.* 🔒📱
