        // ---- תיקון 5: הסרת hebrewDays הכפול מתוך renderMonthGraph ----
        // hebrewDays כבר מוגדר בתחילת הקובץ — לא צריך להגדיר שוב כאן
        function renderMonthGraph() {
            const habit = habits.find(h => h.id === selectedHabitIdForView);
            if (!habit) return;

            const comps = getHebrewDateComponents(browsingDatePointer);
            const history = habit.history && habit.history[comps.key] ? habit.history[comps.key] : [];
            const firstDayDate = getGregorianStartForMonthKey(comps.key);
            const totalDays = calculateDaysInBrowsingMonth(browsingDatePointer);

            // חתוך ימים עתידיים אם זה החודש הנוכחי
            const _isCurrentMonth = (comps.key === actualCurrentMonthKey);
            const activeDaysCount = _isCurrentMonth ? Math.min(currentHebrewDayIndex + 1, totalDays) : totalDays;

            const canvas = document.getElementById('monthGraphCanvas');
            const dpr = window.devicePixelRatio || 1;
            const W = canvas.offsetWidth || 600;
            const H = 280;
            canvas.width = W * dpr;
            canvas.height = H * dpr;
            canvas.style.width = W + 'px';
            canvas.style.height = H + 'px';
            const ctx = canvas.getContext('2d');
            ctx.scale(dpr, dpr);
            ctx.clearRect(0, 0, W, H);

            const points = [];
            let level = 0;

            for (let i = 0; i < activeDaysCount; i++) {
                const dow = (firstDayDate.getDay() + i) % 7;
                const status = history[i];
                const target = getTargetForDay(habit, dow);
                const isActive = habit.workdays && habit.workdays[dow];

                const isDone = typeof status === 'number' && status >= target;
                const isPartial = typeof status === 'number' && status > 0 && status < target;
                const isMiss = status === 'N';
                const isSkip = status === 'Z';

                if (isSkip || status === "" || status === undefined) {
                    points.push({ day: i + 1, level, type: 'unchanged' });
                } else if (isDone) {
                    level += 1;
                    points.push({ day: i + 1, level, type: 'v' });
                } else if (isPartial) {
                    level += status / target;
                    points.push({ day: i + 1, level, type: 'partial' });
                } else if (isMiss) {
                    level -= 1;
                    points.push({ day: i + 1, level, type: 'x' });
                } else {
                    points.push({ day: i + 1, level, type: 'unchanged' });
                }
            }

            if (points.length === 0) return;
           
            const actualMax = Math.max(...points.map(p => p.level));
            const actualMin = Math.min(...points.map(p => p.level));
            const padding = Math.max(1, (actualMax - actualMin) * 0.2) || 1;
            const minLevel = Math.min(0, actualMin - padding * 0.5);
            const maxLevel = Math.max(actualMax + padding, actualMin + 2);
            const range = maxLevel - minLevel || 1;

            const padL = 44, padR = 44, padT = 20, padB = 30;
            const gW = W - padL - padR;
            const gH = H - padT - padB;

            const toX = (day) => padL + ((day - 1) / (activeDaysCount - 1 || 1)) * gW;
            const toY = (lv) => padT + gH - ((lv - minLevel) / range) * gH;

            const zeroY = toY(0);
            ctx.strokeStyle = themeColor('--color-outline-variant');
            ctx.lineWidth = 1;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(padL, zeroY);
            ctx.lineTo(padL + gW, zeroY);
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.fillStyle = themeColor('--color-on-surface-variant');
            ctx.font = '11px sans-serif';
            ctx.textAlign = 'right';
            [0, Math.round(maxLevel / 2), maxLevel].forEach(lv => {
                const y = toY(lv);
                ctx.fillText(Math.round(lv), padL - 6, y + 4);
            });

            ctx.textAlign = 'center';
            // תיקון 5: משתמשים ב-hebrewDays הגלובלי, לא מגדירים מקומי
            for (let i = 0; i < activeDaysCount; i += 5) {
                ctx.fillStyle = themeColor('--color-on-surface-variant');
                ctx.fillText(hebrewDays[i], toX(i + 1), H - padB + 16);
            }

            ctx.beginPath();
            ctx.lineWidth = 2.5;
            points.forEach((p, idx) => {
                const x = toX(p.day);
                const y = toY(p.level);
                if (idx === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            });
            ctx.strokeStyle = themeColor('--habit-success');
            ctx.stroke();

            points.forEach(p => {
                if (p.type === 'unchanged') return;
                const x = toX(p.day);
                const y = toY(p.level);
                ctx.beginPath();
                ctx.arc(x, y, 3.5, 0, Math.PI * 2);
                ctx.fillStyle = p.type === 'v' ? themeColor('--habit-success') : p.type === 'partial' ? themeColor('--surface-warning') : themeColor('--color-error');
                ctx.fill();
            });

            // Tooltip on hover
            canvas._graphPoints = points.map(p => ({ x: toX(p.day), y: toY(p.level), level: p.level, day: p.day, type: p.type }));
            canvas._graphToX = toX;
            canvas._graphToY = toY;
            canvas._graphActiveDays = activeDaysCount;

            if (!canvas._tooltipListenerAdded) {
                canvas._tooltipListenerAdded = true;
                let _tooltip = null;

                canvas.addEventListener('mousemove', function(e) {
                    const rect = canvas.getBoundingClientRect();
                    const mx = e.clientX - rect.left;
                    const my = e.clientY - rect.top;
                    const pts = canvas._graphPoints || [];
                    let closest = null, minDist = Infinity;
                    pts.forEach(p => {
                        const dist = Math.abs(p.x - mx);
                        if (dist < minDist && dist < 20) { minDist = dist; closest = p; }
                    });
                    if (!_tooltip) {
                        _tooltip = document.createElement('div');
                        _tooltip.style.cssText = 'position:fixed; background:var(--color-inverse-surface); color:var(--color-on-surface); padding:4px 10px; border-radius: var(--radius); font-size:var(--text-meta); font-weight:600; pointer-events:none; z-index:9999; white-space:nowrap; box-shadow:0 2px 8px color-mix(in srgb, var(--color-shadow) 25%, transparent)';
                        document.body.appendChild(_tooltip);
                        canvas._tooltip = _tooltip;
                    }
                    if (closest) {
                        _tooltip.textContent = `יום ${closest.day}: ${Math.round(closest.level * 10) / 10}`;
                        _tooltip.style.display = 'block';
                        const tipW = _tooltip.offsetWidth || 80;
                        const leftPos = (e.clientX + 12 + tipW > window.innerWidth) ? (e.clientX - tipW - 12) : (e.clientX + 12);
                        _tooltip.style.left = leftPos + 'px';
                        _tooltip.style.top = (e.clientY - 28) + 'px';
                    } else {
                        _tooltip.style.display = 'none';
                    }
                });

                canvas.addEventListener('mouseleave', function() {
                    if (canvas._tooltip) canvas._tooltip.style.display = 'none';
                });
            }
        }
        // ---- סיום תיקון 5 ----

        // קנבס לא מכיר משתני CSS — קוראים את צבע הערכה הנוכחי
        function themeColor(name) {
            const probe = document.createElement('span');
            probe.style.color = `var(${name})`;
            document.body.appendChild(probe);
            const value = getComputedStyle(probe).color;
            probe.remove();
            return value || 'gray';
        }

        // אדום ← כתום ← ירוק, לפי צבעי הערכה (שגיאה ← אזהרה ← ראשי)
        function getSpectrumColor(pct) {
            const clamp = Math.max(0, Math.min(100, pct));
            if (clamp <= 50) return `color-mix(in srgb, var(--surface-warning) ${Math.round(clamp * 2)}%, var(--color-error))`;
            return `color-mix(in srgb, var(--habit-success) ${Math.round((clamp - 50) * 2)}%, var(--surface-warning))`;
        }

        function getRelativeSpectrumColor(pct, minPct, maxPct) {
            if (maxPct === minPct) return getSpectrumColor(pct);
            const normalized = ((pct - minPct) / (maxPct - minPct)) * 100;
            return getSpectrumColor(normalized);
        }

        function formatHebrewShort(date) {
            try {
                const comps = getHebrewDateComponents(date);
                const firstDay = getFirstHebrewDayDate(date);
                const dayIdx = daysBetween(firstDay, date);
                const dayLetter = hebrewDays[dayIdx] || '';
                return `${dayLetter}' ${comps.month}`;
            } catch(e) { return ''; }
        }
        function renderComparisonView() {
            const habit = habits.find(h => h.id === selectedHabitIdForView);
            const container = document.getElementById('comparisonList');
            if (!habit || !container) return;
            container.innerHTML = '';

            const emptyMsg = (text) => {
                container.innerHTML = `<div style="text-align:center; color:${getMutedTextColor()}; padding: 24px; font-size: 0.8125rem">${text}</div>`;
            };

            const renderRow = (label, pct, minPct, maxPct) => {
                const row = document.createElement('div');
                row.style.cssText = `display:flex; justify-content:space-between; align-items:center; padding:11px 16px; border-radius: var(--radius); ${getNeutralPanelStyle()}`;
                row.innerHTML = `<span style="font-size:0.8125rem; color:${getMutedTextColor()}; font-weight:600">${esc(label)}</span><span style="font-size:var(--text-body); font-weight:700; color:${getRelativeSpectrumColor(pct, minPct, maxPct)}">${pct}%</span>`;
                container.appendChild(row);
            };

            if (habit.type === 'weekly') {
                const compModeW = window._comparisonModeWeekly || 'weeks';
                const toggleBarW = document.createElement('div');
                toggleBarW.style.cssText = 'display:flex; gap:8px; margin-bottom:12px; justify-content:center';
                const btnW = document.createElement('button');
                btnW.textContent = 'שבועות';
                btnW.style.cssText = `padding:4px 14px; border-radius: var(--radius); border:1.5px solid ${compModeW==='weeks'?'var(--color-primary)':'var(--color-outline-variant)'}; background:${compModeW==='weeks'?'var(--color-primary-container)':'transparent'}; color:${compModeW==='weeks'?'var(--color-primary)':'var(--color-on-surface-variant)'}; font-size:var(--text-meta); font-weight:600; cursor:pointer`;
                btnW.onclick = () => { window._comparisonModeWeekly = 'weeks'; renderComparisonView(); };
                const btnM = document.createElement('button');
                btnM.textContent = 'חודשים';
                btnM.style.cssText = `padding:4px 14px; border-radius: var(--radius); border:1.5px solid ${compModeW==='months'?'var(--color-primary)':'var(--color-outline-variant)'}; background:${compModeW==='months'?'var(--color-primary-container)':'transparent'}; color:${compModeW==='months'?'var(--color-primary)':'var(--color-on-surface-variant)'}; font-size:var(--text-meta); font-weight:600; cursor:pointer`;
                btnM.onclick = () => { window._comparisonModeWeekly = 'months'; renderComparisonView(); };
                toggleBarW.appendChild(btnW);
                toggleBarW.appendChild(btnM);
                container.appendChild(toggleBarW);

                const rows = [];
                if (compModeW === 'weeks') {
                    const today = otzToday(); today.setHours(0,0,0,0);
                    let sunday = getSundayOfWeek(today);
                    for (let i = 0; i < 12; i++) {
                        const { doneScore, activeDays, remainingActive, weeklyFreq, anyActionTaken } = getWeeklyStatsForWeekByDate(habit, sunday);
                        if (activeDays > 0 && anyActionTaken) {
                            let pctVal = (doneScore + remainingActive) >= weeklyFreq ? 100 : Math.round(((doneScore + remainingActive) / weeklyFreq) * 100);
                            const weekEnd = addDays(sunday, 6);
                            rows.push({ label: `${formatHebrewShort(sunday)} — ${formatHebrewShort(weekEnd)}`, pct: pctVal });
                        }
                        sunday = addDays(sunday, -7);
                    }
                } else {
                    // מהחדש לישן לפי תאריך, לא לפי סדר השמירה
                    const monthStart = key => {
                        const d = getGregorianStartForMonthKey(key);
                        return getHebrewDateComponents(d).key === key ? d.getTime() : 0;
                    };
                    const sortedMonths = Object.keys(habit.history || {})
                        .map(key => ({ key, time: monthStart(key) }))
                        .sort((a, b) => b.time - a.time)
                        .map(m => m.key);
                    for (const monthKey of sortedMonths) {
                        const stats = calculateStatsForMonth(habit, monthKey);
                        if (stats.text !== '-') rows.push({ label: monthKey, pct: stats.pct });
                        if (rows.length === 12) break; // חודשים ריקים / אונס בלבד לא תופסים מקום
                    }
                }

                if (rows.length === 0) { emptyMsg('אין עדיין נתונים להשוואה'); return; }
                const pcts = rows.map(r => r.pct);
                const minPct = Math.min(...pcts), maxPct = Math.max(...pcts);
                rows.forEach(r => renderRow(r.label, r.pct, minPct, maxPct));

            } else {
                let cursor = otzToday();
                const rows = [];
                for (let i = 0; i < 12; i++) {
                    const comps = getHebrewDateComponents(cursor);
                    const stats = calculateStatsForMonth(habit, comps.key);
                    if (stats.text !== '-') {
                        rows.push({ label: comps.key, pct: stats.pct });
                    }
                    const firstDay = getGregorianStartForMonthKey(comps.key);
                    cursor = addDays(firstDay, -1);
                }
                if (rows.length === 0) { emptyMsg('אין עדיין נתונים להשוואה'); return; }
                const pcts = rows.map(r => r.pct);
                const minPct = Math.min(...pcts), maxPct = Math.max(...pcts);
                rows.forEach(r => renderRow(r.label, r.pct, minPct, maxPct));
            }
        }


