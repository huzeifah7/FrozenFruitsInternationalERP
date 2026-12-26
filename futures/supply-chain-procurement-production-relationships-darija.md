# التحقق الكامل من العلاقات بين Supply Chain و Procurement مع Production (بـ الدارجة المغربية) + الروابط المقطوعة فـ `FFIERP-main`

هاد الملف كيشرح بالدارجة المغربية **جميع العلاقات (`Relationships & Joins`) بين Supply Chain و Production، وبين Procurement و Production** كما كاينة فـ المشروع المرجعي (`frozen-fruits-*`)، وكيفضح **10 ديال الروابط المقطوعة أو الغالطة** اللي لقيناهم دابا فـ الكود ديال `FFIERP-main` (**بدون ما نبدلو حتى سطر فـ الكود**).

---

## 1. الجزء الأول: Supply Chain ↔ Production

### كيفاش كيترابطو فـ المشروع المرجعي؟
1. **Production Orders → Supply Chain Orders (نفس جدول `orders`)**:
   - Production كيسالي الطلب (`Confirmed → In Process → Finished`).
   - Supply Chain كيستلم الطلبات المسالية ويدوزهم لـ **`Shipped → Delivered`** (واللي بدورهم كيحسبو تقدم العقد فـ Sales!).
2. **Production Output → Packing Lists**:
   - كل Packing List فـ Supply Chain كتقدر تجمع **بزاف ديال PO Orders** (`order`, `order_names`, `contract_names`)، وكل سطر فيها (`supply_chains_packaging_list_contents`) كيحفظ: **`item_location` (المحطة)**، **`product`**، **`packaging_type`**، **`net_weight`**، و **`production_output_pallet_id`**.
3. **Packing Lists → خصم أوتوماتيكي من Production Stocks والقسم 5 ديال Daily Report**:
   - أي سطر تشارجا فـ Packing List كيتنقص الوزن ديالو (`c.net_weight`) أوتوماتيكياً من ستوك المنتوج النهائي ديال ديك المحطة (`c.item_location`).
4. **Consumables (الكارطون والسلوفان) → Production Output و Daily Report**:
   - جدول `consumables` فيه وزن الكارطون (`kg`) اللي كيرتبط بـ `productions_outputs.packaging_type` وكيحسب بيه القسم 3 فـ Daily Report (`عدد الكارطونات × kg`).

### الروابط المقطوعة والناقصة فـ `FFIERP-main` (Supply Chain ↔ Production):

| # | الخطورة | المشكل / الرابط المقطوع فـ `FFIERP-main` | فين كاين فـ الكود؟ |
|---|---|---|---|
| **SC1** | **حرج (Deadlock خدام دابا!)** | **اختلاف اسم الـ Status (`'Finished'` مقابل `'Produced'`) كيحبس الخدمة بالكامل بين Production و Supply Chain!** | فـ `production/orders/page.tsx:78` الإنتاج كيقدر يحط غير **`'Finished'`**، ولكن فـ **`supply-chain/orders/page.tsx:87, 96`** كيقبل يعدل غير **`['Produced', 'Shipped', 'Delivered']`** وكيرفض `'Finished'`! وفـ **`supply-chain/loadings/add/page.tsx:103`** كيجيب غير `status in ['Produced', 'PRODUCED', 'produced']`! يعني **حتى طلب سالاه الإنتاج ما يقدر Supply Chain يشارجيه ولا يصيفطو!** |
| **SC2** | **حرج** | **`packingLists` ما فيهاش `itemLocationId` لكل سطر وما كتدعمش عدة PO Orders!** | `supply-chain/packing-lists/add/page.tsx` ما كيحفظش `itemLocationId` فـ `items[]` — وبلا بيه **Production Stocks** والقسم 5 ديال **Daily Report** ما يقدروش ينقصو الشحنات على حسب المحطة! |
| **SC3** | **مهم** | **`Packing Lists` كتجيب `production_output` بلا فلتر `Finished` وبلا منع شحن نفس الباليط جوج مرات!** | `packing-lists/add/page.tsx:263` كيدير `where('orderPoId', '==', watchOrderId)` بلا ما يتأكد واش `outputType === 'Finished'` (يقدر يجيب `Semi Finished`!) وبلا ما يتأكد واش الباليط ديجا تشارجات فـ Packing List أخرى. |
| **SC4** | **مهم** | **تشتت كوليكشنات ستوك المستهلكات والموردين (`supply_chain_stock` مقابل `stock_situations`)** | `supply-chain/inventories` كيكتب فـ `supply_chain_stock`، بينما `supply-chain/stock-situation` كيخدم فـ `stock_situations`! وزيد عليها `consumables/add` كيضطر يقرا من **3 كوليكشنات ديال الموردين** (`suppliers`, `procurement_suppliers`, `supply_chain_suppliers`). |
| **SC5** | **مهم** | **غياب `season_id` فـ `Supply Chain Orders` و `Loadings` + كوليكشن موردين غالطة فـ Loadings** | `supply-chain/orders` و `loadings/add` ما كيفلتريوش بالموسم، و`loadings/add:111` كيقلب على النقل فـ `suppliers` فبلاصة `supply_chain_suppliers` / `transports`. |

