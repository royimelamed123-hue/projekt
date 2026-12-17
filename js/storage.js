
        // ---- Otzaria Storage helpers (fallback ל-localStorage אם לא בסביבת אוצריא) ----
        // קריאה ל-SDK שמנסה שוב כשחורגים ממגבלת הקצב (כ-100 קריאות בשנייה)
        async function callWithRetry(method, params) {
            let res;
            for (let attempt = 0; attempt < 5; attempt++) {
                try {
                    res = await Otzaria.call(method, params);
                } catch (e) {
                    if (!String((e && (e.code || e.message)) || '').includes('rate_limited')) throw e;
                    res = { success: false, error: { code: 'error.rate_limited' } };
                }
                const limited = res && res.success === false && res.error && res.error.code === 'error.rate_limited';
                if (!limited) return res;
                await new Promise(resolve => setTimeout(resolve, 80 * (attempt + 1)));
            }
            return res;
        }

        // מפתחות שקריאתם נכשלה: לא כותבים אליהם, כדי לא לדרוס מידע קיים בריק
        const _failedReads = new Set();
        let _lastStorageWarning = 0;

        function warnStorage(message) {
            if (Date.now() - _lastStorageWarning < 60000) return;
            _lastStorageWarning = Date.now();
            Promise.resolve(Otzaria.call('ui.showError', { message })).catch(() => {});
        }

        async function storageGet(key) {
            if (HAS_OTZARIA) {
                for (let attempt = 0; attempt < 2; attempt++) {
                    try {
                        const res = await Otzaria.call('storage.get', { key });
                        if (res && res.success) {
                            _failedReads.delete(key);
                            return res.data;
                        }
                    } catch(e) {}
                }
                _failedReads.add(key);
                warnStorage('טעינת הנתונים נכשלה. שינויים לא יישמרו, כדי לא למחוק את הקיים. סגור את התוסף ופתח שוב.');
                return null;
            }
            try { return JSON.parse(localStorage.getItem(key)); } catch(e) { return null; }
        }

        async function storageSet(key, value) {
            if (HAS_OTZARIA) {
                if (_failedReads.has(key)) {
                    warnStorage('השינוי לא נשמר, כי טעינת הנתונים נכשלה. סגור את התוסף ופתח שוב.');
                    return false;
                }
                let ok = false;
                try { const res = await Otzaria.call('storage.set', { key, value }); ok = !!(res && res.success); } catch(e) {}
                if (!ok) warnStorage('השמירה נכשלה. השינוי האחרון לא נשמר.');
                return ok;
            }
            localStorage.setItem(key, JSON.stringify(value));
            return true;
        }

        // Sync wrapper לשמירה (נקרא מ-saveToStorage שאינה async)
        function storageSaveAsync(key, value) {
            return storageSet(key, value).catch(e => { console.error('storage save error', e); return false; });
        }

        let habits = [];
        
        let mainScreenDatePointer = new Date();

        let currentHebrewDayIndex = 0; 
        let actualCurrentMonthKey = ""; 
        let actualCurrentMonthName = "";
        let currentDayOfWeek = 0; 
        let currentLetterDayOnly = ""; 
        
        let selectedHabitIdForView = null;
        let browsingDatePointer = new Date(); 
        let modalSelectedDayIndex = null; 

        const ACCESS_LOCK_STORAGE_KEY = 'otzarya_access_lock';

        function getDefaultAccessLockConfig() {
            return {
                enabled: false,
                passwordHash: '',
                lockMode: 'onStart'  // 'onStart' | 'always' | 'none'
            };
        }

        let accessLockConfig = getDefaultAccessLockConfig(); // יטען אסינכרונית ב-boot
        let isAppUnlocked = true; // יעודכן אחרי טעינת config
        let accessLockUiReady = false;

        let isModalEditMode = false;
        let configSelectedType = 'weekly'; 
        let configSelectedWeekdays = [true, true, true, true, true, true, true]; 

        // ---- מטמון סטטיסטיקות (תיקון 4: ביצועים) ----
        // שומר תוצאות חישוב כדי לא לחשב מחדש בכל לחיצה
        const statsCache = new Map();

        function getStatsCacheKey(habitId, monthKey) {
            return `${habitId}::${monthKey}`;
        }

        function invalidateStatsCache(habitId) {
            // מחיקת כל הרשומות של הרגל זה מהמטמון
            for (const key of statsCache.keys()) {
                if (key.startsWith(habitId + '::')) {
                    statsCache.delete(key);
                }
            }
            totalAvgCache.delete(habitId);
        }

        function invalidateAllStatsCache() {
            statsCache.clear();
            totalAvgCache.clear();
        }
        // ---- סיום מטמון ----

        const totalAvgCache = new Map();
        // ---- סיום מטמון כבד ----
