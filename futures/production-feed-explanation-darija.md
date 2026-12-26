# الشرح الكامل ديال Logic د Production Feed (بـ الدارجة المغربية)

هاد الملف فيه شرح مبسط ومفصل بالدارجة المغربية لجميع القواعد والشروط (`Logic & Conditions`) اللي كاينة فـ السيرفر (`frozen-fruits-backend` بـ Laravel) وفـ الواجهة (`frozen-fruits-frontend` بـ React) ديال **Production Feed (تغذية خطوط الإنتاج / الاستهلاك)**، وكيفاش كيرتبط مع **Raw Materials** و **RM Stock** و **Production Output** و **Daily Reports**، وكذلك شنو خاص يتصلح فـ المشروع ديالنا (`FFIERP-main`).

---

## 1. النظرة العامة: شنو هو Production Feed؟

**Production Feed** هو اللحظة اللي كتدخل فيها شي باليط لـ **خط الإنتاج (Processing Line)** باش تتعالج وتتجمد أو تعاود تتفرز.
الماكينة تقدر تاكل واحد من **جوج أنواع د الباليطات**:
1. **باليط ديال المادة الأولية (`feed_type = 'raw'`)**: جاي من `Raw Materials` (`raw_material_palletisations`) والباركود ديالو كيبدا بـ **`RM...`** (مثلاً `RM0004227`).
2. **باليط نصف مصنع (`feed_type = 'semifinish'`)**: جاي من `Production Output` (`productions_outputs`) اللي النوع ديالو **`Semi Finished`** والباركود ديالو كيبدا بـ **`PP...`** (مثلاً `PP17122026-00012`) باش يعاود يدوز فالخط.

غير كتتسجل شي باليط فـ `productions_feeds`:
- **كتتقفل** وما كيبقاش ممكن تتسكانا ولا تتدخل للماكينة مرة ثانية.
- إذا كانت `Raw Material`: **كتتنقص أوتوماتيكياً من RM Stock** وما كتبقاش تبان فالستوك ولا فاللائحة د الباليطات المتوفرة.
- الوزن ديالها كيتحسب فـ **الاستهلاك اليومي (`Total Consumption`)** وفـ **التقرير اليومي (`Daily Production Report`)** باش يقارنو شحال دخلات الماكينة مقابل شحال خرجات فـ `Production Output`.

---

## 2. جميع القواعد والشروط (Conditions) — بدون ما ننساو حتى قاعدة

### القاعدة 1: نظام المواسم (`settings_seasons` فين `status = 1`)
- بحال المودولات الآخرين، السيرفر كيجيب الموسم المفعل حالياً:
  - **Season 1** كيخدم بـ `productions_feeds`.
  - **Season 2** كيخدم بـ `productions_feeds_two_seasons` (وفـ Migration ديال الموسم الثاني مسميين عمود النوع `type` فبلاصة `feed_type`).
- الليستات والـ Excel والـ Group By كيديرو فلترة بـ `created_at` داخل تاريخ بداية ونهاية الموسم.
- *(ملاحظة تقنية فـ الكود المرجعي القديم)*: دالة `scanBarcode()` خدامة غير فـ `if ($season_id == 1)` (فـ الموسم 2 ما كادير والو!)، وفـ `listingExcel()` و `listingGroupBY()` ديال الموسم 2 ناقصين أعمدة الـ Barcode و الـ Grade Breakdown. فـ `FFIERP-main` خاص ديما نخدمو بـ `season_id` موحد.

---

### القاعدة 2: الصلاحيات (`FindModuleById(454)`)
- رقم المودول ديال Production Feed هو **`454`**:
  - `list === 1`: يشوف اللائحة (`Group By` و `Productions Feeds`) ويدخل لـ `View`.
  - `add === 1`: يدخل لـ `Add`، وفـ `Index.jsx` كيتحكم فـ ظهور زر `+`، وزر **الكاميرا (`Scan Barcode`)**، وحتى زر **Excel**!
  - `update === 1`: يقدر يدخل لصفحة `Edit` *(ولكن زر `Edit` مبلوكي/معلق `commented out` فـ اللائحة والـ Group By)*.
  - `delete === 1`: يبان ليه زر `Delete`.

