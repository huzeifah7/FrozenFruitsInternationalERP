# Supply Chain & Procurement ↔ Production Relationships & Missing Links Audit

> **Scope of Research (Read-Only — Zero Code Modified)**
> - **Reference Backend (`frozen-fruits-backend`)**: `SupplyChainOrdersController.php`, `SupplyChainPackagingListController.php`, `SupplyChainLoadingController.php`, `StockFollowUpController.php`, `StockInventoryController.php`, `ProcurementSupplierController.php`, `RawMaterialSupplierController.php`, `RawMaterialCabranesController.php`, `RawMaterialTransportController.php`, `RawMaterialController.php`, `ProductionOutputController.php`, `DailyProductionReportController.php`.
> - **Target Codebase Audited (`FFIERP-main`)**: `src/app/(dashboard)/supply-chain/**` (`orders`, `packing-lists`, `loadings`, `consumables`, `inventories`, `stock-situation`, `stock-inventories`), `src/app/(dashboard)/procurement/**` (`prices`, `suppliers`, `suppliers-balance`, `cabranes`, `cabrane-situation`, `transports`, `transport-situation`), `src/app/(dashboard)/production/**`.

---

## 1. End-to-End Architecture: Procurement → Production → Supply Chain

```mermaid
flowchart LR
    subgraph PROCUREMENT["Procurement"]
        SUP["procurement_suppliers\n(Farmer / Trader)"]
        CAB["cabranes & transports"]
        PRICE["Raw Materials Pricing\n(grade_a_price, grade_b_price,\ntotal_amount)"]
        BAL["Supplier Balances\n(SUM total_amount - payments)"]
    end

    subgraph PRODUCTION["Production"]
        RM["Raw Materials +\nPalletisations (RM...)"]
        RMS["RM Stock"]
        PF["Production Feeds\n(raw / semifinish)"]
        POUT["Production Output\n(Semi-Fin / Finished PP...)"]
        PORD["Production Orders\n(orders: Confirmed ->\nIn Process -> Finished)"]
        PSTOCK["Production Stocks\n(Produced - Shipped)"]
        DREP["Daily Report\n(Sections 1-6)"]
    end

    subgraph SUPPLY_CHAIN["Supply Chain"]
        SCORD["Supply Chain Orders\n(Finished -> Shipped -> Delivered)"]
        PL["Packing Lists\n(headers + contents:\nitem_location, product, net_weight)"]
        LOAD["Loadings"]
        CONS["Consumables\n(packaging kg) &\nStock Situation"]
    end

    SUP -->|"supplier FK"| RM
    CAB -.->|"cabrane/transport FK\n(optional)"| RM
    RM -->|"grade_a/b weights"| PRICE
    PRICE -->|"writes grade_a/b_price\n& total_amount on RM"| RM
    RM -->|"SUM(total_amount)"| BAL

    RM --> RMS --> PF --> POUT
    PORD -->|"order FK"| POUT
    POUT -->|"output_type = 1"| PSTOCK
    RM & RMS & PF & POUT --> DREP

    PORD -->|"status = Finished"| SCORD
    POUT -->|"pallet_id + order"| PL
    SCORD -->|"order(s)"| PL
    SCORD -->|"Finished order"| LOAD
    PL -->|"MINUS SUM(net_weight)\nby (item_location, product)"| PSTOCK
    PL -->|"MINUS SUM(net_weight)\nby (item_location, product)"| DREP
    CONS -->|"packaging_type (kg)"| POUT
    CONS -->|"boxes × kg (Sec 3)\n& Consumables (Sec 6)"| DREP
```

---

## 2. Part A — Supply Chain ↔ Production Bridges & Gaps in `FFIERP-main`

### 2.1 Verified Reference Bridges (`frozen-fruits-backend`)

