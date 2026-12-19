# Milestone 8: המנהל הנוסף מקבל מייל ויכול לאשר

תוכנית מ-19.12.2026. **אושרה** ב-19.12.2026 עם ארבע ההמלצות.

## המטרה
המנהל הנוסף (Additional Manager, שדה אופציונלי) מקבל את מייל הבקשה, רואה אותה במסך המנהל ויכול לאשר או לדחות. **ההחלטה הראשונה קובעת.**

## החלטות לאישורך
| # | שאלה | המלצה | חלופה |
|---|---|---|---|
| 1 | הכתובת הנוספת זהה למנהל המאשר? | **לחסום** (בטופס ובמסד) | להתיר, ולשלוח מייל אחד |
| 2 | הכתובת הנוספת אינה חשבון של מנהל? | **להתיר**, כמו במנהל המאשר, ולכתוב ליד השדה שרק מנהל יוכל להחליט | לבדוק במסד ולחסום את ההגשה (חושף לעובד מי מנהל) |
| 3 | לרשום מי החליט (עמודה `decided_by`)? | **כן**, המסד ממלא אותה. בלי זה מייל הדחייה יגיד למאשר "דחית" גם כשהאחר דחה | בלי עמודה, ונוסח מייל ניטרלי |
| 4 | להודיע למנהל השני אחרי החלטה? | **כן**, מייל קצר "כבר הוחלט, אין צורך בפעולה", באישור ובדחייה | לא לשלוח |

התוכנית להלן מניחה את ארבע ההמלצות.

## 1. מסד (`sql/10_milestone8.sql`, וגם `sql/01_schema.sql` להתקנה חדשה)
- עמודה `decided_by text`. הטריגר `stamp_request_decision` ממלא אותה מהאימייל של המשתמש המחובר, רק כשהסטטוס משתנה. הדפדפן לא יכול לכתוב אותה.
- `requests_insert`: מוסיפים `decided_by is null`.
- `requests_select`: מנהל רואה גם בקשה שבה `senior_manager_email` הוא שלו.
- `requests_update_manager`: `manager_email` **או** `senior_manager_email`. נשארים: תפקיד manager, רק `pending`, רק עד סוף החלון, ומוסיפים במפורש "לא הבקשה שלו".
- אילוץ: `senior_manager_email is distinct from manager_email`. לפניו מנקים שורות קיימות כפולות (`senior_manager_email = null`), בלי מייל ובלי שינוי סטטוס.
- "הראשון קובע": העדכון מותנה ב-`pending`. השני מקבל 0 שורות והודעה "already decided" (כבר קיימת).

**בדיקות** (`sql/11_milestone8_tests.sql`, בסגנון `04`, עצמאי ומבטל את עצמו, כדי שיעבוד גם אחרי Reset):
- המנהלת הנוספת רואה, מאשרת, ודוחה עם הערה.
- החלטה שנייה (של כל אחד מהשניים) לא נרשמת.
- אחרי סוף החלון אין החלטה.
- מנהל שאינו אחד מהשניים לא רואה ולא מחליט.
- עובד שהוזן כמנהל נוסף לא רואה ולא מחליט.
- מנהל לא מחליט על הבקשה של עצמו.
- `decided_by` נכון, ואי אפשר לכתוב אותו מהדפדפן או בהגשה.
- אילוץ הכפילות.

## 2. מסך המנהל (`manager.html`, `js/pages/manager.js`)
- מציגים בקשות שבהן המחובר הוא המנהל המאשר או הנוסף.
- עמודה **"Your role"** במקום "Additional approving manager": `Approving manager` או `Additional manager`, ומתחת האימייל של המנהל השני (אם יש).
- כיתוב: "Requests where you are the approving or additional manager, in a window that has not ended. The first decision counts."
- הודעת תפקיד שגוי: "This screen is for managers."
- `js/mock-client.js` (מצב דמו מקומי) מתעדכן לאותן הרשאות.

## 3. מסך העובד
- `employee.html`: מתחת לשדה: "Optional. This person also gets the request and can approve or reject it (manager accounts only). The first decision counts."
- מסך האישור: "Additional manager:" בלי "(backup)", ו-"Request sent to" מציג את שניהם.
- `js/pages/employee.js` ו-`lib/rules.js`: שגיאה "Enter a different person from your approving manager.", ובדיקה ב-`tests/acceptance.mjs`.

## 4. n8n
**W1:** מייל למאשר (כמו היום), ומייל נוסף למנהל הנוסף: "You were named as additional manager... the first decision counts".
**W2:** מייל לעובד ולמאשר הדוחה כמו היום, לפי `decided_by`. המנהל השני מקבל "Already approved/rejected, no action needed".
בשני הקבצים: שורה ל-`michal.carmel@flexication.test` ב-"Test addresses". בריפו נשאר `REPLACE_WITH_TEST_INBOX`. מוסיפים בדיקות ל-`tests/n8n-export.mjs`.

### עדכון ה-workflow החי (אחרי הבנייה)
אני מעתיק לך כל קטע ללוח.
1. W1, צומת **Test addresses**: **להוסיף שורה אחת בלבד** למיכל עם תיבת הבדיקה שלך. לא להדביק את כל הקוד, כדי לא למחוק את התיבות שמילאת.
2. W1, צומת **Build email**: Ctrl+A, להדביק את הקוד החדש.
3. ללחוץ **Publish**.
4. לחזור על 1 עד 3 ב-W2.

## 5. מסמכים
`spec/PRD.md` (תפקידים, FR-08, FR-22, FR-23, הנחה 13), `spec/ARCHITECTURE.md` (טבלה, SQL, W1, W2), `spec/MILESTONES.md` (שורת "גיבוי בלבד" ו-Milestone 8), `n8n/README.md`.

## סדר ביצוע
1. **בנייה:** SQL, מסכים, n8n, בדיקות מקומיות (`acceptance`, `n8n-export`, `a11y`).
2. **את, Supabase:** להריץ `10` ואז `11` (כל השורות PASS). המסך הקיים ממשיך לעבוד.
3. **דחיפה** (באישורך), כולל הערת הסגירה של מיילסטון 7. לינק: https://haiyael8.github.io/flexication/
4. **את, n8n:** לפי השלבים למעלה.
5. **בדיקה:** עובד מגיש עם דויד ומיכל, שני מיילים. מיכל רואה "Additional manager" ומאשרת. העובד מקבל מייל, דויד מקבל "כבר הוחלט", ואצלו הבקשה נעלמת. חוזרים עם דחייה של דויד.

בין שלב 3 ל-4 המנהל הנוסף כבר יכול לאשר, אבל עדיין לא מקבל מייל.

## מחוץ להיקף
תזכורות (W3), הצגת `decided_by` בדו"ח HR, אימות כתובות מנהלים מול טבלת העובדים.

## סטטוס בנייה (19.12.2026)
נבנה, ולא נעשה commit או push. עוברים: `acceptance`, `n8n-export`, `a11y`. נבדק בדפדפן על עותק זמני עם נתוני דמה: אישור של המנהלת הנוספת, חסימת כתובת כפולה ומסך האישור. SQL `10` הורץ ב-Supabase ובדיקות `11` עברו (כולן PASS, 19.12.2026). הבא: דחיפה באישור, ואז n8n.
