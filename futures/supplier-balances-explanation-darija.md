# الشرح الكامل ديال Logic د Supplier Balances (أرصدة الموردين) فـ Procurement بـ الدارجة المغربية

هاد الملف كيشرح بالدارجة المغربية جميع القواعد، المعادلات، والعمليات المالية (`Logic & Conditions`) ديال مودول **Supplier Balances (أرصدة موردي المادة الأولية — Module ID `201`)** كما كاينة فـ المشروع المرجعي (`frozen-fruits-*`)، وكيفضح **6 أخطاء ومشاكل مالية خطيرة** لقيناهم فـ الكود الحالي ديال `FFIERP-main` (**بدون ما نبدلو حتى سطر فـ `src/`**).

---

## 1. النظرة العامة: شنو كيدير Supplier Balances؟

هاد المودول هو **الحساب المالي الشامل لكل فلاح أو تاجر (`Procurement Supplier`)** داخل الموسم النشط، وكيتكون من **3 أجزاء مرتبطين**:
1. **اللائحة الإجمالية (`SoldesSupplier`)**: كتعرض كل مزود شحال جاب ديال السلعة (`Receptions`, `Total Weight`)، شحال كيتسال (`Total Amount`)، شحال تخلص (`Paid Amount`)، وشحال باقي ليه أو عليه (`Open Amount / Situation`) + 3 كاردات KPI إجمالية + تصدير **Excel** و **PDF**.
2. **الدفعات والأفانصات والـ Solde (`suppliers_raw_materials_costs`)**: تسجيل وتعديل ومسح العمليات المالية ديال كل مزود.
3. **الـ Situations الدورية (`raw_materials_suppliers_situations`)**: تقفيل الحساب لفترة زمنية محددة (`من تاريخ .. إلى تاريخ`) مع **ترحيل الأفانص الزائد أوتوماتيكياً** للفترة الجاية، وطبع ورقة Situation رسمية بـ **PDF** و **Excel**.

---

## 2. جميع القواعد والمعادلات المالية (بدون ما ننساو حتى قاعدة)

### القاعدة 1: الأنواع الـ 3 للعمليات المالية (`operation`)
ملي كتزيد عملية مالية لـ مزود (`AddSupplierPayment` → `POST /supplier-balances/add-payment`)، كاينين **3 اختيارات** وكل واحد عندو تأثير مالي مختلف:
- **`1 = Solde` (رصيد افتتاحي أو دين يدوي علينا للمزود)**:
  - ما كيبانش فيه `Payment Type`.
  - كيتخزن `final_amount = amount` و `lot_number = note`.
  - **كيتزاد على المبلغ اللي كيتسالو المزود (`Total Amount / Payable`)**، وكيبان وسط جدول الاستقبالات (**تبويب `Solde`**)، ماشي فـ تبويب الدفعات!
- **`2 = Avance` (تسبيق / أفانص)** و **`3 = Payment` (دفعة خلاص)**:
  - كيبان فيهم اختيار **`Payment Type`**: **`Bank Transfer` (تحويل بنكي)**، **`Cash` (نقداً)**، أو **`Cheque` (شيك)**.
  - **كيتزادو على المبلغ المدفوع (`Paid Amount`)**، وكيبانو فـ تبويب **`Payments`**.

### القاعدة 2: المعادلة المالية الأساسية
لكل مزود داخل الموسم المفعل (`created_at` بين بداية ونهاية الموسم):
```text
Total Payable (amount_all) = SUM(raw_materials.total_amount) + SUM(العمليات فين operation = 1 [Solde])
Total Paid    (amount_paid)= SUM(العمليات فين operation IN [2=Avance, 3=Payment])
Open Balance  (situation)  = Total Payable − Total Paid
```
- **إلا خرج موجب (`> 0`)**: مازال كيتسالنا المزود هاد المبلغ.
- **إلا خرج سالب (`< 0`)**: عطيناه أفانص أكثر من السلعة اللي جاب (يعني عندنا عليه رصيد زائد).

### القاعدة 3: نظام الـ `Situations` الدورية وترحيل الرصيد السالب (`addSupplierSituation`)
فـ صفحة تفاصيل المزود (`SupplierBalanceDetails.jsx`) كاين تبويب **Situations**:
1. كياخد رقم تسلسلي خاص بكل مزود (`auto_id = 1, 2, 3...`).
2. كيجمع `raw_materials.total_amount` وعمليات `Solde` وعمليات `Avance/Payment` داخل الفترة (`start_date`..`end_date`).
3. **قاعدة ترحيل الأفانص الزائد (`Negative Solde Carry-Over`)**:
   - كيشوف آخر `Situation` سابقة ديال نفس المزود: **إلا كانت سلات بـ `solde < 0`** (يعني كان عندو أفانص شايط)، **كيهز القيمة المطلقة `abs(old_solde)` ويزيدها أوتوماتيكياً فـ `paid_amount` ديال الـ Situation الجديدة!**
4. كيحفظ الـ Situation فـ الداتابيز مع إمكانية التحديث/إعادة الحساب (`updateSupplierSituation`), التعديل (`editUpdateSupplierSituation`), المسح (`deleteSituation`), وطبع **Excel** و **PDF** رسمي.

---

