
        function openHabitConfigModal(editMode = false) {
            try {
            isModalEditMode = editMode;
            loadBookLinkUI(editMode ? habits.find(h => h.id === selectedHabitIdForView) : null);
            loadAutoExcuseUI(editMode ? habits.find(h => h.id === selectedHabitIdForView) : null);
            
            document.getElementById('configHabitTitle').value = "";
            document.getElementById('configHabitDesc').value = "";

            if (editMode) {
                const habit = habits.find(h => h.id === selectedHabitIdForView);
                if (!habit) return;
                
                // (כותרת הוסרה מה-UI)
                document.getElementById('configHabitTitle').value = habit.title;
                document.getElementById('configHabitDesc').value = habit.description || "";
                
                configSelectedType = 'weekly';
                configSelectedWeekdays = habit.workdays ? [...habit.workdays] : [true, true, true, true, true, true, true];

                const activeWeeklyTargets = (habit.weeklyDayTargets || []).filter((_, i) => configSelectedWeekdays[i]);
                const allSameWeekly = activeWeeklyTargets.length === 0 || activeWeeklyTargets.every(v => v === activeWeeklyTargets[0]);
                weeklyDayMode = allSameWeekly ? 'uniform' : 'custom';
                document.getElementById('weeklyUniformTargetInput').value = activeWeeklyTargets[0] || 1;
                for (let i = 0; i < 7; i++) {
                    document.getElementById(`weeklyTargetDay-${i}`).value = (habit.weeklyDayTargets && habit.weeklyDayTargets[i]) || 1;
                }


                document.getElementById('passingScoreInput').value = habit.passingScore !== null && habit.passingScore !== undefined ? habit.passingScore : '';
                document.getElementById('minScoreInput').value = habit.minScore !== null && habit.minScore !== undefined ? habit.minScore : '';
                selectedHabitTheme = habit.theme || BOOKMARK_COLORS[0];
                setScoreMethod(habit.scoreMethod || 'static');
            } else {
                // (כותרת הוסרה מה-UI)
                configSelectedType = 'weekly';
                configSelectedWeekdays = [true, true, true, true, true, true, true];
                weeklyDayMode = 'uniform';
                document.getElementById('weeklyUniformTargetInput').value = "1";
                for (let i = 0; i < 7; i++) {
                    document.getElementById(`weeklyTargetDay-${i}`).value = "1";
                }
                selectedHabitTheme = BOOKMARK_COLORS[0];
                document.getElementById('passingScoreInput').value = '';
                document.getElementById('minScoreInput').value = '';
                setScoreMethod('static');
                // טען ברירות מחדל שנשמרו ("שמור להרגלים הבאים") ומלא את השדות
                storageGet(SCORE_METHOD_DEFAULTS_KEY).then(d => { if (d && d.scoreMethod) setScoreMethod(d.scoreMethod); }).catch(()=>{});
                loadScoreDefaults().then(defaults => {
                    if (!defaults) return;
                    // מלא רק אם המשתמש עדיין לא שינה ידנית את השדות
                    const passingEl = document.getElementById('passingScoreInput');
                    const minEl = document.getElementById('minScoreInput');
                    if (passingEl && passingEl.value.trim() === '' && defaults.passingScore !== null && defaults.passingScore !== undefined) {
                        passingEl.value = defaults.passingScore;
                    }
                    if (minEl && minEl.value.trim() === '' && defaults.minScore !== null && defaults.minScore !== undefined) {
                        minEl.value = defaults.minScore;
                    }
                }).catch(() => {});
            }

            renderHabitColorSwatches();
            resetScoreToggleButtons();
            
            const bulkEl = document.getElementById('bulkTargetInput');
            if (bulkEl) bulkEl.value = "1";
            
            updateConfigModalUI();
            const modalEl = document.getElementById('habitConfigModal');
            if (!modalEl) {
                alert('שגיאה: אלמנט habitConfigModal לא נמצא. אנא רענן את הדף.');
                return;
            }
            modalEl.style.display = 'flex';
            modalEl.style.visibility = 'visible';
            modalEl.style.opacity = '1';
            const card = modalEl.querySelector('.modal-card');
            const inner = modalEl.querySelector('.modal-card-inner');
            if (card && inner) {
                const availableHeight = document.documentElement.clientHeight || window.innerHeight || 700;
                const maxH = Math.floor(availableHeight * 0.82);
                card.style.setProperty('max-height', maxH + 'px', 'important');
                card.style.setProperty('overflow', 'hidden', 'important');
                inner.style.setProperty('overflow-y', 'auto', 'important');
                inner.style.setProperty('overflow-x', 'hidden', 'important');
                inner.style.setProperty('max-height', (maxH - 60) + 'px', 'important');
            }
            document.getElementById('configHabitTitle').focus();
            } catch(e) { alert('Error: ' + e.message + '\nStack: ' + (e.stack||'').substring(0,200)); }
        }

        function closeHabitConfigModal() {
            document.getElementById('habitConfigModal').style.display = 'none';
        }

        const SCORE_DEFAULTS_KEY = 'otzarya_score_defaults';
        const SCORE_METHOD_DEFAULTS_KEY = 'otzarya_score_method_default';
        let scoreDefaultMarked = false;
        let scoreApplyAllMarked = false;
        let scoreMethodDefaultMarked = false;
        let scoreMethodApplyAllMarked = false;
        let configSelectedScoreMethod = 'static';
        // ההרגלים שנבחרו ל"עדכן הרגלים קיימים": רשימה נפרדת לציונים (קניין והגזמה) ורשימה נפרדת לשיטת החישוב
        let _scoreApplyIds = null;
        let _methodApplyIds = null;

        // חלון בחירת הרגלים ל"עדכן הרגלים קיימים". הפעילים מסומנים מראש, ובפתיחה חוזרת הבחירה האחרונה
        function _openApplyPicker(current, onDone) {
            pickHabitsModal({
                title: 'עדכון הרגלים קיימים',
                note: 'ההרגלים שנבחרו יתעדכנו רק אחרי לחיצה על "שמור" בחלון ההגדרה',
                confirmLabel: 'אישור',
                emptyText: 'אין עדיין הרגלים קיימים לעדכן.',
                initial: current || new Set(habits.filter(h => !h.archived).map(h => h.id)),
                onConfirm: selected => { closeReportModal(); onDone(new Set(selected)); }
            });
        }

        // חיווי על הכפתור: כמה הרגלים נבחרו
        function _setApplyBtnLabel(id, count) {
            const btn = document.getElementById(id);
            if (btn) btn.textContent = count > 0 ? `עדכן הרגלים קיימים (${count})` : 'עדכן הרגלים קיימים';
        }

        function setScoreMethod(method) {
            configSelectedScoreMethod = method;
            ['additive', 'subtractive', 'static'].forEach(m => {
                const radio = document.getElementById(`scoreMethodRadio-${m}`);
                const label = document.getElementById(`scoreMethodLabel-${m}`);
                if (!radio || !label) return;
                const active = m === method;
                radio.checked = active;
                label.style.borderColor = active ? 'var(--color-primary)' : 'var(--color-outline-variant)';
                label.style.background = active ? 'var(--color-primary-container)' : 'var(--surface-panel)';
            });
        }

        function toggleScoreMethodDefaultMark() {
            scoreMethodDefaultMarked = !scoreMethodDefaultMarked;
            _renderScoreToggleBtn('btnScoreMethodDefaultToggle', scoreMethodDefaultMarked);
        }

        function toggleScoreMethodApplyAllMark() {
            _openApplyPicker(_methodApplyIds, ids => {
                _methodApplyIds = ids.size ? ids : null;
                scoreMethodApplyAllMarked = ids.size > 0;
                _renderScoreToggleBtn('btnScoreMethodApplyAllToggle', scoreMethodApplyAllMarked);
                _setApplyBtnLabel('btnScoreMethodApplyAllToggle', ids.size);
            });
        }

        function executeScoreMethodExtras(scoreMethod) {
            if (scoreMethodDefaultMarked) {
                storageSaveAsync(SCORE_METHOD_DEFAULTS_KEY, { scoreMethod });
            }
            if (scoreMethodApplyAllMarked && _methodApplyIds && _methodApplyIds.size) {
                const chosen = habits.filter(h => _methodApplyIds.has(h.id));
                chosen.forEach(h => { h.scoreMethod = scoreMethod; invalidateStatsCache(h.id); });
                saveToStorage();
                otzShowMessage(`שיטת החישוב עודכנה ב-${chosen.length} הרגלים.`, 'success');
            }
            scoreMethodDefaultMarked = false;
            scoreMethodApplyAllMarked = false;
            _methodApplyIds = null;
            _renderScoreToggleBtn('btnScoreMethodDefaultToggle', false);
            _renderScoreToggleBtn('btnScoreMethodApplyAllToggle', false);
            _setApplyBtnLabel('btnScoreMethodApplyAllToggle', 0);
        }

        async function loadScoreDefaults() {
            try {
                const parsed = await storageGet(SCORE_DEFAULTS_KEY);
                return parsed || { passingScore: null, minScore: null };
            } catch(e) { return { passingScore: null, minScore: null }; }
        }

        function resetScoreToggleButtons() {
            scoreDefaultMarked = false;
            scoreApplyAllMarked = false;
            scoreMethodDefaultMarked = false;
            scoreMethodApplyAllMarked = false;
            _scoreApplyIds = null;
            _methodApplyIds = null;
            _setApplyBtnLabel('btnScoreApplyAllToggle', 0);
            _setApplyBtnLabel('btnScoreMethodApplyAllToggle', 0);
            _renderScoreToggleBtn('btnScoreDefaultToggle', false);
            _renderScoreToggleBtn('btnScoreApplyAllToggle', false);
            _renderScoreToggleBtn('btnScoreMethodDefaultToggle', false);
            _renderScoreToggleBtn('btnScoreMethodApplyAllToggle', false);
        }

        function _renderScoreToggleBtn(id, active) {
            const btn = document.getElementById(id);
            if (!btn) return;
            if (active) {
                // לחוץ: מראה בהיר בצבע הראשי, כמו שהכפתור "שמור להרגלים הבאים" נראה קודם כשלא היה לחוץ
                btn.style.background = 'var(--color-primary-container)';
                btn.style.color = 'var(--color-on-primary-container)';
                btn.style.borderColor = 'var(--color-primary)';
            } else {
                // לא לחוץ: אפור ניטרלי
                btn.style.background = 'var(--surface-panel)';
                btn.style.color = 'var(--color-on-surface-variant)';
                btn.style.borderColor = 'var(--color-outline-variant)';
            }
            btn.style.boxShadow = '';
        }

        function toggleScoreDefaultMark() {
            scoreDefaultMarked = !scoreDefaultMarked;
            _renderScoreToggleBtn('btnScoreDefaultToggle', scoreDefaultMarked);
        }

        function toggleScoreApplyAllMark() {
            _openApplyPicker(_scoreApplyIds, ids => {
                _scoreApplyIds = ids.size ? ids : null;
                scoreApplyAllMarked = ids.size > 0;
                _renderScoreToggleBtn('btnScoreApplyAllToggle', scoreApplyAllMarked);
                _setApplyBtnLabel('btnScoreApplyAllToggle', ids.size);
            });
        }

        function executeScoreExtras(passingScore, minScore) {
            if (scoreDefaultMarked) {
                storageSaveAsync(SCORE_DEFAULTS_KEY, { passingScore, minScore });
                otzShowMessage('הציונים נשמרו כברירת מחדל להרגלים הבאים.', 'success');
            }
            if (scoreApplyAllMarked && _scoreApplyIds && _scoreApplyIds.size) {
                const chosen = habits.filter(h => _scoreApplyIds.has(h.id));
                chosen.forEach(h => {
                    h.passingScore = passingScore;
                    h.minScore = minScore;
                });
                invalidateAllStatsCache();
                saveToStorage();
                otzShowMessage(`עודכנו ${chosen.length} הרגלים.`, 'success');
            }
            scoreDefaultMarked = false;
            scoreApplyAllMarked = false;
            _scoreApplyIds = null;
            _renderScoreToggleBtn('btnScoreDefaultToggle', false);
            _renderScoreToggleBtn('btnScoreApplyAllToggle', false);
            _setApplyBtnLabel('btnScoreApplyAllToggle', 0);
        }

        const BOOKMARK_COLORS = ['#3b82f6', '#22c55e', '#8b5cf6', '#f97316', '#14b8a6', '#ec4899', '#eab308', '#ef4444'];
        let bookmarkLabels = {}; // יטען אסינכרונית ב-boot

        function saveBookmarkLabels() {
            storageSaveAsync('otzarya_bookmark_labels', bookmarkLabels);
        }

        function getBookmarkLabel(colorKey) {
            return bookmarkLabels[colorKey] || 'ללא שם';
        }

        let selectedHabitTheme = BOOKMARK_COLORS[0];

        function getThemeColor(themeKey) {
            return themeKey || BOOKMARK_COLORS[0];
        }

        function renderHabitColorSwatches() {
            const container = document.getElementById('habitColorSwatches');
            if (!container) return;
            container.innerHTML = BOOKMARK_COLORS.map(c => {
                const label = esc(getBookmarkLabel(c));
                const borderColor = c === selectedHabitTheme ? 'var(--color-on-surface)' : 'transparent';
                return `
                <div style="display:flex; flex-direction:column; align-items:center; gap:4px; width: 68px">
                    <div onclick="setHabitColor('${c}')" style="width: 26px; height: 26px; border-radius: 50%; background: ${c}; cursor:pointer; border: 3px solid ${borderColor}; box-shadow: 0 0 0 1px color-mix(in srgb, var(--color-shadow) 20%, transparent)"></div>
                    <span onclick="renameBookmark('${c}', event)" style="font-size: 0.625rem; color: var(--color-on-surface-variant); text-align:center; line-height:1.2; cursor:pointer; text-decoration: underline dotted; text-underline-offset: 2px" title="לחץ כדי לשנות שם">${label}</span>
                </div>`;
            }).join('');
        }

        function setHabitColor(colorKey) {
            selectedHabitTheme = colorKey;
            renderHabitColorSwatches();
        }

        function renameBookmark(colorKey, event) {
            if (event) event.stopPropagation();
            const current = bookmarkLabels[colorKey] || '';
            const newLabel = prompt('שם לסימניה זו (יחול על כל ההרגלים שמשתמשים בצבע זה):', current);
            if (newLabel === null) return;
            const trimmed = newLabel.trim();
            if (trimmed === '') {
                delete bookmarkLabels[colorKey];
            } else {
                bookmarkLabels[colorKey] = trimmed;
            }
            saveBookmarkLabels();
            renderHabitColorSwatches();
            renderHabits();
        }

        let weeklyDayMode = 'uniform';

        function setWeeklyMode(mode) {
            weeklyDayMode = mode;
            const u = document.getElementById('weeklyModeUniform'); if(u) { if(mode==='uniform'){if(!u.classList.contains('active'))u.classList.add('active');}else{u.classList.remove('active');} }
            const c = document.getElementById('weeklyModeCustom'); if(c) { if(mode==='custom'){if(!c.classList.contains('active'))c.classList.add('active');}else{c.classList.remove('active');} }
            const us = document.getElementById('weeklyUniformSection'); if(us && us.style.display !== (mode==='uniform'?'flex':'none')) us.style.display = mode==='uniform' ? 'flex' : 'none';
            const cs = document.getElementById('weeklyCustomSection'); if(cs && cs.style.display !== (mode==='custom'?'block':'none')) cs.style.display = mode==='custom' ? 'block' : 'none';
        }

        function readWeeklyDayTargetsFromUI() {
            const targets = [1,1,1,1,1,1,1];
            if (weeklyDayMode === 'uniform') {
                const val = parseInt(document.getElementById('weeklyUniformTargetInput').value, 10);
                const v = isNaN(val) || val < 1 ? 1 : val;
                return targets.map(() => v);
            } else {
                for (let i = 0; i < 7; i++) {
                    let val = parseInt(document.getElementById(`weeklyTargetDay-${i}`).value, 10);
                    targets[i] = isNaN(val) || val < 1 ? 1 : val;
                }
                return targets;
            }
        }

        let currentMonthTab = 'calendar';

        function switchMonthTab(tab) {
            currentMonthTab = tab;
            document.getElementById('tabCalendar').classList.toggle('active', tab === 'calendar');
            document.getElementById('tabGraph').classList.toggle('active', tab === 'graph');
            const tabComp = document.getElementById('tabComparison');
            if (tabComp) tabComp.classList.toggle('active', tab === 'comparison');
            document.getElementById('calendarView').style.display = tab === 'calendar' ? 'block' : 'none';
            document.getElementById('graphView').style.display = tab === 'graph' ? 'block' : 'none';
            const compView = document.getElementById('comparisonView');
            if (compView) compView.style.display = tab === 'comparison' ? 'block' : 'none';
            if (tab === 'graph') renderMonthGraph();
            if (tab === 'comparison') renderComparisonView();
        }
