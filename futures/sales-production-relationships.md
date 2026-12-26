# Sales ↔ Production Relationships & Missing Links Audit

> **Scope of Research (Read-Only — Zero Code Modified)**
> - **Reference Backend (`frozen-fruits-backend`)**: `CustomerController.php`, `ContractController.php`, `ProductsController.php`, `OrdersController.php`, `ProductionOrdersController.php`, `ProductionOutputController.php`, `RawMaterialController.php`, `DailyProductionReportController.php`, `DashboardController.php`, and Eloquent models (`Customer`, `CustomersReleasedFarm`, `CustomerLocation`, `Contract`, `Order`, `OrdersItem`, `Product`, `ProductsType`, `ProductionsOutput`, `ProductionsOutputsItem`, `RawMaterial`, `SupplyChainsPackagingListHeader`, `SupplyChainsPackagingListContent`).
> - **Reference Frontend (`frozen-fruits-frontend`)**: `src/productionorders/Index.jsx`, Sales views & sidebar routes.
> - **Target Codebase Audited (`FFIERP-main`)**: `src/app/(dashboard)/sales/customers/**`, `src/app/(dashboard)/sales/orders/**`, `src/app/(dashboard)/sales/products/**`, `src/app/(dashboard)/production/orders/page.tsx`, `src/app/(dashboard)/production/output/add/page.tsx`, `src/components/erp/FinalisedPallets.tsx`, `src/components/production/raw-material-form.tsx`, `src/app/(dashboard)/supply-chain/packing-lists/add/page.tsx`.

---

## 1. Reference Architecture: How Sales & Production Connect End-to-End

In the reference Frozen Fruits ERP (`frozen-fruits-*`), **Sales** and **Production** are tightly coupled through **6 relational bridges**:

```mermaid
erDiagram
    customers ||--o{ customers_released_farms : "customer_id -> farm (farmers.id)"
    customers ||--o{ customer_locations : "customer_id -> location (location_tables.id)"
    customers ||--o{ contracts : "customer"
    customers ||--o{ orders : "customer_id"
    customers ||--o{ raw_materials : "customer (optional)"

    products_types ||--o{ products : "product_type (Grade A/B/Crumble/Puree)"
    products ||--o{ contracts : "product (variant)"
    products ||--o{ orders_items : "product"
    products ||--o{ productions_outputs_items : "product (variant)"
    products ||--o{ productions_stocks : "product (variant)"
    products ||--o{ raw_material_palletisations : "product (base)"

    contracts ||--o{ orders : "contract (1 Contract -> Many PO Orders)"
    location_tables ||--o{ orders : "location (processing_line)"
    orders ||--o{ productions_outputs : "order (pallet_type=3 / Finished)"
    orders ||--o{ supply_chains_packaging_list_headers : "order (FIND_IN_SET)"
    supply_chains_packaging_list_headers ||--o{ supply_chains_packaging_list_contents : "supply_chains_packaging_header_id"
    productions_outputs ||--o{ supply_chains_packaging_list_contents : "production_output_pallet_id"
```

### The 6 Verified Sales ↔ Production Bridges in Reference Repos

