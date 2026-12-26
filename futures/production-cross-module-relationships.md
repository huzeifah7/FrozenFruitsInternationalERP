# Production Ecosystem — Complete Cross-Module Relationships, Joins & Field Contract

> **Scope of Deep Research**
> - **Reference Backend (`frozen-fruits-backend`)**: Every SQL `join` / `leftJoin`, `whereNotIn` anti-join, `LIKE`/`CONCAT` string join, `FIND_IN_SET` lookup, and Eloquent relation across `RawMaterialController`, `RawMaterialPalletesationController`, `RawMaterialStockController`, `ProductionFeedController`, `ProductionOutputController`, `DailyProductionReportController`, `ProductionOrdersController`, `OrdersController`, `DashboardController`, `ProductionInventoryController`, `SupplyChainPackagingListController`, and 22 Eloquent models.
> - **Target Codebase (`FFIERP-main`)**: All Firestore collections and join fields under `src/app/(dashboard)/production/**`, `src/components/production/**`, and `src/app/(dashboard)/supply-chain/packing-lists/**`.

---

## 1. End-to-End Entity Relationship Diagram (ERD)

```mermaid
erDiagram
    settings_seasons ||--o{ raw_materials : "date range / season_id"
    settings_seasons ||--o{ raw_materials_stocks : "date range / season_id"
    settings_seasons ||--o{ productions_feeds : "date range / season_id"
    settings_seasons ||--o{ productions_outputs : "date range / season_id"
    settings_seasons ||--o{ production_daily_reports : "shift_date / season_id"
    settings_seasons ||--o{ productions_stocks : "date range / season_id"
    settings_seasons ||--o{ orders : "date range / season_id"

    location_tables ||--o{ raw_materials : "location"
    location_tables ||--o{ raw_materials_stocks : "location"
    location_tables ||--o{ productions_feeds : "location"
    location_tables ||--o{ productions_outputs : "location"
    location_tables ||--o{ production_daily_reports : "location"
    location_tables ||--o{ productions_stocks : "location"
    location_tables ||--o{ orders : "location"
    location_tables ||--o{ supply_chains_packaging_list_contents : "item_location"

    suppliers ||--o{ raw_materials : "supplier"
    farmers ||--o{ raw_materials : "farmer"
    products_types ||--o{ products : "product_type"
    products ||--o{ raw_material_palletisations : "product (base)"
    products ||--o{ raw_materials_stocks : "product (base)"
    products ||--o{ productions_feeds : "product (base)"
    products ||--o{ productions_outputs_items : "product (variant)"
    products ||--o{ productions_stocks : "product (variant)"
    products ||--o{ contracts : "product (variant)"
    products ||--o{ supply_chains_packaging_list_contents : "product (variant)"

    raw_materials ||--o{ raw_material_palletisations : "raw_material_id"
    raw_materials ||--o{ raw_material_bl_weights : "raw_material_id"
    raw_materials ||--o{ raw_material_quality_checks : "raw_material_id"

    raw_material_palletisations ||--o| raw_materials_stocks : "palletesation_id (feed_type='raw')"
    raw_material_palletisations ||--o| productions_feeds : "palletesation_id (feed_type='raw')"

    contracts ||--o{ orders : "contract"
    customers ||--o{ orders : "customer_id"
    orders ||--o{ orders_items : "order_id"
    orders ||--o{ productions_outputs : "order"

    consumables ||--o{ productions_outputs : "packaging_type (kg)"
    productions_outputs ||--o{ productions_outputs_items : "productions_output_id"
    productions_outputs ||--o| productions_feeds : "palletesation_id (feed_type='semifinish')"
    productions_outputs ||--o{ supply_chains_packaging_list_contents : "production_output_pallet_id"

    supply_chains_packaging_list_headers ||--o{ supply_chains_packaging_list_contents : "supply_chains_packaging_header_id"
```

---

## 2. The Complete Cross-Module Join Matrix (Every Join in Production)

### 2.1 Direct Foreign-Key Joins (`tableA.fk = tableB.id`)

