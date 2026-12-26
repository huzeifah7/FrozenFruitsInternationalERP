# Production Stocks (Finished Goods Stock) Module — Complete Business Logic, Conditions & Implementation Spec

> **Reference Repositories Analyzed**
> - Backend (Laravel): `frozen-fruits-backend` (`ProductionOutputController.php` lines 1769–2345, `DailyProductionReportController.php` Section 5, `ProductionsStock.php`, `routes/api.php`)
> - Frontend (React): `frozen-fruits-frontend` (`src/productiostocks/Index.jsx`, `src/productiostocks/ViewProductionStocks.jsx`, `src/appcontainer.jsx`)
> - Target Codebase Mapped: `FFIERP-main` (Next.js App Router + Firestore: `src/components/layout/app-sidebar.tsx`, `src/lib/permissions.ts`, `src/app/(dashboard)/production/inventories/page.tsx`, `src/app/(dashboard)/production/inventories/[id]/client.tsx`)

---

## 1. Module Architecture & Purpose

**Production Stocks** (sidebar label: **Production → Stocks**, Module ID **`453`** in the reference repo) tracks **Finished Goods Inventory (`output_type = 1`)** per **`(Product Variant × Location)`** across the active season.

Unlike **RM Stock** (which tracks unprocessed Raw Material pallets) and **Production Output** (which logs individual shift pallets), **Production Stocks** answers two executive questions at every station:
1. **Theoretical Available Stock (`available_quantity`)**: How many KG of each Finished Product variant (e.g., `Raspberry - Grade A`, `Raspberry - Grade B`, `Raspberry - Crumble`, `Raspberry - Puree`, `Strawberry - Grade A`) have been produced at a station minus what has been loaded/shipped out in **Supply Chain Packing Lists**?
2. **Physical Cold-Room Reconciliation (`real_quantity`)**: What is the actual physically counted weight in the cold room as of `update_date`, and who verified it (`updated_by`)?

```
Production Output Items (output_type = 1, Finished)
   SUM(net_weight) grouped by (location, product) [Active Season]
                         │
                         │  MINUS
                         ▼
Supply Chain Packing List Contents (supply_chains_packaging_list_contents)
   SUM(net_weight) matched by (product_title, item_location, id != 1)
                         │
                         ▼
            productions_stocks (per Product × Location)
       available_quantity = net_weight_total - shipped
       + Manual Physical Count: real_quantity, update_date, updated_by
                         │
         ┌───────────────┴───────────────┐
         ▼                               ▼
  Station Tabs & All Stocks        Drill-Down View (/production-stocks-view/{product}_{location})
  (Inline Real Quantity Edit)      (All Finished Output Items for that Product & Location)
```

---

## 2. Database / Collection Schema Mapping

### `productions_stocks` (`ProductionsStock` model)

| Laravel Column | Type | Meaning & Role | Recommended Firestore Field (`production_stocks`) |
|---|---|---|---|
| `id` | bigint | Primary key *(destroyed/regenerated on every listing call in Laravel!)* | Deterministic Doc ID: `{seasonId}_{locationId}_{productId}` |
| `location` | int/fk | Processing Station / Cold-Room Location ID (`location_tables.id`) | `locationId` (`string`) |
| `location_name` | string | Cached Location title (e.g., `Mondial Berry`, `Berries For You`, `Dirafrost`) | `locationName` (`string`) |
| `product` | int/fk | Product Variant ID (`products.id` joined with `products_types`) | `productId` (`string`) |
| `product_name` | string | Full Product Variant label (`CONCAT(products.name, " - ", products_types.title)`) | `productName` (`string`) + `baseProductName` & `grade` |
| `net_weight_total` | double | Total Finished weight produced in active season (KG) | `producedWeight` (`number`) |
| `shipped` | double | Total weight shipped via Supply Chain Packing Lists at this location (KG) | `shippedWeight` (`number`) |
| `available_quantity` | double | Theoretical stock: `net_weight_total - shipped` (KG; can be negative) | `availableQuantity` (`number`) |
| `real_quantity` | double\|null | Manually entered physical cold-room stock count (KG) | `realQuantity` (`number \| null`) |
| `update_date` | date\|null | Physical inventory count date (`YYYY-MM-DD`) | `realQuantityDate` (`string \| null`) |
| `updated_by` | int/fk\|null | User who last updated `real_quantity` | `updatedBy` (`string`) + `updatedByName` (`string`) |
| `created_by` | int/fk\|null | Creator user ID (relation defined on model) | `createdBy` (`string`) |
| `created_at` / `updated_at` | timestamp | Record timestamps | `createdAt` / `updatedAt` |
| *(Season routing)* | — | Filtered by `created_at` in Laravel | `season_id` (`string`, active season ID) |

