# Procurement — Raw Materials Pricing & Suppliers Modules (Complete Spec & Gap Audit)

> **Reference Repositories Analyzed (Read-Only — Zero Code Modified)**
> - Backend (Laravel): `frozen-fruits-backend` (`RawMaterialController.php` lines 782–981, 2662–2703, 4826–4935; `ProcurementSupplierController.php` lines 1–283; `app/Exports/FilteredRawmaterialPrice.php`; `app/Exports/SupplierList.php`; `Supplier.php`; `SupplierType.php`; `routes/api.php`)
> - Frontend (React): `frozen-fruits-frontend` (`src/rawmaterialpricing/Index.jsx`, `RawMaterialPricingEdit.jsx`, `RawMaterialPricingView.jsx`, `ViewAllRawMaterialPricingSupplierGroupBy.jsx`; `src/procurementsupplier/ProcurementList.jsx`, `ProcurementSupplierAdd.jsx`, `ProcurementSupplierEdit.jsx`)
> - Target Codebase Audited (`FFIERP-main`): `src/app/(dashboard)/procurement/prices/page.tsx`, `src/app/(dashboard)/raw-material-pricing/[id]/edit/client.tsx`, `src/app/(dashboard)/procurement/suppliers/page.tsx`, `src/app/(dashboard)/procurement/suppliers/add/page.tsx`, `src/components/procurement/supplier-form.tsx`

---

# PART 1: RAW MATERIALS PRICING (Module ID `191`)

## 1.1 Architecture & Data Ownership

In the Frozen Fruits ERP, **Raw Materials Pricing** does **NOT** own a separate pricing table — it directly reads and updates pricing columns on **`raw_materials`** (Season 2: `raw_materials_two_seasons`), which in turn feeds **Procurement → Supplier Balances** (`RawMaterialSupplierController::traderFarmerSupplierCostNew`).

```
Production → Raw Materials (Reception + Palletisations + BL Weights)
                         │
                         ▼
Procurement → Raw Materials Pricing (Sets currency, grade_a_price, grade_b_price)
                         │  Computes & saves total_amount directly on raw_materials
                         ▼
Procurement → Supplier Balances (SUM(raw_materials.total_amount) - Payments)
```

### Pricing Fields on `raw_materials`

| Laravel Column | Type | Meaning & Role | Recommended Firestore Field (`raw_materials`) |
|---|---|---|---|
| `currency` | int/fk | FK → `currencies.id` (`MAD`, `EUR`, `USD`, etc.) | `currency` (`'MAD' \| 'EUR' \| 'USD'`) |
| `grade_a_price` | double | Unit buying price per KG for Grade A | `gradeAPrice` (`number \| null`) |
| `grade_b_price` | double | Unit buying price per KG for Grade B | `gradeBPrice` (`number \| null`) |
| `grade_a_bl_weight` / `grade_b_bl_weight` | double | Sum of `raw_material_bl_weights.net_weight` for `type = 1 / 2` | `gradeABlWeight` / `gradeBBlWeight` (`number`) |
| `grade_a_net_weight` / `grade_b_net_weight` | double | Sum of active `raw_material_palletisations.net_weight` (`used = 1`, `type = 1 / 2`) | `gradeANetWeight` / `gradeBNetWeight` (`number`) |
| `total_amount` | double | Final computed payable amount for this reception | `totalAmount` (`number`) |
| `updated_by` / `updated_at` | int / ts | Audit of who priced the lot and when | `pricedBy`, `pricedAt`, `updatedBy`, `updatedAt` |

---

## 1.2 All Business Logic & Conditions (Zero-Omission Specification)

### Permissions & Routes (Module ID `191`)
- `FindModuleById(191)`:
  - `list === 1`: Required to view the 3 listing tabs, `View` row action, and `Download Excel` button.
  - `update === 1`: Makes the **`Lot Number`** column a clickable link to `/raw-material-pricing-edit/{id}` and unlocks the pricing edit form.
  - `delete === 1`: Exposes the `Delete` row action (`/raw-materials/delete/{id}`).
