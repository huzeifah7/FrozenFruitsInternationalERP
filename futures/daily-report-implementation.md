# Daily Report Module — Complete Business Logic, Conditions & Implementation Spec

> **Reference Repositories Analyzed**
> - Backend (Laravel): `frozen-fruits-backend` (`DailyProductionReportController.php`, `ProductionOutputController.php`, `ProductionDailyReport.php`, `DailyProductionReport.php`, `DailyProductionReportsStatus.php`, `app/Exports/DailyReportLocationProduct.php`, `database/migrations/2023_05_01_214826_create_daily_production_reports_table.php`, `routes/api.php`)
> - Frontend (React): `frozen-fruits-frontend` (`src/productiondailyreports/Index.jsx`, `src/productiondailyreports/ProductionDailyReportView.jsx`, `src/dashboard/ProductionDashboardDailyReport.jsx`)
> - Target Codebase Mapped: `FFIERP-main` (Next.js App Router + Firestore: `src/app/(dashboard)/production/daily-reports/page.tsx`, `add/page.tsx`, `details/[date]/[location]/[shift]/client.tsx`, `[id]/edit/client.tsx`, `src/lib/export-daily-production-report.ts`)

---

## 1. Module Architecture & Coexisting Systems

In the reference frozen-fruits ERP (`frozen-fruits-backend` + `frozen-fruits-frontend`), **three Daily Report mechanisms** exist, of which **one is the primary active Production Daily Report ("Rapport Journalier")** and **one is the Production Dashboard Drill-Down Report**:

1. **Active Production Daily Report — "Rapport Journalier" (`production_daily_reports`, Module ID `461`)**
   - Automatically discovers every `(shift_date, shift, location, product)` combination present in `productions_outputs` during the active season and materializes a persistent report record in `production_daily_reports`.
   - Computes **6 integrated sections** combining **Raw Materials**, **RM Stock**, **Production Feeds**, **Production Output (Semi-Finished & Finished)**, **Packaging Types**, **Supply Chain Packing Lists**, plus **manual operational overrides** (`Production Manager`, `RM in Stock`, `Non-Conform Products`, `Consumables`, `Comments`).
   - Exports a formatted single-page-wide A4 French Excel report (`FFI RP {shift_date} {location_name} - Shift {shift} {productname} .xlsx`).
2. **Production Dashboard Daily Report (`ProductionOutputController::dailyReports*`, `ProductionDashboardDailyReport.jsx`)**
   - Date-range + product (+ optional location) summary table on the Production Dashboard, with a 7-tab shift drill-down (`Total Reception BL Weight`, `Total Consumption`, `Grade A`, `Grade B`, `Crumble`, `Puree`, `Semi Finished`) and raw Excel export.
3. **Legacy Manual / Caliber Daily Reports (`daily_production_reports` table, `listing`, `listingGroupBy`, `listingGroupByCaliber`)**
   - Inherited from an older fresh-avocado / caliber packhouse model (`decay`, `return`, `finished_pallets`, `pending_pallets`, `small_calibers`, `report_status`: Pending / Published / Released). **Not used by the active frozen-fruits "Rapport Journalier" UI**, though `FFIERP-main` was originally built around this legacy model.

```
raw_materials + raw_material_palletisations ──► Section 1: RM Received (Day + Location)
raw_materials_stocks - productions_feeds     ──► Section 1: RM in Stock (1st-open snapshot + manual override)
productions_feeds (raw) + outputs (Semi-Fin) ──► Section 2: Per-Lot RM Fed vs Semi-Finished & Yields (%)
productions_feeds (semifinish) + outputs (PF)──► Section 3: Semi-Finished Fed vs Packed PF (boxes × kg) & Rendement PF (%)
Manual input (production_daily_reports)      ──► Section 4: Non-Conform Finished Products (Grade A/B/Crumble/Puree)
outputs (output_type=1) - packing lists      ──► Section 5: Conform / Available Finished Stock (Season cumulative)
Manual input (production_daily_reports)      ──► Section 6: Consumables (6 items) + Comments + Production Manager
                                                     │
                                                     ▼
                                      Web View & A4 French Excel Export
                             (FFI RP {shift_date} {location} - Shift {shift} {product}.xlsx)
```

---

## 2. Database / Collection Schema Mapping

### 2.1 Active Table: `production_daily_reports` (`ProductionDailyReport` model)

