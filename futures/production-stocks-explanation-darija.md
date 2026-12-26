# الشرح الكامل ديال Logic د Production Stocks (ستوك المنتوج النهائي) بـ الدارجة المغربية

هاد الملف كيشرح بالدارجة المغربية وبالتفصيل الكامل جميع القواعد والشروط والمعادلات (`Logic & Conditions`) ديال مودول **Production Stocks (ستوك المنتوج النهائي)** كما كاينة فـ السيرفر (`frozen-fruits-backend` بـ Laravel) وفـ الواجهة (`frozen-fruits-frontend` بـ React)، وكيفاش كيرتبط مع **Production Output** و **Supply Chain Packing Lists** و **Daily Report**، مع ذكر الأخطاء الكبار اللي لقينا فـ الكود المرجعي والفروقات مع `FFIERP-main`.

---

## 1. النظرة العامة: شنو هو Production Stocks؟

**Production Stocks** (فـ الـ Sidebar: **Production → Stocks**، ورقم المودول فـ الـ Repo المرجعي **`453`**) هو الجدول اللي كيعطيك **الستوك المتوفر من المنتوج النهائي المجمد (`Finished Product` فقط — `output_type = 1`)** مقسوم على:
**`(نوع المنتوج والـ Grade × المحطة / Location)`** — مثلاً:
- `Raspberry - Grade A` فـ `Mondial Berry`
- `Raspberry - Crumble` فـ `Berries For You`
- `Strawberry - Puree` فـ `Dirafrost`

وكيجاوب على **جوج أسئلة أساسيين**:
1. **شحال كاين نظرياً فـ السيستيم (`Available Quantity`)؟**
   = مجموع المنتوج النهائي اللي تنتج فـ الموسم **ناقص** مجموع اللي تشارجا وتصيفط فـ **Supply Chain Packing Lists**.
2. **شحال كاين فعلياً فـ الفريغو (`Real Quantity In Stock`)؟**
   = الجرد الفيزيائي اليدوي اللي كيدخلو المسؤول مع التاريخ (`Update Date`) وشكون عدلو (`Updated By`).

```
Production Output (المنتوج النهائي فقط: output_type = 1)
   مجموع net_weight لكل (Product × Location) فـ الموسم النشط
                           │
                           │  ناقص (−)
                           ▼
Supply Chain Packing Lists (supply_chains_packaging_list_contents)
   مجموع net_weight اللي تشارجا من نفس (Product × item_location)
                           │
                           ▼
            Production Stocks (productions_stocks)
      Available Quantity = Total Produced − Total Shipped
      + الجرد الفعلي اليدوي: Real Quantity In Stock + Update Date + Updated By
```

---

## 2. جميع القواعد والشروط (Conditions) — بدون ما ننساو حتى قاعدة

### القاعدة 1: الصلاحيات (`FindModuleById(453)`)
- رقم المودول هو **`453`**:
  - `list === 1`: كيسمح تشوف التبويبات والجداول فـ `/production-stocks`.
  - `update === 1`: كيخلي خانة **`Real Quantity In Stock`** تبان كـ زر أزرق قابل للتعديل (إلا ما عندكش الصلاحية كيبان غير رقم للقراءة فقط `real_quantity ?? 'N/A'`).
  - *(ملاحظة)*: فـ صفحة التفاصيل `/production-stocks-view/:id` (`ViewProductionStocks.jsx`) نساو ما يديروش شرط `permission.list === 1`!

---

### القاعدة 2: المعادلة الأساسية ديال الستوك (`POST /production-output/stocks`)

فـ السيرفر (`ProductionOutputController::productionStocks`):

1. **حساب مجموع الإنتاج النهائي (`net_weight_total`)**:
   - كيدير Join بين `productions_outputs_items` و `productions_outputs` و `products` و `products_types` و `location_tables`.
   - **شرط صارم**: **`productions_outputs_items.output_type = 1`** (يعني **Finished Product فقط** — **Semi-Finished** `output_type = 2` ما داخلش نهائياً فـ Production Stocks!).
   - **شرط الموسم**: `productions_outputs.created_at` داخل تاريخ بداية ونهاية الموسم المفعل (`settings_seasons.status = 1`).
   - كيدير `GROUP BY (location, product)` وكيكون اسم المنتوج بالشكل `CONCAT(products.name, " - ", products_types.title)`.

