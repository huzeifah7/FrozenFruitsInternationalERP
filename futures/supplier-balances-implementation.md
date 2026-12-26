# Procurement — Supplier Balances Module (Complete Business Logic, Conditions & Implementation Spec)

> **Reference Repositories Analyzed (Read-Only — Zero Code Modified)**
> - Backend (Laravel): `frozen-fruits-backend` (`RawMaterialSupplierController.php` lines 1–4043, `SuppliersRawMaterialsCost.php`, `RawMaterialsSuppliersSituations.php`, `RawMaterial.php`, `routes/api.php` lines 337–363)
> - Frontend (React): `frozen-fruits-frontend` (`src/rawmaterialsoldessuppliers/SoldesSupplier.jsx`, `SupplierBalanceDetails.jsx`, `AddSupplierPayment.jsx`, `EditSupplierPayment.jsx`)
> - Target Codebase Audited (`FFIERP-main`): `src/app/(dashboard)/procurement/suppliers-balance/page.tsx`, `src/app/(dashboard)/procurement/suppliers-balance/[id]/client.tsx`

---

## 1. Module Architecture & Subsystems

**Supplier Balances** (Module ID **`201`** in the reference repo) is the financial reconciliation hub between **Production → Raw Materials**, **Procurement → Raw Materials Pricing**, and **Supplier Payments / Advances / Periodic Situations**.

It consists of **3 tightly integrated subsystems**:

```
raw_materials (priced total_amount per reception)
       +
suppliers_raw_materials_costs (operation = 1: Manual Solde / Opening Debit)
       │
       ▼  TOTAL PAYABLE (amount_all)
       │
       │  MINUS (−)
       ▼
suppliers_raw_materials_costs (operation = 2: Avance, operation = 3: Payment)
       │
       ▼  OPEN BALANCE (situation = amount_all - amount_paid)
       │
       ├──► 1. Overview Listing & Global KPIs (Group By Supplier + All Payments + PDF/Excel)
       ├──► 2. Supplier Detail Ledger (Solde Tab + Payments/Advances Tab + Date & Product Filters)
       └──► 3. Periodic Situations (raw_materials_suppliers_situations: Snapshot, Carry-Over Credit, Excel/PDF)
```

---

## 2. Database / Collection Schema Mapping

### 2.1 `suppliers_raw_materials_costs` (Season 2: `suppliers_raw_materials_costs_two_seasons`)

| Laravel Column | Type | Meaning & Role | Recommended Firestore Field (`supplier_payments`) |
|---|---|---|---|
| `id` | bigint | Primary key | Doc ID (`string`) |
| `supplier` | int/fk | FK → `suppliers.id` | `supplierId` (`string`) + cached `supplierName` |
| `date` | date | Operation date (`YYYY-MM-DD`) | `date` (`string`) |
| `operation` | int/fk | **`1` = Solde (Debit/Opening Balance)**, **`2` = Avance (Advance)**, **`3` = Payment** (`RawMaterialsSoldesCabraneOperation`) | `operationType` (`'Solde' \| 'Avance' \| 'Payment'`) |
| `cost` | double | Entered amount (used for `operation IN [2, 3]` and in Situation calc for `operation = 1`) | `amount` (`number`) |
| `final_amount` | double | Set equal to `amount` when `operation == 1` (used in Overview & Detail payable totals) | *(derived from `amount` when `operationType === 'Solde'`)* |
| `payment_type` | int/fk | For `operation IN [2, 3]`: `1` = `Bank Transfer`, `2` = `Cash`, `3` = `Cheque` (`ExpensesPaymentMethod`); `0` for `Solde` | `paymentType` (`'Bank Transfer' \| 'Cash' \| 'Cheque' \| null`) |
| `note` | text | Required note/reference (also copied to `lot_number` when `operation == 1`) | `note` (`string`) |
| `raw_material_id` | int/fk\|null | Optional link to a raw material row | `rawMaterialId` (`string \| null`) |
| `created_by` / `updated_by` | int/fk | Audit user IDs + timestamps | `createdBy`, `createdAt`, `updatedBy`, `updatedAt` |
| *(Season routing)* | — | Table split in Laravel | `season_id` (`string`, active season ID) |

