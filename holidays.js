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

            if (Object.keys(picked).length) {
                habit.autoExcuse = picked;
                habit.autoExcuseFrom = habit.autoExcuseFrom || isoLocalDate(new Date());
            } else {
                delete habit.autoExcuse;
                delete habit.autoExcuseFrom;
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
                const res = await Otzaria.call('calendar.getJewishDate', { date: iso });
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

        async function fillHolidayExcuses() {
            // ממלאים מראש עד סוף החודש העברי הנוכחי, כמו ימים שאינם ימי עבודה
            const now = new Date();
            const monthStart = getFirstHebrewDayDate(now);
            const lastIso = isoLocalDate(addDays(monthStart, calculateDaysInBrowsingMonth(now) - 1));
            let changed = false;
            for (const habit of habits) {
                if (!habit.autoExcuse || !habit.autoExcuseFrom) continue;
                const [y, m, d] = habit.autoExcuseFrom.split('-').map(Number);
                for (let date = new Date(y, m - 1, d, 12); isoLocalDate(date) <= lastIso; date = addDays(date, 1)) {
                    const iso = isoLocalDate(date);
                    if (habit.autoExcused?.[iso]) continue; // כבר סומן פעם — לא דורסים שינוי ידני
                    const info = await getJewishDayInfo(date);
                    if (!AUTO_EXCUSE_KINDS.some(k => habit.autoExcuse?.[k] && info[k])) continue;
                    const month = getMonthHistory(habit, getHebrewDateComponents(date).key);
                    const i = hebrewDayIndex(date);
                    if (month[i] !== '' && month[i] !== undefined) continue;
                    month[i] = 'Z';
                    (habit.autoExcused = habit.autoExcused || {})[iso] = 1;
                    invalidateStatsCache(habit.id);
                    changed = true;
                }
            }
            if (changed) saveToStorage(); // saveToStorage מרענן גם את המסך
        }

        function applyHolidayExcuses() {
            if (!HAS_OTZARIA) return;
            _holidayQueue = _holidayQueue.then(fillHolidayExcuses).catch(e => console.warn('holiday excuses:', e));
            return _holidayQueue;
        }