---

## 3. All Business Logic & Conditions (Zero-Omission Specification)

### 3.1 Permissions & Routes (Module ID `453`)
- Frontend checks `FindModuleById(453)`:
  - `list === 1`: Required to render the tabs and stock tables on `/production-stocks` (`src/productiostocks/Index.jsx:283`).
  - `update === 1`: Controls whether the **`Real Quantity In Stock`** cell renders an interactive edit button (`ProductionDateCell`) or static read-only text (`real_quantity ?? 'N/A'`).
  - *(Reference quirk)*: `ViewProductionStocks.jsx` calls `FindModuleById(453)` in `useEffect`, **but never checks `permission.list === 1`** in JSX!
- Registered React Routes (`src/appcontainer.jsx:450-451`):
  - `/production-stocks` → `ProductionStocks` (`src/productiostocks/Index.jsx`)
  - `/production-stocks-view/:id` → `ViewProductionStocks` (`src/productiostocks/ViewProductionStocks.jsx`, where `:id` is `{product}_{location}`)
- Backend API Routes (`routes/api.php:428-433`):
  - `POST /production-output/stocks` → `ProductionOutputController::productionStocks` (recalculates & rebuilds `productions_stocks`, then returns all 4 tab arrays)
  - `POST /production-output/stocks-realtime` → `ProductionOutputController::productionStocksRealTime` (reads existing `productions_stocks` WITHOUT recalculating/wiping — used after saving `real_quantity`)
  - `POST /production-output/update-stock` → `ProductionOutputController::updateStock` (updates `real_quantity`, `update_date`, `updated_by`)
  - `GET /production-output/fetchGroupByPalletTypeData-view/{product}_{location}` → `ProductionOutputController::fetchGroupByPalletTypeDataDetail` (pallet-item drill-down)
- All 4 endpoints validate the `Apitoken` header against `api_tokens`.

---

### 3.2 Core Stock Calculation Formula (`POST /production-output/stocks`)

Handler: `ProductionOutputController::productionStocks(Request $request)` (lines 1907–2018)

#### Step 1: Active Season Window
- Reads `settings_seasons` where `status = 1`:
  - `$season_startDate = Carbon::parse($season->start)->startOfDay()`
  - `$season_endDate = Carbon::parse($season->end)->endOfDay()`

#### Step 2: Total Finished Produced (`net_weight_total`)
- Queries `productions_outputs_items` joined with `productions_outputs`, `products`, `products_types`, and `location_tables`:
  - **Strict Finished Filter**: `productions_outputs_items.output_type = 1` *(Finished goods ONLY — excludes Semi-Finished `output_type = 2`!)*.
  - **Season Filter**: `productions_outputs.created_at BETWEEN [$season_startDate, $season_endDate]`.
  - **Grouping**: `GROUP BY productions_outputs.location, productions_outputs_items.product, products.name, products_types.title`.
  - **Product Variant Title**: `CONCAT(products.name, " - ", products_types.title) AS product_title`.
  - **Metric**: `SUM(productions_outputs_items.net_weight) AS net_weight_total`.

#### Step 3: Total Shipped Out (`shipped`)
For each `(location, product, product_title)` row from Step 2:
- Queries `supply_chains_packaging_list_contents` (`c`) joined with `supply_chains_packaging_list_headers` (`h`), `products` (`p`), and `products_types` (`pt`):
  - `CONCAT(p.name, " - ", pt.title) = :product_title`
  - `c.item_location = :location` *(Note: matches line-item `item_location`, NOT header `h.location` which is commented out!)*
  - `c.id != 1` *(excludes a legacy seed/test row with `id = 1`)*
  - Sums `c.net_weight`.