| # | Bridge | Reference Tables & Join Keys | Exact Business Logic |
|---|---|---|---|
| **SC-B1** | **Production Orders → Supply Chain Orders** | Shared `orders` table (`ProductionOrdersController` ↔ `SupplyChainOrdersController`) | Production moves orders through `Confirmed → In Process → Finished`. Supply Chain picks up completed orders (`whereIn('order_status', [4, 6, 7])` in `SupplyChainOrdersController:61`) and moves them through **`Shipped → Delivered`**, which in turn updates Contract fulfillment progress! |
| **SC-B2** | **Production Output → Packing Lists** | `productions_outputs.id` ← `supply_chains_packaging_list_contents.production_output_pallet_id` + `orders.id` ← `supply_chains_packaging_list_headers.order` | Packing Lists support **multiple PO Orders** (`implode(",", $order)`), store `order_names` & `contract_names`, and on every content line store **`item_location`** (`location_tables.id`), **`product`**, **`packaging_type`**, **`net_weight`**, and **`production_output_pallet_id`**. |
| **SC-B3** | **Packing Lists → Production Stocks & Daily Report Sec 5** | `supply_chains_packaging_list_contents` (`c.item_location`, `c.product`, `c.net_weight`, `c.id != 1`) → `ProductionOutputController::productionStocks` & `DailyProductionReportController::dailyReportsDetails` | Every shipped line item deducts `c.net_weight` from the station's Finished Goods stock (`available_quantity = produced - shipped`)! |
| **SC-B4** | **Consumables → Production Output & Daily Report** | `consumables.id` (`kg` per carton) ← `productions_outputs.packaging_type`; `stock_follow_ups` + `stock_follow_up_quanities` (`IN`/`OUT` by `(consumable, location)`) | Packaging consumables provide the standard carton weight (`kg`) multiplied by `SUM(boxes)` in Daily Report Section 3 (`Conditionnement PF`), and track carton/film/liner inventory per processing line. |

### 2.2 Broken & Missing Supply Chain ↔ Production Links in Current `FFIERP-main`

| # | Severity | Where in `FFIERP-main` | What Is Broken / Missing |
|---|---|---|---|
| **SC1** | **CRITICAL (Live Workflow Deadlock!)** | `src/app/(dashboard)/production/orders/page.tsx:78` vs `src/app/(dashboard)/supply-chain/orders/page.tsx:87, 96, 203` vs `src/app/(dashboard)/supply-chain/loadings/add/page.tsx:103` | **Status name mismatch (`'Finished'` vs `'Produced'`)!** Production can ONLY mark completed orders as **`'Finished'`**, yet **Supply Chain Orders** ONLY allows editing **`['Produced', 'Shipped', 'Delivered']`** (blocking `'Finished'`!), AND **Supply Chain Loadings → Add** queries **`where('status', 'in', ['Produced', 'PRODUCED', 'produced'])`**! Result: **No order finished by Production can EVER be loaded or shipped by Supply Chain!** |
| **SC2** | **CRITICAL** | `src/app/(dashboard)/supply-chain/packing-lists/add/page.tsx` | **`packingLists.items[]` has NO `itemLocationId` (station ID)** and header only accepts a single `orderId` (no multi-order support). Without `itemLocationId`, **Production Stocks** and **Daily Report Section 5** cannot deduct shipped weights per station! |
| **SC3** | **HIGH** | `src/app/(dashboard)/supply-chain/packing-lists/add/page.tsx:263` | Queries `collection(db, 'production_output')` by `where('orderPoId', '==', watchOrderId)` **without filtering `outputType === 'Finished'`** (could pull Semi-Finished pallets into a shipment!) and **without excluding pallets already shipped** in another Packing List (risk of double-shipping!). |
| **SC4** | **HIGH** | `src/app/(dashboard)/supply-chain/inventories/page.tsx:41` vs `src/app/(dashboard)/supply-chain/stock-situation/` & `consumables/add/page.tsx:68-70` | **Split & disconnected Supply Chain stock collections**: `supply-chain/inventories` writes to `supply_chain_stock`, while `supply-chain/stock-situation` uses `stock_situations`. Meanwhile, `consumables` has no guaranteed `kg` carton-weight link to `production_output` or `Daily Report Sec 3 & Sec 6`, and `consumables/add` has to merge **3 separate supplier collections** (`suppliers`, `procurement_suppliers`, `supply_chain_suppliers`). |
| **SC5** | **HIGH** | `src/app/(dashboard)/supply-chain/orders/page.tsx:121-136` & `supply-chain/loadings/add/page.tsx:103-123` | **Missing `season_id` filtering** on `orders`, `production_output`, `supply_chain_loadings`, and `packingLists` in Supply Chain pages; and `loadings/add:111` queries `collection(db, 'suppliers')` where `supplier_type == 'Transport'` (ignoring `supply_chain_suppliers` & `transports`). |

