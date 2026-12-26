# Orders (Sales Orders / Contracts) Module — Complete Business Logic, Conditions & Implementation Spec

> **Reference Repositories Analyzed**
> - Backend (Laravel): `frozen-fruits-backend` (`OrdersController.php` 2,762 lines, `Order.php`, `OrdersTwoSeason.php`, `OrdersItem.php`, `OrdersItemsTwoSeason.php`, `OrderStatus.php`, `routes/api.php` lines 573–634)
> - Frontend (React): `frozen-fruits-frontend` (`src/orders/Index.jsx`, `src/orders/AddOrder.jsx`, `src/orders/EditOrder.jsx`, `src/orders/ViewOrder.jsx`)
> - Target Codebase Mapped: `FFIERP-main` (Next.js App Router + Firestore: `src/app/(dashboard)/sales/orders/`, `src/lib/export-orders-excel.ts`, `src/lib/permissions.ts`)

---

## 1. Module Architecture & Role in the ERP

**Orders** (Module ID **`452`** in the reference repo; routed at `/sales/orders` in `FFIERP-main`) is the **commercial anchor** connecting **Sales**, **Production**, **Quality**, **Supply Chain**, and **Finance**:

```
Sales Customers (customers + company_primary_currency + addresses + brokers)
                                │
                                ▼
               Orders Header + Order Line Items
            (orders + orders_items, PO Number: PO{YY}{00001})
       ┌────────────────────────┼────────────────────────┐
       ▼                        ▼                        ▼
Production Output        Quality Reports          Supply Chain
(orderPoId link,         (get-quality-reports     (Packing Lists & Loadings
 pallet_type = 3          by order_id)             consume order items,
 Finished pallets)                                 loading_date / container / ETA)
                                                         │
                                                         ▼
                                                 Finance Invoicing
                                             (Customer Invoices & Balance)
```

### Order Status Lifecycle (`orders_statuses`)
| ID | Status Label | Operational Meaning |
|---|---|---|
| `1` | **Confirmed** | Approved commercial order; eligible for Production Output & Supply Chain Packing Lists. |
| `2` | **Finished** | Production/fulfillment completed. |
| `3` | **In Process** | Active on production lines / being prepared for shipment; eligible for Production Output. |
| `4` | **Draft** | Preliminary order not yet released to production/logistics. |
| `5` | **Cancelled** | Voided order; excluded from active production & open order exports. |

---

## 2. Database / Collection Schema Mapping

### 2.1 `orders` (Season 2 in Laravel: `orders_two_seasons`)

| Laravel Column | Type | Meaning & Role | Recommended Firestore Field (`orders`) |
|---|---|---|---|
| `id` | bigint | Primary key | Doc ID (`string`) |
| `po_number` | string | Auto-generated sequential PO (`PO{YY}00001`, e.g., `PO2600001`) | `poNumber` (`string`) / `contractNumber` |
| `customer_id` | int/fk | Customer ID (`customers.id`) | `customerId` (`string`) + cached `customerName` |
| `contract` | int/fk\|null | Parent Contract ID (optional) | `contractId` (`string \| null`) |
| `currency` | int/fk | Inherited automatically from `customers.company_primary_currency` | `currency` (`string`, e.g., `'EUR'`, `'USD'`, `'MAD'`) + `currencySymbol` |
| `order_status` | int/fk | Status ID (`1..5`) | `status` (`'Confirmed' \| 'Finished' \| 'In Process' \| 'Draft' \| 'Cancelled'`) |
| `eta_date` | string/date | Estimated Time of Arrival date | `etaDate` (`string`) |
| `eta_week` | string/int | Target ETA Week number (`W01..W53`) | `etaWeek` (`string \| number`) |
| `shipping_address` | int/fk | Customer shipping address ID | `shippingAddressId` (`string`) + cached `shippingAddress` |
| `shipping_method` | int/fk | Sea / Road / Air shipping method ID | `shippingMethodId` (`string`) + `shippingMethod` |
| `broker` | int/fk | Assigned customs/freight broker ID | `brokerId` (`string`) + `brokerName` |
| `location` | int/fk | Loading / Production station (`location_tables.id`) | `locationId` (`string`) + `locationName` |
| `exportator_number` | string/int | Regulatory Exporter ID | `exportatorNumber` (`string`) |
| `production_facility` | string | Optional production facility override | `productionFacility` (`string`) |
| `loading_date` | date\|null | Set by Supply Chain Loading (cleared if reset to `status = 1`) | `loadingDate` (`string \| null`) |
| `container_number` | string\|null | Set by Supply Chain Loading (cleared if reset to `status = 1`) | `containerNumber` (`string \| null`) |
| `order_amount` | double | Sum of all `items[].item_total` | `totalAmount` (`number`) |
| `remarks` | text | Commercial/logistics remarks | `remarks` (`string`) |
| `created_by` / `updated_by` | int/fk | Audit user IDs | `createdBy` / `updatedBy` |
| `created_at` / `updated_at` | timestamp | Audit timestamps | `createdAt` / `updatedAt` |
| *(Season routing)* | — | Split table (`orders_two_seasons`) in Laravel | `season_id` (`string`, active season ID) |

