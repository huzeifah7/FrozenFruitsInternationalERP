# Supply Chain — Consumables Module (Complete Business Logic, Relationships & Gap Audit)

> **Scope Analyzed (Read-Only Audit of `FFIERP-main` + Frozen Fruits Reference Spec)**
> - **Reference Spec Mapped**: `frozen-fruits-backend` (`Consumable`, `ConsumablesSupplier`, `HelperController::productionTypesConsumable`, `DailyProductionReportController` Sec 3 & Sec 6, `StockFollowUpController`)
> - **Target Codebase Audited (`FFIERP-main`)**:
>   - `src/app/(dashboard)/supply-chain/consumables/page.tsx`
>   - `src/app/(dashboard)/supply-chain/consumables/add/page.tsx`
>   - `src/app/(dashboard)/supply-chain/consumables/[id]/client.tsx`
>   - `src/app/(dashboard)/supply-chain/consumables/[id]/edit/client.tsx`
>   - `src/lib/stock-situation-utils.ts`
>   - `src/app/(dashboard)/supply-chain/stock-situation/add/page.tsx`
>   - `src/app/(dashboard)/supply-chain/stock-inventories/add/page.tsx`
>   - `src/app/(dashboard)/supply-chain/inventories/add/page.tsx`
>   - `src/components/production/production-output-form.tsx`

---

## 1. Module Architecture & Role in the ERP

**Supply Chain → Consumables** (`consumables` — global master-data collection in `firestore-override.ts`, permission key `supply-chain.consumables`) is the **single catalog of packaging materials and plant consumables** used across **Supply Chain** and **Production**.

A Consumable belongs to one of **two operational categories**:
1. **Packaging Materials (`is_packaging = true`)**: Cartons, crates, and liners used to pack Finished or Semi-Finished fruit pallets (e.g., `Carton 10 KG`, `Carton 20 KG`, `Plastic Crate`). They power the **Packaging Type** selector in **Production Output** and supply the standard carton weight (`kg`) for **Daily Report Section 3 (`Conditionnement PF`)**.
2. **Non-Packaging Operational Consumables (`is_packaging = false`)**: Strapping (`FEUILLARD`), stretch film (`Film Alimentaire / Cellophane`), tape (`Scotch`), polythene liners (`PL 10 KG`, `PL 20 KG`), wooden pallets (`PALLET`), pallet caps (`CHAPEAU PALETTE`), cardboard corners (`Corners`), and clips (`Chappes`). They are tracked in **Supply Chain Stock Situation**, **Stock Inventories**, and **Daily Report Section 6 (`Les Consommables`)**.

```mermaid
flowchart LR
    SUP["supply_chain_suppliers\n(Packaging & Material Suppliers)"] -->|"associated suppliers"| CONS["consumables\n(Global Master Catalog)"]

    CONS -->|"is_packaging = true\n& weight_per_unit / kg"| POUT["Production Output\n(Packaging Type +\nFEUILLARD auto-OUT)"]
    CONS -->|"boxes × kg (Sec 3)\n& 6 Consumables (Sec 6)"| DREP["Daily Report\n(Rapport Journalier)"]
    CONS -->|"IN / OUT movements\n+ auto-deductions"| SIT["Supply Chain\nStock Situation\n(stock_situations +\nstock_situation_counters)"]
    CONS -->|"Physical count"| INV["Supply Chain\nStock Inventories\n(stock_inventories)"]
```

---

## 2. Database / Collection Schema Mapping

### `consumables` (Global Collection — Not Partitioned by `season_id`)

