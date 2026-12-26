# الشرح الكامل ديال Logic د RM Stock (ستوك المادة الأولية) بـ الدارجة المغربية

هاد الملف كيشرح بالدارجة المغربية وبالتفصيل الكامل جميع القواعد والشروط (`Logic & Conditions`) ديال مودول **RM Stock (`Raw Material Stock`)** كما كاينة فـ السيرفر (`frozen-fruits-backend` بـ Laravel) وفـ الواجهة (`frozen-fruits-frontend` بـ React)، وكيفاش كيرتبط مع **Raw Materials** و **Production Feed** و **Daily Report**، مع جميع الأخطاء اللي كاينة فـ الكود المرجعي والمقارنة مع المشروع ديالنا (`FFIERP-main`).

---

## 1. النظرة العامة: شنو هو RM Stock؟

**RM Stock** هو الستوك ديال **باليطات المادة الأولية (`RM...` الجايين من `Raw Materials` / `raw_material_palletisations`)** اللي مازال محطوطين فـ الفريغو / المحطة (`Cold Room / Station Storage`) و**مازال ما دخلوش لخط الإنتاج (`Production Feed`)**.

الدور ديالو فـ السلسلة الإنتاجية:
```
Raw Materials (استقبال + طباعة باركود RM...)
               │
               ▼
      RM Stock (الباليطات اللي فـ الستوك)
               │
               ├──► غير الباليط تتسكانا فـ Production Feed -> كتتحيد أوتوماتيكياً من RM Stock!
               └──► كيتحسب فـ القسم 1 ديال Daily Report (Matière première en stock)
```

### القاعدة الذهبية: التنقيص الأوتوماتيكي بلا مسح (`Non-Destructive Deduction`)
ملي شي باليط ديال المادة الأولية كتدخل لخط الإنتاج فـ **`productions_feeds`** (`feed_type = 'raw'`):
- السطر ديالها فـ `raw_materials_stocks` **ما كيتمسحش** من الداتابيز (باش يبقى التاريخ / Audit).
- ولكن **أي استعلام ديال RM Stock** (اللائحة، Group By، تفاصيل Group By، Excel، وDaily Report) كيدير تلقائياً:
  ```sql
  WHERE palletesation_id NOT IN (
    SELECT palletesation_id FROM productions_feeds WHERE feed_type = 'raw'
  )
  ```
- يعني فـ اللحظة اللي كتستهلك فيها الباليط فـ Production Feed، **كتغبر أوتوماتيكياً من RM Stock** فـ كلشي!

---

## 2. جميع القواعد والشروط (Conditions) — بدون ما ننساو حتى قاعدة

### القاعدة 1: الصلاحيات (`FindModuleById(462)`)
- رقم المودول ديال RM Stock هو **`462`**:
  - `list === 1`: كيبين التبويبات والجداول فـ الصفحة الرئيسية `/rm-stock`.
  - `add === 1`: كيسمح بالدخول لـ `/rm-stock-add` وكيتحكم فـ ظهور **3 أزرار** الفوق فـ اليمين:
    1. زر `+` (إضافة يدوية Batch)
    2. زر الكاميرا **`Scan Barcode`**
    3. زر **Excel** (`RAW MATERIAL STOCKS.xlsx`)
  - `delete === 1`: كيبين زر `Delete` فـ التبويب الأول (`Stocks`).
  - *(ملاحظة فـ الكود المرجعي)*: فـ صفحة `ViewRmstockGropyBy.jsx` نساو شرط `permission.delete === 1`!

---

### القاعدة 2: توقيت الـ Shift و `shift_date` (`07:30` حتى `07:29`)
نفس القاعدة ديال المصنع فـ **السكانير** وفـ **الإضافة اليدوية** (`totalMinutes = hour * 60 + minute`):
- **من `07:30` حتى `19:30` (`450 <= minutes <= 1170`)**: `shift = 1`، `shift_date` = نفس النهار.
- **من `19:31` حتى `23:59` (`minutes >= 1171`)**: `shift = 2`، `shift_date` = نفس النهار.
- **من `00:00` حتى `07:29` (`minutes <= 449`)**: `shift = 2`، **`shift_date` كيرجع نهار اللور (`date - 1 day`)**.

