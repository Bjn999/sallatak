# قوالب البريد الإلكتروني الرسمية لمنصة سلتك (Supabase Auth)

جميع القوالب مصمّمة باللغة العربية (`RTL`) ومتجاوبة مع الجوال والكمبيوتر، وتعرض شعار **سلتك** الرسمي بخلفية داكنة أنيقة تضمن وضوح الشعار في الوضع الفاتح والوضع الليلي في Gmail وOutlook وApple Mail.

## خطوات التفعيل في لوحة تحكم Supabase (مشروع الإنتاج)

1. افتح لوحة تحكم مشروع الإنتاج في **Supabase Dashboard**.
2. من القائمة الجانبية اذهب إلى: **Authentication → Emails → Templates** (أو **Email Templates**).
3. لكل قالب في الجدول أدناه، انسخ **موضوع الرسالة (Subject)** ومحتوى **ملف HTML** المقابل والصقه في حقل **Body (HTML)** ثم اضغط **Save**:

| القالب في Supabase | موضوع الرسالة المقترح (Subject) | ملف القالب |
|---|---|---|
| **Confirm signup** | `فعّل بريدك الإلكتروني لبدء متجرك في سلتك` | `confirm-signup.html` |
| **Reset password** | `إعادة تعيين كلمة المرور لحسابك في سلتك` | `reset-password.html` |
| **Magic Link** | `رابط تسجيل الدخول السريع إلى سلتك` | `magic-link.html` |
| **Change Email Address** | `تأكيد تغيير البريد الإلكتروني في سلتك` | `change-email.html` |
| **Invite user** | `دعوة للانضمام إلى منصة سلتك` | `invite-user.html` |
| **Reauthentication** | `رمز التحقق الأمني لحسابك في سلتك` | `reauthentication.html` |

## ملاحظة حول الشعار
تستخدم القوالب رابط الشعار الرسمي بصيغة PNG المستضاف على موقعك:
`https://www.sallatak.xyz/brand-logos/full-logo-png/sallatak-logo-dark-bg-600x240.png`
وهو متاح ومرفوع مسبقاً في مجلد `public/brand-logos/full-logo-png/`.
