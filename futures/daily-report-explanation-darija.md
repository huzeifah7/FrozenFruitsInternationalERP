# الشرح الكامل ديال Logic د Daily Report (التقرير اليومي للإنتاج) بـ الدارجة المغربية

هاد الملف كيشرح بالدارجة المغربية وبالتفصيل الكامل جميع القواعد، الحسابات، المعادلات، والشروط (`Logic & Conditions`) ديال مودول **Daily Report (`Rapport Journalier`)** كما كاينة فـ السيرفر (`frozen-fruits-backend` بـ Laravel) وفـ الواجهة (`frozen-fruits-frontend` بـ React)، وكيفاش كيربط بين **Raw Materials** و **RM Stock** و **Production Feed** و **Production Output** و **Supply Chain**، مع ذكر الأخطاء اللي كاينة فـ الكود المرجعي والفروقات مع المشروع ديالنا (`FFIERP-main`).

---

## 1. النظرة العامة: شنو كاين فـ الـ Repo المرجعي؟

فـ المشروع المرجعي (`frozen-fruits-*`) كاينين **3 ديال الأنظمة** مرتبطين بالتقرير اليومي، خاصنا نفرقو بينهم مزيان:

1. **التقرير اليومي الرئيسي — "Rapport Journalier" (`production_daily_reports` — Module ID `461`)**:
   - هذا هو التقرير الرسمي والفعّال ديال معمل الفواكه المجمدة (`src/productiondailyreports/`).
   - **كيتكريا أوتوماتيكياً** لكل `(تاريخ Shift + رقم Shift + المحطة/Location + المنتوج/Product)` فيه إنتاج مسجل فـ `productions_outputs`.
   - كيجمع **6 ديال الأقسام** فـ صفحة وحدة وتقرير Excel واحد بالفرنسية (`FFI RP ...xlsx`):
     1. **Gestion de Stock** (المادة الأولية اللي وصلات + المادة الأولية اللي فـ الستوك).
     2. **Gestion de Production** (كل `Lot` شحال تستهلك منه RM وشحال خرج Semi-Finished + نسبة المردودية `%`).
     3. **Gestion de Conditionnement PF** (شحال دخل Semi-Finished للتعبئة مقابل شحال خرج Produit Fini بالكارطون + `Rendement PF %`).
     4. **Produits Finis Non Conformes** (المنتوج النهائي غير المطابق — كيتعمر يدوياً).
     5. **Produits Finis Conformes** (الستوك المتوفر الصالح من المنتوج النهائي).
     6. **Les Consommables & Commentaires** (المستهلكات بحال السلوفان والسكوتش والكارطون + الملاحظات + مسؤول الإنتاج).
2. **تقرير الـ Dashboard (`ProductionOutputController::dailyReports*` و `ProductionDashboardDailyReport.jsx`)**:
   - جدول مختصر كاين فـ Production Dashboard وكيدخل لـ صفحة تفاصيل فيها **7 ديال التبويبات** (`Total reception`, `Total Consumption`, `Grade A`, `Grade B`, `Crumble`, `Puree`, `Semi Finished`) مع Export Excel.
3. **النظام القديم ديال الأفوكا والـ Caliber (`daily_production_reports` و `listingGroupByCaliber`)**:
   - نظام قديم ديال محطات الفواكه الطرية (`Decay`, `Return`, `Pending Pallets`, `Small Calibers`, `Status: Pending/Published/Released`). **ما بقاش مستعمل** فـ التقرير اليومي الجديد، ولكن `FFIERP-main` حالياً مبني على هاد النظام القديم!

---

## 2. جميع القواعد والشروط (Conditions) — بدون ما ننساو حتى قاعدة

