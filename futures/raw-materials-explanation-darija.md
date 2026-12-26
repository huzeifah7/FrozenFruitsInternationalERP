# الشرح الكامل ديال Logic د Raw Materials (بـ الدارجة المغربية)

هاد الملف فيه شرح مبسط ومفصل بالدارجة المغربية لجميع القواعد (Logic & Conditions) اللي كاينة فـ السيرفر (`frozen-fruits-backend` بـ Laravel) وفـ الواجهة (`frozen-fruits-frontend` بـ React) ديال **Raw Materials (المواد الأولية)**، كيفاش خدامة خطوة بخطوة، وشنو خاص يتصلح ولا يتزاد فـ المشروع الجديد ديالنا (`FFIERP-main` بـ Next.js و Firestore).

---

## 1. النظرة العامة: كيفاش كيمشي المسار ديال Raw Material؟

ملّي كتجي شي شاحنة (Camion) عامرة فواكه (Framboise, Fraise, Myrtille, Abricot...) للـ Station، كنسجلو **Réception وحدة** (`raw_materials`)، ولكن هاد الـ Réception كتجمع فيها **4 ديال الحوايج مجموعين**:

1. **معلومات الشاحنة والـ Lot (`raw_materials`)**: التاريخ والوقت، الـ Shift، الفيرمة، الفورنيسور، السائق، الماتريكول، الملاحظات، والفاكتورة/BL.
2. **الـ Palettes (`raw_material_palletisations`)**: كل باليط عندو Barcode بوحدو كيبدأ بـ `RM` (بحال `RM0004227`)، النوع (`Grade A` ولا `Grade B`)، المنتج، عدد الصناديق (`Number of Boxes`)، الوزن الإجمالي (`Gross Weight`)، وزن الصندوق الواحد (`Boxes weight`)، وزن الباليط الخاوي (`Pallet Weight`)، والوزن الصافي (`Net Weight`).
3. **وزن الـ BL (`raw_material_bl_weights`)**: الوزن اللي جاي مكتوب فـ Bon de Livraison مقسم على حسب المنتج و النوع (`Grade A` ولا `Grade B`).
4. **مراقبة الجودة (`raw_material_quality_checks`)**: العينات (`Samples`) اللي خدا فريق الجودة (شحال من غرام فالعينة، نسبة الفاكهة غير الناضجة `Unripe`، الناضجة `Ripe`، المشوهة `Deformed`، والقرار واش `Accepted` ولا `Not Accepted`).

وهاد الـ Raw Material كيرتبط مباشرة مع **5 د لي مودول آخرين**:
- **Pricing** (تسعير Grade A و Grade B وحساب المبلغ الإجمالي للفورنيسور).
- **Supplier Balances** (الحساب المالي مع الفورنيسور / الفلاح).
- **Crates Follow-up** (تتبع الصناديق اللي دخلو واللي خرجو مع كل ماتريكول وفورنيسور).
- **RM Stock و Production Feed** (سكاناج ديال الباركود `RM...` باش يدخلو للستوك ولا للخط د الإنتاج).
- **Decay Stock Follow-up** (تتبع الديشي Grade A حسب `shift_date`).

---

## 2. القواعد والشروط الكاملة (Conditions) — بدون ما ننساو حتى حاجة

### القاعدة 1: نظام المواسم (Seasons Partitioning)
فـ السيستيم القديم، كل حاجة مقسومة على حسب الموسم اللي خدام حاليا (`settings_seasons` فين `status = 1`):
- إذا كان **Season 1**: كيخدم بـ طابلوات `raw_materials`، `raw_material_palletisations`، `raw_material_bl_weights`، `raw_material_quality_checks`...
- إذا كان **Season 2**: كيخدم بـ طابلوات `_two_seasons` بحال `raw_materials_two_seasons`، `raw_material_palletisations_two_seasons`...
- **شرط الفلترة**: فـ أي ليستة (Listing أو Group By أو Excel)، كيجبد فقط السجلات اللي `created_at` ديالهم كاين ما بين `start` (بداية اليوم `00:00:00`) و `end` (نهاية اليوم `23:59:59`) ديال الموسم المفعل.
- *(ملاحظة تقنية مكتشفة فالكود القديم)*: فـ `RawMaterialController.php`، فـ `view()` و `update()` ديال Season 2 نساو واستعملو `RawMaterialBlWeight` فـ بلاصة `RawMaterialBlWeightsTwoSeason`. خاصنا فالمشروع الجديد ديال Firestore نتفاداو هاد المشكل ونعطيو `season_id` موحد لجميع الوثائق (`raw_materials` و `palletizations`).

