# الشرح الكامل ديال Logic د Production Output (بـ الدارجة المغربية)

هاد الملف فيه شرح مبسط ومفصل بالدارجة المغربية لجميع القواعد والشروط (`Logic & Conditions`) اللي كاينة فـ السيرفر (`frozen-fruits-backend` بـ Laravel) وفـ الواجهة (`frozen-fruits-frontend` بـ React) ديال **Production Output (إنتاج الباليطات / المنتوج النهائي ونصف النهائي)**، وكيفاش كيرتبط مع باقي أجزاء السيستيم (`Production Feed`، `Stocks`، `Daily Reports`، `Supply Chain`)، وكذلك شنو خاص يتصلح ولا يتكامل فـ `FFIERP-main` (Next.js + Firestore).

---

## 1. النظرة العامة: شنو هو Production Output وكيفاش كيخدم؟

ملّي الفواكه كتدوز فـ خط الإنتاج (Processing Line) وكتخرج فـ باليطات، كيتسجل كل باليط فـ **Production Output**.
كل سجل فيه جزئين:
1. **معلومات الرأس (Header — `productions_outputs`)**: الباركود (`PPddmmyyyy-00001`)، التاريخ والوقت، الشيفت (`1` ولا `2`)، تاريخ الشيفت (`shift_date`)، المحطة (`location`)، نوع الباكاجين (`packaging_type` اللي جاي من `Consumables`)، رقم الـ Lot ديال المادة الأولية (`lot_number`)، الفورنيسور (`supplier` اللي كيتعمر أوتوماتيك من الـ Lot)، والملاحظة (`remark`).
2. **سطور المحتوى (Items — `productions_outputs_items`)**: المنتج (`Product`)، عدد الصناديق (`Number of Boxes`)، الوزن الإجمالي (`Gross Weight`)، وزن الصندوق الواحد (`Box Weight`)، وزن الباليط الخاوي (`Pallet Weight`)، الوزن الصافي (`Net Weight`)، ونوع المخرج (**`Output Type`**: واش **`Finished`** أو **`Semi Finished`**).

على حساب **`Output Type`**, الباليط كيمشي فـ واحد من جوج مسارات:
- **إذا كان `Finished` (`output_type = 1`)**: كيتحسب فـ الستوك ديال المنتوج الجاهز للتصدير (**`Production Stocks`**)، وكيتفرق فـ التقرير اليومي حسب النوع (`Grade A`, `Grade B`, `Crumble`, `Puree`)، وفـ الـ PDF ديالو كيخرجو أرقام التصدير (`N° Exportateur`, `N° station`, `N° ONSSA`).
- **إذا كان `Semi Finished` (`output_type = 2`)**: كيتطبع ليه تيكي تيرميك (Thermal Label) فيه **Barcode `CODE128`** بحال `PP17122026-00001` باش يقدر يرجع يدخل للماكينة مرة أخرى فـ **`Production Feed`** عن طريق السكانير!

---

## 2. جميع القواعد والشروط (Conditions) — بدون ما ننساو حتى قاعدة

### القاعدة 1: نظام المواسم (Seasons Partitioning)
- أي استعلام فـ السيرفر كيجيب الموسم اللي مفعل حالياً من `settings_seasons` (`status = 1`).
- **Season 1** كيخدم بـ `productions_outputs` و `productions_outputs_items`.
- **Season 2** كيخدم بـ `productions_outputs_two_seasons` و `productions_outputs_items_two_seasons`.
- جميع الليستات والتجميعات كيفيلتريو حسب `created_at` يكون ما بين بداية ونهاية الموسم (`startOfDay` .. `endOfDay`).
- *(ملاحظة تقنية مهمة فـ الكود المرجعي القديم)*: دوال البحث عن الـ `Lot Number` والفورنيسور (`searchLotNumber` و `getSupplierByLotNumber`) مكتوبين غير لـ **`season_id == 1`**! يعني فـ الموسم الثاني ما كيرجعو والو. وفـ `dailyReports` و `productionStocks` كاينين استعلامات مزال لاصقين فـ طابلوات Season 1. فـ `FFIERP-main` خاص ديما نخدمو بـ `seasonId` موحد لكلشي.

---

