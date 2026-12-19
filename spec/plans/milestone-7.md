# Milestone 7: מסך "Demo control" (תוכנית)

סטטוס: התוכנית אושרה ב-17.12.2026. נבנה ונדחף (f3e0f55, תיקוני באנר ומסך אישורים 470a2c9, e8532ac). **אושר ונסגר ב-19.12.2026.** תאריך תכנון: 17.12.2026. דגם: Sonnet (לפי `CLAUDE.md`).

## מטרה
מנהלת ההדגמה (המשתמשת עצמה) מציגה את המוצר בלי סיסמאות ובלי "שריפת" משתמשים. שני כלים בלבד:
1. **Sign in as**: כניסה אחת שלה, ואז לחיצה אחת על משתמש דמו פותחת את המסך האמיתי שלו, עם חזרה ל-"Back to demo control".
2. **Reset demo data**: מחזיר את נתוני ההדגמה למצב התחלתי, כך שכל משתמש יכול להגיש שוב.

מחוץ להיקף: "Manage demo users" (תוחלט בהמשך).

## אימות מול המסמכים של Supabase
זרימה מאומתת (דיונים ב-GitHub של Supabase): בשרת `auth.admin.generateLink({ type: 'magiclink', email })` מחזיר `properties.hashed_token` (בלי לשלוח מייל). בדפדפן `sb.auth.verifyOtp({ token_hash, type: 'magiclink' })` פותח **סשן אמיתי** של המשתמש. לכן RLS פועל בלי שינוי.
- נמצא מקור שבו הקישור האחרון לכל משתמש הוא היחיד שתקף. לא מפריע לנו (קישור חדש בכל לחיצה, נצרך מיד).
- `redirect_to` לא נשלח.
- **לא אומת:** האם מפתח `sb_secret_...` מתקבל כ-`apikey` בלבד בנקודת הקצה `/auth/v1/admin/generate_link`. ב-`n8n/README.md` יש הערה דומה. הקוד ישלח את המפתח גם ב-`apikey` וגם ב-`Authorization: Bearer`, ואם נכשל נבדוק בהרצה.

## החלטות עיצוב (להמלצתי: כולן כפי שכתוב)
**1. מי המנהלת (admin).** משתנה סביבה `ADMIN_EMAILS` ב-Vercel (אימייל אחד או יותר, מופרדים בפסיק). החשבון שלה נוצר ב-Supabase Auth (Add user, Auto Confirm) והיא בוחרת סיסמה. **אין לו שורה ב-`employees`**, כך שאין לו שום הרשאה לנתוני המוצר, והוא לא עובר את `initProtectedPage`. הפונקציה בודקת את ה-JWT מול Supabase (`/auth/v1/user`, כמו ב-`api/ask.js`) ואז משווה את האימייל לרשימה.

**2. כניסה למסך.** `demo.html` עם טופס כניסה משלו (לא מקושר מדף הכניסה הציבורי; היא שומרת את הכתובת). אם הפונקציה עונה 403, המסך מתנתק ואומר "No permission".

**3. Sign in as.** `api/demo.js`, פעולה `list`: מחזירה את משתמשי הדמו (שם, תפקיד, אימייל) מהטבלה `employees` שנקראת עם המפתח הסודי, **רק כתובות `@flexication.test`**. פעולה `switch` עם `email`: הפונקציה בודקת (א) שהקורא הוא admin, (ב) שהאימייל מסתיים ב-`@flexication.test`, (ג) שיש לו שורה ב-`employees`, (ד) שאינו ברשימת ה-admin. אז `generateLink` ומחזירה `token_hash`. **אין שום נתיב בפונקציה שמייצר כניסה ל-admin או לכתובת אמיתית.** הדפדפן קורא `verifyOtp` וממשיך לדף התפקיד (`ROLE_PAGE`).