---

### القاعدة 2: الصلاحيات وقفْل المحطة (Permissions & Role Lock)
- رقم المودول ديال Raw Materials هو **42** (`FindModuleById(42)`):
  - `list === 1`: يقدر يشوف اللائحة، الـ KPIs، الـ PDFs، ويدخل لصفحة View.
  - `add === 1`: يبان ليه زر `+` ويدخل لصفحة Add.
  - `update === 1`: يبان ليه زر `Edit` ويدخل للتعديل.
  - `delete === 1`: يبان ليه زر `Delete`.
- **شرط القفل على المحطة (`role_id == 0`)**:
  - فـ صفحة الإضافة (`AddRawMaterial.jsx`)، إلا كان المستخدم عندو `role_id == 0` (خادام عادي فـ محطة وحدة)، الـ Dropdown ديال **Location** كيتفيلتر وكيبقى فيه **غير المحطة ديالو (`user_location`)** بوحدها، ما يقدرش يختار محطة أخرى.
  - أما إلا كان Admin (`role_id != 0`)، كيبانو ليه جميع المحطات الفعالة (`status = 1`) ولكن المحطة ديالو كتكون هي Default.

---

### القاعدة 3: حساب الـ Shift و `shift_date` (التوقيت العملي د المصنع)
هادي قاعدة مهمة بزاف فالمصنع: النهار عندهم ما كيبداش مع `00:00` د الليل، كيبدا مع `07:30` الصباح!

من الساعة والدقيقة ديال `date_time`، الباك-إند (`generateLotNumber` و `editGenerateLotNumber`) والفرونت-إند (`RmstockAdd` و `ProductionFeedAdd`) كيحسبو `total_minutes = (hour * 60) + minute` وكيعطيو:
- **من `07:30` حتى `19:30` (`450 <= minutes <= 1170`)**:
  - `shift = 1` (الشيفت الأول)
  - `shift_date` = نفس النهار ديال `date_time` (`YYYY-MM-DD`).
- **من `19:31` حتى `23:59` (`minutes >= 1171`)**:
  - `shift = 2` (الشيفت الثاني - الليل قبل منتصف الليل)
  - `shift_date` = نفس النهار ديال `date_time`.
- **من `00:00` حتى `07:29` (`minutes <= 449`)**:
  - `shift = 2` (تكملة الشيفت الثاني بعد منتصف الليل)
  - **`shift_date` كيرجع نهار اللور (`date - 1 day`)!**
  - *مثال*: يلا جات شاحنة نهار `2026-11-24` مع `02:15` د الصباح، راه كتحسب فـ `shift = 2` ديال نهار **`2026-11-23`**.

*(تنبيه لـ `FFIERP-main`)*: حاليا فـ `raw-material-form.tsx` كاين 3 د لي شيفت (`Shift 1, 2, 3`) بتوقيت `6-14 / 14-22 / 22-6` وما كايناش قاعدة ترجيع `shiftDate` بـ نهار للور بعد منتصف الليل! خاصها تبدل لـ Shift 1 (`07:30–19:30`) و Shift 2 (`19:31–07:29` مع `-1 day`).

---

### القاعدة 4: كيفاش كيتولد الـ Lot Number والشروط ديالو؟
الـ Lot Number كيكون بحال هكا: `01-241126A01AP-BFY`
التركيبة ديالو هي:
```
{الترتيب 01}-{النهار DD}{الشهر MM}{العام YY}{كود الفيرمة}{كود الفاكهة}{كود المحطة}
```