### القاعدة 2: الصلاحيات وقفْل المحطة (Permissions & Role Lock)
- رقم المودول ديال Production Output هو **`51`** (`FindModuleById(51)`):
  - `list === 1`: يقدر يشوف اللائحة، يطبع Labels، يتيليشارجي Excel و PDF، ويدخل لصفحة `View`.
  - `add === 1`: يبان ليه زر `+` ويدخل لصفحة `Add`.
  - `update === 1`: يبان ليه زر `Edit`.
  - `delete === 1`: يبان ليه زر `Delete`.
- **شرط القفل على المحطة (`role_id == 0`) فـ صفحة Add**:
  - إلا كان المستخدم خدام عادي (`role_id == 0`)، اللائحة ديال **Location** كيتحيدو منها جميع المحطات وتبقى فيها **غير المحطة ديالو (`user_location`)** بوحدها وكتكون مختارة أوتوماتيك.
  - أما إلا كان Admin (`role_id != 0`)، كيبانو ليه جميع المحطات ولكن المحطة ديالو كتكون هي الافتراضية (Default).

---

### القاعدة 3: حساب الـ Shift و `shift_date` (التوقيت العملي د المصنع)
نفس قاعدة Raw Materials و Production Feed — نهار المصنع كيبدا مع `07:30` الصباح وكيسالي مع `07:29` د الغد:

من الساعة والدقيقة ديال `date_time` كيتحسب `totalMinutes = (hour * 60) + minute`:
- **من `07:30` حتى `19:30` (`450 <= minutes <= 1170`)**:
  - `shift = 1`
  - `shift_date` = نفس النهار (`YYYY-MM-DD`).
- **من `19:31` حتى `23:59` (`minutes >= 1171`)**:
  - `shift = 2`
  - `shift_date` = نفس النهار (`YYYY-MM-DD`).
- **من `00:00` حتى `07:29` (`minutes <= 449`)**:
  - `shift = 2`
  - **`shift_date` كيرجع نهار اللور (`date - 1 day`)!**
- كيتحسب أوتوماتيك عند فتح الصفحة (`getInitialShiftAndDate`) وعند أي تغيير فـ `date_time` (`customHandleDateShift`)، ومع ذلك المستخدم يقدر يبدل الـ `shift` (`1` أو `2` أرقام فقط) والـ `shift_date` بيدو.

---

### القاعدة 4: كيفاش كيتولد الـ Barcode (`PPddmmyyyy-00001`)؟
فـ `ProductionOutputController::add()`:
- إلا ما كاين حتى سجل قديم فـ الجدول، كيعطي أول باركود:
  `PP` + تاريخ اليوم (`DDMMYYYY`) + `-00001` (مثلاً: `PP17122026-00001`).
- إلا كان سجل قديم (`orderBy('id', 'DESC')->first()`):
  - كياخد آخر باركود قديم (مثلاً `PP16122026-00045`).
  - كيزيد عليه بـ `++$number` فـ PHP باش الرقم اللي مورا `-` يولي `00046`.
  - كياخد الجزء اللي مورا `-` وكيركبو مع **تاريخ اليوم** باش يخرج `PP17122026-00046`.
  - **يعني**: التاريخ كيتبدل كل نهار، ولكن الترقيم التسلسلي (`00001`, `00002`...) كيبقى غادي بالترتيب العام بلا ما يعاود من `00001` كل صباح.
- **ملاحظة**: إذا تصفّط `id` عامر لـ `/production-output/add` (بحال فـ حالة إعادة الضغط بعد الإنشاء)، كيعاود يعدّل نفس السجل وما كيولدش باركود جديد.

---

### القاعدة 5: الحقول الإجبارية، البحث على الـ Lot Number، وتعبئة الفورنيسور أوتوماتيك
1. **الحقول الإجبارية فـ السيرفر (`422` إذا نقص شي واحد فيهم)** فـ `add` و `update`:
   - `date_time`, `shift`, `shift_date`, `location`, `packaging_type`, `lot_number`, `supplier`.
2. **Packaging Type**:
   - كيجي من `/helpers/production_types_consumable` اللي كيجبد غير المستهلكات اللي عندهم `packaging = 1` (`Consumable::where('packaging', 1)`).
   - السيرفر كيحفظ ID د الباكاجين وكيخزن معاه السمية ديالو (`packaging_name = consumable_name`).