| Reference Laravel (`consumables`) | Current `FFIERP-main` Field | Type | Meaning & Role | Recommended Target Field |
|---|---|---|---|---|
| `id` | Doc ID | `string` | Primary key | Doc ID (`string`) |
| `consumable_name` | `name` | `string` | Unique display name (required) | `name` (`string`, required) |
| — | `normalizedName` | `string` | Lowercase/trimmed collapsed name for duplicate checks | `normalizedName` (`string`, always set!) |
| `packaging` (`0/1`) | `is_packaging` | `boolean` | Marks packaging materials selectable in Production Output | `is_packaging` (`boolean`) |
| `kg` | `weight_per_unit` | `number` | Standard carton capacity in KG (`10`, `20`, etc.) for Daily Report Sec 3 | `weight_per_unit` (`number`, KG capacity) + optional `emptyTareKg` (`number`, empty carton tare) |
| — | `feuillardConsumptionPerPallet` | `number` | KG of strapping auto-consumed per Production Output pallet (when `FEUILLARD`) | `feuillardConsumptionPerPallet` (`number`) |
| `critical_level` | `critical_level` | `number` | Red alert threshold for Stock Situation | `critical_level` (`number`, `>= 0`) |
| `average_level` | `average_level` | `number` | Amber warning / target level (`>= critical_level`) | `average_level` (`number`, `>= critical_level`) |
| `consumables_suppliers` (pivot) | `suppliers` | `string[]` | Currently stores **supplier display names** from 3 merged collections | `supplierIds` (`string[]` FKs → `supply_chain_suppliers.id`) + cached `suppliers` (`string[]`) |
| `unit` *(recommended)* | *(missing)* | `string` | Unit of measure (`PCS`, `Carton`, `Roll`, `KG`, `Box`) | `unit` (`string`, e.g., `'PCS' \| 'KG' \| 'Roll' \| 'Box'`) |
| — | *(missing)* | `string` | Optional mapping to Daily Report Section 6 slot | `dailyReportSlot` (`'cellophane' \| 'scotch' \| 'pl_10_kg' \| 'pl_20_kg' \| 'carton_10_kg' \| 'carton_20_kg' \| null`) |
| `description` | `description` | `string` | Technical specs / dimensions / usage notes | `description` (`string`) |
| `created_by` / `updated_by` | `created_by` / `updated_by` | `string` | Audit user email/ID | `created_by`, `created_by_name`, `created_at` / `updated_by`, `updated_by_name`, `updated_at` |

---

## 3. All Business Logic & Cross-Module Rules

### 3.1 Duplicate Prevention
- On **Add** and **Edit**, compute `normalizedName = name.trim().toLowerCase().replace(/\s+/g, ' ')`.
- Query `consumables` where `normalizedName == normalizedName` (excluding current `id` on Edit) — **also fallback-compare against all loaded `name`s** so legacy docs without `normalizedName` cannot be duplicated.

### 3.2 Threshold Validation (`critical_level` vs `average_level`)
- Both levels must be `>= 0`.
- `average_level` should be **`>= critical_level`** (warn or block if `average_level > 0 && average_level < critical_level`) so Stock Situation alert badges work logically:
  - `available <= critical_level` → **Critical (Red)**
  - `critical_level < available <= average_level` → **Warning / Low (Amber)**
  - `available > average_level` → **Healthy (Green)**

### 3.3 Packaging Material Rules (`is_packaging = true`)
- Appears in **Production Output → Packaging Type** dropdown (`production-output-form.tsx`).
- Provides **`weight_per_unit`** (stored as `packagingWeightKg` snapshot on `production_output`), which **Daily Report Section 3 (`Conditionnement PF`)** multiplies by `SUM(boxes)` to compute theoretical Finished Product weight (`boxes × kg`) and `Rendement PF %`.
- Note on tare vs capacity: `weight_per_unit` represents the **standard filled carton weight (`10 KG` / `20 KG`)**, whereas empty carton tare (`boxWeight`) is entered separately per box on Production Output (or stored as optional `emptyTareKg`).

### 3.4 Automatic Consumption Hooks (`stock-situation-utils.ts` + Production Output)
When a **Finished** Production Output pallet is created, edited, or deleted at `locationId`:
1. **`FEUILLARD` Explicit Auto-OUT**:
   - Finds consumable matching `isFeuillard(name)` (`feuillard | roll | strap | bande`) with `feuillardConsumptionPerPallet > 0`.
   - Writes an explicit `'OUT'` document in `stock_situations` (`sourceType: 'production_consumption'`, `sourceId: outputId`, `quantity: feuillardConsumptionPerPallet`) and cleans/recreates it on Edit or Delete.