1. **كود المحطة (Location Suffix)** فـ الكود القديم (مربوط بالـ ID د المحطة):
   - `location == 3` -> `-R`
   - `location == 4` -> `-MB` (Mondial Berry)
   - `location == 5` -> `-N`
   - `location == 6` -> `-BFY` (Berries For You)
   - `location == 7` -> `-DF` (Dirafrost)
   - *(فـ `FFIERP-main` ولى عندنا حقل `locationTag` فـ Processing Lines و `farmTag` فـ Main Farms باش ما يكونوش IDs جامدين).*
2. **التاريخ فالـ Lot Number**: كياخد **`shift_date`** (ماشي التاريخ العادي!) وكيدير منو `DDMMYY`.
3. **الترتيب التسلسلي (`01`, `02`, `03`...)**:
   - **فـ الإضافة (Add)**: كيمشي يقلب على آخر سجل فـ `raw_materials` عندو نفس:
     **`shift_date` + `location` + `product_name`**.
   - إلا لقى سجل قديم وتطابق `shift_date`، كياخد أكبر `lot_number_increament` وكيزيد عليه **`+ 1`** (مكتوب بـ رقمين بحال `02`).
   - إلا مالقاش حتى سجل بهاد الثلاثي (`shift_date + location + product`)، كيبدا من **`01`**.
   - هاد الكود كيتعاود يتولد أوتوماتيك فـ الواجهة كل مرة كيتبدل فيها: `date_time`، `farmer`، `location`، أو `lot_number_product` (المنتج).
4. **مفتاح الحساب المخفي (`lot_number_for_calculation`)**:
   - كيخزنو معاه كود خفي بهذا الشكل: `01_2026-11-24_A01-AP-BFY` باش الباك-إند يقدر يقسم `_` ويجبد `lot_number_increament` والـ `shift_date` بسهولة.
5. **الشرط ديال عدم التكرار (`checkLotNumber` / `editCheckLotNumber`)**:
   - إلا بدّل المستخدم الـ Lot Number بيدو فـ الخانة، كيمشي للسيرفر يتأكد واش كاين شي سجل آخر عندو نفس `(lot_number_increament, shift_date)`.
   - إلا كان موجود فـ Add -> كيعطي خطأ `422: This Lot Number is already Exist`.
   - فـ Edit (`editGenerateLotNumber`): إلا بقى فـ نفس `(shift_date, location, product_name)` ديال السجل الحالي، **كيحافظ على نفس الرقم التسلسلي وما كيزيدش +1**؛ غير إلا بدل التاريخ/المحطة/المنتج عاد كيمشي يشوف آخر رقم متاح ويزيد +1.
6. **دالة التنظيف للطباعة (`cleanCode`)**:
   - ملي كنبغيو نطبعو الباركود ديال الباليط ولا PDF د الإستقبال، كتحيد النهاية `(-MB|-BFY|-DF)$` من الـ Lot Number باش يبان نقي فـ التيكي.

---

### القاعدة 5: الـ Palletisation والـ Barcode وحساب الوزن الصافي (Net Weight)

#### أ. كيفاش كيتخلق Barcode جديد (`RM0000001`)؟
- كل مرة كتبرك على `+` باش تزيد سطر د باليط (سواء الفوق ولا فآخر سطر):
  - الزر كيتعطل (`disabled`) وكيتسنى `500ms` باش ما يبركش العامل جوج مرات بالغلط ويخرج نفس الباركود.
  - كيعيط لـ `GET /helper/next-raw-material-pallet`:
    - كيشوف آخر `barcode` فـ جدول الباليطات، كيحيد `"RM"`, كيزيد `+1`، وكيرجع `RM` متبوع بـ 7 أرقام (مثلا `RM0004227`).
    - **مهم جدا**: السيرفر كيكريي سطر فـ قاعدة البيانات **ديك الساعة بـ `used = 0`**.
    - وملي كتبرك على Save فـ `RawMaterialController::add` أو `update`، السيرفر كيمشي يقلب على داك الـ `barcode` وكيرد ليه **`used = 1`** ويربطو بـ `raw_material_id`!
    - وجميع الحسابات والإجماليات كيحسبو فقط الباليطات اللي **`used = 1`** (باش إلى حلّ شي واحد صف د باليط وما سجلش الـ Raw Material، ما يتحسبش فالوزن).