### 2.2 `raw_materials_suppliers_situations` (Season 2: `raw_materials_suppliers_situations_two_seasons`)

| Laravel Column | Type | Meaning & Role | Recommended Firestore Field (`supplier_situations`) |
|---|---|---|---|
| `id` | bigint | Primary key | Doc ID (`string`) |
| `supplier` | int/fk | FK → `suppliers.id` | `supplierId` (`string`) + cached `supplierName` |
| `auto_id` | int | Per-supplier sequential statement number (`1, 2, 3...`) | `statementNumber` (`number`) |
| `start_date` / `end_date` | datetime | Receptions period (`startOfDay`..`endOfDay`) | `startDate` / `endDate` (`string`, `YYYY-MM-DD`) |
| `start_date_payment` / `end_date_payment` | date | Payments period (matches `start_date`..`end_date` on add) | `startDatePayment` / `endDatePayment` (`string`) |
| `total_bl_net_weight` | double | Sum of BL net weights in period | `totalBlNetWeight` (`number`) |
| `total_net_weight` | double | Sum of scale pallet net weights in period | `totalNetWeight` (`number`) |
| `sum_final_amount` | double | `SUM(raw_materials.total_amount) + SUM(Solde operations)` in period | `totalPayableAmount` (`number`) |
| `paid_amount` | double | `SUM(Avance + Payment in period) + previousCreditCarryOver` | `paidAmount` (`number`) + `previousAdvanceCarryOver` (`number`) |
| `solde` | double | `sum_final_amount - paid_amount` *(negative = supplier credit/advance carried forward!)* | `openBalance` (`number`) |
| `created_by` / `created_at` | int / ts | Audit metadata | `createdBy`, `createdAt`, `updatedBy`, `updatedAt`, `season_id` |

---

## 3. All Business Logic & Conditions (Zero-Omission Specification)

### 3.1 Permissions & Routes (Module ID `201`)
- Frontend checks `FindModuleById(201)` on both `SoldesSupplier.jsx` and `SupplierBalanceDetails.jsx`:
  - `list === 1`: Required to view overview tables, supplier detail tabs, and export buttons.
  - `add === 1`: Unlocks `Add Payment` modal and `Add Situation` modal.
  - `update === 1`: Unlocks `Edit Payment` modal and `Update / Edit Situation` actions.
  - `delete === 1`: Unlocks `Delete Payment` and `Delete Situation`.
- Active Backend Endpoints (`routes/api.php:337-363`):
  - **Overview**: `POST /trader-farmer-supplier-cost-new`, `GET /supplier-balances-excel/`, `GET /supplier-balances-pdf/`
  - **Detail Ledger**: `GET /supplier-balances/supplier-list-details-new-server/{id}`, `ANY /supplier-balances/listing-supplier-pdf-new-server`, `GET /supplier-balances/listing-supplier-excel-open-new-server`
  - **Payments CRUD**: `POST /supplier-balances/add-payment`, `GET /supplier-balances/edit-supplier-payment/{id}`, `POST /supplier-balances/update-payment`, `POST /supplier-balances/update-payment-supplier`, `GET /trader-farmer-supplier-cost/delete-payment/{id}`
  - **Situations CRUD & Statements**: `POST /supplier-balances/add-situation`, `POST /supplier-balances/edit-update-situation`, `GET /supplier-balances/update-situation/{situation_id}`, `GET /supplier-balances/all-situation/{situation_id}`, `GET /trader-farmer-supplier-cost/delete-situation/{id}`, `GET /supplier-balances/listing-supplier-situation-excel/{situation_id}`, `GET /supplier-balances/listing-supplier-situation-pdf/{situation_id}`.

---

### 3.2 Core Financial Formula (Overview & Detail)

For each supplier within the active season (`created_at BETWEEN season_start..season_end`):

1. **Total Payable Amount (`amount_all`)**:
   ```text
   amount_all_1 = SUM(raw_materials.total_amount WHERE supplier = :id)
   amount_all_2 = SUM(suppliers_raw_materials_costs.final_amount WHERE supplier = :id AND operation = 1 [Solde])
   amount_all   = amount_all_1 + amount_all_2
   ```