| Laravel Column | Type | Meaning & Role | Recommended Firestore Field (`production_daily_reports`) |
|---|---|---|---|
| `id` | bigint | Primary key | Doc ID (`string`, e.g. `{seasonId}_{shiftDate}_S{shift}_{locationId}_{productId}`) |
| `shift_date` | date | Operational shift date (`YYYY-MM-DD`) | `shiftDate` (`string`) |
| `shift` | int | Operational shift: `1` (`07:30–19:30`) or `2` (`19:31–07:29`) | `shift` (`number`: `1 \| 2`) |
| `location` | int/fk | Processing Line / Station ID (`location_tables.id`) | `locationId` (`string`) |
| `location_name` | string | Cached Processing Line / Station name | `locationName` (`string`) |
| `productname` | string | Base Product name (e.g., `Raspberry`, `Strawberry`, `Blueberry`) | `productName` (`string`) + `productId` (`string`) |
| `production_manager` | string\|null | Name of shift Production Manager (inline editable) | `productionManager` (`string`) |
| `rm_stock_material_grade_a` | double\|null | Snapshot/override of RM in Stock — Grade A (KG) | `rmStockGradeA` (`number \| null`) |
| `rm_stock_material_grade_b` | double\|null | Snapshot/override of RM in Stock — Grade B (KG) | `rmStockGradeB` (`number \| null`) |
| `rm_stock_material_total` | double\|null | Snapshot/override of RM in Stock — Total (KG) | `rmStockTotal` (`number \| null`) |
| `rm_stock_update_a` | tinyint (0/1) | Lock flag: `0` = not initialized yet, `1` = frozen/manually edited | `rmStockOverrideA` (`boolean`) |
| `rm_stock_update_b` | tinyint (0/1) | Lock flag for Grade B | `rmStockOverrideB` (`boolean`) |
| `rm_stock_update_total` | tinyint (0/1) | Lock flag for Total | `rmStockOverrideTotal` (`boolean`) |
| `grade_a` | double\|null | Manual Non-Conform Finished Product — Grade A (KG) | `nonConform.gradeA` (`number`) |
| `grade_b` | double\|null | Manual Non-Conform Finished Product — Grade B (KG) | `nonConform.gradeB` (`number`) |
| `crumble` | double\|null | Manual Non-Conform Finished Product — Crumble (KG) | `nonConform.crumble` (`number`) |
| `puree` | double\|null | Manual Non-Conform Finished Product — Puree (KG) | `nonConform.puree` (`number`) |
| `updated` | tinyint (0/1) | Set to `1` once Non-Conform values are saved | `nonConformUpdated` (`boolean`) |
| `cellophane` | string\|null | Manual Consumable — Film Alimentaire / Cellophane | `consumables.cellophane` (`string \| number`) |
| `scotch` | string\|null | Manual Consumable — Scotch | `consumables.scotch` (`string \| number`) |
| `pl_10_kg` | string\|null | Manual Consumable — Polythene Liner / Sac Plastique 10 KG | `consumables.pl10kg` (`string \| number`) |
| `pl_20_kg` | string\|null | Manual Consumable — Polythene Liner / Sac Plastique 20 KG | `consumables.pl20kg` (`string \| number`) |
| `carton_10_kg` | string\|null | Manual Consumable — Carton 10 KG | `consumables.carton10kg` (`string \| number`) |
| `carton_20_kg` | string\|null | Manual Consumable — Carton 20 KG | `consumables.carton20kg` (`string \| number`) |
| `comments` | text\|null | Free-text shift observations / notes | `comments` (`string`) |
| `created_at` / `updated_at` | timestamp | Record creation / update timestamps | `createdAt` / `updatedAt` / `createdBy` / `updatedBy` |
| *(Season routing)* | — | Season 1 date-bounded in Laravel | `season_id` (`string`) |

### 2.2 Legacy Table: `daily_production_reports` (Migration `2023_05_01_214826`)

| Column | Type | Role (Legacy Fresh/Caliber Workflow) |
|---|---|---|
| `date`, `location`, `shift` | date, int, int | Shift identity (no `product` column!) |
| `finished_products_net_weight`, `finished_pallets` | double, int | Finished output weight & pallet count |
| `pending_pallets` | int | Unfinished / Reste pallets |
| `small_calibers`, `return`, `decay` | double | Loss & out-of-program weights |
| `report_status` | int | FK to `daily_production_reports_statuses` (`Pending`, `Published`, `Released`) |

---

## 3. All Business Logic & Conditions (Zero-Omission Specification)

### 3.1 Permissions & Navigation (Module ID `461`)
- Frontend checks `FindModuleById(461)` on both `Index.jsx` and `ProductionDailyReportView.jsx`:
  - `list === 1`: Required to open the listing (`/dailyreports`) and detail view (`/dailyreports-view/{shift_date}_{shift}_{location}_{productname}`). Otherwise redirects to `/404`.
  - `update === 1`: Controls inline editing of **`Production Manager`** in the listing table (`Index.jsx`).
  - *(Reference quirk)*: In `ProductionDailyReportView.jsx`, the edit triggers for `RM in Stock`, `Non-Conform Product`, `Consumables`, and `Comments` do **not** check `permission.update` — in `FFIERP-main`, all write actions MUST be gated by `canEdit` (`update` permission).
- Every API route (except the Excel download `GET /daily-report-export/{id}` and `GET /production-dasboard/daily-report-details-excel-export/{id}`) validates the `Apitoken` header against `api_tokens`.

---

### 3.2 Active Season Scope & Auto-Generation on Listing (`POST /daily-report/listing-new`)

Handler: `DailyProductionReportController::dailyReportsListing()`

1. Looks up active season: `DB::table('settings_seasons')->where('status', 1)->first()`.
2. **Season 1 Gate**: Entire listing & auto-generation runs **only when `$season_id == 1`** (returns empty / unpopulated for Season 2 — a known reference limitation).
3. **Auto-Discovery Query**:
   - Joins `productions_outputs` → `productions_outputs_items` (`productions_outputs_items.productions_output_id = productions_outputs.id`) → `products` (`products.id = productions_outputs_items.product_id`).
   - Filters `whereBetween('productions_outputs.shift_date', [$season_startDate, $season_endDate])`.
   - Groups by `shift_date`, `shift`, `location`, `location_name`, `products.name AS productname`.
4. **Upsert-If-Missing Loop**:
   - For each discovered `(shift_date, shift, location, productname)` tuple:
     - Checks `ProductionDailyReport::where('shift_date', ...)->where('shift', ...)->where('location', ...)->where('productname', ...)->count()`.
     - If `count == 0`, inserts a new `ProductionDailyReport` row with those 5 fields (`shift_date`, `shift`, `location`, `location_name`, `productname`).
