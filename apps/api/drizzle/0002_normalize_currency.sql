-- Older rows hold the model's currency as written, such as "usd" or "US$",
-- and the report groups by the exact text. Rows already in the canonical
-- form are left alone, so running this again changes nothing.
UPDATE "receipts"
SET "currency" = CASE
	WHEN upper(regexp_replace("currency", '^\s+|\s+$', '', 'g')) ~ '^[A-Z]{3}$'
	THEN upper(regexp_replace("currency", '^\s+|\s+$', '', 'g'))
END
WHERE "currency" !~ '^[A-Z]{3}$';