**4. חזרה ל-admin (ההחלטה הרגישה).** ההצעה: **לשמור את סשן ה-admin בדפדפן בלבד**, ב-`sessionStorage` (נמחק עם סגירת הלשונית), לפני המעבר. הכפתור "Back to demo control" מחזיר אותו ב-`sb.auth.setSession(...)` וחוזר ל-`demo.html`. יתרונות: אין צורך בנתיב שרת שמכניס admin, אין משתנה סביבה נוסף, והשרת אף פעם לא מנפיק כניסה ל-admin. חסרונות: טוקן ה-admin נמצא בדפדפן באותה לשונית, כמו כל סשן של supabase-js, ובמשתמש דמו עם XSS הוא נחשף. מקובל לאפליקציית הדגמה, והאתר לא מכניס HTML גולמי (`el()` עם `textContent`). אם הטוקן פג, "Back" מעביר לכניסה רגילה.
החלופות שנדחו: (א) נתיב שרת "return" עם אסימון חתום (HMAC): סוד נוסף ב-Vercel וקוד נוסף, בלי שיפור אמיתי כי האסימון גם הוא יושב בדפדפן. (ב) כניסה מחדש עם סיסמה: מבטל את המטרה.
**באנר:** כל מסך תפקיד מציג פס עליון "Demo: signed in as NAME (role). Back to demo control" כשיש גיבוי סשן. נבנה ב-`renderHeader`/`initProtectedPage`, בלי לגעת בלוגיקה.
"Sign out" בזמן מעבר מנקה גם את הגיבוי.

**5. Reset demo data.**
- פונקציית SQL `private.reset_demo()` (security definer, `search_path = ''`), ועוטפת `public.reset_demo()` שרק `service_role` יכול להריץ (הרשאת execute מבוטלת מ-`public`, `anon`, `authenticated`). `api/demo.js` פעולה `reset` (admin בלבד) קוראת לה עם המפתח הסודי דרך `/rest/v1/rpc/reset_demo`.
- **מצב התחלתי (seed) שאני מציעה:** `truncate public.requests, public.windows restart identity`, ואז שני חלונות פתוחים: Buy ו-Sell, מתחילים 3 ימים אחורה ומסתיימים 30 ימים קדימה (לא חוצים סוף שנה, כמו ב-`02_seed.sql`). **לא נוגעים ב-`employees` ולא ב-Supabase Auth.** המשמעות: כל הבקשות נמחקות ואף עובד לא "שרוף". זה שונה מ-`02_seed.sql`, שכולל גם 3 בקשות לדוגמה ועובדים ישנים שכבר אינם בשימוש.
- **מיילים:** לפי הגדרת n8n ב-`n8n/README.md` יש רק שני Webhooks: `requests_insert` ו-`requests_update`. `TRUNCATE` ו-`DELETE` לא מפעילים אותם. הוספת חלונות לא מפעילה (אין webhook על `windows`). **לא מכניסים בקשות מחדש**, ולכן אין מייל. (הכנסת בקשות לדוגמה הייתה מפעילה `requests_insert` ושולחת מייל.) אבדוק את זה בהרצה מול `pg_trigger` ומול Executions ב-n8n.
- **אישור ב-UI:** חלון `confirm` (dialog) "Delete all requests and reopen the Buy and Sell windows?" עם Cancel.

## סדר עבודה (קודם הטבלה, אחר כך המסך)
| # | מה | מי | קבצים |
|---|---|---|---|
| 1 | SQL: `private.reset_demo()`, `public.reset_demo()` + הרשאות. בדיקת SQL בתוך `rollback` (נמחקות בקשות, נוצרים שני חלונות, `anon` ו-`authenticated` לא יכולים להריץ, אין קריאה ל-webhook) | Claude | `sql/08_milestone7.sql`, `sql/04_rls_tests.sql` |
| 2 | הרצת ה-SQL ב-Supabase SQL Editor | **את** | |
| 3 | `api/demo.js`: אימות JWT, בדיקת admin, `list`, `switch`, `reset`, CORS כמו `ask.js`. לוגיקת הבדיקות (מי מותר) בקובץ נפרד שנבדק ביחידות | Claude | `api/demo.js`, `lib/demo-guard.js`, `tests/` |
| 4 | משתנים ב-Vercel: `SUPABASE_SECRET_KEY` ו-`ADMIN_EMAILS`, ואז Redeploy | **את** (אסור לי לראות ערכים) | |
| 5 | חשבון ה-admin ב-Supabase Auth (Add user, Auto Confirm, סיסמה שלך) | **את** | |
| 6 | המסך: `demo.html`, `js/pages/demo.js`, באנר חזרה ב-`js/ui.js` ו-`js/auth.js`, עיצוב ב-`css/styles.css` (אנגלית, LTR, לפי style guide) | Claude | |
| 7 | בדיקות אוטומטיות (יחידה לשומר, a11y קיים, בדיקת סודות `git grep`) והרצה מקומית ב-`http://localhost:5500` | Claude | |
| 8 | הרצה אצלך: כניסה כ-admin, Sign in as (Roni, David, Dana), חזרה, Reset, בדיקה שאין מייל | **את** | |
| 9 | דחיפה ל-`main` (באישורך), לינק חי, עצירה לאישור המיילסטון | Claude | |