---

### القاعدة 3: توقيت الـ Shift و `shift_date` (`07:30` حتى `07:29`)
سواء فـ **السكانير** (`ProductionFeedController::scanBarcode`) ولا فـ **الإضافة اليدوية** (`ProductionFeedAdd.jsx`)، القاعدة وحدة:
من الساعة والدقيقة (`totalMinutes = hour * 60 + minute`):
- **من `07:30` حتى `19:30` (`450 <= minutes <= 1170`)**: `shift = 1`، `shift_date` = نفس النهار.
- **من `19:31` حتى `23:59` (`minutes >= 1171`)**: `shift = 2`، `shift_date` = نفس النهار.
- **من `00:00` حتى `07:29` (`minutes <= 449`)**: `shift = 2`، **`shift_date` كيرجع نهار اللور (`date - 1 day`)**.

---

### القاعدة 4: الطريقة الأولى — سكاناج الباركود بالكاميرا (`GET /production-feeds/scan-barcode/{barcode}`)
فـ الواجهة (`Index.jsx`):
- كتستعمل مكتبة **`html5-qrcode`** بالكاميرا الخلفية (`facingMode: "environment"`)، بسرعة `15 fps` ومربع مستطيل **`250x150`** مناسب للباركودات الطويلة (`CODE_128`, `CODE_39`, `EAN_13`, `QR_CODE`...) مع تفعيل `useBarCodeDetectorIfSupported: true`.
- غير كتقرا الباركود، كتوقف الكاميرا، كتطلع SweetAlert2 (`Reading barcode...`) وتصيفط لـ السيرفر.

فـ السيرفر (`scanBarcode($barcode)`): كيشوف أول جوج حروف ديال الباركود **`substr($barcode, 0, 2) === 'RM'`**:

1. **إلا كان كيبدا بـ `RM` (باليط Raw Material)**:
   - كيقلب عليه فـ `raw_material_palletisations`:
     - إلا مالقاهش -> خطأ (`status = 0`): **`Pallet Not Existing`**.
     - إلا لقاه ديجا مسجل فـ `productions_feeds` (`feed_type = 'raw'`) -> خطأ (`status = 0`): **`Pallet Already Scanned `**.
   - إلا كلشي صحيح، كيسجل سجل جديد فـ `productions_feeds` أوتوماتيك:
     - `palletesation = "{pallet_id}-raw"` و `palletesation_id = $pallet_id` و `feed_type = 'raw'`.
     - `product` من الباليط، و `product_type` كيتحول من رقم لـ اسم: **`1 -> Grade A`**، **`2 -> Grade B`**، **`3 -> Grade A+`**.
     - `quantity_processed = net_weight` ديال الباليط.
     - `location` كيتجبد من `raw_materials.location` المرتبط بالباليط.
     - `date_time` = الوقت الحالي + `shift` و `shift_date` محسوبين بقاعدة `07:30–19:30`.
   - كيرجع `status = 1`: **` Barcode scanned successfully`**.