3. **البحث التلقائي عن الـ Lot Number (`searchLotNumber`)**:
   - فـ حقل `Lot Number` (`autoComplete="off"`): غير المستخدم يكتب **3 حروف أو أكثر**، كينتظر الفرونت-إند **500ms (debounce)** وكيعيط لـ `/production-output/search-lot-numbers`.
   - السيرفر كيبدّل النقطة `.` لـ عارضة `-` (`str_replace(".", "-", $search)`) وكيقلب فـ `raw_materials.lot_number` بـ `LIKE %search%`.
   - إلا نقصو الحروف على `3` كتتخوى اللائحة؛ وإلا تخوى الحقل كامل، كيتخوى حتى حقل `Supplier`.
4. **جلب الفورنيسور أوتوماتيك (`getSupplierByLotNumber`)**:
   - غير تختار `Lot Number` من اللائحة أو تخرج من الخانة (`onBlur` بعد `200ms` باش يخليك تكليكي على الاقتراح)، كيعيط لـ `/production-output/get-supplier-by-lot`.
   - السيرفر كيجيب اسم الفورنيسور من `raw_materials` مرتبط بـ `suppliers` وكيكتبو فـ خانة **`Supplier` (`readOnly`)** ما يقدرش يكتب فيها بيدو.
   - عند الحفظ، السيرفر كيسجل `supplier_name` (الاسم) وكيمشي يقلب على `Supplier.id` بالاسم ويسجلو فـ `supplier`.

---

### القاعدة 6: حساب الوزن الصافي (Net Weight Formula) وشروط السطور
فـ جدول `Items`:
- **نوع المنتج / الإخراج (`Output Type`)**:
  - `1` = **`Finished`** (جاهز)
  - `2` = **`Semi Finished`** (نصف مصنع — قابل لإعادة الإنتاج)
- **تقييد الكتابة (KeyPress Validation)**:
  - `number_of_boxes`: أرقام صحيحة فقط (`0-9`).
  - `gross_weight`, `box_weight`, `pallet_weight`, `net_weight`: أرقام عشرية فقط (`0-9` ونقطة وحدة `.` فقط).
- **معادلة حساب الوزن الصافي (`Net Weight`)**:
  كل ما تبدّل شي واحد من هاد الـ 4 الخانات (`number_of_boxes`، `gross_weight`، `box_weight`، `pallet_weight`)، كيتحسب أوتوماتيك بهاد القاعدة:

$$\text{Net Weight} = \left(\text{Gross Weight} - \left(\text{Number of Boxes} \times \text{Box Weight} + \text{Pallet Weight}\right)\right).\text{toFixed}(1)$$

- **ملاحظة**: `Box Weight` هنا هو **وزن الصندوق الواحد خاوي** (ماشي مجموع الصناديق)، وداكشي علاش كيتضرب فـ `Number of Boxes` وعاد كيتزاد عليه `Pallet Weight` (وزن الخشبة د الباليط)، ومن بعد كيتنقص كلشي من `Gross Weight` وكيتكتب برقم واحد مور الفاصلة (`.toFixed(1)`). ومع ذلك خانة `Net Weight` كتبقى مفتوحة للتعديل إلا بغا شي واحد يصححها.

---

### القاعدة 7: تجميع المجاميع فـ الرأس (Header Totals) والتعديل والحذف
1. **عند الحفظ (`add()` و `update()`)**:
   السيرفر كيجمع من جميع السطور (`contents`) ويحفظ فـ الرأس (`productions_outputs`):
   - `total_net_weight` = مجموع `net_weight`
   - `total_gross_weight` = مجموع `gross_weight`
   - `total_number_of_boxes` = مجموع `number_of_boxes`
   - `total_output_type` = جميع الأنواع بلا تكرار مفصولين بـ `" | "` (مثلاً: `"Finished"` أو `"Semi Finished"` أو `"Finished \| Semi Finished"`)
   - `prodcut_name` = جميع المنتجات بلا تكرار بصيغة `"{Product} - {Type}"` مفصولين بـ `" | "`
   - `toal_lot_number` = نفس الـ `lot_number` اللي دخل فـ الرأس. *(انتبه: فـ قاعدة البيانات القديمة مكتوبة `toal_lot_number` و `prodcut_name` بأخطاء إملائية)*.