- **Hardcoded Legacy Correction (lines 1952–1954)**:
  ```php
  if ($total_net['location'] == 4 && $total_net['product'] == 8) {
      $total_net_weight2 = $total_net_weight2 - 6940;
  }
  ```
  *(One-off manual offset for `Raspberry - Crumble` at `Mondial Berry` — do NOT hardcode in `FFIERP-main`; use explicit stock adjustment records instead!)*
- **Missing Season Filter on Shipments**: Notice Step 3 does **NOT** filter `supply_chains_packaging_list_contents` or `headers` by `[$season_startDate, $season_endDate]`!

#### Step 4: Theoretical Available Stock (`available_quantity`)
```text
available_quantity = net_weight_total - shipped
```
- Negative values are **permitted** (`if ($available_quantity >= 0)` is commented out at line 1977), exposing over-shipments or missing output records.

#### Step 5: Snapshot Manual Reconciliation & Rebuild `productions_stocks`
1. Loops over computed `$stocks` and looks up any existing `ProductionsStock::where('location', ...)->where('product', ...)->first()` to preserve its `real_quantity`, `update_date`, `updated_by`, `updated_at`.
2. **Wipes the entire table**: `ProductionsStock::where('id', '>', 0)->delete();`
3. Re-inserts every row into `productions_stocks` with fresh auto-increment `id`s and `created_at = NOW()`.
4. Returns 4 separate arrays filtered by `created_at BETWEEN [$season_startDate, $season_endDate]` with `updatedby` eager-loaded:
   - `stocks` (all locations)
   - `location_Mondial_Berry` (`location = 4`)
   - `location_Berries_For_You` (`location = 6`)
   - `location_Dirafrost` (`location = 7`)

> **Historical Evolution Note (for full context)**:
> - `productionStocksBK` (v1) deducted `SUM(orders.quantity)` for orders with `order_status IN (6, 7)` (Shipped/Delivered) and upserted rows cleanly instead of wiping the table.
> - `productionStocks_OLD_LOGIC` (v2) deducted `supply_chains_packaging_list_contents` using `WHERE EXISTS` on `orders` (`FIND_IN_SET(orders.id, h.order)` excluding contracts `6` and `10`), with `-6920` for `Raspberry - Crumble`.
> - `productionStocks` (v3, active) switched to deducting `supply_chains_packaging_list_contents` directly via `c.item_location` (simplifying multi-station mixed-truck packing lists).

---

### 3.3 Physical Inventory Override (`POST /production-output/update-stock`)

- Triggered from the **`Real Quantity In Stock`** column button in `src/productiostocks/Index.jsx:47-135` (only when `permission.update == 1`).
- SweetAlert2 modal collects:
  - `real_quantity` (`type="number"`, required)
  - `update_date` (`type="date"`, required)
- Sends `POST /production-output/update-stock` with `{ season_id: 1, id, real_quantity, update_date }`.
- Backend updates `real_quantity`, `update_date`, and `updated_by = Auth::user()->id` on `productions_stocks` where `id = $request['id']`.
- After the request resolves, frontend waits `500ms` and calls **`POST /production-output/stocks-realtime`** (`productionStocksRealTime()`) to reload all 4 tab arrays without triggering a destructive table rebuild.

---

### 3.4 Listing Tabs & Columns (`src/productiostocks/Index.jsx`)

- **4 Hardcoded Tabs**:
  1. `Stocks` (`#listing-all`) — all locations (`stocks`)
  2. `Stock : Mondial Berry` (`#groupby-4`, `location = 4`) — active when `user_location == 4`
  3. `Stock: Berries For You` (`#groupby-6`, `location = 6`) — active when `user_location == 6`
  4. `Stock: Dirafrost` (`#groupby-7`, `location = 7`) — active when `user_location == 7`
- **6 Displayed Columns**:
  1. `Product` (`product_name`, clickable link → `/production-stocks-view/{product}_{location}`)
  2. `Location` (`location_name`, clickable link → `/production-stocks-view/{product}_{location}`)
  3. `Available Quanity` (`available_quantity`) *(note typo in header)*
  4. `Real Quantity In Stock` (button displaying `real_quantity ?? 'Update'` if `permission.update == 1`, else `real_quantity ?? 'N/A'`)
  5. `Update Date` (`update_date`)
  6. `Updated By` (`updatedby.first_name + ' ' + updatedby.last_name`)
