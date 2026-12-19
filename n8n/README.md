# n8n: מיילים של Flexication (מיילסטון 5)

שני Workflows:
- **W1** (`W1-request-submitted.json`): עובד שולח בקשה, והמנהל המאשר (וגם המנהל הנוסף, אם הוזן) מקבל מייל עם שם המבקש, מספר ימים, סוג, תאריך יעד וקישור ל-`manager.html`.
- **W2** (`W2-decision.json`): מנהל מאשר או דוחה, והעובד מקבל מייל. בדחייה המייל כולל את הערת המנהל, ונשלח גם למנהל הדוחה. המנהל שלא החליט מקבל "כבר הוכרעה".

שינוי סטטוס אחר (למשל של HR, מ-`approved` ל-`rejected`) לא שולח מייל.

## כללי בטיחות
- **רק את מזינה סודות.** הסוד המשותף, מפתח ה-Secret של Supabase וחשבון Gmail נשמרים רק ב-Credentials של n8n וב-Supabase. הם לא נכנסים לקבצים בתיקייה הזו ולא נשלחים בצ'אט.
- **רק כתובות בדיקה.** ב-Node בשם "Test addresses" יש מפה: משמאל הכתובת במערכת (`...@flexication.test`), מימין תיבת בדיקה שלך. מי שלא במפה, או שנשאר `REPLACE_WITH_TEST_INBOX`, לא מקבל מייל.
- **לפני ייצוא לריפו:** להחזיר את הצד הימני ל-`REPLACE_WITH_TEST_INBOX`, ולהריץ `node tests/n8n-export.mjs`.

## הגדרה, צעד אחר צעד

### 1. חשבון n8n
1. להירשם ל-n8n Cloud (https://n8n.io). לבדוק כמה זמן נמשכת תקופת הניסיון, ושהיא לא נגמרת לפני ההצגה.
2. Settings > Personal (או הגדרות ה-Workspace): Timezone `Asia/Jerusalem`.

### 2. סוד משותף
1. ליצור מחרוזת אקראית ארוכה (למשל במנהל הסיסמאות, 32 תווים ומעלה). לשמור אותה אצלך.
2. ב-n8n: Credentials > Add credential > **Header Auth**.
   - שם ה-Credential: `Flexication webhook secret`
   - Name: `x-webhook-secret`
   - Value: הסוד.

### 3. מפתח Secret של Supabase (קריאה של החלון)
1. ב-Supabase: Project Settings > API Keys > Secret keys. ליצור או להעתיק מפתח `sb_secret_...`.
2. ב-n8n: Credentials > Add credential > **Header Auth**.
   - שם ה-Credential: `Supabase secret key`
   - Name: `apikey`
   - Value: המפתח.

### 4. Gmail
ב-n8n: Credentials > Add credential > **Gmail OAuth2** > Sign in with Google, עם חשבון Gmail שממנו יישלחו המיילים.

### 5. ייבוא
לכל אחד משני הקבצים:
1. Workflows > Create > בתפריט `...` > **Import from file**.
2. Node "Webhook": Credential = `Flexication webhook secret`.
3. Node "Read window": Credential = `Supabase secret key`.
4. Node "Send email": Credential = Gmail.
5. Node "Test addresses": להחליף כל `REPLACE_WITH_TEST_INBOX` בתיבת בדיקה שלך (למשל כתובות `+` של Gmail שלך: `yourname+david@gmail.com`). מספיק למלא את דויד ונועה לבדיקה.
6. Save, ואז **Publish / Active**.
7. ב-Node "Webhook", לשונית **Production URL**: להעתיק את הכתובת. (לא Test URL.)

### 6. Webhooks ב-Supabase
Database > Webhooks (אם מתבקש: Enable webhooks). ליצור שניים:

| שדה | Webhook 1 | Webhook 2 |
|---|---|---|
| Name | `requests_insert` | `requests_update` |
| Table | `requests` | `requests` |
| Events | Insert | Update |
| Type | HTTP Request | HTTP Request |
| Method | POST | POST |
| URL | Production URL של W1 | Production URL של W2 |
| HTTP Headers | `Content-Type: application/json` ו-`x-webhook-secret: <הסוד>` | אותו דבר |

### 7. בדיקה
התרחיש ב-`spec/plans/milestone-5.md` ("תרחיש הבדיקה"). אחרי כל צעד: ב-n8n, **Executions**, לראות שהריצה הצליחה, ובתיבת הבדיקה שהמייל הגיע.

בדיקת "רק כתובות בדיקה": להחליף זמנית את התיבה של דויד ב-`REPLACE_WITH_TEST_INBOX`, לבצע הגשה, ולראות ב-Executions שהריצה נעצרה ב-"Build email" בלי מייל. אחר כך להחזיר.

## תקלות נפוצות
- **Executions ריק:** ה-Webhook ב-Supabase מצביע על Test URL במקום Production URL, או שה-Workflow לא Active.
- **403 ב-Webhook:** הסוד או שם הכותרת לא זהים ב-Supabase וב-n8n.
- **401 ב-"Read window":** המפתח שגוי. אם מפתח `sb_secret_...` לא מתקבל רק ב-`apikey`, להוסיף ל-Credential גם כותרת `Authorization: Bearer <המפתח>` (ב-Custom Auth), ולעדכן את המדריך.
- **Gmail לא שולח:** לחבר מחדש את ה-Credential (Sign in with Google).

## עדכון workflow קיים (בלי ייבוא מחדש)
המיילים נשלחים כ-HTML בעיצוב של Flexication: באנר Ocean, תגית סטטוס צבעונית, כרטיס פרטים, הערת מנהל בתיבה בצבע Sand וכפתור. כדי לעדכן workflow שכבר מותקן ב-n8n, בלי לבחור שוב חיבורים ובלי למלא שוב את Test addresses:
1. בצומת **Build email**: מסמנים את כל הקוד (Ctrl+A) ומדביקים את הקוד מהצומת באותו שם בקובץ ה-JSON המעודכן.
2. בצומת **Send email**: משנים את **Email Type** ל-**HTML**, ובשדה **Message** כותבים `{{ $json.html }}`.
3. לוחצים **Publish**.
