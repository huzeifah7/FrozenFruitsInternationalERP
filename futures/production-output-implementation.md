# Production Output Module — Complete Business Logic, Conditions & Implementation Spec

> **Reference Repositories Analyzed**
> - Backend (Laravel): `frozen-fruits-backend` (`ProductionOutputController.php`, `ProductionsOutput.php`, `ProductionsOutputsItem.php`, `HelperController.php`, `ProductionFeedController.php`, `OrdersController.php`, `ProductionInventoryController.php`, `SupplyChainPackagingListController.php`, `FilteredProductionOut.php`, migrations, `routes/api.php`, Blade PDFs in `resources/views/export_pdf/`)
> - Frontend (React): `frozen-fruits-frontend` (`src/productionoutput/Index.jsx`, `ProductionOutputAdd.jsx`, `ProductionOutputEdit.jsx`, `ViewProductionOutput.jsx`, `ViewProductionOutputGropyBy.jsx`, `ViewProductionOutputGropyByPallet.jsx`)
> - Target Codebase Mapped: `FFIERP-main` (Next.js App Router + Firestore: `src/app/(dashboard)/production/output/**`, `src/lib/production-validation.ts`, `src/lib/export-production-output-pdf.ts`, `src/app/(dashboard)/production/feeds/add/page.tsx`)

---

## 1. Module Architecture & Data Entities

Production Output records every pallet produced at the end of processing lines. Depending on the item `output_type` (and legacy/cross-module `pallet_type`), a recorded pallet either enters **Finished Goods Stock** (`output_type = 1`) for export/shipping or becomes a re-processable **Semi-Finished** pallet (`output_type = 2`) with a scannable `CODE128` (`PPddmmyyyy-00001`) barcode label that can be fed back into a processing line via **Production Feed**.

```
RawMaterials / Suppliers / Products / Consumables / Locations / Seasons
                                 │
                                 ▼
                    productions_outputs (1 header)
                                 │
                                 ▼
                  productions_outputs_items (N rows)
                                 │
         ┌───────────────────────┼───────────────────────┐
         ▼                       ▼                       ▼
  output_type = 1         output_type = 2         All outputs
    (Finished)            (Semi Finished)        (by shift_date)
         │                       │                       │
         ▼                       ▼                       ▼
 productions_stocks       Production Feed         Daily Reports
 (Available Stock &     (scanBarcode PP...      (Grade A/B/Crumble/
  Supply Chain Shipped)  re-feeds line!)         Puree & Semi-Fin KPI)
```

### 1.1 Database / Collection Schema Mapping

#### A. Header: `productions_outputs` (Season 2 in Laravel: `productions_outputs_two_seasons`)
> **Note on exact column names in Laravel migrations/controller**: Notice two legacy misspellings in the SQL schema (`toal_lot_number` and `prodcut_name`). Clean Firestore fields should use proper spelling (`lotNumber`, `productName`).

| Laravel Column | Type | Meaning & Role | Recommended Firestore Field (`production_output`) |
|---|---|---|---|
| `id` | bigint | Primary key | Doc ID (`string`) |
| `barcode_number` | string | Auto-generated sequential pallet barcode: `PP{DDMMYYYY}-{NNNNN}` (e.g., `PP17122026-00001`) | `barcode` |
| `date_time` | datetime/string | Production timestamp (`YYYY-MM-DDTHH:mm` or `YYYY-MM-DD HH:mm:ss`) (required) | `dateTime` |
| `shift` | int | Operational shift: `1` (`07:30–19:30`) or `2` (`19:31–07:29`) (required) | `shift` |
| `shift_date` | date | Operational shift date (`YYYY-MM-DD`); rolls back `-1 day` between `00:00` and `07:29` (required) | `shiftDate` |
| `location` | int/fk | Processing Line / Station ID (`location_tables.id`) (required) | `locationId` |
| `location_name` | string | Resolved station title cached from `LocationTable` (`title`) | `locationName` |
| `packaging_type` | int/fk | Packaging consumable ID (`consumables.id` where `packaging = 1`) (required) | `packagingTypeId` |
| `packaging_name` | string | Resolved packaging name cached from `Consumable.consumable_name` | `packagingTypeName` |
| `toal_lot_number` | string | Linked Raw Material lot number selected via autocomplete (required) | `rawMaterialLotNumber` / `lotNumber` |
| `supplier` | int/fk | Resolved Supplier ID looked up from `Supplier::where('name', $supplier)->value('id')` | `supplierId` |
| `supplier_name` | string | Supplier name auto-filled from `raw_materials` -> `suppliers` by `lot_number` (required) | `supplierName` |
| `pallet_type` | int/fk | Legacy pallet classification (`3`=Final/Finished, `4`=Decay, `5`=Return, `1`=Reste); `ProductionOutputAdd.jsx` defaults to `"3"` | `palletisationType` |
| `order` | int/fk | Legacy Sales Order ID (`orders.id`) used by order/packing list & Fiche de Palette endpoints | `orderPoId` |
| `ggn_number` | string | Legacy GlobalG.A.P. Number (from customer released farms) | `ggnNumber` |
| `total_number_of_boxes` | double/int | Header sum of item `number_of_boxes` | `totalNumberOfBoxes` |
| `total_gross_weight` | double | Header sum of item `gross_weight` (KG) | `totalGrossWeight` |
| `total_net_weight` | double | Header sum of item `net_weight` (KG) | `totalNetWeight` |
| `total_output_type` | string | Pipe-delimited unique item output types: `"Finished"`, `"Semi Finished"`, or `"Finished \| Semi Finished"` | `totalOutputType` |
| `prodcut_name` | string | Pipe-delimited unique `"Product Name - Type"` across items | `productNameSummary` |
| `remark` | text | Optional free-text production note/remark | `remark` |
| `created_by` / `updated_by` | int/fk | Authenticated user IDs + `created_at` / `updated_at` timestamps | `createdBy` / `updatedBy` / `createdAt` / `updatedAt` |

