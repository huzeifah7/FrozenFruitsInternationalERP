# Raw Materials Module — Complete Business Logic, Conditions & Implementation Spec

> **Reference Repositories Analyzed**
> - Backend (Laravel): `frozen-fruits-backend` (`RawMaterialController.php`, `RawMaterialPalletesationController.php`, `HelperController.php`, `RawMaterialStockController.php`, `ProductionFeedController.php`, `RawMaterialSupplierController.php`, Eloquent Models, Migrations, `routes/api.php`, Blade PDFs, Maatwebsite Excel exports)
> - Frontend (React): `frozen-fruits-frontend` (`src/rawmaterial/*`, `src/rawmaterialpricing/RawMaterialPricingEdit.jsx`, `src/rmstock/RmstockAdd.jsx`, `src/productionfeed/ProductionFeedAdd.jsx`)
> - Target Codebase Mapped: `FFIERP-main` (Next.js App Router + Firestore)

---

## 1. Module Architecture & Data Entities

Raw Materials is the entry point of fruit procurement into production, inventory, supplier accounting, crate tracking, and decay tracking. One Raw Material **reception lot** links to three child collections/tables and feeds four downstream modules:

```
suppliers / farmers / products / locations / seasons
                        │
                        ▼
               raw_materials (1 header)
        ┌───────────────┼───────────────────┐
        ▼               ▼                   ▼
raw_material_     raw_material_      raw_material_
palletisations     bl_weights       quality_checks
  (N pallets)     (N BL rows)        (N QC samples)
        │
        ├──► raw_materials_stocks (RM Stock)
        ├──► productions_feeds (Production Feed)
        ├──► decay_stock_follow_ups (Decay Grade A losses)
        └──► raw_materials_crates_follow_ups (Crate balance IN/OUT)
                        ▲
   raw_materials.grade_a_price / grade_b_price / total_amount
                        │
                        ▼
         Supplier Balances & Situations
```

### 1.1 Database / Collection Schema Mapping

#### A. Header: `raw_materials` (Season 2 in Laravel: `raw_materials_two_seasons`)
| Laravel Column | Type | Meaning & Role | Recommended Firestore Field (`raw_materials`) |
|---|---|---|---|
| `id` | bigint | Primary key (notice legacy thresholds `> 357`, `> 656`) | Doc ID (`string`) |
| `lot_number` | string | Generated/edited full lot code, e.g. `01-241126A01AP-BFY` | `lotNumber` |
| `lot_number_increament` | int/string | Sequential 2-digit prefix extracted before first `-` (`01`) | `lotNumberIncrement` |
| `lot_number_for_calculation` | string | Canonical lookup key `{NN}_{YYYY-MM-DD}_{FARM_CODE}-{PROD_CODE}{LOC_LABEL}` | `lotNumberForCalculation` |
| `date_time` | datetime | Arrival/reception timestamp (`YYYY-MM-DDTHH:mm` or `YYYY-MM-DD HH:mm:ss`) | `dateTime` |
| `shift_date` | date | **Operational shift date** (`YYYY-MM-DD`), rolls back `-1 day` between `00:00` and `07:29` | `shiftDate` |
| `shift` | int | Operational shift: `1` (`07:30–19:30`) or `2` (`19:31–07:29`) | `shift` |
| `plate_number` | string | Truck plate number (required) | `plateNumber` |
| `driver_name` | string | Driver name (required) | `driverName` |
| `supplier` | int/fk | Supplier ID (trader/farmer) (required) | `supplierId` |
| `farmer` | int/fk | Farm ID (`farmers.id`, frontend default `9`) (required) | `farmId` |
| `location` | int/fk | Station / Processing Line ID (`location_tables.id`) (required) | `locationId` |
| `lot_number_product` | int/fk | Main product ID used in lot code generation (frontend default `5`, required on `add`) | `productId` |
| `product_name` | string | Pipe-delimited unique product names from pallet rows: `implode(" \| ", array_unique($total_products))` | `productName` |
| `note` | text | Reception grade/category note (e.g. `Tout-venant`, `A`, `A grade export`, `statistiques`) | `note` |
| `comments` | text | Internal remarks/comments | `comment` |
| `invoice` | string | S3 path for optional invoice/BL attachment (file or base64 data URI) | `invoiceUrl` |
| `currency` | int/fk | Hardcoded `4` (MAD) on `add()`, editable on Pricing screen (`updatePricing`) | `currencyId` |
| `gross_weight` | double | Legacy header BL gross weight (defaults `0` if omitted) | `blGrossWeight` |
| `net_weight` | double | Legacy header BL net weight (defaults `0` if omitted) | `netWeight` (legacy) / `blNetWeight` |
| `grade_a_bl_weight` | double | Sum of `raw_material_bl_weights.net_weight` where `type = 1` (Grade A) | `gradeABlNetWeight` |
| `grade_b_bl_weight` | double | Sum of `raw_material_bl_weights.net_weight` where `type = 2` (Grade B) | `gradeBBlNetWeight` |
| `grade_a_net_weight` | double | On `add`: sum of **pallets** (`used=1, type=1`). On `update`: sum of **BL weights** (`type=1`) | `gradeANetWeight` |
| `grade_b_net_weight` | double | On `add`: sum of **pallets** (`used=1, type=2`). On `update`: sum of **BL weights** (`type=2`) | `gradeBNetWeight` |
| `total_net_weight` | double | Sum of **used pallets** net weight (`grade_a_pallet + grade_b_pallet`) | `totalNetWeight` |
| `number_of_boxes` | int | Sum of `raw_material_palletisations.number_of_boxes` where `used = 1` | `boxesIn` |
| `difference` | double | Weight variance: `Total BL Net Weight - Total Pallet Net Weight` | `weightDifference` |
| `grade_a_price` | double | Unit price per KG for Grade A (set in Raw Material Pricing) | `gradeAPrice` |
| `grade_b_price` | double | Unit price per KG for Grade B (set in Raw Material Pricing) | `gradeBPrice` |
| `total_amount` | double | Computed payable total from Pricing/Update | `totalAmount` |
| `boxes_in` / `boxes_out` | int | Crate movement counters used in Crates Follow-Up aggregation | `boxesIn` / `boxesOut` |
| `created_by` / `updated_by` | int/fk | Authenticated user ID + `created_at` / `updated_at` timestamps | `createdBy` / `updatedBy` / `createdAt` / `updatedAt` |