#### ب. النسخ التلقائي من السطر الأول (Row Cloning)
- فـ الواجهة (`AddRawMaterial.jsx` و `EditRawMaterial.jsx`)، إلا كان ديجا كاين سطر أول (`palletesation[0]`) وبغيتي تزيد باليط ثاني، السيستيم كينسخ ليك أوتوماتيك من السطر الأول:
  - **النوع (`type`: Grade A / Grade B)**
  - **المنتج (`product`)**
  - **عدد الصناديق (`number_of_boxes`)**
- وكيرجع الأوزان (`gross_weight`, `boxes_weight`, `pallet_weight`, `net_weight`) لـ `0` باش تعمر الميزان الجديد بسرعة.

#### ج. معادلة حساب الوزن الصافي للباليط (`calculatePalletNetWeight`) — مهمة بزاف!
هاد المعادلة كتطبق **لايف (On Change)** فين ما تغير أي واحد من هاد الـ 4 خانات (`number_of_boxes`, `gross_weight`, `boxes_weight`, `pallet_weight`):

$$\text{Net Weight} = \text{Gross Weight} - \Big((\text{Number of Boxes} \times \text{Boxes Weight}) + \text{Pallet Weight}\Big)$$

- **النتيجة كتتفرماطا بـ رقم واحد مور الفاصلة**: `.toFixed(1)`!
- **لاحظ الفرق الضخم**: `Boxes Weight` كيعني **وزن الصندوق الواحد خاوي** (مثلاً `1.5 KG` ولا `2 KG`)، داكشي علاش خاصو يتضرب فـ `Number of Boxes`!
- *(خطأ فـ `FFIERP-main` حالياً)*: فـ الكود ديالنا دابا (`raw-material-form.tsx` سطر 591)، كيدير `gw - bw - pw` **ناسي ما ضربش `bw` فـ عدد الصناديق `boxes`**، وناسي ما كيعاودش الحساب ملي كتبدل خانة `boxes`!
- واخا كيتحسب أوتوماتيك، الخانة ديال `net_weight` كتبقى مفتوحة يقدر يعدلها المستخدم يدويا إلا بغا.
- لتحت ديال طابلو الباليطات كيبان ملخص كيقسم الأرقام على 3: `Grade A`, `Grade B`, `Total` لـ:
  1. مجموع الصناديق (`Total Number Of Boxes`)
  2. مجموع الوزن الإجمالي (`Total Gross Weight`)
  3. مجموع الوزن الصافي (`Total Net Weight` بـ `.toFixed(2)`)

---

### القاعدة 6: الـ BL Weight، فرق الوزن (Weight Difference)، والشروط التاريخية (IDs)

فـ القسم ديال **BL Weight**، يقدر المستخدم يدخل عدة سطور (مثلاً سطر لـ Grade A وسطر لـ Grade B).
الباك-إند ملي كيدير Save (`add`):
- كيحسب `grade_a_bl_weight` = مجموع `net_weight` ديال BL اللي النوع ديالهم `Grade A (1)`.
- كيحسب `grade_b_bl_weight` = مجموع `net_weight` ديال BL اللي النوع ديالهم `Grade B (2)`.
- كيحسب مجموع الباليطات المستعملة (`used = 1`): `raw_material_grade_a` (Grade A) و `raw_material_grade_b` (Grade B).
- `total_net_weight = raw_material_grade_a + raw_material_grade_b`.
- `number_of_boxes` = مجموع `number_of_boxes` فالباليطات المستعملة.
- **`difference` (فرق الوزن)** = `(grade_a_bl_weight + grade_b_bl_weight) - (raw_material_grade_a + raw_material_grade_b)`
  *(يعني: `وزن BL - وزن الباليطات` بالإشارة ديالو: إلا كان موجب راه جا ناقص عن البون ديال الفورنيسور، وإلا سالب راه المصنع وزن كثر من BL)*.
- `product_name` فـ الطابلو الرئيسي كيتعمر بـ أسماء المنتجات اللي كاينة فـ الباليطات مجموعة بـ `|` (مثلاً `Raspberry | Blueberry`).

