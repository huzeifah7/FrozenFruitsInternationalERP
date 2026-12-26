# Production Feed Module — Complete Business Logic, Conditions & Implementation Spec

> **Reference Repositories Analyzed**
> - Backend (Laravel): `frozen-fruits-backend` (`ProductionFeedController.php`, `RawMaterialPalletesationController.php`, `RawMaterialStockController.php`, `RawMaterialController.php`, `DailyProductionReportController.php`, `ProductionOutputController.php`, `ProductionInventoryController.php`, `ProductionsFeed.php`, `ProductionsFeedsTwoSeason.php`, `app/Exports/ProductionFeeds.php`, migrations, `routes/api.php`)
> - Frontend (React): `frozen-fruits-frontend` (`src/productionfeed/Index.jsx`, `ProductionFeedAdd.jsx`, `ProductionFeedEdit.jsx`, `ViewProductionFeed.jsx`, `ViewProductionFeedGropyBy.jsx`)
> - Target Codebase Mapped: `FFIERP-main` (Next.js App Router + Firestore: `src/app/(dashboard)/production/feeds/page.tsx`, `add/page.tsx`, `group/page.tsx`, `src/components/scanner-modal.tsx`)

---

## 1. Module Architecture & Data Entities

**Production Feed** tracks every physical pallet consumed by (fed into) a processing line. A feed record consumes **one of two upstream pallet sources**:
1. **Raw Material Pallet (`feed_type = 'raw'`)**: A palletized reception crate stack (`raw_material_palletisations`, barcode prefix `RM...`).
2. **Semi-Finished Output Pallet (`feed_type = 'semifinish'`)**: A pallet previously produced as Semi-Finished (`productions_outputs` where `total_output_type = 'Semi Finished'`, barcode prefix `PP...`) re-entering the processing line for further sorting, IQF freezing, or final packaging.

Recording a pallet in `productions_feeds` simultaneously:
- Locks that pallet against double-consumption (blocks duplicate scans).
- **Deducts** Raw Material pallets automatically from **RM Stock** (`raw_materials_stocks`) and available-pallet pickers.
- Feeds shift consumption totals into **Daily Production Reports** and **Production Inventory** to compute processing yield and losses.

```
raw_material_palletisations (RM...)       productions_outputs (PP... Semi Finished)
               │                                            │
               └─────────────────────┬──────────────────────┘
                                     ▼
                  Camera Scanner OR Manual Batch Add
                                     │
                                     ▼
                       productions_feeds (1 row / pallet)
              ┌──────────────────────┼──────────────────────┐
              ▼                      ▼                      ▼
     RM Stock Deduction     Group By Shift/Loc      Daily Production Report
  (excludes fed RM IDs      (RM Grade A/B vs        (Consumption vs Finished
   & blocks RM Stock scan)   SF Grade A/B/Puree)     Output Yield & Losses)
```

### 1.1 Database / Collection Schema Mapping

#### `productions_feeds` (Season 2 in Laravel: `productions_feeds_two_seasons`)
> **Schema Evolution Note**: The initial 2023 migration only had `palletization_id` and `date_time`, and the 2025 Season 2 migration named the discriminator column `type`. Active Laravel controllers read/write the columns below on `productions_feeds`.