---

## 3. Part B — Procurement ↔ Production Bridges & Gaps in `FFIERP-main`

### 3.1 Verified Reference Bridges (`frozen-fruits-backend`)

| # | Bridge | Reference Tables & Join Keys | Exact Business Logic |
|---|---|---|---|
| **PR-B1** | **Procurement Suppliers → Raw Materials** | `suppliers.id` (`supplier_type IN [1=Farmer, 2=Trader]`) ← `raw_materials.supplier` (`ProcurementSupplierController:45`, `RawMaterialController`) | Every Raw Material reception belongs to a Procurement Supplier (`Farmer` or `Trader`). This FK powers Raw Materials listing, Daily Report Section 2 (`"{supplier} ({note})"`), Pricing, and Supplier Balances. |
| **PR-B2** | **Raw Materials ↔ Raw Materials Pricing (`grade_a_price`, `grade_b_price`)** | Same `raw_materials` table! (`RawMaterialController.php:512-530`) | Procurement does **NOT** create a separate pricing table — it updates **`grade_a_price`**, **`grade_b_price`**, **`currency`**, and **`total_amount`** directly on each `raw_materials` row, computing weighted totals from **`grade_a_net_weight × grade_a_price`** + **`grade_b_net_weight × grade_b_price`** (and BL-weight averages). |
| **PR-B3** | **Raw Materials + Payments → Supplier Balances** | `raw_materials` (`SUM(total_amount)`, `SUM(net_weight)`, `SUM(total_net_weight)`) − `suppliers_raw_materials_costs` (`SUM(cost)` where `operation IN (2, 3)`) grouped by `supplier` (`RawMaterialSupplierController:100-125`) | Supplier Balance is dynamically reconciled within the active season (`created_at BETWEEN season_start..season_end`): `Open Balance = Total Priced RM Amount − Total Payments/Advances`. |
| **PR-B4** | **Raw Materials → Cabrane & Transport Situations** | `raw_materials.cabrane → raw_materials_cabrans.id` (`SUM(workers_cost)`) − `raw_materials_soldes_cabranes`; `raw_materials.transport → raw_materials_transports.id` (`SUM(transport_cost)`) − `raw_materials_soldes_transports` | Worker teams (Cabranes) and Transport providers accumulate payable costs directly from `raw_materials` rows within the active season, offset by advances/payments (`operation IN (2, 3)`). |

### 3.2 Broken & Missing Procurement ↔ Production Links in Current `FFIERP-main`