- **Not Shown in UI (despite being stored in DB)**: `net_weight_total` (Total Produced), `shipped` (Total Shipped), and `Variance` (`real_quantity - available_quantity`). Also no Excel export button exists on `/production-stocks`.

---

### 3.5 Product × Location Drill-Down (`GET /production-output/fetchGroupByPalletTypeData-view/{product}_{location}`)

Handler: `ProductionOutputController::fetchGroupByPalletTypeDataDetail($prduct_location)` (lines 2271–2344) + `src/productiostocks/ViewProductionStocks.jsx`

- Splits `{product}_{location}` by `_`.
- Supports **both Season 1** (`productions_outputs_items` + `productions_outputs`) and **Season 2** (`productions_outputs_items_two_seasons` + `productions_outputs_two_seasons`).
- Filters:
  - `output_type = 1` (Finished items only)
  - `product = $product`
  - `location = $location`
  - `productions_outputs.created_at BETWEEN [$season_startDate, $season_endDate]`
- Displays:
  - **3 KPI Cards**: `Product`, `Location`, `Total Net Weight` (`SUM(item.net_weight)`).
  - **Table Columns**: `Barcode Number` (clickable → `/production-output-view/{productions_output_id}`), `Product`, `Location`, `Number Of Boxes`, `Lot Number`, `Gross Weight (KG)`, `Net Weight (KG)`.
- **Important Behavioral Note**: This view lists **all Finished pallets produced** for that `(product, location)` in the season (so `Total Net Weight` = `net_weight_total`), **NOT** the remaining unshipped pallets, and does NOT show the Packing Lists that were deducted to arrive at `available_quantity`.

---

## 4. Known Bugs & Quirks in Reference Repos (Do NOT Copy Blindly!)