---

## 2. الجزء الثاني: Procurement ↔ Production

### كيفاش كيترابطو فـ المشروع المرجعي؟
1. **Procurement Suppliers (`Farmer` / `Trader`) → Raw Materials**:
   - كل استقبال ديال `raw_materials` مربوط بـ `supplier` من `Procurement`، وهو اللي كيبان فـ `Raw Materials` وفـ القسم 2 ديال `Daily Report`.
2. **Raw Materials Pricing كيكتب مباشرة فـ `raw_materials`**:
   - ما كاينش جدول أثمنة منفصل: قسم `Procurement` كيدخل **`grade_a_price`** و **`grade_b_price`** و **`total_amount`** مباشرة على سطور `raw_materials` (محسوبين بوزن `Grade A` و `Grade B`).
3. **Supplier Balances (`RawMaterialSupplierController`)**:
   - كيحسب رصيد كل مزود داخل الموسم النشط: **`SUM(raw_materials.total_amount) − SUM(الدفعات والأفانصات)`**.
4. **Cabrane & Transport Situations**:
   - كيحسبو `SUM(raw_materials.workers_cost)` و `SUM(raw_materials.transport_cost)` ناقص الدفعات داخل الموسم النشط.

### الروابط المقطوعة والناقصة فـ `FFIERP-main` (Procurement ↔ Production):

| # | الخطورة | المشكل / الرابط المقطوع فـ `FFIERP-main` | فين كاين فـ الكود؟ |
|---|---|---|---|
| **P1** | **حرج (Bug خدام دابا!)** | **`Procurement → Raw Materials Pricing` كيقرا من كوليكشن الموردين الغالطة (`suppliers` فبلاصة `procurement_suppliers`)!** | `Raw Materials` (`raw-material-form.tsx`) و `Supplier Balances` (`procurement/suppliers-balance/page.tsx:65`) خدامين بـ **`procurement_suppliers`**، ولكن **`procurement/prices/page.tsx:175`** داير `getDocs(collection(db, 'suppliers'))`! النتيجة: **سمية المزود والفلتر ديالو كيتقطعو فـ صفحة تسعير المادة الأولية!** |
| **P2** | **حرج (معادلة قديمة غالطة!)** | **`Raw Materials Pricing` و `Supplier Balances` مازال خدامين بمعادلة الأفوكا والـ Decay فبلاصة تسعير `Grade A` و `Grade B`!** | `procurement/prices/page.tsx:258-274` و `suppliers-balance/page.tsx:99-119` كيحسبو: `(blNetWeight - decayNetWeight) * price + decayNetWeight * decayPrice - workerCost` — **وما كيعرفوش نهائياً `gradeANetWeight`, `gradeBNetWeight`, `gradeAPrice`, `gradeBPrice`** ديال الفواكه المجمدة! |
| **P3** | **مهم** | **غياب فلتر الموسم (`season_id`) فـ جميع صفحات Procurement!** | `procurement/prices` و `suppliers-balance` و `cabrane-situation` كيجيبو **جميع** `raw_materials` والدفعات من كل المواسم مخلطين — يعني الرصيد كيجي غالط بين المواسم! |
| **P4** | **مهم (خطر تخريب البيانات)** | **صفحة `Pricing` كتمسح `raw_materials` مباشرة بلا ما تحمي الباليطات المستهلكة!** | `procurement/prices/page.tsx:219` كيدير `deleteDoc(doc(db, 'raw_materials', id))` بلا ما يتحقق واش الباليطات ديالو ديجا دخلوا لـ `production_feeds` أو `rm_stock` وبلا ما يمسح `palletizations` التابعين ليه! |
| **P5** | **متوسط** | **انقطاع ربط `cabraneId` و `transportId` مع الفورم الجديد ديال `Raw Materials`** | الفورم الجديد ديال `Raw Materials` فيه `driverName` و `plateNumber` (نص عادي)، فـ حين `cabrane-situation` و `transport-situation` كيتسناو `cabraneId / workersCost / transportId / transportCost`. |

---

## 3. الخلاصة والترتيب الموصى به للإصلاح
دابا عندك **صورة 360 درجة كاملة** لكل الروابط بين **Sales + Procurement + Supply Chain + Production** موثقة فـ مجلد `futures/`.
الملف التقني الإنجليزي المرافق ([supply-chain-procurement-production-relationships.md](file:///c:/Users/HP/OneDrive/Desktop/EO%20Websites/FFIERP-main/futures/supply-chain-procurement-production-relationships.md)) فيه مخطط السلسلة الكاملة، جدول الـ Joins، وترتيب الإصلاحات الستة الأساسية باش السيستيم كامل يخدم كـ قطعة وحدة مترابطة.
