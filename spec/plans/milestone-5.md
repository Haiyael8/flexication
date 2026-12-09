# Milestone 5: מנהל מחליט והעובד מקבל מייל (תוכנית)

סטטוס: התוכנית אושרה ב-8.12.2026 (כל 7 ההחלטות כפי שהומלצו). נבנה ונבדק בהצלחה על ידי המשתמשת ב-8.12.2026 (n8n Cloud ו-Webhooks ב-Supabase פעילים). נדחף (ca04587). **אושר ונסגר ב-8.12.2026.** תאריך תכנון: 8.12.2026. דגם תכנון: Sonnet (לפי `CLAUDE.md`).

## מטרה
המנהל מקבל מייל על בקשה חדשה, רואה אותה במסך 5 ומחליט. העובד מקבל מייל עם ההחלטה, ובדחייה גם המנהל. כל המיילים יוצאים מ-n8n, ורק לכתובות בדיקה.

## מיפוי: מה קיים מול ה-DoD
מסך 5 נבנה באב הטיפוס ועובד מול Supabase. החלק החדש באמת הוא n8n והמיילים.

| תנאי / רכיב | מצב | הערה |
|---|---|---|
| מסך 5: טבלה עם Requester, Submitted, Approval due, Days, Request type, Additional manager, Approve ו-Reject | **קיים** | `manager.html`, `js/pages/manager.js`. סדר העמודות שונה מ-`MILESTONES.md` (Additional manager שלישית) |
| בדחייה: הערה אופציונלית (`manager_comment`, עד 500 תווים) | **קיים** | תיבה עם "Confirm rejection" ו-Cancel |
| רק בקשות ממתינות שמיועדות למנהל, בחלון שלא הסתיים | **קיים** | RLS `requests_select`, וסינון `end_date >= today` בקוד |
| עדכון מותנה, ו-0 שורות מציג הודעה | **קיים** | `.eq('status','pending').select()`, והודעה "The decision was not recorded..." |
| החלטה שנייה או בחלון שהסתיים לא נקלטת (גם ישירות ב-API) | **קיים במסד** | `requests_update_manager`: רק `pending`, רק `end_date >= today`. **אין בדיקת SQL** לכך |
| `decided_at` | **חלש** | הדפדפן שולח את הזמן, והמנהל יכול לכתוב כל תאריך. נדחה ממיילסטון 2 |
| הערה באישור | **חלש** | הדפדפן לא שולח, אבל ה-API מאפשר הערה גם באישור |
| הודעה אחרי החלטה | **לתיקון** | "(In the full product the employee now gets an email...)" |
| מייל למנהל אחרי Submit (W1) | **חסר** | |
| מייל לעובד אחרי החלטה, ובדחייה גם למנהל (W2) | **חסר** | |
| רק כתובות בדיקה | **חסר** | |
| Database Webhooks עם סוד משותף | **חסר** | `pg_net` עדיין לא מותקן בפרויקט (נבדק) |
| ייצוא ה-Workflows ל-`n8n/` בלי מפתחות וכתובות ייצור | **חסר** | התיקייה לא קיימת |

## סדר עבודה
קודם המסד, אחר כך המסך, ובסוף n8n.