### القاعدة 1: الصلاحيات (`FindModuleById(461)`)
- رقم المودول ديال Daily Report هو **`461`**:
  - `list === 1`: ضروري باش تدخل للائحة `/dailyreports` ولتفاصيل التقرير `/dailyreports-view/...` (إلا ما عندكش كيرجعك لـ `/404`).
  - `update === 1`: كيتحكم فـ تعديل **`Production Manager`** فـ اللائحة.
  - *(ملاحظة فـ الكود المرجعي)*: فـ صفحة التفاصيل (`ProductionDailyReportView.jsx`) نساو ما يديروش شرط `permission.update` على تعديل RM Stock و Non-Conform و Consumables و Comments — فـ `FFIERP-main` خاصنا نحميوهم كاملين بـ `canEdit`.

---

### القاعدة 2: الكرياسيون الأوتوماتيكية ديال التقارير (`POST /daily-report/listing-new`)
غير كتحل صفحة اللائحة ديال **Daily Report**:
1. السيرفر كيجيب الموسم المفعل (`settings_seasons` فين `status = 1`) — *(وكيخدم غير فـ `season_id == 1` فـ الكود المرجعي!)*.
2. كيسكاني جدول **`productions_outputs`** مربوط مع `productions_outputs_items` و `products` داخل تواريخ بداية ونهاية الموسم، وكيدير `GROUP BY` على:
   - **`shift_date`** (تاريخ الـ Shift)
   - **`shift`** (`1` ولا `2`)
   - **`location`** (`location_name`)
   - **`productname`** (اسم المنتوج الأساسي بحال `Raspberry`, `Strawberry`...)
3. لكل تركيبة `(shift_date, shift, location, productname)` لقاها ومازال ما كايناش فـ جدول `production_daily_reports`: **كيكريي ليها سطر جديد أوتوماتيكياً**.
4. كيرجع جميع السطور مرتبين من الجديد للقديم (`orderBy shift_date DESC`).
5. **شرط مهم بزاف**: إلا كان شي Shift فيه غير `Raw Materials` ولا `Production Feed` ومازال ما تسجل فيه **حتى شي `Production Output`**، ما كيتكرياش ليه Daily Report حتى يتسجل أول Output!
6. فـ اللائحة (`Index.jsx`): كيبانو 5 أعمدة (`Shift Date`, `Shift`, `Location`, `Product`, `Production Manager`).
   - إلا كليكيتي على أول 4 أعمدة كيديك لـ صفحة التفاصيل `/dailyreports-view/{shift_date}_{shift}_{location}_{productname}`.
   - إلا كليكيتي على **`Production Manager`** (وعندك `update === 1`) كتفتح نافذة SweetAlert2 باش تكتب سمية مسؤول الإنتاج (`GET /daily-report/update-production-manager/{id}/{name}`).

---

### القاعدة 3: القسم 1 — تدبير الستوك (`Gestion de Stock` — `sec1`)

هاد القسم فيه جوج سطور:

1. **المادة الأولية اللي وصلات (`Raw Materials Received` / `Matière première reçue`)**:
   - كيجمع `SUM(raw_material_palletisations.net_weight)` مربوط مع `raw_materials` بشرط:
     - `raw_materials.shift_date == $date`
     - `raw_materials.location == $location`
     - `raw_material_palletisations.used == 1`
     - `raw_material_palletisations.product == $product_id`
   - **شرط دقيق**: هنا **ما كاينش فلتر ديال `shift`**! يعني كيجيب مجموع الاستقبال ديال **النهار كامل** فـ ديك المحطة ولدك المنتوج:
     - **`Grade A`**: `type == 1`
     - **`Grade B`**: `type == 2`
     - **`Total`**: `Grade A + Grade B`

