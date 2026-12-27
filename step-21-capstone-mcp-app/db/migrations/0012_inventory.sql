-- Step 21 Capstone: Stockroom Inventory 3NF schema with row-level security.
CREATE TABLE IF NOT EXISTS suppliers (
    org_id TEXT NOT NULL,
    supplier_id TEXT NOT NULL,
    name TEXT NOT NULL,
    lead_time_days INTEGER NOT NULL DEFAULT 7,
    PRIMARY KEY (org_id, supplier_id)
);

CREATE TABLE IF NOT EXISTS inventory_items (
    org_id TEXT NOT NULL,
    sku TEXT NOT NULL,
    name TEXT NOT NULL,
    supplier_id TEXT NOT NULL,
    on_hand INTEGER NOT NULL DEFAULT 0 CHECK (on_hand >= 0),
    reorder_level INTEGER NOT NULL DEFAULT 10,
    unit_cost NUMERIC(10, 2) NOT NULL CHECK (unit_cost >= 0),
    PRIMARY KEY (org_id, sku),
    FOREIGN KEY (org_id, supplier_id) REFERENCES suppliers (org_id, supplier_id)
);

CREATE TABLE IF NOT EXISTS stock_movements (
    org_id TEXT NOT NULL,
    movement_id TEXT NOT NULL,
    sku TEXT NOT NULL,
    delta INTEGER NOT NULL,
    reason TEXT NOT NULL,
    created_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (org_id, movement_id),
    FOREIGN KEY (org_id, sku) REFERENCES inventory_items (org_id, sku)
);

CREATE TABLE IF NOT EXISTS purchase_orders (
    org_id TEXT NOT NULL,
    po_id TEXT NOT NULL,
    supplier_id TEXT NOT NULL,
    sku TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_cost NUMERIC(10, 2) NOT NULL CHECK (unit_cost >= 0),
    status TEXT NOT NULL CHECK (status IN ('draft', 'approved', 'received', 'cancelled')),
    created_by TEXT NOT NULL,
    approved_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (org_id, po_id),
    FOREIGN KEY (org_id, supplier_id) REFERENCES suppliers (org_id, supplier_id),
    FOREIGN KEY (org_id, sku) REFERENCES inventory_items (org_id, sku)
);

ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers FORCE ROW LEVEL SECURITY;
ALTER TABLE inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_items FORCE ROW LEVEL SECURITY;
ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movements FORCE ROW LEVEL SECURITY;
ALTER TABLE purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_orders FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS suppliers_tenant_isolation ON suppliers;
CREATE POLICY suppliers_tenant_isolation ON suppliers
    USING (org_id = current_setting('app.org_id', true))
    WITH CHECK (org_id = current_setting('app.org_id', true));

DROP POLICY IF EXISTS inventory_items_tenant_isolation ON inventory_items;
CREATE POLICY inventory_items_tenant_isolation ON inventory_items
    USING (org_id = current_setting('app.org_id', true))
    WITH CHECK (org_id = current_setting('app.org_id', true));

DROP POLICY IF EXISTS stock_movements_tenant_isolation ON stock_movements;
CREATE POLICY stock_movements_tenant_isolation ON stock_movements
    USING (org_id = current_setting('app.org_id', true))
    WITH CHECK (org_id = current_setting('app.org_id', true));

DROP POLICY IF EXISTS purchase_orders_tenant_isolation ON purchase_orders;
CREATE POLICY purchase_orders_tenant_isolation ON purchase_orders
    USING (org_id = current_setting('app.org_id', true))
    WITH CHECK (org_id = current_setting('app.org_id', true));

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stockroom_connector') THEN
        GRANT SELECT, INSERT, UPDATE ON suppliers, inventory_items, stock_movements, purchase_orders TO stockroom_connector;
    END IF;
END $$;