## 3. أخطاء فـ الـ Repo المرجعي (خاصنا نتفاداوها!)
1. **إخفاء المزود اللي خدا أفانص قبل ما يجيب السلعة (`RawMaterialSupplierController:130`)**: كيدير شرط `if ($count_all > 0)` — يعني إلا عطيتي لفلاح أفانص قبل الموسم ومازال ما دخل حتى كاميو، **كيغبر من الجدول ومن إجمالي `Paid Amount`!**
2. **تضارب التاريخ بين `date_time` و `shift_date`**: `addSupplierSituation` كيفلتري بـ `date_time` بينما صفحة التفاصيل كتفلتري بـ `shift_date` (كيخلق فرق فـ باليطات نص الليل!).
3. **Bug فـ `addSupplierSituation:653` وفـ الموسم 2**: شرط `$raw_material['id'] > 357` ديما `false` حيت `id` ما كاينش فـ `GROUP BY`، والموسم 2 كيقرا دفعات الموسم 1 بالغلط!

---

## 4. الأخطاء الحرجة والروابط الناقصة فـ الكود الحالي ديال `FFIERP-main`

ملي فحصنا [procurement/suppliers-balance/page.tsx](file:///c:/Users/HP/OneDrive/Desktop/EO%20Websites/FFIERP-main/src/app/(dashboard)/procurement/suppliers-balance/page.tsx) و [procurement/suppliers-balance/[id]/client.tsx](file:///c:/Users/HP/OneDrive/Desktop/EO%20Websites/FFIERP-main/src/app/(dashboard)/procurement/suppliers-balance/[id]/client.tsx)، لقينا **6 أخطاء كبار بزاف**:

| # | الخطورة | المشكل فـ `FFIERP-main` | فين كاين بالضبط؟ |
|---|---|---|---|
| **SB1** | **حرج جداً (غلط محاسبي كبير!)** | **الصفحة الرئيسية كتحسب `Solde` كـ `Paid Amount` (خلاص) فبلاصة `Total Amount` (دين علينا)!** | فـ صفحة التفاصيل (`[id]/client.tsx:181`)، عملية `Solde` كتتزاد فـ الدين (`solde += amount`). ولكن فـ الصفحة الرئيسية (`page.tsx:128`) **أي سطر فـ `supplier_payments` — حتى `Solde`! — كيتزاد فـ `paidAmount` وكيبان فـ تبويب الدفعات!** يعني إلا زدتي `Solde` بـ `10,000 DH` كيخرج فرق ديال **`20,000 DH`** بين الصفحة الرئيسية وصفحة التفاصيل!! |
| **SB2** | **حرج (معادلة الأفوكا القديمة!)** | **اللائحة والتفاصيل بجوج مازال كيحسبو بـ `price / decayPrice / rebate / workerCost`** | `page.tsx:99-116` و `[id]/client.tsx:139-158` ما كيشوفوش نهائياً `gradeAPrice`, `gradeBPrice`, `gradeABlWeight`, `gradeBBlWeight` ولا `totalAmount` — يعني أي استقبال فواكه مجمدة كيبان بـ **`0.00 MAD`**! |
| **SB3** | **حرج (أزرار خاوية!)** | **جميع أزرار `Export PDF` و `Export Excel` ما فيهمش `onClick` أصلاً!** | فـ `page.tsx:286-297` وفـ `[id]/client.tsx:467-478`: الأزرار كاينين فـ الديزاين ولكن ما دايرين والو ملي كتكليكي عليهم! |
| **SB4** | **مهم** | **ما كاينش نظام `Situations` المحفوظة ولا ترحيل الرصيد السالب (`Carry-Over`)** | تبويب `Situation` فـ `[id]/client.tsx:275-320` غير جدول جاري بسيط — ما كاينش إنشاء وحفظ `supplier_situations` لفترات محددة، ولا ترحيل أوتوماتيكي للأفانص الزائد، ولا PDF/Excel ديال الـ Situation. |
| **SB5** | **مهم** | **نوع الدفع (`paymentType`) مكتوب Hardcoded وفلاتر التاريخ معطلين!** | `[id]/client.tsx:394` كيحط بالثابت `'Bank Transfer'` لـ `Payment` و `'—'` لـ `Avance` (ما تقدرش تختار `Cash` ولا `Cheque`!)، وحقول `startDate` و `endDate` موجودين فـ الواجهة ولكن **ما كيفلتريوش حتى جدول ولا KPI**! |
| **SB6** | **مهم** | **غياب `season_id` وغياب `usePermissions` + إخفاء المزودين اللي خداو أفانص مسبق** | ما كاينش فلتر بالموسم، وما كاينش `usePermissions('procurement.suppliers-balance')`، و`page.tsx:144` كيدير `.filter(s => s.noOfReception >= 1)` فكيخبي أي مزود خدا أفانص قبل أول شحنة! |

---

التفاصيل التقنية الكاملة، البنية ديال Firestore (`supplier_payments` + `supplier_situations`)، المعادلات، وخطة الإصلاح الكاملة موجودين فـ الملف الإنجليزي المرافق: [supplier-balances-implementation.md](file:///c:/Users/HP/OneDrive/Desktop/EO%20Websites/FFIERP-main/futures/supplier-balances-implementation.md).
