        // ---- סימון אונס אוטומטי בחגים, לפי הלוח של אוצריא ----
        const AUTO_EXCUSE_KINDS = ['yomTov', 'erevYomTov', 'cholHamoed', 'taanit', 'special'];
        const _jewishDayCache = {};
        let _holidayQueue = Promise.resolve();

        function isoLocalDate(d) {
            const p = n => String(n).padStart(2, '0');
            return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
        }

        function loadAutoExcuseUI(habit) {
            AUTO_EXCUSE_KINDS.forEach(k => {
                const box = document.getElementById(`autoExcuse-${k}`);
                if (box) box.checked = !!habit?.autoExcuse?.[k];
            });
        }

        function readAutoExcuseUI() {
            const picked = {};
            AUTO_EXCUSE_KINDS.forEach(k => {
                if (document.getElementById(`autoExcuse-${k}`)?.checked) picked[k] = true;
            });
            return picked;
        }

        function setAutoExcuse(habit, picked, workdaysChanged) {
            const before = AUTO_EXCUSE_KINDS.map(k => !!habit.autoExcuse?.[k]).join();
            const after = AUTO_EXCUSE_KINDS.map(k => !!picked[k]).join();
            if (before === after && !workdaysChanged) return;

            // מבטלים רק סימונים שהתוסף עצמו שם — ואז הם מחושבים מחדש
            for (const iso in (habit.autoExcused || {})) {
                const [y, m, d] = iso.split('-').map(Number);
                const date = new Date(y, m - 1, d, 12);
                const month = habit.history?.[getHebrewDateComponents(date).key];
                const i = hebrewDayIndex(date);
                const isWorkday = !habit.workdays || habit.workdays[date.getDay()];
                if (month && month[i] === 'Z' && isWorkday) month[i] = '';
            }
            habit.autoExcused = {};
            _excusedMonths.delete(habit);

            if (Object.keys(picked).length) {
                habit.autoExcuse = picked;
            } else {
                delete habit.autoExcuse;
            }
        }

        function hebrewDayIndex(date) {
            return parseInt(new Intl.DateTimeFormat('he-IL-u-ca-hebrew', { day: 'numeric' }).format(date).replace(/[^\d]/g, ''), 10) - 1;
        }

        function classifyJewishDay(day) {
            const kinds = new Set((day.holidays || []).map(h => h.kind));
            // ניסן = 1, תשרי = 7. יום טוב (כולל יום טוב שני בחו"ל) אינו חול המועד
            const cholHamoed = !kinds.has('yomTov') &&
                ((day.month === 1 && day.day >= 16 && day.day <= 20) ||
                 (day.month === 7 && day.day >= 16 && day.day <= 21));
            return {
                yomTov: kinds.has('yomTov'),
                cholHamoed,
                taanit: kinds.has('taanit'),
                special: kinds.has('special') && !cholHamoed
            };
        }

        async function fetchJewishDay(iso) {
            if (!_jewishDayCache[iso]) {
                const res = await callWithRetry('calendar.getJewishDate', { date: iso });
                if (!res || !res.success || !res.data) throw new Error('calendar unavailable');
                _jewishDayCache[iso] = classifyJewishDay(res.data);
            }
            return _jewishDayCache[iso];
        }

        async function getJewishDayInfo(date) {
            const today = await fetchJewishDay(isoLocalDate(date));
            const tomorrow = await fetchJewishDay(isoLocalDate(addDays(date, 1)));
            // ערב חג = מחר יום טוב והיום עצמו לא; לא נספר גם כ"ימים מיוחדים"
            const erevYomTov = !today.yomTov && tomorrow.yomTov;
            return { ...today, erevYomTov, special: today.special && !erevYomTov };
        }

        // חודשים שכבר טופלו (לפי אובייקט ההרגל), כדי לא לחשב שוב בכל רענון מסך
        const _excusedMonths = new WeakMap();

        async function fillHolidayExcuses() {
            let changed = false;
            const viewed = [new Date(), browsingDatePointer, mainScreenDatePointer]
                .map(d => getHebrewDateComponents(d).key)
                .concat(_reportExtraMonths);
            for (const habit of habits) {
                if (!habit.autoExcuse) continue;
                let done = _excusedMonths.get(habit);
                if (!done) _excusedMonths.set(habit, done = new Set());
                for (const key of new Set([...Object.keys(habit.history || {}), ...viewed])) {
                    if (done.has(key)) continue;
                    const start = getGregorianStartForMonthKey(key);
                    if (getHebrewDateComponents(start).key !== key) continue;
                    const length = calculateDaysInBrowsingMonth(start);
                    for (let i = 0; i < length; i++) {
                        const date = addDays(start, i);
                        const iso = isoLocalDate(date);
                        if (habit.autoExcused?.[iso]) continue; // כבר סומן פעם — לא דורסים שינוי ידני
                        const info = await getJewishDayInfo(date);
                        if (!AUTO_EXCUSE_KINDS.some(k => habit.autoExcuse?.[k] && info[k])) continue;
                        const month = getMonthHistory(habit, key);
                        if (month[i] !== '' && month[i] !== undefined) continue;
                        month[i] = 'Z';
                        (habit.autoExcused = habit.autoExcused || {})[iso] = 1;
                        invalidateStatsCache(habit.id);
                        changed = true;
                    }
                    done.add(key);
                }
            }
            if (changed) saveToStorage(); // saveToStorage מרענן גם את המסך
        }

        function applyHolidayExcuses() {
            if (!HAS_OTZARIA) return;
            _holidayQueue = _holidayQueue.then(fillHolidayExcuses).catch(e => console.warn('holiday excuses:', e));
            return _holidayQueue;
        }