- Backend API Endpoints (`routes/api.php:210-227`):
  - `POST /raw-materials/listing2` → Server-paginated/filtered/sorted flat listing (Tab 3).
  - `POST /raw-materials/listing` → Returns `materials_groupby` (Tab 1: Shift Date & Location), `materials_supplier` (Tab 2: By Supplier), and `materials` (for Total Weight KPI).
  - `POST /raw-materials/listing-pricing-overview` → `RawMaterialController::listingOverviewPricing` (KPI totals + `Grade A` & `Grade B` average buying prices).
  - `GET /raw-materials/raw-material-pricing-supplier-groupby/{supplier_id}` → `listingGroupbySupplierDetail` (all season receptions for one supplier).
  - `POST /raw-materials/update-pricing` → `RawMaterialController::updatePricing`.
  - `GET /raw-material-pricing/list-excel` → `RawMaterialController::listingEXcel` → `RAW MATERIAL PRICING.xlsx`.

### Exact Pricing Calculation Formula (`POST /raw-materials/update-pricing`)
Handler: `RawMaterialController::updatePricing(Request $request)` (lines 4826–4935)

- **Required Validation**: `currency`, `grade_a_price`, `grade_b_price` (only 3 fields!).
- **Weight Basis & Payable Amount Formula**:
  - **Modern Receptions (`id > 357` — BL Weight Basis)**:
    ```text
    grade_a_bl = SUM(raw_material_bl_weights.net_weight WHERE raw_material_id = :id AND type = 1)
    grade_b_bl = SUM(raw_material_bl_weights.net_weight WHERE raw_material_id = :id AND type = 2)
    total_amount = (grade_a_bl * grade_a_price) + (grade_b_bl * grade_b_price)
    ```
  - **Legacy Receptions (`id <= 357` — Palletisation Net Weight Basis)**:
    ```text
    grade_a_pallet = SUM(raw_material_palletisations.net_weight WHERE raw_material_id = :id AND used = 1 AND type = 1)
    grade_b_pallet = SUM(raw_material_palletisations.net_weight WHERE raw_material_id = :id AND used = 1 AND type = 2)
    total_amount = (grade_a_pallet * grade_a_price) + (grade_b_pallet * grade_b_price)
    ```
- Updates `currency`, `grade_a_price`, `grade_b_price`, and `total_amount` directly on `raw_materials` (Season 1) or `raw_materials_two_seasons` (Season 2).

### Listing UI, KPIs & Tabs (`src/rawmaterialpricing/Index.jsx`)
- **Filter Bar**: `Select Supplier` (Farmers & Traders from `/suppliers-trader/listing`), `Start Date`, `End Date` (filtered on `shift_date`), `Filter` & `Reset` buttons.
- **4 KPI Cards**:
  1. `Total Weight`: `SUM(id > 357 ? grade_a_bl_weight + grade_b_bl_weight : net_weight)` (KG)
  2. `Grade A Average Buying` (`overviewaveragepricing.avg_a_grade`)
  3. `Grade B Average Buying` (`overviewaveragepricing.avg_b_grade`)
  4. `Total Reception` (`overviewpricing.total_raw` count)
- **3 Tabs**:
  1. `Raw material by Shift Date and Location`
  2. `Raw material by Supplier` (clicks through to `/raw-material-pricing-supplier-groupby/{supplierId}`)
  3. `Raw Material Pricing` *(default active tab)* — 19 columns: `Lot Number` (link to Edit), `Supplier`, `Location`, `Product`, `Note`, `Grade A Price`, `Grade A Net Weight`, `Grade B Price`, `Grade B Net Weight`, `Amount (MAD)`, `Net Weight`, `Driver Name`, `Plate Number`, `Shift Date`, `Farm`, `Date Time`, `Created By`, `Created At`, `Updated By`, `Updated At`.
- **Edit Screen (`RawMaterialPricingEdit.jsx`)**:
  - Top read-only lot card (`Lot Number`, `Date & Time`, `Shift Date`, `Plate Number`, `Farmer Name`, `Location`, `Supplier`, `BL Net/Gross Weight`, `Grade A/B Net Weight`, `Note`, `Product`).
  - Bottom form with **3 fields only**: `Select Currency`, `Grade A Price` (numeric-only input + currency symbol), `Grade B Price` (numeric-only input + currency symbol).

### Excel Export (`GET /raw-material-pricing/list-excel` → `FilteredRawmaterialPrice.php`)
- **Filename**: `RAW MATERIAL PRICING.xlsx`
- **Page Setup**: Landscape, fit-to-1-page-wide, 17 columns (`A..Q`):
  `Lot Number`, `Supplier`, `Note`, `Location`, `Product`, `Grade A Price`, `Grade A Net Weight`, `Grade B Price`, `Grade B Net Weight`, `Amount`, `BL Net Weight`, `BL Gross Weight`, `Driver Name`, `Plate Number`, `Shift Date`, `Farm`, `Date Time`.