### 2.2 `orders_items` (Season 2 in Laravel: `orders_items_two_seasons`)

| Laravel Column | Type | Meaning & Role | Recommended Firestore Field (`orders.items[]`) |
|---|---|---|---|
| `id` | bigint | Line item ID | `id` (`string`) |
| `order_id` | int/fk | Parent `orders.id` | Embedded in `orders.items[]` |
| `product` | int/fk | Product Variant ID (`products.id` → `Name - Category - Type`) | `productId` (`string`) + cached `productName` |
| `calibre` | string | Product caliber specification | `calibre` (`string`) |
| `packaging_type` | int/fk | Order packaging type (`orders_packaging_types.id`) | `packagingTypeId` (`string`) + `packagingTypeName` |
| `pallet_type` | int/fk | Pallet type (`pallets_types.id`, e.g., Euro / Industrial) | `palletTypeId` (`string`) + `palletTypeName` |
| `pallet_number` | number | Number of pallets ordered | `palletNumber` (`number`) |
| `number_of_boxes` | number | Number of boxes per pallet (or line quantity multiplier) | `numberOfBoxes` (`number`) |
| `price` | number | Unit price per box/unit in customer's currency | `price` (`number`) |
| `item_total` | number | Line total: `pallet_number * price * number_of_boxes` | `itemTotal` (`number`) |

---

## 3. All Business Logic & Conditions (Zero-Omission Specification)

### 3.1 Permissions & Routes (Module ID `452`)
- Frontend checks `FindModuleById(452)` across `Index.jsx`, `AddOrder.jsx`, `EditOrder.jsx`, `ViewOrder.jsx`:
  - `list === 1`: View orders listing, status tabs, filter bar, and Excel export.
  - `add === 1`: Create new orders (`/orders-add`).
  - `update === 1`: Edit order (`/orders-edit/:id`) and inline status dropdown changes.
  - `delete === 1`: Delete order (`/orders/delete/:id`) and individual order items (`/orders/delete-item/:id`).
- All API routes (except Excel download `ANY` routes) enforce `Apitoken` header validation against `api_tokens`.

---

### 3.2 Automatic PO Number Generation (`OrdersController::addOrder`)
- Reads active season (`settings_seasons.status = 1`).
- Queries the latest `po_number` ordered by `id DESC` in the active season's `orders` table:
  - Default seed if empty: **`"PO" + date('y') + "00001"`** (e.g., `PO2600001`).
  - Otherwise PHP string increment: `++$po_number` (`PO2600001` → `PO2600002`).
- **Firestore Target Rule**: Use an atomic Firestore transaction counter (`metadata/order_po_counter_{seasonId}`) seeded from the max existing `PO{YY}xxxxx` so concurrent users can never collide on the same PO number.

---

### 3.3 Order Creation & Update Logic (`addOrder` & `update`)
1. **Required Header Validation**:
   - `customer`, `eta_week`, `shipping_address`, `broker`, `shipping_method`, `exportator_number`, `remarks`, `location`, `order_status` (plus `id` on update).
2. **Automatic Currency Inheritance**:
   - Looks up `Customer::where('id', $request['customer'])->first()->company_primary_currency` and stamps it on `order.currency`.
   - Frontend automatically updates `currencySymbol` when the user selects a customer.
3. **Line Item Financial Formula**:
   For every item in `contents[]` where `product != ''`:
   ```text
   item_total = pallet_number × price × number_of_boxes
   order_amount = SUM(item_total for all line items)
   ```
   - On `update()`:
     - Existing items (with `item.id`) are updated in place.
     - New items (without `item.id`) are inserted.
     - Deleted items are removed via `GET /orders/delete-item/{id}` when the user clicks Remove in `EditOrder.jsx`.
     - Recomputes and updates `order_amount = SUM(item_total)` on the parent order.