5. **Return Payload**:
   - Returns `ProductionDailyReport::orderBy('shift_date', 'DESC')->get()` as `daily_reports`.
   - **Important**: Notice the final `SELECT` does **not** re-filter `production_daily_reports` by season dates — once created, historical rows remain in the list unless filtered by `season_id`.
   - **Important**: Shifts that had **only** `RawMaterial` receptions or `ProductionsFeed` scans — with **zero** `ProductionsOutput` rows — will **NOT** auto-generate a Daily Report until at least one `ProductionsOutput` item exists for that `(shift_date, shift, location, product)`.
6. **Listing UI (`Index.jsx`)**:
   - Displays 5 columns: `Shift Date`, `Shift`, `Location`, `Product`, `Production Manager`.
   - Clicking any cell in the first 4 columns navigates to `/dailyreports-view/{shift_date}_{shift}_{location}_{productname}`.
   - Clicking `Production Manager` (when `permission.update === 1`) opens a SweetAlert2 prompt and calls `GET /daily-report/update-production-manager/{id}/{newName}` → `changeProductionDate()`.
   - *(Note)*: `Index.jsx` fetches `locationlist` and `productnameLists` from `/production-feeds/filters` into state, but renders **no filter bar** on the listing page.

---

### 3.3 Detail Calculation Engine (`GET /daily-report/listing-new-details/{date}_{shift}_{location}_{product}`)

Handler: `DailyProductionReportController::dailyReportsDetails($id)`

Parses the composite route parameter `$id` by `explode('_', $id)`:
- `$date = $array[0]` (`YYYY-MM-DD`)
- `$shift = $array[1]` (`1` or `2`)
- `$location = $array[2]` (`location_id`)
- `$product = $array[3]` (`productname`, e.g. `Raspberry`)
- Resolves `$product_id = Product::where('name', $product)->first()->id`.
- Fetches the persistent report row `$non_complaint = ProductionDailyReport::where('shift_date', $date)->where('shift', $shift)->where('location', $location)->where('productname', $product)->first()`.
- Runs **only if `$season_id == 1`**.

Below are the exact calculations for all **6 sections**:

---

#### Section 1: Stock Management — `Gestion de Stock` (`sec1`)

1. **Raw Materials Received (`a`, `b`, `a_b`)**:
   - Joins `raw_material_palletisations` (`rmp`) with `raw_materials` (`rm`) on `rm.id = rmp.raw_material_id`.
   - Conditions:
     - `rm.shift_date == $date`
     - `rm.location == $location`
     - `rmp.used == 1` (active palletizations only)
     - `rmp.product == $product_id`
   - **Critical Condition**: **NOT filtered by `shift`**! Reception weights represent the full operational day (`shift_date`) at that `location` for that `product`.
   - Groups by `rmp.type`:
     - `a` (`Grade A`): `SUM(rmp.net_weight)` where `type == 1`
     - `b` (`Grade B`): `SUM(rmp.net_weight)` where `type == 2`
     - `a_b` (`Total`): `a + b`

2. **Raw Materials in Stock (`feed_a`, `feed_b`, `feed_a_b`)**:
   - First collects every RM pallet already consumed in `productions_feeds`:
     ```sql
     SELECT palletesation_id FROM productions_feeds WHERE feed_type = 'raw'
     ```
   - Queries `raw_materials_stocks` (`rms`) where:
     - `rms.shift_date == $date`
     - `rms.shift == $shift`
     - `rms.location == $location`
     - `rms.product == $product_id`
     - `rms.palletesation_id NOT IN ($fedIds)`
   - Aggregates by `product_type`:
     - `val_feed_a` = `SUM(quantity_processed)` where `product_type == 'Grade A'`
     - `val_feed_b` = `SUM(quantity_processed)` where `product_type == 'Grade B'`
     - `val_feed_a_b` = `val_feed_a + val_feed_b`
   - *(Dead-code artifact in reference backend, lines 307–327)*: The controller first runs a query on `ProductionsFeed` looking up `$feed_net_weights[1]` and `[2]` (which are always `0` because `product_type` is `'Grade A'`/`'Grade B'`, not `1`/`2`), and then immediately overwrites `feed_a`, `feed_b`, `feed_a_b` with the `RawMaterialsStock` result above.

3. **First-Open Snapshot & Manual Override Lock**:
   - Checks `if ($non_complaint->rm_stock_update_a == 0)`:
     - Writes `rm_stock_material_grade_a = val_feed_a`, `rm_stock_material_grade_b = val_feed_b`, `rm_stock_material_total = val_feed_a_b` into `production_daily_reports`.
     - Immediately sets **`rm_stock_update_a = 1`**, **`rm_stock_update_b = 1`**, **`rm_stock_update_total = 1`**!
   - **Consequence**: The values shown in the UI and Excel (`valuess.rm_stock_material_grade_a/b/total`) are **frozen on the very first time anyone opens the report**, and do NOT automatically update if more RM Stock pallets are scanned later during the same shift.
   - Users can manually edit each of the three cells independently via:
     - `GET /daily-report/update-rm-a/{id}/{value}` → sets `rm_stock_material_grade_a` & `rm_stock_update_a = 1`
     - `GET /daily-report/update-rm-b/{id}/{value}` → sets `rm_stock_material_grade_b` & `rm_stock_update_b = 1`
     - `GET /daily-report/update-rm-total/{id}/{value}` → sets `rm_stock_material_total` & `rm_stock_update_total = 1`
   - Notice: Editing Grade A or Grade B does **NOT** automatically recalculate `rm_stock_material_total` — Total has its own separate override field!

---

#### Section 2: Production Management — `Gestion de Production` (`sec12` & `sec12_result`)

Tracks **per-lot Raw Material consumption vs Semi-Finished production** and calculates **processing yields (%)**:

