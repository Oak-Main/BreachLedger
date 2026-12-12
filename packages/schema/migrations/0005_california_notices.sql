-- Publish two reviewed California filings. The sample letters do not establish
-- any of the specific data classes needed by the severity rubric.
ALTER TABLE sources ADD COLUMN editorial_summary TEXT;
ALTER TABLE sources ADD COLUMN reader_guidance TEXT;

INSERT INTO breaches (
  id, slug, entity_name, entity_name_normalized, sector, discovery_date,
  notification_date, data_classes, remediation_offered, first_seen_at, updated_at
) VALUES
  ('ca-ag-sb24-634150', 'cleverbridge-2026-12', 'Cleverbridge Inc.', 'cleverbridge',
   'tech', '2026-11-04', '2026-12-10', '[]',
   '{"type":"Credit monitoring and identity restoration","provider":"TransUnion","months":24}',
   '2026-12-12T01:58:57Z', '2026-12-12T01:58:57Z'),
  ('ca-ag-sb24-634041', 'avant-2026-12', 'Avant, LLC', 'avant',
   'financial', '2026-10-27', '2026-12-07', '[]',
   '{"type":"Credit monitoring","provider":"TransUnion","months":24}',
   '2026-12-12T01:58:57Z', '2026-12-12T01:58:57Z');

INSERT INTO sources (
  id, breach_id, source_type, source_url, document_url, retrieved_at, checksum,
  editorial_summary, reader_guidance
) VALUES
  ('ca-ag-sb24-634150-notice', 'ca-ag-sb24-634150', 'ca_ag',
   'https://oag.ca.gov/ecrime/databreach/reports/sb24-634150',
   'https://oag.ca.gov/system/files/Cleverbridge%20-%20Regulator%20Notice%20-%20CA_0.pdf',
   '2026-12-11',
   '4a2b65caeba80cc46b1f9223517e48f0a6099edfd11c299c9f6584dd95251da0',
   'Cleverbridge says someone copied files on November 4, 2026, and that some stored payment-card data was involved. The company found no indication that account passwords were affected. California lists November 1 and November 4 as breach dates. The December 10 notice describes the file copying on November 4.',
   'If you received a notice, verify it through a Cleverbridge contact you find independently and review your card statements for unfamiliar charges. To use the offered monitoring, follow your verified notice and enroll within 90 days of its date.'),
  ('ca-ag-sb24-634041-notice', 'ca-ag-sb24-634041', 'ca_ag',
   'https://oag.ca.gov/ecrime/databreach/reports/sb24-634041',
   'https://oag.ca.gov/system/files/Avant%20Email%20%28Dynamic%20Notice%20to%20Individuals%29.pdf',
   '2026-12-11',
   '8f07268cbd4fcf8c68c559db360940d8f007aa5255e78640ea879c172ade29bf',
   'Avant says an unauthorized party used a third-party vendor’s credentials to access stored data. The company identified an alert on October 27, 2026, and believes access may have started as early as April 8. California recorded the filing on December 7.',
   'If you received a notice, check your own letter for the data categories that apply to you. The public sample leaves those fields blank. To use the offered monitoring, enroll within 90 days of the date on your letter.');
