document.addEventListener('DOMContentLoaded', () => {
    // Fallback domain for tunnel-down redirects (read from Flask-injected meta tag)
    const fallbackMeta = document.querySelector('meta[name="fallback-domain"]');
    const FALLBACK_DOMAIN = fallbackMeta ? fallbackMeta.getAttribute('content').trim() : '';

    // Theme Management
    const themeToggle = document.getElementById('theme-toggle');
    const themeIcon = document.getElementById('theme-icon');
    
    // Set theme on load
    const currentTheme = localStorage.getItem('theme') || 'light';
    document.documentElement.setAttribute('data-theme', currentTheme);
    updateThemeIcon(currentTheme);

    if (themeToggle) {
        themeToggle.addEventListener('click', () => {
            let theme = document.documentElement.getAttribute('data-theme');
            let newTheme = theme === 'dark' ? 'light' : 'dark';
            document.documentElement.setAttribute('data-theme', newTheme);
            localStorage.setItem('theme', newTheme);
            updateThemeIcon(newTheme);
        });
    }

    function updateThemeIcon(theme) {
        if (!themeIcon) return;
        themeIcon.textContent = theme === 'dark' ? '☀️' : '🌙';
    }

    // ==============================================================================
    // Landing Page Clock and Uptime System
    // ==============================================================================
    const landingCard = document.getElementById('landing-status-card');
    const landingServerTime = document.getElementById('landing-server-time');
    const landingServerUptime = document.getElementById('landing-server-uptime');

    if (landingCard && landingServerTime && landingServerUptime) {
        // Retrieve initial values injected by Flask
        const rawTimeStr = landingCard.getAttribute('data-server-time');
        let uptimeSeconds = parseInt(landingCard.getAttribute('data-uptime-seconds') || '0', 10);
        
        // Parse the ISO 8601 string
        let serverDate = rawTimeStr ? new Date(rawTimeStr) : new Date();

        function formatUptime(totalSeconds) {
            const hours = Math.floor(totalSeconds / 3600);
            const minutes = Math.floor((totalSeconds % 3600) / 60);
            const seconds = totalSeconds % 60;
            
            const pad = (num) => String(num).padStart(2, '0');
            return `${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
        }

        function formatServerTime(date) {
            const year = date.getFullYear();
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const day = String(date.getDate()).padStart(2, '0');
            const hours = String(date.getHours()).padStart(2, '0');
            const minutes = String(date.getMinutes()).padStart(2, '0');
            const seconds = String(date.getSeconds()).padStart(2, '0');
            return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
        }

        // Set initial values
        landingServerTime.textContent = formatServerTime(serverDate);
        landingServerUptime.textContent = formatUptime(uptimeSeconds);

        // Update clock and uptime every second
        setInterval(() => {
            // Increment by 1 second (1000ms)
            serverDate.setSeconds(serverDate.getSeconds() + 1);
            uptimeSeconds += 1;

            landingServerTime.textContent = formatServerTime(serverDate);
            landingServerUptime.textContent = formatUptime(uptimeSeconds);
        }, 1000);
    }

    // ==============================================================================
    // Dashboard Specific Features (Polling & API Calls)
    // ==============================================================================
    const connectionBadge = document.getElementById('connection-badge');
    const badgeText = document.getElementById('badge-text');
    const serverUptime = document.getElementById('server-uptime');
    const deviceName = document.getElementById('device-name');
    const ipAddress = document.getElementById('ip-address');
    const serverTime = document.getElementById('server-time');
    const macAddress = document.getElementById('mac-address');

    // ==============================================================================
    // Live updates: Server-Sent Events (primary) + polling fallback
    // ==============================================================================
    //
    // The backend exposes GET /api/events, an SSE stream carrying two named
    // events:
    //   - "telemetry" (every 1 s): the same payload as GET /api/status
    //   - "presence"  (on every status.json write): the same payload as
    //     GET /status.json
    //
    // The native EventSource API reconnects automatically; the server honors
    // Last-Event-ID and replays the latest presence snapshot after a reconnect.
    // If SSE is unsupported or the stream repeatedly fails to establish, we
    // transparently fall back to the original polling loops (3 s telemetry,
    // 5 s presence) so all functionality is preserved on any client.

    function getStatusUpdateHandler() {
        // Applies one /api/status-shaped payload to the dashboard UI.
        // Returns true while the dashboard card exists on this page.
        return function handleStatusData(data) {
            if (!connectionBadge) return false;

            connectionBadge.className = 'status-badge badge-connected';
            if (badgeText) badgeText.textContent = 'Connected';

            if (serverUptime) serverUptime.textContent = data.uptime;
            if (deviceName) deviceName.textContent = data.device_name;
            if (ipAddress) ipAddress.textContent = data.ip_address;
            if (serverTime) serverTime.textContent = data.current_time;
            if (macAddress) macAddress.textContent = data.mac_address;
            return true;
        };
    }

    function markDisconnected() {
        if (connectionBadge) {
            connectionBadge.className = 'status-badge badge-disconnected';
            if (badgeText) badgeText.textContent = 'Disconnected';
        }
    }

    const handleStatusData = getStatusUpdateHandler();
    let statusPollInterval = null;

    function startStatusPolling() {
        if (!connectionBadge || statusPollInterval) return;
        const pollStatus = () => {
            fetch('/api/status')
                .then(response => {
                    if (!response.ok) throw new Error('Network response not ok');
                    return response.json();
                })
                .then(handleStatusData)
                .catch(error => {
                    console.error('Error fetching server status:', error);
                    markDisconnected();
                });
        };
        pollStatus(); // immediate poll
        statusPollInterval = setInterval(pollStatus, 3000);
    }

    function stopStatusPolling() {
        if (statusPollInterval) {
            clearInterval(statusPollInterval);
            statusPollInterval = null;
        }
    }

    // Helper to show dynamic success overlay
    function showSuccess(icon, title, subtitle) {
        const successOverlay = document.getElementById('success-overlay');
        const successIcon = document.getElementById('success-icon');
        const successTitle = document.getElementById('success-title');
        const successSubtitle = document.getElementById('success-subtitle');

        if (successOverlay && successIcon && successTitle && successSubtitle) {
            successIcon.textContent = icon;
            successTitle.textContent = title;
            successSubtitle.textContent = subtitle;
            successOverlay.classList.add('active');

            setTimeout(() => {
                successOverlay.classList.remove('active');
            }, 3000);
        }
    }

    // Lock Screen Direct Actions (Single Tap)
    const lockBtn = document.getElementById('lock-btn');
    const shutdownBtn = document.getElementById('shutdown-btn');
    const sleepBtn = document.getElementById('sleep-btn');
    const wakeBtn = document.getElementById('wake-btn');

    if (lockBtn) {
        lockBtn.addEventListener('click', () => {
            const csrfTokenMeta = document.querySelector('meta[name="csrf-token"]');
            const csrfToken = csrfTokenMeta ? csrfTokenMeta.getAttribute('content') : '';

            lockBtn.disabled = true;
            const lockBtnText = lockBtn.querySelector('.lock-btn-text');
            const originalText = lockBtnText.textContent;
            lockBtnText.textContent = 'LOCKING...';

            fetch('/api/lock', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-Token': csrfToken
                }
            })
            .then(response => response.json())
            .then(data => {
                if (data.status === 'success') {
                    showSuccess('✅', 'PC Locked Successfully', 'Returning to dashboard shortly...');
                    setTimeout(() => {
                        lockBtn.disabled = false;
                        lockBtnText.textContent = originalText;
                    }, 3000);
                } else {
                    alert('Error locking PC: ' + (data.message || 'Unknown error'));
                    lockBtn.disabled = false;
                    lockBtnText.textContent = originalText;
                }
            })
            .catch(error => {
                console.error('API Error:', error);
                alert('Failed to connect to server to lock PC.');
                lockBtn.disabled = false;
                lockBtnText.textContent = originalText;
            });
        });
    }

    if (shutdownBtn) {
        shutdownBtn.addEventListener('click', () => {
            const csrfTokenMeta = document.querySelector('meta[name="csrf-token"]');
            const csrfToken = csrfTokenMeta ? csrfTokenMeta.getAttribute('content') : '';

            shutdownBtn.disabled = true;
            const originalText = shutdownBtn.innerHTML;
            shutdownBtn.innerHTML = '<span class="power-icon">⏳</span><span class="power-text">Shutting...</span>';

            fetch('/api/shutdown', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-Token': csrfToken
                }
            })
            .then(response => response.json())
            .then(data => {
                if (data.status === 'success') {
                    showSuccess('🔌', 'PC Shutdown Initiated', 'Your computer is shutting down now...');
                    setTimeout(() => {
                        shutdownBtn.disabled = false;
                        shutdownBtn.innerHTML = originalText;
                    }, 3000);
                } else {
                    alert('Error shutting down: ' + (data.message || 'Unknown error'));
                    shutdownBtn.disabled = false;
                    shutdownBtn.innerHTML = originalText;
                }
            })
            .catch(error => {
                console.error('API Error:', error);
                alert('Failed to connect to server to shut down PC.');
                shutdownBtn.disabled = false;
                shutdownBtn.innerHTML = originalText;
            });
        });
    }

    if (sleepBtn) {
        sleepBtn.addEventListener('click', () => {
            const csrfTokenMeta = document.querySelector('meta[name="csrf-token"]');
            const csrfToken = csrfTokenMeta ? csrfTokenMeta.getAttribute('content') : '';

            sleepBtn.disabled = true;
            const originalText = sleepBtn.innerHTML;
            sleepBtn.innerHTML = '<span class="power-icon">⏳</span><span class="power-text">Sleeping...</span>';

            fetch('/api/sleep', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-Token': csrfToken
                }
            })
            .then(response => response.json())
            .then(data => {
                if (data.status === 'success') {
                    showSuccess('💤', 'PC Sleeping', 'Your computer is going to sleep...');
                    setTimeout(() => {
                        sleepBtn.disabled = false;
                        sleepBtn.innerHTML = originalText;
                    }, 3000);
                } else {
                    alert('Error putting PC to sleep: ' + (data.message || 'Unknown error'));
                    sleepBtn.disabled = false;
                    sleepBtn.innerHTML = originalText;
                }
            })
            .catch(error => {
                console.error('API Error:', error);
                alert('Failed to connect to server to put PC to sleep.');
                sleepBtn.disabled = false;
                sleepBtn.innerHTML = originalText;
            });
        });
    }

    if (wakeBtn) {
        wakeBtn.addEventListener('click', () => {
            const csrfTokenMeta = document.querySelector('meta[name="csrf-token"]');
            const csrfToken = csrfTokenMeta ? csrfTokenMeta.getAttribute('content') : '';

            wakeBtn.disabled = true;
            const originalText = wakeBtn.innerHTML;
            wakeBtn.innerHTML = '<span class="power-icon">⏳</span><span class="power-text">Waking...</span>';

            fetch('/api/wake', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-Token': csrfToken
                }
            })
            .then(response => response.json())
            .then(data => {
                if (data.status === 'success') {
                    showSuccess('⚡', 'Wake Up Packet Sent', 'Wake-on-LAN magic packet sent successfully!');
                    setTimeout(() => {
                        wakeBtn.disabled = false;
                        wakeBtn.innerHTML = originalText;
                    }, 3000);
                } else {
                    alert('Error sending wake packet: ' + (data.message || 'Unknown error'));
                    wakeBtn.disabled = false;
                    wakeBtn.innerHTML = originalText;
                }
            })
            .catch(error => {
                console.error('API Error:', error);
                alert('Failed to connect to server to send wake packet.');
                wakeBtn.disabled = false;
                wakeBtn.innerHTML = originalText;
            });
        });
    }

    // ==============================================================================
    // Automatic Live Status Detection
    // ==============================================================================
    const checkServerStatus = () => {
        // No-op if no fallback domain is configured
        if (!FALLBACK_DOMAIN) return;

        let failureCount = 0;
        let isRedirecting = false;

        const performCheck = async () => {
            if (isRedirecting) return;

            try {
                const response = await fetch(FALLBACK_DOMAIN, {
                    method: 'HEAD',
                    cache: 'no-store'
                });

                // Check for server-side gateway/tunnel errors indicating the laptop/server is offline
                if (!response.ok && [502, 503, 504, 530].includes(response.status)) {
                    isRedirecting = true;
                    window.location.href = FALLBACK_DOMAIN;
                    return;
                }

                // If response was successful, reset consecutive failure count
                failureCount = 0;
            } catch (error) {
                // If a request fails (e.g. network/CORS error), increment failure count.
                // It will automatically retry in 5 seconds via the interval.
                // Do not display any JavaScript errors to the user.
                failureCount += 1;

                // If it fails consecutively (at least 2 failed attempts), trigger redirect
                if (failureCount >= 2) {
                    isRedirecting = true;
                    window.location.href = FALLBACK_DOMAIN;
                }
            }
        };

        // Run checking every 5 seconds
        setInterval(performCheck, 5000);
    };

    checkServerStatus();

    // ==============================================================================
    // Live Presence System
    // ==============================================================================
    let durationTimer = null;
    let lastActivity = null;
    let lastSessionStarted = null;

    function formatSessionStarted(isoString) {
        if (!isoString) return 'Unavailable';
        const date = new Date(isoString);
        if (isNaN(date.getTime())) return 'Unavailable';

        const now = new Date();
        const isToday = date.getDate() === now.getDate() &&
                        date.getMonth() === now.getMonth() &&
                        date.getFullYear() === now.getFullYear();

        const yesterday = new Date(now);
        yesterday.setDate(now.getDate() - 1);
        const isYesterday = date.getDate() === yesterday.getDate() &&
                            date.getMonth() === yesterday.getMonth() &&
                            date.getFullYear() === yesterday.getFullYear();

        let hours = date.getHours();
        const minutes = String(date.getMinutes()).padStart(2, '0');
        const ampm = hours >= 12 ? 'PM' : 'AM';
        hours = hours % 12;
        hours = hours ? hours : 12;
        const timeStr = `${hours}:${minutes} ${ampm}`;

        if (isToday) {
            return `Today at ${timeStr}`;
        } else if (isYesterday) {
            return `Yesterday at ${timeStr}`;
        } else {
            const day = String(date.getDate()).padStart(2, '0');
            const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
            const month = months[date.getMonth()];
            const year = date.getFullYear();
            return `${day} ${month} ${year} • ${timeStr}`;
        }
    }

    function startDurationCounter(sessionStartedIso) {
        if (durationTimer) {
            clearInterval(durationTimer);
            durationTimer = null;
        }

        const durationEl = document.getElementById('presence-live-duration');
        if (!sessionStartedIso) {
            if (durationEl) durationEl.textContent = '00h 00m 00s';
            return;
        }

        const startDate = new Date(sessionStartedIso);
        if (isNaN(startDate.getTime())) {
            if (durationEl) durationEl.textContent = '00h 00m 00s';
            return;
        }

        const updateDuration = () => {
            const now = new Date();
            const diffMs = now.getTime() - startDate.getTime();
            if (diffMs < 0) {
                if (durationEl) durationEl.textContent = '00h 00m 00s';
                return;
            }
            
            const totalSeconds = Math.floor(diffMs / 1000);
            const hours = Math.floor(totalSeconds / 3600);
            const minutes = Math.floor((totalSeconds % 3600) / 60);
            const seconds = totalSeconds % 60;

            const pad = (num) => String(num).padStart(2, '0');
            const durationStr = `${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;

            if (durationEl) {
                durationEl.textContent = durationStr;
            }
        };

        updateDuration();
        durationTimer = setInterval(updateDuration, 1000);
    }

    function handlePresenceData(data) {
        // Returns false when the presence card is absent (i.e. not this page).
        if (!document.getElementById('presence-card')) return false;

        // Redirect if status becomes offline
        if (data && data.status === 'offline') {
            if (FALLBACK_DOMAIN) {
                window.location.href = FALLBACK_DOMAIN;
            }
            return true;
        }

        if (data && data.status === 'online') {
            const statusEl = document.getElementById('presence-status');
            const activityEl = document.getElementById('presence-activity');
            const sessionStartedEl = document.getElementById('presence-session-started');
            const deviceTitleEl = document.getElementById('presence-device-title');
            const deviceEl = document.getElementById('presence-device');

            if (statusEl && statusEl.textContent !== 'Online') {
                statusEl.textContent = 'Online';
                statusEl.className = 'presence-value text-success';
            }

            if (deviceTitleEl && data.device && deviceTitleEl.textContent !== data.device) {
                deviceTitleEl.textContent = data.device;
            }

            if (deviceEl && data.device && deviceEl.textContent !== data.device) {
                deviceEl.textContent = data.device;
            }

            if (data.activity !== lastActivity) {
                lastActivity = data.activity;
                if (activityEl) {
                    activityEl.textContent = data.activity || 'Unavailable';
                }
            }

            if (data.sessionStarted !== lastSessionStarted) {
                lastSessionStarted = data.sessionStarted;
                if (sessionStartedEl) {
                    sessionStartedEl.textContent = formatSessionStarted(data.sessionStarted);
                }
                startDurationCounter(data.sessionStarted);
            }
        } else {
            updateUIUnavailable();
        }
        return true;
    }

    async function pollPresence() {
        try {
            const response = await fetch('/status.json', { cache: 'no-store' });
            if (!response.ok) {
                throw new Error('Status fetch not ok');
            }
            const data = await response.json();
            handlePresenceData(data);
        } catch (e) {
            console.error('Error fetching presence:', e);
            updateUIUnavailable();
        }
    }

    function updateUIUnavailable() {
        const statusEl = document.getElementById('presence-status');
        const activityEl = document.getElementById('presence-activity');
        const sessionStartedEl = document.getElementById('presence-session-started');
        const deviceTitleEl = document.getElementById('presence-device-title');
        const deviceEl = document.getElementById('presence-device');
        
        if (statusEl) {
            statusEl.textContent = 'Unavailable';
            statusEl.className = 'presence-value text-muted';
        }
        if (activityEl) activityEl.textContent = 'Unavailable';
        if (sessionStartedEl) sessionStartedEl.textContent = 'Unavailable';
        if (deviceTitleEl) deviceTitleEl.textContent = 'Destructive-LOQ';
        if (deviceEl) deviceEl.textContent = 'Destructive-LOQ';
        
        startDurationCounter(null);
    }

    let presencePollInterval = null;

    function startPresencePolling() {
        if (!document.getElementById('presence-card') || presencePollInterval) return;
        pollPresence();
        presencePollInterval = setInterval(pollPresence, 5000);
    }

    function stopPresencePolling() {
        if (presencePollInterval) {
            clearInterval(presencePollInterval);
            presencePollInterval = null;
        }
    }

    // ==============================================================================
    // SSE wiring with automatic fallback to polling
    // ==============================================================================
    let eventSource = null;

    function startPollingFallback() {
        startStatusPolling();
        startPresencePolling();
    }

    function stopPollingFallback() {
        stopStatusPolling();
        stopPresencePolling();
    }

    function startEventStream() {
        // SSE needs at least one live-updates card on the page.
        if (!window.EventSource || (!connectionBadge && !document.getElementById('presence-card'))) {
            startPollingFallback();
            return;
        }

        try {
            eventSource = new EventSource('/api/events');
        } catch (e) {
            console.error('SSE unavailable, using polling fallback:', e);
            startPollingFallback();
            return;
        }

        eventSource.addEventListener('open', () => {
            // Stream is (back) up — polling fallback can stop; EventSource
            // reconnects automatically on drops, resending Last-Event-ID.
            stopPollingFallback();
        });

        eventSource.addEventListener('telemetry', (ev) => {
            try {
                handleStatusData(JSON.parse(ev.data));
            } catch (e) {
                console.error('Bad telemetry event:', e);
            }
        });

        eventSource.addEventListener('presence', (ev) => {
            try {
                handlePresenceData(JSON.parse(ev.data));
            } catch (e) {
                console.error('Bad presence event:', e);
            }
        });

        eventSource.addEventListener('error', () => {
            // While the browser retries the stream, keep the UI fresh via
            // polling. If readyState === CLOSED (2) the stream failed entirely,
            // so polling becomes the permanent mode for this page load.
            markDisconnected();
            startPollingFallback();
        });
    }

    startEventStream();

    // If SSE was never available, make sure the polling loops are running.
    if (!eventSource) {
        startPollingFallback();
    }

});