---

### 3.4 Status Transitions & Supply Chain Reset Guard
- **Standard Status Change** (`POST /orders/change-status`, `ANY /orders/changeorder-status/{id}-{status}`, `GET /orders/change-status/{id}/{status}`):
  - Updates `order_status` directly on the active season's `orders` table and returns the updated `OrderStatus` record.
- **Supply Chain Status Reset Rule** (`GET /supplychainorders/change-status/{id}/{status}`, lines 2125–2150):
  - When status is reverted back to **`1` (`Confirmed`)**, the backend automatically clears logistics fields:
    ```php
    loading_date = null
    container_number = ''
    eta_date = null
    ```
  - *(Prevents stale container/loading dates from lingering on re-opened orders!)*

---

### 3.5 Listing Tabs, Multi-Filter Engine & Exports (`Index.jsx` + `ordersFilteredListing`)
- **6 Tabs** in `Index.jsx`:
  1. `All Orders`
  2. `Confirmed` (`order_status === 1`)
  3. `Finished` (`order_status === 2`)
  4. `In Process` (`order_status === 3`)
  5. `Draft` (`order_status === 4`)
  6. `Cancelled` (`order_status === 5`)
- **Multi-Filter Parameters** (`POST /orders/filtered-list`):
  - `customer` (`customer_id`)
  - `contract` (`contract`)
  - `order_stats[]` (`WHERE order_status IN (...)`)
  - `start_eta_week` / `end_eta_week` (`eta_week BETWEEN start AND end`)
  - `start_date` / `end_date` (`created_at BETWEEN startOfDay AND endOfDay`)
  - Always scoped to active season window (`created_at BETWEEN season_start..season_end`), ordered by `id DESC`.
- **Exports**:
  - **All Filtered Orders Excel** (`ANY /orders/listing-excel`)
  - **Open Orders Excel** (`ANY /orders/listing-excel-open` — active/non-cancelled/non-finished orders)
  - **Order Commercial PDF** (`GET /orders/pdf/{id}`)
  - **Final Pallets Listing Excel** (`GET /production-orders/final-pallets-listing-excel/{id}`)

---

### 3.6 Order View & Cross-Module Linkages (`OrdersController::view` + Downstream Endpoints)
1. **Order Details (`GET /orders/view/{id}`)**:
   - Hydrates customer details (`currency`, `incoterm`, `payment_terms`, `addresses`, `contacts`), line items (`product_name = Name - Category - Type`, `packaging_type_name`, `pallet_type_name`), and `total_pallet = SUM(pallet_number)`.
2. **Production Output Fulfillment Linkage**:
   - Queries `productions_outputs` where `order = $order_id` AND **`pallet_type = 3`** (Finished pallets).
   - Computes `pallets_count` (produced pallets count) vs `total_number_of_pallets` (ordered pallets sum).
   - Flattens all `items` into `final_productions[]` sorted ascending by `calibre` (`barcode_number`, `shift`, `calibre`, `number_of_boxes`, `net_weight`, `product_name`).
   - Also exposes `GET /order-items-production-output/{id}`, `GET /production-output-pallet-by-order/{id}`, and `GET /orders/netweight-byfinalproduct/{id}`.
3. **Supply Chain Linkage**:
   - `GET /order-items-supply-chain/{id}` feeds remaining/ordered items into Packing Lists & Loadings.
4. **Quality Reports Linkage**:
   - `GET /orders/get-quality-reports/{order_id}` and `POST /orders/get-quality-reports-post` attach/retrieve Lab & Quality certificates linked to the order.

---

## 4. Known Bugs & Quirks in Reference Repos (Do NOT Copy Blindly!)