| # | Bridge | Reference Tables & Join Keys | Exact Business Logic |
|---|---|---|---|
| **B1** | **Sales Contracts → PO Orders (2-Tier Hierarchy)** | `contracts.id` ← `orders.contract` (`ContractController::addContract` + `addPoOrder`) | A **Contract** (`contract_number`, `customer`, `product`, `price`, `quantity`, `status`, PDF) spawns **multiple PO Orders** (`orders`). Creating a PO Order requires `contract`, auto-copies `customer_id = contract.customer`, and attaches Production fields: `po_number`, **`location` (`processing_line`)**, `lot_number`, `loading_type`, `shipping_method`, `shipping_address` (scoped to customer), `quantity`, `price`, `order_status`. |
| **B2** | **Contract Progress Feedback Loop** | `contracts` ← `orders` where `order_status IN [6 (Shipped), 7 (Delivered)]` (`ContractController::ordersListing:98-105`) | Every time Sales lists Contracts, backend sums `quantity_loaded = SUM(orders.quantity)` for Shipped/Delivered child orders, computes `remaining_quantity = contract.quantity - quantity_loaded`, and `progress_status = (quantity_loaded / contract.quantity) * 100 %`. |
| **B3** | **Shared `orders` Table (Sales Orders ↔ Production Orders)** | `orders` (`OrdersController` + `ProductionOrdersController`, same table!) | **Sales** creates/manages all orders (`1=Confirmed`, `2=Finished`, `3=In Process`, `4=Draft`, `5=Cancelled`, `6=Shipped`, `7=Delivered`). **Production Orders** (`ProductionOrdersController`) reads the **same `orders` table** (filtered by active statuses & season), allows Production to set **`planned_production_date`** and update **`order_status`**, and lists all attached `productions_outputs` (`where('order', $order_id)`). |
| **B4** | **Orders ↔ Production Output (Finished Pallets)** | `orders.id` ← `productions_outputs.order` (`ProductionOrdersController::view:246-253`, `ProductionOutputController`) | Finished production pallets link directly to an active PO Order (`productions_outputs.order`), allowing both Production Orders and Sales Orders views to trace every pallet produced for a PO and its boxes/weight/barcode. |
| **B5** | **Sales Products (`name` + `product_type`) ↔ All Production Modules** | `products.id` + `products_types.id` (`ProductsController::add:213-234`) | Sales Products enforces **unique `(name, product_type)`** and auto-normalizes `product_type` into `products_types` (`Grade A`, `Grade B`, `Crumble`, `Puree`). Production Output, Production Stocks, Contracts, and Packing Lists reference the **variant (`Product - Grade`)**, while Raw Materials, RM Stock, Production Feeds, and Daily Report group by **base `name`** (`products/listing-groupby`). |
| **B6** | **Customers ↔ Released Farms & Processing Lines** | `customers_released_farms.farm → farmers.id` & `customer_locations.location → location_tables.id` (`CustomerController:301-366`) | Each Customer defines which **Main Farms** are approved/released (`released_farms` with GGN, farm size, estimated crops) and which **Processing Lines / Stations** (`customer_locations`) are authorized to process their orders. (`raw_materials.customer` also optionally tags customer-dedicated receptions). |

---

## 2. Missing & Broken Sales ↔ Production Links in Current `FFIERP-main`

Every gap below was verified directly in `FFIERP-main` source files (no files modified):

### Gap S1 (CRITICAL): Missing `contracts` Collection — Contracts & PO Orders Collide in `orders`!
- **Where in `FFIERP-main`**:
  - `src/app/(dashboard)/sales/orders/add/page.tsx:29, 162-185` (`AddContractPage`)
  - `src/app/(dashboard)/sales/orders/page.tsx:107, 223`
  - `src/app/(dashboard)/production/orders/page.tsx:102`
- **What is broken**:
  - `FFIERP-main` has **NO `contracts` collection**.
  - `/sales/orders/add` renders an **"Add Contract"** form (`contractNumber`, `customerId`, `productId`, `price`, `quantity`, `status`, `pdfUrl`) and saves it **directly into `collection(db, 'orders')`** (setting `poNumber: contractNumber`).
  - It writes **NO `locationId` (processing line)**, **NO `lotNumber`**, **NO `loadingType`**, **NO `shippingMethod`**, **NO `shippingAddress`**, **NO `plannedProductionDate`**, **NO `items[]` array**, and **NO way to create multiple child PO Orders under one Contract**!
  - Meanwhile, `/production/orders` reads the same `orders` collection expecting PO Orders with `productionLocationName`, `etaWeek`, `items[]`, and `productionDate`.
- **Impact**: Sales cannot split a 100-ton Contract into multiple station-assigned PO Orders (e.g., 40T at Mondial Berry, 60T at Dirafrost), and Production Orders have missing station/shipping/item fields on every newly created record!

---

### Gap S2 (CRITICAL LIVE BUG): Status Mismatch Causes `'In Process'` Orders to Vanish from `Production Output → Add`!
- **Where in `FFIERP-main`**:
  - `src/app/(dashboard)/production/orders/page.tsx:76-78`: Production sets order statuses to **`'Confirmed'`**, **`'In Process'`**, **`'Finished'`**.
  - `src/app/(dashboard)/sales/orders/page.tsx:80-86`: Sales uses **`'Confirmed'`**, **`'Finished'`**, **`'In Process'`**, **`'Draft'`**, **`'Cancelled'`**.
  - **`src/app/(dashboard)/production/output/add/page.tsx:219`**:
    ```ts
    return orders.filter(o => o.status === 'Confirmed' || o.status === 'In-Production');
    ```
- **What is broken**:
  - `Production Output → Add` filters for **`'In-Production'`** instead of **`'In Process'`**!
- **Impact**: As soon as Production updates an Order from `Confirmed` to **`In Process`**, **that order disappears completely from the Order PO dropdown when creating Production Output pallets!**

---