2. **المادة الأولية اللي بقات فـ الستوك (`Raw Materials in Stock` / `Matière première en stock`)**:
   - كيجيب جميع `palletesation_id` اللي ديجا تستهلكو فـ `productions_feeds` (`feed_type = 'raw'`).
   - كيجمع `SUM(raw_materials_stocks.quantity_processed)` بشرط `(shift_date, shift, location, product)` وبشرط الباليط **ما تكونش** ضمن اللي تستهلكو (`NOT IN`).
   - كيقسمهم لـ `Grade A` و `Grade B` و `Total = A + B`.
   - **آلية التجميد والتعديل اليدوي (Snapshot + Manual Override)**:
     - أول مرة كيتحل فيها التقرير (`rm_stock_update_a == 0`): السيرفر كيخزن هاد الأرقام فـ `production_daily_reports` (`rm_stock_material_grade_a/b/total`) وكيقلب `rm_stock_update_a/b/total = 1`!
     - من بعد، الواجهة والـ Excel كيبقاو يعرضو غير القيم المخزنة فـ الداتابيز، والمستخدم يقدر يكليكي على أي وحدة فيهم (`Grade A`, `Grade B`, أو `Total`) ويعدلها يدوياً عبر 3 Routes منفصلين (`update-rm-a`, `update-rm-b`, `update-rm-total`).
     - *(ملاحظة)*: إلا عدلتي `Grade A` ولا `Grade B`، راه `Total` ما كيتبدلش أوتوماتيكياً حيت عندو تعديل بوحدو!

---

### القاعدة 4: القسم 2 — تدبير الإنتاج والمردودية (`Gestion de Production` — `sec12`)

هاد القسم هو قلب التقرير: كيقارن لكل **`Lot`** شحال دخل ديال المادة الأولية وشحال خرج ديال **Semi-Finished**، وكيحسب المردودية (`Rendement`):

1. كيجيب كل `raw_material_id` تستهلك فـ `productions_feeds` (`feed_type = 'raw'`, `used = 1`) فـ نفس `(shift_date, shift, location, product_id)`.
2. لكل **`Lot`**:
   - **المزود (Supplier)**: كيتعرض بالشكل `"{اسم المزود} ({note ديال Raw Material})"` (مثلاً: `Winberry (TOUT VENANT)`).
   - **رقم اللو (`Lot Number`)**.
   - **استهلاك RM (`Grade A` و `Grade B`)**: مجموع `raw_material_palletisations.net_weight` اللي تستهلك من داك اللو (`type = 1` لـ Grade A و `type = 2` لـ Grade B).
   - **الإنتاج النصف مصنع (`Semi-Finished`) من نفس اللو**:
     - كيقلب فـ `productions_outputs` + `productions_outputs_items` فين `total_output_type = 'Semi Finished'` و `lot_number LIKE %lot_number%` ونفس `(shift_date, shift, location, product)`، وكيقسم الوزن على 3:
       - `SF Grade A` (`%- Grade A`)
       - `SF Grade B` (`%- Grade B`)
       - `SF Puree` (`%- Puree`)
   - **مردودية Grade A لكل اللو (`% S.F Grade A`)**:
     ```text
     semi_a_percentage = (grade_a_feed != 0) ? (semi_a / grade_a_feed) * 100 : 0
     ```
3. **المجاميع والمردودية الإجمالية (`sec12_result`)**:
   - **Total consommation (مجموع الاستهلاك)**: `sum_grade_a_feed + sum_grade_b_feed`.
   - **Total Semi Finished**: `sum_semi_a + sum_semi_b + sum_semi_puree`.
   - **النسب الإجمالية** (كلهم مقسومين على `Total consommation`):
     - `% SF Grade A` = `(sum_semi_a / Total consommation) * 100`
     - `% SF Grade B` = `(sum_semi_b / Total consommation) * 100`
     - `% SF Puree` = `(sum_semi_puree / Total consommation) * 100`
     - **`Rendement semi fini`** = `(Total Semi Finished / Total consommation) * 100`

---

### القاعدة 5: القسم 3 — التعبئة النهائية (`Gestion de Conditionnement PF` — `sec3` و `sec33`)

هاد القسم فيه **جوج جداول متقابلين** باش يحسب مردودية التعبئة (`Rendement PF`):