2. **الحفظ فـ التعديل (`update()`)**:
   - السطور القدام اللي عندهم `item.id` كيتحدثو كاملين (بما فيهم `box_weight` و `pallet_weight` و `lot_number = $request['lot_number']`).
   - **باغ (Bug) مكتشف فـ الكود المرجعي (`ProductionOutputController::update` سطر `3552-3561`)**: إلا زاد شي سطر جديد بدون `item.id` أثناء `update()`، السيرفر نسا ما سجلش فيه `box_weight` و `pallet_weight`! وكذلك واجهة `ProductionOutputAdd.jsx` و `ProductionOutputEdit.jsx` حالياً ما فيهاش أزرار `+` و `-` باش تزيد سطور متعددة واخا الباك-إند فيه `deleteItem/{id}` و `FieldArray`. فـ `FFIERP-main` نخليو `+` و `-` خدامين مع حفظ جميع الخانات.
3. **الحذف (`delete/{id}`)**:
   - كيمسح السجل الرئيسي من `productions_outputs` وكيمسح معاه **جميع السطور المرتبطة بيه** فـ `productions_outputs_items` (`cascade delete`).

---

### القاعدة 8: الطباعة الفورية لـ Semi Finished مقابل الحفظ العادي
- **الزر العادي (`Add Production Output`)**:
  - كيحفظ السجل -> إذا كان `total_output_type == 'Semi Finished'` كيفتح نافذة طباعة التيكي تيرميك -> من بعد كيتيليشارجي ملف `PP...pdf` من `/production-output/pdf/{id}` -> وكيرجع لصفحة `/production-output` بعد ثانية.
- **الزر السريع ديال الطباعة حدا `Semi Finished` (`output_type == '2'`) (`handleSemiFinishedClick`)**:
  - غير يختار المستخدم `Semi Finished` فـ السطر، كيبان حدا Dropdown زر أزرق فيه أيقونة طابعة.
  - قبل ما يصفط للسيرفر، كيتأكد من 3 شروط فـ الواجهة:
    1. واش اختار `product`؟
    2. واش `number_of_boxes > 0`؟
    3. واش `gross_weight > 0`؟
  - كيطلع رسالة تأكيد: `"Submit this production output?"`.
  - إلا وافق: كيحفظ السجل (`POST /production-output/add`) -> كيتيليشارجي الـ PDF -> كيفتح نافذة طباعة **`500x600`** فيها عنوان **`Semi Finished Output Details`**، معلومات الباليط والسطور، و**باركود `CODE128`** -> ومن بعد **1.5 ثانية كيعاود يفرّغ الفورم مع الاحتفاظ بنفس `Location` و `Packaging Type`** باش العامل يكمل الباليط اللي وراه بسرعة! (وعاد من بعد كيرجع لـ `/production-output`).
- **ملاحظة تقنية على الباركود**: فـ `Index.jsx` و `ViewProductionOutput.jsx` استعملو مكتبة **`bwip-js`** (كتولد PNG فـ `<canvas>` لحظياً بدون تأخير وبتصوير واضح للسكانيرات: `code128`, `scale: 4`, `height: 20`, `paddingwidth: 10`) وكتطبع فـ `printWindow.onload` مباشرة، وهي أحسن بكثير من `react-barcode` مع `setTimeout(800ms)` اللي كان فـ `Add`/`Edit`.

---

### القاعدة 9: التبويبات الـ 4، حفظ الفلترات، الإجراءات فـ اللائحة، والملفات المصدرة
1. **حفظ الفلترات (`localStorage`)**:
   - صفحة `Index.jsx` كتحفظ حالة الجدول (`tablePagination`, `tableSorting`, `tableColumnFilters`) فـ `localStorage` باش ما يضيعوش إلا رجع المستخدم للصفحة.
2. **الفلاتر الفوقانية**:
   - `Start Date` / `End Date` (على `shift_date`)، `Location`، `Select Shift` (`1` / `2`)، `Select Product`.
3. **التبويبات الـ 4 فـ اللائحة**:
   - **Tab 1 — Group By Shift Date And Location**: كيجمع الأوزان (`total_net_weight`) ومجموع الصناديق (`total_boxes`) لكل `(shift_date, location)`. والكليك عليه كيدخلك للتفاصيل `/production-output-groupby/{shift_date}_{location}`.
   - **Tab 2 — Productions Output (الافتراضي)**: اللائحة الكاملة مع Pagination وبحث شامل وفرز من السيرفر (`fetchProductionsOutputDataPagination`). *(ملاحظة: فـ البحث الشامل فالكود القديم، مكتوب `product_name` فـ بلاصة `prodcut_name`!).*
   - **Tab 3 — Finished Productions Output**: كيجبد غير اللي عندهم `total_output_type == 'Finished'`.
   - **Tab 4 — Semi Finished Productions Output**: كيجبد غير اللي عندهم `total_output_type == 'Semi Finished'`.