#### B. Child Items: `productions_outputs_items` (Season 2 in Laravel: `productions_outputs_items_two_seasons`)
| Laravel Column | Type | Meaning & Role | Recommended Firestore Item (`items[]`) |
|---|---|---|---|
| `id` | bigint | Item primary key (used in `update` and `deleteItem/{id}`) | Optional item UUID |
| `productions_output_id` | bigint | FK to parent `productions_outputs.id` | Embedded in parent `items` array |
| `product` | int/fk | Product ID (`products.id`) | `productId` + cached `productName`, `variety`, `type` |
| `lot_number` | string | Copied from header `$request['lot_number']` on `add()` / existing-row `update()` | `lotNumber` / `rawMaterialLotNumber` |
| `calibre` | string | Fruit caliber/size (legacy / Fiche de Palette / `FFIERP-main`) | `caliber` |
| `number_of_boxes` | int | Box/crate count (digits only) | `numberOfBoxes` |
| `gross_weight` | double | Total pallet weight with boxes and wood pallet (KG) | `grossWeight` |
| `box_weight` | double | **Weight of ONE empty box** (KG) | `boxWeight` |
| `pallet_weight` | double | Weight of empty wooden/plastic pallet base (KG) | `palletWeight` |
| `net_weight` | double | Fruit net weight: `gross - (boxes * box_weight + pallet_weight)` (KG) | `netWeight` |
| `output_type` | int/string | `'1'` = `Finished`, `'2'` = `Semi Finished` | `outputType` (`"Finished"` \| `"Semi Finished"`) |

#### C. Stock Cache Table: `productions_stocks`
- Columns: `location`, `location_name`, `product`, `product_name`, `net_weight_total` (total Finished produced), `shipped` (total loaded onto Packing Lists), `available_quantity` (`net_weight_total - shipped`), `real_quantity` (manual physical inventory override), `update_date`, `updated_by`, `updated_at`.

---

## 2. All Business Logic & Conditions (Zero-Omission Specification)

### 2.1 Multi-Season Partitioning
Every backend method queries `settings_seasons` where `status = 1`:
- Computes `$season_id`, `$season_startDate = Carbon::parse($season->start)->startOfDay()`, and `$season_endDate = Carbon::parse($season->end)->endOfDay()`.
- Routes CRUD, paginated listing, group-by views, and PDF generation to:
  - `season_id == 1`: `ProductionsOutput`, `ProductionsOutputsItem`
  - `season_id == 2`: `ProductionsOutputsTwoSeason`, `ProductionsOutputsItemsTwoSeason`
- Filters listing/grouping queries by `whereBetween('created_at', [$season_startDate, $season_endDate])`.
- **Known Gaps in Reference Backend (Must Avoid in `FFIERP-main`)**:
  1. `searchLotNumber()` (`ProductionOutputController.php:2210`) and `getSupplierByLotNumber()` (`:2248`) only implement `if ($season_id == 1)` (`RawMaterial`), returning empty arrays/strings in Season 2. `FFIERP-main` must query raw materials by `season_id` regardless of season number (or across allowed seasons as needed).
  2. `dailyReports()` (`:176`), `calculateDailyReports()` (`:1130`), and `productionStocks()` (`:1921`) are hardcoded to Season 1 models (`ProductionsOutput`, `ProductionsOutputsItem`, `SupplyChainsPackagingListContent`) even though `productionStocks()` returns Season 2 buckets cleanly from `ProductionsStock`. All stock & report aggregations must be season-aware.