2. **Stock Situation Counter Auto-Deductions (`calculateConsumableLocationStock`)**:
   - Recomputes `stock_situation_counters/{seasonId}_{locationId}_{consumableId}`:
     - `manualIn` / `manualOut`: summed from `stock_situations` + `manual_stock_adjustments` for `(seasonId, locationId, consumableId)`.
     - `autoOut` derived from Finished `production_output` pallets at `(seasonId, locationId)`:
       - `Corners` (`isCorner`): `finishedPallets × 4`
       - `CHAPEAU PALETTE` (`isChapeau`): `finishedPallets × 1`
       - `PALLET` (`isPallet`): `finishedPallets × 1`
       - `Chappes / Clips` (`isChappes`): `9 units` per `4 KG` pallet, `7 units` otherwise → deducts full boxes of `2000` (`Math.floor(units / 2000) * 2000`), keeping `remainingBalance = units % 2000`.
       - `Packaging Cartons` (`packagingTypeId === consumableId`): `SUM(item.numberOfBoxes)`.
       - `FEUILLARD`: `autoOut = 0` (already deducted via explicit `manualOut` in `stock_situations`).
     - **`available = manualIn - manualOut - autoOut`**.
3. **Stock Situation `OUT` Validation (`supply-chain/stock-situation/add`)**:
   - Filters allowed suppliers for each row by `consumable.suppliers`.
   - Prevents `OUT` quantity exceeding `availableStock[consumableId]` (converting `Chappes` boxes × `2000` units).

### 3.5 Referential Integrity on Delete
Before deleting a document from `consumables`:
- Check `production_output` (`where('packagingTypeId', '==', id)`).
- Check `stock_situations` (`items[].consumableId === id`).
- Check `stock_inventories` (`where('consumableId', '==', id)` or `items[].consumableId === id`).
- If any reference exists, **block deletion** (suggest archiving / marking `isActive: false` instead) so historical pallets and stock ledgers never break!

---

## 4. Gap & Bug Audit: Current `FFIERP-main` Consumables Module

Every issue below was verified directly in `FFIERP-main`:

| # | Severity | Where in `FFIERP-main` | Bug / Missing Feature |
|---|---|---|---|
| **C1** | **CRITICAL (Security)** | `consumables/page.tsx`, `add/page.tsx`, `[id]/client.tsx`, `[id]/edit/client.tsx` | **Zero `usePermissions('supply-chain.consumables')` guards!** Any logged-in user can see Add, Edit, and Delete buttons and mutate the catalog. |
| **C2** | **CRITICAL (Data Integrity)** | `consumables/page.tsx:117` | **Unprotected Hard Delete**: `deleteDoc(doc(db, 'consumables', id))` deletes consumables even if used in `production_output`, `stock_situations`, or `stock_inventories` — corrupting packaging names and stock counters! |
| **C3** | **HIGH (Legacy Avocado Seeder Bug)** | `consumables/page.tsx:58-107` | Auto-seeds legacy Avocado/Spanish supplier consumables (`AXAR FUITS`, `JOSE LUIS MONTOSA`) on mount via `localStorage` flag **AND omits `normalizedName`**, causing duplicate checks in `add/page.tsx:108` to miss seeded items! Also seeds old Avocado names instead of Frozen Fruits essentials (`Carton 10 KG`, `Carton 20 KG`, `PL 10 KG`, `PL 20 KG`, `Film Alimentaire`, `Scotch`). |
| **C4** | **HIGH (Weight Semantics Ambiguity)** | `consumables/add/page.tsx:254` & `edit/client.tsx:287` | `weight_per_unit` placeholder says `"e.g. 0.450"` (empty box tare), while the helper text says *"calculate theoretical yields in production"* and Daily Report Sec 3 / Production Validation expect **carton net capacity (`10 KG` / `20 KG`)**! Operators can easily enter `0.45` instead of `10`, breaking Daily Report Sec 3 `boxes × kg` by 22×! |
| **C5** | **HIGH (Fragile Supplier Linking)** | `consumables/add/page.tsx:68-90` & `edit/client.tsx:73-95` | Merges **3 separate supplier collections** (`suppliers`, `procurement_suppliers`, `supply_chain_suppliers`) and saves raw **supplier name strings** instead of `supplierIds` from `supply_chain_suppliers`. Renaming a supplier silently breaks `stock-situation/add`'s supplier filtering! |
| **C6** | **HIGH (Auto-Deduction Season & Stage Mismatch)** | `src/lib/stock-situation-utils.ts:116-127` | Queries `production_output` with legacy `where('palletisationType', 'in', ['Final product', ...])` and filters only `data.seasonId` (ignoring `data.season_id` and `totalOutputType === 'Finished'`) — should support both `totalOutputType`/`outputType === 'Finished'` and `season_id || seasonId`! |
| **C7** | **MEDIUM (TypeScript Errors, Dead UI & Missing Export)** | `consumables/page.tsx:174`, `[id]/client.tsx:28`, `[id]/edit/client.tsx:57` | (a) `Filters` button on listing has **no `onClick` handler** (cannot filter by Packaging vs Non-Packaging or Supplier); (b) **No Excel export**; (c) `const { id } = useParams()` causes **`TS2339` compile errors** (missing `params?.id` null check); (d) Detail view hides `feuillardConsumptionPerPallet`; (e) Missing `average_level >= critical_level` validation and `unit` field. |
| **C8** | **MEDIUM (Split Supply Chain Stock Collections)** | `supply-chain/inventories/add/page.tsx` vs `supply-chain/stock-situation` | Legacy `/supply-chain/inventories` writes to `supply_chain_stock` while `/supply-chain/stock-situation` uses `stock_situations` — both consume `consumables`, risking divergent inventory numbers. |

