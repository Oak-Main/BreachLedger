# Sources and methodology

Every fact published on BreachBook traces to a citable government or court source. This page documents
each source, how it is retrieved, and when its endpoint was last verified. A breach record with zero
sources is never rendered.

## Source registry

BreachBook tracks eight primary federal, state, and judicial breach-reporting endpoints in its source
registry, distinguishing verified active feeds from documented future phases. Government portals rotate
paths without notice, so every scheduled ingest run re-verifies its target endpoint, fails loudly on HTTP
404 responses, and never silently skips a broken source.

| Source | Type code | Format | Retrieval method | Endpoint | Phase | Status |
| --- | --- | --- | --- | --- | --- | --- |
| HHS Office for Civil Rights breach portal | `hhs_ocr` | CSV export via JSF form postback | scheduled fetch, daily 06:00 UTC | [ocrportal.hhs.gov/ocr/breach/breach_report_hip.jsf](https://ocrportal.hhs.gov/ocr/breach/breach_report_hip.jsf) | 1 | checked every day; {{RECORDS:hhs_ocr}} records held, newest retrieved {{NEWEST:hhs_ocr}} |
| Maine Attorney General breach notifications | `maine_ag` | HTML list + PDF letters | scheduled fetch, daily | [maine.gov/ag/consumer/identity_theft/](https://www.maine.gov/ag/consumer/identity_theft/) | 2 | pending — endpoint documented 2026-08-02, not yet fetch-verified |
| California Attorney General breach list | `ca_ag` | HTML table + sample notices | selected notices, manually reviewed | [oag.ca.gov/privacy/databreach/list](https://oag.ca.gov/privacy/databreach/list) | 2 | {{RECORDS:ca_ag}} notices held; reviewed through {{CALIFORNIA_THROUGH}} |
| Washington Attorney General breach notifications | `wa_ag` | HTML/dashboard | scheduled fetch, daily | [atg.wa.gov/data-breach-notifications](https://www.atg.wa.gov/data-breach-notifications) | 2 | pending — endpoint documented 2026-08-02, not yet fetch-verified |
| Texas Attorney General data breach reports | `tx_ag` | HTML list | scheduled fetch, daily | [oag.texas.gov/consumer-protection/data-breach-reporting](https://oag.texas.gov/consumer-protection/data-breach-reporting) | 3 | pending — endpoint documented 2026-08-02, not yet fetch-verified |
| SEC EDGAR 8-K Item 1.05 filings | `sec_8k` | full-text search API (JSON) | scheduled fetch, daily | [efts.sec.gov/LATEST/search-index](https://efts.sec.gov/LATEST/search-index?q=%22Item%201.05%22&forms=8-K) via [sec.gov/edgar/search](https://www.sec.gov/edgar/search/) | 3 | pending — endpoint documented 2026-08-02, not yet fetch-verified |
| CourtListener REST API v4 | `courtlistener` | JSON API (token required) | scheduled fetch, hourly for tracked dockets | [courtlistener.com/api/rest/v4/](https://www.courtlistener.com/api/rest/v4/) | 4 | pending — endpoint documented 2026-08-02, not yet fetch-verified |
| HHS OCR 42 CFR Part 2 breach report | `hhs_part2` | CSV export via JSF form postback | scheduled fetch, daily 06:00 UTC | [ocrportal.hhs.gov/ocr/breach/breach_report_part2.jsf](https://ocrportal.hhs.gov/ocr/breach/breach_report_part2.jsf) | 1 | checked every day; {{RECORDS:hhs_part2}} records held, newest retrieved {{NEWEST:hhs_part2}} |

## Current HHS OCR HIPAA coverage

BreachBook ingests the "Under Investigation" view of the HHS Office for Civil Rights HIPAA breach portal on
every scheduled run. The closed-case archive is read every Sunday, because the Office for Civil Rights adds its written summary when it closes a case. Together they cover protected health information breaches affecting 500 or more individuals. Smaller breaches are reported to
HHS annually without public listing and therefore cannot appear here.

- **Both views are merged and deduplicated.** A breach appearing in both the under-investigation and
  archive views around the 24-month boundary is stored once with its earliest notification date preserved.
- **Unpublished HHS fields remain blank.** HHS does not publish a discovery date, breach start or end
  date, remediation offered, or the set of states notified. Those fields stay empty on HHS-only records,
  and no severity score is shown for them, because two of its parts cannot be assessed.
- **The rest of each federal row is shown.** The organization's own state, its type, the stated cause, where the
  information was held, whether a business associate was involved, and the written summary the Office for Civil
  Rights adds after its review appear on the record as filed. The state is where the organization is located, not
  where the people notified live.

## HHS OCR 42 CFR Part 2 coverage

In February 2026 the HHS Office for Civil Rights added a separate 42 CFR Part 2 breach report covering
federally assisted substance use disorder treatment programs for breaches affecting 500 or more
individuals. BreachBook polls its under-investigation view on the same daily 06:00 UTC schedule as the HIPAA
report, reads its archive every Sunday, and publishes records on identical terms, naming only the reporting
organization and no individual.

- **An empty listing is confirmed, never assumed.** The listing held no records when BreachBook first checked
  it on 2026-08-07; filings posted since then are published as they appear. An empty export is accepted only when the
  portal grid itself confirms the listing is empty; an unexplained empty export fails the ingest run.
- **Dual filings stay distinct.** A breach reported under both HIPAA and 42 CFR Part 2 by the same
  organization is stored as two records with separate identifiers and URLs because they are separate
  regulatory filings under two distinct rules.

## California Attorney General and pending feeds

California coverage currently consists of selected breach notices manually reviewed against the California
Attorney General filing page and its published sample notification letter. Filings are reviewed through {{CALIFORNIA_THROUGH}}; later ones appear after review. The date
stored on the record is California's reported filing date, and population totals or specific exposed data
fields stay blank whenever the official sample notice does not establish them.

- **Pending feeds are not yet live.** Maine, Washington, and Texas attorney general portals, SEC EDGAR
  Form 8-K Item 1.05 filings, and CourtListener REST API v4 court dockets are documented in the source
  registry for Phases 2 through 4 and are not yet fetch-verified or ingested into the published record.

## Retrieval conduct

BreachBook enforces transparent, rate-limited, checksum-verified HTTP retrieval across every automated
ingest pipeline to respect public-agency infrastructure and preserve an auditable ingestion trail. Each
request identifies this project with a descriptive User-Agent carrying a contact URL, limits traffic to
at most one request per second per host, and respects each portal's `robots.txt` directives.

- **Raw payload checksums:** Raw payloads are stored with a SHA-256 checksum; unchanged payloads are not
  reprocessed.
- **Durable archival (planned):** From Phase 4, source notification PDFs will be archived to durable
  storage so citations survive if an agency rotates or removes its original URLs.

## Seeded reference data

Static reference tables—the severity scoring weights, 51 state breach-notification statute summaries, and
federal consumer remediation modules—are version-controlled in the repository and verified against primary
government publications rather than inferred from breach filings. Any statutory figure that cannot be
confirmed in official legislative text is stored as null rather than guessed.

- **Data class weights** are editorial policy, published in full at [/severity/](/severity/), versioned in
  `packages/severity/rubric.json`.
- **State notification-law reference** (`state_rights` table): seeded 2026-08-02 from statutory research
  with independent cross-checks; each row carries a `last_verified` date and links to the official state
  legislature code or official gateway.
- **Remediation modules**: every module cites one authoritative federal source — consumer.ftc.gov,
  IdentityTheft.gov, IRS.gov, consumerfinance.gov (CFPB), or USA.gov — with a `last_verified` date.

## Contact and error reports

BreachBook is published by Oak and Main Developers LLC, {{POSTAL_ADDRESS}} (see [about](/about/) for the
publisher of record). Corrections and source disputes go to **corrections@breachbook.org** with the page
URL and a citation to the government or court document supporting the correction, or can be filed publicly
as a GitHub issue at [github.com/kevynsgrin-a11y/BreachLedger](https://github.com/kevynsgrin-a11y/BreachLedger);
security reports go to security@breachbook.org.

## What this site deliberately does not do

BreachBook restricts its scope to verifiable, organization-level government breach records and enforces
strict privacy, non-stigmatization, and unauthorized-practice-of-law boundaries at build time. The site
never collects personal emails for breach lookups, never groups substance use disorder program records by
treatment type, never offers legal advice, and never processes settlement claims.

- **No treatment-type index or filter:** Records from the 42 CFR Part 2 listing are reachable only by
  organization, year, and sector—never via a browsable category or filter grouping substance use disorder
  programs.
- **No email-lookup tool:** Personal email exposure searches belong on
  [Have I Been Pwned](https://haveibeenpwned.com/), which BreachBook links to and never proxies or
  replicates.
- **No legal advice or claim processing:** Settlement pages link exclusively to the official
  court-appointed settlement administrator.
