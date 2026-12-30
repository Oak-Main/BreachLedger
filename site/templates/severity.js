const { page } = require('./layout');
const { escapeHtml } = require('./markdown');
const { breadcrumbList, publisher, webApplication, faqPage } = require('./structured-data');

const SEVERITY_FAQS = [
  {
    question: 'How does BreachBook calculate a breach severity score?',
    answer:
      'BreachBook computes each severity score deterministically on a 0 to 100 scale using four published components: exposed data class weights (capped at 70), affected-record scale (0 to 15), remediation gap (0 to 10), and notification lag between discovery and notice (0 to 5). A score is shown only when at most one of scale, remediation and lag is unknown, always with its component breakdown and rubric version.',
  },
  {
    question: 'How does severity rubric v1.1 handle undisclosed fields such as missing remediation or discovery dates?',
    answer:
      'Under rubric v1.1 (effective 2026-08-06), undisclosed record counts, unreported remediation, and undisclosed discovery or notification dates each score 0 and are explicitly flagged in the breakdown as not assessable from the government record. Unreported remediation is never penalized as if the organization offered none. When two or more are undisclosed, the page shows a size label and no score.',
  },
];

function render(ctx) {
  const { site, rubric, dataClasses } = ctx;

  const sortedClasses = dataClasses
    .slice()
    .sort((a, b) => b.severity_weight - a.severity_weight);

  const rowForClass = (c) =>
    `<tr><td>${escapeHtml(c.label)}</td><td>${escapeHtml(c.permanence.replace('_', '-'))}</td><td>${c.severity_weight}</td></tr>`;

  // Keep every table <= 10 tbody rows while preserving strict descending weight
  // order across the page (tested in site/templates/severity.test.js).
  const weightTables = (() => {
    if (sortedClasses.length <= 10) {
      return `<div class="table-scroll"><table>
<caption class="sr-only">Severity weight for each data class</caption>
<thead><tr><th scope="col">Data class</th><th scope="col">Permanence</th><th scope="col">Weight</th></tr></thead>
<tbody>${sortedClasses.map(rowForClass).join('\n')}</tbody>
</table></div>`;
    }
    const splitAt = Math.ceil(sortedClasses.length / 2);
    const highTier = sortedClasses.slice(0, splitAt);
    const standardTier = sortedClasses.slice(splitAt);
    return `<div class="table-scroll"><table>
<caption>High-weight exposed data classes (severity weights ${highTier[highTier.length - 1].severity_weight}&ndash;${highTier[0].severity_weight})</caption>
<thead><tr><th scope="col">Data class</th><th scope="col">Permanence</th><th scope="col">Weight</th></tr></thead>
<tbody>${highTier.map(rowForClass).join('\n')}</tbody>
</table></div>
<div class="table-scroll"><table>
<caption>Lower-weight exposed data classes (severity weights ${standardTier[standardTier.length - 1].severity_weight}&ndash;${standardTier[0].severity_weight})</caption>
<thead><tr><th scope="col">Data class</th><th scope="col">Permanence</th><th scope="col">Weight</th></tr></thead>
<tbody>${standardTier.map(rowForClass).join('\n')}</tbody>
</table></div>`;
  })();

  const scaleRows = rubric.scale_modifier.bands
    .map((b) => `<tr><td>${escapeHtml(b.label)}</td><td>${b.points}</td></tr>`)
    .join('\n');

  const gapRows = rubric.remediation_gap_modifier.bands
    .map((b) => `<tr><td>${escapeHtml(b.condition.replace(/_/g, ' '))}</td><td>${b.points}</td></tr>`)
    .join('\n');

  const lagRows = rubric.notification_lag_modifier.bands
    .map(
      (b) =>
        `<tr><td>${b.max_days === null ? `over ${b.min_days - 1} days` : `${b.min_days} to ${b.max_days} days`}</td><td>${b.points}</td></tr>`
    )
    .join('\n');

  const content = `
<article id="severity-rubric">
<header class="aeo-header">
<h1>Severity rubric, version ${escapeHtml(rubric.version)}</h1>
<p class="aeo-updated">Last updated: 2026-12-24 &mdash; Scores are now shown only when enough is known. Rubric v${escapeHtml(rubric.version)} (effective 2026-08-06) is unchanged.</p>
<p class="aeo-bluf" data-aeo-answer="true">BreachBook computes a 0 to 100 severity score with a fixed, published formula that adds exposed data class weights, record scale, remediation gap, and notification lag. A score is shown only when enough of those are known, and it always appears beside its full component breakdown and rubric version so any reader can recalculate it by hand from the cited government filing.</p>
<p><code>${escapeHtml(rubric.formula)}</code></p>
<aside class="aeo-key-facts" aria-label="Key facts">
<h2>Key facts</h2>
<ul>
<li>The formula caps exposed data class weights at ${rubric.data_class_subtotal.cap} points and adds up to ${rubric.scale_modifier.max} points for scale, ${rubric.remediation_gap_modifier.max} for remediation gap, and ${rubric.notification_lag_modifier.max} for notification lag (total capped at 100).</li>
<li>Under rubric v${escapeHtml(rubric.version)}, fields absent from the <a href="https://ocrportal.hhs.gov/ocr/breach/breach_report_hip.jsf">HHS OCR breach portal</a> (such as discovery date or remediation offered) score 0 and are flagged as unassessable rather than penalized.</li>
<li>Records from the <a href="https://ocrportal.hhs.gov/ocr/breach/breach_report_part2.jsf">42 CFR Part 2 listing</a> receive zero additional weight based on regulatory listing status; see <a href="/sources/">sources and methodology</a>.</li>
<li>Post-exposure consumer steps map deterministically to exposed data classes using federal guidance from <a href="https://www.identitytheft.gov/">IdentityTheft.gov</a> and <a href="https://consumer.ftc.gov/articles/credit-freezes-and-fraud-alerts">consumer.ftc.gov</a>.</li>
</ul>
</aside>
</header>

<section id="data-class-subtotal">
<h2>Component 1: data class subtotal (capped at ${rubric.data_class_subtotal.cap})</h2>
<p>Component 1 sums the fixed severity weights of every disclosed data class exposed in a breach and caps the subtotal at ${rubric.data_class_subtotal.cap} points. Weights reflect permanence: permanent identifiers cannot be rotated the way a credential or card can, and no extra weight is added for 42 CFR Part 2 listing status.</p>
${weightTables}
</section>

<section id="scale-modifier">
<h2>Component 2: scale modifier (0&ndash;${rubric.scale_modifier.max})</h2>
<p>Component 2 adds 0 to ${rubric.scale_modifier.max} points on a logarithmic scale based on the total number of individuals affected in the government filing. Every band includes its lower bound and excludes its upper bound, placing exactly 10,000,000 records in the top 15-point band. When the source does not disclose a record count, this component scores 0 and flags the gap.</p>
<div class="table-scroll"><table>
<caption>Scale modifier bands (lower-inclusive, upper-exclusive)</caption>
<thead><tr><th scope="col">Records affected</th><th scope="col">Points</th></tr></thead>
<tbody>${scaleRows}</tbody>
</table></div>
</section>

<section id="remediation-gap-modifier">
<h2>Component 3: remediation gap modifier (0&ndash;${rubric.remediation_gap_modifier.max})</h2>
<p>Component 3 scores 0 to ${rubric.remediation_gap_modifier.max} points based on the gap between exposed information and the monitoring or remediation the notifying organization offered affected individuals. Offering 24 or more months scores 0, whereas affirmatively offering none scores 10. When a government portal does not report remediation at all, rubric v${escapeHtml(rubric.version)} scores 0 and flags the omission.</p>
<div class="table-scroll"><table>
<caption>Remediation gap modifier bands</caption>
<thead><tr><th scope="col">Condition</th><th scope="col">Points</th></tr></thead>
<tbody>${gapRows}</tbody>
</table></div>
</section>

<section id="notification-lag-modifier">
<h2>Component 4: notification lag modifier (0&ndash;${rubric.notification_lag_modifier.max})</h2>
<p>Component 4 adds 0 to ${rubric.notification_lag_modifier.max} points based on the elapsed calendar days between the entity&rsquo;s stated discovery date and its official notification date. Disclosures issued within 30 days score 0, while delays exceeding 90 days score 5. When a source omits either date, this component scores 0 and the breakdown notes that lag is not calculable.</p>
<div class="table-scroll"><table>
<caption>Notification lag modifier bands (discovery to notification)</caption>
<thead><tr><th scope="col">Lag</th><th scope="col">Points</th></tr></thead>
<tbody>${lagRows}</tbody>
</table></div>
</section>

<section id="when-a-score-is-shown">
<h2>When a score is shown</h2>
<p>BreachBook shows a severity score only when at most one of three things is unknown: how many people were affected, what help they were offered, and how long notice took. The federal health breach list never reports the last two, so a score built from it alone could only measure size. Those records show a plain size label instead, such as &ldquo;Size: 10 million people or more&rdquo;.</p>
<p>Lists on this site never show scores. Until December 24, 2026 they did, and Change Healthcare, the largest breach on this record, appeared as 37 out of 100. That number was arithmetically correct and misleading, so it was withdrawn. The scoring formula itself did not change.</p>
</section>

<section id="rubric-provenance">
<h2>Rubric provenance</h2>
<p>The severity rubric is editorial policy, not a government source: it is version-controlled in the site repository as <code>packages/severity/rubric.json</code> and evaluated by a deterministic scoring function. Every score shown can be reproduced directly from the visible inputs on its breach page, while citation blocks remain strictly reserved for primary government and court filings.</p>
</section>
</article>`;

  return page({
    site,
    assets: ctx.assets,
    structuredData: [
      publisher(site),
      breadcrumbList(site.origin, [{ name: 'Record', path: '/' }, { name: 'Severity rubric' }]),
      webApplication(site),
      faqPage(SEVERITY_FAQS),
    ],
    route: '/severity',
    title: `Severity rubric v${rubric.version}`,
    description: 'The published, versioned rubric used to score breach severity: data class weights, scale, remediation gap, and notification lag.',
    content,
  });
}

module.exports = { render };
