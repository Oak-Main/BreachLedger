-- Follow-up to 0007. Owner-approved 2026-12-16.
--
-- 1. Boston Scientific: 0007 published California filing sb24-633449 as its own
--    record (boston-scientific-2026-11), but it is the same May 2026 incident as
--    the HHS record boston-scientific-corporation-2026-11. Move the California
--    source onto the HHS record, fill the discovery date the letter gives, and
--    retract the duplicate. Per docs/CORRECTIONS.md records are never deleted;
--    the retraction is logged there.
UPDATE sources
   SET breach_id = '2377a136-5f6f-c1d9-a586-23a13dcbec45'
 WHERE id = 'ca-ag-sb24-633449-notice'
   AND EXISTS (SELECT 1 FROM breaches WHERE id = '2377a136-5f6f-c1d9-a586-23a13dcbec45');

UPDATE breaches
   SET discovery_date = COALESCE(discovery_date, '2026-05-12'),
       updated_at = '2026-12-16T08:00:00Z'
 WHERE id = '2377a136-5f6f-c1d9-a586-23a13dcbec45';

UPDATE breaches
   SET status = 'retracted', updated_at = '2026-12-16T08:00:00Z'
 WHERE id = 'ca-ag-sb24-633449'
   AND EXISTS (SELECT 1 FROM sources
                WHERE id = 'ca-ag-sb24-633449-notice'
                  AND breach_id = '2377a136-5f6f-c1d9-a586-23a13dcbec45');

-- 2. Discovery dates on the four HHS records 0007 attached California filings
--    to. Each comes from that record's California sample letter; COALESCE keeps
--    any value already set, as dedupe.js does.
UPDATE breaches SET discovery_date = COALESCE(discovery_date, '2026-09-02'), updated_at = '2026-12-16T08:00:00Z'
 WHERE id = '986441ad-205d-a47c-e151-44dd16338721'; -- Proliance Surgeons
UPDATE breaches SET discovery_date = COALESCE(discovery_date, '2026-01-25'), updated_at = '2026-12-16T08:00:00Z'
 WHERE id = 'c4aa2dc9-a226-dec0-4eeb-1274de86bc58'; -- Kern BH&RS (Telecare)
UPDATE breaches SET discovery_date = COALESCE(discovery_date, '2026-08-18'), updated_at = '2026-12-16T08:00:00Z'
 WHERE id = 'c594b717-ad05-b48f-4d10-0ff1495d9224'; -- Colla Health
UPDATE breaches SET discovery_date = COALESCE(discovery_date, '2026-08-12'), updated_at = '2026-12-16T08:00:00Z'
 WHERE id = '0a1a7daf-2d6e-a5d9-2598-66baf4be5127'; -- Dorsata
