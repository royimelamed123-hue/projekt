        // ---- קישור הרגל לספר באוצריא ----
        let _editedBookLink = null;

        // התחלה של כל פרשה: שם, פרק, פסוק
        const PARASHOT = {
            'בראשית': [['בראשית',1,1],['נח',6,9],['לך לך',12,1],['וירא',18,1],['חיי שרה',23,1],['תולדות',25,19],['ויצא',28,10],['וישלח',32,4],['וישב',37,1],['מקץ',41,1],['ויגש',44,18],['ויחי',47,28]],
            'שמות': [['שמות',1,1],['וארא',6,2],['בא',10,1],['בשלח',13,17],['יתרו',18,1],['משפטים',21,1],['תרומה',25,1],['תצוה',27,20],['כי תשא',30,11],['ויקהל',35,1],['פקודי',38,21]],
            'ויקרא': [['ויקרא',1,1],['צו',6,1],['שמיני',9,1],['תזריע',12,1],['מצורע',14,1],['אחרי מות',16,1],['קדושים',19,1],['אמור',21,1],['בהר',25,1],['בחוקותי',26,3]],
            'במדבר': [['במדבר',1,1],['נשא',4,21],['בהעלותך',8,1],['שלח לך',13,1],['קרח',16,1],['חקת',19,1],['בלק',22,2],['פינחס',25,10],['מטות',30,2],['מסעי',33,1]],
            'דברים': [['דברים',1,1],['ואתחנן',3,23],['עקב',7,12],['ראה',11,26],['שופטים',16,18],['כי תצא',21,10],['כי תבוא',26,1],['נצבים',29,9],['וילך',31,1],['האזינו',32,1],['וזאת הברכה',33,1]]
        };

        function hebrewNumber(n) {
            let out = '';
            for (const [value, letter] of [[400,'ת'],[300,'ש'],[200,'ר'],[100,'ק']]) while (n >= value) { out += letter; n -= value; }
            if (n === 15) return out + 'טו';
            if (n === 16) return out + 'טז';
            if (n >= 10) { out += 'יכלמנסעפצ'[Math.floor(n / 10) - 1]; n %= 10; }
            if (n) out += 'אבגדהוזחט'[n - 1];
            return out;
        }

        function findParasha(name) {
            // מתעלמים מכתיב מלא/חסר; בפרשיות מחוברות פותחים את הראשונה
            const norm = t => String(t).replace(/^פרשת /, '').replace(/[וי\s'"׳״]/g, '');
            const first = norm(String(name).split(/[-–־]/)[0]);
            for (const book in PARASHOT) {
                const hit = PARASHOT[book].find(p => norm(p[0]) === first || (p[0] === 'שלח לך' && first === norm('שלח')));
                if (hit) return { book, ref: `${hebrewNumber(hit[1])}:${hebrewNumber(hit[2])}` };
            }
            return null;
        }

        async function bookCall(method, params) {
            const res = await callWithRetry(method, params);
            if (!res || !res.success) throw new Error(method);
            return res.data;
        }

        async function openHabitBook(habitId, event) {
            event?.stopPropagation();
            const link = habits.find(h => h.id === habitId)?.bookLink;
            if (!link || !HAS_OTZARIA) return;
            try {
                if (link.type === 'dafYomi' || link.type === 'parasha') {
                    const date = otzToday();
                    const iso = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('-');
                    const day = await bookCall('calendar.getJewishDate', { date: iso });
                    if (link.type === 'dafYomi') {
                        await bookCall('reader.openBookAtRef', { bookId: day.dafYomi.masechet, ref: `דף ${hebrewNumber(day.dafYomi.daf)}` });
                    } else {
                        const parasha = findParasha(day.parasha);
                        if (!parasha) throw new Error('parasha');
                        await bookCall('reader.openBookAtRef', { bookId: parasha.book, ref: parasha.ref });
                    }
                } else if (link.ref) {
                    await bookCall('reader.openBookAtRef', { bookId: link.bookId, ref: link.ref });
                } else {
                    const history = await bookCall('history.list', { limit: 200, allWorkspaces: true });
                    const last = (history || []).find(item => item.bookId === link.bookId);
                    await bookCall('reader.openBook', { bookId: link.bookId, index: last?.index || 0 });
                }
                addBookProgress(habitId); // רק אם הספר נפתח בהצלחה
            } catch (e) {
                Promise.resolve(Otzaria.call('ui.showError', { message: 'לא הצלחתי לפתוח את הספר' })).catch(() => {});
            }
        }

        // ---- בחירת הספר במסך ההוספה/עריכה ----
        function loadBookLinkUI(habit) {
            _editedBookLink = habit?.bookLink ? { ...habit.bookLink } : null;
            document.getElementById('bookLinkType').value = _editedBookLink?.type || '';
            document.getElementById('bookSearchInput').value = '';
            document.getElementById('bookSearchResults').innerHTML = '';
            document.getElementById('bookRefInput').value = _editedBookLink?.ref || '';
            document.getElementById('bookPlace').value = _editedBookLink?.ref ? 'ref' : 'last';
            refreshBookLinkUI();
            document.getElementById('bookRefStatus').textContent = '';
        }

        function refreshBookLinkUI() {
            const isBook = document.getElementById('bookLinkType').value === 'book';
            document.getElementById('bookPickArea').style.display = isBook ? '' : 'none';
            document.getElementById('bookChosen').textContent = _editedBookLink?.bookId ? `נבחר: ${_editedBookLink.title}` : 'לא נבחר ספר';
            document.getElementById('bookRefInput').style.display = document.getElementById('bookPlace').value === 'ref' ? '' : 'none';
        }

        let _bookSearchId = 0;
        async function searchBooks() {
            const query = document.getElementById('bookSearchInput').value.trim();
            const list = document.getElementById('bookSearchResults');
            const searchId = ++_bookSearchId;
            if (query.length < 2 || !HAS_OTZARIA) { list.innerHTML = ''; return; }
            let books = [];
            try { books = await bookCall('library.findBooks', { query, limit: 8 }); } catch (e) {}
            if (searchId !== _bookSearchId) return;
            list.innerHTML = '';
            (books || []).forEach(book => {
                const item = document.createElement('div');
                item.className = 'type-radio-btn';
                item.textContent = book.title;
                item.onclick = () => {
                    _editedBookLink = { type: 'book', bookId: book.bookId, title: book.title };
                    list.innerHTML = '';
                    refreshBookLinkUI();
                    validateBookPlace();
                };
                list.appendChild(item);
            });
        }

        // בודק מול אוצריא שהמקום שהוקלד קיים בספר. לא חוסם שמירה
        let _placeCheckId = 0;
        async function validateBookPlace() {
            const status = document.getElementById('bookRefStatus');
            const place = document.getElementById('bookRefInput').value.trim();
            const checkId = ++_placeCheckId;
            status.textContent = '';
            if (!place || !_editedBookLink?.bookId || !HAS_OTZARIA) return;
            await new Promise(resolve => setTimeout(resolve, 600)); // מחכים שהמשתמש יסיים להקליד
            if (checkId !== _placeCheckId) return;
            let hit = null;
            try {
                const found = await bookCall('library.resolveRef', { ref: `${_editedBookLink.title} ${place}`, limit: 5 });
                hit = (found || []).find(item => item.bookId === _editedBookLink.bookId);
            } catch (e) { return; } // אי אפשר לבדוק — לא מציגים כלום
            if (checkId !== _placeCheckId) return;
            status.textContent = hit ? `נמצא: ${hit.reference}` : 'המקום לא נמצא בספר';
            status.style.color = hit ? 'var(--color-primary)' : 'var(--color-error, #b3261e)';
        }

        function readBookLinkUI() {
            const type = document.getElementById('bookLinkType')?.value;
            if (type === 'dafYomi' || type === 'parasha') return { type };
            if (type !== 'book' || !_editedBookLink?.bookId) return null;
            const ref = document.getElementById('bookPlace').value === 'ref' ? document.getElementById('bookRefInput').value.trim() : '';
            return { type, bookId: _editedBookLink.bookId, title: _editedBookLink.title, ref };
        }