---

### القاعدة 3: الطريقة الأولى — سكاناج الباركود بالكاميرا (`GET /rm-stock/scan-barcode/{barcode}`)

فـ الواجهة (`Index.jsx`):
- كتستعمل **`html5-qrcode`** بالكاميرا الخلفية (`facingMode: "environment"`), `15 fps`, مربع مستطيل `250x150` (`CODE_128`, `CODE_39`, `EAN_13`, `QR_CODE`...) مع `useBarCodeDetectorIfSupported: true`.
- غير كيقرا الباركود، كتوقف الكاميرا، كتبان نافذة التحميل، وكيتصيفط لـ السيرفر، وإلا نجح (`status === 1`) كيفرش الجداول بجوج (`listing` و `listing-groupby`) بلا Refresh ديال الصفحة.

فـ السيرفر (`RawMaterialStockController::scanBarcode` — **خدام غير فـ `season_id == 1`**):
1. **شرط البداية بـ `RM`**: كيشوف `substr($barcode, 0, 2) === 'RM'`.
   - يعني باليطات `Semi Finished` (`PP...`) ولا أي باركود آخر **ما كيتقبلوش** (كيرجع `status = 0`).
2. **سلسلة التحقق (3 حواجز)**:
   - **الحاجز 1**: واش الباركود كاين فـ `raw_material_palletisations`؟ إلا لا → **`Pallet Not Existing`**.
   - **الحاجز 2**: واش الباليط ديجا تستهلكات فـ `productions_feeds` (`feed_type = 'raw'`)؟ إلا آه → **`Pallet Already Scanned `** (ما يمكنش ترجع باليط ديجا تكلات للستوك!).
   - **الحاجز 3**: واش الباليط ديجا مسجلة فـ `raw_materials_stocks` (`feed_type = 'raw'`)؟ إلا آه → **`Pallet Already Scanned `** (كيمنع التكرار).
3. **التسجيل الأوتوماتيكي**:
   - كيجيب بوحدو: `location` (من `raw_materials` الأب)، `product`، `net_weight`، والنوع (`1 => Grade A`, `2 => Grade B`)، وكيحسب `shift` و `shift_date` من توقيت السيرفر، ويسجل `feed_type = 'raw'`، ويرجع **` Barcode scanned successfully`**.

---

### القاعدة 4: الطريقة الثانية — الإضافة اليدوية بالـ Batch (`RmstockAdd.jsx` + `POST /rm-stock/add`)

1. **قائمة الباليطات المتوفرة (`POST /raw-materials-stocks/listing-remaining-palletesation`)**:
   - غير كتختار **`Product`** (أو تبدل **`Location`**)، الواجهة كتجيب من السيرفر جميع الباليطات ديال `raw_material_palletisations` اللي:
     - **مازال ما تسجلاتش** فـ `raw_materials_stocks` ديال الموسم.
     - **مازال ما تستهلكاتش** فـ `productions_feeds` (`feed_type = 'raw'`).
     - عندها تاريخ `created_at >= '2026-03-26'` *(تاريخ ثابت مكتوب فـ الكود المرجعي!)*.
     - ومطابقة لـ `location` و `product` اللي اختاريتي، مرتبين من الأحدث للأقدم.
   - كيتعرضو فـ **Multi-Select بـ Checkboxes** بالشكل: `"{barcode} ({lot_number})"`.
2. **الحفظ الجماعي (`POST /rm-stock/add`)**:
   - الحقول الإجبارية: `shift_date`, `shift`, `product`, `location`.
   - كيدوز على كل `palletesation_id` مختار وكيسجل سطر فـ `raw_materials_stocks` (`feed_type = 'raw'`)، كيجيب `net_weight` و `type` (`1 => Grade A`, `2 => Grade B`, `3 => Grade A+`) من `raw_material_palletisations`.
   - **انتباه**: دالة `add()` ما فيهاش فحص ديال التكرار فـ السيرفر (معتمدة غير على الليستة الفلترية ديال الواجهة)، وكتعوض `date_time` ديال الواجهة بوقت السيرفر `date('Y-m-d H:i:s')`.