| # | מה | מי | קבצים |
|---|---|---|---|
| 1 | מיגרציה: טריגר לפני עדכון ב-`requests`. כשהסטטוס משתנה: `decided_at := now()` (מתעלם ממה שהדפדפן שלח). באישור: `manager_comment := null`. כשהסטטוס לא משתנה, `decided_at` ו-`manager_comment` לא משתנים | Claude | `sql/06_milestone5.sql` |
| 2 | עדכון `01_schema.sql` להתקנה חדשה | Claude | `sql/01_schema.sql` |
| 3 | בדיקות SQL חדשות (בתוך `rollback`): מנהל מאשר בקשה שלו (שורה 1), החלטה שנייה (0 שורות), מנהל אחר (0), חלון שהסתיים (0), `decided_at` נקבע במסד גם אם נשלח 2000-01-01, הערה באישור נמחקת, הערה מעל 500 נכשלת, עובד לא משנה סטטוס, Status חזרה ל-`pending` נחסם למנהל | Claude | `sql/04_rls_tests.sql` |
| 4 | מסך 5: סדר העמודות לפי `MILESTONES.md` (Additional manager לפני Decision), אימייל המבקש מתחת לשם (כמו ב-`mockups.png`), הודעה אחרי החלטה: "Request from X was approved. The employee will get an email." ובדחייה "...You and the employee will get an email.", הדפדפן לא שולח עוד `decided_at` | Claude | `manager.html`, `js/pages/manager.js` |
| 5 | בדיקות יחידה לטקסט ההודעות | Claude | `tests/acceptance.mjs` |
| 6 | קובצי Workflow לייבוא: W1 ו-W2, עם מקומות ריקים במקום סודות וכתובות. כל אחד: Webhook עם Header Auth, תנאי, קריאה לנתונים, בדיקת רשימת בדיקה, Gmail | Claude | `n8n/W1-request-submitted.json`, `n8n/W2-decision.json` |
| 7 | מדריך הגדרה צעד אחר צעד בעברית | Claude | `n8n/README.md` |
| 8 | בדיקה אוטומטית לקובצי הייצוא: נכשלת אם יש בהם `@` (כתובת אמיתית), `sb_secret`, `https://` של n8n, `webhookId` או מזהי Credentials | Claude | `tests/n8n-export.mjs` |
| 9 | חשבון n8n, Gmail, ייבוא, סוד, Webhooks ב-Supabase (ראו "מה המשתמשת עושה") | **את** | |
| 10 | הרצה מקומית ב-`http://localhost:5500` ותרחיש מלא (ראו למטה) | Claude ואת | |
| 11 | ייצוא Workflows מעודכן מ-n8n, ניקוי, ובדיקה (#8) | Claude ואת | `n8n/*.json` |

### W1: בקשה חדשה (פיצ'ר 22)
Webhook (POST, Header Auth `x-webhook-secret`) ← IF `type = INSERT` ← HTTP Request ל-Supabase: `windows?id=eq.<window_id>&select=type,end_date` ← Code: נמען = `manager_email`, מחפש אותו במפת הבדיקה ← IF יש כתובת בדיקה ← Gmail: נושא "Flexication: new request FLX-000123 from Noa Ben David", גוף: שם, ימים, סוג, Approval due, קישור ל-https://haiyael8.github.io/flexication/manager.html. אם אין כתובת בדיקה: עצירה בלי שליחה.

### W2: החלטה (פיצ'ר 23)
Webhook ← IF `old_record.status = pending` ו-`record.status` הוא `approved` או `rejected` ← HTTP Request לחלון (סוג) ← Code: נמענים = העובד, ובדחייה גם המנהל. כל נמען עובר במפת הבדיקה ← Gmail לכל נמען מותר: "Your request FLX-000123 was approved/rejected", ימים, סוג, ובדחייה ההערה אם הוזנה.
שינוי סטטוס של HR (`approved` ל-`rejected`) לא שולח מייל, כי `old_record.status` אינו `pending`.

## החלטות (אושרו ב-8.12.2026)
1. **`decided_at` נקבע במסד** (טריגר, צעד 1), והערה נשמרת רק בדחייה. **המלצה: כן.**
2. **כתובות בדיקה: מפה ב-n8n, בלי לשנות את Supabase.** המפה מתרגמת כל כתובת `.test` לכתובת בדיקה שלך (למשל `david.levy@flexication.test` ← תיבת בדיקה שלך), ומי שאינו במפה לא מקבל מייל. זו גם "רשימת כתובות הבדיקה" של ה-DoD. היתרונות: אין צורך לשנות אימיילים ב-`auth.users`, ב-`employees` וב-`requests` (שינוי כזה שובר את הכניסה עם הסיסמאות שלך), והכתובות האמיתיות לא נכנסות לריפו הציבורי: הן רק ב-n8n, ובייצוא מוחלפות במקומות ריקים. **המלצה: מפה ב-n8n.** החלופה: להחליף את הכתובות ב-Supabase (כפי שנכתב קודם), עם שינוי משתמשי הכניסה.
3. **n8n Cloud** (חשבון ניסיון) ולא Self-hosted. Self-hosted צריך כתובת ציבורית כדי ש-Supabase יגיע אליו. **לבדוק את תנאי תקופת הניסיון:** אם היא נגמרת לפני ההצגה, צריך תוכנית בתשלום או מעבר. **המלצה: n8n Cloud.**
4. **קריאת סוג החלון ותאריך הסיום מ-n8n עם מפתח Secret של Supabase** (כמו ב-`ARCHITECTURE.md` 6.4), בקריאה בלבד, שמור רק ב-Credentials של n8n. **המלצה: כן.** (החלופה, להעתיק סוג ותאריך לטבלת `requests`, משנה סכמה רק בשביל מייל.)
5. **אישור הגשה לעובד (W1 המשך, Should, פיצ'ר 24): לא במיילסטון הזה.** אפשר להוסיף אחר כך ב-Node אחד. **המלצה: לא עכשיו.**
6. **מסך 5:** סדר עמודות לפי `MILESTONES.md`, ואימייל המבקש מתחת לשם כמו ב-`mockups.png`. **המלצה: כן.**
7. **Claude כותב את קובצי ה-Workflow, ואת מייבאת** (אין לי גישה ל-n8n). כל מקום שדורש סוד או כתובת מסומן `REPLACE_...`.

## מה המשתמשת עושה בעצמה (רק את מזינה סודות)
המדריך המלא יהיה ב-`n8n/README.md`. בקצרה:
1. **n8n:** פתיחת חשבון n8n Cloud. בהגדרות: Timezone `Asia/Jerusalem`.
2. **Gmail:** ב-n8n, Credentials > New > Gmail OAuth2, וחיבור חשבון Gmail ששולח את המיילים.
3. **סוד משותף:** ליצור מחרוזת אקראית ארוכה (למשל ממנהל הסיסמאות). ב-n8n: Credentials > Header Auth, שם `x-webhook-secret` והערך. לא לשלוח לי אותה.
4. **מפתח Secret של Supabase:** Supabase > Project Settings > API Keys > Secret key. ב-n8n: Credential של Header Auth או Supabase (לפי המדריך). לא לשלוח לי.
5. **ייבוא:** Workflows > Import from file, `n8n/W1-request-submitted.json` ו-`n8n/W2-decision.json`. לבחור את ה-Credentials בכל Node, ולמלא את מפת כתובות הבדיקה ב-Node "Test addresses".
6. **פרסום:** Publish/Activate לכל Workflow, והעתקת ה-Production URL של כל Webhook.
7. **Supabase:** Database > Webhooks > Enable (אם מתבקש), ואז שני Webhooks: `requests_insert` (טבלה `requests`, אירוע Insert, POST ל-Production URL של W1) ו-`requests_update` (אירוע Update, ל-W2). בכל אחד HTTP Header: `x-webhook-secret` עם אותו סוד.
8. **בדיקה:** התרחיש שלמטה, בחלונית הדפדפן, עם הסיסמאות שלך.

## תרחיש הבדיקה (עם הנתונים הקיימים)
מצב היום: לנועה בקשת קנייה ממתינה של 5 ימים לדויד.
1. דויד נכנס, Reject עם הערה ← מייל לנועה עם ההערה, ומייל לדויד.
2. דויד מנסה שוב על אותה בקשה (לשונית ישנה) ← הודעה "not recorded".
3. נועה מגישה בקשה חדשה ← מייל לדויד עם שם, ימים, סוג ותאריך יעד.
4. דויד מאשר ← מייל לנועה.
5. ב-n8n: הרצת בדיקה עם נתוני דוגמה שבהם המנהל אינו במפה ← אין שליחה.

## תנאי השלמה (DoD) ואיך נבדוק
| תנאי | בדיקה |
|---|---|
| אחרי Submit, מייל למנהל בכתובת בדיקה עם שם, ימים, סוג ותאריך יעד | תרחיש, צעד 3 |
| המנהל רואה רק ממתינות שלו, מחליט, והעובד מקבל מייל. בדחייה גם המנהל | תרחיש 1 ו-4, ו-`04_rls_tests.sql` (30 עד 32) |
| החלטה שנייה או בחלון שהסתיים לא נקלטת, ומוצגת הודעה | `04_rls_tests.sql` (חדשות), ותרחיש 2 |
| אין מייל לכתובת שאינה ברשימה | תרחיש 5, ו-Executions ב-n8n |
| ייצוא ה-Workflows ב-`n8n/` נקי | `tests/n8n-export.mjs`, ו-`git grep` |

## לא בתוכנית
- W3 (תזכורת) ו-W4 (דו"ח Payroll במייל): Should, לא במיילסטון הזה.
- ייצוא דו"ח מ-HR: מיילסטון 6.
- הרצת `ai-tests.md` מלאה וההחלטה Gemini מול OpenAI: פתוחות (מיילסטון 3), אלא אם תבקשי.

## דחיפה
בדחיפה הראשונה של המיילסטון מצורף גם `spec/plans/milestone-4.md` (שורת הסטטוס: אושר וסגור ב-8.12.2026).
בסוף הבנייה: הרצה לבדיקה ועצירה. push רק באישור מפורש.

## מצב ב-8.12.2026 (אחרי בנייה)
**נעשה ואומת**
- `sql/06_milestone5.sql` הורץ ב-Supabase (מיגרציה `milestone5_stamp_decision`): טריגר `requests_stamp_decision`. בשינוי סטטוס `decided_at` הוא `now()` של המסד, והערה נשמרת רק בדחייה. `01_schema.sql` עודכן.
- `sql/04_rls_tests.sql`: 10 בדיקות חדשות (80 עד 89). **10 מתוך 10 עברו** ב-Supabase, ולא נשארו שורות בדיקה. בדיקה 34 (מנהל לא משנה ימים) לא מושפעת מהטריגר.
- מסך 5: סדר העמודות לפי `MILESTONES.md`, אימייל המבקש מתחת לשם, הודעה אחרי החלטה ("The employee will get an email", ובדחייה "You and the employee..."), הדפדפן לא שולח `decided_at`. `js/mock-client.js` מחקה את הטריגר.
- `lib/rules.js`: `decisionMessage`. `tests/acceptance.mjs`: 4 בדיקות חדשות, הכול עובר.
- `n8n/W1-request-submitted.json`, `n8n/W2-decision.json`, `n8n/README.md` (מדריך בעברית).
- `tests/n8n-export.mjs`: 41 בדיקות. הקבצים בלי סודות, בלי כתובות אמיתיות ובלי כתובות Webhook, והלוגיקה של W1 ו-W2 נבדקת על מטענים לדוגמה (כולל "לא ברשימה ← אין מייל" ושינוי של HR שלא שולח). הכול עובר.

**נתונים היום (שונים מהתרחיש המקורי)**
- הבקשה של נועה לדויד (40) כבר נדחתה. לנועה בקשה ממתינה חדשה (41, 6 ימים), שהמנהל המאשר שלה הוא כתובת Gmail אמיתית ולא `david.levy@flexication.test`. לכן ל-Dashboard של דויד אין כרגע בקשות, ואף מנהל במערכת לא יכול להחליט עליה.
- גם לבקשה של עומר (14) מנהל שאינו מנהל במערכת.
- **עודכן (באישור המשתמשת, 8.12.2026):** המנהל המאשר של בקשה 41 הוא עכשיו `david.levy@flexication.test` (SQL). הבקשה ממתינה, ודויד רואה אותה ב-Dashboard.
- תרחיש הבדיקה מתחיל מבקשה 41 (6 ימים, Buy) במקום בקשה של 5 ימים.

**נבדק על ידי המשתמשת (8.12.2026)**
- n8n Cloud: שלושה Credentials (Header Auth לסוד המשותף, Header Auth ל-`apikey`, Gmail OAuth2), W1 ו-W2 יובאו מהקבצים ופורסמו. מפת כתובות הבדיקה מולאה רק ב-n8n (כתובות `+` לתיבת הבדיקה).
- Supabase: Database Webhooks `requests_insert` (INSERT) ו-`requests_update` (UPDATE) עם `x-webhook-secret`. `pg_net` הותקן אוטומטית.
- מסך 5 כדויד: בקשה 41 מופיעה עם אימייל המבקשת ובסדר העמודות הנכון.
- דחייה עם הערה: שני מיילים (לעובדת ולמנהל) עם ההערה. אחרי רענון הבקשה לא מופיעה שוב.
- הגשה חדשה של נועה לדויד: מייל לדויד (W1).
- אישור של דויד: מייל לנועה בלבד (W2).
- מפתח `sb_secret_...` ב-`apikey` בלבד עובד ("Read window" הצליח).
- קובצי ה-JSON בריפו נשארים המקור: ב-n8n השתנו רק החיבורים ומפת הכתובות, שלא נכנסים לריפו.