2. **حساب مجموع المشحون (`shipped`)**:
   - لكل `(location, product_title)`، كيمشي لـ جدول **`supply_chains_packaging_list_contents`** مربوط مع `supply_chains_packaging_list_headers` و `products` و `products_types`.
   - كيجمع `SUM(c.net_weight)` بشرط:
     - نفس `product_title`
     - **`c.item_location == location`** (يعني المحطة اللي تشارجا منها داك السطر بالضبط، ماشي بالضرورة محطة الـ Header!)
     - **`c.id != 1`** (كيستثني سطر قديم رقم 1).
   - **تصحيح يدوي مكتوب بالكود (lines 1952–1954)**:
     - إلا كان `location == 4 && product == 8` (`Raspberry - Crumble` فـ `Mondial Berry`): كينقص **`6940 KG`** من `shipped`! *(نفس الرقم اللي لقيناه فـ القسم 5 ديال Daily Report — وما خاصناش نكوبيوه فـ `FFIERP-main`!)*.
   - *(ملاحظة خطيرة)*: السيرفر المرجعي **ما كيديرش فلتر ديال الموسم** على جدول `supply_chains_packaging_list_contents`!

3. **حساب الستوك المتوفر (`available_quantity`)**:
   ```text
   available_quantity = net_weight_total - shipped
   ```
   - مسموح تخرج قيمة سالبة (`< 0`) باش تفضح إلا كان شي شحن أكثر من الإنتاج المسجل.

4. **طريقة التحديث الخطيرة فـ الـ Repo المرجعي (Wipe & Rebuild)**:
   - قبل ما يحسب، كيحتافظ مؤقتاً بـ `real_quantity`, `update_date`, `updated_by`, `updated_at` ديال كل `(location, product)`.
   - ومن بعد **كيمسح جدول `productions_stocks` كامل (`where('id', '>', 0)->delete()`)** ويعاود يعمر السطور من جديد!
   - هاد الطريقة كتبدل الـ `id` ديال السطور فـ كل مرة شي واحد كيحل الصفحة، وكتخلق مشاكل خطيرة إلا جوج مستخدمين حلو الصفحة فـ نفس الوقت!

---

### القاعدة 3: تعديل الجرد الفيزيائي اليدوي (`POST /production-output/update-stock`)
- غير كتكليكي على الزر فـ عمود **`Real Quantity In Stock`** (إلا عندك `permission.update == 1`):
  - كتطلع نافذة SweetAlert2 فيها جوج حقول إجباريين:
    1. **`Enter Quantity`** (`real_quantity`)
    2. **`Update Date`** (`update_date`)
  - كتصيفطهم لـ `POST /production-output/update-stock` اللي كيحدث `real_quantity`, `update_date`, `updated_by`.
  - ومن بعد `500ms` الواجهة كتعيط لـ **`POST /production-output/stocks-realtime`** باش تعاود تجيب الجدول **بلا ما تعاود تمسح وتبني الداتابيز**.

---

### القاعدة 4: التبويبات الـ 4 وصفحة التفاصيل (`ViewProductionStocks.jsx`)
- **4 تبويبات فـ `/production-stocks`**:
  1. `Stocks` (جميع المحطات)
  2. `Stock : Mondial Berry` (`location = 4` hardcoded)
  3. `Stock: Berries For You` (`location = 6` hardcoded)
  4. `Stock: Dirafrost` (`location = 7` hardcoded)
- **6 أعمدة كيبانو**: `Product`، `Location`، `Available Quantity`، `Real Quantity In Stock`، `Update Date`، `Updated By`. *(أعمدة `Produced` و `Shipped` مخبيين وخا محسوبين فـ السيرفر!)*.
- **صفحة التفاصيل (`/production-stocks-view/{product}_{location}`)**:
  - كتجيب عبر `GET /production-output/fetchGroupByPalletTypeData-view/{product}_{location}` جميع سطور **الإنتاج النهائي (`output_type = 1`)** ديال داك المنتوج فـ ديك المحطة خلال الموسم (خدامة فـ Season 1 و Season 2).
  - كتعرض 3 كاردات الفوق (`Product`, `Location`, `Total Net Weight`) وجدول فيه كل باليط (`Barcode Number` قابل للكليك كيديك لـ `Production Output View`، `Boxes`، `Lot Number`، `Gross Weight`، `Net Weight`).
  - **ملاحظة مهمة**: هاد الصفحة كتعرض **مجموع الباليطات اللي تنتجو كاملين (`Produced`)** ماشي اللي بقاو بعد الشحن، وما كتبينش شنو هي الـ Packing Lists اللي تنقصو!

---

## 3. أخطاء ومشاكل كبيرة كاينة فـ الـ Repo المرجعي (خاصنا نتفاداوها!)

1. **Bug غريب فـ `updateStock()` (`ProductionOutputController.php:2174`)**:
   - السيرفر كيحدث السطر فـ `$stock` ومن بعد كيدير **`if (!empty($users))`** (متغير ما كاينش أصلاً!) — يعني الـ API **ديما كيرجع `code: 404, error: 'Order Not'`** وخا التحديث داز بنجاح فـ الداتابيز!