4. **أزرار الإجراءات (Row Actions)** على حساب الصلاحية ونوع المخرج:
   - إذا كان `list === 1` و `total_output_type === 'Finished'` -> **Print Pallet Label**: كيتيليشارجي PDF من `/production-output/pdf/{id}` (`production_output_pdf.blade.php` — وفيه أرقام المحطة القانونية: `N° Exportateur`, `N° station`, `N° ONSSA` كيبانو غير ملي يكون `outputtype == 1`).
   - إذا كان `list === 1` و `total_output_type === 'Semi Finished'` -> **Print Pallet Label**: كيجيب `/production-output/view/{id}` ويطبع التيكي بالباركود عبر **`bwip-js`** فوراً.
   - إذا كان `update === 1` -> **`Edit`**.
   - إذا كان `delete === 1` -> **`Delete`** (مع تأكيد `SweetAlert2`).
5. **تصدير Excel (`FilteredProductionOut.php`)**:
   - كيعطي **12 عمود**: `Barcode Number`, `Lot Number`, `Supplier`, `Product`, `Output Type`, `Date Time`, `Shift`, `Shift Date`, `Net Weight`, `Number Of Boxes`, `Package Type`, `Location`.
   - *(ملاحظة باغ قديم فـ الكود المرجعي)*: فـ Excel كتبو `($packaging_type == 1) ? '10 KG' : '20 KG'` فـ بلاصة `packaging_name`! فـ `FFIERP-main` خاصنا نحطو الاسم الحقيقي ديال الباكاجين (`packagingTypeName`).

---

## 3. الارتباط مع باقي أجزاء السيستيم (Cross-Module Connections)

| المودول المرتبط | كيفاش كيتأثر بـ Production Output؟ |
|---|---|
| **1. Production Feed (سكاناج إعادة التصنيع)** | ملّي كيسكاني شي واحد باركود **ما كيبداش بـ `RM`** (يعني `PP...`), `ProductionFeedController::scanBarcode()` كيقلب فـ `productions_outputs` فين **`total_output_type == 'Semi Finished'`** و `barcode_number == $barcode`:<br>• إلا مالقاهش -> `'Pallet Not Existing '`<br>• إلا كان ديجا مسكاني من قبل (`productions_feeds.feed_type == 'semifinish'` و `palletesation_id == output.id`) -> `'Pallet Already Scanned '`<br>• إلا كلشي مزيان -> كيسجل `ProductionsFeed` بـ `feed_type = 'semifinish'`، `quantity_processed = total_net_weight`، المنتج والنوع والمحطة، وكيحسب `shift` و `shift_date` بـ قاعدة `07:30–19:30`. |
| **2. Production Stocks (ستوك المنتوج النهائي)** | دالة `productionStocks()` و `fetchGroupByPalletTypeData()` كيحسبو **غير `output_type == 1` (`Finished`) بوحدهم!**<br>كيجمعو `net_weight` لكل `(location, product)`، وكينقصو منها الكمية المشحونة (`shipped`) من **`supply_chains_packaging_list_contents`** (اللي كيتسجلو فـ Packing Lists)، وكيعطيو `available = net_weight_total - shipped`. وكيخزنوها فـ `productions_stocks` مع الحفاظ على `real_quantity` اليدوي اللي كيدخلو المسؤول عبر `updateStock`. وكيتفرقو على 3 محطات: `Berries For You (6)`, `Dirafrost (7)`, `Mondial Berry (4)`. |
| **3. Daily Reports & Dashboard** | كيقارنو دخول المادة الأولية (`BL Net Weight`) + الاستهلاك (`quantity_processed` من Feeds) مع مخرجات الإنتاج مقسمة لـ: `Finished` (`Grade A`, `Grade B`, `Crumble`, `Puree`) و `Semi Finished` حسب `shift_date` و `shift` و `location`. |
| **4. Production Inventory & Orders / Supply Chain** | بعض التقارير الثانوية (`ProductionInventoryController::ListingWeekly` و `OrdersController::productionOutitems`) كتعتمد على `pallet_type` فـ الرأس (`3`=Finished, `4`=Decay, `5`=Return, `1`=Reste) و `order` باش تحسب الوزن القياسي للصناديق (`4`, `10`, `14`, `16` كغ) فـ الـ Packing List. |