2. **إلا ما كيبداش بـ `RM` (يعني باركود `PP...` ديال Production Output)**:
   - كيقلب عليه فـ `productions_outputs` **بشرط يكون `total_output_type == 'Semi Finished'`** (يعني باليط `Finished` كيتمنع وكيترفض!):
     - إلا مالقاهش أو كان `Finished` -> خطأ (`status = 0`): **`Pallet Not Existing `**.
     - إلا لقاه ديجا مسكاني فـ `productions_feeds` (`feed_type = 'semifinish'`) -> خطأ (`status = 0`): **`Pallet Already Scanned `**.
   - إلا كلشي صحيح، كيسجل سجل جديد فـ `productions_feeds`:
     - `palletesation = "{pallet_id}-semifinished"` و `palletesation_id = $pallet_id` و `feed_type = 'semifinish'`.
     - `quantity_processed = total_net_weight` ديال الباليط.
     - `product_type`: كيقطع `prodcut_name` على `" - "` وياخد الجزء الثاني (مثلاً `"Raspberry - Grade A"` -> `"Grade A"`).
     - `location = $output->location` و `product` من أول سطر فـ `productions_outputs_items`.
     - `date_time`, `shift`, `shift_date` محسوبين أوتوماتيك.
   - كيرجع `status = 1`: **` Barcode scanned successfully; Pallet added`**.

بعد النجاح (`status === 1`)، الواجهة كتعاود تشارجي الجدولين بجوج (`listing` و `listing-groupby`) بلا ريفريش للصفحة.

---

### القاعدة 5: الطريقة الثانية — الإضافة اليدوية بالجملة (`ProductionFeedAdd.jsx` + `POST /production-feeds/add`)
1. **الحقول الإجبارية (`422` إذا ناقصين)**: `shift_date`, `shift`, `product`, `location`, `palletesation` (على الأقل باليط وحدة).
2. **كيفاش كتجيب لائحة الباليطات المتاحة (`listing-remaining-palletesation`)**:
   - غير تختار `Product` (أو تبدل `Location` والمنتج مختار)، كيصيفط `{ product, location }` لـ `RawMaterialPalletesationController::listingpalletesationRemainings()`:
   - **باليطات Raw Material المتبقية**: كيجبد `raw_material_palletisations` اللي **ما داخلينش** فـ `productions_feeds` (`feed_type = 'raw'`) ومن تاريخ `2026-03-26` الفوق، ومفلتريين بالمحطة واسم المنتج. كيخرجهم بصيغة `"{barcode} ({lot_number})"` وقيمة `"{id}-raw"`.
   - **باليطات Semi Finished المتبقية**: كيجبد `productions_outputs` اللي عندهم `total_output_type = 'Semi Finished'` من تاريخ `2026-03-26` الفوق، ومفلتريين بالمحطة واسم المنتج (`prodcut_name LIKE "Product%"`). كيخرجهم بصيغة `"{barcode} (Semi Sinished)"` وقيمة `"{id}-semifinished"`.
   - كيخلطهم بجوج ويرتبهم من الجديد للقديم (`created_at DESC`)، والعامل يقدر يختار **بزاف د الباليطات دقة وحدة** بـ Checkboxes (`isMulti`)، والسيرفر كيدير Loop ويسجل سطر لكل باليط مع جلب `product_type` و `quantity_processed` أوتوماتيك!

> **3 أخطاء خطيرة لقيناهم فـ الكود المرجعي ديال الإضافة اليدوية (خاص نتفاداوهم فـ `FFIERP-main`)**:
> 1. **تعارض سمية `semifinished` مع `semifinish`**: الإضافة اليدوية (`add()`) كتسجل `feed_type = 'semifinished'`، ولكن باقي السيستيم كامل (`scanBarcode`, `listingGroupBY`, `listingGroupByAll`, `listingExcel`, `Index.jsx`, `DailyProductionReport`) كيقلب على **`feed_type = 'semifinish'`**! النتيجة: الباليطات نصف المصنعة اللي كتتزاد يدوياً ما كتبانش فالمجاميع ولا فالـ Excel ولا فالتقرير اليومي!
> 2. **خطأ الإقصاء فـ `listingpalletesationRemainings()`**: ملي كيقلب على الباليطات نصف المصنعة اللي ديجا تستهلكات، كاتب `where('feed_type', 'return')` فبلاصة `'semifinish'`! يعني الباليطات اللي ديجا تسكاناو كيبقاو باينين فاللائحة اليدوية!
> 3. **انعدام فحص التكرار فـ `add()`**: عكس السكانير، `add()` ما كيتأكدش واش الباليط ديجا مستهلكة قبل الحفظ!

