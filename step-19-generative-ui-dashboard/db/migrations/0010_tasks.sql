-- Step 14: Allow MCP Task lifecycle statuses on sales_reports.
ALTER TABLE sales_reports
    DROP CONSTRAINT IF EXISTS sales_reports_status_check;

ALTER TABLE sales_reports
    ADD CONSTRAINT sales_reports_status_check
    CHECK (status IN ('running', 'awaiting_approval', 'input_required', 'published', 'refused', 'failed', 'cancelled'));

ALTER TABLE sales_reports
    ADD COLUMN IF NOT EXISTS span_months INTEGER NOT NULL DEFAULT 12;