2. **Total Paid Amount (`amount_paid`)**:
   ```text
   amount_paid = SUM(suppliers_raw_materials_costs.cost WHERE supplier = :id AND operation IN (2 [Avance], 3 [Payment]))
   ```
3. **Open Balance (`situation`)**:
   ```text
   situation = amount_all - amount_paid
   ```
   - `situation > 0`: Company owes the supplier.
   - `situation < 0`: Supplier has been overpaid / holds an unconsumed Advance (credit carry-over).
4. **Global Overview KPIs**:
   - `tab_total_amount` = $\sum \text{amount\_all}$
   - `tab_paid_amount` = $\sum \text{amount\_paid}$
   - `tab_open_amount` = `tab_total_amount - tab_paid_amount`

---

### 3.3 Operation Rules in Add / Edit Payment (`AddSupplierPayment.jsx` & `addSupplierPayment`)

- **Required Validation**: `supplier`, `date`, `amount`, `operation`, `note`.
- **Dynamic Payment Type Rule**:
  - When `operation === '1'` (`Solde` — Manual Debit / Opening Balance):
    - Hides `Payment Type` dropdown (`payment_type = 0`).
    - Backend sets **`final_amount = amount`** AND **`lot_number = note`**, AND also stores `cost = amount`.
    - Appears inside the **Solde (Receptions)** ledger tab — **NOT** in the `Payments` tab!
  - When `operation === '2'` (`Avance`) OR `operation === '3'` (`Payment`):
    - Shows `Payment Type` dropdown with 3 options: **`1 = Bank Transfer`**, **`2 = Cash`**, **`3 = Cheque`**.
    - Appears in the **Payments** tab on Overview AND **Payments & Advances** tab on Supplier Detail!

---

### 3.4 Supplier Detail Ledger (`listingSupplierDetailsNewServer`)

- **Filters**: `start_date`..`end_date` (filters `raw_materials` on `shift_date` and `suppliers_raw_materials_costs` on `date`), plus `product` filter (`raw_materials.product_name LIKE '%{product}%'`).
- **3 Tabs on `SupplierBalanceDetails.jsx`**:
  1. **Solde (Receptions + Manual Soldes)**:
     - Merges all priced/unpriced `raw_materials` rows (with `id > 656 || id in [630,604,643,440,652,644]` BL weight rule, `grade_a/b_bl_weight`, `grade_a/b_net_weight`, `grade_a/b_price`, `final_amount = total_amount`) **TOGETHER WITH** all `operation = 1 (Solde)` manual debit entries, sorted descending by `date`.
  2. **Payments & Advances**:
     - Lists `suppliers_raw_materials_costs` where `operation IN (2, 3)` with `Date`, `Amount`, `Operation` (`Avance`/`Payment`), `Payment Type`, `Note`, plus `Edit` & `Delete` actions.
  3. **Situations**:
     - Lists saved `raw_materials_suppliers_situations` statements for that supplier, returning `previous_situation_date` (the `end_date` of the latest situation) so the user knows where to start the next closing period!
     - Each Situation row supports **Recalculate/Refresh**, **Edit Date Range**, **Download Excel**, **Download PDF**, and **Delete**.

---

### 3.5 Periodic Situation Closing & Negative Balance Carry-Over (`addSupplierSituation`)

Handler: `RawMaterialSupplierController::addSupplierSituation` (lines 550–767)

1. Computes per-supplier sequential `auto_id = MAX(auto_id WHERE supplier = :id) + 1`.
2. Sums `raw_materials` (`total_amount`, `total_net_weight`, `net_weight`, `grade_a_bl_weight + grade_b_bl_weight`) between `start_date..end_date`.
3. Sums `suppliers_raw_materials_costs` between `start_date..end_date`:
   - `solde_amount` (`operation = 1`)
   - `paid_amount` (`operation IN [2, 3]`)