**الشروط الخاصة بالأرقام التاريخية القديمة (`357` و `656`) فالسيرفر القديم**:
المشروع القديم كان دار جوج تطورات فالنظام ودار `if/else` بالـ ID باش ما يخسرش الداتا القديمة:
1. **شرط `id > 357`**:
   - قبل ID 357 ما كانش جدول `bl_weights`، فكان السيستيم كيعتمد على وزن الباليطات (`grade_a_net_weight`, `grade_b_net_weight`) فـ العرض والتسعير (`total_amount`).
   - فوق ID 357 (`id > 357`)، ولى كيعتمد على **`grade_a_bl_weight`** و **`grade_b_bl_weight`** فـ العرض وفـ حساب `total_amount`.
2. **شرط `id > 656` + اللائحة الخاصة `[630, 604, 643, 440, 644, 652]`**:
   - هاد السجلات هما اللي الـ BL Net Weight ديالهم كيتجمع من جدول `bl_weights` (`grade_a_bl_weight + grade_b_bl_weight`).
   - السجلات الأقدم منها كياخد القيمة القديمة `raw_materials.net_weight`.
*(فـ المشروع الجديد ديالنا `FFIERP-main` ماعندناش هاد الداتا التاريخية د Laravel، يعني ديما كنخدمو بمنطق `blWeights` الجديد: `blNetWeight = gradeABlNetWeight + gradeBBlNetWeight`)*.

---

### القاعدة 7: مراقبة الجودة (Quality Check) والحسابات ديالها
كل سطر فـ Quality Check فيه:
- `simple_number` (رقم العينة، كيتزاد أوتوماتيك `length + 1` ملي كتبرك `+`).
- `simple_size` (وزن العينة بـ الغرام `G`).
- `unripe_fruits` (الفاكهة الخضرا / ما طايباش)، `ripe_fruits` (الطايبة بزاف)، `deformed_fruits` (المشوهة).
- `decision`: **فقط جوج اختيارات** (`Accepted` أو `Not Accepted`).
- `remarks`: ملاحظات الجودة.

فـ صفحة `View` و فـ PDF ديال **Lot Info** و **Fiche de Reception**:
- كيحسب `simple_size_sum` = مجموع أوزان العينات.
- كيحسب **المعدل (Moyenne)** ديال كل مؤشر = `(مجموع القيم ÷ عدد العينات)` بـ رقمين بعد الفاصلة (`number_format($sum / count($checklist), 2)`).
- فـ `FFIERP-main`، كيشوف واش كاين على الأقل عينة واحدة فيها `Not Accepted`: إلا كانت -> القرار العام ديال اللوط كيكون `Not Accepted`، وإلا -> `Accepted`.

---

### القاعدة 8: الحفظ، الطباعة، التعديل، والمسح (Save, Print & Delete Rules)

1. **ملي كتبرك على زر الطابعة (Print) وسط صفحة `Add`**:
   - الكود القديم ما كيطبعش غي هكاك! **أول حاجة كيديرها هي كيصيفط الفورم لـ `POST /raw-materials/add` باش يتسجل اللوط فـ DB**، وكياخد الـ `id` ديال السجل اللي تخلق وكيديرو فـ `formik.values.id` (باش يلا بركتي Print مرة أخرى أو Save ما يخلقش لوط مكرر، غي يدير Update لنفس السجل!). من بعد كيفتح نافذة طباعة `300x300` فيها الباركود `CODE128`.
2. **أزرار الحفظ فـ `AddRawMaterial.jsx`**:
   - **`SAVE & CLOSE`**: كيحفظ السجل، و**أوتوماتيك كيحمل جوج ملفات PDF** (`Lot Info PDF` و `Raw Material Reception PDF`)، من بعد كيتسنى 5 ثواني ويديك للائحة `/raw-materials`.
   - **`SAVE & NEW`**: كيحفظ السجل، كيحمل جوج PDFs، وبعد 5 ثواني كيحل ليك صفحة `/raw-materials-add` خاوية جديدة.
