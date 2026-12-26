-- 2NF & 3NF: Every fact lives once in its own table, keyed with org_id for tenant isolation.
-- unit_price on order_items is kept on purpose so historical orders keep their sale price.

CREATE TABLE IF NOT EXISTS customers (
	org_id TEXT NOT NULL,
	customer_id TEXT NOT NULL,
	name TEXT NOT NULL,
	email TEXT NOT NULL,
	city TEXT NOT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	PRIMARY KEY (org_id, customer_id),
	UNIQUE (org_id, email)
);

CREATE TABLE IF NOT EXISTS categories (
	org_id TEXT NOT NULL,
	category_id TEXT NOT NULL,
	name TEXT NOT NULL,
	PRIMARY KEY (org_id, category_id),
	UNIQUE (org_id, name)
);

CREATE TABLE IF NOT EXISTS products (
	org_id TEXT NOT NULL,
	product_id TEXT NOT NULL,
	category_id TEXT NOT NULL,
	name TEXT NOT NULL,
	current_price NUMERIC(10, 2) NOT NULL CHECK (current_price >= 0),
	PRIMARY KEY (org_id, product_id),
	UNIQUE (org_id, name),
	FOREIGN KEY (org_id, category_id) REFERENCES categories (org_id, category_id)
);

CREATE TABLE IF NOT EXISTS orders (
	org_id TEXT NOT NULL,
	order_id TEXT NOT NULL,
	customer_id TEXT NOT NULL,
	order_date DATE NOT NULL,
	status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'cancelled')),
	PRIMARY KEY (org_id, order_id),
	FOREIGN KEY (org_id, customer_id) REFERENCES customers (org_id, customer_id)
);

CREATE TABLE IF NOT EXISTS order_items (
	org_id TEXT NOT NULL,
	order_id TEXT NOT NULL,
	line_no INTEGER NOT NULL CHECK (line_no > 0),
	product_id TEXT NOT NULL,
	quantity INTEGER NOT NULL CHECK (quantity > 0),
	unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
	PRIMARY KEY (org_id, order_id, line_no),
	FOREIGN KEY (org_id, order_id) REFERENCES orders (org_id, order_id) ON DELETE CASCADE,
	FOREIGN KEY (org_id, product_id) REFERENCES products (org_id, product_id)
);

-- Seed normalized demo company ('demo-org') from staging.sales_1nf
INSERT INTO customers (org_id, customer_id, name, email, city)
SELECT DISTINCT ON (customer_ref)
	'demo-org',
	customer_ref,
	customer_name,
	customer_email,
	customer_city
FROM staging.sales_1nf
ORDER BY customer_ref, order_date DESC
ON CONFLICT (org_id, customer_id) DO NOTHING;

INSERT INTO categories (org_id, category_id, name)
SELECT DISTINCT
	'demo-org',
	'CAT-' || UPPER(REGEXP_REPLACE(category_name, '[^A-Za-z0-9]+', '-', 'g')),
	category_name
FROM staging.sales_1nf
ON CONFLICT (org_id, category_id) DO NOTHING;

INSERT INTO products (org_id, product_id, category_id, name, current_price)
SELECT DISTINCT ON (product_name)
	'demo-org',
	'PROD-' || UPPER(REGEXP_REPLACE(product_name, '[^A-Za-z0-9]+', '-', 'g')),
	'CAT-' || UPPER(REGEXP_REPLACE(category_name, '[^A-Za-z0-9]+', '-', 'g')),
	product_name,
	unit_price
FROM staging.sales_1nf
ORDER BY product_name, order_date DESC
ON CONFLICT (org_id, product_id) DO NOTHING;

INSERT INTO orders (org_id, order_id, customer_id, order_date, status)
SELECT DISTINCT
	'demo-org',
	order_ref,
	customer_ref,
	order_date,
	'completed'
FROM staging.sales_1nf
ON CONFLICT (org_id, order_id) DO NOTHING;

INSERT INTO order_items (org_id, order_id, line_no, product_id, quantity, unit_price)
SELECT
	'demo-org',
	order_ref,
	ROW_NUMBER() OVER (PARTITION BY order_ref ORDER BY line_id),
	'PROD-' || UPPER(REGEXP_REPLACE(product_name, '[^A-Za-z0-9]+', '-', 'g')),
	quantity,
	unit_price
FROM staging.sales_1nf
ON CONFLICT (org_id, order_id, line_no) DO NOTHING;