4. **Automatic Advance / Credit Carry-Over (lines 640–649)**:
   ```php
   $old_adv = RawMaterialsSuppliersSituations::where('supplier', $request['supplier'])
       ->orderBy('auto_id', 'desc')
       ->first();
   if (!empty($old_adv) && $old_adv->solde < 0) {
       $old_advance_amount = abs($old_adv->solde);
   }
   $paid_amount += $old_advance_amount;
   ```
   - If the **previous Situation** ended with a **negative `solde`** (meaning the company overpaid / gave an advance exceeding deliveries in the prior period), **`abs(previous_solde)` is automatically carried forward into the new period's `paid_amount`**!
5. Persists `sum_final_amount = raw_total + solde_amount`, `paid_amount`, and `solde = sum_final_amount - paid_amount`.

---

## 4. Known Bugs in Reference Repo (Do NOT Copy Blindly!)

| # | Location in Reference Repo | Bug | Fix in `FFIERP-main` |
|---|---|---|---|
| **R1** | `RawMaterialSupplierController.php:130` | `if ($count_all > 0)` **hides any supplier who received an Advance (`Avance`) or Opening `Solde` before their first delivery**, AND excludes their payments from Global KPI `tab_paid_amount`! | Show every supplier where `noOfReception > 0 || totalAmount !== 0 || paidAmount !== 0`! |
| **R2** | `RawMaterialSupplierController.php:653-655` | `if (isset($raw_material['id']) && $raw_material['id'] > 357)` — `id` was never selected in the `GROUP BY supplier` aggregate query, so this condition is **ALWAYS FALSE**! | Compute BL weight per row (`SUM(CASE WHEN ...)` or consistent `gradeABlWeight + gradeBBlWeight`) inside the aggregation. |
| **R3** | `RawMaterialSupplierController.php:603 vs 2631` | `addSupplierSituation` filters `raw_materials` by **`date_time`**, while `listingSupplierDetailsNewServer` filters by **`shift_date`** — causing midnight (`00:00–07:29`) Shift 2 lots to land in different periods! | Filter consistently on **`shiftDate`** everywhere. |
| **R4** | `RawMaterialSupplierController.php:675, 712` | Season 2 `addSupplierSituation` forgets `where('supplier', ...)` on `auto_id` AND queries **Season 1** `SuppliersRawMaterialsCost` instead of `SuppliersRawMaterialsCostsTwoSeason`! | Scope every Firestore query dynamically by `selectedSeasonId` and `supplierId`. |
| **R5** | `RawMaterialSupplierController.php:109` | Overview sums legacy `net_weight` instead of `grade_a_bl_weight + grade_b_bl_weight` for modern receptions (`id > 357`), and `SoldesSupplier.jsx:133` labels the column `'Total BL Net Weight'` while reading `sum_total_net_weight` (scale pallet weight)! | Display both **Total BL Weight** and **Total Scale Net Weight** accurately. |

---

## 5. Gap Analysis: Current `FFIERP-main` Supplier Balances

Files audited:
- `src/app/(dashboard)/procurement/suppliers-balance/page.tsx` (565 lines)
- `src/app/(dashboard)/procurement/suppliers-balance/[id]/client.tsx` (1044 lines)

### Critical Financial Bugs & Missing Features Found in `FFIERP-main`