1. **الجدول اليسار — المادة المعالجة (`Processed Material` / `Semi Fini Traité` — `sec3`)**:
   - كيجيب الباليطات ديال **Semi-Finished** اللي تعاودو دخلو للخط فـ `productions_feeds` (`feed_type = 'semifinish'`) فـ نفس `(shift_date, shift, location, product)`.
   - كيجمع الوزن ديالهم على حسب النوع: `Grade A`، `Grade B`، `Puree`.
   - **المجموع (`feed_total`)**: `feed_A + feed_B + feed_Puree` *(ملاحظة: `Crumble` ما داخلش فـ `feed_total` فـ الكود المرجعي!)*.

2. **الجدول اليمين — المنتوج النهائي المعبأ (`Finished Product` / `Produit Fini Conditionné` — `sec33`)**:
   - كيدوز على 4 Grades: **`Grade A`، `Grade B`، `Crumble`، `Puree`**.
   - كيجيب من `productions_outputs` (`total_output_type = 'Finished'`) فـ نفس `(shift_date, shift, location, product)`، وكيدير `GROUP BY packaging_type`.
   - **قاعدة حساب الوزن هنا مختلفة ومهمة بزاف**:
     - ما كيستعملش وزن الميزان (`total_net_weight`)! وإنما كيضرب **عدد الكارطونات × الوزن النظري ديال نوع الكارطون (`packagetype.kg`)**:
       ```text
       Total = SUM(total_number_of_boxes) × packagetype.kg
       ```
     - وإلا كان نفس الـ Grade معبأ فـ جوج أنواع د الكارطون (مثلاً `10 KG` و `20 KG`) كيعرضهم مفروقين بفاصلة: `Boxes: 120, 45` و `Packing: 10, 20` وكيجمع الـ Total ديالهم.
   - **مجموع المنتوج النهائي (`allgrade_sum`)**: `Grade A + Grade B + Crumble + Puree`.
   - **مردودية المنتوج النهائي (`Rendement PF %`)**:
     ```text
     pf_percentage = (feed_total > 0 && allgrade_sum > 0) ? (allgrade_sum / feed_total) * 100 : 0
     ```

---

### القاعدة 6: القسم 4 — المنتوج غير المطابق (`Non-Conform Product`)
- كيتدخل **يدوياً** (`POST /daily-report/update/{id}`): 4 حقول رقمية (`>= 0`): `Grade A`, `Grade B`, `Crumble`, `Puree`.
- كيتخزنو فـ `production_daily_reports` وكيتحط `updated = 1`.

---

### القاعدة 7: القسم 5 — المنتوج المطابق / الستوك المتوفر (`Conform Product`)
- السيرفر المرجعي كيحسب **جوج حوايج**:
  - `sec5`: ستوك المحطة ناقص Non-Conform — **ولكن هادا معلق (`commented out`) فـ الواجهة وفـ Excel!**
  - `new_finished_product` (**هادا هو اللي كيبان فعلياً**): لكل Grade (`Grade A`, `Grade B`, `Crumble`, `Puree`) كيحسب:
    - مجموع الإنتاج النهائي (`output_type = 1`) **فـ الموسم كامل** فـ ديك المحطة (`location`)
    - **ناقص** مجموع اللي تشارجا وتصيفط فـ `supply_chains_packaging_list_contents` (`item_location == location` و `id != 1`)
    - *(وفيه واحد التصحيح يدوي مكتوب بالكود `- 6940` خاص بـ `location == 4 && product == 8` — ما خاصناش نكوبيوه فـ `FFIERP-main`!)*.
- **انتباه**: يعني القسم 5 كيعرض **الستوك الإجمالي المتوفر ديال الموسم فـ ديك المحطة** (ماشي ديال داك الـ Shift بوحدو، وما كينقصش منه `Non-Conform`).

---