1. **Lot Discovery**:
   - Joins `productions_feeds` (`pf`) → `raw_material_palletisations` (`rmp`) → `raw_materials` (`rm`) → `suppliers` (`s`).
   - Conditions:
     - `pf.shift_date == $date`
     - `pf.shift == $shift`
     - `pf.location == $location`
     - `pf.feed_type == 'raw'`
     - `pf.product == $product_id`
     - `rmp.used == 1`
   - Groups by `rm.id` (`raw_material_id`), `rm.lot_number`, `s.name`, `rm.note` (`DISTINCT raw_material_id`).

2. **Per-Lot Row Calculations (for each discovered `raw_material_id`)**:
   - **Supplier label**: `"{supplier_name} ({raw_materials.note})"`
   - **Lot Number**: `rm.lot_number`
   - **RM Consumed Grade A (`grade_a_feed`)**: `SUM(rmp.net_weight)` from `productions_feeds` (`feed_type = 'raw'`, matching `shift_date`, `shift`, `location`, `product`, `raw_material_id`, `rmp.used = 1`, `rmp.type = 1`).
   - **RM Consumed Grade B (`grade_b_feed`)**: same query with `rmp.type = 2`.
   - **Semi-Finished Produced from that Lot**:
     - Joins `productions_outputs` (`po`) with `productions_outputs_items` (`poi`) on `poi.productions_output_id = po.id`.
     - Conditions:
       - `po.prodcut_name LIKE '%{product}%'`
       - `po.shift_date == $date`, `po.location == $location`, `po.shift == $shift`
       - `po.total_output_type == 'Semi Finished'`
       - `poi.lot_number LIKE '%{lot_number}%'`
     - Sums `po.total_net_weight` split by product suffix:
       - `semi_a`: `po.prodcut_name LIKE '%- Grade A'`
       - `semi_b`: `po.prodcut_name LIKE '%- Grade B'`
       - `semi_puree`: `po.prodcut_name LIKE '%- Puree'`
   - **Per-Lot Semi-Finished Grade A Yield (`semi_a_percentage`)**:
     ```text
     semi_a_percentage = (grade_a_feed != 0) ? (semi_a / grade_a_feed) * 100 : 0
     ```
     *(Formatted to 2 decimals with `%` in UI, 1 decimal with `%` in Excel).*

3. **Section 2 Totals & Global Semi-Finished Yield (`sec12_result`)**:
   - `sum_grade_a_feed` = $\sum \text{grade\_a\_feed}$
   - `sum_grade_b_feed` = $\sum \text{grade\_b\_feed}$
   - `sum_grade_a_b_feed` ("Total consommation") = `sum_grade_a_feed + sum_grade_b_feed`
   - `sum_semi_a` = $\sum \text{semi\_a}$
   - `sum_semi_b` = $\sum \text{semi\_b}$
   - `sum_semi_puree` = $\sum \text{semi\_puree}$
   - `sum_semi_a_b_puree` ("Total Semi Finished") = `sum_semi_a + sum_semi_b + sum_semi_puree`
   - **Global Yields (all divided by Total RM Consumed `sum_grade_a_b_feed`)**:
     ```text
     If sum_grade_a_b_feed != 0:
       sum_semi_a_per         = (sum_semi_a         / sum_grade_a_b_feed) * 100
       sum_semi_b_per         = (sum_semi_b         / sum_grade_a_b_feed) * 100
       sum_semi_puree_per     = (sum_semi_puree     / sum_grade_a_b_feed) * 100
       sum_semi_a_b_puree_per = (sum_semi_a_b_puree / sum_grade_a_b_feed) * 100   // "Rendement semi fini"
     Else: all = 0
     ```

> **Subtle SQL Caveat in Reference Section 2**: Because the query joins `productions_outputs_items` and sums `productions_outputs.total_net_weight` (the header total) instead of `productions_outputs_items.net_weight`, any Semi-Finished output pallet containing **2+ items with the same lot number** will double-count `total_net_weight`. In `FFIERP-main`, sum **item-level `netWeight`** (or group by pallet appropriately) to prevent double-counting.

---

#### Section 3: Finished Product Management — `Gestion de Conditionnement PF` (`sec3` & `sec33`)

Compares **Semi-Finished pallets fed into packaging** vs **Finished Product (PF) cartons packed**:

1. **Left Table — Processed Material / Semi-Finished Fed (`sec3`)**:
   - Joins `productions_feeds` (`pf`) with `productions_outputs` (`po`) on `po.id = pf.palletesation_id`.
   - Conditions:
     - `pf.feed_type == 'semifinish'`
     - `pf.shift_date == $date`, `pf.shift == $shift`, `pf.location == $location`
     - `po.prodcut_name LIKE '%{product}%'`
   - Sums `po.total_net_weight` by `pf.product_type`:
     - `feed_A` (`'Grade A'`)
     - `feed_B` (`'Grade B'`)
     - `feed_Crumble` (`'Crumble'`) — computed in backend, **not displayed in UI/Excel**
     - `feed_Puree` (`'Puree'`)
   - **Total Processed Material (`feed_total`)**:
     ```text
     feed_total = feed_A + feed_B + feed_Puree
     ```
     *(Note: `feed_Crumble` is intentionally omitted from `feed_total` in the reference formula!)*