| # | Severity | Where in `FFIERP-main` | Bug / Missing Feature |
|---|---|---|---|
| **SB1** | **CRITICAL (Financial Accounting Bug!)** | `suppliers-balance/page.tsx:125-131, 148` vs `[id]/client.tsx:180-185` | **Overview page treats `'Solde'` (Opening Debit) as `paidAmount` (Credit)!** On the Detail page (`[id]/client.tsx:181`), `operationType === 'Solde'` correctly ADDS to `solde` (payable). On the Overview page (`page.tsx:128`), EVERY `supplier_payments` row — including `'Solde'`! — is added to `paidAmount` (subtracted from open balance!) and listed in the `Payments` tab! This causes a **`2 × Solde` discrepancy** between the Overview page and the Detail page! |
| **SB2** | **CRITICAL (Wrong Domain Pricing Formula!)** | `suppliers-balance/page.tsx:99-116` & `[id]/client.tsx:139-158` | Still uses the **legacy Avocado/Decay formula** (`(blNetWeight - decayNetWeight) * price * rebateFactor + decayNetWeight * decayPrice - workerCost`) — **completely ignoring `gradeAPrice`, `gradeBPrice`, `gradeABlWeight`, `gradeBBlWeight`, and saved `totalAmount`!** Every Frozen Fruits reception priced with Grade A/B shows **`0.00 MAD`**! |
| **SB3** | **CRITICAL (Dead Export Buttons!)** | `suppliers-balance/page.tsx:286-297` & `[id]/client.tsx:467-478` | All four **Export PDF** and **Export Excel** buttons across BOTH Overview and Detail pages have **ZERO `onClick` handlers** — clicking them does nothing! |
| **SB4** | **HIGH (Missing Periodic Situations & Credit Carry-Over)** | `[id]/client.tsx:275-320` | The `Situation` tab is only a read-only running ledger. Completely missing **`supplier_situations` persistence**: cannot create/save a periodic closing Situation (`startDate..endDate`), cannot automatically carry forward negative `openBalance` (advance credit) from the previous Situation, cannot recalculate/edit/delete a Situation, and cannot download formal Situation PDF/Excel statements! |
| **SB5** | **HIGH (Hardcoded `paymentType` & Dead Date Filters)** | `[id]/client.tsx:95-96, 394, 404` | `handlePaymentSubmit` hardcodes `paymentType: paymentOperation === 'Payment' ? 'Bank Transfer' : '—'` — users **cannot choose `Bank Transfer`, `Cash`, or `Cheque`** (and `Avance` always gets `'—'`!). Also `startDate`/`endDate` filter inputs are never applied to `calculatedInfo`, `allSoldes`, `allPayments`, or `situations`, and there is no `Product` filter! |
| **SB6** | **HIGH (Missing `season_id` & `usePermissions` + Hidden Pre-Harvest Advances)** | `suppliers-balance/page.tsx:68-76, 144` & `[id]/client.tsx:122-135` | Neither page filters by `selectedSeasonId`, neither saves `season_id` on `supplier_payments`, neither enforces `usePermissions('procurement.suppliers-balance')`, and `page.tsx:144` (`.filter(s => s.noOfReception >= 1)`) hides suppliers who received an Advance before their first reception! |

---

## 6. Target Implementation Checklist for `FFIERP-main`

- [ ] **Fix SB1 immediately**: On `suppliers-balance/page.tsx`, split `supplier_payments` identically to `[id]/client.tsx`: `operationType === 'Solde'` adds to `totalAmount` (payable), while `operationType ∈ ['Avance', 'Payment']` adds to `paidAmount` and appears in the `Payments` tab.
- [ ] **Fix SB2**: Read `rm.totalAmount` directly when present, or compute `(gradeABlWeight × gradeAPrice) + (gradeBBlWeight × gradeBPrice)` (with pallet-weight fallback) consistently across Pricing, Overview, Detail, and Situations.
- [ ] **Fix SB6**: Scope `raw_materials`, `supplier_payments`, and `supplier_situations` by active `selectedSeasonId`; enforce `usePermissions('procurement.suppliers-balance')` (`canView`, `canAdd`, `canUpdate`, `canDelete`); show any supplier with `noOfReception > 0 || totalAmount !== 0 || paidAmount !== 0`.
- [ ] **Fix SB5**: Add interactive `Payment Type` selector (`Bank Transfer` | `Cash` | `Cheque`) shown whenever `operationType ∈ ['Avance', 'Payment']` in both Add & Edit Payment modals; wire `startDate`, `endDate` (on `shiftDate` / `payment.date`), and `Product` filters to all detail KPIs and tabs.
- [ ] **Fix SB4**: Implement persistent `supplier_situations` collection (`statementNumber` sequential per supplier, `startDate..endDate`, automatic carry-over of `abs(prev.openBalance)` when `prev.openBalance < 0`, Recalculate/Edit/Delete, and formal Situation PDF & Excel statement downloads).
- [ ] **Fix SB3**: Wire real Excel (`exceljs`) and PDF (`jspdf`) exports to all Overview and Detail export buttons.
