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

        // ---- תזכורות כהודעה בתוך אוצריא ----
        const REMINDER_SHOWN_KEY = 'otzarya_reminders_shown';
        const REMINDER_CHECK_MS = 30000;
        // מופע המסך ממתין קצת, כדי שמופע הרקע יציג ראשון ולא תהיה הודעה כפולה
        const REMINDER_FOREGROUND_GRACE_MS = 45000;
        let reminderGraceMs = REMINDER_FOREGROUND_GRACE_MS;
        let reminderCheckChain = Promise.resolve();

        // תזכורות של היום ששעתן כבר עברה
        function getDueReminderSlots(config, now, graceMs) {
            return (config.reminders || [])
                .filter(r => Number.isInteger(r.hour) && Number.isInteger(r.minute) && (r.days || []).includes(now.getDay()))
                .map(r => ({
                    reminder: r,
                    key: `${r.id}-${r.hour}-${r.minute}`,
                    when: new Date(now.getFullYear(), now.getMonth(), now.getDate(), r.hour, r.minute)
                }))
                .filter(slot => now - slot.when >= graceMs)
                .sort((a, b) => a.when - b.when);
        }

        async function loadShownSlots(now) {
            const saved = await storageGet(REMINDER_SHOWN_KEY);
            return saved && saved.date === now.toDateString() ? saved.slots : [];
        }

        async function markSlotsShown(slots, now) {
            const shown = await loadShownSlots(now);
            const all = [...new Set([...shown, ...slots.map(slot => slot.key)])];
            await storageSaveAsync(REMINDER_SHOWN_KEY, { date: now.toDateString(), slots: all });
        }

        // ---- אין תזכורות בשבתות ובימים טובים: מהשקיעה שלפניהם ועד צאת הכוכבים ----
        const _quietDayCache = {};

        function isoOf(date) {
            return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('-');
        }

        async function getQuietDay(date) {
            const iso = isoOf(date);
            if (!_quietDayCache[iso]) {
                const [jewish, times] = await Promise.all([
                    callWithRetry('calendar.getJewishDate', { date: iso }),
                    callWithRetry('calendar.getDailyTimes', { date: iso })
                ]);
                if (!jewish || !jewish.success || !jewish.data || !times || !times.success || !times.data) throw new Error('calendar unavailable');
                _quietDayCache[iso] = {
                    holy: !!jewish.data.isShabbat || (jewish.data.holidays || []).some(h => h.kind === 'yomTov'),
                    sunset: times.data.sunset,
                    tzet: times.data.tzet
                };
            }
            return _quietDayCache[iso];
        }

        function quietMoment(timeText, date, zone) {
            const match = /^(\d{1,2}):(\d{2})/.exec(timeText || '');
            if (!match) return null;
            if (zone) {
                try { return zonedMoment(date.getFullYear(), date.getMonth(), date.getDate(), +match[1], +match[2], zone); } catch (e) {}
            }
            return new Date(date.getFullYear(), date.getMonth(), date.getDate(), +match[1], +match[2]);
        }

        async function isQuietMoment(moment) {
            try {
                const zone = await getSelectedCityZone();
                for (const offset of [0, 1]) { // אחרי השקיעה כבר נכנס היום הבא
                    const day = new Date(moment.getFullYear(), moment.getMonth(), moment.getDate() + offset);
                    const info = await getQuietDay(day);
                    if (!info.holy) continue;
                    const before = await getQuietDay(new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1));
                    const start = quietMoment(before.sunset, new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1), zone);
                    const end = quietMoment(info.tzet || info.sunset, day, zone);
                    if (start && end && moment >= start && moment <= end) return true;
                }
                return false;
            } catch (e) {
                // אין נתונים מהלוח: שבת בלבד, בקירוב (שישי מ-16:00 עד שבת 20:00)
                const day = moment.getDay(), hour = moment.getHours();
                return (day === 5 && hour >= 16) || (day === 6 && hour < 20);
            }
        }

        // כמה תזכורות שהוחמצו מוצגות כהודעה אחת (המאוחרת ביותר)
        async function showDueReminders() {
            const config = await loadRemindersConfig();
            if (!config.enabled) return;
            const now = new Date();
            const shown = await loadShownSlots(now);
            let due = getDueReminderSlots(config, now, reminderGraceMs).filter(slot => !shown.includes(slot.key));
            if (!due.length) return;
            if (await isQuietMoment(now)) return; // עכשיו שבת/יום טוב — לא מקפיצים כלום
            // תזכורת ששעתה חלה בשבת או ביום טוב מסומנת כמוצגת ולא תקפוץ אחר כך
            const quiet = [];
            for (const slot of due) if (await isQuietMoment(slot.when)) quiet.push(slot);
            if (quiet.length) {
                due = due.filter(slot => !quiet.includes(slot));
                await markSlotsShown(quiet, now);
                if (!due.length) return;
            }
            await markSlotsShown(due, now);
            const text = (due[due.length - 1].reminder.text || '').trim() || 'זמן לבדוק את ההרגלים שלך';
            await Otzaria.call('ui.showMessage', {
                message: text,
                tapPayload: { type: 'reminder' },
                tapOpenPlugin: true
            });
        }

        function checkAndFireReminders() {
            reminderCheckChain = reminderCheckChain.then(showDueReminders).catch(e => console.warn('reminders:', e));
            return reminderCheckChain;
        }

        function startReminderInterval() {
            if (!HAS_OTZARIA) return;
            stopReminderInterval();
            reminderIntervalId = setInterval(checkAndFireReminders, REMINDER_CHECK_MS);
            checkAndFireReminders();
        }

        function stopReminderInterval() {
            if (reminderIntervalId) {
                clearInterval(reminderIntervalId);
                reminderIntervalId = null;
            }
        }

        // ביטול תזכורות ווינדוס שתוזמנו בגרסאות קודמות
        async function cancelOldSystemReminders() {
            try { await Otzaria.call('notifications.cancelAll'); } catch(e) {}
        }

        // נקרא ממופע הרקע: נשאר פעיל ומציג תזכורות בזמן
        async function startBackgroundReminders() {
            reminderGraceMs = 0;
            await cancelOldSystemReminders();
            startReminderInterval();
        }

        // לחיצה על ההודעה מובילה לדף הבית של התוסף
        if (HAS_OTZARIA) {
            Otzaria.on('ui.messageClicked', (data) => {
                if (data?.payload?.type !== 'reminder') return;
                _pendingRestoreState = null;
                if (selectedHabitIdForView) closeMonthView();
            });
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

        // מציג אזהרה כשההרשאה לריצה ברקע לא אושרה
        async function refreshBackgroundWarning() {
            const warning = document.getElementById('reminderBgWarning');
            if (!warning || !HAS_OTZARIA) return;
            let granted = true; // אם אי אפשר לברר — לא מפחידים סתם
            try {
                const res = await Otzaria.call('app.getGrantedPermissions');
                if (res && res.success && res.data && Array.isArray(res.data.permissions)) {
                    granted = res.data.permissions.includes('app.background_keep_alive');
                }
            } catch (e) {}
            warning.style.display = granted ? 'none' : 'block';
        }

        if (HAS_OTZARIA) Otzaria.on('plugin.permissions_changed', refreshBackgroundWarning);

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
                        הגדר תזכורת אחת או יותר. התזכורת מופיעה כהודעה בתוך אוצריא. כדי לקבל אותה בזמן גם כשהתוסף לא על המסך, אשר בהגדרות התוסף את ההרשאה לריצה רציפה ברקע.
                        תזכורות לא נשלחות בשבתות ובימים טובים: מהשקיעה שלפניהם ועד צאת הכוכבים.
                    </p>
                    <p id="reminderBgWarning" style="display:none; font-size: var(--text-meta); font-weight: 700; color: var(--color-error, #b3261e); margin: 0">
                        אם לא תאשר ריצה ברקע, התזכורת תישלח רק כשהתוסף פתוח.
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
            refreshBackgroundWarning();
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
            await storageSaveAsync(REMINDER_STORAGE_KEY, config);

            if (HAS_OTZARIA) {
                // שעה שכבר עברה היום לא קופצת מיד אחרי השמירה
                const now = new Date();
                await markSlotsShown(getDueReminderSlots(config, now, 0), now);
                if (enabled) startReminderInterval();
                else stopReminderInterval();
            }

            if (statusMsg) {
                statusMsg.textContent = enabled
                    ? `נשמר — ${reminders.length} תזכורת${reminders.length !== 1 ? 'ות' : ''} פעיל${reminders.length !== 1 ? 'ות' : 'ה'}`
                    : 'התזכורות כובו';
                statusMsg.style.color = enabled ? 'var(--color-primary)' : 'var(--color-on-surface-variant)';
            }

            setTimeout(closeReminderModal, 1500);
        }

        async function initReminder() {
            if (HAS_OTZARIA) {
                await cancelOldSystemReminders();
                startReminderInterval();
                Otzaria.on('plugin.suspended', stopReminderInterval);
                Otzaria.on('plugin.resumed', startReminderInterval);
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
