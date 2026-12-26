# الشرح الكامل ديال Logic د Orders (الطلبات / العقود التجارية) بـ الدارجة المغربية

هاد الملف كيشرح بالدارجة المغربية جميع القواعد والشروط والمعادلات (`Logic & Conditions`) ديال مودول **Orders** كما كاينة فـ `Clone FFI ERP` (`OrdersController.php` + `src/orders/*`)، وكيفاش كتربط بين **Sales** و **Production Output** و **Supply Chain** و **Quality** و **Finance**، مع الأخطاء اللي فـ الكود المرجعي والفروقات مع `FFIERP-main`.

---

## 1. شنو هو الدور ديال Orders فـ السيستيم؟

**Orders** (رقم المودول **`452`** فـ `Clone FFI ERP`، وفـ `FFIERP-main` كاين فـ `/sales/orders`) هو القلب التجاري ديال الـ ERP:
1. كيديرو فيه طلبات الكليان برقم أوتوماتيكي **`PO{YY}00001`** (مثلاً `PO2600001`).
2. كيورث العملة (`currency`) أوتوماتيكياً من ملف الكليان (`customers.company_primary_currency`).
3. كيعطي لـ **Production Output** الطلبات المؤكدة (`Confirmed` و `In Process`) باش يتلصقو عليها الباليطات النهائية (`Finished`).
4. كيعطي لـ **Supply Chain** (`Packing Lists` و `Loadings`) لائحة المنتوجات اللي خاصها تشارجا.
5. كيتربط بـ **Quality Reports** (شهادات الجودة ديال الطلب) وبـ **Finance Invoicing** (الفواتير).

---

## 2. حالات الطلب (`Order Status Lifecycle`)

كاينين **5 حالات** مضبوطين:
1. **`Confirmed` (1)**: طلب مؤكد — كيطلع فـ Production Output و Supply Chain.
2. **`Finished` (2)**: الطلب كمل الإنتاج/التجهيز ديالو.
3. **`In Process` (3)**: الطلب خدام فـ خطوط الإنتاج — كيطلع فـ Production Output.
4. **`Draft` (4)**: مسودة — مزال ما تطلقش للإنتاج.
5. **`Cancelled` (5)**: ملغى — ما كيدخلش فـ الإنتاج ولا فـ Export ديال Open Orders.

---

## 3. جميع القواعد والمعادلات (Zero-Omission)

### القاعدة 1: توليد رقم الطلب `PO Number`
- فـ كل موسم نشط (`season_id`):
  - إلا ما كاين حتى طلب: كيبدا بـ **`PO` + آخر جوج أرقام د العام + `00001`** (مثلاً `PO2600001`).
  - إلا كاين طلب قديم: كيزيد `+1` (`PO2600002`, `PO2600003`...).
- فـ `FFIERP-main`: خاصنا نديروها بـ **Firestore Transaction Counter** (`metadata/order_po_counter`) باش جوج مستخدمين ما ياخدوش نفس الـ PO Number فنفس اللحظة.

### القاعدة 2: حساب ثمن السطور ومجموع الطلب
لكل سطر فـ `items[]`:
```text
item_total = pallet_number × price × number_of_boxes
order_amount = SUM(item_total لجميع السطور)
```
- والعملة (`currency`) كتتخاد أوتوماتيكياً من الكليان المختار (`company_primary_currency`).

### القاعدة 3: قاعدة Reset ملي كيرجع الطلب لـ `Confirmed`
- فـ `OrdersController::changeStatusGetMethodSupplyChain`:
  - إلا رجعتي الحالة ديال شي طلب لـ **`Confirmed` (`1`)**، السيستيم كيمسح أوتوماتيكياً:
    - `loading_date = null`
    - `container_number = ''`
    - `eta_date = null`
  - باش ما يبقاوش تواريخ شحن قديمة لاصقين فـ طلب تعاود تفتح.

### القاعدة 4: التبويبات والفلترة والـ Exports
- **6 تبويبات**: `All Orders`، `Confirmed`، `In Process`، `Finished`، `Draft`، `Cancelled`.
- **الفلترات**: الكليان (`customer`)، العقد (`contract`)، الحالات المتعددة (`order_stats[]`)، مجال أسابيع الوصول (`start_eta_week` → `end_eta_week`)، ومجال التواريخ (`start_date` → `end_date`) — كلشي داخل الموسم النشط (`season_id`).
- **4 أنواع د Exports**:
  1. `All Orders Excel` (الطلبات المفلترة كاملة)
  2. `Open Orders Excel` (غير الطلبات المفتوحة `Confirmed` / `In Process`)
  3. `Order PDF` (وثيقة الطلب التجارية)
  4. `Final Pallets Excel` (لائحة الباليطات النهائية المنتجة لهاذ الطلب)

### القاعدة 5: ربط Order View مع Production Output و Quality
- فـ صفحة التفاصيل (`view`):
  - كتجيب جميع الباليطات النهائية (`Finished`) اللي مربوطة بهاذ الطلب (`orderPoId === order.id`)، مرتبين بـ `calibre`، وكتقارن **`pallets_count` (شحال تنتج)** مع **`total_number_of_pallets` (شحال مطلوب)**.
  - وكتجيب تقارير الجودة (`Quality Reports`) المرتبطة بالطلب.

---

## 4. الأخطاء الكبار فـ `Clone FFI ERP` اللي ما خاصناش نكوبيوهم
1. **المسح بلا Guard (`delete`)**: فـ Laravel كيمسح الـ `orders` وكيخلي `orders_items` يتامى فـ الداتابيز، وما كيمنعش المسح إلا كان الطلب مربوط بـ `Production Output` أو `Packing Lists` أو `Invoices`.
2. **Bug د Season 2**: `changeStatusGetMethodSupplyChain` خدامة غير على جدول Season 1 (`orders`).
3. **PO Number بلا Transaction**: ممكن يوقع تضارب (`duplicate PO`) إلا جوج دخلو طلب فنفس الثانية.
4. **`remarks` إجبارية**: فـ Laravel ما كيخليكش تسجل طلب بلا `remarks` — فـ `FFIERP-main` خاصها تبقى اختيارية.

---

## 5. شنو خاصنا نزيدو فـ `FFIERP-main` (`/sales/orders`)
- إنشاء `src/lib/orders-logic.ts` (Atomic PO counter، حساب المبالغ، Guard قبل المسح، Reset guard عند الرجوع لـ `Confirmed`، وحساب التقدم الحي من `production_output`).
- عرض الباليطات المنتجة (`production_output`) وتقارير الجودة داخل صفحة `/sales/orders/view/[id]` مع Export `Final Pallets Excel` و `Open Orders Excel`.
