        // ---- יומן: סיכום יומי לכל יום, וספר פתוח לדפדוף ----
        const DAILY_NOTES_KEY = 'otzarya_daily_notes';
        let dailyNotes = {};
        let _dailySavePending = false;
        let _dailySaveTimer = null;

        // מזהה יום עברי, באותה צורה שבה נשמרת היסטוריית ההרגלים: "חודש שנה:מספר יום"
        function dailyNoteKey(date) {
            return `${getHebrewDateComponents(date).key}:${hebrewDayIndex(date)}`;
        }

        function normalizeDailyNotes(raw) {
            const clean = {};
            if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
                for (const [key, value] of Object.entries(raw)) {
                    if (typeof value === 'string' && value.trim()) clean[key] = value;
                }
            }
            return clean;
        }

        async function loadDailyNotes() {
            dailyNotes = normalizeDailyNotes(await storageGet(DAILY_NOTES_KEY));
        }

        // שמירה אוטומטית: מחכים חצי שנייה אחרי ההקלדה האחרונה
        function flushDailyNotes() {
            if (_dailySaveTimer) clearTimeout(_dailySaveTimer);
            _dailySaveTimer = null;
            if (!_dailySavePending) return;
            _dailySavePending = false;
            return Promise.resolve(storageSaveAsync(DAILY_NOTES_KEY, dailyNotes)).then(ok => showDailySaveStatus(ok ? 'saved' : 'error'));
        }

        // חיווי קטן ליד הכותרת: טרם נשמר / נשמר / לא נשמר
        function showDailySaveStatus(state) {
            const texts = { typing: 'טרם נשמר…', saved: 'נשמר ✓', error: 'לא נשמר!' };
            new Set([...document.querySelectorAll('.daily-save-status'), ...dailySummaryEl.querySelectorAll('.daily-save-status')]).forEach(el => {
                el.textContent = state ? texts[state] : '';
                el.classList.toggle('error', state === 'error');
            });
        }

        function setDailyNote(key, text) {
            if (text.trim()) dailyNotes[key] = text;
            else delete dailyNotes[key];
            _dailySavePending = true;
            showDailySaveStatus('typing');
            if (_dailySaveTimer) clearTimeout(_dailySaveTimer);
            _dailySaveTimer = setTimeout(flushDailyNotes, 500);
        }

        if (HAS_OTZARIA) Otzaria.on('plugin.suspended', flushDailyNotes);

        // ---- תוויות תאריך ----
        function hebrewDayLabel(date) {
            const letters = hebrewDays[hebrewDayIndex(date)] || 'א';
            return letters.length === 1 ? `${letters}׳` : `${letters.slice(0, -1)}״${letters.slice(-1)}`;
        }

        function hebrewFullDateLabel(date) {
            const comps = getHebrewDateComponents(date);
            return `${hebrewDayLabel(date)} ב${comps.month} ${String(comps.year).replace(/"/g, '״')}`;
        }

        // ---- כרטיס הסיכום היומי בדף הבית ----
        // שומרים הפניה לכרטיס, כי ציור הרשת מוחק את תוכנה ואחר כך מחזיר אותו בסוף
        const dailySummaryEl = document.getElementById('dailySummaryCard');

        function renderDailySummary() {
            const box = dailySummaryEl.querySelector('#dailySummaryText');
            if (!box) return;
            const label = dailySummaryEl.querySelector('#dailySummaryDate');
            if (label) label.textContent = hebrewFullDateLabel(mainScreenDatePointer);
            if (!_dailySavePending) showDailySaveStatus('');
            // לא נוגעים בתיבה בזמן שמקלידים בה
            // הקופסה גדלה עם הטקסט, כמו הערה יומית בהרגל: רואים את כל הכתוב בלי לגלול
            if (!box._autoResizeReady) {
                box._autoResizeReady = true;
                initAutoResize(box);
                window.addEventListener('resize', () => autoResize(box));
            }
            if (document.activeElement !== box) box.value = dailyNotes[dailyNoteKey(mainScreenDatePointer)] || '';
            autoResize(box);
        }

        function onDailySummaryInput(value) {
            setDailyNote(dailyNoteKey(mainScreenDatePointer), value);
        }

        function clearDailySummary() {
            const box = dailySummaryEl.querySelector('#dailySummaryText');
            if (!box || !box.value.trim()) return;
            showConfirm('למחוק את כל הסיכום של היום הזה?', () => {
                box.value = '';
                onDailySummaryInput('');
                autoResize(box);
            });
        }

        // ---- מסך היומן ----
        let journalStart = null; // התאריך של הדף הימני
        let journalOpen = false;
        const journalNarrow = window.matchMedia ? window.matchMedia('(max-width: 720px)') : null;

        function journalPagesPerSpread() {
            return journalNarrow && journalNarrow.matches ? 1 : 2;
        }

        function atNoon(date) {
            return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
        }

        function buildJournalPage(date) {
            const key = dailyNoteKey(date);
            const page = document.createElement('div');
            page.className = 'journal-page';

            const head = document.createElement('div');
            head.className = 'journal-page-head';
            const bsd = document.createElement('span');
            bsd.className = 'journal-bsd';
            bsd.textContent = 'בס״ד';
            const dates = document.createElement('span');
            dates.className = 'journal-dates';
            dates.textContent = hebrewFullDateLabel(date);
            head.append(bsd, dates);

            const text = document.createElement('textarea');
            text.className = 'card-notes-textarea journal-text';
            text.placeholder = 'כתוב כאן...';
            text.value = dailyNotes[key] || '';
            text.addEventListener('input', () => { setDailyNote(key, text.value); resizeJournalTexts(); });

            const foot = document.createElement('div');
            foot.className = 'journal-page-foot';
            const clear = document.createElement('button');
            clear.className = 'btn-edit-habit-trigger';
            clear.textContent = 'נקה את המלל';
            clear.onclick = () => {
                if (!text.value.trim()) return;
                showConfirm('למחוק את כל הטקסט של היום הזה?', () => {
                    text.value = '';
                    setDailyNote(key, '');
                    resizeJournalTexts();
                });
            };
            foot.appendChild(clear);

            page.append(head, text, foot);
            return page;
        }

        // גובה כל עמודי היומן נקבע לפי הטקסט הארוך מביניהם (במקום גלילה פנימית)
        function resizeJournalTexts() {
            const texts = Array.from(document.querySelectorAll('#journalBook .journal-text'));
            if (!texts.length) return;
            texts.forEach(t => { t.style.height = 'auto'; });
            const height = Math.max(...texts.map(t => t.scrollHeight));
            texts.forEach(t => { t.style.height = height + 'px'; });
        }
        window.addEventListener('resize', resizeJournalTexts);

        function renderJournal(direction) {
            const book = document.getElementById('journalBook');
            if (!book) return;
            book.innerHTML = '';
            if (!_dailySavePending) showDailySaveStatus('');
            const pages = journalPagesPerSpread();
            for (let i = 0; i < pages; i++) book.appendChild(buildJournalPage(addDays(journalStart, i)));
            resizeJournalTexts();
            updateJournalTodayButton();
            book.classList.remove('flip-next', 'flip-prev');
            if (direction) {
                void book.offsetWidth; // מאתחל את האנימציה
                book.classList.add(direction > 0 ? 'flip-next' : 'flip-prev');
            }
        }

        // "חזרה להיום" מאפור כשהיום כבר מוצג באחד העמודים
        function updateJournalTodayButton() {
            const button = document.getElementById('btnJournalToday');
            if (!button || !journalStart) return;
            const today = atNoon(otzToday()).toDateString();
            const shown = Array.from({ length: journalPagesPerSpread() }, (_, i) => addDays(journalStart, i).toDateString());
            button.disabled = shown.includes(today);
        }

        function openJournal() {
            journalStart = atNoon(mainScreenDatePointer);
            journalOpen = true;
            renderJournal();
            document.getElementById('mainAppScreen').style.display = 'none';
            document.getElementById('journalScreen').style.display = 'block';
        }

        function closeJournal() {
            flushDailyNotes();
            journalOpen = false;
            document.getElementById('journalScreen').style.display = 'none';
            document.getElementById('mainAppScreen').style.display = 'block';
            renderHabits();
        }

        function flipJournal(direction) {
            journalStart = atNoon(addDays(journalStart, direction * journalPagesPerSpread()));
            renderJournal(direction);
        }

        function journalToToday() {
            journalStart = atNoon(otzToday());
            renderJournal();
        }

        if (journalNarrow && journalNarrow.addEventListener) {
            journalNarrow.addEventListener('change', () => { if (journalOpen) renderJournal(); });
        }