2. **Right Table — Finished Product Packed (`sec33`)**:
   - Iterates over the 4 fixed grades: `['Grade A', 'Grade B', 'Crumble', 'Puree']`.
   - Queries `ProductionsOutput::with('packagetype:id,consumable_name,kg')` where:
     - `prodcut_name LIKE '%{product}%'` AND `prodcut_name LIKE '%- {grade}'`
     - `shift_date == $date`, `location == $location`, `shift == $shift`
     - `total_output_type == 'Finished'`
   - Groups rows by `packaging_type`:
     - `boxes` = `SUM(total_number_of_boxes)` for that `packaging_type`
     - `kg` = `packagetype.kg` (standard carton weight from Settings → Packaging Types, e.g., `10` or `20` KG)
     - **Line Weight Formula (Theoretical Standard Weight, NOT scale `total_net_weight`!)**:
       ```text
       lineTotal = boxes * kg
       ```
   - Joins multiple packaging types for the same grade into comma-separated strings for display:
     - `boxes` = `"120, 45"`
     - `packing` = `"10, 20"`
     - `total` = `SUM(lineTotal)` for that grade.
   - **Grand Total Finished Packed (`allgrade_sum`)**:
     ```text
     allgrade_sum = total(Grade A) + total(Grade B) + total(Crumble) + total(Puree)
     ```
   - **Finished Product Packaging Yield (`pf_percentage` — "Rendement PF")**:
     ```text
     pf_percentage = (feed_total > 0 && allgrade_sum > 0)
                       ? (allgrade_sum / feed_total) * 100
                       : 0
     ```

---

#### Section 4: Non-Conform Finished Product — `PRODUITS FINI NON CONFORMES`

- **Endpoint**: `POST /daily-report/update/{id}` → `DailyProductionReportController::dailyReportsUpdate()`
- **Validation**: `grade_a`, `grade_b`, `crumble`, `puree` — each `nullable|numeric|min:0`.
- **Persistence**: Updates `production_daily_reports` columns `grade_a`, `grade_b`, `crumble`, `puree` and sets `updated = 1`.
- **UI**: Clicking any of the 4 cells opens a 4-field SweetAlert2 modal allowing simultaneous editing of all 4 grades.

---

#### Section 5: Conform Finished Product / Available Stock — `PRODUITS FINI CONFORMES` (`new_finished_product` vs `sec5`)

The reference backend computes **two** different structures for Section 5:

1. **`sec5` (Computed but COMMENTED OUT in UI & Excel)**:
   - Reads `ProductionsStock::where('location', $location)->where('product', ...)->sum('available_quantity')` for each grade (`Grade A`, `Grade B`, `Crumble`, `Puree`), and subtracts the report's manual Non-Conform values (`grade_a`, `grade_b`, `crumble`, `puree`).