### Gap S3 (CRITICAL): Contract Progress (`quantityLoaded`, `remainingQuantity`, `progressStatus`) Is Frozen at `0.00%` Forever!
- **Where in `FFIERP-main`**:
  - `src/app/(dashboard)/sales/orders/add/page.tsx:173-175`
  - `src/app/(dashboard)/sales/orders/view/[id]/client.tsx:132-139`
  - `src/app/(dashboard)/sales/orders/page.tsx:80-86`
- **What is broken**:
  - `sales/orders/add` hardcodes `quantityLoaded: 0, remainingQuantity: qty, progressStatus: '0.00%'`.
  - **Nothing** in `production/orders`, `production/output`, or `supply-chain/packing-lists` ever updates or recalculates `quantityLoaded`!
  - Furthermore, `CONTRACT_STATUS_OPTIONS` (`sales/orders/page.tsx:80-86`) is **missing `'Shipped'` and `'Delivered'`**, which are the statuses (`6`, `7`) used in `ContractController.php:99` to compute loaded quantities!
- **Impact**: Sales Contracts never reflect actual Production or Supply Chain fulfillment progress.

---

### Gap S4 (HIGH): `Production Orders` Expects Legacy Avocado `order.items[]` & Calibers `10..32`, While `Sales` Saves Flat Frozen-Fruit Contracts!
- **Where in `FFIERP-main`**:
  - `src/app/(dashboard)/sales/orders/add/page.tsx:168-172` (writes flat `productId`, `productName`, `quantity` — NO `items[]`)
  - `src/app/(dashboard)/production/orders/page.tsx:273-398` (iterates `order.items || []`, splits `conventional` vs `organic`, counts avocado `caliber 10..32`)
- **What is broken**:
  - Because records saved by `/sales/orders/add` have **no `items[]` array**, `cItems` and `oItems` in `production/orders/page.tsx:273-274` are **always empty (`[]`)** unless outputs already exist! Exporting Production Orders to Excel silently drops newly created Sales Contracts/Orders!

---

### Gap S5 (HIGH): `FinalisedPallets` Link Between `Sales Orders View` and `Production Output` Is Fragile & Unscoped!
- **Where in `FFIERP-main`**:
  - `src/app/(dashboard)/sales/orders/view/[id]/client.tsx:34`
  - `src/components/erp/FinalisedPallets.tsx:36, 60`
- **What is broken**:
  - `FinalisedPallets` loads the **entire `production_output` collection** across all seasons (`query(collection(db, 'production_output'), orderBy('createdAt', 'asc'))`) instead of querying `where('orderPoId', '==', orderId)`.
  - It matches ONLY by string **`o.orderPoNumber === poNumber || o.poNumber === poNumber`** — completely ignoring **`o.orderPoId === order.id`**! If a PO/Contract number is ever renamed in Edit, all linked pallets disappear from the Sales Order view!

---

### Gap S6 (HIGH): `Sales → Products` Has Free-Text `productType` Without Uniqueness or Grade Standardization!
- **Where in `FFIERP-main`**:
  - `src/app/(dashboard)/sales/products/add/page.tsx:31-35, 97-109, 193`
- **What is broken**:
  - Unlike `ProductsController.php:213-229` (which validates uniqueness of `(name, product_type)` and normalizes `product_type` via `products_types`), `FFIERP-main` uses an unrestricted free-text `<Input>` for `productType` with **zero duplicate checking** and **no canonical grade list** (`Grade A`, `Grade B`, `Grade A+`, `Crumble`, `Puree`).
  - Also has no `baseProductId` / `baseProductName` field separating the fruit from its grade.
- **Impact**: Any casing or spelling variation (`"grade a"` vs `"Grade A"` vs `"A"`) breaks product joins in Sales Contracts, Production Output, Daily Reports, and Production Stocks!

---