---

### القاعدة 6: التعديل (`Edit`) والحذف (`Delete`)
- **التعديل (`update`)**: كيبدّل `shift_date`, `shift`, `product`, `product_type`, `location`, `quantity_processed` ويسجل `updated_by` (ما كيبدّلش الباليط ولا `feed_type`). *(ملاحظة باغ فـ المرجع: `ProductionFeedEdit.jsx` فيه الاختيارات `'A', 'B', 'Puree'` بينما السيرفر كيحفظ `'Grade A', 'Grade B', 'Grade A+'`!)*.
- **الحذف (`delete/{id}`)**: كيمسح السطر من `productions_feeds` -> وبمجرد ما يتمسح، الباليط **كيرجع أوتوماتيكياً** يبان فـ **RM Stock** وفـ لائحة الباليطات القابلة للسكاناج!

---

### القاعدة 7: التبويبات، تفصيل المجاميع حسب الـ Grade، وملف Excel
1. **Tab 1 (الافتراضي) — `Group By Shift Date and Location` (`listing-groupby`)**:
   كيجمع الاستهلاك لكل `(shift_date, location, shift)` وكيعرض **6 أرقام استهلاك واضحة**:
   - **`Total Consumption`** (`SUM(quantity_processed)`)
   - **`RM grade A`** (`feed_type='raw'` و `product_type='Grade A'`)
   - **`RM grade B`** (`feed_type='raw'` و `product_type='Grade B'`)
   - **`SF grade A`** (`feed_type='semifinish'` و `product_type='Grade A'`)
   - **`SF grade B`** (`feed_type='semifinish'` و `product_type='Grade B'`)
   - **`SF grade Purée`** (`feed_type='semifinish'` و `product_type='Puree'`)
   - والكليك على السطر كيدخلك لصفحة التفاصيل (`/production-feeds-groupby/{date}_{location}_{shift}`) اللي فيها كاردين فالفوق (**Raw Material Fed** مقابل **Semi Finished Fed** مقسمين لـ `Grade A`, `Grade B`, `Puree`) وجوج تبويبات (`Raw Materials` و `Semi Finished`).
2. **Tab 2 — `Productions Feeds`**: اللائحة المسطحة الكاملة بالباركود، الـ Lot Number أو `"Semi Finished"`, الوزن، المحطة، الشيفت، ومن أنشأها وتوقيت الإنشاء.
3. **تصدير Excel (`PRODUCTION FEEDS.xlsx`)**: جدول منسق باللوجو و **8 أعمدة**: `Product`, `Location`, `Date`, `Shift`, `Product Type`, `Quantity Processed`, `Palletisation`, `Raw Material / Production Out`.

---

## 3. الارتباط مع باقي المودولات (Cross-Module Impact)

- **RM Stock (`RawMaterialStockController`)**: جميع صفحات وتقارير ستوك المواد الأولية كتنقص أوتوماتيكياً أي باليط كاين فـ `productions_feeds` (`whereNotIn('palletesation_id', $fedIds)`). وحتى إلا حاول شي واحد يسكانّي باليط ديجا دخلات لـ `Production Feed` فـ RM Stock، السيستيم كيمنعو برسالة `'Pallet Already Scanned '`.
- **Daily Production Reports (`DailyProductionReportController` و `ProductionOutputController`)**: كيجمعو `quantity_processed` من `productions_feeds` مفصول بين `raw` و `semifinish` وحسب `product_type` باش يحسبو المردودية (Yield) والضياع (Losses) لكل شيفت.
- **Production Inventory (`ProductionInventoryController`)**: كيجمع الاستهلاك الأسبوعي واليومي من `productions_feeds`.

---

## 4. الفرق بين `FFIERP-main` الحالي و GitHub المرجعي (10 نقاط خاصها تصحيح/تكميل)

