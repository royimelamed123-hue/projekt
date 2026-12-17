        // ---- סימון טווח ימים כאונס (תאריך עברי), רק בימים ריקים ----
        const RANGE_MAX_DAYS = 400;

        // תחילת כל חודשי השנה העברית שלפני / אחרי שנה נתונה
        function hebrewYearStartsAround(date) {
            const current = getHebrewYearMonthStarts(date);
            const previous = getHebrewYearMonthStarts(addDays(current[0], -1));
            const next = getHebrewYearMonthStarts(addDays(current[current.length - 1], 31));
            const afterNext = getHebrewYearMonthStarts(addDays(next[next.length - 1], 31));
            return [previous, current, next, afterNext];
        }

        function yearLabel(monthStarts) {
            return String(getHebrewDateComponents(monthStarts[0]).year).replace(/"/g, '״');
        }

        // בורר תאריך עברי: יום / חודש / שנה
        function createHebrewDatePicker(initialDate, onChange) {
            const years = hebrewYearStartsAround(initialDate);
            const wrap = document.createElement('div');
            wrap.style.cssText = 'display:flex; gap:6px; justify-content:center';
            const fieldStyle = 'padding:6px 8px; border:1px solid var(--color-outline-variant); border-radius:var(--radius); background:var(--surface-card); color:var(--color-on-surface); font-size:var(--text-body-sm)';
            const make = label => {
                const select = document.createElement('select');
                select.style.cssText = fieldStyle;
                select.setAttribute('aria-label', label);
                select.onchange = () => { refresh(select); onChange(); };
                wrap.appendChild(select);
                return select;
            };
            const daySel = make('יום'), monthSel = make('חודש'), yearSel = make('שנה');

            const fill = (select, labels, selected) => {
                select.innerHTML = '';
                labels.forEach((text, i) => select.appendChild(new Option(text, String(i))));
                select.value = String(Math.max(0, Math.min(selected, labels.length - 1)));
            };
            const monthStarts = () => years[+yearSel.value];
            const monthStart = () => monthStarts()[+monthSel.value];
            const fillMonths = keep => fill(monthSel, monthStarts().map(s => getHebrewDateComponents(s).month), keep);
            const fillDays = keep => {
                const start = monthStart();
                fill(daySel, Array.from({ length: calculateDaysInBrowsingMonth(start) }, (_, i) => hebrewDayLabel(addDays(start, i))), keep);
            };
            function refresh(changed) {
                if (changed === yearSel) fillMonths(+monthSel.value);
                if (changed === yearSel || changed === monthSel) fillDays(+daySel.value);
            }

            // ערך התחלתי
            const initialKey = getHebrewDateComponents(initialDate).key;
            const yearIndex = Math.max(0, years.findIndex(y => y.some(s => getHebrewDateComponents(s).key === initialKey)));
            fill(yearSel, years.map(yearLabel), yearIndex);
            fillMonths(Math.max(0, years[yearIndex].findIndex(s => getHebrewDateComponents(s).key === initialKey)));
            fillDays(hebrewDayIndex(initialDate));

            return { element: wrap, getDate: () => atNoon(addDays(monthStart(), +daySel.value)) };
        }

        // מה יסומן: רק תאים ריקים. תאים שכבר מסומנים (בכל ערך) לא ייגעו
        function planRangeExcuse(selectedHabits, from, to) {
            const changes = [];
            let skipped = 0;
            for (const habit of selectedHabits) {
                for (let date = from; date <= to; date = atNoon(addDays(date, 1))) {
                    const key = getHebrewDateComponents(date).key;
                    const index = hebrewDayIndex(date);
                    const value = peekMonthHistory(habit, key)[index];
                    if (value === '' || value === undefined) changes.push({ habit, key, index });
                    else skipped++;
                }
            }
            return { changes, skipped };
        }

        function applyRangeExcuse(plan) {
            const done = [];
            for (const { habit, key, index } of plan.changes) {
                const month = getMonthHistory(habit, key);
                if (month[index] !== '' && month[index] !== undefined) continue;
                month[index] = 'Z';
                invalidateStatsCache(habit.id);
                done.push({ habitId: habit.id, monthKey: key, dayIndex: index });
            }
            if (done.length) {
                pushUndoAction({ type: 'rangeExcuse', changes: done });
                saveToStorage();
            }
            return done.length;
        }

        function openRangeExcuse() {
            pickHabitsModal({
                initial: new Set(habits.filter(h => !h.archived).map(h => h.id)),
                onConfirm: selected => showRangeDates(habits.filter(h => selected.has(h.id)))
            });
        }

        function showRangeDates(selectedHabits) {
            closeReportModal();
            const modal = document.createElement('div');
            modal.id = 'reportModal';
            modal.className = 'modal-overlay';
            modal.style.display = 'flex';
            const card = document.createElement('div');
            card.className = 'modal-card';
            card.style.cssText = 'max-width:340px; text-align:center';

            const heading = document.createElement('h3');
            heading.textContent = 'סימון טווח כאונס';
            const summary = document.createElement('div');
            summary.style.cssText = 'min-height:44px; margin:10px 0; font-weight:600';
            const confirm = document.createElement('div');
            confirm.className = 'type-radio-btn';
            confirm.style.padding = '10px';
            confirm.textContent = 'סמן כאונס';

            const today = atNoon(otzToday());
            let fromPicker, toPicker, plan = null;
            const update = () => {
                const from = fromPicker.getDate(), to = toPicker.getDate();
                plan = null;
                confirm.style.opacity = '0.5';
                if (to < from) { summary.textContent = 'תאריך הסיום לפני תאריך ההתחלה.'; return; }
                const days = Math.round((to - from) / 86400000) + 1;
                if (days > RANGE_MAX_DAYS) { summary.textContent = 'הטווח ארוך מדי. אפשר לסמן עד שנה בבת אחת.'; return; }
                if (!selectedHabits.length) { summary.textContent = 'לא נבחרו הרגלים.'; return; }
                const found = planRangeExcuse(selectedHabits, from, to);
                if (!found.changes.length) { summary.textContent = 'אין ימים ריקים לסימון בטווח הזה.'; return; }
                plan = found;
                const habitCount = new Set(found.changes.map(c => c.habit.id)).size;
                summary.textContent = `יסומנו ${found.changes.length} ימים ב-${habitCount} הרגלים.` +
                    (found.skipped ? ` ${found.skipped} ימים כבר מסומנים ולא ישתנו.` : '');
                confirm.style.opacity = '1';
            };
            fromPicker = createHebrewDatePicker(today, update);
            toPicker = createHebrewDatePicker(today, update);

            const label = text => { const el = document.createElement('div'); el.textContent = text; el.style.cssText = 'font-weight:700; margin-top:10px'; return el; };
            confirm.onclick = () => {
                if (!plan) return;
                const count = applyRangeExcuse(plan);
                showReportModal(count ? `סומנו ${count} ימים כאונס` : 'לא סומן דבר', [], 1);
                const note = document.createElement('div');
                note.textContent = count ? 'אפשר לבטל הכל בכפתור הביטול.' : '';
                note.style.margin = '6px 0 10px';
                document.querySelector('#reportModal h3')?.after(note);
            };

            const close = document.createElement('button');
            close.className = 'btn-back';
            close.textContent = 'סגור';
            close.onclick = closeReportModal;
            card.append(heading, label('מתאריך'), fromPicker.element, label('עד תאריך'), toPicker.element, summary, confirm, close);
            modal.appendChild(card);
            document.body.appendChild(modal);
            update();
        }
