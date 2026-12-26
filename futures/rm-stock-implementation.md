# RM Stock (Raw Material Stock) Module — Complete Business Logic, Conditions & Implementation Spec

> **Reference Repositories Analyzed**
> - Backend (Laravel): `frozen-fruits-backend` (`RawMaterialStockController.php`, `RawMaterialPalletesationController.php`, `DailyProductionReportController.php`, `RawMaterialsStock.php`, `RawMaterialsStocksTwoSeason.php`, `app/Exports/RawmaterialStockExcel.php`, `routes/api.php`)
> - Frontend (React): `frozen-fruits-frontend` (`src/rmstock/Index.jsx`, `src/rmstock/RmstockAdd.jsx`, `src/rmstock/ViewRmstock.jsx`, `src/rmstock/ViewRmstockGropyBy.jsx`, `src/appcontainer.jsx`)
> - Target Codebase Mapped: `FFIERP-main` (Next.js App Router + Firestore: `src/components/layout/app-sidebar.tsx`, `src/lib/permissions.ts`, `src/app/(dashboard)/production/`)

---

## 1. Module Architecture & Data Lifecycle

**RM Stock (Raw Material Stock)** tracks physical **Raw Material pallets (`RM...` from `raw_material_palletisations`) currently held in cold-room / station storage** before they are fed into a processing line.

It sits directly between **Raw Materials Reception** and **Production Feed**, and feeds Section 1 of the **Daily Production Report**:

```
Raw Materials Reception (raw_materials + raw_material_palletisations, barcode RM...)
                                        │
                  ┌─────────────────────┴──────────────────────┐
                  ▼                                            ▼
    Manual Scan / Batch Add                         Auto-Stock Era (shift_date >= 2026-04-30)
   (raw_materials_stocks table)                     (Unconsumed RM palletisations directly)
                  │                                            │
                  └─────────────────────┬──────────────────────┘
                                        ▼
                       RM Stock Views (Filtered dynamically:
                    EXCLUDES any pallet in productions_feeds)
                          │                         │
                          ▼                         ▼
           Production Feed Consumption       Daily Production Report
         (productions_feeds, feed_type='raw'  (Section 1: Matière première
          auto-deducts pallet from RM Stock)   en stock — Grade A / B / Total)
```

### Key Architectural Principle: Non-Destructive Automatic Deduction
When an operator scans or adds a Raw Material pallet into **Production Feed** (`productions_feeds` with `feed_type = 'raw'`):
- The row in `raw_materials_stocks` is **NOT deleted**.
- Instead, **every RM Stock query** (`listing`, `listingExcel`, `listingGroupBY`, `listingGroupByAll`, `DailyProductionReportController::dailyReportsDetails`) dynamically runs:
  ```sql
  WHERE palletesation_id NOT IN (
    SELECT palletesation_id FROM productions_feeds WHERE feed_type = 'raw'
  )
  ```
- As a result, consuming a pallet in Production Feed **instantly deducts it from RM Stock** across all tables, station summaries, Excel exports, and Daily Reports, while preserving full historical auditability.

---

## 2. Database / Collection Schema Mapping

### `raw_materials_stocks` (Season 2 in Laravel: `raw_materials_stocks_two_seasons`)

