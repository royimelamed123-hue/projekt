        // ---- תזכורות ----
        // תומך במספר תזכורות, נוסח מותאם אישית, ובחירת ימים לכל תזכורת

        const REMINDER_STORAGE_KEY = 'otzarya_reminders_v2';
        let reminderIntervalId = null;

        const REMINDER_WEEKDAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

        function getDefaultReminders() {
            return { enabled: false, reminders: [] };
        }

        // reminder object: { id, hour, minute, text, days: [0..6] (0=ראשון) }
        async function loadRemindersConfig() {
            try {
                const parsed = await storageGet(REMINDER_STORAGE_KEY);
                if (!parsed) return getDefaultReminders();
                return parsed;
            } catch(e) {
                return getDefaultReminders();
            }
        }

        function saveRemindersConfig(config) {
            storageSaveAsync(REMINDER_STORAGE_KEY, config);
        }

        // ---- תזמון התראות מראש ----
        // התראה מתוזמנת (notifications.scheduleSystem) נשלחת ע"י אוצריא גם כשהתוסף סגור.
        // היא חד-פעמית, ולכן בכל עליית אוצריא / פתיחת התוסף / שמירה מתזמנים מחדש את הימים הקרובים.
        const REMINDER_SCHEDULE_DAYS_AHEAD = 7;
        const REMINDER_SCHEDULE_MAX = 60; // תקרה לכמות ההתראות המתוזמנות בו-זמנית
        let reminderFallbackActive = false; // true = התזמון נכשל ועובדים עם שעון, רק כשהתוסף פתוח
        let reminderSyncChain = Promise.resolve();

        // מזהה קבוע לכל (תזכורת, רגע) — תזמון כפול מאותו מקור לא ייצור כפילות
        function hashReminderSlot(str) {
            let h = 5381;
            for (let i = 0; i < str.length; i++) h = ((h * 33) ^ str.charCodeAt(i)) >>> 0;
            return 500000000 + (h % 1000000000);
        }

        function getUpcomingReminderSlots(config, now) {
            const slots = [];
            const horizon = now.getTime() + REMINDER_SCHEDULE_DAYS_AHEAD * 24 * 60 * 60 * 1000;
            (config.reminders || []).forEach(reminder => {
                if (!Number.isInteger(reminder.hour) || !Number.isInteger(reminder.minute)) return;
                const days = reminder.days || [];
                for (let offset = 0; offset <= REMINDER_SCHEDULE_DAYS_AHEAD; offset++) {
                    const when = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, reminder.hour, reminder.minute, 0, 0);
                    if (when.getTime() <= now.getTime() || when.getTime() > horizon) continue;
                    if (!days.includes(when.getDay())) continue;
                    slots.push({ reminder, when });
                }
            });
            slots.sort((a, b) => a.when - b.when);
            return slots.slice(0, REMINDER_SCHEDULE_MAX);
        }

        // מבטל את ההתראות המתוזמנות הקודמות ומתזמן מחדש. מחזיר true אם התזמון עבד.
        async function scheduleUpcomingReminders(configOverride) {
            if (!HAS_OTZARIA) return false;
            const config = configOverride || await loadRemindersConfig();

            try { await Otzaria.call('notifications.cancelAll'); } catch(e) {}
            if (!config.enabled || !config.reminders || config.reminders.length === 0) return true;

            const slots = getUpcomingReminderSlots(config, new Date());
            let okCount = 0;
            for (const slot of slots) {
                const r = slot.reminder;
                const payload = {
                    title: 'קניין הרגלים',
                    body: (r.text && r.text.trim()) ? r.text.trim() : 'זמן לבדוק את ההרגלים שלך',
                    scheduledTime: slot.when.toISOString()
                };
                const id = hashReminderSlot(`${r.id}|${slot.when.getTime()}`);
                try {
                    let res = await Otzaria.call('notifications.scheduleSystem', { ...payload, id });
                    if (!res || !res.success) res = await Otzaria.call('notifications.scheduleSystem', payload);
                    if (res && res.success) okCount++;
                } catch(e) {}
            }
            return slots.length === 0 || okCount > 0;
        }

        // מריץ תזמון אחד בכל פעם (מונע ריצות חופפות באותו מופע)
        function syncReminderSchedule(configOverride) {
            reminderSyncChain = reminderSyncChain
                .then(() => scheduleUpcomingReminders(configOverride))
                .catch(() => false);
            return reminderSyncChain;
        }

        // מתזמן מראש; אם התזמון נכשל — חוזרים לשעון הישן (עובד רק כשהתוסף פתוח)
        async function refreshReminders(config) {
            const ok = await syncReminderSchedule(config);
            if (config.enabled && !ok) {
                reminderFallbackActive = true;
                startReminderInterval();
            } else {
                reminderFallbackActive = false;
                stopReminderInterval();
            }
            return ok;
        }

        // נקרא ממופע הרקע שאוצריא מעירה בעליית האפליקציה
        async function refreshRemindersInBackground() {
            const config = await loadRemindersConfig();
            if (config.enabled) await syncReminderSchedule(config);
        }

        async function ensureReminderNotificationPermission() {
            try {
                const check = await Otzaria.call('notifications.checkPermissions');
                if (check && check.success && check.data && check.data.granted) return true;
                const req = await Otzaria.call('notifications.requestPermissions');
                return !!(req && req.success && req.data && req.data.granted);
            } catch(e) {
                return false;
            }
        }

        async function checkAndFireReminders() {
            const config = await loadRemindersConfig();
            if (!config.enabled || !config.reminders || config.reminders.length === 0) return;

            const now = new Date();
            const todayDow = now.getDay();

            config.reminders.forEach(reminder => {
                if (!reminder.days || !reminder.days.includes(todayDow)) return;
                if (now.getHours() !== reminder.hour || now.getMinutes() !== reminder.minute) return;

                const firedKey = `otzarya_rfired_${reminder.id}`;
                const todayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${reminder.hour}-${reminder.minute}`;
                // fired tracking נשאר ב-localStorage כי הוא זמני (session-based)
                if (localStorage.getItem(firedKey) === todayKey) return;
                localStorage.setItem(firedKey, todayKey);
                sendReminderNotification(reminder.text);
            });
        }

        function sendReminderNotification(customText) {
            const body = (customText && customText.trim()) ? customText.trim() : 'זמן לבדוק את ההרגלים שלך';
            try {
                Otzaria.call('notifications.sendSystem', { title: 'קניין הרגלים', body });
            } catch(e) {}
        }

        function startReminderInterval() {
            if (reminderIntervalId) clearInterval(reminderIntervalId);
            reminderIntervalId = setInterval(checkAndFireReminders, 30000);
            checkAndFireReminders();
        }

        function stopReminderInterval() {
            if (reminderIntervalId) {
                clearInterval(reminderIntervalId);
                reminderIntervalId = null;
            }
        }

        async function requestNotificationPermission() {
            return true; // אוצריא מנהל הרשאות התראות בעצמה
        }

        // ---- בניית ממשק התזכורות ----

        // מחזיר את הנתונים מהשורות שמוצגות כרגע במסך
        function readReminderRowsFromUI() {
            const rows = document.querySelectorAll('.reminder-row');
            const reminders = [];
            rows.forEach(row => {
                const id = row.dataset.reminderId;
                const hour = parseInt(row.querySelector('.r-hour').value, 10);
                const minute = parseInt(row.querySelector('.r-minute').value, 10);
                const text = row.querySelector('.r-text').value.trim();
                const dayCheckboxes = row.querySelectorAll('.r-day-cb');
                const days = [];
                dayCheckboxes.forEach((cb, i) => { if (cb.checked) days.push(i); });
                reminders.push({
                    id: id || (Date.now().toString() + Math.random().toString(36).slice(2,6)),
                    hour: isNaN(hour) || hour < 0 || hour > 23 ? 20 : hour,
                    minute: isNaN(minute) || minute < 0 || minute > 59 ? 0 : minute,
                    text,
                    days: days.length > 0 ? days : [0,1,2,3,4,5,6]
                });
            });
            return reminders;
        }

        function buildReminderRowHTML(reminder) {
            const rid = reminder ? reminder.id : (Date.now().toString() + Math.random().toString(36).slice(2,6));
            const hour = reminder ? String(reminder.hour).padStart(2,'0') : '20';
            const minute = reminder ? String(reminder.minute).padStart(2,'0') : '00';
            const text = reminder ? (reminder.text || '') : '';
            const days = reminder ? (reminder.days || [0,1,2,3,4,5,6]) : [0,1,2,3,4,5,6];

            const dayButtons = REMINDER_WEEKDAY_NAMES.map((name, i) => {
                const checked = days.includes(i) ? 'checked' : '';
                return `<label style="display:flex; flex-direction:column; align-items:center; gap:2px; cursor:pointer">
                    <input type="checkbox" class="r-day-cb" ${checked} style="accent-color:var(--color-primary); width:14px; height:14px">
                    <span style="font-size:0.625rem; font-weight:600; color:var(--text-color, var(--color-on-surface))">${name.slice(0,2)}</span>
                </label>`;
            }).join('');

            return `
                <div class="reminder-row" data-reminder-id="${rid}" style="background: var(--input-background-color, var(--surface-panel)); border: 1px solid var(--divider-color, var(--color-outline-variant)); border-radius: var(--radius); padding: 10px 12px; display: flex; flex-direction: column; gap: 8px">
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
                        <label style="font-size: var(--text-meta); font-weight: 600; color: var(--color-on-surface-variant); white-space: nowrap">שעה:</label>
                        <div style="display: flex; align-items: center; gap: 4px; direction: ltr">
                            <input type="number" class="r-hour" min="0" max="23" value="${hour}" style="width: 50px; text-align: center; border: 1px solid var(--color-outline-variant); border-radius: var(--radius); padding: 4px 5px; font-size: var(--text-body-sm); font-weight: 600; font-family: var(--font-ui); background: var(--input-background-color, var(--surface-card)); color: var(--text-color, var(--color-on-surface))">
                            <span style="font-size: 0.9375rem; font-weight: 700; color: var(--color-on-surface-variant)">:</span>
                            <input type="number" class="r-minute" min="0" max="59" value="${minute}" style="width: 50px; text-align: center; border: 1px solid var(--color-outline-variant); border-radius: var(--radius); padding: 4px 5px; font-size: var(--text-body-sm); font-weight: 600; font-family: var(--font-ui); background: var(--input-background-color, var(--surface-card)); color: var(--text-color, var(--color-on-surface))">
                        </div>
                        <button onclick="removeReminderRow(this)" style="margin-right: auto; background: none; border: none; color: var(--color-error); font-size: var(--text-title); cursor: pointer; line-height: 1; padding: 0 4px" title="הסר תזכורת זו">×</button>
                    </div>
                    <div>
                        <input type="text" class="r-text" value="${escAttr(text)}" placeholder="נוסח ההתראה (אם ריק — נוסח ברירת מחדל)" style="width: 100%; box-sizing: border-box; border: 1px solid var(--color-outline-variant); border-radius: var(--radius); padding: 5px 10px; font-size: 0.8125rem; font-family: var(--font-ui); background: var(--input-background-color, var(--surface-card)); color: var(--text-color, var(--color-on-surface))">
                    </div>
                    <div style="display: flex; gap: 10px; align-items: center; flex-wrap: wrap">
                        <span style="font-size: var(--text-meta); font-weight: 600; color: var(--color-on-surface-variant); white-space: nowrap">ימים:</span>
                        <div style="display: flex; gap: 8px; flex-wrap: wrap">
                            ${dayButtons}
                        </div>
                    </div>
                </div>
            `;
        }

        function removeReminderRow(btn) {
            const row = btn.closest('.reminder-row');
            if (row) row.remove();
        }

        function addReminderRow() {
            const container = document.getElementById('remindersContainer');
            if (!container) return;
            const div = document.createElement('div');
            div.innerHTML = buildReminderRowHTML(null);
            container.appendChild(div.firstElementChild);
        }

        async function openReminderModal() {
            let modal = document.getElementById('reminderModal');
            if (modal) modal.remove();

            modal = document.createElement('div');
            modal.id = 'reminderModal';
            modal.className = 'modal-overlay';

            const config = await loadRemindersConfig();
            const enabledChecked = config.enabled ? 'checked' : '';

            let statusText = '';
            let statusColor = 'var(--color-on-surface-variant)';
            if (HAS_OTZARIA) {
                statusText = config.enabled
                    ? `תזכורות פעילות (${(config.reminders || []).length})`
                    : 'תזכורות כבויות';
                statusColor = config.enabled ? 'var(--color-primary)' : 'var(--color-on-surface-variant)';
            }

            const existingRowsHTML = (config.reminders || []).map(r => buildReminderRowHTML(r)).join('');

            modal.innerHTML = `
                <div class="modal-card" style="max-width: 500px">
                    <h4>תזכורות</h4>
                    <p style="font-size: var(--text-meta); color: var(--color-on-surface-variant); margin: 0">
                        הגדר תזכורת אחת או יותר. התזכורות מתוזמנות מראש ומתחדשות בכל פעם שאוצריא נפתחת.
                    </p>

                    <label class="access-lock-toggle-row">
                        <input type="checkbox" id="reminderEnabledCheckbox" ${enabledChecked}>
                        <span>הפעל תזכורות</span>
                    </label>

                    <div id="remindersContainer" style="display: flex; flex-direction: column; gap: 10px; max-height: 55vh; overflow-y: auto; padding-left: 2px">
                        ${existingRowsHTML}
                    </div>

                    <button onclick="addReminderRow()" style="align-self: flex-start; background: none; border: 1.5px dashed var(--color-outline); color: var(--color-on-surface-variant); border-radius: var(--radius); padding: 6px 14px; font-size: 0.8125rem; font-weight: 600; cursor: pointer; font-family: var(--font-ui); width: 100%">+ הוסף תזכורת</button>

                    <div id="reminderStatusMsg" style="font-size: var(--text-meta); min-height: 16px; color: ${statusColor}">${esc(statusText)}</div>

                    <div class="modal-actions">
                        <button class="btn-modal-cancel" onclick="closeReminderModal()">ביטול</button>
                        <button class="btn-modal-save" onclick="saveReminderSettings()">שמור</button>
                    </div>
                </div>
            `;

            document.body.appendChild(modal);
            modal.style.display = 'flex';
        }

        function closeReminderModal() {
            const modal = document.getElementById('reminderModal');
            if (modal) modal.style.display = 'none';
        }

        async function saveReminderSettings() {
            const checkbox = document.getElementById('reminderEnabledCheckbox');
            const statusMsg = document.getElementById('reminderStatusMsg');

            const enabled = checkbox && checkbox.checked;
            const reminders = readReminderRowsFromUI();

            if (enabled && reminders.length === 0) {
                if (statusMsg) {
                    statusMsg.textContent = 'הוסף לפחות תזכורת אחת כדי להפעיל';
                    statusMsg.style.color = 'var(--color-error)';
                }
                return;
            }

            if (enabled && !HAS_OTZARIA) {
                const granted = await requestNotificationPermission();
                if (!granted) {
                    if (statusMsg) {
                        statusMsg.textContent = 'לא ניתן לשלוח התראות — בדוק הגדרות דפדפן';
                        statusMsg.style.color = 'var(--color-error)';
                    }
                    return;
                }
            }

            const config = { enabled, reminders };
            saveRemindersConfig(config);

            const hasPermission = (enabled && HAS_OTZARIA) ? await ensureReminderNotificationPermission() : true;
            const scheduled = await refreshReminders(config);

            if (enabled) {
                if (statusMsg) {
                    if (!hasPermission) {
                        statusMsg.textContent = 'נשמר, אבל אין הרשאת התראות — אשר אותה בהגדרות מערכת ההפעלה';
                        statusMsg.style.color = 'var(--color-error)';
                    } else if (!scheduled) {
                        statusMsg.textContent = 'נשמר, אבל לא ניתן לתזמן התראות מראש — התזכורות יגיעו רק כשהתוסף פתוח';
                        statusMsg.style.color = 'var(--surface-warning)';
                    } else {
                        statusMsg.textContent = `נשמר — ${reminders.length} תזכורת${reminders.length !== 1 ? 'ות' : ''} פעיל${reminders.length !== 1 ? 'ות' : 'ה'}`;
                        statusMsg.style.color = 'var(--color-primary)';
                    }
                }
            } else {
                if (statusMsg) {
                    statusMsg.textContent = 'התזכורות כובו';
                    statusMsg.style.color = 'var(--color-on-surface-variant)';
                }
            }

            setTimeout(closeReminderModal, 1500);
        }

        async function initReminder() {
            const config = await loadRemindersConfig();
            if (config.enabled) {
                await refreshReminders(config);
            }

            if (HAS_OTZARIA) {
                // בהשהיה עוצרים את שעון הגיבוי (אם הופעל); בחזרה מרעננים את התזמון
                Otzaria.on('plugin.suspended', () => { if (reminderFallbackActive) stopReminderInterval(); });
                Otzaria.on('plugin.resumed', async () => {
                    const current = await loadRemindersConfig();
                    if (current.enabled) await refreshReminders(current);
                });
            }

            const actionBar = document.querySelector('.action-bar');
            if (actionBar && !document.getElementById('btnReminderSettings')) {
                const btn = document.createElement('button');
                btn.className = 'btn-edit-habit-trigger';
                btn.id = 'btnReminderSettings';
                btn.title = 'הגדרות תזכורות';
                btn.textContent = 'תזכורות';
                btn.addEventListener('click', openReminderModal);
                actionBar.appendChild(btn);
            }
        }
        // ---- סיום תזכורות ----
