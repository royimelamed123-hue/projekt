
        // ---- ערכת נושא אוצריא ----
        // קבלת הצבעים מאוצריא והחלתם על משתני CSS
        function applyOtzariaTheme(theme) {
            if (!theme || !theme.colorScheme) return;
            const cs = theme.colorScheme;
            const root = document.documentElement;

            // צבעי הבסיס - Material Design 3
            root.style.setProperty('--otz-primary',          cs.primary          || '');
            root.style.setProperty('--otz-on-primary',       cs.onPrimary        || '');
            root.style.setProperty('--otz-secondary',        cs.secondary        || '');
            root.style.setProperty('--otz-on-secondary',     cs.onSecondary      || '');
            root.style.setProperty('--otz-surface',          cs.surface          || '');
            root.style.setProperty('--otz-on-surface',       cs.onSurface        || '');
            root.style.setProperty('--otz-outline',          cs.outline          || '');
            root.style.setProperty('--otz-error',            cs.error            || '');
            root.style.setProperty('--otz-on-error',         cs.onError          || '');

            // צבעים נוספים (SDK 1.1)
            if (cs.surfaceContainerHighest) root.style.setProperty('--otz-surface-highest',  cs.surfaceContainerHighest);
            if (cs.surfaceContainerHigh)    root.style.setProperty('--otz-surface-high',     cs.surfaceContainerHigh);
            if (cs.surfaceContainer)        root.style.setProperty('--otz-surface-container',cs.surfaceContainer);
            if (cs.onSurfaceVariant)        root.style.setProperty('--otz-on-surface-variant',cs.onSurfaceVariant);
            if (cs.secondaryContainer)      root.style.setProperty('--otz-secondary-container',cs.secondaryContainer);
            if (cs.onSecondaryContainer)    root.style.setProperty('--otz-on-secondary-container',cs.onSecondaryContainer);

            // גופן
            if (theme.typography && theme.typography.fontFamily) {
                root.style.setProperty('--otz-font', "'" + theme.typography.fontFamily + "', 'David', serif");
            }

            // מצב כהה/בהיר — מסנכרן עם מצב אוצריא אם אין העדפה שמורה
            // בדיקה א-סינכרונית
            storageGet('otzarya_dark_mode').then(savedDark => {
                if (savedDark === null || savedDark === undefined) {
                    const isDark = theme.mode === 'dark';
                    document.body.classList.toggle('dark-mode', isDark);
                    const checkbox = document.getElementById('btnDarkModeToggle');
                    if (checkbox) checkbox.checked = isDark;
                }
            }).catch(() => {});
        }

        // ---- otzShowMessage — הצגת הודעות דרך Otzaria ui.feedback ----
        function otzShowMessage(text, type) {
            if (HAS_OTZARIA) {
                try { 
                    // SDK מגדיר 3 פונקציות נפרדות לפי סוג ההודעה
                    if (type === 'error') {
                        Otzaria.call('ui.showError', { message: text });
                    } else if (type === 'success') {
                        Otzaria.call('ui.showSuccess', { message: text });
                    } else {
                        Otzaria.call('ui.showMessage', { message: text });
                    }
                    return;
                } catch(e) {}
            }
            // fallback
            alert(text);
        }

        // ---- האזנה לאירועי אוצריא ----
        if (HAS_OTZARIA) {
            Otzaria.on('plugin.boot', async function(payload) {
                if (payload && payload.app && payload.app.platform) otzariaPlatform = payload.app.platform;
                // ריצה ברקע (עליית אוצריא): רק מרעננים את תזמון התזכורות, בלי ממשק.
                // אוצריא סוגרת את מופע הרקע לבד אחרי כשלוש דקות ללא פעילות.
                if (payload && payload.app && payload.app.runMode === 'background') {
                    await refreshRemindersInBackground();
                    try { await runAutoBackupInBackground(); } catch (e) {}
                    return;
                }
                if (payload && payload.theme) {
                    applyOtzariaTheme(payload.theme);
                }
                // האתחול הראשי רץ כאן כשאוצריא זמין
                initializeApp();
            });

            Otzaria.on('theme.changed', function(theme) {
                applyOtzariaTheme(theme);
                // רענן UI לאחר שינוי נושא
                if (document.getElementById('monthViewScreen')?.style.display === 'block') {
                    renderFullMonthGrid();
                    renderMonthNotesList();
                } else {
                    renderHabits();
                }
            });
        }
        // ---- סיום ערכת נושא אוצריא ----

        // ---- מיגרציה: מעבר מ"כמות פעמים שצריך לעשות" ל"כמות פעמים שמותר לדלג" ----
        // גרסת הסכמה הנוכחית של אובייקט ההרגל. מיגרציה רצה פעם אחת בלבד לכל הרגל.
        const HABIT_SCHEMA_VERSION = 2;

        function migrateHabitToAllowedSkips(habit) {
            if (!habit || typeof habit !== 'object') return;
            if (habit.schemaVersion >= HABIT_SCHEMA_VERSION) return;

            // שבועי: מותר לדלג = 7 פחות היעד הישן (חסום ל-0 עד 7)
            if (habit.type === 'weekly' && (habit.weeklyAllowedSkips === undefined || habit.weeklyAllowedSkips === null)) {
                const oldTarget = (typeof habit.weeklyFreq === 'number' && habit.weeklyFreq > 0) ? habit.weeklyFreq : 1;
                let skips = 7 - oldTarget;
                if (skips < 0) skips = 0;
                if (skips > 7) skips = 7;
                habit.weeklyAllowedSkips = skips;
            }
            delete habit.weeklyFreq;

            // חודשי: מותר לדלג = מספר ימי החודש הנוכחי פחות היעד הישן (חסום ל-0 לפחות)
            if (habit.type === 'monthly' && (habit.monthlyAllowedSkips === undefined || habit.monthlyAllowedSkips === null)) {
                const oldTarget = (typeof habit.monthlyFreq === 'number' && habit.monthlyFreq > 0) ? habit.monthlyFreq : 1;
                let daysInMonth = 30;
                try { daysInMonth = calculateDaysInBrowsingMonth(new Date()); } catch(e) { daysInMonth = 30; }
                let skips = daysInMonth - oldTarget;
                if (skips < 0) skips = 0;
                habit.monthlyAllowedSkips = skips;
            }
            delete habit.monthlyFreq;

            habit.schemaVersion = HABIT_SCHEMA_VERSION;
        }

        function migrateHabitScoreMethod(habit) {
            if (!habit || typeof habit !== 'object') return;
            if (!habit.scoreMethod) {
                habit.scoreMethod = 'static';
            }
        }

        function migrateAlefToN(habit) {
            if (!habit.history) return;
            for (const monthKey of Object.keys(habit.history)) {
                const month = habit.history[monthKey];
                if (!Array.isArray(month)) continue;
                for (let i = 0; i < month.length; i++) {
                    if (month[i] === 'א') month[i] = 'N';
                }
            }
        }

        function migrateMonthlyToWeekly(habit) {
            if (!habit || habit.type !== 'monthly') return;
            habit.type = 'weekly';
            // monthlyDayTargets → weeklyDayTargets
            if (habit.monthlyDayTargets) {
                habit.weeklyDayTargets = habit.monthlyDayTargets;
                delete habit.monthlyDayTargets;
            } else if (!habit.weeklyDayTargets) {
                habit.weeklyDayTargets = [1, 1, 1, 1, 1, 1, 1];
            }
            // monthlyAllowedSkips → weeklyAllowedSkips
            if (habit.monthlyAllowedSkips !== undefined && habit.monthlyAllowedSkips !== null) {
                habit.weeklyAllowedSkips = habit.monthlyAllowedSkips;
                delete habit.monthlyAllowedSkips;
            } else if (habit.weeklyAllowedSkips === undefined) {
                habit.weeklyAllowedSkips = 0;
            }
            delete habit.monthlyFreq;
            if (!habit.scoreMethod) habit.scoreMethod = 'static';
        }

        function migrateDailyToWeekly(habit) {
            if (!habit || habit.type !== 'x_times') return;
            // המר בהיסטוריה: V→W, N→Z (אונס), X→N (פספוס) — סדר קריטי
            if (habit.history) {
                for (const monthKey in habit.history) {
                    const arr = habit.history[monthKey];
                    if (!Array.isArray(arr)) continue;
                    for (let i = 0; i < arr.length; i++) {
                        if (arr[i] === 'N') arr[i] = 'Z';
                    }
                    for (let i = 0; i < arr.length; i++) {
                        if (arr[i] === 'X') arr[i] = 'N';
                    }
                }
            }
            habit.type = 'weekly';
            // dayTargets → weeklyDayTargets
            if (habit.dayTargets) {
                habit.weeklyDayTargets = habit.dayTargets;
                delete habit.dayTargets;
            } else if (!habit.weeklyDayTargets) {
                habit.weeklyDayTargets = [1, 1, 1, 1, 1, 1, 1];
            }
            if (habit.weeklyAllowedSkips === undefined) habit.weeklyAllowedSkips = 0;
            if (!habit.scoreMethod) habit.scoreMethod = 'static';
        }

        function migrateWToNumber(habit) {
            // W ו-V → target של אותו יום (מספר)
            // רץ אחרון — אחרי כל המיגרציות
            if (!habit || !habit.history || !habit.weeklyDayTargets) return;
            const firstDayOfMonthCache = {};
            for (const monthKey in habit.history) {
                const arr = habit.history[monthKey];
                if (!Array.isArray(arr)) continue;
                if (!firstDayOfMonthCache[monthKey]) {
                    firstDayOfMonthCache[monthKey] = getGregorianStartForMonthKey(monthKey);
                }
                const firstDay = firstDayOfMonthCache[monthKey];
                const startDayOfWeek = firstDay ? firstDay.getDay() : 0;
                for (let i = 0; i < arr.length; i++) {
                    if (arr[i] === 'W' || arr[i] === 'V') {
                        const cellDayOfWeek = (startDayOfWeek + i) % 7;
                        const target = (habit.weeklyDayTargets && habit.weeklyDayTargets[cellDayOfWeek]) || 1;
                        arr[i] = target;
                    }
                }
            }
        }

        function migrateInactiveDayNtoZ(habit) {
            if (!habit || !habit.history || !habit.workdays) return;
            for (const monthKey in habit.history) {
                const arr = habit.history[monthKey];
                if (!Array.isArray(arr)) continue;
                const firstDay = getGregorianStartForMonthKey(monthKey);
                if (!firstDay) continue;
                const startDayOfWeek = firstDay.getDay();
                for (let i = 0; i < arr.length; i++) {
                    if (arr[i] === 'N') {
                        const cellDayOfWeek = (startDayOfWeek + i) % 7;
                        if (!habit.workdays[cellDayOfWeek]) {
                            arr[i] = 'Z';
                        }
                    }
                }
            }
        }

        function migrateAllHabits(list) {
            if (!Array.isArray(list)) return;
            list.forEach(migrateHabitToAllowedSkips);
            list.forEach(migrateHabitScoreMethod);
            list.forEach(migrateAlefToN);
            list.forEach(migrateMonthlyToWeekly);
            list.forEach(migrateDailyToWeekly);
            list.forEach(migrateWToNumber);
            list.forEach(migrateInactiveDayNtoZ);
        }
        // ---- סיום מיגרציה ----

        async function initializeApp() {
            // טעינת כל הנתונים מהאחסון
            const [habitsData, bookmarkData] = await Promise.all([
                storageGet('otzarya_habits'),
                storageGet('otzarya_bookmark_labels')
            ]);
            habits = Array.isArray(habitsData) ? habitsData : [];
            migrateAllHabits(habits);
            bookmarkLabels = (bookmarkData && typeof bookmarkData === 'object') ? bookmarkData : {};

            // טעינת נעילה
            accessLockConfig = await loadAccessLockConfig();
            isAppUnlocked = !isAccessLockEnabled();

            buildAccessLockUi();
            syncAccessLockVisualState();
            await initDarkMode();
            detectCurrentHebrewDay();
            renderHabits();
            await initReminder();
            await checkAutoBackup();
            scheduleMidnightBackupCheck();
            _appReadyForBackupOpen = true;
            tryOpenRequestedBackup();

            if (isAccessLockEnabled() && !isAppUnlocked) {
                setTimeout(() => {
                    const input = document.getElementById('accessPasswordInput');
                    if (input) input.focus();
                }, 0);
            }
        }

        // אם לא בסביבת אוצריא — מאתחלים ישירות
        if (!HAS_OTZARIA) {
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', initializeApp);
            } else {
                initializeApp();
            }
        }
