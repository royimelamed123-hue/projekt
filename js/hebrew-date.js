
        function convertHebrewYearToLetters(yearNum) {
            let remainder = yearNum % 1000; 
            const lettersMap = [
                {v: 400, l: 'ת'}, {v: 300, l: 'ש'}, {v: 200, l: 'ר'}, {v: 100, l: 'ק'},
                {v: 90, l: 'צ'}, {v: 80, l: 'פ'}, {v: 70, l: 'ע'}, {v: 60, l: 'ס'},
                {v: 50, l: 'נ'}, {v: 40, l: 'מ'}, {v: 30, l: 'ל'}, {v: 20, l: 'כ'},
                {v: 10, l: 'י'}, {v: 9, l: 'ט'}, {v: 8, l: 'ח'}, {v: 7, l: 'ז'},
                {v: 6, l: 'ו'}, {v: 5, l: 'ה'}, {v: 4, l: 'ד'}, {v: 3, l: 'ג'},
                {v: 2, l: 'ב'}, {v: 1, l: 'א'}
            ];
            let result = "";
            while(remainder > 0) {
                if (remainder === 15) { result += "טו"; break; }
                if (remainder === 16) { result += "טז"; break; }
                for(let item of lettersMap) {
                    if(remainder >= item.v) {
                        result += item.l;
                        remainder -= item.v;
                        break;
                    }
                }
            }
            if (result.length === 1) return result + "'";
            if (result.length > 1) return result.slice(0, -1) + '"' + result.slice(-1);
            return result;
        }

        // כלי עיצוב תאריך עברי נוצרים פעם אחת לכל סוג, כי יצירתם איטית (פי 88 מהפורמט עצמו)
        const _hebrewFormatters = {};
        function hebrewFormatter(options, locale = 'he-IL-u-ca-hebrew') {
            const key = locale + JSON.stringify(options);
            return _hebrewFormatters[key] || (_hebrewFormatters[key] = new Intl.DateTimeFormat(locale, options));
        }

        function getHebrewDateComponents(date) {
            try {
                const monthFormatter = hebrewFormatter({ month: 'long' });
                const yearFormatter = hebrewFormatter({ year: 'numeric' });
                const monthName = monthFormatter.format(date).replace(/"/g, "'").trim();
                const rawYearStr = yearFormatter.format(date).replace(/[^\d]/g, '');
                return {
                    month: monthName,
                    year: convertHebrewYearToLetters(parseInt(rawYearStr, 10)),
                    key: `${monthName} ${convertHebrewYearToLetters(parseInt(rawYearStr, 10))}`
                };
            } catch(e) {
                return { month: "תמוז", year: 'תשפ"ו', key: 'תמוז תשפ"ו' };
            }
        }

        function updateHabitDropdownDisplay() {
            const dropdown = document.getElementById('habitSelectDropdown');
            if (!dropdown) return;
            dropdown.innerHTML = "";

            habits.filter(h => !h.archived).forEach(habit => {
                const option = document.createElement('option');
                option.value = habit.id;
                option.innerText = habit.title;
                if (habit.id === selectedHabitIdForView) option.selected = true;
                dropdown.appendChild(option);
            });

            const archivedHabits = habits.filter(h => h.archived);
            if (archivedHabits.length > 0) {
                const separator = document.createElement('option');
                separator.disabled = true;
                separator.innerText = '── בארכיון ──';
                dropdown.appendChild(separator);

                archivedHabits.forEach(habit => {
                    const option = document.createElement('option');
                    option.value = habit.id;
                    option.innerText = habit.title;
                    if (habit.id === selectedHabitIdForView) option.selected = true;
                    dropdown.appendChild(option);
                });
            }

            renderHabitDescriptionInView();
        }

        function renderHabitDescriptionInView() {
            const descContainer = document.getElementById('habitViewDescriptionContainer');
            if (!descContainer) return;
            descContainer.innerHTML = "";
            
            const habit = habits.find(h => h.id === selectedHabitIdForView);
            if (habit && habit.description && habit.description.trim() !== "") {
                const descDiv = document.createElement('div');
                descDiv.className = 'habit-view-desc-text';
                descDiv.innerText = `הערת ההרגל: ${habit.description}`;
                descContainer.appendChild(descDiv);
            }
        }

        function onHabitSelectChange() {
            const dropdown = document.getElementById('habitSelectDropdown');
            if (!dropdown) return;
            const selectedId = dropdown.value;
            if (!selectedId) return;

            selectedHabitIdForView = selectedId;
            renderHabitDescriptionInView();
            renderFullMonthGrid();
            renderMonthNotesList();
        }

        function updateMonthNavigationDisplay() {
            const comps = getHebrewDateComponents(browsingDatePointer);
            const badge = document.getElementById('monthDisplayBadge');
            if (badge) {
                badge.innerText = `${comps.month} ${comps.year}`;
            }

            const currentRealComps = getHebrewDateComponents(otzToday());
            const isCurrentMonth = comps.key === currentRealComps.key;
            const btnMonthToday = document.getElementById('btnMonthJumpToday');
            if (btnMonthToday) {
                btnMonthToday.style.visibility = 'visible';
                if (isCurrentMonth) {
                    btnMonthToday.style.opacity = '0.5';
                    btnMonthToday.style.pointerEvents = 'none';
                } else {
                    btnMonthToday.style.opacity = '1';
                    btnMonthToday.style.pointerEvents = 'auto';
                }
            }
        }

        function adjustBrowsingMonth(monthOffset) {
            // עוברים חודש-חודש דרך א' בחודש, כדי לא לדלג על חודש בן 29 יום
            for (let i = 0; i < Math.abs(monthOffset); i++) {
                const start = getFirstHebrewDayDate(browsingDatePointer);
                browsingDatePointer = addDays(start, monthOffset > 0 ? 31 : -1);
            }
            updateMonthNavigationDisplay();
            renderFullMonthGrid();
            renderMonthNotesList();
        }

        // ---- תיקון 1: חישוב מספר ימים בחודש עברי ----
        // במקום רשימה קבועה שלא מתחשבת בשנה, שואלים את הדפדפן ישירות.
        // הדפדפן יודע בדיוק כמה ימים יש בכל חודש עברי בכל שנה (כולל חשוון/כסלו משתנים).
        function calculateDaysInBrowsingMonth(date) {
            try {
                // מוצאים את היום הראשון של החודש העברי
                const firstDay = getFirstHebrewDayDate(date);
                // מוצאים את היום הראשון של החודש הבא
                // מקפיצים 32 יום קדימה (מספיק לחצות לחודש הבא בכל מקרה)
                const nextMonthDate = addDays(firstDay, 32);
                const firstDayOfNextMonth = getFirstHebrewDayDate(nextMonthDate);
                // ההפרש בין שני הימים הראשונים = מספר הימים בחודש
                const days = daysBetween(firstDay, firstDayOfNextMonth);
                // הגנה: חודש עברי תמיד 29 או 30 ימים
                if (days === 29 || days === 30) return days;
                return 30; // ברירת מחדל אם משהו השתבש
            } catch(e) {
                return 30;
            }
        }
        // ---- סיום תיקון 1 ----

        // ---- פונקציות תאריך בטוחות מפני מעבר שעון קיץ/חורף (DST) ----
        function addDays(date, days) {
            const d = new Date(date.getTime());
            d.setDate(d.getDate() + days);
            return d;
        }

        function daysBetween(date1, date2) {
            const utc1 = Date.UTC(date1.getFullYear(), date1.getMonth(), date1.getDate());
            const utc2 = Date.UTC(date2.getFullYear(), date2.getMonth(), date2.getDate());
            return Math.round((utc2 - utc1) / 86400000);
        }
        // ---- סיום פונקציות תאריך בטוחות ----

        function getFirstHebrewDayDate(date) {
            try {
                let tempDate = new Date(date.getTime());
                const currentMonthFormatter = hebrewFormatter({ month: 'long', year: 'numeric' });
                let targetMonthStr = currentMonthFormatter.format(tempDate);
                for (let i = 0; i < 45; i++) {
                    let checkDate = addDays(tempDate, -i);
                    let dayNumFormatter = hebrewFormatter({ day: 'numeric' });
                    let dayNum = parseInt(dayNumFormatter.format(checkDate).replace(/[^\d]/g, ''), 10);
                    if (dayNum === 1 && currentMonthFormatter.format(checkDate) === targetMonthStr) {
                        return checkDate;
                    }
                }
                return date;
            } catch(e) { return date; }
        }

        // ---- תיקון 3: חיפוש חודש תמיד מהיום האמיתי ----
        // במקום להסתמך על browsingDatePointer (שמשתנה לפי מה שהמשתמש צפה לאחרונה),
        // תמיד מתחילים את החיפוש מהיום האמיתי. כך גם אם המשתמש גלל 3 שנים אחורה
        // ואז חזר למסך הראשי, החישובים של החודש הנוכחי יהיו תקינים.
        function getGregorianStartForMonthKey(monthKey) {
            // תמיד מתחילים מהיום האמיתי — לא מ-browsingDatePointer
            const anchor = otzToday();

            // בדיקה מהירה: אם החודש המבוקש הוא החודש הנוכחי של ה-anchor
            const anchorComps = getHebrewDateComponents(anchor);
            if (anchorComps.key === monthKey) {
                return getFirstHebrewDayDate(anchor);
            }

            // חיפוש עד 24 חודשים קדימה ואחורה
            for (let i = 1; i <= 25; i++) {
                const forwardCheck = addDays(anchor, i * 29);
                if (getHebrewDateComponents(forwardCheck).key === monthKey) {
                    return getFirstHebrewDayDate(forwardCheck);
                }
                const backwardCheck = addDays(anchor, -i * 29);
                if (getHebrewDateComponents(backwardCheck).key === monthKey) {
                    return getFirstHebrewDayDate(backwardCheck);
                }
            }

            // אם לא נמצא בטווח הרגיל, ניסיון נוסף עם browsingDatePointer כ-anchor (לחודשים רחוקים מאוד)
            const browsingAnchor = (typeof browsingDatePointer !== 'undefined' && browsingDatePointer) ? browsingDatePointer : anchor;
            const browsingComps = getHebrewDateComponents(browsingAnchor);
            if (browsingComps.key === monthKey) {
                return getFirstHebrewDayDate(browsingAnchor);
            }
            for (let i = 1; i <= 25; i++) {
                const forwardCheck = addDays(browsingAnchor, i * 29);
                if (getHebrewDateComponents(forwardCheck).key === monthKey) {
                    return getFirstHebrewDayDate(forwardCheck);
                }
                const backwardCheck = addDays(browsingAnchor, -i * 29);
                if (getHebrewDateComponents(backwardCheck).key === monthKey) {
                    return getFirstHebrewDayDate(backwardCheck);
                }
            }

            return getFirstHebrewDayDate(anchor);
        }
        // ---- סיום תיקון 3 ----

        function getMonthHistory(habit, monthKey) {
            if (!habit.history) habit.history = {};
            if (!habit.history[monthKey]) {
                habit.history[monthKey] = Array(30).fill("");
                applyAutomaticOffDaysForMonth(habit, monthKey);
            }
            return habit.history[monthKey];
        }

        function peekMonthHistory(habit, monthKey) {
            if (!habit.history || !habit.history[monthKey]) {
                const virtualArr = Array(30).fill("");
                if (habit.workdays) {
                    // תיקון 3 נכנס לפעולה כאן: getGregorianStartForMonthKey משתמשת ב-new Date() כ-anchor
                    const firstHebrewDayDate = getGregorianStartForMonthKey(monthKey);
                    const startDayOfWeek = firstHebrewDayDate.getDay();
                    const offValue = "Z";
                    for (let i = 0; i < 30; i++) {
                        const currentDayOfWeek = (startDayOfWeek + i) % 7;
                        if (!habit.workdays[currentDayOfWeek]) {
                            virtualArr[i] = offValue;
                        }
                    }
                }
                return virtualArr;
            }
            return habit.history[monthKey];
        }

        function applyAutomaticOffDaysForMonth(habit, monthKey, oldWorkdays) {
            if (!habit.workdays) return; 
            
            const firstHebrewDayDate = getGregorianStartForMonthKey(monthKey);
            const startDayOfWeek = firstHebrewDayDate.getDay(); 

            const offValue = "Z";
            
            for (let i = 0; i < 30; i++) {
                const currentDayOfWeek = (startDayOfWeek + i) % 7;
                const isNowActive = habit.workdays[currentDayOfWeek];

                if (oldWorkdays) {
                    const wasActive = oldWorkdays[currentDayOfWeek];
                    if (wasActive === isNowActive) continue;
                }

                if (!isNowActive) {
                    // כותב אונס רק אם התא ריק — לא דורס נתונים קיימים
                    const existing = habit.history[monthKey][i];
                    if (existing === "" || existing === undefined) {
                        habit.history[monthKey][i] = offValue;
                    }
                } else {
                    if (habit.history[monthKey][i] === offValue) {
                        habit.history[monthKey][i] = "";
                    }
                }
            }
        }

        function detectCurrentHebrewDay() {
            try {
                currentDayOfWeek = mainScreenDatePointer.getDay();
                const dayNum = parseInt(hebrewFormatter({ day: 'numeric' }).format(mainScreenDatePointer).replace(/[^\d]/g, ''), 10);
                const comps = getHebrewDateComponents(mainScreenDatePointer);
                actualCurrentMonthName = comps.month;
                actualCurrentMonthKey = comps.key;
                if (dayNum >= 1 && dayNum <= 30) currentHebrewDayIndex = dayNum - 1;

                let letterDay = hebrewDays[currentHebrewDayIndex] || "א";
                if (letterDay.length === 1) letterDay += "'";
                else if (letterDay.length === 2 && letterDay !== "טו" && letterDay !== "טז") letterDay = letterDay.charAt(0) + '"' + letterDay.charAt(1);
                else if (letterDay === "טו") letterDay = 'ט"ו';
                else if (letterDay === "טז") letterDay = 'ט"ז';

                currentLetterDayOnly = letterDay;
                document.getElementById('hebrewDateBadge').innerText = `${letterDay} ב${actualCurrentMonthName}`;

                const isRealToday = otzToday().toDateString() === mainScreenDatePointer.toDateString();
                const btnToday = document.getElementById('btnMainJumpToday');
                btnToday.style.visibility = 'visible';
                if (isRealToday) {
                    btnToday.style.opacity = '0.5';
                    btnToday.style.pointerEvents = 'none';
                } else {
                    btnToday.style.opacity = '1';
                    btnToday.style.pointerEvents = 'auto';
                }

            } catch (e) {
                document.getElementById('hebrewDateBadge').innerText = "יום נוכחי בחודש";
                actualCurrentMonthKey = 'תמוז תשפ"ו';
                currentLetterDayOnly = "א'";
            }
        }

        function adjustMainScreenDay(daysOffset) {
            mainScreenDatePointer.setDate(mainScreenDatePointer.getDate() + daysOffset);
            detectCurrentHebrewDay();
            renderHabits();
        }

        function resetMainScreenToToday() {
            mainScreenDatePointer = otzToday();
            detectCurrentHebrewDay();
            renderHabits();
        }

        // ---- זיהוי החלפת יום: בחצות ובחזרה לתוסף ----
        let _knownToday = new Date().toDateString(); // מתעדכן באתחול
        let _dayChangeTimer = null;
        let _dayWatchStarted = false;

        function refreshIfDayChanged() {
            const today = otzToday().toDateString();
            if (today === _knownToday) return;
            // מי שדפדף בכוונה ליום אחר נשאר בו
            const wasOnToday = mainScreenDatePointer.toDateString() === _knownToday;
            _knownToday = today;
            applyHolidayExcuses();
            if (wasOnToday) mainScreenDatePointer = otzToday();
            detectCurrentHebrewDay();
            renderHabits();
            if (journalOpen) updateJournalTodayButton();
            if (document.getElementById('monthViewScreen')?.style.display === 'block') {
                updateMonthNavigationDisplay();
                renderFullMonthGrid();
                renderMonthNotesList();
            }
        }

        function stopDayChangeTimer() {
            if (_dayChangeTimer) clearTimeout(_dayChangeTimer);
            _dayChangeTimer = null;
        }

        function scheduleDayChangeTimer() {
            stopDayChangeTimer();
            const now = new Date();
            // תמיד מתעוררים גם ב-00:00, כדי לטעון את זמני היום החדש
            let next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
            for (const moment of getSwitchMoments(now)) if (moment > now && moment < next) next = moment;
            // אם הזמנים מהלוח לא נטענו, מנסים שוב בעוד 5 דקות במקום להישאר על 00:00
            const missingTimes = daySwitchMode !== 'midnight' && !(_switchTimes && _switchTimes.date === now.toDateString());
            const retryAt = new Date(now.getTime() + 5 * 60000);
            if (missingTimes && retryAt < next) next = retryAt;
            _dayChangeTimer = setTimeout(async () => {
                try { await loadSwitchTimes(); refreshIfDayChanged(); } finally { scheduleDayChangeTimer(); }
            }, next - now + 500);
        }

        function startDayChangeWatch() {
            refreshIfDayChanged();
            scheduleDayChangeTimer();
            if (_dayWatchStarted) return;
            _dayWatchStarted = true;
            if (HAS_OTZARIA) {
                Otzaria.on('plugin.suspended', stopDayChangeTimer);
                // החלפת עיר בלוח של אוצריא משנה את זמני ההחלפה מיד
                Otzaria.on('calendar.city_changed', async () => {
                    _switchTimes = null;
                    await loadSwitchTimes();
                    refreshIfDayChanged();
                    scheduleDayChangeTimer();
                });
                Otzaria.on('plugin.resumed', async () => {
                    await loadSwitchTimes();
                    refreshIfDayChanged();
                    scheduleDayChangeTimer();
                });
            }
        }

        // ---- מתי מתחלף היום: 00:00 / חצות / שקיעה / צאת הכוכבים ----
        const DAY_SWITCH_KEY = 'otzarya_day_switch';
        const DAY_SWITCH_OPTIONS = [
            ['midnight', '00:00 (מעבר תאריך לועזי)'],
            ['chatzot', 'חצות'],
            ['sunset', 'שקיעה'],
            ['tzet', 'צאת הכוכבים']
        ];
        const DAY_SWITCH_FIELD = { chatzot: 'chatzosLayla', sunset: 'sunset', tzet: 'tzet' };
        let daySwitchMode = 'midnight';
        let _switchTimes = null; // { date, yesterday, today }: זמני היום מהלוח של אוצריא

        // רגע ההחלפה של תאריך אזרחי. חצות הלילה שייך ללילה שאחרי התאריך,
        // ובקיץ הוא יכול להיות כבר אחרי 00:00 של היום האזרחי הבא
        function switchMomentOf(times, civilDate) {
            const match = /^(\d{1,2}):(\d{2})/.exec((times && times[DAY_SWITCH_FIELD[daySwitchMode]]) || '');
            if (!match) return null;
            const hour = +match[1];
            const nextDay = daySwitchMode === 'chatzot' && hour < 12 ? 1 : 0;
            const zone = _switchTimes && _switchTimes.zone;
            if (zone) {
                try {
                    return zonedMoment(civilDate.getFullYear(), civilDate.getMonth(), civilDate.getDate() + nextDay, hour, +match[2], zone);
                } catch (e) { /* אזור לא מוכר — נופלים לשעון המחשב */ }
            }
            return new Date(civilDate.getFullYear(), civilDate.getMonth(), civilDate.getDate() + nextDay, hour, +match[2]);
        }

        // הלוח של אוצריא נותן שעות לפי אזור הזמן של העיר שנבחרה, לא של המחשב.
        // ממירים שעה בעיר לרגע מדויק
        function zoneOffsetMs(date, zone) {
            const p = Object.fromEntries(hebrewFormatter({
                timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
                hour: 'numeric', minute: 'numeric', second: 'numeric'
            }, 'en-US').formatToParts(date).map(part => [part.type, part.value]));
            return Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(date.getTime() / 1000) * 1000;
        }

        function zonedMoment(year, month, day, hour, minute, zone) {
            const wall = Date.UTC(year, month, day, hour, minute);
            let t = wall;
            for (let i = 0; i < 2; i++) t = wall - zoneOffsetMs(new Date(t), zone);
            return new Date(t);
        }

        // אזור הזמן של העיר שנבחרה בלוח; null אם לא ידוע (ואז משתמשים בשעון המחשב)
        let _cityZones = null;
        async function getSelectedCityZone() {
            try {
                const city = await callWithRetry('settings.get', { key: 'key-selected-city' });
                if (!city || !city.success || !city.data) return null;
                if (!_cityZones) {
                    const list = await callWithRetry('calendar.getCities');
                    if (!list || !list.success || !Array.isArray(list.data)) return null;
                    _cityZones = new Map(list.data.map(c => [c.name, c.timezone]));
                }
                return _cityZones.get(city.data) || null;
            } catch (e) { return null; }
        }

        // [רגע ההחלפה של אתמול, רגע ההחלפה של היום]; ריק אם אין נתונים או 00:00
        function getSwitchMoments(now) {
            if (daySwitchMode === 'midnight' || !_switchTimes || _switchTimes.date !== now.toDateString()) return [];
            const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
            return [switchMomentOf(_switchTimes.yesterday, yesterday), switchMomentOf(_switchTimes.today, now)].filter(Boolean);
        }

        // "היום" של האפליקציה. אם אין זמן מהלוח — כמו 00:00
        function otzToday() {
            const now = new Date();
            const [fromYesterday, fromToday] = (() => {
                const moments = getSwitchMoments(now);
                return moments.length === 2 ? moments : [null, moments[0] || null];
            })();
            if (fromYesterday && now < fromYesterday) now.setDate(now.getDate() - 1);
            else if (fromToday && now >= fromToday) now.setDate(now.getDate() + 1);
            return now;
        }

        async function loadSwitchTimes() {
            if (!HAS_OTZARIA || daySwitchMode === 'midnight') return;
            const now = new Date();
            if (_switchTimes && _switchTimes.date === now.toDateString()) return;
            const iso = d => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
            try {
                const zone = await getSelectedCityZone();
                const [today, yesterday] = await Promise.all([
                    callWithRetry('calendar.getDailyTimes', { date: iso(now) }),
                    callWithRetry('calendar.getDailyTimes', { date: iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)) })
                ]);
                if (today && today.success && today.data) {
                    _switchTimes = { date: now.toDateString(), zone, today: today.data, yesterday: (yesterday && yesterday.success && yesterday.data) || null };
                }
            } catch (e) { console.warn('daily times:', e); }
        }
        async function initDaySwitch() {
            const saved = await storageGet(DAY_SWITCH_KEY);
            if (DAY_SWITCH_OPTIONS.some(([mode]) => mode === saved)) daySwitchMode = saved;
            await loadSwitchTimes();
            mainScreenDatePointer = otzToday();
            _knownToday = mainScreenDatePointer.toDateString();
        }

        async function chooseDaySwitch(mode) {
            const wasOnToday = mainScreenDatePointer.toDateString() === otzToday().toDateString();
            daySwitchMode = mode;
            await storageSaveAsync(DAY_SWITCH_KEY, mode);
            await loadSwitchTimes();
            _knownToday = otzToday().toDateString();
            if (wasOnToday) mainScreenDatePointer = otzToday();
            detectCurrentHebrewDay();
            renderHabits();
            scheduleDayChangeTimer();
            document.getElementById('daySwitchModal')?.remove();
        }

        function openDaySwitchModal() {
            document.getElementById('daySwitchModal')?.remove();
            const modal = document.createElement('div');
            modal.id = 'daySwitchModal';
            modal.className = 'modal-overlay';
            modal.style.display = 'flex';
            const buttons = DAY_SWITCH_OPTIONS.map(([mode, label]) =>
                `<div class="type-radio-btn${mode === daySwitchMode ? ' active' : ''}" style="padding:10px" onclick="chooseDaySwitch('${mode}')">${label}</div>`).join('');
            modal.innerHTML = `<div class="modal-card" style="max-width:320px; text-align:center">
                <h3>מתי מתחלף היום?</h3>
                <div style="display:flex; flex-direction:column; gap:8px; margin:12px 0">${buttons}</div>
                <button class="btn-back" onclick="document.getElementById('daySwitchModal').remove()">סגור</button>
            </div>`;
            document.body.appendChild(modal);
        }
