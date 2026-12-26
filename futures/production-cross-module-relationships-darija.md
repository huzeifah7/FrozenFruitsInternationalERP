# خريطة العلاقات والـ Joins بين جميع مودولات Production (بـ الدارجة المغربية)

هاد الملف هو **الخريطة الشاملة (`Master Relationship & Join Map`)** اللي كتجمع كيفاش كيترابطو جميع جداول وحقول **Production** بيناتهم ومع **Procurement** و **Sales** و **Supply Chain**، مع كشف جميع "الفخاخ" (`Traps`) اللي كاينة فـ قاعدة البيانات المرجعية (`frozen-fruits-backend`) وكيفاش نوحدو المفاتيح (`Keys`) فـ Firestore ديال `FFIERP-main` قبل ما نبدلو أي كود.

---

## 1. السلسلة الكاملة ديال البيانات (من الضيعة حتى الكاميو)

```
Settings (seasons, processing_lines/locations, products + products_types, consumables)
                                      │
                                      ▼
1. RAW MATERIALS (raw_materials + raw_material_palletisations, باركود RM...)
   ├── كيرتبط بـ: location, supplier, farmer, product (المنتوج الأساسي), lot_number
   │
   ├──► 2. RM STOCK (raw_materials_stocks)
   │       كيرتبط بـ: palletesation_id (RM...)
   │       [Anti-Join: كيتنقص أوتوماتيكياً غير الباليط تدخل لـ Production Feeds]
   │
   └──► 3. PRODUCTION FEEDS (productions_feeds)
           علاقة متعددة (Polymorphic Join) عبر palletesation_id:
           • إلا feed_type = 'raw'        ──► raw_material_palletisations.id (RM...)
           • إلا feed_type = 'semifinish' ──► productions_outputs.id (PP... Semi Finished)
           │
           ▼
        4. PRODUCTION OUTPUT (productions_outputs + productions_outputs_items, باركود PP...)
           • Semi Finished (output_type = 2): كيرجع يدخل فـ Production Feeds ('semifinish')
           • Finished (output_type = 1): كيرتبط بـ orders (Production Orders) و consumables (وزن الكارطون kg)
           │
           ├──► 5. DAILY REPORT (production_daily_reports)
           │       كيجمع كلشي بـ المفتاح التشغيلي: (shift_date + shift + location + product)
           │
           └──► 6. PRODUCTION STOCKS (productions_stocks)
                   = مجموع Finished Output (output_type = 1) لكل (Product × Location)
                   ناقص (−) مجموع SUPPLY CHAIN PACKING LISTS (item_location + product)
                   + الجرد الفعلي اليدوي (real_quantity)
```

---

## 2. الأنواع الأربعة ديال الروابط (`Joins`) فـ مودولات Production

ملي درنا بحث معمق فـ جميع الـ Controllers و الـ Models ديال `frozen-fruits-backend`، لقينا **4 أنواع مختلفة ديال العلاقات**:

### النوع 1: روابط مباشرة بـ Foreign Key (`ID = ID`)
- `raw_material_palletisations.raw_material_id` → `raw_materials.id` (كيجيب `lot_number`, `location`, `supplier`, `shift_date`).
- `raw_materials_stocks.palletesation_id` → `raw_material_palletisations.id`.
- `productions_outputs_items.productions_output_id` → `productions_outputs.id`.
- `productions_outputs.order` → `orders.id` → `contracts.id` → `customers.id`.
- `productions_outputs.packaging_type` → `consumables.id` (كيجيب `kg` ديال الكارطون باش يحسب القسم 3 فـ Daily Report).
- `supply_chains_packaging_list_contents.supply_chains_packaging_header_id` → `supply_chains_packaging_list_headers.id`.
- `supply_chains_packaging_list_contents.production_output_pallet_id` → `productions_outputs.id`.
- جميع الجداول مربوطة بـ `location_tables.id` (المحطة) و `users.id` (`created_by`, `updated_by`).

### النوع 2: روابط متعددة الأوجه (`Polymorphic Joins`)
حقل واحد كيشير لـ **جدولين مختلفين** على حسب نوع العملية:
- **`productions_feeds.palletesation_id`**:
  - إلا كان `feed_type = 'raw'` → كيرتبط بـ **`raw_material_palletisations.id`** (`RM...`).
  - إلا كان `feed_type = 'semifinish'` → كيرتبط بـ **`productions_outputs.id`** (`PP...`).

### النوع 3: روابط الاستثناء (`Anti-Joins` بـ `NOT IN`) — قلب نظام الستوك!
هادو هما اللي كيحركو التنقيص الأوتوماتيكي ومنع التكرار بلا ما يتمسح التاريخ:
- **RM Stock** (اللائحة، Group By، Excel، وDaily Report القسم 1) = الباليطات اللي `NOT IN productions_feeds (feed_type = 'raw')`.
- **لائحة اختيار الباليطات فـ RM Stock Add** = الباليطات اللي `NOT IN raw_materials_stocks` **و** `NOT IN productions_feeds (raw)`.
- **لائحة اختيار الباليطات والسكانير فـ Production Feed** = الباليطات اللي `NOT IN productions_feeds` (سواء `raw` أو `semifinish`).

