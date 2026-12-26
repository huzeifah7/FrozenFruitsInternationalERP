# الشرح الكامل ديال Supply Chain — Consumables (المستهلكات ومواد التعبئة) بـ الدارجة المغربية

هاد الملف كيشرح بالدارجة المغربية الدور الكامل ديال مودول **Supply Chain → Consumables**، كيفاش كيرتبط مع **Production Output** و **Daily Report** و **Stock Situation** و **Stock Inventories**، وشنو هما الأخطاء والنواقص اللي لقينا دابا فـ الكود ديال `FFIERP-main` (**بدون ما نبدلو حتى سطر فـ `src/`**).

---

## 1. النظرة العامة: شنو هو دور `Consumables` فـ الـ ERP؟

كوليكشن **`consumables`** هي كوليكشن عالمية (`Global Collection` — ما مقسوماش بالمواسم) وكتعتبر **الكتالوج الرسمي الوحيد** لكل مواد التعبئة والمستهلكات ديال المعمل، مقسومة لـ جوج أصناف:

1. **مواد التعبئة (`is_packaging = true`)**:
   - بحال `Carton 10 KG`، `Carton 20 KG`، الصناديق...
   - كتطلع فـ قائمة **`Packaging Type`** فـ **Production Output**.
   - كتعطي الوزن القياسي ديال الكارطون (`weight_per_unit` / `kg`) اللي كيتضرب فـ عدد الكارطونات فـ **القسم 3 ديال Daily Report (`Conditionnement PF`)** باش يتحسب الوزن النظري و **`Rendement PF %`**.
2. **المستهلكات التشغيلية (`is_packaging = false`)**:
   - بحال `FEUILLARD` (السمطة د الباليط)، `Film Alimentaire / Cellophane`، `Scotch`، `PL 10 KG`، `PL 20 KG`، `PALLET`، `CHAPEAU PALETTE`، `Corners`، `Chappes`.
   - كيتتبع الستوك ديالهم فـ **Supply Chain → Stock Situation** و **Stock Inventories**، والـ 6 الأساسيين كيبانو فـ **القسم 6 ديال Daily Report (`Les Consommables`)**.

---

## 2. القواعد الأساسية والروابط مع باقي المودولات

1. **منع التكرار (`normalizedName`)**:
   - أي مستهلك جديد أو معدل كيتحول الاسم ديالو لـ حروف صغيرة بلا فراغات زايدة (`normalizedName`) باش ما يتكررش نفس المستهلك جوج مرات.
2. **مستويات التنبيه (`critical_level` و `average_level`)**:
   - **`available <= critical_level`** → حالة حرجة (أحمر).
   - **`critical_level < available <= average_level`** → تنبيه (برتقالي).
   - **`available > average_level`** → ستوك مزيان (أخضر).
   - خاص ديما `average_level >= critical_level`.
3. **الخصم الأوتوماتيكي من الستوك مع الإنتاج (`stock-situation-utils.ts` + `Production Output`)**:
   - **`FEUILLARD`**: غير كتسجل باليط فـ `Production Output`، إلا كان عند `FEUILLARD` قيمة فـ `feuillardConsumptionPerPallet` (`> 0`)، السيستيم كيكتب حركة **`OUT`** أوتوماتيك فـ `stock_situations` (وكيعاود يعدلها أو يمسحها إلا تعدلات أو تمسحات الباليط!).
   - **باقي المستهلكات فـ `calculateConsumableLocationStock`**: كيحسب أوتوماتيكياً على كل باليط `Finished`:
     - `Corners`: `× 4` للباليط
     - `CHAPEAU PALETTE`: `× 1` للباليط
     - `PALLET`: `× 1` للباليط
     - `Chappes`: `9` (لـ 4KG) أو `7` (لغيرها) وكل `2000` وحدة كتتحسب بواطة
     - `الكارطونات`: مجموع `numberOfBoxes` ديال الباليطات اللي استعملو داك الـ `packagingTypeId`.
4. **ربط الموردين (`suppliers`)**:
   - فـ **Stock Situation → Add**، ملي كتختار شي مستهلك، السيستيم كيفلتري الموردين المسموحين على حساب الموردين المربوطين بداك المستهلك.

