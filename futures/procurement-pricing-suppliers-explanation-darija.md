# الشرح الكامل ديال Procurement: تسعير المادة الأولية (`Raw Materials Pricing`) والموردين (`Suppliers`) بـ الدارجة المغربية

هاد الملف كيشرح بالدارجة المغربية جميع القواعد والمعادلات والشروط ديال جوج مودولات أساسيين فـ **Procurement** كما كاينين فـ الـ Repo المرجعي (`frozen-fruits-*`)، وكيعطي المقارنة الدقيقة مع الكود الحالي ديال `FFIERP-main` (**بدون ما نبدلو حتى ملف فـ `src/`**).

---

## الجزء 1: تسعير المادة الأولية (`Raw Materials Pricing` — Module ID `191`)

### 1. كيفاش خدام فـ المشروع المرجعي؟
- **ما كاينش جدول أثمنة منفصل**: هاد المودول كيقرا وكيعدل مباشرة على جدول **`raw_materials`** (`currency`, `grade_a_price`, `grade_b_price`, `total_amount`)، والمبلغ الإجمالي `total_amount` اللي كيتحسب هنا هو اللي كيمشي مباشرة لـ **Supplier Balances (أرصدة الموردين)**!

### 2. القواعد والمعادلات الأساسية
1. **الصلاحيات (`FindModuleById(191)`)**:
   - `list === 1`: كيشوف التبويبات الـ 3 وزر View وتصدير Excel.
   - `update === 1`: كيخلي عمود **`Lot Number`** قابل للكليك باش تدخل لصفحة التعديل `/raw-material-pricing-edit/{id}`.
   - `delete === 1`: كيبين زر `Delete`.
2. **معادلة حساب المبلغ (`POST /raw-materials/update-pricing`)**:
   - صفحة تعديل التسعير (`RawMaterialPricingEdit.jsx`) بسيطة ومركزة: كتعرض معلومات الـ Lot الفوق (للقراءة فقط) وكتعمر فيها **غير 3 حقول إجباريين**:
     1. **العملة (`currency`)**
     2. **ثمن Grade A (`grade_a_price`)**
     3. **ثمن Grade B (`grade_b_price`)**
   - السيرفر كيحسب `total_amount` بـ:
     - **للاستقبالات الجديدة (`id > 357` — على أساس وزن BL)**:
       ```text
       total_amount = (مجموع BL Grade A × grade_a_price) + (مجموع BL Grade B × grade_b_price)
       ```
     - **للاستقبالات القديمة (`id <= 357` — على أساس وزن الباليطات الفعالة `used = 1`)**:
       ```text
       total_amount = (مجموع Pallet Grade A × grade_a_price) + (مجموع Pallet Grade B × grade_b_price)
       ```
3. **الـ KPIs والتبويبات الـ 3 فـ الصفحة الرئيسية (`Index.jsx`)**:
   - **الفلاتر**: `Supplier` (المزودين ديال Procurement: Farmers & Traders) + `Start Date` + `End Date` (على `shift_date`).
   - **4 كاردات KPI**: `Total Weight`، `Grade A Average Buying`، `Grade B Average Buying`، `Total Reception`.
   - **3 تبويبات**:
     1. مجموع حسب `(Shift Date + Location)`
     2. مجموع حسب `Supplier` (مع صفحة تفاصيل `/raw-material-pricing-supplier-groupby/{id}`)
     3. **`Raw Material Pricing`** (التبويب الافتراضي): فيه `Lot Number`, `Supplier`, `Location`, `Product`, `Note`, `Grade A Price`, `Grade A Net Weight`, `Grade B Price`, `Grade B Net Weight`, `Amount (MAD)`, `Net Weight`, `Driver`, `Plate`, `Shift Date`, `Farm`, `Date Time`, `Created/Updated By & At`.
   - **تصدير Excel (`GET /raw-material-pricing/list-excel`)**: ملف **`RAW MATERIAL PRICING.xlsx`** (17 عمود `A..Q`, Landscape) مفلتر بنفس `supplier`, `start_date`, `end_date`.

### 3. أخطاء فـ الـ Repo المرجعي (خاصنا نتفاداوها!)
- **Bug فـ مقارنة التاريخ (`RawMaterialController:850`)**: قارن `shift_date` (`YYYY-MM-DD`) مع `'31-12-2025'` كـ String، والنتيجة ديما `false`!
- **Bug قسمة على صفر (`:859-860`)**: إلا الفلتر رجع 0 سطور، كيدير `array_sum / count(0)` وكيطيح السيرفر بـ Error 500! وزيد عليها استعمل `ELSE 0` وسط `AVG()` فبلاصة `ELSE NULL` مما كيهبط متوسط الثمن بالغلط.
- **الفلاتر فـ `Index.jsx` ما كتحركش التبويب 3 ولا كاردات الـ KPI**، و`updatePricing` ما كيسجلش `updated_by`!