بعد مراجعة `src/app/(dashboard)/production/feeds/page.tsx` و `add/page.tsx` و `group/page.tsx` و `scanner-modal.tsx` فـ `FFIERP-main`، لقينا هاد المشاكل والنواقص المحددة:

1. **غياب `Semi Finished` وخطر سكاناج باليط `Finished`**:
   - فـ `add/page.tsx:184` كيجبد غير `palletisationType === 'return'` وما كيجبدش `Semi Finished`.
   - فـ `page.tsx:167` (`handleScan`) كيقبل **أي باليط** فـ `production_output` بلا ما يتأكد واش `Semi Finished`/`Return` — يعني يقدر شي عامل يسكانّي بالغلط باليط **`Final product` (جاهز للتصدير)** ويدخلو للماكينة!
2. **باغ فـ فلترة التبويبات (`page.tsx:105-120`)**:
   - تبويب `Raw Materials Feeds` داخل فيه `sType === 'RETURN'`، وتبويب `Return Feeds` كيقلب غير على `type.includes('return')` وناسي `sourceType === 'RETURN'` -> النتيجة: باليطات الـ Return كيبانو فتبويب **Raw Materials** ماشي فتبويب **Return**!
3. **غياب قاعدة `07:30–19:30` و `shiftDate` (`-1 day`)**:
   - `add/page.tsx` و `handleScan()` كيستعملو توقيت UTC (`toISOString()`) و `shift: '1'` أو `profile.shift` بلا حساب أوتوماتيك للشيفت وبلا ترجيع `shiftDate` نهار اللور بعد منتصف الليل!
4. **غياب `season_id` فـ السكانير والليستة**:
   - `page.tsx` كيجبد جميع المواسم دقة وحدة، و `handleScan()` ما كيحفظش `season_id` أصلاً فالسجل الجديد!
5. **غياب `product` و `productType` وأعمدة تفصيل الـ Grades**:
   - ما كيتسجلوش `productId` و `productType` (`Grade A` / `Grade B` / `Puree`) عند الإضافة ولا السكاناج، وداكشي علاش جدول `Group By Feed` ما فيهش أعمدة `RM Grade A / B` و `SF Grade A / B / Purée`، وفـ `add/page.tsx` ما كاينش فلتر د المحطة والمنتج على الباليطات المتاحة.
6. **باغ فـ وزن الباليط عند السكاناج (`page.tsx:189`)**:
   - ملي كيسكانّي باليط من `production_output` كيقرا `pData.netWeight || 0` — ولكن فـ `production_output` الوزن كاين داخل مصفوفة `pData.items[].netWeight`، يعني كيسجل **`0 KG`**!
7. **إعدادات الكاميرا (`scanner-modal.tsx`)**:
   - خدامة بـ مربع `250x250` و `10 fps` بدون `formatsToSupport` (`CODE_128`) وبدون `useBarCodeDetectorIfSupported: true` — المستطيل `250x150` مع `15 fps` و `CODE_128` أسرع وأدق بزاف للباركودات د الباليطات.
8. **زر `Show All Sites` ديال الأدمن (`page.tsx:72`) ما خدامش**: كيبدل الـ state ولكن ما مستعملش فـ الفلترة ديال `feeds`.
9. **غياب زر تصدير Excel وصلاحية `canDelete`**: ما كاينش تصدير `PRODUCTION FEEDS.xlsx`، وزر `Delete Feed` ما مربوطش بـ `canDelete` من `usePermissions`.
10. **حماية ضد التكرار فـ الحفظ الجماعي (`add/page.tsx`)**: يفضل التأكد من عدم التكرار فـ Firestore transaction أو بـ Doc ID محدد (`${seasonId}_${sourceType}_${palletId}`) باش يستحيل نفس الباليط تتسجل جوج مرات بين جوج أجهزة فـ نفس الثانية.