### القاعدة 8: القسم 6 — المستهلكات (`Consumables`) والملاحظات (`Comments`)
- **المستهلكات (`POST /daily-report/update-comsumble/{id}`)**: 6 حقول يدوية كتتعدل بنافذة وحدة:
  1. `cellophane` (مسميا **`Film Alimentaire`** فـ Excel)
  2. `scotch` (**`Scotch`**)
  3. `pl_10_kg` (**`PL 10 KG`**)
  4. `pl_20_kg` (**`PL 20 KG`**)
  5. `carton_10_kg` (**`Carton 10 KG`**)
  6. `carton_20_kg` (**`Carton 20 KG`**)
- **الملاحظات (`POST /daily-report/update-comments/{id}`)**: نص حر `comments`.

---

### القاعدة 9: تقرير Excel (`GET /daily-report-export/{id}`)
- كيخرج ملف Excel منظم فـ صفحة A4 عرض كامل (`11 عمود A..K`) بالفرنسية، بسمية:
  **`FFI RP {shift_date} {location_name} - Shift {shift} {productname} .xlsx`**
- فيه اللوغو ديال FFI، الكود `FFI-PR-ENR-01`، معلومات الـ Shift ومسؤول الإنتاج، والأقسام 6 كاملين بنفس الترتيب والألوان.

---

### القاعدة 10: تقرير الـ Dashboard الثانوي (`ProductionDashboardDailyReport`)
- كيخدم عبر `ProductionOutputController::dailyReports` و `dailyReportsDetail`:
  - كيعرض ملخص لكل `(shift_date, location, shift)` لمنتوج محدد مع **7 ديال الـ Tabs** للتفاصيل وExport Excel.
  - فـ حساب `Total Reception (bl_net_weight)` كيستعمل قاعدة خاصة بقاعدة البيانات القديمة:
    - إلا كان `raw_materials.id > 357`: كيجمع `grade_a_bl_weight + grade_b_bl_weight`.
    - وإلا كان `<= 357`: كياخد `net_weight`.

---

## 3. أخطاء ومشاكل كاينة فـ الـ Repo المرجعي (خاصنا نتفاداوها!)

1. **Bug فـ عرض `Non-Conform Product` (`ProductionDailyReportView.jsx:1010-1016`)**:
   - الخلايا ديال `Grade B` و `Crumble` و `Puree` كيشوفو واش `grade_a` عامرة (`value.valuess?.grade_a ? ... : "0"`)! يعني إلا كانت `Grade A = 0`، وخا تعمر `Grade B` ولا `Puree` كيبقاو يبانو `"0"`!
2. **Bug فـ العناوين ديال تعديل RM Stock (`ProductionDailyReportView.jsx:480, 520`)**:
   - نافذة تعديل `Grade B` ونافذة تعديل `Total` كيبينو العنوان بالغلط `'Update Raw Materials in stock Grade A'`.
3. **تجميد RM Stock من أول زيارة (`rm_stock_update_a = 1`)**:
   - غير شي واحد يحل التقرير أول مرة فالوسط ديال الـ Shift، الأرقام ديال RM Stock كيتجمدو فـ الداتابيز وما كيبقاوش يتحدثو إلا تسكاناو باليطات جداد! الأحسن نخليوهم Live حتى يعدلهم شي واحد يدوياً (مع زر Reset to Live).
4. **خطر تكرار الوزن فـ القسم 2**:
   - الكود كيربط `productions_outputs_items` وكيجمع `productions_outputs.total_net_weight` (وزن الباليط كامل) — إلا كانت باليط فيها جوج `items` بنفس رقم اللو، كيتحسب الوزن مضوبل! خاصنا نجمعو `net_weight` ديال كل `item`.
5. **كود ميت ومغلوط فـ القسم 1 (`lines 307-327`)**:
   - كيحسب `ProductionsFeed` بمفاتيح `[1]` و `[2]` (غلط حيت النوع string) ومن بعد كيمسح النتيجة ويعوضها بـ `RawMaterialsStock`.
6. **تصحيح مكتوب بالحرف (`- 6940`)**:
   - فـ القسم 5 كينقص `6940` يدوياً فـ الكود لـ `location == 4 && product == 8`.
