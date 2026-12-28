        function getTargetForDay(habit, dayOfWeekIndex) {
            if (habit.weeklyDayTargets && habit.weeklyDayTargets[dayOfWeekIndex] !== undefined) {
                return habit.weeklyDayTargets[dayOfWeekIndex];
            }
            return 1;
        }

        let undoStack = [];
        let undoButtonTimer = null;

        // סוגי פעולות הניתנות לביטול:
        // { type: 'status', habitId, monthKey, dayIndex, previousValue } — שינוי סטטוס יום
        // { type: 'archive', habitId, previousArchived }               — ארכיון / הסרה מארכיון
        // { type: 'edit', habitId, previousHabit }                     — עריכת הרגל
        // { type: 'duplicate', newHabitId }                            — שכפול הרגל

        function pushUndoAction(action) {
            undoStack.push(action);
            if (undoStack.length > 30) undoStack.shift();
            updateUndoButtonVisibility();
        }

        function undoLastAction() {
            const action = undoStack.pop();
            if (!action) return;

            if (action.type === 'status') {
                const habit = habits.find(h => h.id === action.habitId);
                if (habit && habit.history && habit.history[action.monthKey]) {
                    habit.history[action.monthKey][action.dayIndex] = action.previousValue;
                    invalidateStatsCache(action.habitId);
                    saveToStorage();
                }
            } else if (action.type === 'rangeExcuse') {
                for (const change of action.changes) {
                    const habit = habits.find(h => h.id === change.habitId);
                    const month = habit && habit.history && habit.history[change.monthKey];
                    if (month && month[change.dayIndex] === 'Z') {
                        month[change.dayIndex] = '';
                        invalidateStatsCache(change.habitId);
                    }
                }
                saveToStorage();
            } else if (action.type === 'archive') {
                const habit = habits.find(h => h.id === action.habitId);
                if (habit) {
                    habit.archived = action.previousArchived;
                    saveToStorage();
                }
            } else if (action.type === 'edit') {
                const idx = habits.findIndex(h => h.id === action.habitId);
                if (idx !== -1) {
                    habits[idx] = JSON.parse(JSON.stringify(action.previousHabit));
                    invalidateStatsCache(action.habitId);
                    saveToStorage();
                }
            } else if (action.type === 'duplicate') {
            habits = habits.filter(h => h.id !== action.newHabitId);
            saveToStorage();
        } else if (action.type === 'note') {
            const habit = habits.find(h => h.id === action.habitId);
            if (habit) {
                habit.notesLog = JSON.parse(JSON.stringify(action.previousNotesLog));
                habit.lastTextareaVal = action.previousLastTextareaVal;
                saveToStorage();
            }
        }

            updateUndoButtonVisibility();
        }

        function updateUndoButtonVisibility() {
            const btn = document.getElementById('undoFloatingBtn');
            
            // ביטול טיימר קודם אם קיים
            if (undoButtonTimer) {
                clearTimeout(undoButtonTimer);
                undoButtonTimer = null;
            }
            
            if (btn) {
                if (undoStack.length > 0) {
                    btn.style.display = 'flex';
                    // הגדרת טיימר להסתרת הכפתור אחרי 5 שניות
                    undoButtonTimer = setTimeout(() => {
                        btn.style.display = 'none';
                        undoButtonTimer = null;
                    }, 5000);
                } else {
                    btn.style.display = 'none';
                }
            }
        }

        function setStatus(habitId, statusType, event) {
            if(event) event.stopPropagation(); 
            const habit = habits.find(h => h.id === habitId);
            const monthHistory = getMonthHistory(habit, actualCurrentMonthKey);
            const currentStatus = monthHistory[currentHebrewDayIndex];
            pushUndoAction({ type: 'status', habitId, monthKey: actualCurrentMonthKey, dayIndex: currentHebrewDayIndex, previousValue: currentStatus });
            
            const target = getTargetForDay(habit, currentDayOfWeek);

            if (habit.type === 'weekly') {
                if (statusType === 'W') {
                    const wTarget = (habit.weeklyDayTargets && habit.weeklyDayTargets[currentDayOfWeek]) || 1;
                    const cur = (typeof currentStatus === 'number') ? currentStatus : 0;
                    if (cur >= wTarget) {
                        // כבר הצלחה — לחיצה נוספת מאפסת
                        monthHistory[currentHebrewDayIndex] = "";
                    } else {
                        // מוסיף 1, שומר תמיד מספר
                        monthHistory[currentHebrewDayIndex] = cur + 1;
                    }
                } else if (statusType === 'Z') {
                    monthHistory[currentHebrewDayIndex] = (currentStatus === 'Z') ? "" : 'Z';
                } else if (statusType === 'N') {
                    monthHistory[currentHebrewDayIndex] = (currentStatus === 'N') ? "" : 'N';
                }
                invalidateStatsCache(habitId);
                saveToStorageForHabit(habitId);
                return;
            }

            if (statusType === 'V') {
                let currentCount = (typeof currentStatus === 'number') ? currentStatus : (currentStatus === 'V' || currentStatus === 'W' ? target : 0);
                if (currentCount >= target) {
                    monthHistory[currentHebrewDayIndex] = "";
                } else {
                    monthHistory[currentHebrewDayIndex] = currentCount + 1;
                }
            } else {
                if (currentStatus === statusType) {
                    monthHistory[currentHebrewDayIndex] = "";
                } else {
                    monthHistory[currentHebrewDayIndex] = statusType;
                }
            }
            invalidateStatsCache(habitId);
            saveToStorageForHabit(habitId);
        }

        // פתיחת הספר המקושר מעלה את המספר של היום ב-1, פעם אחת ביום.
        // ביום פעיל שמסומן אונס או פספוס לא נוגעים. ביום לא פעיל, האונס הופך למספר
        function addBookProgress(habitId) {
            const habit = habits.find(h => h.id === habitId);
            if (!habit || !habit.workdays) return;
            const dayKey = `${actualCurrentMonthKey}:${currentHebrewDayIndex}`;
            if (habit.bookCountedOn === dayKey) return;
            const monthHistory = getMonthHistory(habit, actualCurrentMonthKey);
            const current = monthHistory[currentHebrewDayIndex];
            const isActiveDay = !!habit.workdays[currentDayOfWeek];
            if (current === 'N' || (current === 'Z' && isActiveDay)) return;
            let next = 1;
            if (typeof current === 'number') {
                next = current + 1;
                const target = getTargetForDay(habit, currentDayOfWeek);
                if (target > 0 && current >= target) return;
            }
            pushUndoAction({ type: 'status', habitId, monthKey: actualCurrentMonthKey, dayIndex: currentHebrewDayIndex, previousValue: current });
            monthHistory[currentHebrewDayIndex] = next;
            habit.bookCountedOn = dayKey;
            invalidateStatsCache(habitId);
            saveToStorageForHabit(habitId);
        }

        // ---- הערות נשמרות אוטומטית, כמו הסיכום היומי ----
        const NOTE_STATUS_TEXTS = { typing: 'טרם נשמר…', saved: 'נשמר ✓', error: 'לא נשמר!' };
        const _cardNoteTimers = {};

        function showNoteStatus(el, state) {
            if (!el) return;
            el.textContent = state ? NOTE_STATUS_TEXTS[state] : '';
            el.classList.toggle('error', state === 'error');
        }

        // מעדכן או מוחק את ההערה של יום מסוים בהרגל (טקסט ריק מוחק את ההערה)
        function setHabitDayNote(habit, dateStr, monthKey, text) {
            if (!habit.notesLog) habit.notesLog = [];
            const isSameDay = n => n.dateStr === dateStr && n.monthKey === monthKey;
            const previous = habit.notesLog.find(isSameDay);
            const textVal = text.trim();
            habit.notesLog = habit.notesLog.filter(n => !isSameDay(n));
            if (textVal !== "") {
                habit.notesLog.push({
                    id: previous ? previous.id : Date.now().toString() + Math.random().toString(36).substr(2, 5),
                    text: textVal,
                    dateStr: dateStr,
                    monthKey: monthKey,
                    timestamp: Date.now()
                });
            }
        }

        function onCardNoteInput(habitId, value) {
            const habit = habits.find(h => h.id === habitId);
            if (!habit) return;
            setHabitDayNote(habit, currentLetterDayOnly, actualCurrentMonthKey, value);
            habit.lastTextareaVal = value.trim();
            delete habit.noteDraft;
            _debouncedSave(); // גם אם התוסף עובר להשהיה, הנתונים נשמרים
            const statusEl = () => {
                const box = document.getElementById(`noteText-${habitId}`);
                const card = box && box.closest('.habit-card');
                return card && card.querySelector('.note-save-status');
            };
            showNoteStatus(statusEl(), 'typing');
            if (_cardNoteTimers[habitId]) clearTimeout(_cardNoteTimers[habitId]);
            _cardNoteTimers[habitId] = setTimeout(() => {
                delete _cardNoteTimers[habitId];
                Promise.resolve(storageSaveAsync('otzarya_habits', habits)).then(ok => showNoteStatus(statusEl(), ok ? 'saved' : 'error'));
            }, 500);
        }

        function clearCardNote(habitId, event) {
            if (event) event.stopPropagation();
            const box = document.getElementById(`noteText-${habitId}`);
            if (!box || !box.value.trim()) return;
            showConfirm('למחוק את כל ההערה של היום הזה?', () => {
                box.value = '';
                onCardNoteInput(habitId, '');
                autoResize(box);
            });
        }

        function deleteNote(noteId) {
            const habit = habits.find(h => h.id === selectedHabitIdForView);
            if(!habit || !habit.notesLog) return;

            pushUndoAction({ type: 'note', habitId: habit.id, previousNotesLog: JSON.parse(JSON.stringify(habit.notesLog)), previousLastTextareaVal: habit.lastTextareaVal });
        const noteToDelete = habit.notesLog.find(n => n.id === noteId);
        habit.notesLog = habit.notesLog.filter(n => n.id !== noteId);
                
            if (noteToDelete && noteToDelete.dateStr === currentLetterDayOnly && noteToDelete.monthKey === actualCurrentMonthKey) {
                habit.lastTextareaVal = "";
            }

            saveToStorage();
        }

        function cancelEditNote(noteId) {
            const habit = habits.find(h => h.id === selectedHabitIdForView);
            if (!habit || !habit.notesLog) return;
            const note = habit.notesLog.find(n => n.id === noteId);
            if (!note) return;
            note.isEditing = false;
            renderMonthNotesList();
        }

        function toggleEditNote(noteId) {
            const habit = habits.find(h => h.id === selectedHabitIdForView);
            if (!habit || !habit.notesLog) return;

            const note = habit.notesLog.find(n => n.id === noteId);
            if (!note) return;

            const container = document.getElementById(`noteTextContainer-${noteId}`);
            const btn = document.getElementById(`btnEditNote-${noteId}`);

            if (note.isEditing) {
                const textarea = document.getElementById(`editInput-${noteId}`);
                const newVal = textarea.value.trim();
                pushUndoAction({ type: 'note', habitId: habit.id, previousNotesLog: JSON.parse(JSON.stringify(habit.notesLog)), previousLastTextareaVal: habit.lastTextareaVal });
                note.text = newVal;
                note.isEditing = false;
                if (note.dateStr === currentLetterDayOnly && note.monthKey === actualCurrentMonthKey) {
                    habit.lastTextareaVal = newVal;
                }
                saveToStorage();
            } else {
                note.isEditing = true;
                container.innerHTML = '';
                const ta = document.createElement('textarea');
                ta.id = `editInput-${noteId}`;
                ta.className = 'note-edit-textarea';
                ta.value = note.text;
                container.appendChild(ta);
                initAutoResize(ta);

                btn.classList.add('save-active');
                btn.title = "שמור שינויים";
                btn.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`;

                // הוסף כפתור X אם לא קיים
                const actionsWrapper = btn.closest('.note-actions-wrapper');
                if (actionsWrapper && !actionsWrapper.querySelector('.btn-cancel-edit-note')) {
                    const cancelBtn = document.createElement('button');
                    cancelBtn.className = 'btn-cancel-edit-note';
                    cancelBtn.title = 'בטל עריכה';
                    cancelBtn.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`;
                    cancelBtn.onclick = () => cancelEditNote(noteId);
                    btn.insertAdjacentElement('afterend', cancelBtn);
                }

                ta.focus();
                ta.setSelectionRange(ta.value.length, ta.value.length);
            }
        }

        function openAddNoteModal() {
            const habit = habits.find(h => h.id === selectedHabitIdForView);
            if (!habit) return;

            document.getElementById('modalHabitTitle').innerText = `הוספת הערה להרגל: ${habit.title}`;
            document.getElementById('modalNoteText').value = "";
            
            const targetMonthComps = getHebrewDateComponents(browsingDatePointer);
            const totalDaysInMonth = calculateDaysInBrowsingMonth(browsingDatePointer);
            const monthHistory = peekMonthHistory(habit, targetMonthComps.key);

            const firstDayDate = getFirstHebrewDayDate(browsingDatePointer);
            const startDayOfWeek = firstDayDate.getDay();

            const grid = document.getElementById('modalDaysGrid');
            grid.innerHTML = "";

            // כותרות ימי שבוע
            const dowLabels = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'];
            dowLabels.forEach(label => {
                const hdr = document.createElement('div');
                hdr.style.cssText = 'text-align:center; font-size:var(--text-micro); font-weight:700; color:var(--color-on-surface-variant); padding-bottom:2px';
                hdr.textContent = label;
                grid.appendChild(hdr);
            });

            // תאים ריקים לפני א' החודש לפי יום בשבוע
            for (let i = 0; i < startDayOfWeek; i++) {
                const empty = document.createElement('div');
                empty.className = 'modal-day-btn';
                empty.style.visibility = 'hidden';
                empty.style.pointerEvents = 'none';
                grid.appendChild(empty);
            }

            for (let i = 0; i < totalDaysInMonth; i++) {
                const dayBtn = document.createElement('button');
                dayBtn.className = 'modal-day-btn';
                dayBtn.innerText = hebrewDays[i];
                
                const status = monthHistory[i] || "";
                const cellDayOfWeek = (startDayOfWeek + i) % 7;
                const target = getTargetForDay(habit, cellDayOfWeek);

                if (typeof status === 'number') {
                    if (status >= target) {
                        dayBtn.style.background = 'var(--habit-done-bg)'; dayBtn.style.color = 'var(--habit-done-fg)';
                    } else {
                        const pct = Math.round((status / target) * 100);
                        dayBtn.style.cssText = `${dayBtn.style.cssText}; ${getStatusProgressStyle(pct)}`;
                    }
                } else if (status === 'N') {
                    dayBtn.style.background = 'var(--color-error-container)'; dayBtn.style.color = 'var(--color-on-error-container)';
                } else if (status === 'Z') {
                    dayBtn.style.background = 'var(--color-surface-container-high)'; dayBtn.style.color = 'var(--color-on-surface-variant)';
                }

                if (targetMonthComps.key === actualCurrentMonthKey && i === currentHebrewDayIndex) {
                    dayBtn.classList.add('selected');
                    modalSelectedDayIndex = i;
                }

                dayBtn.onclick = () => {
                    document.querySelectorAll('.modal-day-btn').forEach(b => b.classList.remove('selected'));
                    flushModalNote();
                    dayBtn.classList.add('selected');
                    modalSelectedDayIndex = i;
                    loadModalNoteForSelectedDay();
                };

                grid.appendChild(dayBtn);
            }

            if (targetMonthComps.key !== actualCurrentMonthKey) {
                const firstBtn = grid.firstChild;
                if (firstBtn) {
                    firstBtn.classList.add('selected');
                    modalSelectedDayIndex = 0;
                }
            }

            const addNoteModalEl = document.getElementById('addNoteModal');
            addNoteModalEl.style.display = 'flex';
            const addNoteCard = addNoteModalEl.querySelector('.modal-card');
            const addNoteInner = addNoteModalEl.querySelector('.modal-card-inner');
            if (addNoteCard && addNoteInner) {
                const availableHeight = document.documentElement.clientHeight || window.innerHeight || 700;
                const maxH = Math.floor(availableHeight * 0.82);
                addNoteCard.style.setProperty('max-height', maxH + 'px', 'important');
                addNoteCard.style.setProperty('overflow', 'hidden', 'important');
                addNoteInner.style.setProperty('overflow-y', 'auto', 'important');
                addNoteInner.style.setProperty('overflow-x', 'hidden', 'important');
                addNoteInner.style.setProperty('max-height', (maxH - 60) + 'px', 'important');
            }
            loadModalNoteForSelectedDay();
            document.getElementById('modalNoteText').focus();
        }

        function closeAddNoteModal() {
            flushModalNote();
            document.getElementById('addNoteModal').style.display = 'none';
            modalSelectedDayIndex = null;
        }

        function letterDayForIndex(index) {
            let letterDay = hebrewDays[index];
            if (letterDay.length === 1) letterDay += "'";
            else if (letterDay.length === 2 && letterDay !== "טו" && letterDay !== "טז") letterDay = letterDay.charAt(0) + '"' + letterDay.charAt(1);
            else if (letterDay === "טו") letterDay = 'ט"ו';
            else if (letterDay === "טז") letterDay = 'ט"ז';
            return letterDay;
        }

        function modalNoteContext() {
            const habit = habits.find(h => h.id === selectedHabitIdForView);
            if (!habit || modalSelectedDayIndex === null) return null;
            return { habit, dateStr: letterDayForIndex(modalSelectedDayIndex), monthKey: getHebrewDateComponents(browsingDatePointer).key };
        }

        // מציג בתיבה את ההערה הקיימת של היום שנבחר (או תיבה ריקה)
        function loadModalNoteForSelectedDay() {
            const box = document.getElementById('modalNoteText');
            const ctx = modalNoteContext();
            const note = ctx && (ctx.habit.notesLog || []).find(n => n.dateStr === ctx.dateStr && n.monthKey === ctx.monthKey);
            box.value = note ? note.text : "";
            autoResize(box);
            showNoteStatus(document.getElementById('modalNoteStatus'), '');
        }

        let _modalNoteTimer = null;
        let _modalNotePending = false;

        function onModalNoteInput(box) {
            autoResize(box);
            const statusEl = document.getElementById('modalNoteStatus');
            const ctx = modalNoteContext();
            if (!ctx) {
                showNoteStatus(statusEl, 'error');
                statusEl.textContent = 'בחר יום קודם';
                return;
            }
            setHabitDayNote(ctx.habit, ctx.dateStr, ctx.monthKey, box.value);
            if (ctx.monthKey === actualCurrentMonthKey && modalSelectedDayIndex === currentHebrewDayIndex) {
                ctx.habit.lastTextareaVal = box.value.trim();
                delete ctx.habit.noteDraft;
            }
            _debouncedSave(); // גם אם התוסף עובר להשהיה, הנתונים נשמרים
            _modalNotePending = true;
            showNoteStatus(statusEl, 'typing');
            if (_modalNoteTimer) clearTimeout(_modalNoteTimer);
            _modalNoteTimer = setTimeout(flushModalNote, 500);
        }

        function flushModalNote() {
            if (_modalNoteTimer) clearTimeout(_modalNoteTimer);
            _modalNoteTimer = null;
            if (!_modalNotePending) return;
            _modalNotePending = false;
            return Promise.resolve(storageSaveAsync('otzarya_habits', habits)).then(ok => {
                showNoteStatus(document.getElementById('modalNoteStatus'), ok ? 'saved' : 'error');
                renderHabits();
                if (selectedHabitIdForView) {
                    renderFullMonthGrid();
                    renderMonthNotesList();
                }
            });
        }

        function clearModalNote() {
            const box = document.getElementById('modalNoteText');
            if (!box.value.trim()) return;
            showConfirm('למחוק את כל ההערה של היום הזה?', () => {
                box.value = "";
                onModalNoteInput(box);
            });
        }

        function openMonthView(habitId) {
            const habit = habits.find(h => h.id === habitId);
            if(!habit) return;
            selectedHabitIdForView = habitId;
            browsingDatePointer = otzToday(); 
            
            updateHabitDropdownDisplay();
            updateMonthNavigationDisplay();
            updateArchiveButtonText();
            renderFullMonthGrid();
            renderMonthNotesList();
            
            document.getElementById('mainAppScreen').style.display = 'none';
            document.getElementById('monthViewScreen').style.display = 'block';
        }

        function updateArchiveButtonText() {
            const habit = habits.find(h => h.id === selectedHabitIdForView);
            const btn = document.querySelector('.btn-month-action-archive');
            if (btn && habit) {
                btn.textContent = habit.archived ? 'הוצא מהארכיון' : 'העבר לארכיון';
            }
        }

        function closeMonthView() {
            document.getElementById('monthViewScreen').style.display = 'none';
            document.getElementById('mainAppScreen').style.display = 'block';
            selectedHabitIdForView = null;
            saveViewState();
            renderHabits();
        }

        function jumpToCurrentMonth() {
            browsingDatePointer = otzToday();
            updateMonthNavigationDisplay();
            renderFullMonthGrid();
            renderMonthNotesList();
        }

        function resetCurrentMonthData() {
            const habit = habits.find(h => h.id === selectedHabitIdForView);
            if (!habit) return;
            const targetMonthComps = getHebrewDateComponents(browsingDatePointer);
            
            showConfirm(`האם אתה בטוח שברצונך לאפס לחלוטין את נתוני הסימונים וההערות של ההרגל "${habit.title}" לחודש ${targetMonthComps.key}?`, () => {
                if (habit.history && habit.history[targetMonthComps.key]) {
                    habit.history[targetMonthComps.key] = Array(30).fill("");
                    applyAutomaticOffDaysForMonth(habit, targetMonthComps.key);
                }
                if (habit.notesLog) {
                    habit.notesLog = habit.notesLog.filter(n => n.monthKey !== targetMonthComps.key);
                }
                if (targetMonthComps.key === actualCurrentMonthKey) {
                    habit.lastTextareaVal = "";
                }
                invalidateStatsCache(habit.id);
                saveToStorage();
            });
        }

        function resetTotalHabitData() {
            const habit = habits.find(h => h.id === selectedHabitIdForView);
            if (!habit) return;

            showConfirm(`האם אתה בטוח שברצונך לאפס לחלוטין את כל היסטוריית הסימונים וההערות של ההרגל "${habit.title}" מכל החודשים?`, () => {
                habit.history = {};
                const currentMonthComps = getHebrewDateComponents(otzToday());
                habit.history[currentMonthComps.key] = Array(30).fill("");
                applyAutomaticOffDaysForMonth(habit, currentMonthComps.key);
                habit.notesLog = [];
                habit.lastTextareaVal = "";
                invalidateStatsCache(habit.id);
                saveToStorage();
            });
        }

        function toggleDayInFullView(dayIndex) {
            const habit = habits.find(h => h.id === selectedHabitIdForView);
            if(!habit) return;
            
            const comps = getHebrewDateComponents(browsingDatePointer);
            const monthHistory = getMonthHistory(habit, comps.key);
            const currentStatus = monthHistory[dayIndex];
            pushUndoAction({ type: 'status', habitId: selectedHabitIdForView, monthKey: comps.key, dayIndex, previousValue: currentStatus });
            
            const firstDayDate = getFirstHebrewDayDate(browsingDatePointer);
            const cellDayOfWeek = (firstDayDate.getDay() + dayIndex) % 7;
            const target = getTargetForDay(habit, cellDayOfWeek);
            
            if (habit.type === 'weekly') {
                const wTarget = (habit.weeklyDayTargets && habit.weeklyDayTargets[cellDayOfWeek]) || 1;
                const isActiveDow = habit.workdays && habit.workdays[cellDayOfWeek];
                let nextStatus = "";

                const curNum = typeof currentStatus === 'number' ? currentStatus : 0;
                if (!isActiveDow) {
                    // יום לא פעיל: Z → 1 → 2 → ... → target (הצלחה) → Z
                    if (currentStatus === 'Z' || currentStatus === '' || currentStatus === undefined) {
                        nextStatus = 1;
                    } else if (typeof currentStatus === 'number') {
                        if (currentStatus >= wTarget) {
                            nextStatus = 'Z';
                        } else {
                            nextStatus = currentStatus + 1;
                        }
                    } else {
                        nextStatus = 'Z';
                    }
                } else {
                    // יום פעיל: ריק → Z → N → 1 → 2 → ... → target → ריק
                    if (currentStatus === "" || currentStatus === undefined) {
                        nextStatus = "Z";
                    } else if (currentStatus === "Z") {
                        nextStatus = "N";
                    } else if (currentStatus === "N") {
                        nextStatus = 1;
                    } else if (typeof currentStatus === 'number') {
                        if (currentStatus >= wTarget) {
                            nextStatus = ""; // כבר הצלחה — לחיצה נוספת מאפסת
                        } else {
                            nextStatus = currentStatus + 1;
                        }
                    }
                }
                monthHistory[dayIndex] = nextStatus;
                invalidateStatsCache(selectedHabitIdForView);
                saveToStorage();
                return;
            }

            let nextStatus = "";
            if (currentStatus === "" || currentStatus === undefined) {
                nextStatus = "Z";
            } else if (currentStatus === "Z") {
                nextStatus = "N";
            } else if (currentStatus === "N") {
                nextStatus = 1;
            } else if (typeof currentStatus === 'number') {
                const t2 = (habit && habit.weeklyDayTargets && habit.weeklyDayTargets[cellDayOfWeek]) || 1;
                nextStatus = currentStatus >= t2 ? "" : currentStatus + 1;
            }
            
            monthHistory[dayIndex] = nextStatus;
            invalidateStatsCache(selectedHabitIdForView);
            saveToStorage();
        }

        function getPeriodDates(habit, periodType, anchorDate) {
            if (periodType === 'weekly') {
                const sunday = getSundayOfWeek(anchorDate);
                return Array.from({ length: 7 }, (_, i) => addDays(sunday, i));
            } else {
                const comps = getHebrewDateComponents(anchorDate);
                const firstDay = getGregorianStartForMonthKey(comps.key);
                const totalDays = calculateDaysInBrowsingMonth(firstDay);
                return Array.from({ length: totalDays }, (_, i) => addDays(firstDay, i));
            }
        }

        function getPeriodDayTargets(habit, periodType) {
            return habit.weeklyDayTargets;
        }

        // מספר הימים ה"מלא" של התקופה: שבוע = 7, חודש = מספר הימים בפועל של אותו חודש עברי (29/30).
        function getPeriodLength(periodType, dates) {
            if (periodType === 'weekly') return 7;
            // חודשי: אורך החודש העברי בפועל (29 או 30) לפי רשימת התאריכים של אותו חודש
            return (dates && dates.length) ? dates.length : 30;
        }

        // היעד האפקטיבי נגזר מכמות הדילוגים המותרים:
        // יעד = אורך התקופה פחות מספר הפעמים שמותר לא לעשות (חסום ל-1 לפחות).
        // כך היעד מתאים אוטומטית לחודש של 29 או 30 ימים.
        function getEffectiveTarget(habit, periodType, dates) {
            const periodLength = getPeriodLength(periodType, dates);
            const skips = getAllowedSkips(habit, periodType);
            if (skips === null || skips === undefined) {
                // נפילה לאחור: תאימות לנתונים ישנים שטרם עברו מיגרציה
                const legacy = habit.weeklyFreq;
                return (legacy && legacy > 0) ? legacy : 1;
            }
            const target = periodLength - skips;
            return target < 1 ? 1 : target;
        }

        // כמות הפעמים שמותר לדלג בתקופה (המודל החדש). מוחזר null אם לא הוגדר.
        function getAllowedSkips(habit, periodType) {
            const val = habit.weeklyAllowedSkips;
            return (val === null || val === undefined) ? null : val;
        }

        function getPeriodFreq(habit, periodType, dates) {
            return getEffectiveTarget(habit, periodType, dates);
        }



        function getGenericPeriodStats(habit, periodType, anchorDate) {
            const dates = getPeriodDates(habit, periodType, anchorDate);
            const dayTargets = getPeriodDayTargets(habit, periodType);
            const freq = getPeriodFreq(habit, periodType, dates);

            let doneScore = 0, activeDays = 0, remainingActive = 0, anyActionTaken = false;

            for (const dayGregorian of dates) {
                const dow = dayGregorian.getDay();
                const isActive = habit.workdays && habit.workdays[dow];

                const status = getHabitStatusForGregorianDate(habit, dayGregorian);
                const target = (dayTargets && dayTargets[dow]) || 1;
                const isEmpty = (status === "" || status === undefined);

                // הציון נקבע לפי הסטטוס בלבד, לא לפי האם היום פעיל
                if (isEmpty) {
                    if (isActive) remainingActive++;
                    continue;
                }

                if (status === 'Z') {
                    anyActionTaken = true;
                } else if (typeof status === 'number') {
                    activeDays++;
                    doneScore += Math.min(status / target, 1);
                    anyActionTaken = true;
                } else if (status === 'N') {
                    activeDays++;
                    anyActionTaken = true;
                }
            }

            return { doneScore, activeDays, remainingActive, freq, anyActionTaken };
        }

        function getHebrewMonthDayIndexForDate(gregorianDate) {
            const comps = getHebrewDateComponents(gregorianDate);
            const firstDayOfThatMonth = getFirstHebrewDayDate(gregorianDate);
            const dayIdx = daysBetween(firstDayOfThatMonth, gregorianDate);
            return { monthKey: comps.key, dayIdx };
        }

        function getHabitStatusForGregorianDate(habit, gregorianDate) {
            const { monthKey, dayIdx } = getHebrewMonthDayIndexForDate(gregorianDate);
            if (dayIdx < 0 || dayIdx > 29) return "";
            if (!habit.history || !habit.history[monthKey]) return "";
            const val = habit.history[monthKey][dayIdx];
            return (val === undefined) ? "" : val;
        }

        function getSundayOfWeek(date) {
            const d = new Date(date.getTime());
            d.setHours(0, 0, 0, 0);
            d.setDate(d.getDate() - d.getDay());
            return d;
        }


        function getWeeklyStatsForWeekByDate(habit, sundayGregorian) {
            const s = getGenericPeriodStats(habit, 'weekly', sundayGregorian);
            return { doneScore: s.doneScore, activeDays: s.activeDays, remainingActive: s.remainingActive, weeklyFreq: s.freq, anyActionTaken: s.anyActionTaken };
        }

        // מחשב ציון שבועי לשבוע נתון לפי שיטת החישוב של ההרגל.
        // מחזיר { pct: מספר, text: מחרוזת } או { pct: null, text: "-" } אם אין נתונים.
        function calcWeekScore(habit, sundayGregorian) {
            const scoreMethod = habit.scoreMethod || 'static';
            const dayTargets = habit.weeklyDayTargets;
            const days = Array.from({ length: 7 }, (_, i) => addDays(sundayGregorian, i));

            let totalDone = 0;         // סכום הצלחה (כולל חלקי)
            let totalMiss = 0;         // סכום פספוס (כולל חלקי)
            let totalForce = 0;        // ימי אונס (Z)
            let hasUserAction = false;

            for (const day of days) {
                const dow = day.getDay();
                const isActive = habit.workdays && habit.workdays[dow];
                const status = getHabitStatusForGregorianDate(habit, day);
                const target = (dayTargets && dayTargets[dow]) || 1;
                const isEmpty = (status === "" || status === undefined);

                // הציון נקבע לפי הסטטוס בלבד, לא לפי האם היום פעיל
                if (isEmpty) continue;

                if (status === 'Z') {
                    totalForce += 1;
                    hasUserAction = true;
                } else if (typeof status === 'number') {
                    totalDone += Math.min(status / target, 1);
                    if (status < target) totalMiss += (target - status) / target;
                    hasUserAction = true;
                } else if (status === 'N') {
                    totalMiss += 1;
                    hasUserAction = true;
                }
            }

            if (!hasUserAction) return { pct: null, text: "-", isEmpty: true };

            // אם אין הצלחות ופספוסים (רק אונס) — כולו Z
            if (totalDone === 0 && totalMiss === 0) return { pct: null, text: "-", isAllForce: true };

            // activeDays = כל הימים שנכנסו לחישוב (פעילים + לא פעילים עם נתון), ללא אונס
            const activeDays = 7 - totalForce;
            if (activeDays <= 0) return { pct: null, text: "-" };

            let pct;
            if (scoreMethod === 'additive') {
                pct = Math.round((totalDone / activeDays) * 100);
            } else if (scoreMethod === 'subtractive') {
                pct = Math.round((1 - (totalMiss / activeDays)) * 100);
            } else {
                // static
                const total = totalDone + totalMiss;
                if (total === 0) return { pct: null, text: "-" };
                pct = Math.round((totalDone / total) * 100);
            }

            pct = Math.max(0, Math.min(100, pct));
            return { pct, text: `${pct}%` };
        }

        function calculateWeeklyPctForCurrentWeek(habit, monthKey, currentDayIndex, startDayOfWeek, firstDayOfMonthGregorian, totalDaysInMonth) {
            const viewedDate = addDays(firstDayOfMonthGregorian, currentDayIndex);
            const sunday = getSundayOfWeek(viewedDate);
            const result = calcWeekScore(habit, sunday);
            return result.text;
        }

        function getScoreColor(pct, habit, text) {
            if (text === '-') return '';
            if (pct === null || pct === undefined || isNaN(pct)) return '';
            const passing = (habit && habit.passingScore !== null && habit.passingScore !== undefined) ? habit.passingScore : null;
            const minimum = (habit && habit.minScore !== null && habit.minScore !== undefined) ? habit.minScore : null;

            if (passing === null && minimum === null) return '';
            if (passing !== null && minimum === null) {
                return pct >= passing ? 'var(--habit-success)' : 'var(--color-error)';
            }
            if (passing === null && minimum !== null) {
                return pct <= minimum ? 'var(--color-error)' : 'var(--habit-success)';
            }
            if (pct >= passing) return 'var(--habit-success)';
            if (pct <= minimum) return 'var(--color-error)';
            return 'var(--surface-warning)';
        }


        // ---- שחזור מסך אחרי טעינה מחדש (plugin.setRestoreState) ----
        let _pendingRestoreState = null;

        function saveViewState() {
            if (!HAS_OTZARIA) return;
            const state = selectedHabitIdForView
                ? { schemaVersion: 1, habitId: selectedHabitIdForView, month: browsingDatePointer.getTime() }
                : null;
            try { Promise.resolve(Otzaria.call('plugin.setRestoreState', { state })).catch(() => {}); } catch (e) {}
        }

        function restoreViewState() {
            const saved = _pendingRestoreState;
            _pendingRestoreState = null;
            if (!saved || saved.schemaVersion !== 1) return;
            if (!habits.some(h => h.id === saved.habitId)) return;
            openMonthView(saved.habitId);
            browsingDatePointer = new Date(saved.month);
            updateMonthNavigationDisplay();
            renderFullMonthGrid();
            renderMonthNotesList();
        }