### 2.2 Permissions & Role Location Lock (Access Control)
- Frontend module ID is **`51`** (`FindModuleById(51)`):
  - `permission.list === 1`: access listing, tabs, Excel export, View page, Print Pallet Label.
  - `permission.add === 1`: render `+` Add button on listing and unlock `ProductionOutputAdd`.
  - `permission.update === 1`: render `Edit` row action and button on View page.
  - `permission.delete === 1`: render `Delete` row action.
- **Role-Based Location Lock (`ProductionOutputAdd.jsx:340-351`)**:
  - Reads `user_location` and `role_id` from user session.
  - If `role_id == 0` (station operator): filters location dropdown options to `item.value == user_location` only, and defaults `location` to `user_location`.
  - If `role_id != 0` (admin/manager): displays all loading locations from `/helpers/loading-locations` while defaulting `location` to `user_location`.
  - Note: In `ProductionOutputEdit.jsx`, the location dropdown is not filtered by `role_id == 0`.

### 2.3 Operational Shift & `shift_date` Calculation (Factory Day Rule)
In both `ProductionOutputAdd.jsx` (`getInitialShiftAndDate` + `customHandleDateShift`) and `ProductionFeedController.php`, the factory day runs **`07:30` to `07:29`**:
Given `date_time` (`YYYY-MM-DDTHH:MM` or `YYYY-MM-DD HH:MM`), calculate `totalMinutes = hour * 60 + minute`:
1. **`07:30 – 19:30`** (`450 <= totalMinutes <= 1170`):
   - `shift = "1"`
   - `shift_date = datePart` (same calendar date)
2. **`19:31 – 23:59`** (`totalMinutes >= 1171` / `> 1170`):
   - `shift = "2"`
   - `shift_date = datePart` (same calendar date)
3. **`00:00 – 07:29`** (`totalMinutes <= 449`):
   - `shift = "2"`
   - `shift_date = datePart - 1 day` (`YYYY-MM-DD`)

- Recomputed automatically on initial load (using local current timestamp) and every time `date_time` changes.
- Both `shift` (`input[type="number"] min=1 max=2` on Add; digits-only `onKeyPress` on Edit) and `shift_date` (`input[type="date"]`) remain manually editable.

### 2.4 Sequential Barcode Generation (`PPddmmyyyy-NNNNN`)
In `ProductionOutputController::add()` (`:3052-3086`):
- Triggered only when `empty($request['id'])` (new output creation).
- Queries the last row (`orderBy('id', 'DESC')->first()`) in the active season's outputs table.
- If no previous records exist:
  - `barcode_number = "PP" . date('dmY') . '-00001'` (e.g., `PP17122026-00001`).
- If a previous record exists:
  - Takes `$number = $ex_raw['barcode_number']`, applies PHP string increment `++$number` (which increments the trailing digits `00001 -> 00002`, keeping zero-padding), splits by `"-"`, and builds:
  - `"PP" . date('dmY') . '-' . explode("-", $number)[1]`.
  - **Key behavior**: Today's `DDMMYYYY` refreshes daily, while the numeric counter after `-` is globally continuous across all dates.
- **Transaction Safety Recommendation (`FFIERP-main`)**: Instead of reading `orderBy('id', 'DESC')` (race condition if two lines save at once), use a Firestore `runTransaction` counter document (`metadata/production_output_counter`).

### 2.5 Form Header Fields, Lot Search & Supplier Auto-Fill
1. **Backend Required Validation** (`add()` lines `3035-3038`, `update()` lines `3448-3454`):
   - Required fields returning `422` validation errors if missing:
     - `date_time`
     - `shift`
     - `shift_date`
     - `location`
     - `packaging_type`
     - `lot_number`
     - `supplier`
2. **Packaging Type Dropdown**:
   - Loaded from `/helpers/production_types_consumable` -> `Consumable::where('packaging', 1)->get()`.
   - Displays `consumable_name`. On save, backend stores `packaging_type` (consumable ID) and caches `packaging_name = Consumable::where('id', $packaging_type)->first()->consumable_name ?? ''`.
3. **Lot Number Autocomplete (`searchLotNumber`)**:
   - User types in `lot_number` text field (`autoComplete="off"`).
   - If `value.length >= 3`: 500ms debounced call to `POST /production-output/search-lot-numbers` with `{ search: value }`.
   - Backend converts dots to dashes (`str_replace(".", "-", $search)`) and searches `RawMaterial::where('lot_number', 'LIKE', '%'.$search.'%')`.
   - If `< 3` chars: clears dropdown suggestions (`lotNumberOptions = []`).
   - If `value` becomes empty: clears `supplier = ""`.