| Laravel Column | Type | Meaning & Role | Recommended Firestore Field (`production_feeds`) |
|---|---|---|---|
| `id` | bigint | Primary key | Doc ID (`string`) |
| `palletesation` | string | Composite tag `"{id}-raw"` or `"{id}-semifinished"` | `palletizationTag` (optional) |
| `palletesation_id` | int/fk | Upstream PK: `raw_material_palletisations.id` (`raw`) or `productions_outputs.id` (`semifinish`) | `palletizationId` (RM) / `sourceProductionOutputId` (SF) |
| `feed_type` (`type` in S2) | string | Discriminator: `'raw'` or `'semifinish'` *(see Bug #2 below)* | `sourceType` (`'RAW_MATERIAL'` \| `'SEMI_FINISHED'` \| `'RETURN'`) & `feedType` (`'raw'` \| `'semifinish'`) |
| `product` | int/fk | Product ID (`products.id`) | `productId` + cached `productName` |
| `product_type` | string | Grade/sub-type: `'Grade A'`, `'Grade B'`, `'Grade A+'`, `'Puree'`, `'Crumble'` | `productType` |
| `quantity_processed` | double | Consumed pallet net weight (KG) | `netWeight` (`quantityProcessed`) |
| `location` | int/fk | Processing Line / Station ID (`location_tables.id`) | `locationId` + cached `locationName` |
| `date_time` | datetime | Exact feed scan/save timestamp (`YYYY-MM-DD HH:mm:ss`) | `dateTime` |
| `shift` | int | Operational shift: `1` (`07:30–19:30`) or `2` (`19:31–07:29`) | `shift` |
| `shift_date` | date | Operational shift date (`YYYY-MM-DD`); rolls back `-1 day` between `00:00` and `07:29` | `shiftDate` |
| `created_by` / `updated_by` | int/fk | Authenticated user ID + `created_at` / `updated_at` timestamps | `createdBy` / `updatedBy` / `createdAt` / `updatedAt` |
| *(Season routing)* | — | Table split in Laravel (`_two_seasons`) | `season_id` (active season ID) |

---

## 2. All Business Logic & Conditions (Zero-Omission Specification)

### 2.1 Multi-Season Partitioning
Every endpoint queries `settings_seasons` where `status = 1`:
- Computes `$season_id`, `$season_startDate = Carbon::parse($season->start)->startOfDay()`, `$season_endDate = Carbon::parse($season->end)->endOfDay()`.
- Routes listing, Excel export, grouping, CRUD, and remaining-pallet queries between:
  - `season_id == 1`: `ProductionsFeed`, `RawMaterialPalletisation`, `RawMaterial`, `ProductionsOutput`
  - `season_id == 2`: `ProductionsFeedsTwoSeason`, `RawMaterialPalletisationsTwoSeason`, `RawMaterialsTwoSeason`, `ProductionsOutputsTwoSeason`
- **Known Season Bugs in Reference Backend**:
  1. `scanBarcode($barcode)` (`ProductionFeedController.php:930`) ONLY executes inside `if ($season_id == 1)` — scanning in Season 2 returns nothing!
  2. `listingExcel()` (`:136-147`) omits the `Palletisation` barcode and `Raw Material / Production Out` columns in Season 2.
  3. `listingGroupBY()` (`:419-441`) in Season 2 omits `groupBy('shift')` and omits all 5 grade/source breakdown columns (`raw_grade_a`, `raw_grade_b`, `semifinish_grade_a`, `semifinish_grade_b`, `semifinish_puree`).
  4. `listingpalletesationRemainings()` (`RawMaterialPalletesationController.php:195-231`) in Season 2 filters only `Carbon::today()`, excludes `type != 1`, checks `pallet_type == 5` instead of `total_output_type == 'Semi Finished'`, and queries column `type` instead of `feed_type`.

### 2.2 Permissions (Access Control)
- Frontend module ID is **`454`** (`FindModuleById(454)`):
  - `permission.list === 1`: renders listing tabs (`Group By Shift Date and Location` & `Productions Feeds`) and `ViewProductionFeed`.
  - `permission.add === 1`: unlocks `ProductionFeedAdd`, and on `Index.jsx` gates the `+` Add button, `Scan Barcode` camera button, **and** Excel download button.
  - `permission.update === 1`: unlocks `ProductionFeedEdit` (note: row `Edit` action is commented out in `Index.jsx` & `ViewProductionFeedGropyBy.jsx`).
  - `permission.delete === 1`: shows `Delete` row action on listing.
- **Note on Location Lock**: Unlike Raw Materials and Production Output, reference `ProductionFeedAdd.jsx` defaults `location` to `user_location` (`useEffect` on mount) but does **not** filter `locationLoading` by `role_id == 0`. For `FFIERP-main`, restricting non-admin operators to their assigned `locationId` (with optional admin "Show All Sites" toggle) is recommended.

### 2.3 Operational Shift & `shift_date` Rule (Factory Day `07:30–07:29`)
Identical in BOTH `ProductionFeedController::scanBarcode()` (lines `1014-1047` & `1129-1162`) and `ProductionFeedAdd.jsx` (`getInitialShiftAndDate` & `customHandleDateShift`):
Given timestamp `YYYY-MM-DD HH:MM` (or `YYYY-MM-DDTHH:MM`), compute `totalMinutes = (hour * 60) + minute`:
1. **`07:30 – 19:30`** (`450 <= totalMinutes <= 1170`):
   - `shift = 1`
   - `shift_date = datePart` (same day)
2. **`19:31 – 23:59`** (`totalMinutes > 1170` / `>= 1171`):
   - `shift = 2`
   - `shift_date = datePart` (same day)
3. **`00:00 – 07:29`** (`totalMinutes <= 449`):
   - `shift = 2`
   - `shift_date = datePart - 1 day`

### 2.4 Flow 1 — Camera Barcode Scanner (`GET /production-feeds/scan-barcode/{barcode}`)
#### A. Frontend Scanner Engine (`Index.jsx:473-758`)
- Dynamically imports `html5-qrcode` (`Html5Qrcode` + `Html5QrcodeSupportedFormats`).
- Camera configuration:
  - Camera: `{ facingMode: "environment" }` (rear camera).
  - `fps: 15`, `qrbox: { width: 250, height: 150 }` (wide rectangular frame optimized for 1D pallet barcodes), `aspectRatio: 1.0`.
  - `formatsToSupport`: `EAN_13`, `EAN_8`, `CODE_39`, `CODE_93`, `CODE_128`, `UPC_A`, `UPC_E`, `ITF`, `QR_CODE`.
  - `experimentalFeatures: { useBarCodeDetectorIfSupported: true }` (uses native browser BarcodeDetector API when available).
- On decode: stops camera immediately, displays SweetAlert2 loading spinner (`Reading barcode: {barcode}`), calls `GET /production-feeds/scan-barcode/{barcode}`.
- On response (`code === 200`): shows SweetAlert2 icon `'success'` if `data.status === 1`, else `'error'` with backend message; if `status === 1`, refreshes both `fetchProductionFeeds()` and `fetchGroupedProductionFeeds()`.

#### B. Backend Barcode Routing & Conditions (`ProductionFeedController::scanBarcode`, lines `921-1192`)
Decision tree based strictly on prefix **`substr($barcode, 0, 2) === 'RM'`**:

1. **If barcode starts with `'RM'` (Raw Material Pallet)**:
   - Lookup `RawMaterialPalletisation::where('barcode', $barcode)`.
   - **Condition 1 (Exists)**: If empty -> return `status = 0`, message `'Pallet Not Existing'`.
   - **Condition 2 (Not Already Fed)**: Join `raw_material_palletisations` with `productions_feeds` on `palletesation_id = raw_material_palletisations.id` where `barcode == $barcode` AND `productions_feeds.feed_type == 'raw'`.
     - If found -> return `status = 0`, message `'Pallet Already Scanned '`.
   - **Insert `ProductionsFeed` record**:
     - `palletesation = "{pallet_id}-raw"`
     - `palletesation_id = $pallet_id`
     - `feed_type = 'raw'`
     - `product = $rm_barcode->product`
     - `product_type`: maps numeric grade `[1 => 'Grade A', 2 => 'Grade B', 3 => 'Grade A+']` (default `''`)
     - `quantity_processed = $rm_barcode->net_weight`
     - `location`: resolved via join `raw_materials` -> `raw_material_palletisations` (`raw_materials.location`)
     - `date_time = date('Y-m-d H:i:s')`
     - `shift` & `shift_date`: auto-calculated using `07:30–19:30` / `19:31–07:29` rule
     - `created_by = Auth::user()->id`
   - Return `status = 1`, message `' Barcode scanned successfully'`.

2. **Else (Barcode does NOT start with `'RM'` -> Semi-Finished Output Pallet `PP...`)**:
   - Lookup `ProductionsOutput::where('total_output_type', 'Semi Finished')->where('barcode_number', $barcode)`.
   - **Condition 1 (Exists & Is Semi-Finished)**: If empty (not found OR is a `Finished` pallet!) -> return `status = 0`, message `'Pallet Not Existing '`.
   - **Condition 2 (Not Already Fed)**: Join `productions_outputs` with `productions_feeds` on `palletesation_id = productions_outputs.id` where `barcode_number == $barcode` AND `productions_feeds.feed_type == 'semifinish'`.
     - If found -> return `status = 0`, message `'Pallet Already Scanned '`.
   - **Insert `ProductionsFeed` record**:
     - `palletesation = "{pallet_id}-semifinished"`
     - `palletesation_id = $pallet_id`
     - `feed_type = 'semifinish'`
     - `quantity_processed = $rm_barcode->total_net_weight`
     - `product_type`: parses `explode(" - ", $rm_barcode->prodcut_name)[1]` (e.g., `"Raspberry - Grade A"` -> `"Grade A"`)
     - `location = $rm_barcode->location`
     - `product = ProductionsOutputsItem::where('productions_output_id', $rm_barcode->id)->first()->product`
     - `date_time = date('Y-m-d H:i:s')`
     - `shift` & `shift_date`: auto-calculated using `07:30–19:30` / `19:31–07:29` rule
     - `created_by = Auth::user()->id`
   - Return `status = 1`, message `' Barcode scanned successfully; Pallet added'`.

> **Legacy Secondary Scan Route**: `POST /raw-materials/save-barcode-production-feed` (`RawMaterialController::saveBarcodeProductionFeed`) is an older RM-only endpoint requiring `barcode` + `date_time`, checking `ProductionsFeed::where('palletesation', $existPalletisation)` and returning `422` if duplicate. Superseded by `GET /production-feeds/scan-barcode/{barcode}`.

### 2.5 Flow 2 — Manual Batch Add (`ProductionFeedAdd.jsx` + `POST /production-feeds/add`)
1. **Cascading Available Pallets Picker (`POST /raw-materials-palletesation/listing-remaining-palletesation`)**:
   - Triggered whenever `product` changes OR `location` changes while a `product` is already selected.
   - Sends `{ product, location }` to `RawMaterialPalletesationController::listingpalletesationRemainings()`.
   - **Available Raw Material Pallets (Season 1)**:
     - Excludes `ProductionsFeed::where('feed_type', 'raw')->whereBetween('created_at', [$season_startDate, $season_endDate])->pluck('palletesation_id')`.
     - Queries `raw_material_palletisations` joined with `raw_materials`, filtered by:
       - `raw_material_palletisations.created_at >= '2026-03-26'` (cutoff date in Season 1)
       - `raw_materials.location == $request['location']` (if provided)
       - `raw_materials.product_name == $product->name` (if provided)
     - Formats option value `"{id}-raw"` and label `"{barcode} ({lot_number})"`.
   - **Available Semi-Finished Output Pallets (Season 1)**:
     - Queries `ProductionsOutput::where('total_output_type', 'Semi Finished')`, filtered by:
       - `created_at >= '2026-03-26'`
       - `location == $request['location']` (if provided)
       - `prodcut_name LIKE "{$product->name}%"` (if provided)
     - Formats option value `"{id}-semifinished"` and label `"{barcode_number} (Semi Sinished)"` *(source typo)*.
   - Combined list is sorted newest-first (`created_at DESC`) and rendered in a multi-select checkbox dropdown (`isMulti={true}`, `closeMenuOnSelect={false}`).
2. **Backend Validation & Multi-Row Creation (`ProductionFeedController::add`, lines `641-731`)**:
   - Required fields (`422` if missing): `shift_date`, `shift`, `product`, `location`, `palletesation` (`required|array|min:1`), `palletesation.*`.
   - Loops through every selected composite ID `"{id}-{type}"` in `$request['palletesation']`:
     - Splits by `"-"`: `palletesation_id = parts[0]`, `feed_type = parts[1]`.
     - If `parts[1] == 'raw'`: looks up `RawMaterialPalletisation` by `id` -> sets `product_type` via `[1 => 'Grade A', 2 => 'Grade B', 3 => 'Grade A+']` and `quantity_processed = net_weight`.
     - If `parts[1] == 'semifinished'`: looks up `ProductionsOutput` by `id` -> sets `product_type = explode(" - ", prodcut_name)[1]` and `quantity_processed = total_net_weight`.
     - Sets `date_time = date('Y-m-d H:i:s')` and `created_by = Auth::user()->id`.
     - Saves 1 `ProductionsFeed` row per pallet.

> **3 Critical Bugs Discovered in Reference Manual Flow (DO NOT Replicate in `FFIERP-main`)**:
> 1. **String Mismatch (`'semifinished'` vs `'semifinish'`)**: `listingpalletesationRemainings()` emits `"{id}-semifinished"` and `add()` stores `feed_type = 'semifinished'`, whereas `scanBarcode()`, `listingGroupBY()`, `listingGroupByAll()`, `listingExcel()`, `Index.jsx`, `ViewProductionFeedGropyBy.jsx`, and `DailyProductionReportController` ALL check **`feed_type == 'semifinish'`**! Manually added Semi-Finished pallets therefore become invisible to Group-By sums, Excel columns, and Daily Reports. **Fix**: Standardize on ONE value everywhere (e.g., `'SEMI_FINISHED'` / `'semifinish'`).
> 2. **Wrong Exclusion Filter in `listingpalletesationRemainings()` (`:157`)**: Semi-Finished exclusion checks `ProductionsFeed::where('feed_type', 'return')` instead of `'semifinish'`, so already-fed Semi-Finished pallets remain selectable in the manual dropdown! **Fix**: Always exclude by the exact same `feed_type` used when saving.
> 3. **No Server Duplicate Check in `add()`**: Unlike `scanBarcode()`, `add()` never checks whether `palletesation_id` was already fed, risking duplicate consumption if two operators submit concurrently. **Fix**: Always enforce duplicate-consumption check on manual batch save as well.

### 2.6 Edit & Delete Rules
- **Edit (`POST /production-feeds/update`, lines `818-885`)**:
  - Required fields: `shift_date`, `shift`, `product`, `product_type`, `location`, `quantity_processed`.
  - Updates those 6 fields + `updated_by = Auth::user()->id`. Does not modify `palletesation`, `palletesation_id`, or `feed_type`.
  - *Reference Bug in `ProductionFeedEdit.jsx:168-172`*: Dropdown options are `['A', 'B', 'Puree']`, which do NOT match `'Grade A'` / `'Grade B'` / `'Grade A+'` saved by `add()` and `scanBarcode()`.
- **Delete (`GET /production-feeds/delete/{id}`, lines `887-919`)**:
  - Deletes the row from `productions_feeds` (`_two_seasons` in Season 2).
  - Because availability in RM Stock and remaining-pallet pickers is derived dynamically from `whereNotIn('palletesation_id', ProductionsFeed::pluck('palletesation_id'))`, deleting a feed **immediately restores** that pallet back into RM Stock and makes it scannable/selectable again.

---

## 3. Listing Views, Grouping Breakdowns & Excel Export

### 3.1 Main Listing (`Index.jsx`) — 2 Tabs
1. **Tab 1 (Default Active) — Group By Shift Date and Location (`POST /production-feeds/listing-groupby`)**:
   - Groups Season 1 feeds by `(location, shift_date, shift)` ordered `shift_date DESC`.
   - Columns & Exact SQL Aggregations:
     | Column | Formula |
     |---|---|
     | `Shift Date` | `shift_date` (clickable link -> `/production-feeds-groupby/{shift_date}_{location}_{shift}`) |
     | `Location` | `location_tables.title` (clickable link) |
     | `Shift` | `shift` (clickable link) |
     | `Total Consumption` | `SUM(quantity_processed)` formatted `0.00 (KG)` |
     | `RM grade A` | `SUM(CASE WHEN feed_type='raw' AND product_type='Grade A' THEN quantity_processed ELSE 0 END)` |
     | `RM grade B` | `SUM(CASE WHEN feed_type='raw' AND product_type='Grade B' THEN quantity_processed ELSE 0 END)` |
     | `SF grade A` | `SUM(CASE WHEN feed_type='semifinish' AND product_type='Grade A' THEN quantity_processed ELSE 0 END)` |
     | `SF grade B` | `SUM(CASE WHEN feed_type='semifinish' AND product_type='Grade B' THEN quantity_processed ELSE 0 END)` |
     | `SF grade Purée` | `SUM(CASE WHEN feed_type='semifinish' AND product_type='Puree' THEN quantity_processed ELSE 0 END)` |
2. **Tab 2 — Productions Feeds (`POST /production-feeds/listing`)**:
   - Flat list ordered `id DESC` within active season `created_at` range.
   - Columns: `Location`, `Product`, `Product Type`, `Net Weight` (prefers live `palletesation_raw_material.net_weight` for `raw` or `palletesation_production.total_net_weight` for `semifinish`, fallback `quantity_processed`), `Palletesation` (barcode), `Raw Material / Production Out` (RM `lot_number` or `"Semi Finished"`), `Shift Date`, `Shift`, `Created By`, `Created At`.
   - Row action: `Delete` (`permission.delete === 1`).

### 3.2 Group Detail Drill-Down (`ViewProductionFeedGropyBy.jsx` + `GET /production-feeds/listing-groupby-all/{date}_{location}_{shift}`)
- Displays header summary table: `Shift Date`, `Shift`, `Location`, plus two side-by-side breakdown cards summing `total_weight` across `['Grade A', 'Grade B', 'Puree']`:
  - **Raw Material Fed** (`header.raw_count`)
  - **Semi Finished Fed** (`header.production_count`)
- Below header, displays 2 tabs with per-row `Delete`:
  - **Tab 1 — Raw Materials** (`productions_raw`): `Location`, `Product`, `Product Type`, `Net Weight`, `Palletisation` (`barcode`), `Raw Material Lot Number` (`lot_number`), `Shift Date`, `Shift`, `Created By`, `Created At`.
  - **Tab 2 — Semi Finished** (`productions_production`): `Location`, `Product`, `Product Type`, `Net Weight`, `Barcode Number` (`barcode_number`), `Shift Date`, `Shift`, `Created By`, `Created At`.
- *Reference Bugs to Avoid*:
  - `listingGroupByAll()` line `469` builds its header check by inner-joining `raw_material_palletisations.id = productions_feeds.palletesation`, which returns `404` if a shift fed ONLY Semi-Finished pallets!
  - `ViewProductionFeedGropyBy.jsx:214` reloads `setData(response.data.data.productions_all)` after deleting a row instead of updating `productions_raw`, `productions_production`, and `header`.

### 3.3 Branded Excel Export (`GET /production-feeds/list-excel` -> `app/Exports/ProductionFeeds.php`)
- Downloads `PRODUCTION FEEDS.xlsx` (A4 Landscape, fit-to-width 1, company logo at `A1`, blue title `PRODUCTION FEEDS` merged `C2:H2`, `#0070C0` header at Row 3, `#cce7fb` zebra rows).
- **8 Columns**: `Product`, `Location`, `Date` (`shift_date`), `Shift`, `Product Type`, `Quantity Processed`, `Palletisation` (`barcode` or `barcode_number`), `Raw Material / Production Out` (`lot_number` for `raw`, `"Semi Finished"` for `semifinish`).

---

## 4. Cross-Module Downstream Integrations

| Downstream Module | Exact Hook / Query Behavior |
|---|---|
| **1. RM Stock (`RawMaterialStockController.php`)** | Every RM Stock listing, group-by, and Excel export runs `$exist = ProductionsFeed::where('feed_type', 'raw')->pluck('palletesation_id')` and filters **`whereNotIn('palletesation_id', $exist)`**. Additionally, `RawMaterialStockController::scanBarcode()` (`:1322-1326`) checks `productions_feeds` first and rejects scanning an already-fed RM pallet into RM Stock with `'Pallet Already Scanned '`. |
| **2. Remaining RM Stock Picker (`listingpalletesationRemainingsStocks`)** | Excludes any RM pallet already present in `raw_materials_stocks` OR `productions_feeds` (`feed_type = 'raw'`). |
| **3. Daily Production Report (`DailyProductionReportController.php`)** | Queries `ProductionsFeed` separately for `feed_type = 'raw'` (joined with `raw_material_palletisations` for `SUM(net_weight)`) and `feed_type = 'semifinish'` (joined with `productions_outputs` for `SUM(total_net_weight)`), grouped by `(shift_date, shift, location, product, product_type)`. Also excludes fed RM pallets when calculating remaining unconsumed RM balance. |
| **4. Production Dashboard & Daily Summary (`ProductionOutputController::dailyReports`, `calculateDailyReports`)** | Sums `ProductionsFeed::sum('quantity_processed')` by `(product, location, shift_date, shift)` to report total consumption alongside RM reception (`bl_net_weight`) and Production Output (`Finished` + `Semi Finished`). |
| **5. Production Inventory (`ProductionInventoryController.php`)** | Aggregates `ProductionsFeed` joined with `raw_material_palletisations` over weekly/daily date windows. |

---

## 5. Gap Analysis vs. Existing `FFIERP-main` & Implementation Blueprint

Comparing `FFIERP-main`'s existing files (`src/app/(dashboard)/production/feeds/page.tsx`, `add/page.tsx`, `group/page.tsx`, and `src/components/scanner-modal.tsx`) against the reference system reveals **10 concrete gaps/bugs** to fix cleanly:

| # | Area | Current `FFIERP-main` Behavior | Reference Repo Behavior | Target Blueprint for `FFIERP-main` |
|---|---|---|---|---|
| **1** | **Semi-Finished Pallet Support & Finished-Pallet Guard** | `add/page.tsx:184` only pulls `production_output` where `pType === 'return'`. `page.tsx:167` (`handleScan`) accepts **any** `production_output` doc matching `barcode` — even **`Final product` / `Finished`** export pallets! | Accepts ONLY `Raw Material` (`RM...`) OR `Production Output` where **`total_output_type == 'Semi Finished'`**. Strictly rejects `Finished` pallets (`Pallet Not Existing`). | Filter both manual picker (`add/page.tsx`) and scanner (`page.tsx`) to allow `RAW_MATERIAL` + `Semi Finished` (and `Return` if retained), while explicitly rejecting `Finished` / `Final product` barcodes with clear error message. |
| **2** | **Broken Tab Filtering (`page.tsx:103-126`)** | `rawFeeds` checks `sType === 'RAW_MATERIAL' \|\| sType === 'RETURN'`, while `returnFeeds` checks `type.includes('return')` (ignoring `sourceType === 'RETURN'`). So Return/Semi-Finished feeds show up under **Raw Materials Feeds** instead of the second tab! | Cleanly partitions by `feed_type === 'raw'` vs `feed_type === 'semifinish'`. | Fix tab predicates to use canonical `sourceType === 'RAW_MATERIAL'` vs `sourceType === 'SEMI_FINISHED' \|\| sourceType === 'RETURN'` consistently in `page.tsx` and `group/page.tsx`. |
| **3** | **Shift & `shiftDate` Auto-Calculation (`07:30–19:30`)** | `add/page.tsx:90-91` hardcodes default `shift: '1'`, uses UTC `toISOString().slice(0, 16)`, and saves `date: values.dateTime.split('T')[0]` with NO `-1 day` midnight rollback. `handleScan()` (`page.tsx:184-186`) uses UTC `new Date().toISOString()` and `profile.shift \|\| '1'`. | Both `scanBarcode()` and `ProductionFeedAdd.jsx` calculate local `shift` (`1`: `07:30–19:30`, `2`: `19:31–07:29`) and roll `shift_date` back `-1 day` between `00:00` and `07:29`. | Create shared `getOperationalShiftAndDate(dateTime)` utility and apply it to local timestamp in both `add/page.tsx` (on load + `dateTime` change) and `handleScan()`. Store both `shift` and `shiftDate`. |
| **4** | **Season Isolation & Missing `season_id` on Scans** | `page.tsx:79` loads ALL `production_feeds` across all seasons. `handleScan()` (`:182`) does NOT write `season_id` at all! (Only `add/page.tsx:435` writes `season_id`). | Every listing, grouping, and Excel query scopes strictly to active season (`status = 1`). | Write `season_id` in `handleScan()` AND filter `feeds` in `page.tsx` and `group/page.tsx` by active `season_id`. |
| **5** | **Missing `product`, `productType` & Grade Breakdown Columns** | Neither `add/page.tsx` nor `handleScan()` saves `productId`, `productName`, or `productType` (`Grade A`, `Grade B`, `Puree`). Consequently `GroupedFeedsView` only shows `Number Of Pallets` and `Total Consumption (KG)` — missing the 5 breakdown columns and product/location filtering! | Stores `product` + `product_type` (`Grade A`, `Grade B`, `Grade A+`, `Puree`, `Crumble`), filters available pallets by `location` & `product`, and shows `RM Grade A`, `RM Grade B`, `SF Grade A`, `SF Grade B`, `SF Grade Purée` in Group By and Group Details! | Persist `productId`, `productName`, and `productType` on every feed (derived from RM pallet grade or Semi-Finished output item), filter `add/page.tsx` picker by selected `locationId` (and optional `productId`), and add the 5 RM/SF grade breakdown columns & header cards to `page.tsx` and `group/page.tsx`. |
| **6** | **Scanner `netWeight` Bug for Output Pallets (`page.tsx:189`)** | `handleScan()` reads `pData.netWeight \|\| pData.net_weight \|\| 0`, which evaluates to **`0` KG** for `production_output` docs whose weights live in `pData.items[].netWeight`! | Reads `total_net_weight` for `ProductionsOutput` and `net_weight` for `RawMaterialPalletisation`. | When scanning a `production_output` pallet, compute `Number(pData.totalNetWeight \|\| pData.items?.reduce((s, i) => s + (Number(i.netWeight) \|\| 0), 0) \|\| 0)`. |
| **7** | **Scanner Camera Config for 1D Warehouse Barcodes** | `scanner-modal.tsx:60-63` uses `fps: 10`, square `qrbox: { width: 250, height: 250 }`, no `formatsToSupport`, and no native `BarcodeDetector`. | `fps: 15`, rectangular `qrbox: { width: 250, height: 150 }`, explicit 1D+QR `formatsToSupport` (`CODE_128`, `CODE_39`, `EAN_13`, etc.), and `useBarCodeDetectorIfSupported: true`. | Upgrade `ScannerModal` config to rectangular `250x150` @ `15 fps` with `CODE_128` + `useBarCodeDetectorIfSupported: true` for instant barcode capture. |
| **8** | **Broken `showAllForAdmin` Toggle (`page.tsx:72, 91`)** | Button toggles `showAllForAdmin` state, but `feeds` `useMemo` ignores it (`if (userRole !== 'admin' && userLocId)`). | — | Wire `showAllForAdmin` so admins with a `locationId` default to their site and can toggle to view all sites. |
| **9** | **Missing Excel Export & `canDelete` Permission Guard** | No Excel export button on `page.tsx`; `Delete Feed` action renders even if `canDelete` is false; `group/page.tsx` has no row delete action. | Branded 8-column `PRODUCTION FEEDS.xlsx` export; `Delete` gated strictly by `permission.delete === 1`. | Add ExcelJS 8-column export matching `ProductionFeeds.php`, and gate Delete actions with `canDelete` from `usePermissions('production.feeds')`. |
| **10** | **Duplicate Scan Safety on Batch Save** | `add/page.tsx` filters client-side via `usedIds` from `onSnapshot`, which is fast and reactive, but `onSubmit` writes directly via `writeBatch` without checking if a pallet was scanned in the last second by another device. | `scanBarcode` enforces duplicate check on backend; `add()` lacks it. | Re-verify `production_feeds` before committing batch (or use deterministic doc IDs like `${seasonId}_${sourceType}_${palletId}` inside a transaction so duplicate feeding of the same pallet is mathematically impossible!). |

---

## 6. Verification Checklist (When Ready to Implement in Code)
1. **RM Barcode Scan (`RM...`)**: Scan valid RM pallet -> creates feed with `sourceType: 'RAW_MATERIAL'`, `productType` (`Grade A` / `Grade B`), `netWeight`, `locationId`, `season_id`, and factory `shift` / `shiftDate`. Re-scanning immediately returns duplicate error.
2. **Semi-Finished vs Finished Scan (`PP...`)**: Scan `Semi Finished` pallet -> succeeds with exact `totalNetWeight` (non-zero!). Scan `Finished` pallet -> rejected!
3. **Midnight Shift Rollback**: Scan/add at `01:30` -> records `shift = '2'` and `shiftDate = yesterday`. Scan/add at `07:30` -> records `shift = '1'` and `shiftDate = today`.
4. **RM Stock Live Deduction & Restore**: Feed an RM pallet -> verify it disappears from RM Stock & remaining picker -> delete the feed -> verify it immediately reappears in RM Stock & picker.
5. **Group Breakdowns & Excel**: Verify `Group By Shift Date & Location` and `Group Details` accurately split `RM Grade A`, `RM Grade B`, `SF Grade A`, `SF Grade B`, and `SF Grade Purée`, and `PRODUCTION FEEDS.xlsx` exports all 8 columns cleanly.