### النوع 4: روابط بالمفتاح التشغيلي (`Composite Key Joins` بلا `ID`)
التقارير والستوكات كتربط الجداول بـ **تركيبة حقول**:
- **`(shift_date + shift + location + product)`**: كتجمع `RM Stock`، `Production Feeds`، `Production Output`، و`Daily Report` (الأقسام 1، 2، 3).
- **استثناء 1 (بدون `shift`)**: استقبال المادة الأولية فـ القسم 1 ديال `Daily Report` و`Dashboard Daily Report` كيتجمع بـ **`(shift_date + location + product)`** فقط (النهار كامل).
- **استثناء 2 (بدون `shift_date` وبدون `shift`)**: **`Production Stocks`** والقسم 5 ديال **`Daily Report`** كيتجمعو بـ **`(season + location + product)`** (التراكمي ديال الموسم كامل).
- **استثناء 3 (ربط بالـ String `LIKE`)**: القسم 2 ديال `Daily Report` كيربط استهلاك RM مع إنتاج Semi-Finished بـ **`productions_outputs_items.lot_number LIKE '%raw_materials.lot_number%'`** حيت ما كاينش `raw_material_id` فـ `productions_outputs_items`!

---

## 3. أخطر 6 "فخاخ" لقيناها فـ الـ Joins ديال الـ Repo المرجعي (خاصنا نتفاداوها!)

1. **فخ المنتوج الأساسي مقابل المنتوج بالـ Grade (`Base Product` vs `Variant Product`)**:
   - فـ `raw_materials` و `rm_stock` و `productions_feeds`: عمود `product` هو **المنتوج الأساسي** (`Raspberry`)، والـ Grade كيتحط فـ عمود بوحدو (`type = 1/2` أو `product_type = 'Grade A'`).
   - فـ `productions_outputs_items` و `productions_stocks` و `orders` و `packing_lists`: عمود `product` هو **الـ Variant كامل** (`Raspberry - Grade A` عبر `products JOIN products_types`).
   - وباش يربطو بيناتهم فـ Daily Report وProduction Stocks، اضطرو يستعملو **`LIKE '%Raspberry%'`** و **`LIKE '%- Grade A'`** و **`CONCAT(name, ' - ', title)`** — وهادا هش بزاف!
2. **فخ `lot_number` بلا ID**: أي غلطة صغيرة أو Space فـ كتابة `lot_number` فـ `Production Output` كتخلي داك الإنتاج ما يتسجلش فـ مردودية اللو فـ القسم 2 ديال Daily Report!
3. **فخ تضارب `packaging_type`**: فـ `ProductionsOutput.php` دالة `packagetype()` كتربطه بـ `consumables.id` (باش تجيب `kg` لـ Daily Report)، بينما دالة `package_type()` كتربطه بـ `consumables_suppliers.id`!
4. **فخ الـ IDs المفرقة بفاصلة (`FIND_IN_SET`)**: فـ `supply_chains_packaging_list_headers.order` كيحطو `"12, 15, 19"` كـ نص فبلاصة Array.
5. **فخ اختلاف أسماء الأعمدة**: `prodcut_name` (غلطة إملائية)، `product` مقابل `product_id` فـ `productions_outputs_items`، و`feed_type` فـ الموسم 1 مقابل `type` فـ الموسم 2.
6. **فخ تكرار الجداول للموسم الثاني (`_two_seasons`)**: خلا نص الدوال خدامة غير فـ الموسم 1 أو كتربط جدول ديال الموسم 2 مع جدول ديال الموسم 1!

---

## 4. المشاكل الحالية فـ `FFIERP-main` اللي كتكسر هاد الـ Joins

ملي فحصنا كوليكشنات Firestore فـ `FFIERP-main` لقينا **5 نقط حاسمة خاصهم يتوحدو قبل التنفيذ**:
1. **`packingLists` ما فيهاش `itemLocationId` لكل سطر**: دابا فيها غير `orderId`, `productId`, `pallet`, `netWeight` — بدون `itemLocationId` ما نقدرش نقصو الشحنات بدقة على حسب المحطة فـ **Production Stocks** و **Daily Report Section 5**!
2. **`production_output` مازال كيستعمل `palletisationType` القديم** (`Final product / Reste / Out Of Program / decay / Return`) فبلاصة **`outputType: 'Finished' | 'Semi Finished'`**، وما فيهش `rawMaterialId` ولا `packagingWeightKg`.
3. **تشتت أسماء الكوليكشنات**: المحطات سميتهم `processing_lines`، الموردين مقسومين بين `procurement_suppliers` و `suppliers` و `supply_chain_suppliers`، والباليطات فـ `palletizations`، والـ RM Stock مازال ما كاينش.
4. **`season_id` ما موحدش**: كوليكشنات بحال `production_daily_reports` و `production_inventories` و `production_feeds` ما كيديروش فلترة وحفظ موحد بـ `season_id`.
5. **توقيت الـ Shift ما موحدش**: `export-daily-production-report.ts` و `inventories/page.tsx` مازال فيهم `08:00–19:00` / `21:00–07:00` (سوايع خاويين!) فبلاصة **`07:30–19:30` / `19:31–07:29`**.

---

## 5. الحل النظيف فـ `FFIERP-main`: العقد الموحد للمفاتيح (`Unified Join Contract`)
فـ الملف التقني الإنجليزي المرافق ([production-cross-module-relationships.md](file:///c:/Users/HP/OneDrive/Desktop/EO%20Websites/FFIERP-main/futures/production-cross-module-relationships.md)) حطيت ليك **مخطط ERD كامل + جدول جميع الـ Joins + واجهة TypeScript موحدة (`ProductionJoinKeys`)** فيها 7 مفاتيح قياسية (`season_id`, `shiftDate/shift`, `locationId`, `baseProductId + grade + productId`, `rawMaterialId/palletizationId/sourceOutputId/orderId`, `outputType/packagingWeightKg`, و`audit`) اللي إلا طبقناها على مودولات Production كاملين، أي ربط أو تقرير أو ستوك كيتحسب **100% Live بدقة IDs بلا أي `LIKE` ولا تناقضات**.