4. **Supplier Auto-Fill (`getSupplierByLotNumber`)**:
   - Triggered when clicking a lot suggestion OR on `lot_number` `onBlur` (with 200ms timeout so suggestion click registers first) if `value.length >= 3`.
   - Calls `POST /production-output/get-supplier-by-lot` with `{ lot_number }`.
   - Backend joins `raw_materials` with `suppliers` (`suppliers.id = raw_materials.supplier`) where `raw_materials.lot_number = $lot_number`, returning `suppliers.name`.
   - Frontend writes supplier name into **`supplier` (`readOnly`)**.
   - On save, backend saves both `supplier_name` (string from `$request['supplier']`) and `supplier` (ID looked up by `Supplier::where('name', $request['supplier'])->value('id')`).

### 2.6 Production Items & Net Weight Calculation Rules
1. **Product List**:
   - Loaded via `/products/listing-category-type` -> displays `productname` (`Product - Type` or `Product - Category - Type`).
2. **Output Type Selector** (`outputType`):
   - `'2'` -> `"Semi Finished"`
   - `'1'` -> `"Finished"`
3. **Field Keystroke Validation**:
   - `number_of_boxes`: integer digits only (`/^[0-9]$/`).
   - `gross_weight`, `box_weight`, `pallet_weight`, `net_weight`: decimal digits only (`/^[0-9.]$/`, max 1 decimal point).
4. **Net Weight Formula** (`ProductionOutputAdd.jsx` & `ProductionOutputEdit.jsx`):
   Triggered on `onChange` of **any** of the 4 weight/count inputs (`number_of_boxes`, `gross_weight`, `box_weight`, `pallet_weight`):
   $$\text{net\_weight} = \left(\text{gross\_weight} - (\text{number\_of\_boxes} \times \text{box\_weight} + \text{pallet\_weight})\right).\text{toFixed}(1)$$
   - `box_weight` represents the tare weight of **a single box**, multiplied by `number_of_boxes`.
   - `pallet_weight` represents the empty base pallet tare weight.
   - Missing/empty fields parse as `0`.
   - `net_weight` field itself stays manually editable via `formik.handleChange`.

### 2.7 Header Rollup & Child Persistence (`add()` vs `update()` vs `delete()`)
- **On `add()`**:
  1. Saves header first (`date_time`, `shift_date`, `shift`, `toal_lot_number`, `location`, `location_name`, `supplier_name`, `supplier`, `packaging_type`, `packaging_name`, `remark`, `created_by`).
  2. If `contents` present: deletes any existing child items for `$production->id`, loops `contents[]`, inserts each row (`output_type`, `lot_number` = header `$request['lot_number']`, `product`, `number_of_boxes`, `box_weight`, `pallet_weight`, `gross_weight`, `net_weight`).
  3. Aggregates totals back onto header:
     - `total_net_weight = SUM(net_weight)`
     - `total_gross_weight = SUM(gross_weight)`
     - `total_number_of_boxes = SUM(number_of_boxes)`
     - `total_output_type = implode(" | ", array_unique(['Finished'|'Semi Finished']))`
     - `prodcut_name = implode(" | ", array_unique(['{product.name} - {product.type.title}']))`
- **On `update()` (`:3442-3673`)**:
  1. Same required validation as `add()`, finds record by `$request['id']`, updates header + sets `updated_by`.
  2. Loops `contents[]`:
     - If `$item['id']` exists: updates existing `ProductionsOutputsItem` row (including `box_weight`, `pallet_weight`, and `lot_number = $request['lot_number']`).
     - If `$item['id']` missing: creates a new item row.
       > **Bug in Reference `update()` (`:3552-3561`)**: The `else` branch for newly added items during `update()` omits `box_weight` and `pallet_weight`, and uses `$item['lot_number']` instead of `$request['lot_number']`! In addition, neither `ProductionOutputAdd.jsx` nor `ProductionOutputEdit.jsx` renders `+` / `-` FieldArray buttons in the UI (though `FieldArray` wrapper and backend `deleteItem/{id}` exist). In `FFIERP-main`, support full multi-row `useFieldArray` add/remove while saving all tare fields uniformly.
  3. Recomputes and updates header `total_net_weight`, `total_gross_weight`, `total_number_of_boxes`, `total_output_type`, `prodcut_name`.
- **On `delete($id)` (`:3675-3708`)**:
  - Deletes header from `productions_outputs` (or `_two_seasons`) AND deletes all child rows in `productions_outputs_items` (`_two_seasons`) where `productions_output_id == $id`.
- **On `deleteItem($itemId)` (`:3709-3739`)**:
  - Deletes a single item row by ID (note: in reference backend, does NOT automatically recalculate parent header totals unless `update()` is called afterward!).