- Respects `supplier`, `start_date`, `end_date` query params within the active season.
- Uses special legacy ID rule (`id > 656 || in_array(id, [630, 604, 643, 440, 652, 644])`) to sum `bl_netweight` vs fallback to header `net_weight`/`gross_weight`, and `id > 357` for Grade A/B BL vs Pallet weight.

---

## 1.3 Reference Bugs in Raw Materials Pricing (Do NOT Copy!)

| # | Location in Reference Repo | Bug | Fix in `FFIERP-main` |
|---|---|---|---|
| **R1** | `RawMaterialController.php:850` | `if ($shift_date > '31-12-2025')` compares `YYYY-MM-DD` against `DD-MM-YYYY` lexicographically (`'2' < '3'`) — **ALWAYS FALSE!** | Never compare mixed date formats; use consistent BL-weight / pallet-weight basis. |
| **R2** | `RawMaterialController.php:859-860` | `array_sum($avg_a) / count($avg_a)` throws **DivisionByZeroError (HTTP 500)** when filters return 0 rows! Also `AVG(CASE WHEN ... ELSE 0 END)` drags average price down with zeros instead of using `ELSE NULL` (or true weighted average `SUM(weight * price) / SUM(weight)`). | Guard `> 0` and compute **true weighted average buying price** per grade (`SUM(gradeWeight × gradePrice) / SUM(pricedGradeWeight)`). |
| **R3** | `RawMaterialController.php:863-891` | Season 2 completely omits `$average_prices`. | Compute identically for every `selectedSeasonId`. |
| **R4** | `RawMaterialController.php:4858-4910` | `updatePricing()` never saves `updated_by`. | Always record `pricedBy`, `pricedAt`, `updatedBy`, `updatedAt`. |
| **R5** | `src/rawmaterialpricing/Index.jsx:145, 771` | `useEffect` setting `permission` has **no dependency array**; submitting the filter bar does **NOT** refresh Tab 3 (`listing2`) or KPI overview (`listing-pricing-overview`)! | Apply filters consistently across all 3 tabs, KPI cards, and Excel export. |
| **R6** | `ViewAllRawMaterialPricingSupplierGroupBy.jsx:30` | Sends `{id}_{season_id}` to `listingGroupbySupplierDetail($supplier_id)` which never calls `explode('_')` (relies on MySQL loose int cast `"5_1" → 5`). | Pass clean `supplierId` and filter by active `selectedSeasonId`. |

---

## 1.4 Gap Analysis: Current `FFIERP-main` Raw Materials Pricing

Files audited: `src/app/(dashboard)/procurement/prices/page.tsx` & `src/app/(dashboard)/raw-material-pricing/[id]/edit/client.tsx`

| # | Severity | Current `FFIERP-main` Behavior | Gap / Bug vs Frozen-Fruits Spec |
|---|---|---|---|
| **PG1** | **CRITICAL (Live Bug)** | `procurement/prices/page.tsx:175` fetches **`collection(db, 'suppliers')`** while `raw_materials` & `raw-material-pricing/[id]/edit/client.tsx:236` use **`procurement_suppliers`**! | Listing & Edit read **different supplier collections**! Supplier names and supplier filtering fail on the pricing list. |
| **PG2** | **CRITICAL (Wrong Domain Model)** | Both `procurement/prices/page.tsx:258-277` and `raw-material-pricing/[id]/edit/client.tsx:161-226` use the **old Avocado/Decay pricing model** (`price`, `decayPrice`, `rebate`, `workerCost`, `costPaidByFarmer`, `cabraneId`, `transportId`, `transportCost`, `origin`). | Missing Frozen Fruits **`Grade A Price` + `Grade B Price` + `Currency`** dual pricing (`gradeABlWeight × gradeAPrice + gradeBBlWeight × gradeBPrice`)! |
| **PG3** | **HIGH** | `raw-material-pricing/[id]/edit/client.tsx:332-350` does **NOT save `totalAmount`** onto `raw_materials`! | Downstream **Supplier Balances** must recalculate amounts manually and breaks if formulas drift. Always persist `totalAmount`, `gradeAPrice`, `gradeBPrice`. |
| **PG4** | **HIGH** | Zero `selectedSeasonId` filtering and zero `usePermissions('procurement.prices')` checks on `procurement/prices/page.tsx` or `edit/client.tsx`. | Mixes all seasons and exposes pricing edit/delete to unauthorized roles. |
| **PG5** | **HIGH** | `procurement/prices/page.tsx:219` runs `deleteDoc(doc(db, 'raw_materials', id))` without checking if pallets are in `production_feeds` / `rm_stock` or cascading to `palletizations`. | Risk of orphaned pallets & corrupted feed/stock ledgers. |
| **PG6** | **MEDIUM** | KPI header shows only 1 generic `Avg Price` instead of **`Grade A Average Buying`** & **`Grade B Average Buying`**, and Tabs 1 & 2 lack drill-down views and Grade A/B breakdown columns. | Add dual-grade KPIs, Grade A/B columns on all 3 tabs, and supplier/date-location drill-down pages. |