---

## 5. Target Implementation Checklist for `FFIERP-main`

- [ ] **Permissions (C1)**: Enforce `usePermissions('supply-chain.consumables')` (`canList`, `canAdd`, `canUpdate`, `canDelete`) across `page.tsx`, `add/page.tsx`, `[id]/client.tsx`, and `[id]/edit/client.tsx`.
- [ ] **Referential Integrity on Delete (C2)**: Before deleting a consumable, check `production_output`, `stock_situations`, and `stock_inventories`; block deletion with a clear error message listing where it is used (or offer `isActive: false` archive toggle).
- [ ] **Remove Legacy Avocado Seeder & Fix Uniqueness (C3)**: Remove hardcoded `AXAR FUITS / JOSE LUIS MONTOSA` auto-seeding from `page.tsx`, ensure every doc writes `normalizedName`, and validate duplicates case-insensitively against all docs (not only `where('normalizedName', ...)`).
- [ ] **Clarify Carton Capacity vs Empty Tare & Add `unit` (C4)**: Clearly label **`Standard Net Capacity (KG / Carton)`** (`weight_per_unit`, e.g., `10` or `20` KG for Daily Report Sec 3) alongside optional **`Empty Box Tare (KG)`** (`emptyTareKg`, e.g., `0.450`), **`Unit`** (`PCS`, `Carton`, `Roll`, `KG`, `Box`), and optional **`Daily Report Slot`** (`cellophane`, `scotch`, `pl_10_kg`, `pl_20_kg`, `carton_10_kg`, `carton_20_kg`).
- [ ] **Clean Supplier ID Linking (C5)**: Source consumables suppliers primarily from **`supply_chain_suppliers`** (storing `supplierIds: string[]` + cached `suppliers: string[]` for backward compatibility with `stock-situation`).
- [ ] **Sync `stock-situation-utils.ts` (C6)**: Support both `totalOutputType`/`outputType === 'Finished'` and `season_id || seasonId` when computing auto-deductions from `production_output`.
- [ ] **UI Polish, Working Filters, Excel Export & TS Fixes (C7)**:
  - Fix `params?.id` in `[id]/client.tsx` and `[id]/edit/client.tsx` (eliminating `TS2339` errors).
  - Wire Packaging filter (`All | Packaging Only | Non-Packaging`) + Supplier filter + Excel export (`CONSUMABLES_YYYYMMDD.xlsx`).
  - Display `weight_per_unit`, `unit`, and `feuillardConsumptionPerPallet` on listing and detail views, and enforce `average_level >= critical_level` validation.