### 2.8 Quick Semi-Finished Label Print vs Standard Submit Flow
1. **Standard Submit (`Add Production Output` button, `formik.onSubmit`)**:
   - Sends `POST /production-output/add`.
   - If `response.data.data.production.total_output_type == 'Semi Finished'`, calls `handleDownload(production)` (thermal barcode popup).
   - Fetches PDF blob from `GET /production-output/pdf/{productions_output_id}`, downloads `{barcode_number}.pdf`.
   - Redirects to `/production-output` after `1000ms`.
2. **Inline Print Button on Semi-Finished Rows (`output_type == '2'`) (`handleSemiFinishedClick(index)`)**:
   - Displayed next to the `Output Type` dropdown on Add & Edit forms.
   - Pre-flight client validation:
     - `!currentRow.product` -> `"Please select a product"`
     - `!currentRow.number_of_boxes || currentRow.number_of_boxes <= 0` -> `"Please enter number of boxes"`
     - `!currentRow.gross_weight || currentRow.gross_weight <= 0` -> `"Please enter gross weight"`
   - Confirmation dialog: `window.confirm("Submit this production output?")`.
   - Calls `POST /production-output/add`, stores `id` in Formik, opens thermal popup `handleDownload(...)`, triggers PDF download (`/production-output/pdf/{id}`), resets form after `1500ms` **preserving `location` and `packaging_type` while recalculating current `date_time`, `shift`, `shift_date`**, and redirects to `/production-output` after `1000ms`.
3. **Thermal Label Engine Differences**:
   - `Index.jsx` & `ViewProductionOutput.jsx` & `ViewProductionOutputGropyBy.jsx` use **`bwip-js`** (synchronous `<canvas>` to PNG Data URL, `bcid: 'code128'`, `scale: 4`, `height: 20`, `includetext: true`, `textxalign: 'center'`, `textsize: 14`, `paddingwidth: 10`, `paddingheight: 5`, `printWindow.onload` -> `focus() + print() + close()`).
   - `ProductionOutputAdd.jsx` & `ProductionOutputEdit.jsx` render `<BarcodeComponent>` with `react-barcode` (`createRoot`) inside a hidden div (`width: 3, height: 100, margin: 10`) after an `800ms` `setTimeout`. **`bwip-js` synchronous canvas rendering is superior and eliminates blank-barcode print race conditions.**

---

## 3. Listing Tabs, Filtering, Sorting & Exports

### 3.1 Four Listing Tabs (`Index.jsx`) & Server Pagination
- **Global Filter State**: `start_date`, `end_date`, `location`, `shift` (`1` | `2`), `product` (filtered via `prodcut_name LIKE %product%` or in Daily/Stock queries).
- **LocalStorage State Persistence** (`Index.jsx:57-83`):
  - Keys: `tablePagination` (`{ pageIndex: 0, pageSize: 50 }`), `tableSorting`, `tableColumnFilters` automatically synced to `localStorage`.
- **Tab 1 — Group By Shift Date And Location** (`POST /production-output/fetchGroupByShiftDateData`):
  - Joins `productions_outputs` + `productions_outputs_items`, groups by `(shift_date, location)`, calculates `SUM(net_weight) as total_net_weight` and `SUM(number_of_boxes) as total_boxes`, ordered by `shift_date DESC`.
  - Clicking `Shift Date` or `Location` navigates to `/production-output-groupby/{shift_date}_{location}` (`GET /production-output/listing-groupby-all/{id}`).
- **Tab 2 — Productions Output (Default Active)** (`POST /production-output/fetchProductionsOutputDataPagination`):
  - Server-side `search` (global across barcode, date_time, shift, shift_date, totals, location_name, total_output_type, packaging_name, createdby/updatedby full name — note reference typo `product_name` instead of `prodcut_name` in global search!), `filters` (per-column switch statement), `sorting`, `page`, `pageSize` (default `50`).
- **Tab 3 — Finished Productions Output** (`POST /production-output/fetchProductionsOutputDatafinished`):
  - Filters `where('total_output_type', 'Finished')` + season window + optional header filters.
- **Tab 4 — Semi Finished Productions Output** (`POST /production-output/fetchProductionsOutputDataSemifinished`):
  - Filters `where('total_output_type', 'Semi Finished')` + season window + optional header filters.