---

# PART 2: PROCUREMENT SUPPLIERS (Module ID `439`)

## 2.1 Architecture & Data Schema

In Laravel, **Procurement Suppliers** shares the `suppliers` table filtered strictly by **`supplier_type IN [1, 2]`** (`1 = Farmer`, `2 = Trader`, via `GET /helpers/trader-farmer-supplier-types`), whereas `FFIERP-main` cleanly isolates them into the **`procurement_suppliers`** Firestore collection.

### Schema Mapping

| Laravel Column (`suppliers`) | Type | Validation (Laravel) | `FFIERP-main` Field (`procurement_suppliers`) |
|---|---|---|---|
| `id` | bigint | PK | Doc ID (`string`) |
| `name` | string | required | `name` (`string`, required) |
| `supplier_type` | int/fk | required (`1=Farmer`, `2=Trader`) | `supplier_type` (`'Trader' \| 'Farmer'`, required) |
| *(default currency)* | — | *(not on Laravel supplier)* | `currency` (`'MAD'` default) |
| `address` | string | required in Laravel | `address` (`string`, optional) |
| `contact_person` | string | required in Laravel *(BUG: overwritten by `address`!)* | `contact_person` (`string`, optional) |
| `phone_number` | string | required in Laravel | `phone_number` (`string`, optional) |
| `bank_number` | string | required in Laravel | `bank_number` (`string`, optional) |
| `bank_name` | string | required in Laravel | `bank_name` (`string`, optional) |
| `if` | string | required in Laravel | `IF` (`string`, optional) |
| `ice` | string | required in Laravel | `ICE` (`string`, optional) |
| `note` | text | optional | `note` (`string`, optional) |
| `created_by` / `updated_by` | int/fk | auth user ID | `created_by`, `created_by_display_name`, `created_at` / `updated_by`, `updated_by_display_name`, `updated_at` |

---

## 2.2 All Business Logic & Conditions (Module ID `439`)

- **Permissions (`FindModuleById(439)`)**:
  - `list === 1`: Displays the suppliers table.
  - `add === 1`: Displays `+` button and unlocks `/procurementsuppliers-add`.
  - `update === 1`: Displays `Edit` row action and unlocks `/procurementsuppliers-edit/:id`.
  - `delete === 1`: Displays `Delete` row action (`GET /procurementsupplier/delete/{id}`).
- **Endpoints (`routes/api.php:713-719`)**:
  - `ANY /procurementsupplier/listing` → `Supplier::with(['supply_type','createdby','updatedby'])->whereIn('supplier_type', [1, 2])`
  - `GET /procurementsupplier/listing-excel-open` → `SUPPLIER LIST.xlsx` (`SupplierList.php`: Landscape A4, navy header `#1B2E6B`, zebra rows `#c9d0e7`, 11 columns `S#`, `Name`, `Supplier Type`, `Address`, `Phone Number`, `Contact Person`, `Bank Number`, `Bank Name`, `IF`, `ICE`, `Note`).
  - `POST /procurementsupplier/add`, `GET /procurementsupplier/edit/{id}`, `GET /procurementsupplier/view/{id}`, `POST /procurementsupplier/update`, `GET /procurementsupplier/delete/{id}`.
- **Downstream Consumers**:
  - **Raw Materials** (`raw_materials.supplierId` — reception & lot traceability)
  - **Daily Report Section 2** (`"{supplier_name} ({raw_materials.note})"`)
  - **Raw Materials Pricing** (supplier filter & display)
  - **Supplier Balances** (`procurement/suppliers-balance` — payable reconciliation)

---

## 2.3 Reference Bugs in Procurement Suppliers (Do NOT Copy!)