3. **المسح فـ صفحة التعديل (`Edit`)**:
   - يلا مسحتي باليط / BL Weight / Quality Check جديد باقي ما تسجلش فـ DB: كيتحيد غير من الفورم.
   - يلا مسحتي سطر قديم **ديجا كاين فـ DB** (عندو `id`):
     - الباليط: كيخرج ليك Confirmation د المتصفح (`window.confirm`)، ويلا أكدتي كيمسحو **ديك الساعة مباشرة من DB** (`delete-barcode/{id}`).
     - BL Weight و Quality Check: كيتمسحو **ديك الساعة مباشرة من DB** (`delete-bl-weight/{id}` و `delete-quality-check/{id}`).
4. **مسح السجل كامل (`delete/{id}`)**:
   - كيمسح جميع الباليطات المرتبطة بيه (`raw_material_palletisations`) وكيمسح سجل `raw_materials`.
   - *(ملاحظة مهمة للـ `FFIERP-main`)*: فـ الكود الجديد خاصنا نزيدو **حماية قبل المسح** — يلا كان شي باليط فـ هاد اللوط ديجا تسكانا فـ `Production Feed` أو `RM Stock`، نمنعو مسح الباليط أو اللوط باش ما يتخربقش المخزون.

---

### القاعدة 9: صفحة اللائحة (Listing)، الفيلترات، الـ KPIs، والـ Group By
- **6 د الفيلترات الفوق**:
  1. `Supplier` (المزود)
  2. `Start Date` و `End Date` (كيقلبو فـ **`shift_date`** ماشي `created_at`!)
  3. `Location` (المحطة)
  4. `Shift` (`Shift 1` أو `Shift 2`)
  5. `Product` (المنتج)
- **2 بطاقات KPI**:
  - `Total Net Weight`: مجموع الأوزان الصافية (`total_net_weight`) لجميع اللوطات المفيلترين فـ الموسم.
  - `Total BL Net Weight`: مجموع أوزان الـ BL للمفيلترين.
- **3 د لي Tab فـ الطابلو**:
  1. **Raw materials**: اللائحة الكاملة (بحث عام + فلترة فـ كل عمود + ترتيب + Pagination + تحميل Excel).
  2. **Raw Material Group by Shift date and Location**: كيجمع اللوطات بـ `(shift_date, location)` ويعطي `BL Net Weight`, `Net Weight`, `No of Receptions`. ملي كتبرك عليه كيدخلك لصفحة التفاصيل `/raw-materials-groupby/{shift_date}_{location}`.
  3. **Raw Material Group by Location**: كيجمع اللوطات بـ `location` بوحدها. ملي كتبرك عليه كيدخلك لـ `/raw-materials-groupbylocation/{location}`.
- **3 PDFs فـ Action Menu لكل سطر + Export Excel**:
  1. `Print Raw Material` (`raw_material.blade.php`): **Fiche de reception - Matière premiére** بالفرنسية، مقسمة لـ طابلو Grade A بوحدو وطابلو Grade B بوحدو + BL Weight + Contrôle de Qualité.
  2. `RM Supplier` (`raw_material_supplier.blade.php`): ورقة مخصصة للفورنيسور فيها معلومات الإستقبال وطابلوات Grade A و Grade B فقط (بلا تفاصيل الجودة).
  3. `Print LotInfo` (`raw_material_lot_info.blade.php`): بطاقة معلومات اللوط مع طابلو مراقبة الجودة ومعدلاتها.
  4. `Excel` (`listing-excel-open`): فيه 16 عمود من `Lot Number` حتى `Farm`.

---

### القاعدة 10: الربط مع Pricing و Stock و Production Feed و Crates

1. **التسعير (`Raw Material Pricing` -> `updatePricing`)**:
   - كيدخل المحاسب `currency`, `grade_a_price`, `grade_b_price`.
   - `total_amount = (grade_a_bl_weight * grade_a_price) + (grade_b_bl_weight * grade_b_price)` *(للسجلات فوق 357)*.
   - هاد `total_amount` كيمشي أوتوماتيك لـ حساب الفورنيسور فـ `traderFarmerSupplierCostNew` باش يتحسب شحال كيتسال المصنع.
2. **تتبع الصناديق (`Crates Follow-up` -> `listRawMaterialBoxes`)**:
   - كيجمع `boxes_in` / `boxes_out` من `raw_materials` مع الحركات اليدوية (`IN` / `OUT`) من `raw_materials_crates_follow_ups` حسب الماتريكول وحسب الفورنيسور.
