אני בעל CrossFit Savoy (חולון). בנינו בוט וואטסאפ חינמי שעונה למתאמנים, והקוד מוכן בריפו `mickeytori123-maker/savoy-wod-`, בענף `claude/sleepy-ptolemy-m3cdk3`, בתיקייה `functions/`. הקבצים: `worker.js` ו-`wrangler.toml` (Cloudflare Worker), `src/menu.js` (בוט תפריטים בלי AI), `FREE.md` (מדריך ההקמה). אני לא טכני: עשה כמה שיותר בעצמך, ואם חייבים אותי, תן לי הוראה אחת קצרה בכל פעם, בעברית.

**המטרה:** שהבוט יעבוד על מספר הבדיקה החינמי של Meta, בלי שום עלות. הבוט רק עונה להודעות נכנסות.

**מה כבר קיים:** יצרתי אפליקציה ב-developers.facebook.com, והיא פתוחה אצלי בדפדפן, אבל לא מצאתי את מסך WhatsApp. לחשבון Cloudflare עדיין לא נרשמתי.

**מה צריך לעשות:**
1. **Meta:** באפליקציה שלי, להוסיף את מוצר WhatsApp (Use cases ← WhatsApp ← Customize, או Add product), ולהגיע ל-WhatsApp ← API Setup. אם מבקשים Business portfolio, לבחור את העסק שלי או ליצור חדש.
   - להוסיף את הטלפון שלי כנמען (To ← Manage phone number list). אני אכניס את הקוד שמגיע לוואטסאפ.
   - לרשום את ה-**Phone number ID**.
   - ליצור **access token**. עדיף טוקן קבוע של System user (Business settings ← System users, עם ההרשאות whatsapp_business_messaging ו-whatsapp_business_management, ושיוך האפליקציה וחשבון ה-WhatsApp). אם זה מסובך, טוקן זמני ל-24 שעות מספיק לבדיקה.
2. **Cloudflare:** להירשם בחינם ב-dash.cloudflare.com, בלי כרטיס אשראי, וליצור API Token מהתבנית "Edit Cloudflare Workers".
3. **העלאה:** מתיקיית `functions/`:
   - לכתוב את ה-Phone number ID בשדה `WHATSAPP_PHONE_NUMBER_ID` בקובץ `wrangler.toml`.
   - להריץ `npx wrangler deploy`.
   - ליצור קוד אקראי ל-`WEBHOOK_TOKEN` (למשל עם `openssl rand -hex 16`) ולהגדיר אותו: `npx wrangler secret put WEBHOOK_TOKEN`.
   - להגדיר `WHATSAPP_TOKEN` (ה-access token) ו-`ARBOX_API_KEY` (מפתח ה-Public API של Arbox, שאביא מההגדרות של Arbox או מהתמיכה שלהם).
   - אופציונלי: KV לזיכרון, לפי ההערה ב-`wrangler.toml`.
4. **Webhook ב-Meta:** ב-WhatsApp ← Configuration:
   - Callback URL: `https://savoy-whatsapp-bot.<subdomain>.workers.dev/?token=<WEBHOOK_TOKEN>`
   - Verify token: אותו `WEBHOOK_TOKEN`
   - Verify and save, ואז ב-Webhook fields לעשות Subscribe ל-`messages`.
5. **בדיקה:** אני שולח "היי" מהטלפון שלי למספר הבדיקה, ואמור לחזור תפריט עם השם שלי. אם לא חוזר כלום, לבדוק עם `npx wrangler tail`.

**כללים:**
- טוקנים, מפתחות וסיסמאות לא נכתבים בצ'אט ולא נכנסים ל-git. מגדירים אותם רק כ-secrets ב-Cloudflare, או בטופס מאובטח אם יש לך כזה.
- לא לשנות שום דבר במספר הוואטסאפ האמיתי של העסק, ולא בחיבור הקיים בין Arbox לוואטסאפ.
- לא לבחור שום תוכנית בתשלום, ולא להכניס כרטיס אשראי.
- בסוף לעשות commit ו-push לאותו ענף, אם שינית קבצים.