### 4. شنو واقع فـ `FFIERP-main` حالياً (`procurement/prices` و `raw-material-pricing/[id]/edit`)؟
- **Bug 1 (حرج — كوليكشن موردين غالطة!)**: `procurement/prices/page.tsx:175` كيقرا من **`suppliers`** بينما `raw_materials` وصفحة التعديل `raw-material-pricing/[id]/edit/client.tsx:236` كيقراو من **`procurement_suppliers`**! يعني اللائحة والتعديل ما كيقراوش من نفس جدول الموردين!
- **Bug 2 (حرج — نظام الأفوكا القديم!)**: الصفحة الرئيسية وصفحة التعديل بجوج مازال فيهم **`price`, `decayPrice`, `rebate`, `workerCost`, `cabraneId`, `transportCost`** فبلاصة **`Grade A Price` + `Grade B Price` + `Currency`** ديال الفواكه المجمدة!
- **Bug 3**: صفحة التعديل **ما كتحفظش `totalAmount`** فـ `raw_materials`.
- **Bug 4**: غياب `selectedSeasonId` وغياب `usePermissions('procurement.prices')`، ومسح `raw_materials` مباشرة بلا فحص واش الباليطات تستهلكو فـ `production_feeds`.

---

## الجزء 2: موردي المشتريات (`Procurement Suppliers` — Module ID `439`)

### 1. كيفاش خدام فـ المشروع المرجعي؟
- كيخدم على جدول `suppliers` مفلتر غير بـ **`supplier_type IN [1, 2]`** (`1 = Farmer`, `2 = Trader`).
- فيه **10 حقول**: `Name`, `Supplier Type`, `Address`, `Phone Number`, `Contact Person`, `Bank Number`, `Bank Name`, `IF`, `ICE`, `Note` + `Created By / Updated By`.
- **الصلاحيات (`FindModuleById(439)`)**: `list`, `add`, `update`, `delete`.
- **تصدير Excel (`SUPPLIER LIST.xlsx`)**: 11 عمود (`S#` حتى `Note`) بخط أزرق غامق `#1B2E6B` وصفوف مخططة.
- **Bug طريف وخطير فـ الـ Repo المرجعي (`ProcurementSupplierController.php:110, 224`)**:
  - فـ `add()` وفـ `update()` كاتبين بالغلط:
    ```php
    $product->contact_person = $request['address'];
    ```
    يعني **كل ما كتسجل ولا كتعدل مزود، السيرفر كيمسح `Contact Person` ويعمر فيه `Address`!** وزيد عليها جبروا جميع الحقول تكون `required` فولاو المستخدمين كيعمروا `'-'` و `'0'`!

### 2. شنو واقع فـ `FFIERP-main` حالياً (`procurement/suppliers` و `supplier-form.tsx`)؟
- **خبر مزيان**: مودول **Procurement Suppliers فـ `FFIERP-main` ديجا نظيف ومقاد مزيان بزاف!**
  - خدام بكوليكشن مستقلة **`procurement_suppliers`**.
  - **مصلح فيه Bug ديال `contact_person`**، وخلا غير `Name` و `Supplier Type` (`Trader` / `Farmer`) إجباريين، وفيه `Currency` و`Created/Updated By & At`، وفيه الصلاحيات `usePermissions('procurement.suppliers')` والفلاتر والبحث والـ Export.
- **غير 3 تحسينات صغار بقاو ليه**:
  1. **حماية المسح (`procurement/suppliers/page.tsx:165`)**: قبل ما نمسحو شي مزود، خاص نتحققو واش ما عندوش سطور مرتبطين بيه فـ `raw_materials` أو `supplier_payments` باش ما يتكسرش التاريخ المالي.
  2. **حماية الفورم مباشرة (`supplier-form.tsx`)**: نزيدو فحص `canAdd` / `canUpdate` داخل الفورم إلا شي واحد دخل للرابط مباشرة.
  3. **تنبيه التكرار**: فحص واش كاين ديجا مزود بنفس السمية أو نفس الـ `ICE` قبل الحفظ.

---

التفاصيل التقنية الكاملة، الجداول، المعادلات، ولائحة التنفيذ كاينين فـ الملف الإنجليزي المرافق: [procurement-pricing-suppliers-implementation.md](file:///c:/Users/HP/OneDrive/Desktop/EO%20Websites/FFIERP-main/futures/procurement-pricing-suppliers-implementation.md).
