-- 1NF: Split multi-product cells into atomic single-product rows.
CREATE TABLE IF NOT EXISTS staging.sales_1nf (
	line_id SERIAL PRIMARY KEY,
	order_ref TEXT NOT NULL,
	order_date DATE NOT NULL,
	customer_ref TEXT NOT NULL,
	customer_name TEXT NOT NULL,
	customer_email TEXT NOT NULL,
	customer_city TEXT NOT NULL,
	product_name TEXT NOT NULL,
	category_name TEXT NOT NULL,
	unit_price NUMERIC(10, 2) NOT NULL,
	quantity INTEGER NOT NULL
);

INSERT INTO staging.sales_1nf (
	order_ref, order_date, customer_ref, customer_name, customer_email,
	customer_city, product_name, category_name, unit_price, quantity
)
SELECT
	f.order_ref,
	f.order_date,
	f.customer_ref,
	f.customer_name,
	f.customer_email,
	f.customer_city,
	BTRIM(item) AS product_name,
	f.category_name,
	f.unit_price,
	f.quantity
FROM staging.flat_sales f,
LATERAL regexp_split_to_table(f.product_names, ',') AS item
WHERE NOT EXISTS (SELECT 1 FROM staging.sales_1nf);