3. **ستوك المواد الأولية (`RM Stock`) و التغذية (`Production Feed`)**:
   - الباليطات اللي كتبان فـ اللائحة ديال التغذية (`listingpalletesationRemainings`) عندها شروط:
     - خاص تاريخ خلقها يكون `>= '2026-03-26'` فـ Season 1.
     - ما خاصهاش تكون ديجا مسكانية فـ `productions_feeds` (باش ما تستعملش نفس الباليط جوج مرات!).
     - وكيتخلطو معاها الباليطات ديال **Semi Finished** اللي خرجو من `productions_outputs` ومازال ما تردوش للإنتاج.
   - فـ `RM Stock` (`listingpalletesationRemainingsStocks`): كيحيد الباليطات اللي ديجا فـ `raw_materials_stocks` **وكذلك** اللي ديجا فـ `productions_feeds`.
   - فـ `scanBarcode($barcode)`: كيتأكد أولاً باللي الباركود كيبدا بـ **`RM`**, إلا ما كانش موجود كيقول `"Pallet Not Existing"`, ويلا ديجا تسكانا كيقول `"Pallet Already Scanned"`, وعاد كيسجلو بالشيفت والوزن والغريد ديالو أوتوماتيك.

---

## 3. خلاصة: شنو خاص يتبدل فـ `FFIERP-main` باش يطابق الـ Logic الحقيقي 100%؟

فاش قارنا الكود اللي ديجا كاين فـ `FFIERP-main` مع هاد القواعد اللي جبنا من GitHub، لقينا **6 نقاط حساسة** خاصها تتصاوب فـ `FFIERP-main` (شرحناهم بالتفصيل التقني فـ ملف [raw-materials-implementation.md](./raw-materials-implementation.md)):

1. **معادلة Net Weight فـ `raw-material-form.tsx`**: حاليا كتحسب `grossWeight - boxesWeight - palletWeight` بلا ما تضرب `boxesWeight * boxes` وما كتعاودش تحسب ملّي كتبدل عدد الصناديق `boxes`. خاص تولي `grossWeight - ((boxes * boxesWeight) + palletWeight)` بـ رقم واحد بعد الفاصلة.
2. **توقيت الـ Shift و `shiftDate`**: حاليا فـ `FFIERP-main` دايرين 3 شيفتات (`6-14 / 14-22 / 22-6`) وما كايناش قاعدة ترجيع `shiftDate` نهار اللور ما بين `00:00` و `07:29`. خاص تطبيق قاعدة `07:30–19:30` (Shift 1) و `19:31–07:29` (Shift 2 مع `-1 day` بعد منتصف الليل).
3. **ترقيم و توليد الـ Lot Number**: خاص تاريخ الـ Lot (`ddMMyy`) يتخاد من **`shiftDate`** ماشي `dateTime`، والرقم التسلسلي (`01, 02...`) يتخاد بـ `MAX + 1` على حسب `(shiftDate + location + product)` ماشي غير `count + 1` على التاريخ واللوكايشن، وتتفادى التصادم إلا تفتحو جوج أجهزة فـ نفس الوقت.
4. **نسخ الباليط الأول (`palletesation[0]`)**: ملّي كتزيد باليط جديد فـ `FFIERP-main` كيعطيك `type` و `boxes` خاويين؛ خاصو ينسخ `type`, `product`, `boxes` من السطر الأول بحال الكود الأصلي.
5. **إشارة `weightDifference` و `season_id`**: حفظ `weightDifference = blNetWeight - totalNetWeight` بالإشارة الحقيقية ديالها فـ وثيقة `raw_materials`، وحفظ `season_id` على وثيقة `raw_materials` نفسها (حاليا `FFIERP-main` كيحط `season_id` غير على الباليطات وكيخلي `raw_materials` بلاش!).
6. **حماية المسح وتعدد أزرار الحفظ**: إضافة `Save & New`، ومنع مسح أي لوط أو باليط إلا كان ديجا تسكانا فـ `production_feeds` (أو `rm_stock` منين يتصاوب).