7. **خطأ مطبعي فـ Excel (`lines 1706, 1710`)**:
   - العمود `D` والعمود `H` بجوج مكتوب فيهم `'Nombre de carton'` (فـ حين العمود `H` فيه وزن الكارطون `Packing KG`).
8. **خدام غير فـ Season 1**:
   - جميع الدوال فيها `if ($season_id == 1)` — يعني فـ الموسم 2 ما كيطلع والو!

---

## 4. المقارنة مع المشروع ديالنا (`FFIERP-main`): شنو ناقص وشنو خاص يتصلح؟

ملي فحصنا الملفات الحالية فـ `FFIERP-main` (`src/app/(dashboard)/production/daily-reports/**` و `src/lib/export-daily-production-report.ts`)، لقينا هاد **6 ديال الفروقات والمشاكل الكبار**:

| # | المشكل / النقص فـ `FFIERP-main` | التفاصيل |
|---|---|---|
| **1** | **مبني على النظام القديم ديال الأفوكا والـ Caliber** | الصفحات الحالية فيها غير `Calculated Reports (Final/Out of Program/Return/Decay/Pending)` و `Manual Reports` و `Group By Caliber` — **وما فيهاش نهائياً "Rapport Journalier"** بالأقسام 6 ديال الفواكه المجمدة (RM Received/Stock، Per-Lot Semi-Finished & Yield، Conditionnement PF & Rendement PF، Non-Conform، Conform Stock، Consumables، Production Manager، Comments، وExcel الفرنسي `FFI RP`). |
| **2** | **ما كاينش تقسيم بالمنتوج (`Product`)** | التقرير المحسوب كيجمع غير بـ `(shiftDate, location, shift)` — يعني كيتخلطو الفواكه (`Raspberry` مع `Strawberry`...) فـ سطر واحد فبلاصة تقرير مستقل لكل منتوج! |
| **3** | **Bug فـ جلب `Reste` ديال الـ Shift اللي فات (`details/.../client.tsx:126`)** | الكود كيدير `where('shift', '==', shift)` فبلاصة `where('shift', '==', prevShift)` — يعني كيجيب الباليطات الباقيين ديال الـ Shift الغالط! |
| **4** | **Bug فـ توقيت الـ Shifts (`export-daily-production-report.ts:27-34`)** | كيستعمل `08:00–19:00` لـ Shift 1 و `21:00–07:00` لـ Shift 2 — مخلي **3 سوايع خاويين (`07:01–07:59` و `19:01–20:59`)** كيرجعو `shift = ''`! فـ حين القاعدة الرسمية هي **`07:30–19:30`** و **`19:31–07:29`**. |
| **5** | **الأفوكا مكتوبة Hardcoded فـ Excel (`export-daily-production-report.ts`)** | ملف Excel الحالي كاتب بالثابت `'Avocado'` وأنواع الأفوكا (`Zutano, Bacon, Fuerte, Hass conv, Hass bio, Lamb Hass`) فبلاصة الفواكه المجمدة والـ Grades (`Grade A, Grade B, Crumble, Puree`). |
| **6** | **ما كايناش فلترة بالموسم ولا الصلاحيات** | صفحة `daily-reports/page.tsx` كتجيب جميع التقارير من كل المواسم بلا `selectedSeasonId` وما كتستعملش `usePermissions` (أي مستخدم يقدر يزيد/يعدل/يمسح). |

---

## 5. الخلاصة للتطبيق فـ `FFIERP-main`
الملف التقني الإنجليزي المرافق ([daily-report-implementation.md](file:///c:/Users/HP/OneDrive/Desktop/EO%20Websites/FFIERP-main/futures/daily-report-implementation.md)) فيه البنية الكاملة ديال Firestore، جميع المعادلات والـ Edge Cases، مخطط Excel، ولائحة الفحص (`Verification Checklist`) باش نطبقو **Rapport Journalier** كامل ومصحح فـ `FFIERP-main` بدون ما ننساو حتى شرط.