---

## 4. الفرق بين المشروع ديالنا (`FFIERP-main`) و GitHub المرجعي (شنو خاص يتصلح/يتزاد؟)

بعد مقارنة جميع ملفات `src/app/(dashboard)/production/output/` و `src/lib/production-validation.ts` فـ `FFIERP-main` مع الكود المرجعي، لقينا هاد الاختلافات الرئيسية:

1. **نظام التصنيف (`palletisationType` مقابل `output_type`)**:
   - فـ `FFIERP-main` كاين 7 أنواع فـ الرأس (`Final product`, `Reste`, `Out Of Program`, `decay`, `Return`, `Small caliber`, `Local Market`) مع ربط إلزامي بـ Sales Order (`orderPoId`)، `ggnNumber`، `caliber`، و `tare`.
   - فـ المرجع الجديد كاين حقل **`Output Type` (`Finished` / `Semi Finished`)** لكل سطر بدون ربط إجباري بـ Sales Order أثناء الإنتاج، وحقل **RM Lot Number** كيجيب **Supplier** أوتوماتيك.
   - *(مهم بزاف)*: فـ `FFIERP-main/feeds/add/page.tsx` حالياً كيجبد غير الباليطات اللي `palletisationType === 'return'`؛ خاص يتوسع باش يشمل **`Semi Finished`** كذلك!
2. **ثغرة توقيت الـ Shifts فـ `FFIERP-main` (`add/page.tsx:308-317`)**:
   - فـ `FFIERP-main` حالياً كاتب: `8.5..19` (Shift 1) و `20.5..24` / `0..7` (Shift 2). هاد الشي كيخلي الأوقات ما بين **`07:01–08:29`** و **`19:01–20:29`** خاويين بلا Shift! خاصها تتبدل لـ **`07:30–19:30`** و **`19:31–07:29`**.
3. **حساب الـ Net Weight**:
   - فـ `FFIERP-main` كاين خانة وحدة د `tare` إجمالية لكل الباليط (`gross - tare`) مع ماتريكس التثبت من عدد الصناديق (`production-validation.ts`).
   - فـ المرجع كاينة معادلة أدق على كل سطر: `gross - (boxes * box_weight + pallet_weight)`.
4. **البحث التلقائي عن الـ RM Lot وتعبئة الـ Supplier**:
   - غير موجود حالياً فـ `FFIERP-main` (كاين غير بحث على `lotNumber` من نفس الـ Sales Order).
5. **طباعة تيكي `Semi Finished` بالباركود (`CODE128`) والزر السريع**:
   - `export-production-output-pdf.ts` فـ `FFIERP-main` كيطبع PDF موحد وما فيهش صورة الباركود ولا أرقام المحطة القانونية (`N° Exportateur`, `N° station`, `N° ONSSA`)، وما كايناش نافذة الطباعة السريعة بالباركود لـ `Semi Finished`.
6. **تصفية المواسم وقفْل المحطة فـ Listing و Add**:
   - `output/page.tsx` فـ `FFIERP-main` كيجبد `collection(db, 'production_output')` كاملة بلا ما يفيلتري على `seasonId`، و `output/add/page.tsx` واخا كيدير Auto-select لمحطة المستخدم، باقي مخلي المستخدم العادي يقدر يبدل `locationId` بيدو.
7. **التبويبات (Tabs) وحفظ حالة الجدول**:
   - فـ `FFIERP-main` كاين 3 تبويبات (`Shift Date & Location`, `Pallet Type`, `Detailed Output`) وما كاينينش تبويبات **`Finished`** و **`Semi Finished`**، وما كايناش `localStorage` persistence للجدول.
8. **ميزة إضافية موجودة أصلاً فـ `FFIERP-main` (خاص نحافظو عليها)**:
   - استهلاك الـ **`FEUILLARD`** أوتوماتيكياً فـ `stock_situations` عند الإضافة والتعديل والحذف مع `recalculateStockCounters`.