| # | Location in Reference Repo | Bug / Quirk | Required Fix in `FFIERP-main` |
|---|---|---|---|
| **1** | `ProductionOutputController.php:2174` | `updateStock()` updates `$stock`, then checks `if (!empty($users))` (undefined variable!) — **ALWAYS returns `code: 404, error: 'Order Not'`** even when the update succeeds! | Return proper success response with the updated document. |
| **2** | `src/productiostocks/Index.jsx:108-112` | After updating `Real Quantity In Stock`, frontend ignores `response.data.code` and displays **`Swal.fire('Deleted!', 'Your Record has been deleted.', 'success')`**! | Show accurate toast: `"Real quantity in stock updated successfully."` |
| **3** | `ProductionOutputController.php:1971` | **Destructive Wipe-and-Rebuild**: `ProductionsStock::where('id', '>', 0)->delete()` runs on every page load! Causes race conditions under concurrent users, constantly mutates primary keys (so an open modal's `id` can become stale!), and wipes `real_quantity` for products with 0 rows in a new season. | **Never wipe-and-rebuild!** Compute `producedWeight`, `shippedWeight`, and `availableQuantity` live in memory (or via incremental updates), and store only manual reconciliation overlays (`realQuantity`, `realQuantityDate`, `updatedBy`) keyed deterministically by `{seasonId}_{locationId}_{productId}`. |
| **4** | `ProductionOutputController.php:1921, 2003` | Season 2 broken: `productionStocks()` always queries Season 1 `ProductionsOutputsItem`, ignoring `ProductionsOutputsItemsTwoSeason`, and `Index.jsx:93` hardcodes `season_id = 1`. | Filter all `production_output`, `packing_lists`, and `production_stock_reconciliations` queries by active `selectedSeasonId`. |
| **5** | `ProductionOutputController.php:1943-1951` | Shipped Packing List query has **no season date filter**, so historical packing lists from prior seasons deduct from the current season's produced weight! | Filter Packing List deductions by active `season_id` (or season date window). |
| **6** | `ProductionOutputController.php:1952-1954` | Hardcoded `- 6940` magic subtraction for `location == 4 && product == 8` (`Raspberry - Crumble` at `Mondial Berry`). | Replace magic code offsets with an explicit **Stock Adjustments** sub-collection/log (`reason`, `deltaKg`, `date`, `createdBy`). |
| **7** | `src/productiostocks/Index.jsx:285-298` | Hardcodes 3 stations (`4, 6, 7`). If `user_location` is not 4/6/7 (e.g., Admin), **NO tab is active on load**! Also hides `Produced` & `Shipped` columns and misspells `Available Quanity`. | Generate station tabs dynamically from Firestore `locations` (`processing_lines`), default to `All Locations` (or user's station), and display `Produced`, `Shipped`, `Available`, `Real Qty`, and `Variance`. |
| **8** | `src/productiostocks/ViewProductionStocks.jsx:21, 204, 222` | Never checks `permission.list === 1`; displays unformatted floating-point `totalNetWeight`; enables `enableRowActions` with no menu items; does not show deducted shipments. | Enforce `canView`, format `.toFixed(2) KG`, and show **two tabs** on drill-down: **Produced Pallets (+)** and **Shipped Packing Lists (−)** so `Produced − Shipped = Available` is 100% transparent! |

---

## 5. Gap Analysis: Current `FFIERP-main` vs Reference Frozen-Fruits Spec

Files audited in `FFIERP-main`:
- `src/components/layout/app-sidebar.tsx` (line 102: `{ title: 'Stocks', url: '/production/inventories', moduleKey: 'production.inventories' }`)
- `src/lib/permissions.ts` (line 43: `production.inventories`)
- `src/app/(dashboard)/production/inventories/page.tsx` (870 lines)
- `src/app/(dashboard)/production/inventories/[id]/client.tsx` (307 lines)

### Critical Gaps & Bugs Found in `FFIERP-main`

| # | Severity | Current `FFIERP-main` Behavior | Gap / Bug vs Frozen-Fruits Spec |
|---|---|---|---|
| **G1** | **Critical (Wrong Domain Model)** | **Production → Stocks** routes to `/production/inventories`, which implements a **legacy fresh-produce/tomato Weekly Balance-Sheet Inventory** (`Final product`, `Out Of Program`, `Reste`, `Local Market`, `Production Decay`, `Return`, tomato varieties `cherry/round/san marzano/beef/cocktail/roma`, manual `Loaded POs` vs `PO on Stock` multi-selects). | Completely missing the Frozen Fruits **Production Stocks** model: Finished Output (`output_type = Finished`) grouped by **`(Product Variant × Location)`** minus **Supply Chain Packing Lists** = **`Available Quantity`**, plus manual **`Real Quantity In Stock`** physical reconciliation and per-product pallet drill-down! |
| **G2** | **Critical (No Packing List Deduction)** | Does not query `supply_chain_packing_lists` / `packing_lists` at all; tries to guess shipped weight by matching manually ticked PO numbers on `production_output`. | Must deduct actual shipped `netWeight` from Supply Chain Packing List contents matched by `(product, item_location)` within the active season. |
| **G3** | **High (No Physical Reconciliation)** | No `Real Quantity In Stock`, `Update Date`, `Updated By`, or `Variance (Real − Available)` workflow. | Add inline modal (gated by `canEdit`) saving physical count overlays to Firestore (`production_stock_reconciliations`). |
| **G4** | **High (Broken `season_id` Scoping)** | `inventories/page.tsx:541-555` saves `production_inventories` **without `season_id`**, yet line 418 queries `where('season_id', '==', previousSeason.id)` — so previous-season opening balance lookup always returns empty! Listing query (line 249) also loads all seasons without `season_id` filtering. | Scope every query and write strictly by active `selectedSeasonId`. |
| **G5** | **High (Shift Boundary Bug)** | `inventories/page.tsx:93-106` uses `8..19` / `21..7` leaving `07:01–07:59` as a dead gap (`shift = ''`) instead of `07:30–19:30` / `19:31–07:29`. | Standardize all production shift logic on the shared `07:30–19:30` / `19:31–07:29` helper. |
| **G6** | **Medium (Unfinished Export)** | `[id]/client.tsx:50` displays `alert("Individual download coming soon!")`. | Provide clean Excel export (`PRODUCTION_STOCKS_YYYYMMDD.xlsx`) on both the main Production Stocks page and the `(Product × Location)` drill-down view. |

---

## 6. Target Implementation Blueprint for `FFIERP-main` (Next.js + Firestore)

### 6.1 Clean Live-Computed Architecture (Zero Wipe-and-Rebuild!)
Instead of copying Laravel's dangerous `DELETE ALL + RE-INSERT` pattern:
1. **Live Calculation Hook (`useProductionStocks(selectedSeasonId)`)**:
   - Reads `production_output` (active `selectedSeasonId`, Finished items only) → aggregates `producedWeight` & pallet list per `(locationId, productId)`.
   - Reads `packing_lists` (active `selectedSeasonId`) → aggregates `shippedWeight` & packing list line items per `(itemLocationId, productId)`.
   - Reads `production_stock_reconciliations` (active `selectedSeasonId`, deterministic doc ID `{seasonId}_{locationId}_{productId}`) → attaches `realQuantity`, `realQuantityDate`, `updatedBy`, `updatedByName`, and optional manual `adjustments[]` (replacing hardcoded `-6940`).
   - Computes per row:
     ```ts
     availableQuantity = producedWeight - shippedWeight + manualAdjustmentTotal;
     variance = realQuantity !== null ? realQuantity - availableQuantity : null;
     ```
2. **Updating Physical Stock (`Real Quantity In Stock`)**:
   - Uses `setDoc(doc(db, 'production_stock_reconciliations', `${seasonId}_${locationId}_${productId}`), { season_id, locationId, locationName, productId, productName, realQuantity, realQuantityDate, updatedBy, updatedByName, updatedAt }, { merge: true })`.
   - Zero race conditions, zero ID churn, instant real-time UI update via Firestore `useCollection`!

### 6.2 UI Structure (`/production/inventories` or `/production/stocks`)
1. **Main Page**:
   - Permission gate: `usePermissions('production.inventories')` (`canView`, `canEdit`).
   - Top KPI Cards: `Total Produced (KG)`, `Total Shipped (KG)`, `Total Available Stock (KG)`, `Total Real Physical Stock (KG)`, `Net Variance (KG)`.
   - Filter bar: `Product`, `Grade`, `Search`, plus **Export Excel** button.
   - **Dynamic Station Tabs** (generated from `processing_lines` / `locations` collection): `All Locations` (default when admin/unassigned) + one tab per active station (`Mondial Berry`, `Berries For You`, `Dirafrost`, etc.).
   - **Table Columns**:
     - `Product` (link → drill-down)
     - `Location` (link → drill-down)
     - `Produced (KG)`
     - `Shipped (KG)`
     - `Available Quantity (KG)` (highlighted red if negative)
     - `Real Quantity In Stock (KG)` (inline edit button if `canEdit`, else read-only badge)
     - `Variance (KG)` (`Real − Available`)
     - `Update Date`
     - `Updated By`
2. **Drill-Down Page (`/production/inventories/[productId]_[locationId]` or query params)**:
   - Top summary cards: `Product`, `Location`, `Produced (KG)`, `Shipped (KG)`, `Available Stock (KG)`, `Real Quantity (KG)`.
   - **Tab 1 — Finished Pallets Produced (+)**: `Barcode Number` (link to `/production/output/{id}`), `Shift Date`, `Shift`, `Boxes`, `Lot Number`, `Gross Weight (KG)`, `Net Weight (KG)`.
   - **Tab 2 — Shipped Packing Lists (−)**: `Packing List #`, `Order / Customer`, `Date`, `Boxes`, `Net Weight (KG)`.
   - **Export Excel** button exporting both summary and item breakdown.

### 6.3 Verification Checklist (Before Declaring Implementation Complete)
- [ ] Only **Finished** output items (`output_type = 1` / `Finished`) are summed into `producedWeight`; Semi-Finished items are excluded.
- [ ] Shipped quantities are deducted from active-season Supply Chain Packing Lists matched by `(product, item_location)` (with zero hardcoded `-6940` magic numbers).
- [ ] `availableQuantity = producedWeight - shippedWeight (+ adjustments)` displays accurately, including negative balances when over-shipped.
- [ ] Updating `Real Quantity In Stock` (gated by `canEdit`) uses deterministic upsert (`setDoc` with `merge: true`), preserves all other rows, updates `realQuantityDate` & `updatedBy`, and shows a clean success toast (never `"Deleted!"`).
- [ ] Station tabs are generated dynamically from Firestore `locations` with a valid active default tab for Admin and station-assigned users alike.
- [ ] Drill-down view enforces `canView`, formats all weights cleanly to 2 decimals, and reconciles `Produced (+) − Shipped (−) = Available` transparently.
- [ ] All queries filter strictly by active `selectedSeasonId` (works for Season 1, Season 2, and all future seasons) and Excel export works cleanly.