## אבטחה (חוק הברזל)
- המפתח הסודי רק ב-Vercel (`SUPABASE_SECRET_KEY`), לא בקוד, לא בריפו ולא בדפדפן. אני לא מבקשת אותו ולא רואה אותו.
- `demo.js` לא מחזיר את ה-JWT או מפתחות, רק `token_hash` חד-פעמי של משתמש דמו.
- ברירת מחדל סגורה: בלי `ADMIN_EMAILS` או בלי המפתח הסודי, כל פעולה מחזירה 403/500.
- בדיקת כתובת: סיומת `@flexication.test` בדיוק, אחרי נרמול לאותיות קטנות, ועם שורה ב-`employees`.

## תנאי השלמה (DoD)
| תנאי | בדיקה |
|---|---|
| admin נכנסת, רואה רשימת משתמשי דמו, לוחצת Sign in as ונכנסת בלי סיסמה | הרצה |
| המשתמש שנכנסת אליו הוא אמיתי: RLS פועל (עובד לא רואה בקשות של אחרים) | הרצה + `04_rls_tests.sql` |
| ניסיון `switch` על admin, על כתובת אמיתית, או בלי להיות admin נדחה | בדיקת יחידה + `curl` בלי טוקן |
| "Back to demo control" מחזיר ל-admin | הרצה |
| Reset מוחק בקשות, פותח Buy ו-Sell, ועובדים יכולים להגיש שוב | הרצה |
| Reset לא שולח מיילים | Executions ב-n8n ריק אחרי Reset |
| אין סוד בריפו | `git grep` ל-`sb_secret`, `service_role`, `eyJ` |

## החלטות (אושרו עם התוכנית ב-17.12.2026)
1. הסשן של ה-admin נשמר ב-`sessionStorage` (החלטה 4). **המלצה: כן.**
2. מצב ה-Reset: בלי בקשות לדוגמה, שני חלונות פתוחים, `employees` לא משתנה. **המלצה: כן.**
3. הכניסה ל-`demo.html` בכתובת נפרדת שאינה מקושרת. **המלצה: כן.**

## סטטוס בנייה (17.12.2026)
נבנו (ובהמשך נדחפו, `f3e0f55`): `sql/08_milestone7.sql`, `sql/09_reset_demo_tests.sql`, `api/demo.js`, `lib/demo-guard.js`, `demo.html`, `js/pages/demo.js`, `js/demo-session.js`, באנר ב-`js/ui.js` ו-`js/auth.js`, עיצוב ב-`css/styles.css`, בדיקות ב-`tests/acceptance.mjs` ו-`tests/demo-api.mjs`. כל הבדיקות האוטומטיות עוברות (acceptance, demo-api, a11y). נבדק שהדף נטען בלי שגיאות.

## ההוראות להפעלה (ניתנו ב-17.12.2026, המיילסטון נסגר מאז)
1. **Supabase, SQL Editor:** להריץ `sql/08_milestone7.sql`, ואז `sql/09_reset_demo_tests.sql` (עשר שורות, כולן PASS).
2. **Supabase, Authentication, Users, Add user:** חשבון ה-admin (Auto Confirm).
3. **Vercel, Settings, Environment Variables:** `SUPABASE_SECRET_KEY` (המפתח `sb_secret_...`), `ADMIN_EMAILS` (האימייל של ה-admin), ולוודא ש-`SUPABASE_URL` ו-`SUPABASE_PUBLISHABLE_KEY` קיימים.
4. הדחיפה (ואז Vercel מפרסם את `api/demo.js`) נעשית באישורך, ואחריה בדיקה אצלך בלינק החי.

## המשך (נפרד מהמיילסטון)
החלטת המשתמשת (19.12.2026): המנהל הנוסף (Additional Manager) יקבל מייל ויוכל גם לאשר את הבקשה. היום הוא "גיבוי בלבד" באפיון. דורש RLS, מסך אישורים, W1 ב-n8n ועדכון PRD ו-ARCHITECTURE. לתכנון ואישור לפני בנייה.

**בוצע** במיילסטון 8 (`spec/plans/milestone-8.md`).