2. **`new_finished_product` (ACTUALLY DISPLAYED in UI & Excel)**:
   - For each grade in `['Grade A', 'Grade B', 'Crumble', 'Puree']`:
     - Looks up `$prodId = Product::where('name', "{product} - {grade}")->first()->id`.
     - **Cumulative Season Finished Produced at Location**:
       ```sql
       SELECT SUM(poi.net_weight)
       FROM productions_outputs_items poi
       JOIN productions_outputs po ON po.id = poi.productions_output_id
       WHERE poi.product_id = :prodId
         AND poi.output_type = 1
         AND po.location = :location
         AND po.shift_date BETWEEN :season_startDate AND :season_endDate
       ```
     - **Cumulative Shipped / Packed Out at Location**:
       ```sql
       SELECT SUM(c.net_weight)
       FROM supply_chains_packaging_list_contents c
       WHERE c.product_id = :prodId
         AND c.item_location = :location
         AND c.id != 1
       ```
     - **Net Available Stock**:
       ```text
       available = total_produced - total_shipped
       ```
     - **Hardcoded One-Off Manual Adjustment in Reference Code (lines 586–588 & 1441–1443)**:
       ```php
       if ($location == 4 && $prodId == 8) {
           $available = $available - 6940;
       }
       ```
       *(Never copy hardcoded legacy stock corrections into `FFIERP-main`; use proper stock adjustment records instead!)*
   - **Important Behavioral Fact**: Because both UI and Excel render `new_finished_product`, **Section 5 actually displays cumulative season available stock at that location (ignoring `shift_date` and `shift`, and NOT subtracting Section 4's Non-Conform quantities)**.

---

#### Section 6: Consumables (`Les Consommables`) & Comments (`Commentaries`)

1. **Consumables** (`POST /daily-report/update-comsumble/{id}` → `dailyReportsUpdateConsumble`):
   - 6 free-entry fields saved on `production_daily_reports`:
     - `cellophane` (labeled **`Cellophane`** in UI, **`Film Alimentaire`** in French Excel)
     - `scotch` (**`Scotch`**)
     - `pl_10_kg` (**`PL 10 KG`**)
     - `pl_20_kg` (**`PL 20 KG`**)
     - `carton_10_kg` (**`Carton 10 KG`**)
     - `carton_20_kg` (**`Carton 20 KG`**)
   - Clicking any cell in the Consumables table opens a 6-field SweetAlert2 modal.
2. **Comments** (`POST /daily-report/update-comments/{id}` → `dailyReportsUpdateComments`):
   - Single text field `comments` stored on `production_daily_reports`.
   - Clicking the comments box opens a SweetAlert2 modal to edit and save.

---

### 3.4 Excel Export Specification (`GET /daily-report-export/{id}`)

Handler: `DailyProductionReportController::dailyReportsExportExcel($id)` + `app/Exports/DailyReportLocationProduct.php`

- **Filename**: `FFI RP {shift_date} {location_name} - Shift {shift} {productname} .xlsx`
- **Page Setup**: A4 paper (`PAPERSIZE_A4`), `fitToWidth = 1`, `fitToHeight = 0`, narrow margins (`0.25"` L/R, `0.5"` T/B), logo anchored at `A1` (`public/images/logos/LOGO_FFI_NEW.png`), 11 columns (`A..K`).
- **Sheet Layout (Top-to-Bottom)**:
  1. **Header Block (Rows 1–5)**: Logo (`A1:B4`), `Rapport Journalier` title (`C1:H4`), Document metadata (`Code: FFI-PR-ENR-01`, `Version: 01`, `Date: 07/02/2025`, `Page 1/1` in `I1:K4`), and Shift banner: `Date`, `Shift`, `Station` (`location_name`), `Produit` (`productname`), `Responsable de production` (`production_manager`).
  2. **`Gestion de Stock`** (2 rows): `Matiere premiere recue` (`Grade A`, `Grade B`, `Total`) + `Matiere premiere en stock` (`rm_stock_material_grade_a`, `b`, `total`).
  3. **`Gestion de Production`**: Dynamic per-lot rows (`Fournisseur`, `N° Lot`, `RM Grade A`, `RM Grade B`, `SF Grade A`, `SF Grade B`, `SF Puree`, `% S.F Grade A`), followed by `Total`, `%` row, `Total consommation`, `Total Semi Finished`, and `Rendement semi fini`.
  4. **`Gestion de Conditionnement PF`**:
     - Sub-table A: `Semi Fini Traité` (`Grade A`, `Grade B`, `Purée`, `Total`).
     - Sub-table B: `Produit Fini Conditionné` (`Grade A`, `Grade B`, `Crumble`, `Purée`) with `Nombre de carton`, `Packing (kg)`, `Total (kg)`, followed by `Total PF` and `Rendement PF`.
  5. **`PRODUITS FINI NON CONFORMES`**: 4 columns (`Grade A`, `Grade B`, `Crumble`, `Purée`).
  6. **`PRODUITS FINI CONFORMES`**: 4 columns (`Grade A`, `Grade B`, `Crumble`, `Purée`) from `new_finished_product`.
  7. **`Les Consommables`**: 6 columns (`Film Alimentaire`, `Scotch`, `PL 10 KG`, `PL 20 KG`, `Carton 10 KG`, `Carton 20 KG`).
  8. **`Commentaries`**: Merged `A..K` full-width comment row.

---

### 3.5 Secondary System: Production Dashboard Daily Report

Routes & Handlers (`ProductionOutputController`):
- `POST /production-dasboard/daily-report` → `dailyReports(Request $request)`
- `GET /production-dasboard/daily-report-details/{date}_{location}_{shift}_{productId}` → `dailyReportsDetail($date_location)`
- `GET /production-dasboard/daily-report-details-excel-export/{date}_{location}_{shift}_{productId}` → `dailyReportsDetailExportExcel($date_location)`
- Frontend: `src/dashboard/ProductionDashboardDailyReport.jsx`

**Exact Formulas**:
- Filters `productions_outputs` by `prodcut_name LIKE '{product}%'`, `created_at BETWEEN startDate..endDate`, optional `location`, grouped by `(shift_date, location, shift)`.
- **Total Reception (`bl_net_weight`)**: Sums `raw_materials` for `(product_name, shift_date, location)` (NOT filtered by shift!) using the legacy threshold rule:
  ```sql
  SUM(CASE WHEN id > 357 THEN (grade_a_bl_weight + grade_b_bl_weight) ELSE net_weight END)
  ```
- **Total Consumption (`quantity_processed`)**: `SUM(productions_feeds.quantity_processed)` for `(product, shift_date, location, shift)` (includes both `raw` and `semifinish` feeds!).
- **Finished Outputs (`grade_a`, `grade_b`, `crumble`, `puree`)**: `SUM(productions_outputs.total_net_weight)` where `total_output_type = 'Finished'` and `prodcut_name LIKE '%- {Grade}'`.
- **Semi Finished (`semi_finished`)**: `SUM(productions_outputs.total_net_weight)` where `total_output_type = 'Semi Finished'`.
- **Drill-Down UI**: Shows 7 clickable KPI cards + 7 MaterialReactTable tabs (`Total reception`, `Total Consumption`, `Grade A`, `Grade B`, `Crumble`, `Puree`, `Semi Finished`) and an Excel export button.

---

## 4. Known Bugs & Quirks in Reference Repos (Do NOT Copy Blindly!)

| # | Location in Reference Repo | Bug / Quirk | Required Fix in `FFIERP-main` |
|---|---|---|---|
| **1** | `ProductionDailyReportView.jsx:1010-1016` | Non-Conform display cells for `Grade B`, `Crumble`, and `Puree` check `value.valuess?.grade_a ? ... : "0"` instead of their own fields (`grade_b`, `crumble`, `puree`). If `grade_a == 0`, all 4 cells display `"0"`! | Check each field independently (`nonConform.gradeB`, `nonConform.crumble`, `nonConform.puree`). |
| **2** | `ProductionDailyReportView.jsx:480, 520` | SweetAlert modals for updating RM Stock `Grade B` (`updateDateB`) and `Total` (`updateDateTotal`) copy-pasted the title `'Update Raw Materials in stock Grade A'`. | Use accurate titles for Grade A, Grade B, and Total — and auto-recompute Total when A or B changes unless Total is explicitly overridden. |
| **3** | `DailyProductionReportController.php:359-374` | `rm_stock_update_a/b/total` flips to `1` on the **very first page view** of the report, freezing RM Stock forever even if the shift is still active and more RM Stock scans happen later. | Keep RM Stock live-computed while `rmStockOverride* === false`; only set the override flag when a user explicitly edits the cell (with a "Reset to Live" button). |
| **4** | `DailyProductionReportController.php:307-327` | Dead query on `ProductionsFeed` checking `$feed_net_weights[1]` / `[2]` (wrong key type) that is immediately overwritten by `RawMaterialsStock`. | Remove dead query completely. |
| **5** | `DailyProductionReportController.php:435-465` | Section 2 joins `productions_outputs_items` and sums `productions_outputs.total_net_weight` (header total), risking double-counting if one output pallet contains multiple items of the same lot. | Sum item-level `netWeight` (`productions_outputs_items.net_weight`) per lot & grade. |
| **6** | `DailyProductionReportController.php:586-588, 1441-1443` | Hardcoded `- 6940` subtraction for `location == 4 && product_id == 8`. | Never hardcode magic stock offsets; track adjustments via stock adjustment records. |
| **7** | `DailyProductionReportController.php:1706, 1710` | Excel Export Section 3 header duplicates `'Nombre de carton'` in both column D and column H (column H actually contains `packing` kg/carton). | Label column D `'Nombre de cartons'` and column H `'Poids / Carton (KG)'` (or `'Conditionnement (KG)'`). |
| **8** | `DailyProductionReportController.php` (all active methods) | Hardcoded `if ($season_id == 1)` gate causes Season 2+ to return empty reports! | Always query dynamically by active `seasonId` from `SeasonContext`. |
| **9** | `ProductionDailyReportView.jsx` | Missing `permission.update` guards on RM Stock, Non-Conform, Consumables, and Comments edit modals. | Gate all edit buttons and modals with `usePermissions('daily_reports').canEdit`. |
| **10** | `DailyProductionReportController.php:504` | `feed_total = feed_A + feed_B + feed_Puree` excludes `feed_Crumble` even though `Crumble` IS included in `allgrade_sum` (`Rendement PF` numerator). | Clarify with operations whether Semi-Finished `Crumble` fed should be included in `feed_total` so numerator and denominator stay balanced. |

---

## 5. Gap Analysis: Current `FFIERP-main` vs Reference Frozen-Fruits Spec

Files audited in `FFIERP-main`:
- `src/app/(dashboard)/production/daily-reports/page.tsx`
- `src/app/(dashboard)/production/daily-reports/add/page.tsx`
- `src/app/(dashboard)/production/daily-reports/details/[date]/[location]/[shift]/client.tsx`
- `src/app/(dashboard)/production/daily-reports/[id]/edit/client.tsx`
- `src/lib/export-daily-production-report.ts`

### Critical Gaps & Bugs Found in `FFIERP-main`

| # | Severity | Current `FFIERP-main` Behavior | Gap / Bug vs Frozen-Fruits Spec |
|---|---|---|---|
| **G1** | **Critical (Architecture)** | Built on the **legacy Avocado / Caliber model** (`Calculated Reports` with `Final product / Out Of Program / Return / Decay / Pending`, `Manual Reports` CRUD, `Group By Caliber`). | **Completely missing the active "Rapport Journalier"** (`production_daily_reports`) workflow: no 6-section layout, no RM Received vs RM-in-Stock, no Per-Lot RM Fed vs Semi-Finished yield table, no Semi-Finished Fed vs Packed PF (`boxes × kg`, `Rendement PF %`), no Non-Conform vs Conform stock tables, no Consumables (6 fields), no `Production Manager`, no `Comments`, and no French `FFI RP ...xlsx` export. |
| **G2** | **Critical (Grouping)** | Groups calculated reports only by `(shiftDate, locationName, shift)`. | Missing the **`product`** dimension! Raspberry, Strawberry, Blueberry, etc. processed on the same line/shift are mixed together instead of generating separate `(shiftDate, shift, location, product)` reports. |
| **G3** | **High (Bug)** | `details/[date]/[location]/[shift]/client.tsx:126` queries previous shift's Reste pallets with `where('shift', '==', shift)` instead of `where('shift', '==', prevShift)` (even though `prevShift` is in the `useMemo` dependency array on line 129!). | Fetches the **wrong shift's** pending/Reste pallets on every calculation. |
| **G4** | **High (Bug)** | `export-daily-production-report.ts:27-34` defines Shift 1 as `8 <= hour <= 19` and Shift 2 as `21..23` or `0..7`. | Leaves **3 hours of dead gaps (`07:01–07:59` and `19:01–20:59`)** returning `shift = ''`, and does not match the plant's `07:30–19:30` / `19:31–07:29` rule! |
| **G5** | **High (Hardcoded Domain)** | `export-daily-production-report.ts:127, 216, 510, 517` hardcodes `'Avocado'` and avocado varieties (`Zutano`, `Bacon`, `Fuerte`, `Hass conv`, `Hass bio`, `Lamb Hass`) across a 16-column French packhouse sheet. | Incompatible with Frozen Fruits products (`Raspberry`, `Strawberry`, `Blueberry`, `Apricots`, etc.) and grades (`Grade A`, `Grade B`, `Crumble`, `Puree`). |
| **G6** | **High (Security & Data Scoping)** | `daily-reports/page.tsx` fetches ALL `production_daily_reports` & `production_output` documents across all seasons with **zero `season_id` filtering** and **zero `usePermissions` checks** (`Add`, `Edit`, `Delete` exposed to everyone). | Must filter every query by `selectedSeasonId` and enforce `canView`, `canAdd`, `canEdit`, `canDelete` via `usePermissions`. |

---

## 6. Target Implementation Blueprint for `FFIERP-main` (Next.js + Firestore)

### 6.1 Data & Route Structure
- **Firestore Collection**: `production_daily_reports` (deterministic composite ID `{seasonId}_{shiftDate}_S{shift}_{locationId}_{productId}` to guarantee idempotent auto-generation without duplicates).
- **Pages**:
  - `src/app/(dashboard)/production/daily-reports/page.tsx`:
    - Primary tab: **Daily Production Reports (`Rapport Journalier`)** with filters (`Start Date`, `End Date`, `Location`, `Shift`, `Product`), auto-syncing missing `(shiftDate, shift, locationId, productId)` docs for the active `selectedSeasonId` from `production_output`, displaying `Shift Date | Shift | Location | Product | Production Manager | Actions`, with inline `Production Manager` edit (gated by `canEdit`).
    - Optional secondary tab: **Dashboard Shift Breakdown** (7-tab drill-down matching `ProductionDashboardDailyReport.jsx`) if desired.
  - `src/app/(dashboard)/production/daily-reports/view/[id]/page.tsx` (or `[date]/[shift]/[location]/[product]`):
    - Renders all **6 sections** in clean structured cards matching `ProductionDailyReportView.jsx`:
      1. Header metadata bar (`Date`, `Shift`, `Location`, `Product`, `Production Manager` + `Export Excel` button).
      2. **Section 1 — Stock Management**: RM Received (Day + Location, Grade A/B/Total) & RM in Stock (live from `raw_materials_stocks` minus `production_feeds` unless overridden, with Edit + Reset-to-Live controls).
      3. **Section 2 — Production Management**: Per-Lot table (`Supplier (Note)`, `Lot Number`, `RM Grade A`, `RM Grade B`, `SF Grade A`, `SF Grade B`, `SF Puree`, `% SF Grade A`) + Totals, Global `%`, `Total Consumption`, `Total Semi Finished`, and `Rendement Semi Fini %`.
      4. **Section 3 — Finished Product Packaging (`Conditionnement PF`)**: Side-by-side Semi-Finished Fed (`Grade A`, `Grade B`, `Puree`, optional `Crumble`, `Total`) vs Finished Packed (`boxes`, `packing kg`, `boxes × kg`, `Total PF`) + `Rendement PF %`.
      5. **Section 4 — Non-Conform Finished Products**: Editable 4-grade card (`Grade A`, `Grade B`, `Crumble`, `Puree`).
      6. **Section 5 — Conform / Available Finished Stock**: Season cumulative available stock per grade (with optional toggle or clear label distinguishing *Season Available Stock* vs *Shift Net Conform = Packed − Non-Conform*).
      7. **Section 6 — Consumables & Comments**: 6 editable consumable fields (`Film Alimentaire / Cellophane`, `Scotch`, `PL 10 KG`, `PL 20 KG`, `Carton 10 KG`, `Carton 20 KG`) + editable `Comments` box.
- **Excel Exporter**:
  - Replace/add `src/lib/export-daily-rapport-journalier.ts` (using `exceljs`) producing the exact 11-column A4 single-page-wide French `FFI RP {shiftDate} {locationName} - Shift {shift} {productName}.xlsx` workbook with the fixed column H header (`Poids / Carton (KG)`).

### 6.2 Shared Shift Helper (Fix G4)
Standardize `getOperationalShift(date: Date)` across Raw Materials, Production Feed, Production Output, and Daily Reports:
```ts
export function getOperationalShift(dt: Date): { shiftDate: string; shift: 1 | 2 } {
  const mins = dt.getHours() * 60 + dt.getMinutes();
  const base = new Date(dt);
  if (mins >= 450 && mins <= 1170) {          // 07:30 – 19:30
    return { shiftDate: formatYMD(base), shift: 1 };
  }
  if (mins <= 449) {                          // 00:00 – 07:29 -> previous day Shift 2
    base.setDate(base.getDate() - 1);
  }
  return { shiftDate: formatYMD(base), shift: 2 }; // 19:31 – 07:29
}
```

### 6.3 Verification Checklist (Before Declaring Implementation Complete)
- [ ] Opening Daily Reports listing auto-discovers every `(shiftDate, shift, locationId, productId)` in `production_output` for the active `selectedSeasonId` without creating duplicate documents.
- [ ] Section 1 RM Received sums full-day `raw_material_palletisations` (`used = 1`) for `(shiftDate, locationId, productId)` without shift filter; RM in Stock excludes RM pallets already in `production_feeds` (`feed_type = 'raw'`), updates live until explicitly overridden, and supports editing Grade A, Grade B, and Total with accurate modal titles.
- [ ] Section 2 lists every distinct RM lot fed in that shift, sums item-level Semi-Finished `netWeight` (no header double-counting), and computes exact per-lot `% SF Grade A` and global `Rendement semi fini %` with divide-by-zero guards.
- [ ] Section 3 computes Semi-Finished fed (`feed_type = 'semifinish'`) vs Finished packed using `SUM(boxes) × packagingType.kg` grouped by `packagingType` per grade, and computes `Rendement PF %` with divide-by-zero guards.
- [ ] Section 4 saves Non-Conform `gradeA`, `gradeB`, `crumble`, `puree` (`>= 0`) and displays each grade independently (even when `gradeA === 0`).
- [ ] Section 5 displays Conform / Available Finished Stock without any hardcoded magic numbers (like `-6940`).
- [ ] Section 6 saves all 6 Consumables + Comments + Production Manager, all gated by `usePermissions('daily_reports').canEdit`.
- [ ] Excel export generates a clean A4 fit-to-width French `FFI RP ...xlsx` report matching all 6 sections with corrected column H label.
- [ ] All queries filter by active `selectedSeasonId` and use the unified `07:30–19:30` / `19:31–07:29` shift boundary.
