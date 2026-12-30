        // ---- דוח להדפסה / PDF (החודש או השנה הנצפים) ----
        let _reportExtraMonths = [];

        function escapeReportText(text) {
            return String(text ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
        }

        // כל ימי א' של החודשים בשנה העברית שבה נמצא התאריך
        function getHebrewYearMonthStarts(date) {
            const yearOf = d => getHebrewDateComponents(d).year;
            const year = yearOf(date);
            let start = getFirstHebrewDayDate(date);
            while (yearOf(addDays(start, -1)) === year) start = getFirstHebrewDayDate(addDays(start, -1));
            const starts = [];
            while (yearOf(start) === year) {
                starts.push(start);
                start = getFirstHebrewDayDate(addDays(start, 31));
            }
            return starts;
        }

        function buildReportMonth(habit, start) {
            const comps = getHebrewDateComponents(start);
            const history = peekMonthHistory(habit, comps.key);
            const firstDow = start.getDay();
            let done = 0, force = 0, miss = 0;
            let cells = '<span></span>'.repeat(firstDow);
            for (let i = 0; i < calculateDaysInBrowsingMonth(start); i++) {
                const status = history[i];
                const target = getTargetForDay(habit, (firstDow + i) % 7);
                let cls = '', mark = '';
                if (status === 'Z') { force++; cls = 'z'; mark = 'אונס'; }
                else if (status === 'N') { miss++; cls = 'n'; mark = '✗'; }
                else if (typeof status === 'number') {
                    if (status >= target) { done++; cls = 'v'; mark = '✓'; }
                    else { miss++; cls = 'p'; mark = `${status}/${target}`; }
                }
                cells += `<span class="day ${cls}"><b>${hebrewDays[i]}</b><i>${mark}</i></span>`;
            }
            const stats = calculateStatsForMonth(habit, comps.key);
            const header = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'].map(d => `<span class="head">${d}</span>`).join('');
            const html = `<div class="report-month">
                <div class="report-title">${comps.month} ${comps.year}</div>
                <div>ציון: <b>${stats.text}</b> · הצלחות: ${done} · אונסים: ${force} · פספוסים: ${miss}</div>
                <div class="report-grid">${header}${cells}</div>
            </div>`;
            return { html, stats };
        }

        // סיכומים יומיים לדוח: רק חודשים שיש בהם סיכום
        function buildReportDailyNotes(starts, range) {
            const months = starts.map(start => {
                const comps = getHebrewDateComponents(start);
                const items = [];
                for (let i = 0; i < calculateDaysInBrowsingMonth(start); i++) {
                    const text = dailyNotes[`${comps.key}:${i}`];
                    if (!text) continue;
                    const date = addDays(start, i);
                    items.push(`<div class="report-day-note"><b>${escapeReportText(hebrewFullDateLabel(date))}</b><div>${escapeReportText(text)}</div></div>`);
                }
                if (!items.length) return '';
                return (range === 'year' ? `<div class="report-title">${escapeReportText(comps.month)} ${escapeReportText(String(comps.year))}</div>` : '') + items.join('');
            }).join('');
            return months ? `<section><h2>סיכומים יומיים</h2>${months}</section>` : '';
        }

        function buildReport(range, anchor) {
            const starts = range === 'year'
                ? getHebrewYearMonthStarts(anchor)
                : [getFirstHebrewDayDate(anchor)];
            const comps = getHebrewDateComponents(anchor);
            const title = range === 'year' ? `דוח שנתי — ${comps.year}` : `דוח חודשי — ${comps.month} ${comps.year}`;

            const sections = reportHabits().map(habit => {
                const months = starts.map(start => buildReportMonth(habit, start));
                const scored = months.filter(m => m.stats.text !== '-');
                const average = scored.length ? Math.round(scored.reduce((sum, m) => sum + m.stats.pct, 0) / scored.length) + '%' : '-';
                return `<section>
                    <h2>${escapeReportText(habit.title)}${range === 'year' ? ` — ממוצע שנתי: ${average}` : ''}</h2>
                    <div class="report-months ${range}">${months.map(m => m.html).join('')}</div>
                </section>`;
            }).join('');

            const dayNotesHtml = buildReportDailyNotes(starts, range);

            let report = document.getElementById('printReport');
            if (!report) {
                report = document.createElement('div');
                report.id = 'printReport';
                document.body.appendChild(report);
            }
            report.innerHTML = `<h1>${title}</h1>${sections}${dayNotesHtml}`;
            return title;
        }

        function closeReportModal() {
            document.getElementById('reportModal')?.remove();
        }

        function showReportModal(heading, buttons, columns = 1) {
            closeReportModal();
            const modal = document.createElement('div');
            modal.id = 'reportModal';
            modal.className = 'modal-overlay';
            modal.style.display = 'flex';
            modal.innerHTML = `<div class="modal-card" style="max-width:320px; text-align:center">
                <h3>${heading}</h3>
                <div style="display:grid; grid-template-columns:repeat(${columns}, 1fr); gap:8px; margin:10px 0">
                    ${buttons.map((b, i) => `<div class="type-radio-btn" data-i="${i}" style="padding:10px">${b.label}</div>`).join('')}
                </div>
                <button class="btn-back" onclick="closeReportModal()">סגור</button>
            </div>`;
            modal.querySelectorAll('[data-i]').forEach(el => { el.onclick = buttons[el.dataset.i].action; });
            document.body.appendChild(modal);
        }

        function openReportModal() {
            showReportModal('איזה דוח?', [
                { label: 'חודש', action: () => chooseReportHabits(chooseReportMonth) },
                { label: 'שנה', action: () => chooseReportHabits(chooseReportYear) }
            ]);
        }

        // ההרגלים שייכנסו לדוח. אם לא נבחר — כל ההרגלים שאינם בארכיון
        let _reportHabitIds = null;

        function reportHabits() {
            return habits.filter(h => _reportHabitIds ? _reportHabitIds.has(h.id) : !h.archived);
        }

        // שלב "בחר הרגלים": מוצגים כל ההרגלים, גם אלה שבארכיון
        function chooseReportHabits(next) {
            pickHabitsModal({
                initial: _reportHabitIds || new Set(habits.filter(h => !h.archived).map(h => h.id)),
                onConfirm: selected => { _reportHabitIds = new Set(selected); next(); }
            });
        }

        // חלון בחירת הרגלים כללי: הפעילים קודם, ואחריהם "בארכיון"
        function pickHabitsModal({ initial, onConfirm, title = 'בחר הרגלים', confirmLabel = 'המשך', emptyText = 'אין הרגלים. בדוח יופיעו רק הסיכומים היומיים.', note = '' }) {
            const selected = new Set(initial);
            closeReportModal();
            const modal = document.createElement('div');
            modal.id = 'reportModal';
            modal.className = 'modal-overlay';
            modal.style.display = 'flex';

            const card = document.createElement('div');
            card.className = 'modal-card';
            card.style.cssText = 'max-width:340px; text-align:center';
            const heading = document.createElement('h3');
            heading.textContent = title;
            card.appendChild(heading);
            if (note) {
                const noteEl = document.createElement('div');
                noteEl.textContent = note;
                noteEl.style.cssText = 'font-size:var(--text-micro); color:var(--color-on-surface-variant); margin-top:4px';
                card.appendChild(noteEl);
            }

            const list = document.createElement('div');
            list.style.cssText = 'max-height:50vh; overflow-y:auto; text-align:right; display:flex; flex-direction:column; gap:6px; margin:10px 0';
            const boxes = []; // [{ habit, box }]
            if (!habits.length) {
                const empty = document.createElement('div');
                empty.textContent = emptyText;
                list.appendChild(empty);
            }
            const addRow = habit => {
                const row = document.createElement('label');
                row.style.cssText = 'display:flex; align-items:center; gap:8px; cursor:pointer';
                const box = document.createElement('input');
                box.type = 'checkbox';
                box.checked = selected.has(habit.id);
                box.onchange = () => { box.checked ? selected.add(habit.id) : selected.delete(habit.id); };
                boxes.push({ habit, box });
                const dot = document.createElement('span');
                dot.style.cssText = `width:10px; height:10px; border-radius:50%; background:${getThemeColor(habit.theme)}; flex-shrink:0`;
                const name = document.createElement('span');
                name.textContent = habit.title;
                row.append(box, dot, name);
                list.appendChild(row);
            };
            // קודם ההרגלים הפעילים, ואחריהם כותרת "בארכיון" וההרגלים שבארכיון
            habits.filter(h => !h.archived).forEach(addRow);
            const archived = habits.filter(h => h.archived);
            if (archived.length) {
                const title = document.createElement('div');
                title.textContent = 'בארכיון';
                title.style.cssText = 'font-weight:700; color:var(--color-on-surface-variant); margin-top:8px; padding-top:8px; border-top:1px solid var(--color-outline-variant)';
                list.appendChild(title);
                archived.forEach(addRow);
            }
            card.appendChild(list);

            const setAll = value => boxes.forEach(({ habit, box }) => { box.checked = value; value ? selected.add(habit.id) : selected.delete(habit.id); });
            const makeButton = (label, action) => {
                const button = document.createElement('div');
                button.className = 'type-radio-btn';
                button.style.padding = '10px';
                button.textContent = label;
                button.onclick = action;
                return button;
            };
            const tools = document.createElement('div');
            tools.style.cssText = 'display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:8px';
            tools.append(makeButton('בחר הכל', () => setAll(true)), makeButton('נקה הכל', () => setAll(false)));
            card.append(tools, makeButton(confirmLabel, () => onConfirm(new Set(selected))));

            const close = document.createElement('button');
            close.className = 'btn-back';
            close.textContent = 'סגור';
            close.onclick = closeReportModal;
            card.appendChild(close);
            modal.appendChild(card);
            document.body.appendChild(modal);
        }

        // כל החודשים של השנה הנוכחית (12, או 13 בשנה מעוברת)
        function chooseReportMonth() {
            const buttons = getHebrewYearMonthStarts(otzToday()).map(start => ({
                label: getHebrewDateComponents(start).month,
                action: () => prepareReport('month', start)
            }));
            showReportModal(`איזה חודש ב${getHebrewDateComponents(otzToday()).year}?`, buttons, 3);
        }

        function chooseReportYear() {
            const current = getHebrewYearMonthStarts(otzToday())[0];
            const previous = addDays(current, -1);
            showReportModal('איזו שנה?', [
                { label: `השנה הנוכחית (${getHebrewDateComponents(current).year})`, action: () => prepareReport('year', current) },
                { label: `שנה קודמת (${getHebrewDateComponents(previous).year})`, action: () => prepareReport('year', previous) }
            ]);
        }

        async function prepareReport(range, anchor) {
            showReportModal('מכין את הדוח...', []);
            // משלימים סימוני חגים גם בחודשים שעוד לא נפתחו
            const starts = range === 'year' ? getHebrewYearMonthStarts(anchor) : [anchor];
            _reportExtraMonths = starts.map(d => getHebrewDateComponents(d).key);
            await applyHolidayExcuses();
            _reportExtraMonths = [];
            const title = buildReport(range, anchor);
            // ההדפסה חייבת להתחיל מלחיצה של המשתמש, לכן מסך נוסף
            showReportModal('הדוח מוכן', [
                { label: 'שמור כ-PDF', action: () => outputReport('ui.exportPdf', title) },
                { label: 'הדפס', action: () => outputReport('ui.print', title) }
            ]);
        }

        async function outputReport(method, title) {
            closeReportModal();
            if (!HAS_OTZARIA) { window.print(); return; }
            const params = { pageSize: 'a4', marginMm: 10, printBackgrounds: true };
            if (method === 'ui.exportPdf') params.fileName = title;
            else params.jobName = title;
            const res = await Otzaria.call(method, params);
            if (!res || !res.success) alert('לא ניתן להפיק את הדוח');
        }
        // ---- סיום דוח להדפסה ----

        // ---- יוצר את ה-dropdown של תפריט הכרטיס ----
        function createCardMenuHTML(habitId) {
            return `
                <div id="cardMenu-${esc(habitId)}" class="card-menu-dropdown">
                    <div class="card-menu-item" onclick="editHabitFromHome('${esc(habitId)}', event); closeAllCardMenus();">ערוך הרגל</div>
                    <div class="card-menu-item" onclick="duplicateHabit('${esc(habitId)}', event); closeAllCardMenus();">שכפל הרגל</div>
                    <div class="card-menu-item" onclick="toggleHabitArchive('${esc(habitId)}', event); closeAllCardMenus();">העבר לארכיון</div>
                    <div class="card-menu-item danger" onclick="deleteHabit('${esc(habitId)}', event); closeAllCardMenus();">מחק הרגל</div>
                </div>`;
        }

        // ---- יוצר את חלק ה-header של כרטיס ----
        // שורה 1: ציון (ימין) | ידית (מרכז) | שלוש נקודות (שמאל)
        // שורה 2: שם ההרגל
        function createCardHeaderHTML(habit, mStats) {
            let weeklyScoreHTML = '';
            if (habit.type === 'weekly') {
                const firstDayDate = getFirstHebrewDayDate(mainScreenDatePointer);
                const totalDaysInMonth = calculateDaysInBrowsingMonth(mainScreenDatePointer);
                const weekText = calculateWeeklyPctForCurrentWeek(
                    habit,
                    actualCurrentMonthKey,
                    currentHebrewDayIndex,
                    firstDayDate.getDay(),
                    firstDayDate,
                    totalDaysInMonth
                );
                const weekPct = parseInt(weekText, 10);
                weeklyScoreHTML = `שבועי: <span style="color: ${getScoreColor(weekPct, habit, weekText)}; padding: 1px 6px; border-radius: var(--radius); font-weight: 700">${esc(weekText)}</span> | `;
            }
            return `
                <div class="habit-header">
                    <div style="display:flex; align-items:center; justify-content:space-between; width:100%;">
                        <button class="btn-card-menu" onclick="toggleCardMenu('${esc(habit.id)}', event)" style="position:static; margin:0;">⋮</button>
                        <span class="btn-drag-handle" title="גרור לסידור מחדש" style="flex:1; text-align:center; margin-left:80px">⠿⠿</span>
                        <span class="habit-stats-summary" style="margin-right:8px">${weeklyScoreHTML}חודשי: <span style="color: ${getScoreColor(mStats.pct, habit, mStats.text)}; padding: 1px 6px; border-radius: var(--radius); font-weight: 700">${esc(mStats.text)}</span></span>
                    </div>
                    <div style="width:100%; margin-top:4px">
                        <span class="habit-title" data-habit-title style="display:block; width:100%;"></span>
                    </div>
                </div>`;
        }

        // ---- טיוטת הערה: מה שהוקלד ולא נשמר נשאר גם אחרי רענון הכרטיס ואחרי סגירת הלשונית ----
        function noteDraftKey() {
            return `${actualCurrentMonthKey}:${currentLetterDayOnly}`;
        }

        function noteTextForCard(habit, savedNote) {
            if (habit.noteDraft && habit.noteDraft.day === noteDraftKey()) return habit.noteDraft.text;
            return savedNote ? savedNote.text : '';
        }

        // ---- יוצר את אזור ההערות של כרטיס ----
        function createCardNotesHTML(habitId) {
            return `
                <div class="card-notes-container" onclick="event.stopPropagation();">
                    <textarea id="noteText-${esc(habitId)}" class="card-notes-textarea" placeholder="רשום הערה ליום זה..." oninput="onCardNoteInput('${esc(habitId)}', this.value)"></textarea>
                </div>
                <div class="card-note-foot" onclick="event.stopPropagation();">
                    <span class="note-save-status" aria-live="polite"></span>
                    <button class="btn-edit-habit-trigger" onclick="clearCardNote('${esc(habitId)}', event)">נקה את המלל</button>
                </div>`;
        }

        // ---- יוצר כרטיס בסיסי (div) עם מאפיינים משותפים ----
        function createBaseCard(habit) {
            const card = document.createElement('div');
            card.className = 'habit-card';
            card.style.borderRight = `5px solid ${getThemeColor(habit.theme)}`;
            card.dataset.habitId = habit.id;
            setupCardDragAndDrop(card, habit.id);
            card.onclick = () => openMonthView(habit.id);
            return card;
        }

        // ---- כרטיס להרגל שבועי (weekly) ----
        function createWeeklyHabitCard(habit, todayStatus, mStats, currentDayTextVal) {
            const firstDayDate = getFirstHebrewDayDate(mainScreenDatePointer);
            const firstDayGregorian = firstDayDate;
            const totalDaysInMonth = calculateDaysInBrowsingMonth(mainScreenDatePointer);
            const wTarget = (habit.weeklyDayTargets && habit.weeklyDayTargets[currentDayOfWeek]) || 1;

            const doneSoFar = typeof todayStatus === 'number' ? todayStatus : 0;
            const isWActive = doneSoFar >= wTarget;
            let wText, wStyle;
            if (isWActive) {
                wText = "הצלחה";
                wStyle = getStatusProgressStyle(100);
            } else if (doneSoFar > 0) {
                wText = `${wTarget - doneSoFar}`;
                wStyle = getStatusProgressStyle(Math.round((doneSoFar / wTarget) * 100));
            } else {
                wText = wTarget === 1 ? "הצלחה" : `${wTarget}`;
                wStyle = "";
            }

            const isZActive = (todayStatus === 'Z');
            const isNActive = (todayStatus === 'N');
            const isTodayActive = habit.workdays && habit.workdays[currentDayOfWeek];

            const buttonsHTML = isTodayActive
                ? `<div class="action-toggle btn-a ${isZActive ? 'active' : ''}" onclick="setStatus('${esc(habit.id)}', 'Z', event)">
                        <span>אונס</span>
                    </div>
                    <div class="action-toggle btn-w-skip ${isNActive ? 'active' : ''}" onclick="setStatus('${esc(habit.id)}', 'N', event)">
                        <span>פספוס</span>
                    </div>
                    <div class="action-toggle btn-w-done ${isWActive ? 'active' : ''}" style="${wStyle}" onclick="setStatus('${esc(habit.id)}', 'W', event)">
                        <span>${esc(wText)}</span>
                    </div>`
                : `<div class="action-toggle btn-a ${isZActive ? 'active' : ''}" onclick="setStatus('${esc(habit.id)}', 'Z', event)">
                        <span>אונס</span>
                    </div>
                    <div class="action-toggle btn-w-done ${isWActive ? 'active' : ''}" style="${wStyle}" onclick="setStatus('${esc(habit.id)}', 'W', event)">
                        <span>${esc(wText)}</span>
                    </div>`;

            const card = createBaseCard(habit);
            card.innerHTML =
                createCardMenuHTML(habit.id) +
                createCardHeaderHTML(habit, mStats) +
                `<div class="controls-row">
                    <div class="status-buttons-group">
                        ${buttonsHTML}
                    </div>
                </div>` +
                (habit.bookLink
                    ? `<div style="margin-top:8px; text-align:center"><button class="btn-jump-today" onclick="openHabitBook('${esc(habit.id)}', event)">פתח את הספר</button></div>`
                    : '') +
                createCardNotesHTML(habit.id);

            card.querySelector('[data-habit-title]').textContent = habit.title;
            const taWeekly = card.querySelector(`#noteText-${CSS.escape(habit.id)}`);
            taWeekly.value = currentDayTextVal;
            initAutoResize(taWeekly);
            return { card, wTarget, todayStatus };
        }



        // ---- עדכון כרטיס בודד במקום (ללא renderHabits מלא) ----
        function updateCardInPlace(habitId) {
            const card = document.querySelector(`[data-habit-id="${CSS.escape(habitId)}"]`);
            if (!card) { renderHabits(); return; }

            const habit = habits.find(h => h.id === habitId);
            if (!habit) { renderHabits(); return; }

            const currentMonthHistory = peekMonthHistory(habit, actualCurrentMonthKey);
            const todayStatus = currentMonthHistory[currentHebrewDayIndex];
            const target = getTargetForDay(habit, currentDayOfWeek);
            const mStats = calculateStatsForMonth(habit, actualCurrentMonthKey);

            // עדכון ציון חודשי (ושבועי אם רלוונטי)
            const summaryEl = card.querySelector('.habit-stats-summary');
            if (summaryEl) {
                let weeklyScoreHTML = '';
                if (habit.type === 'weekly') {
                    const firstDayDate = getFirstHebrewDayDate(mainScreenDatePointer);
                    const totalDaysInMonth = calculateDaysInBrowsingMonth(mainScreenDatePointer);
                    const weekText = calculateWeeklyPctForCurrentWeek(
                        habit,
                        actualCurrentMonthKey,
                        currentHebrewDayIndex,
                        firstDayDate.getDay(),
                        firstDayDate,
                        totalDaysInMonth
                    );
                    const weekPct = parseInt(weekText, 10);
                    weeklyScoreHTML = `שבועי: <span style="color: ${getScoreColor(weekPct, habit, weekText)}; padding: 1px 6px; border-radius: var(--radius); font-weight: 700">${esc(weekText)}</span> | `;
                }
                summaryEl.innerHTML = `${weeklyScoreHTML}חודשי: <span style="color: ${getScoreColor(mStats.pct, habit, mStats.text)}; padding: 1px 6px; border-radius: var(--radius); font-weight: 700">${esc(mStats.text)}</span>`;
            }

            if (habit.type === 'weekly') {
                const wTarget = (habit.weeklyDayTargets && habit.weeklyDayTargets[currentDayOfWeek]) || 1;
                const isZActive2 = (todayStatus === 'Z');
                const isNActive = (todayStatus === 'N');

                const doneSoFar2 = typeof todayStatus === 'number' ? todayStatus : 0;
                const isWActive = doneSoFar2 >= wTarget;
                let wText, wStyle;
                if (isWActive) {
                    wText = 'בוצע'; wStyle = getStatusProgressStyle(100);
                } else if (doneSoFar2 > 0) {
                    wText = `${wTarget - doneSoFar2}`; wStyle = getStatusProgressStyle(Math.round((doneSoFar2 / wTarget) * 100));
                } else {
                    wText = wTarget === 1 ? 'בוצע' : `${wTarget}`; wStyle = '';
                }
                const btnSkipZ = card.querySelector('.btn-a');
                const btnSkipN = card.querySelector('.btn-w-skip');
                const btnDone = card.querySelector('.btn-w-done');
                if (btnSkipZ) { btnSkipZ.classList.toggle('active', isZActive2); }
                if (btnSkipN) { btnSkipN.classList.toggle('active', isNActive); }
                if (btnDone) { btnDone.classList.toggle('active', isWActive); btnDone.style.cssText = wStyle; btnDone.querySelector('span').textContent = wText; }

            } else {
                let vText = 'בוצע';
                let vStyle = '';
                let isVActive = false;
                if (typeof todayStatus === 'number') {
                    const rem = target - todayStatus;
                    vText = rem > 0 ? `${rem}` : 'בוצע';
                    vStyle = getStatusProgressStyle(Math.round((todayStatus / target) * 100));
                    isVActive = (todayStatus >= target);
                } else if (todayStatus === 'V') { vText = 'בוצע'; vStyle = getStatusProgressStyle(100); isVActive = true; }
                else { vText = target === 1 ? 'בוצע' : `${target}`; }
                const btnA = card.querySelector('.btn-a');
                const btnX = card.querySelector('.btn-x');
                const btnV = card.querySelector('.btn-v');
                if (btnA) btnA.classList.toggle('active', todayStatus === 'N');
                if (btnX) btnX.classList.toggle('active', todayStatus === 'X');
                if (btnV) { btnV.classList.toggle('active', isVActive); btnV.style.cssText = vStyle; btnV.querySelector('span').textContent = vText; }
            }

            // עדכון textarea
            if (!habit.notesLog) habit.notesLog = [];
            const dayNoteObj = habit.notesLog.find(n => n.dateStr === currentLetterDayOnly && n.monthKey === actualCurrentMonthKey);
            const textarea = card.querySelector(`#noteText-${CSS.escape(habitId)}`);
            if (textarea) textarea.value = noteTextForCard(habit, dayNoteObj);

            updateStatsOnly();
        }

        // ציון שבועי ושנתי כולל לדף הבית (ממוצע של כל ההרגלים הפעילים)
        function updateWeekAndYearScoreCards(activeHabitsList) {
            const weekEl = document.getElementById('statWeekSuccess');
            const yearEl = document.getElementById('statYearSuccess');
            if (!weekEl || !yearEl) return;

            const sunday = getSundayOfWeek(mainScreenDatePointer);
            let weekSum = 0, weekCount = 0;
            activeHabitsList.forEach(habit => {
                const w = calcWeekScore(habit, sunday);
                if (w && w.pct !== null && w.pct !== undefined) { weekSum += w.pct; weekCount++; }
            });
            weekEl.innerText = weekCount > 0 ? `${Math.round(weekSum / weekCount)}%` : '-';

            const monthKeys = getHebrewYearMonthStarts(mainScreenDatePointer).map(d => getHebrewDateComponents(d).key);
            let yearSum = 0, yearCount = 0;
            monthKeys.forEach(key => {
                let mSum = 0, mCount = 0;
                activeHabitsList.forEach(habit => {
                    const m = calculateStatsForMonth(habit, key);
                    if (m.text !== '-') { mSum += m.pct; mCount++; }
                });
                if (mCount > 0) { yearSum += mSum / mCount; yearCount++; }
            });
            yearEl.innerText = yearCount > 0 ? `${Math.round(yearSum / yearCount)}%` : '-';
        }

        // ---- עדכון סטטיסטיקות כלליות בלבד ----
        function updateStatsOnly() {
            const activeHabitsList = habits.filter(h => !h.archived);
            let sumMonthAverages = 0, countMonthAverages = 0, todayV = 0, todayActive = 0;

            activeHabitsList.forEach(habit => {
                const mStats = calculateStatsForMonth(habit, actualCurrentMonthKey);
                if (mStats.text !== '-') { sumMonthAverages += mStats.pct; countMonthAverages++; }

                const currentMonthHistory = peekMonthHistory(habit, actualCurrentMonthKey);
                const todayStatus = currentMonthHistory[currentHebrewDayIndex];
                const target = getTargetForDay(habit, currentDayOfWeek);

                const wTarget = (habit.weeklyDayTargets && habit.weeklyDayTargets[currentDayOfWeek]) || 1;
                if (typeof todayStatus === 'number') { todayV += Math.min(todayStatus / wTarget, 1); todayActive += 1; }
                else if (todayStatus === 'N') { todayActive += 1; }
            });

            updateWeekAndYearScoreCards(activeHabitsList);
            document.getElementById('statAvgSuccess').innerText = countMonthAverages > 0 ? `${Math.round(sumMonthAverages / countMonthAverages)}%` : '-';
            document.getElementById('statTodaySuccess').innerText = todayActive > 0 ? `${Math.round((todayV / todayActive) * 100)}%` : '-';
        }

        // הסיכום היומי הוא תמיד הכרטיס האחרון ברשת, בלי קשר למסננים, לחיפוש או לתצוגת הארכיון
        function renderHabits() {
            renderHabitsCore();
            const grid = document.getElementById('habitsGrid');
            if (grid && dailySummaryEl) grid.appendChild(dailySummaryEl);
            renderDailySummary();
        }

        function renderHabitsCore() {
            applyHolidayExcuses();
            const grid = document.getElementById('habitsGrid');
            grid.innerHTML = "";

            const searchInput = document.getElementById('habitSearchInput');
            const searchTerm = searchInput ? searchInput.value.trim().toLowerCase() : '';

            const activeHabitsList = habits.filter(h => !h.archived);
            const archivedHabitsList = habits.filter(h => h.archived);

            if (archiveViewOpen) renderArchiveSection(archivedHabitsList);
            renderBookmarkFilterBar();

            const dragHint = document.getElementById('dragHintMessage');
            if (dragHint) dragHint.style.display = (activeHabitsList.length > 1 && !searchTerm) ? 'block' : 'none';

            if (habits.length === 0) {
                grid.innerHTML = `<div class="empty-state-message">לא הוגדרו הרגלים, אנא לחץ על כפתור "הוסף הרגל" כדי להתחיל.</div>`;
                updateWeekAndYearScoreCards([]);
                document.getElementById('statAvgSuccess').innerText = "-";
                document.getElementById('statTodaySuccess').innerText = "-";
                return;
            }

            const bookmarkFilteredList = activeBookmarkFilter
                ? activeHabitsList.filter(h => h.theme === activeBookmarkFilter)
                : activeHabitsList;

            const unsignedFilteredList = showUnsignedOnly
                ? bookmarkFilteredList.filter(h => !isHabitSignedToday(h))
                : bookmarkFilteredList;

            const visibleHabitsList = searchTerm
                ? unsignedFilteredList.filter(h => h.title.toLowerCase().includes(searchTerm))
                : unsignedFilteredList;

            if (activeHabitsList.length === 0) {
                if (grid.children.length === 0) {
                    grid.innerHTML = `<div class="empty-state-message">אין הרגלים פעילים כרגע (יתכן שהם בארכיון).</div>`;
                }
                updateWeekAndYearScoreCards([]);
                document.getElementById('statAvgSuccess').innerText = "-";
                document.getElementById('statTodaySuccess').innerText = "-";
                return;
            }

            if (visibleHabitsList.length === 0) {
                let msg = '';
                if (showUnsignedOnly && activeBookmarkFilter) {
                    msg = 'כל ההרגלים בסימניה זו סומנו היום.';
                } else if (showUnsignedOnly) {
                    msg = 'כל ההרגלים סומנו היום.';
                } else if (searchTerm) {
                    msg = `לא נמצאו הרגלים התואמים לחיפוש "${searchInput.value}".`;
                } else if (activeBookmarkFilter) {
                    msg = 'אין הרגלים עם סימניה זו.';
                }
                if (msg) grid.innerHTML = `<div class="empty-state-message">${msg}</div>`;
            }

            let sumMonthAverages = 0;
            let countMonthAverages = 0;
            let todayV = 0;
            let todayActive = 0;

            activeHabitsList.forEach(habit => {
                const isVisibleInSearch = visibleHabitsList.includes(habit);
                const currentMonthHistory = peekMonthHistory(habit, actualCurrentMonthKey);
                const todayStatus = currentMonthHistory[currentHebrewDayIndex];
                const target = getTargetForDay(habit, currentDayOfWeek);
                const mStats = calculateStatsForMonth(habit, actualCurrentMonthKey);

                if (mStats.text !== "-") {
                    sumMonthAverages += mStats.pct;
                    countMonthAverages++;
                }

                if (!habit.notesLog) habit.notesLog = [];
                const dayNoteObj = habit.notesLog.find(n => n.dateStr === currentLetterDayOnly && n.monthKey === actualCurrentMonthKey);
                const currentDayTextVal = noteTextForCard(habit, dayNoteObj);

                let card;

                const { card: wCard, wTarget } = createWeeklyHabitCard(habit, todayStatus, mStats, currentDayTextVal);
                card = wCard;
                if (typeof todayStatus === 'number') { todayV += Math.min(todayStatus / wTarget, 1); todayActive += 1; }
                else if (todayStatus === 'N') { todayActive += 1; }

                if (isVisibleInSearch) { grid.appendChild(card); attachDragHandle(card, habit.id); }
            });

            updateWeekAndYearScoreCards(activeHabitsList);
            document.getElementById('statAvgSuccess').innerText = countMonthAverages > 0 ? `${Math.round(sumMonthAverages / countMonthAverages)}%` : "-";
            document.getElementById('statTodaySuccess').innerText = todayActive > 0 ? `${Math.round((todayV / todayActive) * 100)}%` : "-";
        }

        function renderFullMonthGrid() {
            applyHolidayExcuses();
            saveViewState();
            const grid = document.getElementById('fullMonthGrid');
            
            const habit = habits.find(h => h.id === selectedHabitIdForView);
            if(!habit) return;

            grid.innerHTML = "";

            const isComparable = true; // כל הסוגים תומכים בהשוואה
            const tabGraph = document.getElementById('tabGraph');
            const tabComparison = document.getElementById('tabComparison');
            if (tabGraph) tabGraph.style.display = 'block';
            if (tabComparison) tabComparison.style.display = 'block';

            if (currentMonthTab === 'graph') {
                renderMonthGraph();
            }
            if (currentMonthTab === 'comparison') {
                renderComparisonView();
            }
            if(!habit) return;

            const targetMonthComps = getHebrewDateComponents(browsingDatePointer);
            const totalDaysInMonth = calculateDaysInBrowsingMonth(browsingDatePointer);
            const firstDayDate = getFirstHebrewDayDate(browsingDatePointer);
            const startDayOfWeek = firstDayDate.getDay();


            const mStats = calculateStatsForMonth(habit, targetMonthComps.key);
            const totalAvgText = calculateTotalHabitAvg(habit);
            const totalAvgPct = parseInt(totalAvgText, 10);

            // ציון שבועי — מוצג רק להרגלים שבועיים
            const weeklyScoreCard = document.getElementById('weeklyScoreCard');
            const browsingWeekEl = document.getElementById('browsingWeekAvg');
            if (habit.type === 'weekly') {
                weeklyScoreCard.style.display = '';
                const firstDayDate = getFirstHebrewDayDate(browsingDatePointer);
                const totalDaysInMonth = calculateDaysInBrowsingMonth(browsingDatePointer);
                // תמיד מציג ציון לשבוע האמיתי (היום), לא לחודש הנצפה
                const currentFirstDayDate = getFirstHebrewDayDate(mainScreenDatePointer);
                const currentTotalDays = calculateDaysInBrowsingMonth(mainScreenDatePointer);
                const weekText = calculateWeeklyPctForCurrentWeek(
                    habit,
                    actualCurrentMonthKey,
                    currentHebrewDayIndex,
                    currentFirstDayDate.getDay(),
                    currentFirstDayDate,
                    currentTotalDays
                );
                const weekPct = parseInt(weekText, 10);
                browsingWeekEl.innerText = weekText;
                browsingWeekEl.style.color = getScoreColor(weekPct, habit, weekText);
                browsingWeekEl.style.background = '';
                browsingWeekEl.style.borderRadius = '';
                browsingWeekEl.style.padding = '';
            } else {
                weeklyScoreCard.style.display = 'none';
                browsingWeekEl.innerText = '-';
            }

            const browsingMonthEl = document.getElementById('browsingMonthAvg');
            browsingMonthEl.innerText = mStats.text;

            // ספירת הצלחות/אונסים/פספוסים לחודש
            const _history = (habit.history && habit.history[targetMonthComps.key]) || [];
            const _firstDow = getFirstHebrewDayDate(browsingDatePointer).getDay();
            const _totalDays = calculateDaysInBrowsingMonth(browsingDatePointer);
            let _countDone = 0, _countForce = 0, _countMiss = 0;
            for (let i = 0; i < _totalDays; i++) {
                const _s = _history[i];
                const _dow = (_firstDow + i) % 7;
                const _target = getTargetForDay(habit, _dow);
                if (_s === 'Z') _countForce++;
                else if (_s === 'N') _countMiss++;
                else if (typeof _s === 'number') {
                    if (_s >= _target) _countDone++;
                    else _countMiss++;
                }
            }
            const doneEl = document.getElementById('monthCountDone');
            const forceEl = document.getElementById('monthCountForce');
            const missEl = document.getElementById('monthCountMiss');
            if (doneEl) doneEl.innerText = _countDone;
            if (forceEl) forceEl.innerText = _countForce;
            if (missEl) missEl.innerText = _countMiss;
            browsingMonthEl.style.color = getScoreColor(mStats.pct, habit, mStats.text);
            browsingMonthEl.style.background = '';
            browsingMonthEl.style.borderRadius = '';
            browsingMonthEl.style.padding = '';

            const totalAvgEl = document.getElementById('habitTotalAvg');
            totalAvgEl.innerText = totalAvgText;
            totalAvgEl.style.color = getScoreColor(totalAvgPct, habit, totalAvgText);
            totalAvgEl.style.background = '';
            totalAvgEl.style.borderRadius = '';
            totalAvgEl.style.padding = '';

            const monthHistory = peekMonthHistory(habit, targetMonthComps.key);

            for (let i = 0; i < startDayOfWeek; i++) {
                const emptyCell = document.createElement('div');
                emptyCell.className = 'calendar-empty-cell';
                grid.appendChild(emptyCell);
            }

            for (let i = 0; i < totalDaysInMonth; i++) {
                const cell = document.createElement('div');
                cell.className = 'full-day-cell';
                
                const isToday = (targetMonthComps.key === actualCurrentMonthKey && i === currentHebrewDayIndex);
                if (isToday) cell.classList.add('today-target');

                let letterDay = hebrewDays[i];
                const status = monthHistory[i];
                let cellStyle = "";
                let statusLabel = "-";
                
                const cellDayOfWeek = (startDayOfWeek + i) % 7;
                const target = getTargetForDay(habit, cellDayOfWeek);

                const wTarget = (habit.weeklyDayTargets && habit.weeklyDayTargets[cellDayOfWeek]) || 1;
                if (typeof status === 'number') {
                    if (status >= wTarget) {
                        cell.classList.add('m-status-V');
                        statusLabel = "הצלחה";
                    } else {
                        const pct = Math.round((status / wTarget) * 100);
                        cellStyle = getStatusProgressStyle(pct);
                        statusLabel = `${status}/${wTarget}`;
                    }
                } else if (status === 'N') {
                    cell.classList.add('m-status-X');
                    statusLabel = "פספוס";
                } else if (status === 'Z') {
                    cell.classList.add('m-status-א');
                    statusLabel = "אונס";
                }

                cell.setAttribute('style', cellStyle);
                cell.innerHTML = `
                    <span class="cell-day-label">${letterDay}</span>
                    <span class="cell-status-text">${statusLabel}</span>
                `;
                
                cell.onclick = () => toggleDayInFullView(i);
                grid.appendChild(cell);
            }
        }

        function renderMonthNotesList() {
            const listContainer = document.getElementById('notesList');
            listContainer.innerHTML = "";

            const habit = habits.find(h => h.id === selectedHabitIdForView);
            if(!habit) return;

            if (!habit.notesLog) {
                habit.notesLog = [];
            }

            const targetMonthComps = getHebrewDateComponents(browsingDatePointer);
            const filteredNotes = habit.notesLog.filter(n => n.monthKey === targetMonthComps.key && n.text !== "");

            if(filteredNotes.length === 0) {
                listContainer.innerHTML = `<div style="color:${getMutedTextColor()}; font-size:0.8125rem; text-align:center; margin-top:20px">אין הערות מתועדות לחודש זה.</div>`;
                return;
            }

            filteredNotes.sort((a, b) => {
                const cleanDayA = a.dateStr.replace(/['"]/g, '');
                const cleanDayB = b.dateStr.replace(/['"]/g, '');
                return hebrewDays.indexOf(cleanDayA) - hebrewDays.indexOf(cleanDayB);
            });

            filteredNotes.forEach(note => {
                const item = document.createElement('div');
                item.className = 'logged-note-item';

                const svgEdit = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>`;
                const svgSave = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
                const svgDel  = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>`;

                const svgCancel = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`;

                item.innerHTML = `
                    <div class="note-item-header" style="position: sticky; top: 0; background: var(--card-color, var(--surface-card)); z-index: 1; padding-bottom: 4px">
                        <span class="logged-note-date" data-note-date></span>
                        <div class="note-actions-wrapper">
                            <button id="btnEditNote-${esc(note.id)}" class="btn-edit-note ${note.isEditing ? 'save-active' : ''}" title="${note.isEditing ? 'שמור' : 'ערוך הערה'}" onclick="toggleEditNote('${esc(note.id)}')">
                                ${note.isEditing ? svgSave : svgEdit}
                            </button>
                            ${note.isEditing ? `<button class="btn-cancel-edit-note" title="בטל עריכה" onclick="cancelEditNote('${esc(note.id)}')">${svgCancel}</button>` : ''}
                            <button class="btn-delete-note" title="מחק הערה" onclick="deleteNote('${esc(note.id)}')">
                                ${svgDel}
                            </button>
                        </div>
                    </div>
                    <div id="noteTextContainer-${esc(note.id)}" style="width: 100%;"></div>
                `;

                // הכנסה בטוחה של תוכן
                item.querySelector('[data-note-date]').textContent = `[${note.dateStr}]`;

                const contentContainer = item.querySelector(`#noteTextContainer-${CSS.escape(note.id)}`);
                if (note.isEditing) {
                    const ta = document.createElement('textarea');
                    ta.id = `editInput-${note.id}`;
                    ta.className = 'note-edit-textarea';
                    ta.value = note.text;
                    contentContainer.appendChild(ta);
                } else {
                    const contentDiv = document.createElement('div');
                    contentDiv.className = 'note-content-area';
                    contentDiv.textContent = note.text;
                    contentContainer.appendChild(contentDiv);
                }

                listContainer.appendChild(item);
                if (note.isEditing) {
                    const textarea = document.getElementById(`editInput-${note.id}`);
                    if (textarea) {
                        textarea.focus();
                        textarea.setSelectionRange(textarea.value.length, textarea.value.length);
                    }
                }
            });
        }

        // צבעי מצב "בוצע" נגזרים מצבעי הערכה (ראה --habit-done-* ב-CSS), ולכן עובדים בכל ערכה
        function getStatusProgressStyle(pct) {
            return `background: linear-gradient(to top, var(--habit-done-bg) ${pct}%, var(--surface-panel) ${pct}%); border-color: var(--habit-done-border);`;
        }

        function getNeutralPanelStyle() {
            return 'background:var(--color-surface-container); border:1px solid var(--color-outline-variant);';
        }

        function getMutedTextColor() {
            return 'var(--color-on-surface-variant)';
        }


