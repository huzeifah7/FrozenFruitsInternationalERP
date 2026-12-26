# التحقق الكامل من العلاقات بين Sales و Production (بـ الدارجة المغربية) + الروابط الناقصة فـ `FFIERP-main`

هاد الملف كيشرح بالدارجة المغربية **جميع العلاقات (`Relationships & Joins`) بين مودولات Sales ومودولات Production** كما كاينة فـ المشروع المرجعي (`frozen-fruits-backend` و `frozen-fruits-frontend`)، وكيفضح **9 ديال الروابط الناقصة أو المقطوعة** اللي لقيناهم حالياً فـ الكود ديال `FFIERP-main` (**بدون ما نبدلو حتى سطر فـ الكود**).

---

## 1. كيفاش كيترابطو Sales و Production فـ المشروع المرجعي (`frozen-fruits-*`)؟

فـ الـ ERP المرجعي كاينين **6 جسور رئيسية** رابطين **Sales** مع **Production**:

1. **الهرم الثنائي: `Contracts` (العقود) ← `PO Orders` (أوامر الإنتاج/البيع)**:
   - فـ Sales كاينين جوج مستويات منفصلين:
     - **المستوى 1 — `contracts`**: العقد الرئيسي مع الزبون (`contract_number`, `customer`, `product`, `price`, `quantity`, `status`, ملف PDF).
     - **المستوى 2 — `orders` (`addPoOrder`)**: كل عقد يقدر يخرج منو **بزاف ديال PO Orders**، كل PO Order عندو `contract` (FK لـ العقد)، كيورث أوتوماتيكياً `customer_id` و `product`، وكيزيد حقول الإنتاج المهمة: **`po_number`**، **`location` (المحطة / Processing Line)**، **`lot_number`**، **`loading_type`**، **`shipping_method`**، **`shipping_address`** (مفلتر بالزبون)، **`quantity`**، **`price`**، و **`planned_production_date`**.
2. **حساب تقدم العقد (`Contract Progress`) أوتوماتيكياً**:
   - فـ `ContractController::ordersListing`: كل عقد كيحسب أوتوماتيكياً من الـ PO Orders ديالو اللي وصلو لـ حالة **`Shipped (6)`** أو **`Delivered (7)`**:
     - `quantity_loaded = SUM(orders.quantity)`
     - `remaining_quantity = contract.quantity - quantity_loaded`
     - `progress_status = (quantity_loaded / contract.quantity) * 100 %`
3. **جدول `orders` مشترك بين Sales Orders و Production Orders**:
   - بجوج كيخدمو على نفس جدول **`orders`**.
   - **Production Orders** (`ProductionOrdersController`) كيشوف الطلبات الفعالة، كيعدل **`planned_production_date`** و **`order_status`**، وكيعرض الباليطات المنتجة ديال كل طلب (`productions_outputs.order = orders.id`).
4. **ربط `Orders` مع `Production Output` (`productions_outputs.order`)**:
   - كل باليط `Finished` فـ `Production Output` كيرتبط بـ `order` (`orders.id`)، باش سواء فـ `Production Orders` ولا `Sales Orders` يقدرو يشوفو جميع الباليطات اللي تنتجو لداك الـ PO.
5. **منتوجات Sales (`products` + `products_types`) كمرجع موحد لـ Production**:
   - فـ `ProductsController::add`: ما كيسمحش بتكرار `(name + product_type)` وكيسجل `product_type` فـ جدول `products_types` (`Grade A`, `Grade B`, `Crumble`, `Puree`).
   - من بعد `Contracts / Orders / Production Output / Production Stocks / Packing Lists` كيستعملو الـ Variant (`Raspberry - Grade A`)، بينما `Raw Materials / RM Stock / Feeds / Daily Report` كيجمعو بالمنتوج الأساسي (`Raspberry`).
6. **الزبون (`customers`) ↔ الضيعات المعتمدة (`released_farms`) و المحطات المعتمدة (`customer_locations`)**:
   - كل زبون عندو لائحة ديال الضيعات المقبولين عندو (`customers_released_farms → farmers`) ولائحة المحطات (`customer_locations → location_tables`) اللي مسموح يخدمو ليه، و`raw_materials` فيه حقل اختياري `customer` إلا كانت السلعة مخصصة لزبون محدد.

---

## 2. شنو هما الروابط الناقصة أو المقطوعة فـ الكود الحالي ديال `FFIERP-main`؟

ملي فحصنا جميع ملفات `src/app/(dashboard)/sales/**` و `src/app/(dashboard)/production/**` لقينا **9 مشاكل/روابط ناقصة مهمة بزاف**:

| # | الخطورة | الرابط المقطوع / الناقص فـ `FFIERP-main` | فين كاين بالضبط فـ الكود؟ |
|---|---|---|---|
| **S1** | **حرج (Critical)** | **ما كايناش كوليكشن `contracts`! العقود والـ PO Orders مخلطين فـ نفس الكوليكشن `orders`!** | `sales/orders/add/page.tsx:162` مسمي الصفحة **"Add Contract"** وكيعمر `contractNumber, customerId, productId, price, quantity` **بلا `locationId` (محطة)، بلا `lotNumber`، بلا `shippingAddress`، بلا `items[]`** — وكيحفظو مباشرة فـ `orders`! يعني ما تقدرش تخرج عدة PO Orders من عقد واحد، و`production/orders` كيلقى وثيقة ناقصينها حقول الإنتاج! |
| **S2** | **حرج (Bug خدام دابا!)** | **اختلاف اسم الـ Status كيخلي الطلبات ديال `'In Process'` تغبر من `Production Output → Add`!** | `production/orders/page.tsx:77` و `sales/orders/page.tsx:83` كيستعملو **`'In Process'`**، ولكن **`production/output/add/page.tsx:219`** كيدير فلتر: `o.status === 'Confirmed' \|\| o.status === 'In-Production'`! يعني غير تبدل حالة شي Order لـ **`In Process`** ما كيبقاش يبان نهائياً ملي تبغي تزيد Production Output! |
| **S3** | **حرج** | **تقدم العقد (`quantityLoaded` / `progressStatus`) جامد فـ `0.00%` للأبد!** | `sales/orders/add/page.tsx:173-175` كيحط `quantityLoaded: 0` و `progressStatus: '0.00%'` بالثابت، وحتى شي صفحة فـ Production ولا Supply Chain ما كتحدثو! وزيد عليها `CONTRACT_STATUS_OPTIONS` (`sales/orders/page.tsx:80-86`) ناقصين فيه حالات **`Shipped`** و **`Delivered`**. |
| **S4** | **مهم** | **`Production Orders` مازال كيتسنى `order.items[]` و Calibers ديال الأفوكا (`10..32`)!** | `sales/orders/add` كيسجل `productId` و `quantity` بشكل مسطح بلا `items[]`، ولكن `production/orders/page.tsx:273-398` (فـ Excel Export) كيدور على `order.items` ويقسمهم `conventional/organic` و `caliber 10..32` — يعني العقود الجديدة كطيح خاوية فـ الـ Export! |
| **S5** | **مهم** | **ربط `FinalisedPallets` بين `Sales Order View` و `Production Output` هش ومفتوح على كل المواسم** | `src/components/erp/FinalisedPallets.tsx:36, 60` كيجيب **كل** `production_output` من كل المواسم وكيفلتري غير بالـ String `o.orderPoNumber === poNumber` وما كيشوفش **`orderPoId === order.id`** (إلا تبدل رقم الـ PO كيتقطع الرابط!). |
| **S6** | **مهم** | **`Sales → Products` كيخلي `productType` نص حر بلا منع تكرار ولا توحيد الـ Grades** | `sales/products/add/page.tsx:193` داير `<Input>` عادي لـ `productType` بلا قائمة موحدة (`Grade A`, `Grade B`, `Crumble`, `Puree`) وبلا فحص التكرار `(name + productType)` — أي فرق فـ الكتابة (`grade a` vs `Grade A`) كيكسر الربط مع Production Output وDaily Report وProduction Stocks! |
| **S7** | **متوسط** | **`Released Farms` و `Processing Lines` ديال الزبون محفوظين فـ Sales ولكن Production ما كيستعملهمش!** | `sales/customers/add/page.tsx:692-771` كيحفظ `farms[]` (`main_farms`) و `processingLines[]` (`processing_lines`)، ولكن لا `sales/orders/add` ولا `production/output/add` ولا `raw-materials` كيفلتريو ولا كيتأكدو أن المحطة ولا الضيعة معتمدة لداك الزبون! |
| **S8** | **مهم** | **غياب `season_id` فـ `Sales Orders` و `Production Orders`** | `sales/orders/add` ما كيحفظش `season_id`، ولا `sales/orders/page.tsx` ولا `production/orders/page.tsx` كيديرو فلتر بـ `selectedSeasonId` — يعني الطلبات ديال المواسم القدام كيتخلطو مع الموسم الحالي. |
| **S9** | **متوسط** | **غياب تزامن `plannedProductionDate` و عناوين الشحن ديال الزبون** | `production/orders/page.tsx:207` كيحفظ `productionDate` ولكن ما كيبانش فـ `sales/orders`، وما كاينش جلب أوتوماتيكي ديال `shipping_address` و `currency` من الزبون/العقد. |

---

## 3. الخلاصة: شنو خاص يتدار فـ `FFIERP-main` منين تبغي نطبقو؟
جميع التفاصيل التقنية ومخطط الإصلاح الكامل (فصل `contracts` عن `orders` أو دعم `contractId`، تصحيح `'In Process'` فـ `production/output/add`، حساب `quantityLoaded` و `progressStatus` بشكل Live، توحيد `productType` فـ `products`، تصحيح `FinalisedPallets` بـ `orderPoId`، وإضافة `season_id` وربط `customer.processingLines / farms`) موثقين بالكامل فـ الملف الإنجليزي المرافق: [sales-production-relationships.md](file:///c:/Users/HP/OneDrive/Desktop/EO%20Websites/FFIERP-main/futures/sales-production-relationships.md).