| # | Location in Reference Repo | Bug / Quirk | Required Fix in `FFIERP-main` |
|---|---|---|---|
| **1** | `OrdersController.php:2031-2039` | **Orphaned Order Items on Delete**: `delete()` deletes the parent `orders` row, while `orders_items` deletion is commented out! Also has **no delete guard** checking if the order is referenced by `production_output`, `packing_lists`, or `invoices`. | Store items embedded on the `orders` doc (no orphans) AND block deletion if referenced by Production Output, Packing Lists, Loadings, or Invoices. |
| **2** | `OrdersController.php:2125-2135` | `changeStatusGetMethodSupplyChain()` hardcodes Season 1 `DB::table('orders')`, ignoring Season 2! | Always scope all queries/updates by `season_id` from `SeasonContext`. |
| **3** | `OrdersController.php:1357, 1503` | `Customer::where('id', ...)->first()->company_primary_currency` crashes with a null-pointer error if the customer is missing. | Safely guard customer lookup with fallback currency (`'EUR'`). |
| **4** | `OrdersController.php:1359` | Sets `$order->order_status = 1` then overwrites it 10 lines later with `$request['order_status']`. | Validate `order_status` cleanly against the 5 allowed enum values. |
| **5** | `OrdersController.php:1318-1340` | `po_number` uses non-atomic `SELECT DESC + ++$po_number` — two simultaneous order creations generate duplicate PO numbers! | Allocate `poNumber` inside an atomic Firestore transaction (`metadata/order_po_counter`). |
| **6** | `OrdersController.php:1303` | Marks `remarks` as `'required'` even when an order has no special remarks. | Make `remarks` optional. |
| **7** | `OrdersController.php:1787` | `view()` filters `productions_outputs` by `pallet_type = 3` (legacy numeric ID) instead of `output_type = 'Finished'`. | Match Production Output fulfillment by `orderPoId === order.id` and `totalOutputType === 'Finished'` (from `src/lib/production-output-logic.ts`). |

---

## 5. Gap Analysis: Current `FFIERP-main` vs Reference Spec

Files audited in `FFIERP-main`:
- `src/app/(dashboard)/sales/orders/page.tsx` (1,220 lines)
- `src/app/(dashboard)/sales/orders/add/page.tsx`
- `src/app/(dashboard)/sales/orders/view/[id]/client.tsx`
- `src/app/(dashboard)/sales/orders/[id]/edit/client.tsx`

| # | Severity | Current `FFIERP-main` Status | Gap vs Reference Spec |
|---|---|---|---|
| **G1** | **High (Missing Production Fulfillment Link)** | `sales/orders` tracks `quantity`, `quantityLoaded`, and `remainingQuantity` manually/via loadings, but does **not** display linked `production_output` Finished pallets (`producedPallets / orderedPallets`, `producedNetWeight`, pallet list by barcode). | Add live `production_output` query (`where('orderPoId', '==', order.id)`) in Order View & Listing progress column. |
| **G2** | **High (No Delete Integrity Guard)** | Deleting an order in `sales/orders/page.tsx` does not check whether `production_output`, `packing_lists`, `loadings`, or `invoices` reference it. | Add pre-delete integrity guard blocking deletion of linked orders. |
| **G3** | **Medium (Non-Atomic PO Number)** | PO/Contract numbering is not allocated via an atomic Firestore transaction counter. | Use atomic `allocateNextOrderPoNumber(db)` transaction (`PO{YY}00001`). |
| **G4** | **Medium (Supply Chain Reset Guard)** | Reverting an order status back to `Confirmed` does not automatically clear stale `loadingDate`, `containerNumber`, or `etaDate`. | Apply the Supply Chain reset guard when reverting status to `Confirmed`. |
| **G5** | **Medium (Open Orders vs All Orders Excel)** | Has general orders Excel export, but lacks dedicated **Open Orders Excel** (`Confirmed` + `In Process`) and **Final Pallets Excel** per order. | Add Open Orders filter preset & Final Pallets Excel export on Order View. |

---

## 6. Target Implementation Checklist for `FFIERP-main`
- [ ] Create `src/lib/orders-logic.ts` with:
  - Atomic `allocateNextOrderPoNumber(db)` (`PO{YY}00001`)
  - Canonical status enum (`Confirmed`, `In Process`, `Finished`, `Draft`, `Cancelled`)
  - Line total & order total calculator (`palletNumber * price * numberOfBoxes`)
  - Supply Chain status-reset helper (clears `loadingDate`, `containerNumber`, `etaDate` on revert to `Confirmed`)
  - Pre-delete integrity guard checking `production_output`, `packing_lists`, `loadings`, and `invoices`
  - Live fulfillment aggregator computing `producedPallets`, `producedNetWeight`, `shippedNetWeight`, and `remainingQuantity` per order.
- [ ] Enforce `usePermissions('sales.orders')` (`canList`, `canAdd`, `canUpdate`, `canDelete`) and `useSeason()` scoping across all `/sales/orders` pages.
- [ ] Show linked Finished `production_output` pallets and Quality Reports inside `/sales/orders/view/[id]` with **Final Pallets Excel** & **Order PDF** exports.