### 3.2 Row Action Menu Rules (`Index.jsx:1285-1316`)
For every row across All, Finished, Semi-Finished, and Group-By-Shift-Date listings:
1. `permission.list === 1 && row.original.total_output_type === 'Finished'` -> **Print Pallet Label**: downloads `GET /production-output/pdf/{id}` as `Pallet Label - {barcode_number}.pdf`.
2. `permission.list === 1 && row.original.total_output_type === 'Semi Finished'` -> **Print Pallet Label**: calls `GET /production-output/view/{id}` and opens thermal `bwip-js` `CODE128` print popup (`Semi Finished Output Details`).
3. `permission.update === 1` -> **Edit**: `/production-output-edit/{id}`.
4. `permission.delete === 1` -> **Delete**: SweetAlert2 confirmation -> `GET /production-output/delete/{id}`.

### 3.3 Excel Export & PDF Templates
1. **Excel Export (`GET /production-output/listing-excel` -> `FilteredProductionOut.php`)**:
   - Supports filters: `shift`, `start_date`/`end_date`, `location`, `product`.
   - 12 Landscape A4 auto-sized columns: `Barcode Number`, `Lot Number`, `Supplier`, `Product`, `Output Type`, `Date Time`, `Shift`, `Shift Date`, `Net Weight`, `Number Of Boxes`, `Package Type`, `Location`.
   - *Reference Bug*: Line `2765` outputs `($report['packaging_type'] == 1) ? '10 KG' : '20 KG'` instead of `$report['packaging_name']`. Use real `packagingTypeName` in `FFIERP-main`.
2. **PDF 1 — Standard Output PDF (`GET /production-output/pdf/{id}` -> `production_output_pdf.blade.php`)**:
   - Header table: Barcode, Date, Shift, Shift Date, Location.
   - **Conditional Regulatory Numbers** (`@if($production['outputtype'] == 1)` i.e., `Finished` first item): prints `N° Exportateur`, `N° station`, and `N° ONSSA` from `location_name` (`LocationTable`).
   - Remaining header: Packaging Type (`consumable_name`), Lot Number (`toal_lot_number`), Supplier (`supplier_name`).
   - Items table: Product, Number Of Boxes, Gross Weight (KG), Boxes weight (KG), Pallets Weight (KG), Net Weight (KG), Output Type (`Finished` | `Semi Finished`).
3. **PDF 2 — Legacy Fiche de Palette (`GET /production_output-fiche-de-pallete/pdf/{id}` -> `production_output_fiche_de_allete.blade.php`)**:
   - Builds export lot string dynamically from order's last 3 digits + earliest pallet `shift_date` (`DDMM`) + customer's released farm `farm_codification` + `YY`, plus `numero_de_station` from `customer_locations`, Origin `"Morocco"`, PO Number, Package Type, and item Caliber/Product/Lot/Boxes/Net/Gross.
4. **PDF 3 — Legacy Pallet Label (`GET /production-output-pallet-label/pdf/{id}` -> `production_output_pdf_pallet_label.blade.php`)**:
   - Prints Barcode, Date, Shift, Shift Date, Location, Palletisation Type, Order PO, Packaging Type, Remark.

---

## 4. Cross-Module Integrations (How Production Output Drives Downstream Modules)

| Downstream Module | Filter / Trigger Rule | Exact Formula / Logic in Reference Repo |
|---|---|---|
| **1. Production Feed (`ProductionFeedController::scanBarcode`)** | Scanned barcode does **NOT** start with `'RM'` | Looks up `ProductionsOutput::where('total_output_type', 'Semi Finished')->where('barcode_number', $barcode)`. Prevents duplicate scans via `productions_feeds.feed_type == 'semifinish'` + `palletesation_id == $output->id`. Inserts feed row with `palletesation = "{id}-semifinished"`, `quantity_processed = total_net_weight`, `product_type = explode(" - ", $prodcut_name)[1]`, `product = firstItem.product`, `location = output.location`, and current `07:30–19:30` / `19:31–07:29` `shift` & `shift_date`. |
| **2. Finished Goods Stock (`productionStocks` & `fetchGroupByPalletTypeData`)** | `productions_outputs_items.output_type == 1` (`Finished` ONLY) | Sums `net_weight` grouped by `(location, product)`. `fetchGroupByPalletTypeData` subtracts `shipped` = `SUM(orders.quantity)` where `order_status IN [6, 7]`. `productionStocks` subtracts `shipped` = `SUM(supply_chains_packaging_list_contents.net_weight)` (`c.item_location == location`, `c.id != 1`, with legacy adjustment `-6940` for `loc=4, prod=8`), rebuilds `productions_stocks` cache preserving manual `real_quantity` & `update_date` (`updateStock`), and partitions response into Location 6 (`Berries For You`), 7 (`Dirafrost`), 4 (`Mondial Berry`). |
| **3. Daily Production Reports & Dashboard Boxes (`dailyReports`, `calculateDailyReports`, `productionDashboardBoxes`)** | `shift_date`, `location`, `shift`, `product` | Compares RM reception BL net weight + Production Feed `quantity_processed` against Production Output totals. `dailyReports` splits `Finished` output by product type suffix (`%- Grade A`, `%- Grade B`, `%- Crumble`, `%- Puree`) separately from `total_output_type == 'Semi Finished'`. `calculateDailyReports` pivots `output_type = 1` (`finished`) and `output_type = 2` (`semi_finished`) against `SUM(quantity_processed)`. |
| **4. Production Inventory Weekly Report (`ProductionInventoryController::ListingWeekly`)** | Header `pallet_type` codes (`3`, `4`, `5`, `1`) | Sums `items.net_weight` by `date_time` window for `pallet_type = 3` (Finished products), `4` (Decay products), `5` (Return products), and `1` (Reste products). |
| **5. Orders & Supply Chain Packing List (`OrdersController::productionOutitems`)** | Header `order == $orderId && pallet_type == 3` | Lists pallets attached to a sales order and recalculates carton net weight: if product matches `/Usage Industriel/`, uses `item.net_weight`; else uses `number_of_boxes * cartonKg` (`4`, `10`, `14`, or `16` kg matched via regex on packaging name). |