| Source Module / Table | Source Field | Target Table | Target Field | Cardinality | Used By / Purpose |
|---|---|---|---|---|---|
| `raw_materials` | `location` | `location_tables` | `id` | N:1 | Station assignment, Lot Number generation (`location_tag`), Group By |
| `raw_materials` | `supplier` | `suppliers` | `id` | N:1 | Supplier display, Daily Report Sec 2 (`"{supplier} ({note})"`), Supplier Balances |
| `raw_materials` | `farmer` | `farmers` | `id` | N:1 | Farm traceability, Lot Number generation (`farm_tag`) |
| `raw_materials` | `product` | `products` | `id` | N:1 | Base product link (`raw_materials.product_name` cached string) |
| `raw_materials` | `currency`, `cabrane`, `transport` | `currencies`, `raw_materials_cabrans`, `raw_materials_transports` | `id` | N:1 | Procurement pricing, transport/cabrane ledgers |
| `raw_material_palletisations` | `raw_material_id` | `raw_materials` | `id` | N:1 | Parent reception (`lot_number`, `shift_date`, `location`, `supplier`) |
| `raw_material_palletisations` | `product` | `products` | `id` | N:1 | Product on pallet (`used = 1` filters active pallets) |
| `raw_material_bl_weights` | `raw_material_id`, `product` | `raw_materials`, `products` | `id` | N:1 | Delivery note (BL) weight breakdown per grade (`type = 1/2`) |
| `raw_material_quality_checks` | `raw_material_id`, `status` | `raw_materials`, `quality_check_statuses` | `id` | N:1 | Sample inspection (`Accepted` / `Not Accepted`) |
| `raw_materials_stocks` | `palletesation_id` | `raw_material_palletisations` | `id` | 1:1 | Scanned/stocked RM pallet (`barcode`, `net_weight`, parent `lot_number`) |
| `raw_materials_stocks` | `location`, `product` | `location_tables`, `products` | `id` | N:1 | Station & product grouping + Daily Report Sec 1 |
| `productions_feeds` | `location`, `product` | `location_tables`, `products` | `id` | N:1 | Station & product grouping + Consumption totals |
| `productions_outputs` | `location` | `location_tables` | `id` | N:1 | Production station |
| `productions_outputs` | `order` | `orders` | `id` | N:1 | Links finished pallet to a Production Order |
| `productions_outputs` | `packaging_type` | `consumables` *(or `consumables_suppliers`!)* | `id` | N:1 | Carton type & standard `kg` (Daily Report Sec 3: `SUM(boxes) × kg`) |
| `productions_outputs` | `pallet_type` | `productions_outputs_pallets_types` | `id` | N:1 | Pallet type title (`5` = legacy Return) |
| `productions_outputs` | `supplier` | `suppliers` | `id` | N:1 | Optional supplier tag on output |
| `productions_outputs_items` | `productions_output_id` | `productions_outputs` | `id` | N:1 | Child items of a pallet (`net_weight`, `gross_weight`, `number_of_boxes`, `lot_number`, `output_type`) |
| `productions_outputs_items` | `product` *(and `product_id` in Daily Report!)* | `products` | `id` | N:1 | **Variant Product ID** (joined with `products_types` → `"Raspberry - Grade A"`) |
| `products` | `product_type`, `product_category` | `products_types`, `products_categories` | `id` | N:1 | Grade (`Grade A`, `Grade B`, `Crumble`, `Puree`) & Category |
| `orders` | `contract`, `customer_id`, `location`, `order_status` | `contracts`, `customers`, `location_tables`, `order_statuses` | `id` | N:1 | Production Orders (`order_status IN [2,3,4,6,7]`) |
| `orders_items` | `order_id`, `product`, `quantity_type` | `orders`, `products`, `quantity_types` | `id` | N:1 | Line items of an Order |
| `contracts` | `product`, `customer`, `status` | `products`, `customers`, `contracts_statuses` | `id` | N:1 | Product variant contracted to customer |
| `supply_chains_packaging_list_contents` | `supply_chains_packaging_header_id` | `supply_chains_packaging_list_headers` | `id` | N:1 | Parent shipment / packing list header |
| `supply_chains_packaging_list_contents` | `product`, `item_location`, `production_output_pallet_id` | `products`, `location_tables`, `productions_outputs` | `id` | N:1 | Deducts shipped weight from **Production Stocks** & **Daily Report Sec 5** |
| **All Production Tables** | `created_by`, `updated_by` | `users` | `id` | N:1 | Audit trail (`first_name`, `last_name`) |