| # | Location in Reference Repo | Bug | Status in `FFIERP-main` |
|---|---|---|---|
| **S1** | `ProcurementSupplierController.php:110, 224` | `$product->contact_person = $request['address'];` — **overwrites `contact_person` with `address` on BOTH create and update!** | **Already fixed** in `FFIERP-main` (`supplier-form.tsx:141`)! |
| **S2** | `ProcurementSupplierController.php:89-98` | Forces `address`, `contact_person`, `phone_number`, `bank_number`, `bank_name`, `if`, `ice` as `required`, causing users to enter dummy `'-'` and `'0'` values. | **Already improved** in `FFIERP-main` (only `name` & `supplier_type` required)! |
| **S3** | `ProcurementSupplierController.php:263` | Hard-deletes supplier without checking if linked to `raw_materials` or `suppliers_raw_materials_costs`. | **Still missing** in `FFIERP-main` (`procurement/suppliers/page.tsx:165`) — must add referential integrity guard! |
| **S4** | `ProcurementSupplierController.php:60` | Excel export endpoint has no auth/permission check. | Handled client-side in `FFIERP-main`. |

---

## 2.4 Gap Analysis: Current `FFIERP-main` Procurement Suppliers

Files audited: `src/app/(dashboard)/procurement/suppliers/page.tsx`, `add/page.tsx`, `src/components/procurement/supplier-form.tsx`

- **Already Production-Ready**:
  - Dedicated `procurement_suppliers` collection with all 10 reference fields + `currency` + full `created_by/at` & `updated_by/at` audit display.
  - `usePermissions('procurement.suppliers')` (`canAdd`, `canUpdate`, `canDelete`), column filters, search, sorting, pagination, column visibility, density, fullscreen, and Excel export.
- **Small Remaining Gaps to Tighten**:
  1. **Referential Integrity on Delete (`procurement/suppliers/page.tsx:161-182`)**: Before `deleteDoc(doc(db, 'procurement_suppliers', id))`, check `raw_materials` (`where('supplierId', '==', id)`) and `supplier_payments` (`where('supplierId', '==', id)`) — block deletion with a clear message if linked records exist!
  2. **Form-Level Permission Guards (`supplier-form.tsx`)**: Enforce `canAdd` (when `mode === 'add'`) and `canUpdate` (when `mode === 'edit'`) inside `ProcurementSupplierForm` so direct URL navigation is protected.
  3. **Duplicate Name / ICE Warning**: Check for existing `procurement_suppliers` with the same normalized `name` (or non-empty `ICE`) before creating a duplicate.
  4. **Fix Pricing Page Lookup (PG1)**: Point `procurement/prices/page.tsx:175` to `procurement_suppliers` so suppliers created here work seamlessly in Raw Materials Pricing!

---

## 3. Target Implementation Checklist for `FFIERP-main`

### Raw Materials Pricing
- [ ] Switch `procurement/prices/page.tsx:175` from `suppliers` to **`procurement_suppliers`**.
- [ ] Replace legacy Avocado/Decay pricing fields in both `procurement/prices/page.tsx` and `raw-material-pricing/[id]/edit/client.tsx` with Frozen Fruits **`Currency`**, **`Grade A Price`**, **`Grade B Price`** (`>= 0`).
- [ ] Compute & persist **`totalAmount = (gradeABlWeight × gradeAPrice) + (gradeBBlWeight × gradeBPrice)`** (falling back to `gradeANetWeight` / `gradeBNetWeight` if BL weights are absent) alongside `pricedBy`, `pricedAt`, `updatedBy`, `updatedAt`.
- [ ] Display 4 KPI cards (`Total Weight`, `Grade A Average Buying`, `Grade B Average Buying`, `Total Receptions`) using weighted average with divide-by-zero guards, and apply filters across all 3 tabs + Excel export (`RAW MATERIAL PRICING.xlsx`, 17 columns).
- [ ] Scope all queries to active `selectedSeasonId`, enforce `usePermissions('procurement.prices')`, and guard `Delete` against consumed pallets (`production_feeds` / `raw_materials_stocks`).

### Procurement Suppliers
- [ ] Add referential integrity check before deleting a `procurement_suppliers` doc (`raw_materials` & `supplier_payments`).
- [ ] Enforce `canAdd` / `canUpdate` inside `ProcurementSupplierForm` and warn on duplicate supplier `name` or `ICE`.