---

## 5. Gap Analysis vs. Existing `FFIERP-main` & Implementation Blueprint

Comparing the existing Next.js/Firestore implementation in `FFIERP-main` (`src/app/(dashboard)/production/output/*`, `src/lib/production-validation.ts`, `src/lib/export-production-output-pdf.ts`, `src/app/(dashboard)/production/feeds/add/page.tsx`) against the reference system reveals **two distinct operational models** plus **9 concrete discrepancies** to align:

| Area | Current `FFIERP-main` Behavior | Reference Repo Behavior | Action / Integration Blueprint |
|---|---|---|---|
| **1. Output Type vs Palletisation Type** | Uses 7 `palletisationType` values (`Final product`, `Reste`, `Out Of Program`, `decay`, `Return`, `Small caliber`, `Local Market`) with Sales Order (`orderPoId`), `ggnNumber`, `caliber`, and `tare`. | Item-level `output_type`: **`1 = Finished` vs `2 = Semi Finished`** (with header `pallet_type` defaulted `3`). Allows mixed or single-type items and drives `Finished`/`Semi Finished` tabs + Semi-Finished barcode rescan. | **Reconcile clearly**: Add explicit `outputType` (`Finished` \| `Semi Finished`) per item (or derive/map cleanly from `palletisationType`, e.g., `Return` / `Reste` <-> `Semi Finished` vs `Final product` <-> `Finished`) and support `Finished` / `Semi Finished` listing tabs if operators classify by `output_type`. |
| **2. Raw Material Lot Autocomplete & Supplier Autofill** | Has manual text inputs `lotNumber` + `rawMaterialLotNumber` (no RM lookup, no supplier autofill; instead auto-fills customer `lotNumber` from earliest `production_output` matching same Order & Product Category+Type). | Live debounced (`500ms`, `>=3 chars`, `.` -> `-`) autocomplete against `raw_materials.lot_number` + automatic read-only `supplier` lookup from `suppliers`. | Add RM Lot Number searchable selector (filtered by active/allowed seasons) that auto-populates `supplierId` / `supplierName`, while preserving PO Lot lookup when `Final product` order mode is active. |
| **3. Box Weight + Pallet Weight Tare Formula** | Single header `tare` (Kg), `netWeight = Math.max(0, Math.round(gross - numTare))`, inherited from first pallet of same PO; validates box count & tare matrix (`production-validation.ts`). | Per-item `number_of_boxes`, `gross_weight`, **`box_weight` (per single box)**, and **`pallet_weight`**, computing `net_weight = (gross - (boxes * box_weight + pallet_weight)).toFixed(1)` live. | Support per-item `boxWeight` (per unit) and `palletWeight` (or auto-fill `tare = boxes * boxWeight + palletWeight`) so box-level weight variations never require guessing total tare manually. |
| **4. Shift Boundaries & Midnight Rollback (`-1 Day`)** | Hardcoded windows `8.5..19` -> Shift 1, `20.5..24` & `0..7` -> Shift 2 (`-1 day`), leaving gaps **`07:01–08:29`** and **`19:01–20:29`** blank (`newShift = ''`)! (`output/add/page.tsx:308-317`). | Continuous zero-gap factory windows: **`07:30–19:30`** = Shift 1 (same day), **`19:31–23:59`** = Shift 2 (same day), **`00:00–07:29`** = Shift 2 (`shift_date - 1 day`). | Fix `output/add/page.tsx` shift boundary logic to match `07:30–19:30` / `19:31–07:29` so no timestamp falls into an empty shift gap! |
| **5. Role-Based Location Lock & Season Partitioning** | Auto-selects `profile.locationId` on Add (`output/add/page.tsx:432`), but does **not** lock non-admin operators (`role_id == 0`) from changing location, and listing page (`output/page.tsx:87-90`) loads ALL seasons without filtering `seasonId`! | `role_id == 0` restricts Location selector strictly to `user_location`; every listing/stock/report query strictly filters by active season (`status = 1`). | Lock `locationId` selector when `profile.role` is non-admin operator, and filter `production_output` queries/memos by active `seasonId`. |
| **6. Barcode Format & Thermal Label Print** | Generates `PP{DDMMYYYY}-{NNNNN}` via Firestore `runTransaction` (note: uses `shiftDate \|\| dateTime` whereas reference uses today's `date('dmY')`, and resets nothing on Add — always redirects). No thermal `bwip-js` barcode popup, no inline quick print button. | Supports inline Print button on `Semi Finished` rows (`output_type == '2'`), `bwip-js` synchronous `CODE128` PNG popup + PDF download, and form reset keeping `location` + `packaging_type` for continuous station output entry. | Add `bwip-js` (or SVG/Canvas `CODE128`) thermal label print popup for Semi-Finished/Return pallets (`Print Label`), plus keep-location quick-reset option after printing. |
| **7. Multi-Item Row Totals vs Flat Display & Edit** | `output/page.tsx` flattens multi-item pallets into multiple rows (`rowId = output.id_idx`), persists nothing in `localStorage`, lacks `Semi Finished` / `Finished` tabs, and doesn't recalculate or pass `palletId` totals in Excel properly if a pallet has >1 item. Edit (`edit/client.tsx`) also lacks the `shiftDate` auto-recalculation effect or keeps `createdBy`. | Aggregates `total_net_weight`, `total_gross_weight`, `total_number_of_boxes`, `total_output_type`, `prodcut_name` on header; persists `pagination`, `sorting`, `columnFilters` in `localStorage`; shows 4 tabs (`Group By Shift Date & Location`, `All`, `Finished`, `Semi Finished`). | Precompute header totals on save (`totalNetWeight`, `totalGrossWeight`, `totalNumberOfBoxes`, `totalOutputType`), add Finished/Semi-Finished tabs + `localStorage` table state persistence, and check whether Edit keeps original `locationId` for stock counter recalc. |
| **8. Downstream `FEUILLARD` Auto-Consumption (Extra in `FFIERP-main`)** | Automatically logs an `'OUT'` movement in `stock_situations` (`sourceType: 'production_consumption'`) for `FEUILLARD` consumable (`feuillardConsumptionPerPallet`) on Add, Update, and Delete, and calls `recalculateStockCounters`. | Not present in `frozen-fruits-backend`. | **Keep** `FFIERP-main`'s `FEUILLARD` stock situation integration — ensure `delete` & `update` continue cleaning/recalculating stock counters accurately. |
| **9. Export PDF Station Regulatory Numbers** | `export-production-output-pdf.ts` outputs generic Production Output table without barcode image or station regulatory IDs (`N° Exportateur`, `N° station`, `N° ONSSA`). | `production_output_pdf.blade.php` conditionally renders `N° Exportateur`, `N° station`, and `N° ONSSA` when `outputtype == 1` (`Finished`). | Pull `nExportateur`, `numeroDeStation`, `nOnssa` from selected `processing_lines` doc onto Finished Output PDFs and embed `CODE128` barcode graphic on both A4 PDF and Thermal Label. |

---

## 6. Verification Checklist (When Ready to Implement in Code)
1. **Shift Continuity Check**: Verify timestamps `07:29`, `07:30`, `19:30`, `19:31`, and `00:15` all map cleanly without empty `shift` values and `00:00–07:29` rolls `shiftDate` back `-1 day`.
2. **Net Weight Accuracy Check**: Verify `grossWeight = 500`, `numberOfBoxes = 40`, `boxWeight = 0.5`, `palletWeight = 20` produces `netWeight = "460.0"`.
3. **Season & Location Isolation Check**: Verify active `seasonId` scopes Output listing/totals across all 4 tabs and `role == 0` locks Location to assigned `processing_line`.
4. **Barcode Transaction Check**: Verify concurrent submissions generate strictly incrementing `PPddmmyyyy-00001`, `PPddmmyyyy-00002` without collision, and `CODE128` thermal label renders synchronously via `bwip-js` canvas.
5. **Semi-Finished Round-Trip Check**: Create `Semi Finished` output -> print label -> scan `PP...` barcode inside **Production Feed** -> confirm feed row records `feed_type: 'semifinish'`, deducts/prevents double-scan, and appears in Daily Reports & Production Stock exclusions.