---

### 2.2 Polymorphic Joins (One Field → Multiple Parent Tables!)

| Table & Field | Discriminator | Target Table & Condition | Where Used |
|---|---|---|---|
| `productions_feeds.palletesation_id` | `feed_type = 'raw'` | `raw_material_palletisations.id` (`RM...` barcode) → `raw_materials.id` | Feed Scanner, Feed Listing/GroupBy, Daily Report Sec 2, RM Stock Deduction |
| `productions_feeds.palletesation_id` | `feed_type = 'semifinish'` | `productions_outputs.id` (`PP...` barcode, `total_output_type = 'Semi Finished'`) | Feed Scanner, Feed Listing/GroupBy, Daily Report Sec 3 (`Processed Material`) |
| `productions_feeds.palletesation_id` | `type = 'return'` *(Season 2 legacy)* | `productions_outputs_two_seasons.id` (`pallet_type = 5`) | Legacy Season 2 Return pallets |
| `productions_outputs.packaging_type` | *(Ambiguous — no discriminator!)* | `consumables.id` (in `packagetype()` / Daily Report Sec 3 `kg`) **vs** `consumables_suppliers.id` (in `package_type()` / `packaging_type_title()`) | **Reference Schema Bug** — must be unified in `FFIERP-main`! |

---

### 2.3 Exclusion Anti-Joins (`NOT IN` — Dynamic Stock Deduction & Duplicate Locks)

These anti-joins are the **backbone of inventory accuracy** across Production:

| Consumer Query | Left Table | Excluded Set (`NOT IN`) | Business Effect |
|---|---|---|---|
| **RM Stock Listing / GroupBy / Excel / Daily Report Sec 1** | `raw_materials_stocks.palletesation_id` (and auto-stock `raw_material_palletisations.id >= 2026-04-30`) | `productions_feeds.palletesation_id WHERE feed_type = 'raw'` | Consuming an RM pallet in Production Feed **instantly removes it from RM Stock** without deleting the stock row. |
| **RM Stock Remaining Pallets Picker** (`listingpalletesationRemainingsStocks`) | `raw_material_palletisations.id` (`created_at >= 2026-03-26`) | `raw_materials_stocks.palletesation_id` **AND** `productions_feeds.palletesation_id (feed_type = 'raw')` | Picker shows only RM pallets that are neither already in RM Stock nor already consumed. |
| **Production Feed Remaining Pallets Picker** (`listingpalletesationRemainings`) | `raw_material_palletisations.id` **UNION** `productions_outputs.id (Semi Finished)` | `productions_feeds.palletesation_id` (matching `feed_type = 'raw'` or `'semifinish'`) | Blocks re-selecting already-consumed RM or Semi-Finished pallets. |
| **RM Stock Barcode Scanner** (`RawMaterialStockController::scanBarcode`) | `raw_material_palletisations.barcode` (`RM...`) | Rejects if in `productions_feeds` (`raw`) **OR** in `raw_materials_stocks` (`raw`) | Prevents putting a consumed pallet back into RM Stock or double-scanning into RM Stock. |
| **Production Feed Barcode Scanner** (`ProductionFeedController::scanBarcode`) | `RM...` or `PP...` barcode | Rejects if already in `productions_feeds` (matching `feed_type`) | Guarantees every pallet is fed into the processing line **at most once**. |

---

### 2.4 Composite Operational-Key Joins (No Foreign Key — Joined by Shift / Station / Product!)

Most analytical & reporting modules do **NOT** join by row ID — they correlate tables using a **composite operational key**:

| Module / Section | Tables Correlated | Exact Join Keys | Critical Scope Notes |
|---|---|---|---|
| **Daily Report Auto-Discovery** (`dailyReportsListing`) | `productions_outputs` + `productions_outputs_items` + `products` → `production_daily_reports` | `(shift_date, shift, location, productname)` | Only shifts with ≥ 1 `productions_outputs` item generate a report. |
| **Daily Report Sec 1 — RM Received** | `raw_materials` + `raw_material_palletisations` | `(shift_date, location, product)` + `used = 1` | **NO `shift` filter!** Sums full-day reception at that station. |
| **Daily Report Sec 1 — RM in Stock** | `raw_materials_stocks` − `productions_feeds` | `(shift_date, shift, location, product)` | Snapshotted on 1st open (`rm_stock_update_* = 1`), then manually overridable. |
| **Daily Report Sec 2 — Per-Lot RM vs Semi-Finished** | `productions_feeds (raw)` + `raw_material_palletisations` + `raw_materials` + `suppliers` ↔ `productions_outputs (Semi Finished)` + `productions_outputs_items` | `(shift_date, shift, location, product)` **+** **`poi.lot_number LIKE '%rm.lot_number%'`** | **String-based lot join!** No `raw_material_id` FK on `productions_outputs_items`. |
| **Daily Report Sec 3 — Semi-Finished Fed vs Finished Packed** | `productions_feeds (semifinish)` + `productions_outputs` ↔ `productions_outputs (Finished)` + `consumables` | `(shift_date, shift, location, product)` + grade suffix (`%- Grade A/B/Crumble/Puree`) | Left uses `po.total_net_weight`; right uses **`SUM(boxes) × packagetype.kg`**. |
| **Daily Report Sec 5 & Production Stocks** | `productions_outputs_items (output_type = 1)` ↔ `supply_chains_packaging_list_contents` | `(location == c.item_location, CONCAT(p.name, ' - ', pt.title))` + `c.id != 1` | **NO `shift_date` / `shift` filter!** Season-cumulative finished stock. *(Shipments missing season filter in reference code!)* |
| **Dashboard Daily Report** (`ProductionOutputController::dailyReports*`) | `productions_outputs` ↔ `raw_materials` ↔ `productions_feeds` | `raw_materials`: `(shift_date, location, product_name)` **(no shift!)**; `feeds` & `outputs`: `(shift_date, shift, location, product)` | `raw_materials` uses `CASE WHEN id > 357 THEN grade_a_bl_weight + grade_b_bl_weight ELSE net_weight END`. |

---

## 3. The 6 Most Dangerous Structural Traps in the Reference Schema

Before writing any code in `FFIERP-main`, understand these **6 traps** discovered across the joins:

### Trap 1: Base Product vs Product Variant Inconsistency
The single biggest join friction in `frozen-fruits-backend` is that **`products.id` means two different things depending on the table**:
- **`raw_materials`, `raw_material_palletisations`, `raw_materials_stocks`, `productions_feeds`**: store the **Base Product** (`Raspberry`) + a separate Grade field (`type = 1/2/3` or `product_type = 'Grade A' | 'Grade B' | 'Puree' | 'Crumble'`).
- **`productions_outputs_items`, `productions_stocks`, `orders`/`contracts`, `supply_chains_packaging_list_contents`**: store the **Variant Product** (`products.id` joined to `products_types.id` → `"Raspberry - Grade A"`).
- **`productions_outputs.prodcut_name`** (typo column!) & **`production_daily_reports.productname`**: bridge the two worlds using fragile SQL `LIKE '%Raspberry%'`, `LIKE '%- Grade A'`, and `CONCAT(p.name, ' - ', pt.title)`!

### Trap 2: Fragile `lot_number` String Traceability
`productions_outputs_items` has **no `raw_material_id` FK** — Daily Report Section 2 matches Semi-Finished output back to Raw Material lots via `LIKE '%{lot_number}%'`. Any extra space, dash/dot typo, or partial lot number silently drops output weight out of per-lot yields!

### Trap 3: `output_type` vs `total_output_type` vs `product_type` vs `type`
Grade & stage terminology changes column name and data type in every table:
- `raw_material_palletisations.type`: integer `1` (`Grade A`), `2` (`Grade B`), `3` (`Grade A+`)
- `raw_materials_stocks.product_type` & `productions_feeds.product_type`: string `'Grade A'`, `'Grade B'`, `'Grade A+'`, `'Puree'`, `'Crumble'`
- `productions_outputs.total_output_type`: string `'Finished'` or `'Semi Finished'`
- `productions_outputs_items.output_type`: integer `1` (`Finished`) or `2` (`Semi Finished`)