2. **رسالة غالطة فـ الواجهة (`Index.jsx:108-112`)**:
   - الواجهة ما كتتحققش من `code` وفوق هادشي كتطلع ليك نافذة: **`"Deleted! Your Record has been deleted."`** فـ بلاصة `"Updated!"` ملي كتبدل `Real Quantity In Stock`!!
3. **مسح وإعادة بناء الجدول كامل فـ كل فتحة (`delete()` line 1971)**:
   - خطر Race Condition إلا جوج ناس حلو الصفحة فنفس اللحظة، والـ `id` ديال السطور كيتبدل ديما (يعني يقدر تحديث ديال مستخدم ثاني ما يلقاش الـ `id`!).
4. **الموسم الثاني (`season_id == 2`) مخرّب**:
   - `productionStocks()` ديما كيقرا من جدول الموسم الأول `ProductionsOutputsItem`، و`Index.jsx:93` كاتب `season_id = 1` بالحرف، وخصم الـ Packing Lists ما مفلترش بالموسم أصلاً!
5. **المحطات مكتوبة Hardcoded (`4, 6, 7`)**:
   - إلا دخل Admin (`user_location` ماشي 4 أو 6 أو 7)، **حتى تبويب ما كيكون مفتوح** أول ما كتحل الصفحة!
6. **رقم سحري مكتوب بالكود (`- 6940`)** لـ `location == 4 && product == 8`.
7. **ما كاينش Export Excel**، وأعمدة `Produced` و `Shipped` و `Variance (الفرق بين الحقيقي والنظري)` ما كيبانوش، وكاينة غلطة إملائية `'Available Quanity'`.

---

## 4. المقارنة مع المشروع ديالنا (`FFIERP-main`): شنو واقع دابا؟

فـ `FFIERP-main`، ملي كتكليكي على **Production → Stocks** (`app-sidebar.tsx:102`) كيديك لـ `/production/inventories` (`src/app/(dashboard)/production/inventories/page.tsx`)، ولقينا فيه هاد المشاكل الكبار:

| # | المشكل فـ `FFIERP-main` | التفاصيل |
|---|---|---|
| **1** | **مبني على النظام القديم ديال الفواكه الطرية / ماطيشة والأفوكا!** | الصفحة الحالية فيها **Weekly Balance-Sheet Inventory** (`Final product`, `Out Of Program`, `Reste`, `Local Market`, `Production Decay`, `Return`، وحتى أصناف الطماطم `cherry, round, san marzano, beef, roma`!) — **وما فيهاش نهائياً منطق Frozen Fruits Production Stocks** (المنتوج النهائي لكل `Product × Location` ناقص الـ Packing Lists + `Real Quantity In Stock`)! |
| **2** | **ما كاينش ربط مع Supply Chain Packing Lists** | ما كينقصش الشحنات من `packing_lists`، وإنما كيطلب من المستخدم يختار يدوياً لائحة ديال POs. |
| **3** | **ما كاينش جرد فيزيائي (`Real Quantity In Stock`)** | ما كاينش كيفاش تدخل الوزن الحقيقي فـ الفريغو ولا تحسب الفرق (`Variance`) ولا تعرف شكون عدلو وفوقاش. |
| **4** | **Bug فـ `season_id` (`inventories/page.tsx:418, 541`)** | كيقلب على `where('season_id', '==', previousSeason.id)` باش يجيب الرصيد الافتتاحي، ولكن ملي كيسجل وثيقة جديدة **ما كيحفظش فيها `season_id` أصلاً**! واللائحة كتجيب جميع المواسم مخلطين. |
| **5** | **Bug فـ توقيت الـ Shifts (`inventories/page.tsx:93-106`)** | مستعمل `08:00–19:00` / `21:00–07:00` (مخلي ساعة `07:01–07:59` خاوية) فبلاصة `07:30–19:30` / `19:31–07:29`. |
| **6** | **تصدير التفاصيل ناقص (`[id]/client.tsx:50`)** | زر Download فـ صفحة التفاصيل كيطلع غير `alert("Individual download coming soon!")`. |

---

## 5. الخلاصة للتطبيق فـ `FFIERP-main`
فـ الملف التقني الإنجليزي المرافق ([production-stocks-implementation.md](file:///c:/Users/HP/OneDrive/Desktop/EO%20Websites/FFIERP-main/futures/production-stocks-implementation.md)) حطيت ليك البنية النظيفة لـ Firestore بدون Wipe-and-Rebuild (حساب Live لـ `Produced − Shipped` مع كوليكشن `production_stock_reconciliations` بـ ID ثابت `{seasonId}_{locationId}_{productId}` للجرد الفيزيائي `Real Quantity In Stock`، وتبويبات ديناميكية للمحطات، وتفاصيل فيها **Produced (+)** و **Shipped (−)** بوضوح، وExport Excel كامل).