#### B. Child Entity 1: `raw_material_palletisations` (Season 2: `raw_material_palletisations_two_seasons`)
- `id`, `raw_material_id`, `barcode` (unique sequential `RM0000001`), `product` (product ID), `type` (`1` = Grade A, `2` = Grade B; note `ProductionFeedController` also maps `3` = Grade A+), `number_of_boxes`, `gross_weight`, `boxes_weight` (**weight of ONE box**), `pallet_weight`, `net_weight`, `used` (`0` = reserved/unlinked, `1` = attached to raw material), `created_at`, `updated_at`.

#### C. Child Entity 2: `raw_material_bl_weights` (Season 2: `raw_material_bl_weights_two_seasons`)
- `id`, `raw_material_id`, `product` (product ID), `type` (`1` = Grade A, `2` = Grade B), `gross_weight`, `net_weight`.

#### D. Child Entity 3: `raw_material_quality_checks` (Season 2: `raw_material_quality_checks_two_seasons`)
- `id`, `raw_material_id`, `simple_number` (Sample #), `simple_size` (grams), `unripe_fruits`, `ripe_fruits`, `deformed_fruits`, `decision` (`Accepted` | `Not Accepted`), `remarks`, `status`.

---

## 2. All Business Logic & Conditions (Zero-Omission Specification)

### 2.1 Multi-Season Partitioning
Every backend query reads the currently active season:
- Query `settings_seasons` where `status = 1`.
- Determine `season_id`, `season_startDate = Carbon::parse($season->start)->startOfDay()`, `season_endDate = Carbon::parse($season->end)->endOfDay()`.
- **Model/Table Routing**:
  - `season_id == 1`: `RawMaterial`, `RawMaterialPalletisation`, `RawMaterialBlWeight`, `RawMaterialQualityCheck`, `RawMaterialsCratesFollowUp`, `RawMaterialsStock`, `ProductionsFeed`.
  - `season_id == 2`: `RawMaterialsTwoSeason`, `RawMaterialPalletisationsTwoSeason`, `RawMaterialBlWeightsTwoSeason`, `RawMaterialQualityChecksTwoSeason`, `RawMaterialsCratesFollowUpsTwoSeason`, `RawMaterialsStocksTwoSeason`, `ProductionsFeedsTwoSeason`.
- **Date Filtering Rule**: Every listing/grouping query filters records with `whereBetween('created_at', [$season_startDate, $season_endDate])`.
- *Note in Reference Source*: `RawMaterialController::view()` and `update()` for `season_id == 2` mistakenly read `RawMaterialBlWeight` instead of `RawMaterialBlWeightsTwoSeason` when loading/writing BL weights in Season 2, whereas `add()` and `deleteBlWeightDB()` correctly switch to `RawMaterialBlWeightsTwoSeason`. When implementing cleanly, **always** use season-aware storage or `season_id` consistently across all 4 entities (`raw_materials`, `palletisations`, `bl_weights`, `quality_checks`).

### 2.2 Permissions & Location Lock (Access Control)
- Frontend module permission ID for Raw Materials is **`42`** (`FindModuleById(42)`):
  - `permission.list === 1`: show KPI cards, tabs, tables, Excel download, row PDF/Lot Info prints, View page.
  - `permission.add === 1`: show `+` button on Listing and render Add form.
  - `permission.update === 1`: show `Edit` action menu item and render Edit form.
  - `permission.delete === 1`: show `Delete` action menu item.
- **Role-Based Location Lock (`AddRawMaterial.jsx` line 257)**:
  - If `role_id == 0`: filter Location dropdown options to ONLY `item.value == user_location`, and preselect `user_location`.
  - Otherwise: show all active locations (`location_tables` where `status = 1`), still preselecting `user_location` as default.
- Backend routes validate `Apitoken` header against `api_tokens` table (returning `205` if missing/invalid).

### 2.3 Operational Shift & `shift_date` Cutoff Rules
In `generateLotNumber`, `editGenerateLotNumber` (and identically in `ProductionFeedController::scanBarcode`, `RmstockAdd.jsx`, and `ProductionFeedAdd.jsx`), **days are operational shifts, not calendar midnight days**:
1. Parse `date_time` (supports `"T"` ISO separator or `" "` space separator), extract `hour` and `minute`, compute `total_minutes = (hour * 60) + minute`.
2. Fixed shift boundaries (inclusive):
   - **Shift 1**: `07:30` to `19:30` (`450 <= total_minutes <= 1170`)
     - `shift = 1`
     - `shift_date = datePart` (current calendar date `YYYY-MM-DD`)
   - **Shift 2 (Evening)**: `19:31` to `23:59` (`total_minutes >= 1171`)
     - `shift = 2`
     - `shift_date = datePart` (current calendar date `YYYY-MM-DD`)
   - **Shift 2 (After Midnight / Early Morning)**: `00:00` to `07:29` (`total_minutes <= 449`)
     - `shift = 2`
     - `shift_date = datePart - 1 day` (previous calendar date!)

### 2.4 Lot Number Generation & Uniqueness Conditions

#### A. Lot Number Format
```
{INCREMENT}-{DD}{MM}{YY}{FARM_CODIFICATION}{PRODUCT_CODE}{LOCATION_LABEL}
```
Example: `01-241126A01AP-BFY`
1. `{INCREMENT}`: 2-digit zero-padded sequence (`'01'`, `'02'`, ... via `sprintf('%02d', ...)`).
2. `{DD}{MM}{YY}`: Derived from **`shift_date`** (NOT raw `date_time`!), 2-digit day, 2-digit month, last 2 digits of year.
3. `{FARM_CODIFICATION}`: `farmers.farm_codification` for selected `farmer` (no separator between YY and farm code).
4. `{PRODUCT_CODE}`: `products.codification` for selected `lot_number_product` (no separator).
5. `{LOCATION_LABEL}`: Mapped from `location` ID in `RawMaterialController`:
   - `location == 3` -> `'-R'`
   - `location == 4` -> `'-MB'`
   - `location == 5` -> `'-N'`
   - `location == 6` -> `'-BFY'`
   - `location == 7` -> `'-DF'`
   - Any other location ID -> `''` (empty)
   - *(Note for FFIERP-main: store `locationTag` on `processing_lines` and `farmTag` on `main_farms` so this is data-driven rather than hardcoded by numeric ID.)*

#### B. Canonical Calculation Key (`lot_number_for_calculation`)
Stored alongside `lot_number`:
```
{INCREMENT}_{SHIFT_DATE_YYYY-MM-DD}_{FARM_CODIFICATION}-{PRODUCT_CODE}{LOCATION_LABEL}
```
On save (`add` and `update`), backend parses:
- First segment before `-` of `lot_number` -> `$lot_number_array[0]` stored as `lot_number_increament`.
- Parts `1` and `2` of `lot_number_for_calculation` split by `_` -> reassembled as `$lot_number_array[0] . '_' . $lot_1 . '_' . $lot_2`.

#### C. Increment & Uniqueness Conditions (Create vs Edit)
- **On Create (`generateLotNumber`)**:
  - Defaults in UI (`AddRawMaterial.jsx`): `farmer = 9`, `lot_number_product = 5`, `quality_check_status = 3`, `location = user_location`, `date_time = now` (`YYYY-MM-DDTHH:mm`).
  - Regenerates automatically via `GET /raw-materials/generate-lot-number/{datetime}_{farmer}_{product}_{location}` whenever `date_time`, `farmer`, `lot_number_product`, or `location` changes.
  - Backend finds existing max row matching **ALL 3 keys**:
    - `shift_date == $shift_date`
    - `location == $location`
    - `product_name == $product_name`
    - Ordered by `lot_number_increament DESC`.
  - If found AND `lot_number_for_calculation`'s date matches `$shift_date`: increment prefix by `+1` and `sprintf('%02d', ...)`. Else start at `'01'`.
- **Manual Edit Validation on Create (`checkLotNumber`)**:
  - Triggered `onChange` of the Lot Number text input (`GET /raw-materials/check-lot-number/{lot_number},{lot_number_for_calculation}`).
  - Extracts `increament` (before `-`) and `shift_date` (`_`-split index `1`).
  - Checks if ANY row exists with `where('lot_number_increament', $increament)->where('shift_date', $shift_date)`.
  - If found -> returns HTTP/code `422` `{ lot_number: 'This Lot Number is already Exist' }`.
- **On Edit (`editGenerateLotNumber`)**:
  - Triggered when changing `date_time`, `farmer`, `lot_number_product`, or `location` (`GET /raw-materials/edit-generate-lot-number/{datetime}_{farmer}_{product}_{location}_{raw_material_id}`).
  - First checks if the current record (`where('id', $raw_material_id)`) ALREADY matches the new `($shift_date, $location, $product_name)`: if yes, **keeps the current `lot_number_increament`** (does NOT increment!).
  - If changed to a different shift date / location / product: queries max `lot_number_increament` among existing rows for that new `($shift_date, $location, $product_name)` and uses `max + 1` (or `'01'` if none exist).
  - Manual validation on Edit (`editCheckLotNumber`): returns `200` if `(increament, shift_date)` belongs to `id == $raw_material_id`, else fails `422` if another record (`id != $raw_material_id`) already uses that `(increament, shift_date)`.

#### D. Display Cleanup (`cleanCode`)
Before printing barcode stickers or reception PDFs (`ViewRawMaterial.jsx`, `AddRawMaterial.jsx`, `EditRawMaterial.jsx`, `raw_material.blade.php`, `raw_material_supplier.blade.php`):
- Strip trailing location suffix matching `/(-MB|-BFY|-DF)$/` (Blade regex `/\s*(-MB|-BFY|-DF)\s*$/i`) from `lot_number` (`Add/Edit` old commented code used `/-[A-Z]+$/`).

---

### 2.5 Palletisation Logic, Barcode Lifecycle & Net Weight Formula

#### A. Immediate Barcode Reservation (`used = 0` -> `used = 1`)
- Clicking `+` in `Add Palletesation` (`#add-barcode-button` or `#add-barcode-button2`):
  - Applies a `500ms` delay and disables the button while in-flight to prevent race conditions/duplicate barcodes.
  - Calls `GET /helper/next-raw-material-pallet` (`HelperController::getRawMaterialPallet()`).
  - Backend reads the last record (`orderBy('id', 'DESC')->first()`), extracts the integer after `'RM'` (`(int)substr($originalValue, 2)`), increments by 1, formats `"RM" . str_pad($numericPart, 7, '0', STR_PAD_LEFT)` (e.g., `RM0000001`, `RM0004227`), **immediately inserts a DB row** in `raw_material_palletisations` (with `used = 0`, `raw_material_id = 0`), and returns that barcode object.
  - *(Why `used = 0` exists)*: If a user clicks `+` and never submits the form (or removes the unsaved row in Add), that barcode row stays unused (`used = 0`). When `RawMaterialController::add()` or `update()` submits, it looks up `where('barcode', $pallet['barcode'])`, sets **`used = 1`**, links `raw_material_id`, and saves `product`, `type`, `number_of_boxes`, `gross_weight`, `boxes_weight`, `pallet_weight`, `net_weight`. All backend totals filter by `.where('used', 1)`.

#### B. First-Row Cloning Convenience
- Whenever adding a pallet row (`+` header button or `+` button on the last row), if `palletesation[0]` exists:
  - Copy `type` from `palletesation[0].type` (fallback `""`)
  - Copy `product` from `palletesation[0].product` (fallback `""`)
  - Copy `number_of_boxes` from `palletesation[0].number_of_boxes` (fallback `""`)
  - Reset `net_weight = 0`, `gross_weight = 0`, `pallet_weight = 0`, `boxes_weight = 0`.
  - *(Note: in `FFIERP-main`, default `type` and `product` can clone from row 0 OR fallback to the header `productId` if row 0 doesn't exist yet.)*

#### C. Pallet Net Weight Calculation Formula
Exact formula from `AddRawMaterial.jsx` line 937 & `EditRawMaterial.jsx` line 1036:
$$\text{net\_weight} = \text{parseFloat}\Big(\text{gross\_weight} - \big((\text{number\_of\_boxes} \times \text{boxes\_weight}) + \text{pallet\_weight}\big)\Big).\text{toFixed}(1)$$

**Key Conditions:**
1. **`boxes_weight` is the weight per SINGLE crate/box**, NOT total crate weight! Therefore it **must** be multiplied by `number_of_boxes`.
2. Recalculation runs live whenever ANY of these 4 inputs change:
   - `number_of_boxes`
   - `gross_weight`
   - `boxes_weight`
   - `pallet_weight`
3. Numeric input guard: `onKeyPress` allows only digits `0-9` and a single decimal `.`.
4. The `net_weight` field itself also remains manually editable (`onChange={formik.handleChange}`).
5. Precision is rounded/formatted to **1 decimal place** (`.toFixed(1)`).

#### D. Pallet Type Options & Summary Table
- Palletisation Grade dropdown (`HelperController::PalletezationAddType`): `1 = Grade A`, `2 = Grade B` (downstream `ProductionFeedController` also recognizes `3 = Grade A+`, though RM entry & BL Weight use `Grade A` (1) and `Grade B` (2)).
- Live footer totals displayed below the Palletisation table (`formatted_result_pallet`):
  - **Total Number Of Boxes**: Grade A (`type == 1`), Grade B (`type == 2`), Total (`Grade A + Grade B`).
  - **Total Gross Weight**: Grade A, Grade B, Total.
  - **Total Net Weight**: Grade A (`.toFixed(2)`), Grade B (`.toFixed(2)`), Total (`.toFixed(2)`).

---

### 2.6 BL Weight, Weight Difference & Historical ID Cutoffs

Operators can enter multiple `BL Weight` (Bill of Lading / Bon de Livraison) rows (`product`, `type` ∈ `{1: Grade A, 2: Grade B}`, `gross_weight`, `net_weight`).

Backend aggregation on **`add()`**:
- `grade_a_bl_weight = SUM(raw_material_bl_weights.net_weight WHERE type = 1)`
- `grade_b_bl_weight = SUM(raw_material_bl_weights.net_weight WHERE type = 2)`
- `raw_material_grade_a = SUM(raw_material_palletisations.net_weight WHERE used = 1 AND type = 1)`
- `raw_material_grade_b = SUM(raw_material_palletisations.net_weight WHERE used = 1 AND type = 2)`
- `total_net_weight = raw_material_grade_a + raw_material_grade_b`
- `number_of_boxes = SUM(raw_material_palletisations.number_of_boxes WHERE used = 1)`
- **`difference`** = `(grade_a_bl_weight + grade_b_bl_weight) - (raw_material_grade_a + raw_material_grade_b)` *(i.e. signed `BL Net Weight - Pallet Net Weight`, positive means BL reported more than factory weighed; negative means factory weighed more than BL)*.
- `product_name` = `implode(" | ", array_unique($total_products))` from linked pallet rows! *(Note: in `add()` and `update()`, line 3918 initially sets `product_name` from `$request['product']`, then lines 4087/4695 overwrite `product_name` with the unique product names collected from `palletesation[]`!)*

Backend aggregation on **`update()`** (Important Reference Quirk):
- Computes pallet sums into `$raw_material_grade_a_pallet` & `$raw_material_grade_b_pallet`, and BL sums into `$raw_material_grade_a` & `$raw_material_grade_b`.
- If `id > 357`:
  - `difference = ($raw_material_grade_a + $raw_material_grade_b) - ($raw_material_grade_a_pallet + $raw_material_grade_b_pallet)`
  - `total_amount = ($raw_material_grade_a * grade_a_price) + ($raw_material_grade_b * grade_b_price)` *(priced using BL weights!)*
- Else (`id <= 357`):
  - `difference = net_weight - ($raw_material_grade_a + $raw_material_grade_b)`
  - `total_amount = ($raw_material_grade_a_pallet * grade_a_price) + ($raw_material_grade_b_pallet * grade_b_price)` *(priced using pallet weights!)*

**Historical ID Cutoffs in Listing / KPIs / Exports (`Index.jsx`, `ViewRawMaterial.jsx`, `listing()`, `listingEXcel()`, `listingRawMaterialExcelOpen()`, `raw_material.blade.php`):**
1. **BL Total Weight Switch (`id > 656 || id IN [630, 604, 643, 440, 644, 652]`)**:
   - New records: `BL Net Weight = grade_a_bl_weight + grade_b_bl_weight` (or sum of `bl_netweight[].net_weight`).
   - Old records: `BL Net Weight = raw_materials.net_weight` (and `BL Gross Weight = raw_materials.gross_weight`).
   - *(Note discrepancy in `Index.jsx` initial load line 541: uses `material.id > 357` while filter submit line 407 & column display line 283 use `id > 656 || specialIds`. For a new ERP without legacy Laravel IDs <= 656, always compute Total BL Weight cleanly from the `blWeights` array -> `gradeABlNetWeight + gradeBBlNetWeight`, and keep `weightDifference = blNetWeight - totalNetWeight`!)*
2. **Grade A / Grade B Display Switch (`id > 357`)**:
   - `id > 357`: show `grade_a_bl_weight` / `grade_b_bl_weight` as Grade A / Grade B Net Weight and price against BL weights.
   - `id <= 357`: show `grade_a_net_weight` / `grade_b_net_weight` (pallet weights).

---

### 2.7 Quality Check Samples Logic

- Each lot has a dynamic list (`FieldArray` `quality_check`) of quality inspection samples:
  - `simple_number`: auto-incremented string `String(quality_check.length + 1)` when clicking `+`, editable.
  - `simple_size`: sample weight in grams `(g)`.
  - `unripe_fruits`, `ripe_fruits`, `deformed_fruits`: numeric measurements (`%` on reception PDF / `(KG)` on lot info PDF).
  - `decision`: `Accepted` or `Not Accepted`.
  - `remarks`: free-text remarks.
- **Aggregates Computed in `view()`, `pdfRawMaterialDownload()`, `pdfRawMaterialDownloadLotInfo()`**:
  - `simple_size_sum = SUM(checklist[].simple_size)`
  - `unripe_fruits_percentage = count > 0 && sum > 0 ? number_format(unripe_sum / count(checklist), 2) : 0` *(average across samples)*
  - `ripe_fruits_percentage = count > 0 && sum > 0 ? number_format(ripe_sum / count(checklist), 2) : 0`
  - `deformed_fruits_percentage = count > 0 && sum > 0 ? number_format(deformed_sum / count(checklist), 2) : 0`

---

### 2.8 Validation, Save Workflows, Print-Draft & Delete Rules

#### A. Required Fields & Field-Level Notes (`add` and `update`)
`add()` validates (`422` JSON field map if missing):
- `plate_number`, `lot_number`, `driver_name`, `supplier`, `farmer`, `lot_number_product` (required on `add` only, omitted on `update`), `date_time`, `location`.
- Notice **`product` (header field), `note`, `comments`, `gross_weight`, `net_weight`, `palletesation`, `bl_weight`, `quality_check`, `invoice`** are NOT required in the Laravel Validator (`product_name` is derived mainly from pallet items).
- **`lot_number_product` on Edit**: `add()` persists `$raw->lot_number_product = $request['lot_number_product']`, whereas `update()` does not reassign `lot_number_product` (header `product_name` is still rebuilt from `palletesation[].product`).
- **`invoice` attachment**: Backend `add()` and `update()` both support file upload (`hasFile('invoice')` to S3 `raw-materials/invoices`) and base64 `data:` URI strings, although `AddRawMaterial.jsx` / `EditRawMaterial.jsx` do not currently render an `<input type="file" name="invoice" />` in JSX.

#### B. Two Save Modes + Inline Label Print Draft Save
1. **Action Dropdown in `AddRawMaterial.jsx`**:
   - **`SAVE & CLOSE`**: `POST /raw-materials/add` -> on `200`, triggers **two automatic PDF downloads**:
     1. `GET /raw-materials/pdf-raw-material-lot-info/{id}` (`{lot_number}-Raw material Lot Info.pdf`)
     2. `GET /raw-materials/pdf-raw-material/{id}` (`{lot_number}-raw material.pdf`)
     Wait `5000ms`, then redirect to `/raw-materials`.
   - **`SAVE & NEW`**: same save + 2 PDF downloads, then after `5000ms` redirect to `/raw-materials-add`.
2. **Inline Print Button on a Pallet Row (`handlePrint`)**:
   - In **Add**: posts entire `formik.values` to `POST /raw-materials/add` **before** opening the print popup, captures `response.data.data.raw_material.id` into `formik.values.id` (so a later click updates the SAME record instead of creating a duplicate!), then renders a `300mm x 300mm` centered print popup (`CODE128` barcode width `7`, height `120`, clean lot number, datetime, supplier name, product name, gross weight, net weight, boxes, barcode text) and calls `window.print()`.
   - In **Edit**: posts `formik.values` to `POST /raw-materials/update`, then opens the same thermal barcode print window.

#### C. Delete Behaviors (`Edit` vs `Index`)
- **In `EditRawMaterial.jsx`**:
  - Clicking `-` on an **unsaved** row (`item.id === undefined`): removes only from React state (`arrayHelpers.remove(index)`).
  - Clicking `-` on a **saved DB** row (`item.id !== undefined`):
    - **Pallet row**: `window.confirm("Are you sure you want to delete this barcode?")` -> if confirmed, calls `GET /raw-materials/delete-barcode/{id}` immediately and removes from array (`deleteBarcodeFromDB`).
    - **BL Weight row**: immediately calls `GET /raw-materials/delete-bl-weight/{id}` (`deleteBlWeightDB`) and removes from array.
    - **Quality Check row**: immediately calls `GET /raw-materials/delete-quality-check/{id}` (`deleteQCheckDB`) and removes from array.
- **Deleting Whole Raw Material (`Index.jsx`, Group-By pages)**:
  - SweetAlert2 confirmation -> `GET /raw-materials/delete/{id}`.
  - Deletes child rows in `raw_material_palletisations` (`where raw_material_id == id`) + deletes `raw_materials` row. *(In Firestore, batch-delete associated `palletizations` + `raw_materials/{id}`, and ideally check that no `productions_feeds` or `raw_materials_stocks` reference those pallets first!)*

---

### 2.9 Listing, Filters, Group-By, Excel & PDF Exports

#### A. Filter Bar & Server/Client Query (`Index.jsx`)
- **6 Top Filters**:
  1. `supplier` (from `/suppliers-trader/listing`)
  2. `start_date` (filters `shift_date >= start_date`)
  3. `end_date` (filters `shift_date <= end_date`)
  4. `location` (from `/helpers/loading-locations`)
  5. `shift` (`1` = Shift 1, `2` = Shift 2)
  6. `product` (from `/products/listing-groupby`, matched against `product_name`)
- **Dual API Calls on Load & Filter**:
  - `POST /raw-materials/listing`: returns full unpaginated array for **KPI Cards** (`Total Net Weight`, `Total BL Net Weight`), **Tab 1 (`materials_groupby`)** grouped by `(shift_date, location)`, and **Tab 2 (`materials_groupby_location`)** grouped by `(location)`.
  - `POST /raw-materials/listing2`: server-side paginated (`page`, `pageSize`), searchable (`lot_number`, `product_name`, `plate_number`, `date_time`, location title, supplier name), column-filterable (`weight_diff` filters `(total_net_weight - net_weight)`), and sortable (`orderBy id DESC` default).
- **Group-By Drill-Down Routes**:
  - Tab 1 clicks `Shift Date` or `Location` -> `/raw-materials-groupby/{shift_date}_{location}` -> calls `GET /raw-materials/listing-date-location/{shift_date}_{location}` -> shows header + table of lots (`ViewAllRawMaterialGroupBy.jsx`).
  - Tab 2 clicks `Location` -> `/raw-materials-groupbylocation/{location}` -> calls `GET /raw-materials/listing-location/{location}` -> shows all lots for that station (`ViewAllRawMaterialGroupByLocation.jsx`).

#### B. 5 Exports Available from Raw Materials
1. **Excel List (`GET /raw-materials/listing-excel-open` / `RatMaterialExcelsheet`)**:
   - Honors all 6 filters + active season `created_at` range.
   - Columns `A6:P6` (with logo `A1`, title `"RAW MATERIALS"` in `D3:H3`):
     `Lot Number | Product | Location | Date Time | Supplier | Note | Plate Number | BL Net Weight | Net Weight | Grade A Net Weight | Grade B Net Weight | Weight Difference | BL Gross Weight | Driver Name | Shift Date | Farm`.
   - Uses legacy ID conditions (`> 656 || specialIds` for `BL Net/Gross`; `> 357` for `Grade A/B`).
2. **Row Action -> `Print Raw Material` (`pdf_raw_material`, `raw_material.blade.php`)**:
   - French reception PDF: `"Fiche de reception - Matière premiére"`, `Numero de Lot` cleaned via `cleanCode()`, header info (Date/Station/Driver/Plate/Poids net BL/Poids Brut BL/Fournisseur/Nombre de caisse/Caisses vides/Poids Net Total/Ecart de poids), separate tables for **Grade A Palletisation** (`type=1`), **Grade B Palletisation** (`type=2`), **BL Weight**, and **Contrôle de Qualité** (with Total sample weight g & averages %).
3. **Row Action -> `RM Supplier` (`pdf-raw-material-supplier`, `raw_material_supplier.blade.php`)**:
   - Simplified reception sheet (`Grade A` + `Grade B` pallet tables + header totals, without BL Weight / QC tables).
4. **Row Action -> `Print LotInfo` (`pdf-raw-material-lot-info`, `raw_material_lot_info.blade.php`)**:
   - Summary card + Quality Check table (shows sample counts, `Nombre de caisse`, `Caisses vides`, `Total Net Weight`, `Weight difference`, QC table & averages).
5. **View Page -> `Print Label` per Pallet**:
   - Thermal `CODE128` barcode popup ticket (or backend `pallet-pdf/{barcode}`).

---

### 2.10 Downstream & Cross-Module Integrations

1. **Raw Material Pricing (`POST /raw-materials/update-pricing`, `RawMaterialPricingEdit.jsx`)**:
   - Updates `currency`, `grade_a_price`, `grade_b_price` (frontend also passes `grade_a_plus_price`).
   - Recomputes `total_amount`:
     - If `id > 357`: `(grade_a_bl_weight * grade_a_price) + (grade_b_bl_weight * grade_b_price)`
     - Else (`id <= 357`): `(grade_a_pallet_weight * grade_a_price) + (grade_b_pallet_weight * grade_b_price)`
2. **Supplier Balances (`RawMaterialSupplierController::traderFarmerSupplierCostNew`)**:
   - Sums `RawMaterial.total_amount` + `SuppliersRawMaterialsCost (operation = 1)` as total payable, subtracts payments (`operation IN (2, 3)`) -> `situation` (open balance).
3. **Crates Follow-Up (`RawMaterialController::listRawMaterialBoxes` & `addCrate`)**:
   - Merges `RawMaterial` (`boxes_in`, `boxes_out`) with manual `RawMaterialsCratesFollowUp` entries (`operation_type` `'IN'` / `'OUT'`) grouped by `plate_number` and `supplier` inside active season.
4. **RM Stock (`RawMaterialStockController` & `listingpalletesationRemainingsStocks`)**:
   - Queries pallets where `raw_material_palletisations.created_at >= '2026-03-26'`, excluding pallets already in `raw_materials_stocks` AND excluding pallets already in `productions_feeds` (`feed_type = 'raw'`).
   - Filters optionally by `location` (`raw_materials.location`) and `product` (`raw_materials.product_name`).
   - `scanBarcode($barcode)` checks `substr($barcode, 0, 2) === 'RM'`, blocks `"Pallet Not Existing"` or `"Pallet Already Scanned "` (already in `productions_feeds` or `raw_materials_stocks`), then auto-detects shift/shift_date, grade (`1 -> Grade A`, `2 -> Grade B`), weight, and location.
5. **Production Feed (`ProductionFeedController` & `listingpalletesationRemainings`)**:
   - Queries unused RM pallets (`created_at >= '2026-03-26'`, `notIn productions_feeds where feed_type='raw'`), tagged as `{id}-raw`.
   - Merges them with `ProductionsOutput` where `total_output_type = 'Semi Finished'` (`created_at >= '2026-03-26'`, `notIn productions_feeds where feed_type='return'`), tagged as `{id}-semifinished`.
   - On save, sets `quantity_processed = pallet.net_weight` and maps `1 -> 'Grade A'`, `2 -> 'Grade B'`, `3 -> 'Grade A+'`.
6. **Decay Stock Follow-Up (`HelperController::refreshNetWeight`)**:
   - Sums `raw_material_palletisations.net_weight` where `type = 1 AND used = 1` grouped by `raw_materials.shift_date` into `materials_decay_net_weight`.

---

## 3. Gap Analysis: Reference Repo vs Current `FFIERP-main` & Implementation Guide

Inspection of `FFIERP-main` (`src/components/production/raw-material-form.tsx`, `src/app/(dashboard)/production/raw-materials/page.tsx`, `src/app/(dashboard)/production/raw-materials/[id]/client.tsx`, `src/app/(dashboard)/production/feeds/add/page.tsx`) reveals **specific discrepancies** between the reference GitHub logic and the current Next.js/Firestore code:

### 3.1 Critical Logic Gaps Found in `FFIERP-main`

| Area | Reference GitHub Logic | Current `FFIERP-main` Behavior | Required Implementation Fix in `FFIERP-main` |
|---|---|---|---|
| **1. Pallet Net Weight Formula** | `gross_weight - ((number_of_boxes * boxes_weight) + pallet_weight)` (to 1 decimal); recalculates on `boxes`, `grossWeight`, `boxesWeight`, `palletWeight` | Line 591 computes `gw - bw - pw` (**missing `* numberOfBoxes`**!) and does NOT recalculate when `boxes` changes | Update `updatePalletRow` to compute `gw - ((bx * bw) + pw)`, include `field === 'boxes'` in trigger condition, and store per-box `boxesWeight` |
| **2. Shift & `shift_date` Cutoff** | 2 shifts: `07:30–19:30` = Shift 1 (same day); `19:31–23:59` = Shift 2 (same day); `00:00–07:29` = Shift 2 (**previous day `shiftDate = date - 1 day`**) | Lines 492–494 use 3 calendar shifts (`6–14`, `14–22`, `22–6`), and line 963 saves `shiftDate = dateTime.split('T')[0]` without `-1 day` rollover | Replace shift helper with exact `07:30–19:30` / `19:31–07:29` rule; compute `shift` (`'Shift 1'` / `'Shift 2'` or `'1'` / `'2'`) and `shiftDate` consistently, and apply `SHIFT_OPTIONS = ['Shift 1', 'Shift 2']` in `page.tsx` |
| **3. Lot Number Date & Uniqueness Scoping** | Uses `shift_date` for `ddMMyy`; increments `MAX(lotNumberIncrement) + 1` filtered by `(shiftDate, locationId, productName)`; uniqueness checks `(lotNumberIncrement, shiftDate)` | Line 515 uses raw `dateTime` (`02:00 AM` gets wrong day!); line 479 uses `count + 1` (collides if a doc was deleted) and ignores `productId`; Edit doesn't auto-recalculate on metadata change | Key daily sequence on `(shiftDate, locationId, productId)` using `MAX(increment) + 1` + format `ddMMyy` from `shiftDate`; validate uniqueness on manual `lotNumber` edits |
| **4. Signed `weightDifference` & Save Persistence** | Signed `(blNetWeight - totalNetWeight)` stored as `difference` on `raw_materials` | Not saved in `rmPayload`; `page.tsx` line 558 & `client.tsx` use `Math.abs(blNW - netNW)` hiding sign of loss vs surplus | Save `weightDifference: Number((blTotals.blNet - palletTotals.totalNet).toFixed(2))` on `raw_materials` and display signed values where variance direction matters |
| **5. Pallet Row Cloning** | New row copies `type`, `product`, `boxes` from `pallets[0]` | `addPalletRow` sets `type: ''`, `boxes: ''` empty | Clone `type`, `productId`, `product`, `boxes` from `pallets[0]` when `pallets.length > 0` |
| **6. Barcode Sequential Counter & Reservation** | Queries global highest `RM0000001` across all pallets and disables button for 500ms / prevents duplicates | Reads `palletizations` once on mount and increments `maxBarcodeNumRef` in memory; two concurrent tabs can generate colliding `RM...` barcodes! | Re-query latest `barcode` (or use Firestore transaction / atomic counter doc `counters/raw_material_pallet`) when allocating a new `RM` barcode, and disable the `+` button while pending |
| **7. Save Modes & `season_id` on `raw_materials`** | Supports `SAVE & CLOSE` and `SAVE & NEW` (both download Lot Info + Reception PDFs); all records scoped to active `season_id` | Only has `Save` and `Save & Print` redirecting to `/production/raw-materials`; sets `season_id` on `palletizations` lines 1043, **forgetting `season_id` on `raw_materials` (`rmPayload`)**! | Add `season_id` to `rmPayload` (`activeSeasonId`), add `Save & New` option, and keep clean print trigger |
| **8. Downstream Double-Scan / Delete Guards & RM Stock** | Blocks deleting/editing pallets already in `productions_feeds` / `raw_materials_stocks`; `ProductionFeed` & `RM Stock` exclude already-scanned barcodes | Only `feeds` exists (no `rm-stock` module yet); `delete` batch-deletes `palletizations` without checking if already fed to production! | Guard pallet removal and lot deletion against `productions_feeds` (and `raw_materials_stocks` when added) referencing `palletizationId` |
| **9. Optional Header Validation (`driverName` / `plateNumber`)** | Backend requires `plate_number`, `driver_name`, `lot_number`, `supplier`, `farmer`, `date_time`, `location` | Form checks `dateTime`, `farmId`, `lotNumber`, `locationId`, `supplierId`, `productId` (omits `driverName` and `plateNumber`) | Align required fields with operational needs (require `plateNumber` and `driverName` if matching Laravel strictly) |
| **10. Pricing (`updatePricing`) & Clean Barcode Display** | `totalAmount = (gradeABlNetWeight * gradeAPrice) + (gradeBBlNetWeight * gradeBPrice)`; `cleanCode()` strips `-MB\|-BFY\|-DF` | Verify `raw-material-pricing/[id]/edit/client.tsx` uses `gradeABlNetWeight` & `gradeBBlNetWeight`; View/Ticket prints full `lotNumber` with suffix | Confirm pricing formula uses BL Grade A/B weights and optionally apply `cleanCode` (`lotNumber.replace(/-(R|MB|N|BFY|DF)$/i, '')`) on printed tickets/PDFs |

---

## 4. Recommended Next.js / Firestore Implementation Blueprint (Reference Only)

### 4.1 Pure Utility Module (`src/lib/raw-material-logic.ts` — Blueprint)

1. **`computeOperationalShift(dateTimeStr: string): { shift: 'Shift 1' | 'Shift 2'; shiftNumber: 1 | 2; shiftDate: string }`**
   - Parse `HH:mm` from `dateTimeStr`.
   - `totalMinutes = hour * 60 + minute`.
   - If `450 <= totalMinutes <= 1170` (`07:30`–`19:30`): `shiftNumber = 1`, `shiftDate = datePart`.
   - Else if `totalMinutes >= 1171` (`19:31`–`23:59`): `shiftNumber = 2`, `shiftDate = datePart`.
   - Else (`00:00`–`07:29`, `totalMinutes <= 449`): `shiftNumber = 2`, `shiftDate = subDays(parseISO(datePart), 1)` formatted `yyyy-MM-dd`.

2. **`computePalletNetWeight(gross: number, boxes: number, boxesWeightPerUnit: number, palletWeight: number): number`**
   - Formula: `Number((gross - ((boxes * boxesWeightPerUnit) + palletWeight)).toFixed(1))` (clamp or validate negative weight visually if `gross > 0` and net < 0).

3. **`allocateNextPalletBarcode(db): Promise<string>`**
   - Preferred Firestore pattern: `runTransaction(db, ...)` against `counters/raw_material_pallets` seeded with max numeric `RM` suffix across `palletizations`, incrementing atomically so two stations (`-MB` and `-BFY`) never generate the same `RM0004228` barcode simultaneously.
   - Formats `"RM" + String(nextNum).padStart(7, '0')`.

4. **`generateNextLotCode(params): { lotNumber: string; lotNumberIncrement: string; lotNumberForCalculation: string }`**
   - Format date `ddMMyy` from `shiftDate` (NOT calendar `dateTime`).
   - Query existing `raw_materials` with `where('shiftDate', '==', shiftDate)`, filter client-side (or composite index) by `locationId === currentLocationId && productId === currentProductId` (excluding `recordId` when moving an existing record), find `maxIncrement` (`0` if none), compute `nextInc = String(maxIncrement + 1).padStart(2, '0')`.
   - Concatenate `{nextInc}-{ddMMyy}{farmTag}{productCode}{locTag ? '-' + locTag : ''}` with NO hyphen between `YY`, `farmTag`, and `productCode`.

5. **`computeReceptionAggregates(pallets, blWeights, qualityChecks)`**
   - Filter active pallets -> sum `gradeANetWeight`, `gradeBNetWeight`, `totalNetWeight`, `gradeABoxes`, `gradeBBoxes`, `boxesIn`, `totalGrossWeight`.
   - Sum `blWeights` -> `gradeABlNetWeight`, `gradeBBlNetWeight`, `blNetWeight`, `blGrossWeight`.
   - Compute `weightDifference = Number((blNetWeight - totalNetWeight).toFixed(2))`.
   - Aggregate `qualityChecks` -> `simpleSizeSum`, `unripeAvg`, `ripeAvg`, `deformedAvg`, `decision = some('Not Accepted') ? 'Not Accepted' : 'Accepted'`.

6. **Integrity & Delete Guards**
   - Before deleting a pallet in Edit or deleting a whole `raw_materials` document:
     - Query `productions_feeds` where `palletizationId == pallet.id` (and `raw_materials_stocks` if present).
     - Block deletion with clear message if the pallet has already been scanned/fed into production.
   - Ensure `raw_materials` write includes `season_id`, `weightDifference`, `lotNumberIncrement`, and `lotNumberForCalculation`.