### Trap 4: Comma-Separated Foreign Keys (`FIND_IN_SET`)
`supply_chains_packaging_list_headers.order` stores comma-separated Order IDs (`"12, 15, 19"`), requiring `FIND_IN_SET` or `explode()` joins instead of a normalized array / junction table.

### Trap 5: Inconsistent Column Names Across Controllers & Migrations
- `productions_outputs.prodcut_name` (misspelled `prodcut`)
- `productions_outputs_items.product` (used by `ProductionOutputController`) vs `productions_outputs_items.product_id` (used by `DailyProductionReportController::dailyReportsListing` & Section 5!)
- `productions_feeds.feed_type` (Season 1) vs `productions_feeds_two_seasons.type` (Season 2)
- `productions_feeds.palletesation` (`"123-raw"`) vs `productions_feeds.palletesation_id` (`123`)

### Trap 6: Season Table Duplication (`_two_seasons`) Breaking Cross-Module Joins
Because Laravel duplicated every table for Season 2 (`_two_seasons`), multiple controllers (`RawMaterialStockController`, `ProductionFeedController::scanBarcode`, `DailyProductionReportController`, `ProductionOutputController::productionStocks`) forgot to implement the Season 2 branch or accidentally joined a Season 2 table to a Season 1 table!

---

## 4. `FFIERP-main` Firestore Audit — Existing Collections & Missing Join Bridges

Direct audit of `FFIERP-main`'s current Firestore collections used across Production & Supply Chain:

| Logical Entity | Reference Laravel Table(s) | Current `FFIERP-main` Firestore Collection | Current Status & Join Gaps in `FFIERP-main` |
|---|---|---|---|
| **Seasons** | `settings_seasons` | `seasons` | Exists (`SeasonContext`), **but `production_daily_reports`, `production_inventories`, `production_feeds` do not consistently write/filter `season_id`**. |
| **Locations / Stations** | `location_tables` | `processing_lines` | Exists (has `locationTag`). Must be the **single source of truth** for `locationId` across ALL Production modules & Packing Lists. |
| **Suppliers** | `suppliers` | `procurement_suppliers` *(vs `suppliers` / `supply_chain_suppliers`)* | **Naming split!** Standardize Raw Material supplier FK on `procurement_suppliers` (`supplierId`). |
| **Farms** | `farmers`, `small_farms` | `main_farms`, `small_farms` | Exists (`main_farms` has `farmTag`). |
| **Products** | `products` + `products_types` | `products` | Must standardize **`productId` (variant)** + **`baseProductId` / `baseProductName`** + **`grade`** so RM, Feeds, Output, Daily Report, Stocks, and Packing Lists join cleanly without `LIKE`. |
| **Production Orders** | `orders` + `orders_items` + `contracts` | `orders` | Exists (`status`: `Confirmed`, `In Process`, `Finished`). Linked from `production_output.orderPoId` and `packingLists.orderId`. |
| **Raw Materials & Pallets** | `raw_materials` + `raw_material_palletisations` | `raw_materials` + `palletizations` | Exists! Pallets carry `rawMaterialId`, `barcode` (`RM...`), `lotNumber`, `type` (grade), `netWeight`, `used`. |
| **RM Stock** | `raw_materials_stocks` | *(Missing — 404!)* | Sidebar & permission (`production.rm-stock`) exist, **collection & pages missing**. |
| **Production Feeds** | `productions_feeds` | `production_feeds` | Exists, but needs unified `feedType: 'raw' \| 'semifinish'`, `palletizationId` / `sourceOutputId`, `productId`, `grade`, `shiftDate`, `shift`, `season_id`. |
| **Production Output** | `productions_outputs` + `productions_outputs_items` | `production_output` | Exists, **but still uses legacy `palletisationType: 'Final product' / 'Reste' / 'Out Of Program'`** instead of **`outputType: 'Finished' \| 'Semi Finished'`** + `packagingWeightKg` + `rawMaterialIds[]`! |
| **Daily Reports** | `production_daily_reports` | `production_daily_reports` | Exists, **but built on legacy Avocado/Caliber model** (missing `product` dimension & 6-section Rapport Journalier). |
| **Production Stocks** | `productions_stocks` | `production_inventories` *(wrong model!)* | Currently legacy Weekly Tomato/Avocado balance sheet; needs live Finished Stock + `production_stock_reconciliations`. |
| **Packing Lists** | `supply_chains_packaging_list_headers` + `contents` | `packingLists` | Exists (`orderId`, `season_id`, `items[].productId`, `items[].netWeight`, `items[].pallet`), **but `items[]` is missing `itemLocationId`**, which is REQUIRED to deduct shipped weight per station in **Production Stocks** & **Daily Report Sec 5**! |

