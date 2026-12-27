CREATE SCHEMA IF NOT EXISTS staging;

CREATE TABLE IF NOT EXISTS staging.flat_sales (
	row_id INTEGER PRIMARY KEY,
	order_ref TEXT NOT NULL,
	order_date DATE NOT NULL,
	customer_ref TEXT NOT NULL,
	customer_name TEXT NOT NULL,
	customer_email TEXT NOT NULL,
	customer_city TEXT NOT NULL,
	product_names TEXT NOT NULL,
	category_name TEXT NOT NULL,
	unit_price NUMERIC(10, 2) NOT NULL,
	quantity INTEGER NOT NULL
);

INSERT INTO staging.flat_sales (
	row_id, order_ref, order_date, customer_ref, customer_name, customer_email,
	customer_city, product_names, category_name, unit_price, quantity
) VALUES
	(1, 'ORD-1001', '2026-01-12', 'CUST-1', 'Karachi Foods', 'orders@karachifoods.pk', 'Karachi', 'Basmati Rice 5kg', 'Grains', 18.50, 10),
	(2, 'ORD-1001', '2026-01-12', 'CUST-1', 'Karachi Foods', 'orders@karachifoods.pk', 'Karachi', 'Cooking Oil 5L', 'Pantry', 14.00, 8),
	(3, 'ORD-1002', '2026-02-05', 'CUST-2', 'Lahore Traders', 'buy@lahoretraders.pk', 'Lahore', 'Wheat Flour 10kg', 'Grains', 9.25, 20),
	(4, 'ORD-1003', '2026-03-18', 'CUST-1', 'Karachi Foods', 'orders@karachifoods.pk', 'Clifton, Karachi', 'Basmati Rice 5kg', 'Grains', 18.50, 15),
	(5, 'ORD-1004', '2026-04-09', 'CUST-3', 'Islamabad Mart', 'supply@isbmart.pk', 'Islamabad', 'Green Tea Box, Black Tea Box', 'Beverages', 6.50, 12),
	(6, 'ORD-1005', '2026-05-22', 'CUST-2', 'Lahore Traders', 'buy@lahoretraders.pk', 'Lahore', 'Cooking Oil 5L', 'Pantry', 14.50, 14),
	(7, 'ORD-1006', '2026-06-14', 'CUST-4', 'Multan Grocers', 'desk@multangrocers.pk', 'Multan', 'Red Lentils 5kg', 'Grains', 11.00, 16),
	(8, 'ORD-1007', '2026-07-03', 'CUST-1', 'Karachi Foods', 'orders@karachifoods.pk', 'Karachi', 'Spice Mix Pack', 'Spices', 5.00, 30),
	(9, 'ORD-1008', '2026-08-19', 'CUST-3', 'Islamabad Mart', 'supply@isbmart.pk', 'Islamabad', 'Basmati Rice 5kg', 'Grains', 19.00, 25),
	(10, 'ORD-1009', '2026-09-11', 'CUST-5', 'Quetta Wholesale', 'ops@quettawholesale.pk', 'Quetta', 'Wheat Flour 10kg, Red Lentils 5kg', 'Grains', 10.00, 10),
	(11, 'ORD-1010', '2026-10-25', 'CUST-2', 'Lahore Traders', 'buy@lahoretraders.pk', 'Lahore', 'Spice Mix Pack', 'Spices', 5.25, 40),
	(12, 'ORD-1011', '2026-11-14', 'CUST-1', 'Karachi Foods', 'orders@karachifoods.pk', 'Karachi', 'Cooking Oil 5L', 'Pantry', 14.50, 22),
	(13, 'ORD-1012', '2026-12-02', 'CUST-4', 'Multan Grocers', 'desk@multangrocers.pk', 'Multan', 'Green Tea Box', 'Beverages', 6.50, 18)
ON CONFLICT (row_id) DO NOTHING;