---

### القاعدة 5: النظام الهجين وتاريخ القطع **`2026-04-30`** (أهم اكتشاف فـ الكود!)

فـ السيرفر (`listingGroupBY` و `listingGroupByAll`) كاين **تطور كبير** فـ طريقة حساب RM Stock، مقسوم لـ مرحلتين:

1. **المرحلة القديمة — الستوك اليدوي (`raw_materials_stocks`)**:
   - الباليطات اللي تسكاناو ولا تضافو يدوياً لـ `raw_materials_stocks` (ومازال ما دخلوش فـ `productions_feeds`).
   - كيتجمعو بـ **`(location, shift_date, shift)`**، وكيحسبو `Total`, `Grade A`, `Grade B`.

2. **المرحلة الجديدة — الستوك الأوتوماتيكي ابتداءً من `2026-04-30` (`stock_type = 'auto'`)**:
   - ابتداءً من **`2026-04-30`**، المعمل ولا كيعتبر **أي باليط استقبلات فـ `raw_material_palletisations` (`raw_materials.shift_date >= '2026-04-30'`) ومازال ما تستهلكاتش فـ `productions_feeds`** راها أوتوماتيكياً فـ RM Stock بلا ما يحتاج العامل يسكانها مرة ثانية!
   - هاد السطر الأوتوماتيكي كيتجمع **غير بـ `location` بوحدها** (يعني ما عندوش `shift_date` ولا `shift`!) وكيتزاد فـ آخر اللائحة ديال كل محطة.
   - ملي كتكليكي على داك السطر الأوتوماتيكي، الرابط كيولي حرفياً:
     `/rm-stock-groupby/undefined_{location}_undefined`
   - والسيرفر (`listingGroupByAll`) كيعرف أنه فـ الوضع الأوتوماتيكي بشرط `if ($date == 'undefined' && $shift == 'undefined')` ويرجع جميع الباليطات غير المستهلكة فـ ديك المحطة ابتداءً من `2026-04-30` مع `stock_type = 'auto'`!

> **تحذير مهم (خطر التكرار Double-Counting)**: الاستعلام الأوتوماتيكي (`>= 2026-04-30`) كيحيد الباليطات اللي فـ `productions_feeds`، **ولكن ما كيحيدش الباليطات اللي ديجا تسكاناو يدوياً فـ `raw_materials_stocks`**! يعني إلا شي عامل سكانا باليط بتاريخ `>= 2026-04-30` غادي تحسب **مرتين** فـ جدول Group By!

---

### القاعدة 6: التبويبات الخمسة (`Index.jsx`) وتصدير Excel (`RAW MATERIAL STOCKS.xlsx`)
- **5 تبويبات فـ الواجهة**:
  1. **`Stocks`**: جدول مفصل ديال سطور `raw_materials_stocks` اليدوية فقط (**ما كيبينش الباليطات الأوتوماتيكية ديال `>= 2026-04-30`**!).
  2. **`Group By Shift Date and Location`**: جميع المحطات مجموعين.
  3. **`RM Stock: Mondial Berry`** (`location = 4` hardcoded).
  4. **`RM Stock: Berries For You`** (`location = 6` hardcoded).
  5. **`RM Stock: Dirafrost`** (`location = 7` hardcoded).
- **تصدير Excel (`ANY /rm-stock/list-excel`)**: كيخرج `RAW MATERIAL STOCKS.xlsx` (`Landscape A4`، 8 أعمدة `A..H`: `Product, Location, Date, Shift, Product Type, Quantity Processed, Palletesation Barcode, Raw Material Lot Number`) — وكيقرا غير السطور اليدوية ديال `raw_materials_stocks` فـ الموسم 1 فقط.

---

## 3. أخطاء ومشاكل كاينة فـ الـ Repo المرجعي (خاصنا نتفاداوها!)