---

## 5. Canonical Shared Key Contract for `FFIERP-main` (Design Standard)

To guarantee **zero broken joins, zero string hacks, and 100% live reconciliation** across ALL Production modules in `FFIERP-main`, enforce these **7 universal fields** on every Production & Packing List document:

```ts
// Shared Operational & Relational Join Contract across all Production collections
export interface ProductionJoinKeys {
  // 1. Season isolation (mandatory on EVERY collection!)
  season_id: string;

  // 2. Unified Operational Shift (07:30–19:30 = Shift 1; 19:31–07:29 = Shift 2, -1 day after midnight)
  dateTime: string;             // ISO or 'YYYY-MM-DD HH:mm:ss'
  shiftDate: string;            // 'YYYY-MM-DD'
  shift: 1 | 2;

  // 3. Station / Processing Line (FK -> processing_lines.id)
  locationId: string;
  locationName: string;

  // 4. Unified Dual-Level Product Keys (eliminates ALL LIKE/CONCAT string joins!)
  baseProductId: string;        // e.g. Raspberry base ID
  baseProductName: string;      // e.g. 'Raspberry'
  grade: 'Grade A' | 'Grade B' | 'Grade A+' | 'Crumble' | 'Puree';
  productId: string;            // Variant ID (e.g. 'Raspberry - Grade A')
  productName: string;          // Variant display label ('Raspberry - Grade A')

  // 5. Traceability Keys (eliminates fragile LIKE '%lot_number%' joins!)
  rawMaterialId?: string;       // FK -> raw_materials.id
  lotNumber?: string;           // e.g. '01-241126A01AP-BFY'
  palletizationId?: string;     // FK -> palletizations.id (RM...)
  sourceOutputId?: string;      // FK -> production_output.id (PP... Semi Finished)
  orderId?: string;             // FK -> orders.id

  // 6. Stage & Packaging Snapshots (eliminates packaging_type ambiguity!)
  outputType?: 'Finished' | 'Semi Finished';
  packagingTypeId?: string;     // FK -> consumables.id
  packagingWeightKg?: number;   // Snapshot kg/carton at save time

  // 7. Audit Metadata
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedBy?: string;
  updatedByName?: string;
  updatedAt?: string;
}
```

### Summary of Exact Firestore Join Rules Under This Contract
1. **Raw Materials → RM Stock**: `palletizations.id` where `used === true` AND `id NOT IN production_feeds(feedType='raw').palletizationId` (either live auto-derived or joined with `raw_materials_stocks.palletizationId`).
2. **RM / Semi-Finished → Production Feed**: `production_feeds.feedType === 'raw'` joins `palletizations.id` → `raw_materials.id`; `feedType === 'semifinish'` joins `production_output.id` (`outputType === 'Semi Finished'`).
3. **Production Feed → Production Output → Daily Report Sec 2**: Joins directly on `(season_id, shiftDate, shift, locationId, baseProductId, rawMaterialId)` (with `lotNumber` fallback for legacy docs) — zero double-counting, zero typo failures!
4. **Production Output (Finished) → Daily Report Sec 3**: Groups `(season_id, shiftDate, shift, locationId, baseProductId, grade, packagingTypeId)` and computes `SUM(boxes) × packagingWeightKg` vs `production_feeds(feedType='semifinish')`.
5. **Production Output (Finished) − Packing Lists → Production Stocks & Daily Report Sec 5**: Joins `(season_id, locationId, productId)` on `production_output(outputType='Finished')` minus `packingLists.items[](itemLocationId, productId)` + deterministic `production_stock_reconciliations/{seasonId}_{locationId}_{productId}`!
6. **Production Orders ↔ Production Output ↔ Packing Lists**: Exact `orderId` join (`orders.id` = `production_output.orderId` = `packingLists.orderId`).