| Laravel Column | Type | Meaning & Role | Recommended Firestore Field (`raw_materials_stocks`) |
|---|---|---|---|
| `id` | bigint | Primary key | Doc ID (`string`) |
| `palletesation_id` | int/fk | Upstream PK: `raw_material_palletisations.id` | `palletizationId` (`string`) + cached `barcode`, `lotNumber`, `rawMaterialId` |
| `feed_type` | string | Always `'raw'` for RM Stock records | `feedType` (`'raw'`) |
| `product` | int/fk | Product ID (`products.id`) | `productId` (`string`) + cached `productName` |
| `product_type` | string | Grade label: `'Grade A'`, `'Grade B'`, `'Grade A+'` | `productType` (`'Grade A' \| 'Grade B' \| 'Grade A+'`) |
| `quantity_processed` | double | Pallet net weight (KG) copied from `raw_material_palletisations.net_weight` | `netWeight` (`number`) |
| `location` | int/fk | Processing Station / Line ID (`location_tables.id`) | `locationId` (`string`) + cached `locationName` |
| `date_time` | datetime | Exact scan/save timestamp (`YYYY-MM-DD HH:mm:ss`) | `dateTime` (`string`) |
| `shift` | int | Operational shift: `1` (`07:30–19:30`) or `2` (`19:31–07:29`) | `shift` (`1 \| 2`) |
| `shift_date` | date | Operational shift date (`YYYY-MM-DD`); rolls back `-1 day` between `00:00` and `07:29` | `shiftDate` (`string`) |
| `created_by` / `updated_by` | int/fk | Authenticated user ID | `createdBy` / `updatedBy` |
| `created_at` / `updated_at` | timestamp | Record audit timestamps | `createdAt` / `updatedAt` |
| *(Season routing)* | — | Table split in Laravel (`_two_seasons`) | `season_id` (`string`, active season ID) |

---

## 3. All Business Logic & Conditions (Zero-Omission Specification)

### 3.1 Permissions & Routes (Module ID `462`)
- Frontend checks `FindModuleById(462)` across `Index.jsx`, `RmstockAdd.jsx`, and `ViewRmstockGropyBy.jsx`:
  - `list === 1`: Required to render the 5 tabs and tables in `Index.jsx`.
  - `add === 1`: Required to open `RmstockAdd.jsx` AND controls visibility of **all three top-right toolbar buttons** in `Index.jsx`:
    1. `+` (`/rm-stock-add`)
    2. `Scan Barcode` (Camera scanner toggle)
    3. `Download Excel` (`/rm-stock/list-excel`)
  - `delete === 1`: Controls the `Delete` row action in the `Stocks` flat tab (`Index.jsx:954`).
  - *(Reference quirk)*: `ViewRmstockGropyBy.jsx` renders the `Delete` action **without** checking `permission.delete === 1` and fails on `'auto'` rows!