1. **خطر الحساب المضوبل فـ النظام الهجين (`>= 2026-04-30`)**: إلا تسكانات باليط حديثة يدوياً كتتحسب جوج مرات فـ Group By!
2. **تناقض بين التبويبات وExcel**: تبويب `Stocks` وملف `Excel` و`Daily Report Section 1` كيقراو غير `raw_materials_stocks` اليدوية، فـ حين تبويبات `Group By` كتزيد عليهم الباليطات الأوتوماتيكية ديال `>= 2026-04-30` — يعني الأرقام ما كتتطابقش!
3. **المحطات مكتوبة Hardcoded (`4`, `6`, `7`)**: وإلا دخل Admin ما عندوش `user_location` يساوي 4 أو 6 أو 7، **حتى تبويب ما كيكون Active** فـ الأول!
4. **أعمدة خاوية فـ Group By (`Index.jsx:401-412`)**: كيبينو أعمدة `Crumble`, `Puree`, `Semi Finished` منسوخين من Production Feed، وديما كيبانو `0.00 (KG)`.
5. **الموسم الثاني (`season_id == 2`) مخرّب**: `listing()` ناسي `whereNotIn` ديال المستهلكات، و`scanBarcode`, `listingGroupBY`, `listingGroupByAll`, `listingExcel` خدامين غير فـ `season_id == 1`، و`add()` كيجيب الوزن من جدول الموسم 1!
6. **Bug فـ `ViewRmstockGropyBy.jsx`**:
   - زر `Delete` كيبان لأي واحد بلا شرط `permission.delete`.
   - إلا كليكيتي `Delete` على سطر `'auto'` كيصيفط `/rm-stock/delete/undefined`.
   - بعد المسح كيدير `setData(response.data.data.productions_all)` فبلاصة `productions_raw` والجدول كيخوى!
7. **`ViewRmstock.jsx` معطلة بالكامل**: كوبيي-كوليي من Production Feed (كتشوف Module `454` وتعيط لـ `/production-feeds/view/${id}`!).
8. **ورقة Excel مسمية بالغلط `'Production Feeds'`** وما فيهاش التحقق من التوكن `Apitoken`.

---

## 4. المقارنة مع المشروع ديالنا (`FFIERP-main`): شنو واقع دابا؟

ملي قلبنا فـ `FFIERP-main` لقينا مفاجأة مهمة:
- **الرابط فـ الـ Sidebar ديجا كاين**: فـ `src/components/layout/app-sidebar.tsx:101` كاين `{ title: 'RM Stock', url: '/production/rm-stock', moduleKey: 'production.rm-stock' }`.
- **الصلاحية ديجا معرفة**: فـ `src/lib/permissions.ts:44` كاين `production.rm-stock`.
- **ولكن الصفحة غير موجودة نهائياً (404!)**: مجلد `src/app/(dashboard)/production/rm-stock/` مازال ما تكرياش، وما كايناش كوليكشن `raw_materials_stocks` فـ Firestore، ولا ربط مع `Production Feed` ولا مع القسم 1 ديال `Daily Report`.

### القرار المهم قبل ما نكوديو RM Stock فـ `FFIERP-main`:
خاص غير تختار واحد من جوج أنظمة نظاف (باش نتفاداو المشكل ديال النظام الهجين المزدوج):
- **الخيار A (Auto-Derived — أوتوماتيكي بالكامل)**: أي باليط فـ `Raw Materials` مازال ما دخلاتش فـ `Production Feed` كتبان أوتوماتيكياً فـ `RM Stock` (بلا ما يحتاجو يسكانوها مرتين، وبلا أي احتمال ديال التكرار، ومربوطة 100% Live مع Daily Report وExcel).
- **الخيار B (Explicit Cold-Room Scan)**: العمال كيسكاناو الباليطات اللي دخلو للفريغو لـ `raw_materials_stocks` (سكانير أو إضافة يدوية)، وغير تدخل لـ `Production Feed` كتتنقص أوتوماتيكياً، وكلشي (الجدول، Group By، Excel، وDaily Report) كيقرا من نفس المصدر الموحد.

التفاصيل التقنية الكاملة، البنية ديال Firestore، ومخطط التنفيذ كاينين فـ الملف الإنجليزي المرافق: [rm-stock-implementation.md](file:///c:/Users/HP/OneDrive/Desktop/EO%20Websites/FFIERP-main/futures/rm-stock-implementation.md).