---

## 3. المشاكل والنواقص اللي لقينا دابا فـ `FFIERP-main` (8 نقاط مهمة!)

| # | الخطورة | فين كاين المشكل؟ | التفاصيل |
|---|---|---|---|
| **C1** | **حرج (صلاحيات)** | جميع صفحات `supply-chain/consumables/**` | **ما كاينش `usePermissions('supply-chain.consumables')` نهائياً!** أي مستخدم يقدر يزيد، يعدل، أو يمسح مستهلك. |
| **C2** | **حرج (مسح بلا حماية)** | `consumables/page.tsx:117` | كيدير `deleteDoc` مباشرة **بلا ما يتحقق** واش المستهلك مستعمل فـ `production_output` أو `stock_situations` أو `stock_inventories`! إلا تمسح كيتخربقو حسابات الستوك والتقارير! |
| **C3** | **مهم (Seeder قديم ديال الأفوكا!)** | `consumables/page.tsx:58-107` | غير تحل الصفحة أول مرة كيزرع أوتوماتيكياً سطور قدام ديال الأفوكا وإسبانيا (`AXAR FUITS`, `JOSE LUIS MONTOSA`) **وبلا حقل `normalizedName`** — يعني كيبقاو قابلين للتكرار فـ `Add`! وما كيزرعش مستهلكات الفواكه المجمدة (`Carton 10/20 KG`, `PL 10/20 KG`, `Film Alimentaire`, `Scotch`). |
| **C4** | **مهم (خلط بين سعة الكارطون ووزن الكارطون خاوي!)** | `consumables/add/page.tsx:254` و `edit/client.tsx:287` | حقل `weight_per_unit` كاتب فـ المثال `"e.g. 0.450"` (يعني وزن الكارطون خاوي)، بينما الشرح ديالو و**القسم 3 ديال Daily Report** كيتسناو **سعة الكارطون بالفاكهة (`10 KG` أو `20 KG`)**! خاص نفرقو بوضوح بين **السعة (`weight_per_unit`: 10/20 KG)** وبين **وزن الكارطون خاوي (`emptyTareKg`: 0.45 KG)**. |
| **C5** | **مهم (الموردين مخزنين كـ سميات من 3 كوليكشنات)** | `consumables/add/page.tsx:68-90` و `edit/client.tsx:73-95` | كيخلط `suppliers` + `procurement_suppliers` + `supply_chain_suppliers` وكيخزن غير **السمية (`string[]`)** ماشي الـ `ID`! إلا تبدلات سمية شي مزود كيتقطع الربط فـ `stock-situation/add`. |
| **C6** | **مهم (انقطاع `stock-situation-utils.ts` مع الفواكه المجمدة)** | `src/lib/stock-situation-utils.ts:116-127` | باقي كيفلتري `production_output` بـ `palletisationType in ['Final product']` و `data.seasonId` فقط فبلاصة دعم `totalOutputType / outputType === 'Finished'` و `season_id || seasonId`! |
| **C7** | **متوسط (أزرار خاوية + أخطاء TypeScript)** | `page.tsx:174`، `[id]/client.tsx:28`، `[id]/edit/client.tsx:57` | زر **`Filters`** فـ اللائحة خاوي بلا `onClick`، ما كاينش **Export Excel**، صفحة التفاصيل ما كتبينش `feuillardConsumptionPerPallet`، و `const { id } = useParams()` عاطي جوج أخطاء TypeScript (`TS2339`)، وما كاينش حقل **`Unit`** (`PCS / KG / Roll / Carton`). |
| **C8** | **متوسط (تشتت كوليكشنات الستوك)** | `supply-chain/inventories` مقابل `supply-chain/stock-situation` | الصفحة القديمة كتكتب فـ `supply_chain_stock` بينما الجديدة كتخدم فـ `stock_situations`. |

---

التفاصيل التقنية الكاملة، جدول الـ Schema، المعادلات، وخطة التنفيذ موجودين فـ الملف الإنجليزي المرافق: [supply-chain-consumables-implementation.md](file:///c:/Users/HP/OneDrive/Desktop/EO%20Websites/FFIERP-main/futures/supply-chain-consumables-implementation.md).