### Gap S7 (MEDIUM): `Customer → Released Farms` & `Customer → Processing Lines` Are Saved in Sales But Ignored by Production!
- **Where in `FFIERP-main`**:
  - Saved in `src/app/(dashboard)/sales/customers/add/page.tsx:692-771`:
    - `customers.farms[]` (`farmId` → `main_farms.id`, `ggnNumber`, `farmSize`, `estimatedCrops`)
    - `customers.processingLines[]` (`locationId` → `processing_lines.id`, `gpsLocation`, `description`)
  - Ignored in:
    - `src/app/(dashboard)/sales/orders/add/page.tsx` (does not select a `locationId` or filter by customer's `processingLines`)
    - `src/app/(dashboard)/production/output/add/page.tsx` (fetches `customers`, but does not enforce that `locationId` or `ggnNumber`/farm matches the order's customer approved `processingLines` / `farms`)
    - `src/components/production/raw-material-form.tsx` (no optional `customerId` field as in `raw_materials.customer`)
- **Impact**: Quality/Sales traceability rules (e.g., "Customer X only accepts fruit from Released Farm Y processed at Station Z") are recorded on the Customer profile but never enforced or surfaced in Orders or Production!

---

### Gap S8 (HIGH): Missing `season_id` Filtering & Writing on Both `Sales → Orders` and `Production → Orders`!
- **Where in `FFIERP-main`**:
  - `src/app/(dashboard)/sales/orders/add/page.tsx:162-185` (never writes `season_id`)
  - `src/app/(dashboard)/sales/orders/page.tsx:223` (never filters by `selectedSeasonId`)
  - `src/app/(dashboard)/production/orders/page.tsx:102, 107` (never filters `orders` or `production_output` by `selectedSeasonId`)
- **Impact**: Orders and Contracts from previous seasons bleed into the current season's Production Orders and Sales Orders views.

---

### Gap S9 (MEDIUM): Missing `Sales Orders ↔ Customer Shipping Address / Currency / Incoterm` & `Production Planned Date` Sync!
- **Where in `FFIERP-main`**:
  - `ContractController.php:445` (`customerAddressListing($contract_id)`): selecting a Contract on a PO Order automatically loads that Customer's shipping addresses (`addresses`), currency, broker, and payment terms.
  - `ProductionOrdersController::updateProductionPlannedDate` (`planned_production_date`) is visible in both Production Orders AND Sales Orders.
  - In `FFIERP-main`, `production/orders/page.tsx:207` writes `productionDate`, while `sales/orders/page.tsx` & `sales/orders/view/[id]` do not display `productionDate` or link to customer shipping addresses / stations.

---

## 3. Recommended Target Architecture for Sales ↔ Production in `FFIERP-main`

When ready to implement (not yet — documentation only):

1. **Split `contracts` and `orders` Cleanly (or Support Parent `contractId` on `orders`)**:
   - **`contracts` collection** (Sales → Contracts): `contractNumber`, `customerId`, `customerName`, `productId`, `productName`, `baseProductName`, `grade`, `price`, `quantity`, `status`, `pdfUrl`, `season_id`.
   - **`orders` collection** (PO Orders — shared by Sales Orders, Production Orders, Production Output, Supply Chain):
     - `contractId` (FK → `contracts.id`), `contractNumber`
     - `poNumber`, `customerId`, `customerName`, `productId`, `productName`, `baseProductName`, `grade`
     - `locationId`, `locationName` (FK → `processing_lines.id`, filtered/recommended from `customer.processingLines`)
     - `lotNumber`, `loadingType`, `shippingMethod`, `shippingAddressId`, `quantity`, `price`
     - `plannedProductionDate` (editable by Production, visible in Sales)
     - `status`: `'Draft' | 'Confirmed' | 'In Process' | 'Finished' | 'Shipped' | 'Delivered' | 'Cancelled'`
       - *Production Orders edit rule*: displays all season orders, editable ONLY when `status` is `'Confirmed' | 'In Process' | 'Finished'`.
     - `season_id` (mandatory!)
2. **Fix Live Contract Progress Calculation**:
   - Compute `quantityLoaded` dynamically from child `orders` where `status ∈ ['Shipped', 'Delivered']` (or from linked `packingLists` net weights), giving live `remainingQuantity` and `progressPercent` on every Contract!
3. **Fix `Production Output → Add` Order Filter Immediately**:
   - Change `o.status === 'In-Production'` → **`o.status === 'In Process'`** (accepting `Confirmed` and `In Process`) and filter by active `selectedSeasonId`.
4. **Fix `FinalisedPallets` Query**:
   - Query `production_output` with `where('orderPoId', '==', orderId)` (with fallback to `poNumber` for legacy docs) scoped to `selectedSeasonId`.
5. **Normalize `Sales → Products`**:
   - Replace free-text `productType` input with a standardized Grade selector (`Grade A`, `Grade B`, `Grade A+`, `Crumble`, `Puree`, plus managed custom types) and enforce `(name, productType)` uniqueness before saving.
6. **Surface Customer Approved Farms & Processing Lines**:
   - When creating a PO Order for a Customer, highlight/filter `processing_lines` from `customer.processingLines`; when creating Production Output for that Order, display/validate `customer.farms` (approved GGN numbers).
