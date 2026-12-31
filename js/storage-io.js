
        // debounce על השמירה: אם נקראת כמה פעמים ברצף מהיר —
        // תחכה 500ms ואז תשמור פעם אחת בלבד (חוסך כתיבות מיותרות ל-SQLite)
        let _saveDebounceTimer = null;
        function _debouncedSave() {
            if (_saveDebounceTimer) clearTimeout(_saveDebounceTimer);
            _saveDebounceTimer = setTimeout(() => {
                storageSaveAsync('otzarya_habits', habits);
                _saveDebounceTimer = null;
            }, 500);
        }

        // שמירה מיידית אם התוסף עובר להשהיה (best effort לפי המלצת מפתחי אוצריא)
        function _flushSaveIfPending() {
            if (_saveDebounceTimer) {
                clearTimeout(_saveDebounceTimer);
                _saveDebounceTimer = null;
                storageSaveAsync('otzarya_habits', habits);
            }
        }
        if (typeof Otzaria !== 'undefined') {
            Otzaria.on('plugin.suspended', () => _flushSaveIfPending());
        }

        function saveToStorage() {
            _debouncedSave();
            renderHabits();
            if(selectedHabitIdForView) {
                renderFullMonthGrid();
                renderMonthNotesList();
            }
        }

        // גרסה של saveToStorage שמנקה את המטמון של הרגל ספציפי בלבד
        function saveToStorageForHabit(habitId) {
            invalidateStatsCache(habitId);
            _debouncedSave();
            // עדכן רק את הכרטיס שהשתנה במקום כל הכרטיסים
            updateCardInPlace(habitId);
            invalidateStatsCache(habitId);
            if(selectedHabitIdForView) {
                renderFullMonthGrid();
                renderMonthNotesList();
            }
        }

        // ---- ייצוא / ייבוא / גיבוי אוטומטי ----
        const BACKUP_CONFIG_KEY = 'otzarya_backup_config';
        let _backupConfigCache = null; // cache בזיכרון

        async function loadBackupConfig() {
            if (_backupConfigCache) return _backupConfigCache;
            try {
                const parsed = await storageGet(BACKUP_CONFIG_KEY);
                _backupConfigCache = parsed || { autoEnabled: false, autoFreq: 'week', lastAutoBackup: null };
                return _backupConfigCache;
            } catch(e) {
                return { autoEnabled: false, autoFreq: 'week', lastAutoBackup: null };
            }
        }

        function saveBackupConfig(config) {
            _backupConfigCache = config;
            storageSaveAsync(BACKUP_CONFIG_KEY, config);
        }

        // פלטפורמה שבה רץ התוסף ('windows' / 'android' וכו') — נקבעת ב-plugin.boot (app.js)
        let otzariaPlatform = '';

        // ---- שמירת גיבוי ----
        // הגדרות שנכנסות לגיבוי. סיסמת הנעילה של האפליקציה נשארת בכוונה בחוץ
        async function collectBackupSettings() {
            const settings = {};
            const add = async (name, key) => {
                try {
                    const value = await storageGet(key);
                    if (value !== null && value !== undefined) settings[name] = value;
                } catch (e) {}
            };
            await add('bookmarkLabels', 'otzarya_bookmark_labels');
            await add('reminders', REMINDER_STORAGE_KEY);
            await add('daySwitch', DAY_SWITCH_KEY);
            await add('scoreDefaults', SCORE_DEFAULTS_KEY);
            await add('scoreMethodDefault', SCORE_METHOD_DEFAULTS_KEY);
            return settings;
        }

        async function buildBackupJson() {
            const settings = await collectBackupSettings();
            return JSON.stringify({ habits: habits, dailyNotes: dailyNotes, settings: settings, exportedAt: new Date().toISOString() }, null, 2);
        }

        // בדיקת הגדרות שהגיעו מקובץ: רק צורות ידועות וערכים סבירים
        function sanitizeImportedSettings(raw) {
            const out = {};
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
            const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
            const int = (value, min, max) => (Number.isInteger(value) && value >= min && value <= max ? value : null);
            if (raw.bookmarkLabels && typeof raw.bookmarkLabels === 'object' && !Array.isArray(raw.bookmarkLabels)) {
                out.bookmarkLabels = {};
                for (const [key, value] of Object.entries(raw.bookmarkLabels).slice(0, 50)) {
                    if (typeof value === 'string') out.bookmarkLabels[text(key, 40)] = text(value, 40);
                }
            }
            if (raw.reminders && typeof raw.reminders === 'object' && Array.isArray(raw.reminders.reminders)) {
                out.reminders = {
                    enabled: raw.reminders.enabled === true,
                    reminders: raw.reminders.reminders.slice(0, 50).map(r => ({
                        id: text(r && r.id, 40),
                        hour: int(r && r.hour, 0, 23),
                        minute: int(r && r.minute, 0, 59),
                        text: text(r && r.text, 200),
                        days: Array.isArray(r && r.days) ? r.days.filter(d => int(d, 0, 6) !== null) : []
                    })).filter(r => r.id && r.hour !== null && r.minute !== null && r.days.length)
                };
            }
            if (DAY_SWITCH_OPTIONS.some(([mode]) => mode === raw.daySwitch)) out.daySwitch = raw.daySwitch;
            if (raw.scoreDefaults && typeof raw.scoreDefaults === 'object') {
                const pick = value => (typeof value === 'number' && value >= 0 && value <= 100 ? value : null);
                out.scoreDefaults = { passingScore: pick(raw.scoreDefaults.passingScore), minScore: pick(raw.scoreDefaults.minScore) };
            }
            if (raw.scoreMethodDefault && typeof raw.scoreMethodDefault.scoreMethod === 'string' && /^[A-Za-z_]{1,30}$/.test(raw.scoreMethodDefault.scoreMethod)) {
                out.scoreMethodDefault = { scoreMethod: raw.scoreMethodDefault.scoreMethod };
            }
            return out;
        }

        // צירוף הגדרות מגיבוי: מוסיפים רק מה שחסר, ולא דורסים מה שכבר הוגדר אצלך
        async function mergeImportedSettings(settings) {
            if (settings.bookmarkLabels) {
                const merged = { ...bookmarkLabels };
                for (const [key, value] of Object.entries(settings.bookmarkLabels)) {
                    if (!merged[key]) merged[key] = value;
                }
                bookmarkLabels = merged;
                await storageSaveAsync('otzarya_bookmark_labels', bookmarkLabels);
            }
            if (settings.reminders) {
                const current = await loadRemindersConfig();
                const signature = r => `${r.hour}:${r.minute}:${r.text}:${[...r.days].sort().join(',')}`;
                const known = new Set((current.reminders || []).map(signature));
                const usedIds = new Set((current.reminders || []).map(r => r.id));
                const added = settings.reminders.reminders.filter(r => !known.has(signature(r))).map(r => {
                    const id = usedIds.has(r.id) ? Date.now().toString() + Math.random().toString(36).slice(2, 6) : r.id;
                    usedIds.add(id);
                    return { ...r, id };
                });
                if (added.length) {
                    // מצב ההפעלה הכללי של התזכורות נשאר כמו שהוא אצלך
                    const merged = { enabled: current.enabled === true, reminders: [...(current.reminders || []), ...added] };
                    await storageSaveAsync(REMINDER_STORAGE_KEY, merged);
                    if (HAS_OTZARIA && merged.enabled) {
                        const now = new Date();
                        await markSlotsShown(getDueReminderSlots(merged, now, 0), now);
                        startReminderInterval();
                    }
                }
            }
            // ערכים בודדים: לוקחים מהקובץ רק אם עוד לא נבחר אצלך
            const unset = async key => { const value = await storageGet(key); return value === null || value === undefined; };
            if (settings.scoreDefaults && await unset(SCORE_DEFAULTS_KEY)) await storageSaveAsync(SCORE_DEFAULTS_KEY, settings.scoreDefaults);
            if (settings.scoreMethodDefault && await unset(SCORE_METHOD_DEFAULTS_KEY)) await storageSaveAsync(SCORE_METHOD_DEFAULTS_KEY, settings.scoreMethodDefault);
            if (settings.daySwitch && await unset(DAY_SWITCH_KEY)) await chooseDaySwitch(settings.daySwitch);
            renderHabits();
        }

        // החזרת הגדרות מגיבוי (רק בהחלפה). מעדכן גם את מה שכבר פתוח על המסך
        async function applyImportedSettings(settings) {
            if (settings.bookmarkLabels) {
                bookmarkLabels = settings.bookmarkLabels;
                await storageSaveAsync('otzarya_bookmark_labels', bookmarkLabels);
            }
            if (settings.scoreDefaults) await storageSaveAsync(SCORE_DEFAULTS_KEY, settings.scoreDefaults);
            if (settings.scoreMethodDefault) await storageSaveAsync(SCORE_METHOD_DEFAULTS_KEY, settings.scoreMethodDefault);
            if (settings.reminders) {
                await storageSaveAsync(REMINDER_STORAGE_KEY, settings.reminders);
                if (HAS_OTZARIA) {
                    // שעות שכבר עברו היום לא יקפצו מיד אחרי השחזור
                    const now = new Date();
                    await markSlotsShown(getDueReminderSlots(settings.reminders, now, 0), now);
                    if (settings.reminders.enabled) startReminderInterval(); else stopReminderInterval();
                }
            }
            if (settings.daySwitch) await chooseDaySwitch(settings.daySwitch);
            renderHabits();
        }

        // מתרגם קוד שגיאה של אוצריא לסיבה, כדי שנוכל להסביר למשתמש מה לתקן
        function backupFailReason(res) {
            const code = res && res.error && res.error.code;
            switch (code) {
                case 'error.not_found': return 'file_missing';
                case 'error.invalid_params': return 'file_unreachable';
                case 'error.permission_denied': return 'no_permission';
                case 'error.too_many_requests': return 'busy';
                case 'error.too_large': return 'too_large';
                default: return 'unknown';
            }
        }

        const BACKUP_FAIL_INFO = {
            no_file:          { text: 'עדיין לא נבחר קובץ גיבוי.', fix: 'לחץ "שמור גיבוי בשם" פעם אחת, ומאותו רגע הקובץ יתעדכן אוטומטית.' },
            file_missing:     { text: 'קובץ הגיבוי נמחק או הוזז.', fix: 'לחץ "שמור גיבוי בשם" כדי לבחור קובץ חדש.' },
            file_unreachable: { text: 'אי אפשר לגשת לקובץ הגיבוי (ייתכן שהוזז, או שהכונן מנותק).', fix: 'חבר את הכונן, או לחץ "שמור גיבוי בשם" כדי לבחור קובץ חדש.' },
            no_permission:    { text: 'לתוסף אין הרשאה לשמור קבצים.', fix: 'אשר לתוסף את הרשאת שמירת הקבצים בהגדרות אוצריא.' },
            too_large:        { text: 'קובץ הגיבוי גדול מדי.', fix: 'נסה לשמור גיבוי ידני בשם.' },
            upload:           { text: 'הייתה תקלה זמנית בשמירה.', fix: 'הגיבוי ינסה שוב אוטומטית. אפשר גם ללחוץ "שמור גיבוי בשם".' },
            unknown:          { text: 'הסיבה לא ידועה.', fix: 'לחץ "שמור גיבוי בשם" כדי לשמור ידנית.' },
            android:          { title: 'הגיע זמן גיבוי', text: 'באנדרואיד אי אפשר לשמור גיבוי אוטומטי.', fix: 'לחץ "שמור גיבוי בשם" כדי לשמור גיבוי עכשיו.' }
        };

        // כותב גיבוי דרך אוצריא: חלון "שמור בשם" של המערכת, או שמירה שקטה על קובץ קיים אם נמסר targetToken.
        // מחזיר { status: 'saved' | 'cancelled' | 'failed', token, name }
        async function writeBackupViaOtzaria(targetToken) {
            const blob = new Blob([await buildBackupJson()], { type: 'application/json' });
            let writeToken = null;
            try {
                const begin = await Otzaria.call('fs.beginBinaryWrite', { purpose: 'user-file', expectedSize: blob.size });
                if (!begin || !begin.success) return { status: 'failed', reason: backupFailReason(begin) };
                writeToken = begin.data.writeToken;

                const put = await fetch(begin.data.uploadUrl, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: blob
                });
                if (!put.ok) throw new Error('upload failed: ' + put.status);

                const dateStr = new Date().toISOString().slice(0, 10);
                const params = targetToken
                    ? { writeToken, targetToken }
                    : { writeToken, suggestedName: `גיבוי-מעקב-הרגלים-${dateStr}`, extension: 'json', title: 'שמירת גיבוי הרגלים' };
                const res = await Otzaria.call('fs.commitUserFileWrite', params);
                writeToken = null; // ה-commit כבר רץ — אין מה לבטל
                if (!res || !res.success) return { status: 'failed', reason: backupFailReason(res) };
                if (res.data && res.data.cancelled) return { status: 'cancelled' };
                return { status: 'saved', token: (res.data && res.data.token) || null, name: (res.data && res.data.name) || '' };
            } catch (e) {
                if (writeToken) { try { await Otzaria.call('fs.abortBinaryWrite', { writeToken }); } catch (_) {} }
                return { status: 'failed', reason: 'upload' };
            }
        }

        // ---- ייצוא ידני ("שמור גיבוי בשם") ----
        async function exportHabitsData() {
            if (!HAS_OTZARIA) {
                // דפדפן רגיל (מחוץ לאוצריא): הורדת קובץ כמו קודם
                try {
                    const dateStr = new Date().toISOString().slice(0, 10);
                    const blob = new Blob([await buildBackupJson()], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `גיבוי-מעקב-הרגלים-${dateStr}.json`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);

                    const config = await loadBackupConfig();
                    config.lastAutoBackup = new Date().toISOString();
                    saveBackupConfig(config);
                    closeBackupModal();
                    return true;
                } catch(e) {
                    alert('שגיאה בייצוא הגיבוי: ' + e.message);
                    return false;
                }
            }

            const result = await writeBackupViaOtzaria(null);
            if (result.status === 'cancelled') return false;
            if (result.status !== 'saved') {
                otzShowMessage('שמירת הגיבוי נכשלה. נסה שוב.', 'error');
                return false;
            }

            // הגיבוי נשמר באמת — רק עכשיו מעדכנים "גיבוי אחרון".
            // token מוחזר רק במחשב; בלעדיו (אנדרואיד) אין עדכון שקט של הקובץ.
            const config = await loadBackupConfig();
            config.lastAutoBackup = new Date().toISOString();
            config.lastFailure = null;
            config.fileToken = result.token || null;
            config.fileName = result.token ? result.name : '';
            saveBackupConfig(config);
            otzShowMessage(result.name ? `הגיבוי נשמר: ${result.name}` : 'הגיבוי נשמר', 'success');
            closeBackupModal();
            return true;
        }

        // ---- ייבוא (קריאת קובץ) ----
        function importHabitsData(event) {
            const file = event.target.files[0];
            if (!file) return;

            const reader = new FileReader();
            reader.onload = function(e) {
                try {
                    const parsed = JSON.parse(e.target.result);
                    const importedHabits = Array.isArray(parsed) ? parsed : parsed.habits;

                    if (!Array.isArray(importedHabits)) {
                        alert('קובץ לא תקין - לא נמצאו הרגלים בקובץ.');
                        return;
                    }

                    // שמור את ההרגלים המיובאים לשימוש אחרי בחירת המשתמש
                    window._pendingImportHabits = importedHabits;
                    // גיבוי ישן, בלי סיכומים יומיים: לא נוגעים בסיכומים הקיימים
                    window._pendingImportDailyNotes = (Array.isArray(parsed) || parsed.dailyNotes === undefined) ? null : normalizeDailyNotes(parsed.dailyNotes);
                    // הגדרות: בהחלפה מוחלפות, בצירוף מתווספות רק אם חסרות. בגיבוי ישן אין מה לעשות
                    window._pendingImportSettings = (Array.isArray(parsed) || parsed.settings === undefined) ? null : sanitizeImportedSettings(parsed.settings);
                    window._pendingImportEvent = event;

                    // הצג מודאל בחירה
                    const modal = document.getElementById('importChoiceModal');
                    const msg = document.getElementById('importChoiceMsg');
                    if (msg) msg.textContent = `נמצאו ${importedHabits.length} הרגלים בקובץ. ${habits.length} הרגלים קיימים כרגע.`;
                    if (modal) modal.style.display = 'flex';
                    return; // המשך ב-confirmImport
                } catch(err) {
                    alert('שגיאה בקריאת קובץ הגיבוי: ' + err.message);
                } finally {
                    event.target.value = '';
                }
            };
            reader.readAsText(file);
        }

        // ---- גיבוי אוטומטי ----
        // במחשב: מעדכן בשקט את הקובץ שנשמר בפעם האחרונה ב"שמור גיבוי בשם".
        // כשאי אפשר (אנדרואיד, או שאין עדיין קובץ, או שהקובץ הוזז/נמחק): מציג הודעה ולא מסמן "גיבוי בוצע".
        // ---- זמן גיבוי: לפי תאריך (לא לפי 24 שעות) ----
        function startOfLocalDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }

        // true אם הגיע זמן גיבוי אוטומטי. יום = התאריך השתנה מאז הגיבוי האחרון; שבוע = 7 ימים; חודש = 30 ימים.
        // אם הוחמצו כמה ימים — מבוצע גיבוי אחד בלבד (של היום), כי הוא מחליף את הקובץ.
        function isAutoBackupDue(config, now) {
            if (!config.lastAutoBackup) return true;
            const last = new Date(config.lastAutoBackup);
            if (isNaN(last.getTime())) return true;
            const days = Math.round((startOfLocalDay(now) - startOfLocalDay(last)) / 86400000);
            if (config.autoFreq === 'day') return days >= 1;
            if (config.autoFreq === 'week') return days >= 7;
            if (config.autoFreq === 'month') return days >= 30;
            return false;
        }

        let _autoBackupRunning = false;
        async function checkAutoBackup() {
            if (_autoBackupRunning) return;
            _autoBackupRunning = true;
            try { await checkAutoBackupInner(); } finally { _autoBackupRunning = false; }
        }

        // הודעה לחיצה: לחיצה עליה פותחת את התוסף ואת חלון הגיבוי (נתמך מ-0.9.97)
        function showClickableMessage(text, payload) {
            if (HAS_OTZARIA) {
                try {
                    Otzaria.call('ui.showMessage', { message: text, tapPayload: payload, tapOpenPlugin: true });
                    return;
                } catch (e) {}
            }
            otzShowMessage(text);
        }

        // כישלון גיבוי: הסיבה נשמרת ומוצגת בחלון הגיבוי; ההודעה עצמה קצרה, ומוצגת לכל היותר פעם ביום לכל סיבה
        function notifyBackupFailed(config, reason) {
            config.lastFailure = { reason: reason };
            const nowD = new Date();
            const key = `${nowD.getFullYear()}-${nowD.getMonth() + 1}-${nowD.getDate()}|${reason}`;
            const alreadyShown = (config.lastBackupReminderKey === key);
            config.lastBackupReminderKey = key;
            saveBackupConfig(config);
            if (alreadyShown) return;
            const text = reason === 'android'
                ? 'קניין הרגלים – הגיע זמן גיבוי'
                : 'קניין הרגלים – הגיבוי האוטומטי נכשל';
            showClickableMessage(text, { action: 'openBackup' });
        }

        // לחיצה על ההודעה: פותחים את חלון הגיבוי, אחרי שהאפליקציה נטענה ונפתחה (אם יש נעילה)
        let _openBackupRequested = false;
        let _appReadyForBackupOpen = false;
        function tryOpenRequestedBackup() {
            if (!_openBackupRequested || !_appReadyForBackupOpen) return;
            if (isAccessLockEnabled() && !isAppUnlocked) return;
            _openBackupRequested = false;
            openBackupModal();
        }
        function onBackupMessageClicked(data) {
            if (data && data.payload && data.payload.action === 'openBackup') {
                _openBackupRequested = true;
                tryOpenRequestedBackup();
            }
        }
        if (HAS_OTZARIA) Otzaria.on('ui.messageClicked', onBackupMessageClicked);

        // בדיקה בכל מעבר תאריך (00:00) כשהתוסף פתוח, ובכל חזרה ללשונית (למקרה שהמחשב ישן בחצות)
        let _midnightTimer = null;
        let _backupResumeHooked = false;
        function scheduleMidnightBackupCheck() {
            if (_midnightTimer) clearTimeout(_midnightTimer);
            const now = new Date();
            const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
            _midnightTimer = setTimeout(async () => {
                try { await checkAutoBackup(); } finally { scheduleMidnightBackupCheck(); }
            }, next - now);
            if (HAS_OTZARIA && !_backupResumeHooked) {
                _backupResumeHooked = true;
                Otzaria.on('plugin.resumed', () => { checkAutoBackup(); });
            }
        }

        // מופע הרקע (עליית אוצריא) לא טוען את ההרגלים — טוענים אותם כאן רק לצורך הגיבוי
        async function runAutoBackupInBackground() {
            const config = await loadBackupConfig();
            if (!config.autoEnabled) return;
            const habitsData = await storageGet('otzarya_habits');
            if (!Array.isArray(habitsData) || habitsData.length === 0) return;
            habits = habitsData;
            migrateAllHabits(habits);
            await loadDailyNotes();
            await checkAutoBackup();
        }

        async function checkAutoBackupInner() {
            const config = await loadBackupConfig();
            if (!config.autoEnabled) return;

            if (!isAutoBackupDue(config, new Date())) return;
            // לא דורסים אוטומטית גיבוי תקין ברשימת הרגלים ריקה (למשל אם הטעינה מהאחסון נכשלה)
            if (!Array.isArray(habits) || habits.length === 0) return;

            if (!HAS_OTZARIA) {
                exportHabitsData();
                return;
            }

            let reason = 'no_file';
            if (otzariaPlatform === 'android') {
                reason = 'android';
            } else if (config.fileToken) {
                const result = await writeBackupViaOtzaria(config.fileToken);
                if (result.status === 'saved') {
                    config.lastAutoBackup = new Date().toISOString();
                    config.lastFailure = null;
                    if (result.token) config.fileToken = result.token;
                    saveBackupConfig(config);
                    return;
                }
                if (result.status === 'cancelled') return;
                reason = result.reason || 'unknown';
                if (reason === 'busy') return; // גיבוי אחר רץ כרגע — לא מציגים הודעה
            }
            notifyBackupFailed(config, reason);
        }

        // ---- מודל ייבוא/ייצוא ----
        async function openBackupModal() {
            let modal = document.getElementById('backupModal');
            if (modal) { modal.remove(); }

            const config = await loadBackupConfig();
            const last = config.lastAutoBackup
                ? new Date(config.lastAutoBackup).toLocaleDateString('he-IL')
                : 'מעולם לא';

            const isAndroid = (otzariaPlatform === 'android');
            let autoDesc;
            if (!HAS_OTZARIA) {
                autoDesc = 'מוריד גיבוי אוטומטית בפתיחת האפליקציה לפי התדירות שתבחר.';
            } else if (isAndroid) {
                autoDesc = 'באנדרואיד אי אפשר לשמור גיבוי אוטומטי. אפשר להפעיל תזכורת, והאפליקציה תציג הודעה כשהגיע הזמן לשמור גיבוי ידנית.';
            } else if (config.fileToken) {
                autoDesc = `מעדכן אוטומטית בפתיחת האפליקציה את הקובץ ששמרת: <strong>${esc(config.fileName || '')}</strong>, לפי התדירות שתבחר.`;
            } else {
                autoDesc = 'כדי להפעיל, שמור קודם גיבוי בשם. אחר כך האפליקציה תעדכן אותו אוטומטית לפי התדירות שתבחר.';
            }
            const autoLabel = (HAS_OTZARIA && isAndroid) ? 'הזכר לי לשמור גיבוי' : 'הפעל גיבוי אוטומטי';

            let failBlock = '';
            if (config.lastFailure && config.lastFailure.reason) {
                const info = BACKUP_FAIL_INFO[config.lastFailure.reason] || BACKUP_FAIL_INFO.unknown;
                failBlock = `
                        <div style="padding:12px 14px; background:var(--color-error-container); border:1px solid var(--color-error); border-radius: var(--radius)">
                            <div style="font-size:0.8125rem; font-weight:700; color:var(--color-error); margin-bottom:4px">${esc(info.title || 'הגיבוי האוטומטי נכשל')}</div>
                            <div style="font-size:var(--text-meta); color:var(--color-error); margin-bottom:3px"><strong>הסיבה:</strong> ${esc(info.text)}</div>
                            <div style="font-size:var(--text-meta); color:var(--color-error)"><strong>מה לעשות:</strong> ${esc(info.fix)}</div>
                        </div>`;
            }

            const freqOptions = [
                { value: 'day', label: 'כל יום' },
                { value: 'week', label: 'כל שבוע' },
                { value: 'month', label: 'כל חודש' },
            ].map(o => `<option value="${o.value}" ${config.autoFreq === o.value ? 'selected' : ''}>${esc(o.label)}</option>`).join('');

            modal = document.createElement('div');
            modal.id = 'backupModal';
            modal.className = 'modal-overlay';
            modal.innerHTML = `
                <div class="modal-card" style="max-width: 440px">
                    <h4>ייבוא / ייצוא גיבוי</h4>

                    <div style="display:flex; flex-direction:column; gap:8px">
${failBlock}

                        <div style="padding:12px 14px; background:var(--input-background-color,var(--surface-panel)); border:1px solid var(--divider-color,var(--color-outline-variant)); border-radius: var(--radius)">
                            <div style="font-size:0.8125rem; font-weight:700; color:var(--text-color,var(--color-on-surface)); margin-bottom:4px">שמירת גיבוי</div>
                            <div style="font-size:var(--text-meta); color:var(--color-on-surface-variant); margin-bottom:10px">שומר קובץ עם כל ההרגלים וההיסטוריה שלהם, במקום שתבחר (למשל שולחן עבודה או כונן חיצוני), כדי שתוכל להעביר אותו למכשיר אחר.</div>
                            <button class="btn-modal-save" style="width:100%;" onclick="exportHabitsData()">שמור גיבוי בשם</button>
                        </div>

                        <div style="padding:12px 14px; background:var(--input-background-color,var(--surface-panel)); border:1px solid var(--divider-color,var(--color-outline-variant)); border-radius: var(--radius)">
                            <div style="font-size:0.8125rem; font-weight:700; color:var(--text-color,var(--color-on-surface)); margin-bottom:4px">ייבוא מקובץ גיבוי</div>
                            <div style="font-size:var(--text-meta); color:var(--color-on-surface-variant); margin-bottom:10px">מוסיף הרגלים מקובץ JSON שמורד בעבר.</div>
                            <button class="btn-modal-save" style="width:100%; background:var(--color-on-surface-variant)" onclick="document.getElementById('importFileInputModal').click();">בחר קובץ לייבוא</button>
                            <input type="file" id="importFileInputModal" accept="application/json" style="display:none;" onchange="document.getElementById('importFileNameLabel').textContent = this.files[0] ? 'נבחר: ' + this.files[0].name : ''; importHabitsData(event)">
                            <div id="importFileNameLabel" style="font-size:var(--text-micro); color:var(--color-primary); margin-top:6px; font-weight:600"></div>
                        </div>

                        <div style="padding:12px 14px; background:var(--input-background-color,var(--surface-panel)); border:1px solid var(--divider-color,var(--color-outline-variant)); border-radius: var(--radius)">
                            <div style="font-size:0.8125rem; font-weight:700; color:var(--text-color,var(--color-on-surface)); margin-bottom:4px">גיבוי אוטומטי</div>
                            <div style="font-size:var(--text-meta); color:var(--color-on-surface-variant); margin-bottom:8px">${autoDesc} גיבוי אחרון: <strong>${last}</strong></div>
                            <label class="access-lock-toggle-row" style="margin-bottom:8px">
                                <input type="checkbox" id="autoBackupEnabled" ${config.autoEnabled ? 'checked' : ''}>
                                <span>${autoLabel}</span>
                            </label>
                            <div style="display:flex; align-items:center; gap:8px">
                                <label style="font-size:var(--text-meta); font-weight:600; color:var(--color-on-surface-variant); white-space:nowrap">תדירות:</label>
                                <select id="autoBackupFreq" style="flex:1; font-family: var(--font-ui); font-size:0.8125rem; padding:5px 8px; border:1px solid var(--color-outline-variant); border-radius: var(--radius); background:var(--input-background-color,var(--surface-card)); color:var(--text-color,var(--color-on-surface))">
                                    ${freqOptions}
                                </select>
                            </div>
                        </div>

                    </div>

                    <div class="modal-actions">
                        <button class="btn-modal-cancel" onclick="closeBackupModal()">סגור</button>
                        <button class="btn-modal-save" onclick="saveBackupSettings()">שמור הגדרות</button>
                    </div>
                </div>
            `;

            document.body.appendChild(modal);
            modal.style.display = 'flex';
        }

        function closeBackupModal() {
            const modal = document.getElementById('backupModal');
            if (modal) modal.style.display = 'none';
        }

        async function saveBackupSettings() {
            const enabled = document.getElementById('autoBackupEnabled')?.checked ?? false;
            const freq = document.getElementById('autoBackupFreq')?.value ?? 'week';
            const config = await loadBackupConfig();
            config.autoEnabled = enabled;
            config.autoFreq = freq;
            saveBackupConfig(config);
            closeBackupModal();
        }
        // ---- סיום ייצוא / ייבוא / גיבוי אוטומטי ----

        function confirmImport(mode) {
            const modal = document.getElementById('importChoiceModal');
            if (modal) modal.style.display = 'none';

            const importedHabits = window._pendingImportHabits;
            const event = window._pendingImportEvent;
            if (!importedHabits) return;

            if (mode === 'overwrite') {
                habits = [];
                invalidateAllStatsCache();
            }

            importedHabits.forEach(h => {
                h.id = Date.now().toString() + '-' + Math.random().toString(36).slice(2, 8);
            });
            // אותן ההמרות שרצות בפתיחת האפליקציה, כדי שהרגל מגיבוי ישן יהיה שבועי כבר עכשיו
            migrateAllHabits(importedHabits);
            importedHabits.forEach(h => habits.push(h));

            // סיכומים יומיים: בהחלפה — מהקובץ; בשילוב — מוסיפים רק ימים שאין בהם סיכום
            const importedNotes = window._pendingImportDailyNotes;
            if (importedNotes) {
                if (mode === 'overwrite') dailyNotes = {};
                for (const [key, text] of Object.entries(importedNotes)) {
                    if (!dailyNotes[key]) dailyNotes[key] = text;
                }
                _dailySavePending = true;
                flushDailyNotes();
            }
            if (window._pendingImportSettings) {
                const applySettings = mode === 'overwrite' ? applyImportedSettings : mergeImportedSettings;
                applySettings(window._pendingImportSettings).catch(e => console.warn('settings restore:', e));
            }
            window._pendingImportSettings = null;
            window._pendingImportDailyNotes = null;

            window._pendingImportHabits = null;
            window._pendingImportEvent = null;

            invalidateAllStatsCache();
            saveToStorage();
            closeBackupModal();
            alert(`יובאו בהצלחה ${importedHabits.length} הרגלים.`);
        }

        function cancelImport() {
            const modal = document.getElementById('importChoiceModal');
            if (modal) modal.style.display = 'none';
            if (window._pendingImportEvent) window._pendingImportEvent.target.value = '';
            window._pendingImportHabits = null;
            window._pendingImportDailyNotes = null;
            window._pendingImportSettings = null;
            window._pendingImportEvent = null;
        }