- Registered React Routes (`src/appcontainer.jsx:471-474`):
  - `/rm-stock` → `Rmstock` (`Index.jsx`)
  - `/rm-stock-add` → `RmstockAdd` (`RmstockAdd.jsx`)
  - `/rm-stock-view/:id` → `ViewRmstock` *(broken copy-paste of Production Feed View — see Bug #7)*
  - `/rm-stock-groupby/:id` → `ViewRmstockGropyBy` (`ViewRmstockGropyBy.jsx`)
- Every API route (except `ANY /rm-stock/list-excel`) validates the `Apitoken` header against `api_tokens`.

---

### 3.2 Shift & `shift_date` Calculation Rule (`07:30` to `07:29`)
Identical in both `RawMaterialStockController::scanBarcode()` and `RmstockAdd.jsx`:

Given timestamp `HH:MM` → `totalMinutes = hour * 60 + minute`:
- **`07:30 – 19:30` (`450 <= totalMinutes <= 1170`)**: `shift = 1`, `shift_date = date` (same day).
- **`19:31 – 23:59` (`totalMinutes >= 1171`)**: `shift = 2`, `shift_date = date` (same day).
- **`00:00 – 07:29` (`totalMinutes <= 449`)**: `shift = 2`, **`shift_date = date - 1 day`** (rolls back to previous operational day).

---

### 3.3 Entry Method 1 — Camera Barcode Scanner (`GET /rm-stock/scan-barcode/{barcode}`)

#### Frontend Scanner (`Index.jsx:428-716`)
- Uses `html5-qrcode` with rear camera (`{ facingMode: "environment" }`), `fps: 15`, `qrbox: { width: 250, height: 150 }`, `aspectRatio: 1.0`, `useBarCodeDetectorIfSupported: true`, supporting `EAN_13`, `EAN_8`, `CODE_39`, `CODE_93`, `CODE_128`, `UPC_A`, `UPC_E`, `ITF`, and `QR_CODE`.
- On decode: stops scanner immediately, shows SweetAlert2 loading modal (`Reading barcode: {barcode}`), calls `GET /rm-stock/scan-barcode/${barcode}`.
- If `response.data.code === 200`: shows SweetAlert2 (`success` if `data.status === 1`, `error` if `0`), and on `status === 1` immediately refreshes both `fetchProductionFeeds()` (`/rm-stock/listing`) and `fetchGroupedProductionFeeds()` (`/rm-stock/listing-groupby`).

#### Backend Validation Chain (`RawMaterialStockController::scanBarcode`, Season 1 only!)
1. **Strict Prefix Guard**: Checks `substr($barcode, 0, 2) === 'RM'`.
   - Semi-Finished pallets (`PP...`) and any non-`RM` barcode are **rejected** (returns `status = 0`, empty message `''`).
2. **Existence Guard**: Looks up `RawMaterialPalletisation::where('barcode', $barcode)`.
   - Not found → `status = 0`, message `'Pallet Not Existing'`.
3. **Already-Consumed Guard**: Joins `raw_material_palletisations` with `productions_feeds` (`feed_type = 'raw'`).
   - Found → `status = 0`, message `'Pallet Already Scanned '`. *(Cannot put an already-consumed pallet back into RM Stock!)*
4. **Already-In-Stock Guard**: Joins `raw_material_palletisations` with `raw_materials_stocks` (`feed_type = 'raw'`).
   - Found → `status = 0`, message `'Pallet Already Scanned '`. *(Blocks duplicate scans!)*
5. **Auto-Population & Persistence**:
   - `palletesation_id` = `rm_barcode->id`
   - `product` = `rm_barcode->product`
   - `product_type` = `[1 => 'Grade A', 2 => 'Grade B'][$rm_barcode->type] ?? ''` *(Note: `3 => 'Grade A+'` is missing here even though `add()` maps it!)*
   - `quantity_processed` = `rm_barcode->net_weight`
   - `location` = parent `raw_materials.location` (via join on `raw_material_palletisations.raw_material_id = raw_materials.id`)
   - `feed_type` = `'raw'`
   - `date_time` = server `date('Y-m-d H:i:s')`
   - `shift` & `shift_date` = derived from `date_time` via the `07:30–19:30` / `19:31–07:29` rule
   - `created_by` = `Auth::user()->id ?? 0`
   - Returns `code = 200`, `data.status = 1`, message `' Barcode scanned successfully'`.

---

### 3.4 Entry Method 2 — Manual Batch Add (`POST /rm-stock/add` + Remaining Pallets Picker)

#### Step A: Remaining Pallets Picker (`POST /raw-materials-stocks/listing-remaining-palletesation`)
Handler: `RawMaterialPalletesationController::listingpalletesationRemainingsStocks(Request $request)`

Triggered in `RmstockAdd.jsx` whenever the user changes **Product** (or changes **Location** while a Product is already selected):
- **Season 1 Rules**:
  1. Collects `$existPallets` = all `palletesation_id` already in `raw_materials_stocks` (`feed_type = 'raw'`, within active season `created_at` range).
  2. Queries `raw_material_palletisations` joined with `raw_materials` where:
     - `raw_material_palletisations.id NOT IN ($existPallets)`
     - **Hardcoded Date Cutoff**: `raw_material_palletisations.created_at >= '2026-03-26'`
     - Optional `location` filter (`raw_materials.location == $request['location']`)
     - Optional `product` filter (resolves `Product::where('id', $request['product'])->first()->name`, matches `raw_materials.product_name`)
  3. Loops over results and **excludes any pallet already present in `productions_feeds`** (`feed_type = 'raw'`).
  4. Sorts remaining pallets descending by `created_at` (`usort`).
  5. Frontend renders a checkbox multi-select (`react-select` `isMulti={true}`) with labels `"{barcode} ({lot_number})"`.
- **Season 2 Warning**: Lines `306–340` in `RawMaterialPalletesationController` are stale copy-pasted Production Feed logic (filters `type != 1`, `Carbon::today()`, and appends `pallet_type = 5` return outputs).

#### Step B: Batch Save (`POST /rm-stock/add`)
Handler: `RawMaterialStockController::add(Request $request)`

- **Required validation**: `shift_date`, `shift`, `product`, `location`.
- Loops over each `$palletesation` ID in `$request['palletesation']` array:
  - Creates a `RawMaterialsStock` (Season 1) or `RawMaterialsStocksTwoSeason` (Season 2) row.
  - Copies `shift_date`, `shift`, `location`, `product`, `palletesation_id`, sets `feed_type = 'raw'`.
  - Queries `RawMaterialPalletisation::where('id', $palletesation)->first()` for `type` and `net_weight`:
    - Maps grade: `[1 => 'Grade A', 2 => 'Grade B', 3 => 'Grade A+']`.
    - Sets `quantity_processed = net_weight`.
  - Sets `date_time = date('Y-m-d H:i:s')` *(overwrites the client `date_time` set 15 lines earlier!)* and `created_by = Auth::user()->id`.
- **Important**: Unlike `scanBarcode()`, `add()` has **NO server-side duplicate check** against `raw_materials_stocks` or `productions_feeds` — it relies solely on the picker having filtered them out!

---

### 3.5 The Dual-Mode Stock Architecture (`2026-04-30` Cutoff) — Critical Business Rule!

In `RawMaterialStockController::listingGroupBY()` (lines 350–728) and `listingGroupByAll()` (lines 885–1036), the reference system implements a **two-era hybrid stock model**:

1. **Manual-Scan Stock Rows (`raw_materials_stocks`)**:
   - Explicitly scanned/added pallets, grouped by **`(location, shift_date, shift)`**, ordered by `shift_date DESC`.
   - Filtered by `created_at BETWEEN season_start..season_end` AND `palletesation_id NOT IN ($fedIds)`.
   - Aggregates: `total_feeds` (pallet count), `sum_net_weight`, `a_sum_net_weight` (`product_type = 'Grade A'`), `b_sum_net_weight` (`product_type = 'Grade B'`).

2. **Auto-Stock Rows (`raw_materials` + `raw_material_palletisations`, `shift_date >= '2026-04-30'`)**:
   - Starting from `2026-04-30`, the plant stopped requiring manual RM Stock scans for every received pallet — **any received RM pallet not yet fed into `productions_feeds` is automatically considered in RM Stock**!
   - Queried directly from `raw_materials` joined with `raw_material_palletisations`:
     - `raw_material_palletisations.created_at BETWEEN season_start..season_end`
     - `raw_materials.shift_date >= '2026-04-30'`
     - `raw_material_palletisations.id NOT IN ($fedIds)`
     - Grouped **ONLY by `raw_materials.location`** (no `shift_date`, no `shift`!).
   - Aggregates: `total_feeds`, `sum_net_weight`, `a_sum_net_weight` (`type = '1'`), `b_sum_net_weight` (`type = '2'`).
   - Appended onto the end of each location's array (`location_Mondial_Berry`, `location_Berries_For_You`, `location_Dirafrost`, and `all_locations`).

3. **Group-By Drill-Down Routing (`GET /rm-stock/listing-groupby-all/{date}_{location}_{shift}`)**:
   - Because the appended auto-stock row has no `shift_date` or `shift`, clicking it in `Index.jsx` generates the URL:
     ```
     /rm-stock-groupby/undefined_{location}_undefined
     ```
   - `listingGroupByAll($para)` checks **`if ($date == 'undefined' && $shift == 'undefined')`**:
     - **Auto Mode (`stock_type = 'auto'`)**: Returns every unconsumed `raw_material_palletisations` row at `$location` with `raw_materials.shift_date >= '2026-04-30'`, plus header `raw_count` mapping `1 → 'Grade A'`, `2 → 'Grade B'`.
     - **Manual Mode**: Returns every unconsumed `raw_materials_stocks` row matching `($date, $location, $shift)` with `feed_type = 'raw'`, plus header `raw_count` summing `'Grade A'` and `'Grade B'`.
   - `ViewRmstockGropyBy.jsx` switches column rendering based on `row.stock_type === 'auto'` vs manual rows.

> **Double-Counting Hazard in Hybrid Mode**: The auto-stock query (`shift_date >= '2026-04-30'`) excludes `productions_feeds` (`$fedIds`), **but does NOT exclude `raw_materials_stocks.palletesation_id`**! Therefore, if an operator manually scans a pallet received on or after `2026-04-30` into RM Stock, that pallet will be counted **twice** in `listingGroupBY` (once in its `(location, shift_date, shift)` manual row and once in the `(location)` auto-stock row)!

---

### 3.6 Station Tabs & Flat Listing (`Index.jsx`)

- **5 Hardcoded Tabs**:
  1. `Stocks` (`#listing-all`) — flat table from `POST /rm-stock/listing` (**manual `raw_materials_stocks` only!** Does NOT include post-`2026-04-30` auto-stock pallets!). Columns: `Location`, `Product`, `Product Type`, `Net Weight`, `Palletesation Barcode`, `Raw Material Lot Number`, `Shift Date`, `Shift`, `Created By`, `Created At`, plus `Delete` action (`permission.delete === 1`).
  2. `Group By Shift Date and Location` (`#listing-groupby`) — `all_locations` from `listing-groupby`.
  3. `RM Stock: Mondial Berry` (`#groupby-4`, hardcoded `location = 4`) — active by default when `user_location == 4`.
  4. `RM Stock: Berries For You` (`#groupby-6`, hardcoded `location = 6`) — active by default when `user_location == 6`.
  5. `RM Stock: Dirafrost` (`#groupby-7`, hardcoded `location = 7`) — active by default when `user_location == 7`.
- **Group-By Columns (`columnss`)**: `Shift Date`, `Location`, `Shift`, `Total Reception`, `Grade A`, `Grade B`, `Crumble`, `Puree`, `Semi Finished`.
  - *(Reference copy-paste artifact)*: `Crumble`, `Puree`, and `Semi Finished` are copied from Production Feed and always render `0.00 (KG)`.

---

### 3.7 Excel Export (`ANY /rm-stock/list-excel` → `RawmaterialStockExcel.php`)
- **Filename**: `RAW MATERIAL STOCKS.xlsx`
- **Page Setup**: Landscape A4, fit-to-1-page-wide, logo at `A1` (`public/assets/images/logo2-text.png`), Title `'RAW MATERIAL STOCK'` merged `C2:H2`, table header row at Row 3 (`#0070C0` blue fill, white bold text).
- **8 Columns (`A..H`)**: `Product`, `Location`, `Date` (`shift_date`), `Shift`, `Product Type`, `Quantity Processed` (`palletesation_raw_material.net_weight`), `Palletesation Barcode`, `Raw Material Lot Number`.
- **Scope**: Season 1 only; reads ONLY unconsumed manual `raw_materials_stocks` rows (excludes post-`2026-04-30` auto-stock pallets!).

---

### 3.8 Cross-Module Integration with Daily Production Report
In `DailyProductionReportController::dailyReportsDetails()` (Section 1 — *Matière première en stock*):
- Queries `raw_materials_stocks` where `(shift_date, shift, location, product)` match and `palletesation_id NOT IN ($fedIds)`.
- Sums `Grade A`, `Grade B`, and `Total = A + B`.
- **Important Implication**: Because Daily Report Section 1 reads `raw_materials_stocks` (NOT auto-stock `raw_material_palletisations`), if the plant relies on auto-stock without scanning pallets into `raw_materials_stocks`, Daily Report Section 1 will initialize `RM in Stock` as `0` unless updated to support auto-stock or manually overridden!

---

## 4. Known Bugs & Quirks in Reference Repos (Do NOT Copy Blindly!)

| # | Location in Reference Repo | Bug / Quirk | Required Fix in `FFIERP-main` |
|---|---|---|---|
| **1** | `RawMaterialStockController.php:409-716` | **Hybrid double-counting**: Auto-stock query (`shift_date >= '2026-04-30'`) does NOT exclude `raw_materials_stocks.palletesation_id`, so a scanned pallet from `>= 2026-04-30` is counted twice in `listingGroupBY`. | Choose one clean unified strategy (see Blueprint §6.1) — or if combining explicit scans + auto-stock, deduplicate strictly by `palletizationId`! |
| **2** | `RawMaterialStockController.php:70, 117` | Flat `Stocks` tab (`listing`) and `RAW MATERIAL STOCKS.xlsx` (`listingExcel`) ONLY read `raw_materials_stocks`, completely omitting auto-stock pallets (`>= 2026-04-30`), creating a mismatch with the Group By tabs! | Drive all views (flat table, station summaries, Excel export, and Daily Report Section 1) from the **exact same unified stock dataset**. |
| **3** | `RawMaterialStockController.php:402, 491, 577` & `Index.jsx:856-864` | Hardcodes 3 station IDs (`4 = Mondial Berry`, `6 = Berries For You`, `7 = Dirafrost`) and hardcoded cutoff dates (`2026-03-26`, `2026-04-30`). Also, if `user_location` is not 4/6/7 (e.g., Admin), **no tab is active on load**! | Dynamically render location tabs from the Firestore `locations` collection, default to `All Locations` (or user's station if set), and never hardcode dates or IDs. |
| **4** | `RawMaterialStockController.php:89-94, 115, 363, 899, 1312` | Season 2 (`$season_id == 2`) is broken across almost every method: `listing()` forgets `whereNotIn($exist)`, `listingExcel()`, `listingGroupBY()`, `listingGroupByAll()`, and `scanBarcode()` do nothing at all, and `add()` queries Season 1 `RawMaterialPalletisation`! | Filter every Firestore query dynamically by active `selectedSeasonId` from `SeasonContext`. |
| **5** | `Index.jsx:401-412` | Group-By table displays `Crumble`, `Puree`, and `Semi Finished` columns that are always `0.00 (KG)` because RM Stock only holds Raw Material Grade A/B (and Grade A+). | Display only meaningful RM Stock columns (`Shift Date`, `Location`, `Shift`, `Pallets`, `Total Stock (KG)`, `Grade A`, `Grade B`, optional `Grade A+`). |
| **6** | `ViewRmstockGropyBy.jsx:173, 276` | (a) Delete menu item is NOT gated by `permission.delete`; (b) clicking Delete on an `'auto'` row sends `/rm-stock/delete/undefined`; (c) after delete, calls `setData(response.data.data.productions_all)` instead of `productions_raw`, blanking the table! | Gate Delete with `canDelete`, hide Delete on auto-derived rows, and reload the correct state key. |
| **7** | `ViewRmstock.jsx:16, 21` | Entire file is a broken copy-paste of `ViewProductionFeed.jsx`: checks Module ID `454` instead of `462` and fetches `/production-feeds/view/${id}` instead of `/rm-stock/view/${id}`! | Build a proper RM Stock detail drawer/view reading `raw_materials_stocks` + parent `raw_materials` pallet data. |
| **8** | `RawMaterialStockController.php:1063-1091` | Manual `add()` has **no server-side duplicate check** (could insert the same pallet twice or insert an already-consumed pallet), overwrites `date_time` with server time, and `scanBarcode()` omits grade `3 => 'Grade A+'` and returns empty error message for non-`RM` barcodes. | Enforce atomic duplicate + already-fed validation on BOTH scanner and manual batch add, map all grades consistently, and return clear error messages for invalid/non-`RM` barcodes. |
| **9** | `RawmaterialStockExcel.php:42` & `RawMaterialStockController.php:138` | Excel worksheet tab is misnamed `'Production Feeds'`; `listingExcel()` has no auth check and uses mismatched key `'Raw Material'` in its `else` branch. | Name worksheet `'Raw Material Stock'`, enforce auth/permissions, and keep consistent column keys. |

---

## 5. Gap Analysis: Current `FFIERP-main` vs Reference Frozen-Fruits Spec

Files audited in `FFIERP-main`:
- `src/components/layout/app-sidebar.tsx` (line 101)
- `src/lib/permissions.ts` (line 44)
- `src/app/(dashboard)/production/` (subdirectories: `crates`, `daily-reports`, `dashboard`, `feeds`, `inventories`, `orders`, `output`, `raw-materials`)

### Critical Gaps Found in `FFIERP-main`

| # | Severity | Current `FFIERP-main` Status | Gap vs Reference Spec |
|---|---|---|---|
| **G1** | **Critical (404 Broken Link)** | Sidebar (`app-sidebar.tsx:101`) already renders **`RM Stock` → `/production/rm-stock`** and `permissions.ts:44` already defines **`production.rm-stock`**, **but `src/app/(dashboard)/production/rm-stock/` does NOT exist!** | Clicking `RM Stock` in the sidebar currently leads to a **404 Not Found** page. The entire module (`page.tsx`, `add/page.tsx`, `group/page.tsx`) must be created. |
| **G2** | **Critical (No Data Collection)** | No Firestore collection `raw_materials_stocks` exists or is referenced anywhere in `FFIERP-main`. | Need a unified RM Stock data service (either live auto-derived from `raw_materials` minus `production_feeds`, explicit `raw_materials_stocks` scans, or unified with strict `palletizationId` deduplication). |
| **G3** | **High (Missing Cross-Module Hooks)** | `production/feeds` does not check/deduct RM Stock, and `production/daily-reports` Section 1 does not read RM Stock. | Wire **Production Feed** consumption (`feedType = 'raw'`) to automatically deduct from RM Stock and block re-scanning into RM Stock, and wire **Daily Report Section 1** (`Matière première en stock`) to pull live RM Stock totals. |
| **G4** | **Medium (Scanner Reuse)** | `src/components/scanner-modal.tsx` already exists in `FFIERP-main` (used by Production Feeds), but has no RM Stock scan handler (`RM...` prefix guard + not-fed + not-already-in-stock checks). | Reuse/extend `ScannerModal` on `/production/rm-stock` with the 3-step RM Stock validation chain. |

---

## 6. Target Implementation Blueprint for `FFIERP-main` (Next.js + Firestore)

### 6.1 Architectural Decision to Confirm Before Coding
The reference repo evolved from **Manual RM Stock Scanning** (`raw_materials_stocks`) to **Auto-Stock from Unconsumed Receptions** (from `2026-04-30`), ending up with a messy split. In `FFIERP-main`, choose one clean model:
- **Option A — Pure Auto-Derived RM Stock (Recommended if operators do NOT want to scan pallets twice)**:
  - Every `used = true` pallet in `raw_materials.palletizations` whose `palletizationId` is **NOT** in `production_feeds` (`feedType = 'raw'`) is automatically in RM Stock!
  - Zero double-scanning, zero double-counting, instant sync with Raw Materials, Production Feed, and Daily Reports.
- **Option B — Explicit Cold-Room Scan (`raw_materials_stocks` collection, exact match to classic Laravel workflow)**:
  - Operators explicitly scan (`RM...`) or batch-add pallets into `raw_materials_stocks`; consuming them in `production_feeds` automatically excludes them from active RM Stock views.
  - Supports shift-level cold-room stock counts (`shiftDate`, `shift`, `locationId`) for Daily Report Section 1.

### 6.2 Pages & Components to Build under `src/app/(dashboard)/production/rm-stock/`
1. **`page.tsx` (`/production/rm-stock`)**:
   - Permission gate: `usePermissions('production.rm-stock')` (`canView`, `canAdd`, `canDelete`).
   - Season gate: filter all queries by active `selectedSeasonId`.
   - Top KPI Cards: `Total Pallets in Stock`, `Total Net Weight (KG)`, `Grade A (KG)`, `Grade B (KG)`.
   - Filter bar: `Start Date`, `End Date`, `Location`, `Product`, `Shift`, `Search (Barcode / Lot)`.
   - Toolbar (gated by `canAdd` / `canView`): `+ Add RM Stock` (`/production/rm-stock/add`), `Scan Barcode` (`ScannerModal`), `Export Excel` (`RAW_MATERIAL_STOCKS_YYYYMMDD.xlsx`).
   - **Dynamic Tabs**:
     - `All Pallets (Stocks)` — flat searchable pallet table with `View` & `Delete` (gated by `canDelete`, disabled on auto-derived rows).
     - `Group By Shift Date & Location` — aggregated by `(shiftDate, locationId, shift)` showing `Pallets`, `Total Stock (KG)`, `Grade A (KG)`, `Grade B (KG)`.
     - **Dynamic Per-Station Tabs** — generated from Firestore `locations` collection (no hardcoded IDs `4, 6, 7`!), defaulting to user's assigned location or `All Locations`.
2. **`add/page.tsx` (`/production/rm-stock/add`)** *(for Option B)*:
   - Form fields: `Location` (defaults to user location), `Shift Date` & `Shift` (auto-calculated via unified `07:30–19:30` / `19:31–07:29` helper), `Product`, and `Palletizations` (checkbox multi-select listing unconsumed & unstocked pallets `barcode (lotNumber) — grade — netWeight KG`).
   - Atomic batch write with duplicate + already-fed guard inside Firestore transaction/check.
3. **`group/page.tsx` (`/production/rm-stock/group?date=...&locationId=...&shift=...&mode=manual|auto`)**:
   - Header summary card (`Shift Date`, `Shift`, `Location`, `Grade A`, `Grade B`, `Total KG`).
   - Detailed pallet listing table with proper `canDelete` check and clean state refresh.
4. **Excel Exporter (`src/lib/export-rm-stock.ts`)**:
   - Landscape A4 `exceljs` export (`RAW MATERIAL STOCKS.xlsx`) with FFI logo, title `RAW MATERIAL STOCK`, worksheet name `Raw Material Stock`, and 8 columns (`Product`, `Location`, `Shift Date`, `Shift`, `Product Type`, `Net Weight (KG)`, `Palletisation Barcode`, `Raw Material Lot Number`) reflecting the active filters and unified stock dataset.

### 6.3 Verification Checklist (Before Declaring Implementation Complete)
- [ ] Clicking `RM Stock` in the sidebar (`/production/rm-stock`) loads cleanly with `usePermissions('production.rm-stock')` enforced.
- [ ] All queries filter by active `selectedSeasonId` (works identically for Season 1, Season 2, and future seasons).
- [ ] Scanning a barcode rejects non-`RM` barcodes with a clear error, rejects unknown barcodes (`Pallet Not Existing`), rejects pallets already in `production_feeds` (`Pallet Already Consumed`), and rejects pallets already in `raw_materials_stocks` (`Pallet Already in Stock`).
- [ ] Consuming an RM pallet in **Production Feed** immediately removes it from all RM Stock tabs, KPI cards, Group By views, and Excel exports without deleting its historical audit record.
- [ ] Manual batch add validates duplicates & consumed pallets server/transaction-side and uses the unified `07:30–19:30` / `19:31–07:29` shift rule.
- [ ] Station tabs are generated dynamically from Firestore `locations` (no hardcoded `4/6/7` IDs, no dead empty tab for Admin users, no hardcoded `2026-03-26`/`2026-04-30` dates, and zero double-counting).
- [ ] Excel export matches the unified active stock table and names its worksheet `Raw Material Stock`.
- [ ] Daily Report Section 1 (`Matière première en stock`) pulls live totals directly from the unified RM Stock query.