| # | Severity | Where in `FFIERP-main` | What Is Broken / Missing |
|---|---|---|---|
| **P1** | **CRITICAL (Live Broken Join!)** | `src/app/(dashboard)/procurement/prices/page.tsx:175, 209` vs `src/components/production/raw-material-form.tsx` & `procurement/suppliers-balance/page.tsx:65` | **Wrong Supplier Collection!** `Raw Materials` and `Supplier Balances` link `raw_materials.supplierId` to **`procurement_suppliers`**, **but `Procurement → Raw Materials Pricing` (`procurement/prices/page.tsx:175`) fetches `collection(db, 'suppliers')` instead of `procurement_suppliers`!!** Result: supplier lookups (`suppliers.find(s => s.id === id)`) fail for every newly created Raw Material! |
| **P2** | **CRITICAL (Wrong Domain Formula!)** | `src/app/(dashboard)/procurement/prices/page.tsx:258-274` & `src/app/(dashboard)/procurement/suppliers-balance/page.tsx:99-119` | **Legacy Avocado/Decay Pricing Formula instead of Frozen-Fruits Grade A / Grade B Dual Pricing!** Both pages compute `goodWeight = blNetWeight - decayNetWeight`, `goodAmount = goodWeight * price`, `decayAmount = decayNetWeight * decayPrice`, `finalTotalAmount = baseAmount + decayAmount - workerCost` — **completely ignoring `gradeANetWeight`, `gradeBNetWeight`, `gradeABLWeight`, `gradeBBLWeight`, `gradeAPrice`, `gradeBPrice`** from Frozen Fruits Raw Materials! |
| **P3** | **HIGH** | `procurement/prices/page.tsx:174`, `procurement/suppliers-balance/page.tsx:70`, `procurement/cabrane-situation/page.tsx:134` | **Zero `season_id` filtering across ALL Procurement ledgers!** Every query loads ALL `raw_materials` and ALL payments across every season combined, corrupting active-season pricing averages and supplier/cabrane open balances. |
| **P4** | **HIGH (Data Integrity Hazard)** | `src/app/(dashboard)/procurement/prices/page.tsx:219` | **Unsafe Raw Material Deletion**: `deleteDoc(doc(db, 'raw_materials', recordToDelete.id))` deletes the `raw_materials` document **without checking if its pallets are already consumed in `production_feeds` or held in `rm_stock`**, and **without cascading deletion to child `palletizations`** — leaving orphaned pallets and broken Production Feeds / Daily Reports! |
| **P5** | **MEDIUM** | `src/components/production/raw-material-form.tsx` vs `procurement/cabrane-situation/page.tsx:272` & `procurement/transport-situation/` | **Disconnected Cabrane & Transport FKs**: The modern Frozen Fruits `Raw Materials` form captures free-text `driverName` and `plateNumber` (matching the user's screenshots), whereas `cabrane-situation` and `transport-situation` expect `cabraneId`, `workersCost`, `transportId`, `transportCost` on `raw_materials`. Decide whether Cabrane/Transport ledgers are still used for Frozen Fruits — if yes, add optional FK links; if deprecated, archive those routes. |

---

## 4. Master Priority Fix Order (When Ready to Implement)

To make **Procurement → Production → Sales → Supply Chain** work as one unbroken end-to-end ERP in `FFIERP-main`, fix these **6 cross-department handoffs first**:

1. **Unify Order Statuses Across All 3 Departments (Fixes S2 + SC1)**:
   - Single canonical lifecycle on `orders`: `'Draft' → 'Confirmed' → 'In Process' → 'Finished' → 'Shipped' → 'Delivered'` (+ `'Cancelled'`).
   - Update `production/output/add:219`: `'In-Production'` → **`'In Process'`**.
   - Update `supply-chain/orders:87, 96` & `supply-chain/loadings/add:103`: **`'Produced'` → `'Finished'`** (`['Finished', 'Shipped', 'Delivered']`).
2. **Fix Procurement Supplier Collection & Dual Grade A/B Pricing (Fixes P1 + P2 + P4)**:
   - Point `procurement/prices/page.tsx:175` to **`procurement_suppliers`**.
   - Support Frozen Fruits **`gradeAPrice` / `gradeBPrice`** × **`gradeANetWeight` / `gradeBNetWeight`** (or BL weights) in both `procurement/prices` and `procurement/suppliers-balance`.
   - Block deleting a `raw_materials` record from Pricing if any child pallet is already in `production_feeds` or `raw_materials_stocks`.
3. **Add `itemLocationId` + Multi-Order + Finished-Only Filter to `packingLists` (Fixes SC2 + SC3)**:
   - Store `itemLocationId` & `itemLocationName` on every Packing List content item and enforce `outputType === 'Finished'` + not-already-shipped checks so **Production Stocks** and **Daily Report Section 5** deduct shipments accurately per station.
4. **Separate `contracts` and `orders` + Live Contract Progress (Fixes S1 + S3 + S4 + S5)**:
   - Let Sales Contracts spawn multiple station-assigned PO Orders, auto-compute `quantityLoaded` from `Shipped`/`Delivered` POs, and fix `FinalisedPallets` to query by `orderPoId`.
5. **Standardize `season_id` & Operational Shift (`07:30–19:30` / `19:31–07:29`) Everywhere (Fixes S8 + SC5 + P3)**:
   - Enforce `selectedSeasonId` on every Procurement, Production, Sales, and Supply Chain query & write.
6. **Consolidate Supplier Collections & Consumables `kg` Weight (Fixes SC4)**:
   - Keep clear domain collections (`procurement_suppliers` for RM Farmers/Traders, `supply_chain_suppliers` for Packaging/Shipping/Transport) instead of mixing a third legacy `suppliers` collection, and ensure every packaging `consumable` stores standard `weightKg` for Production Output & Daily Report Section 3.
