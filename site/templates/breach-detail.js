// Breach detail — the programmatic core of the site.
// Block order is fixed by spec section 6 and is not cosmetic: the record comes
// first, the interpretation second, the sources always.

const { page } = require('./layout');
const { escapeHtml } = require('./markdown');
const { breadcrumbList, publisher } = require('./structured-data');
// Label map only; sector-hub does not require this module, so there is no cycle.
const { SECTOR_LABEL } = require('./sector-hub');
const { score } = require('../../packages/severity/score');

const PERMANENCE_LABEL = {
  permanent: 'permanent',
  semi_permanent: 'semi-permanent',
  rotatable: 'rotatable',
};

const VECTOR_LABEL = {
  hacking: 'Hacking or IT incident',
  insider: 'Insider',
  loss: 'Loss or theft',
  improper_disposal: 'Improper disposal',
  unknown: 'Unknown',
};

function fmtNumber(n) {
  return Number.isFinite(Number(n)) && n != null ? Number(n).toLocaleString('en-US') : null;
}

function fmtDate(iso) {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  return `${months[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`;
}

function severityBlock(breach, dataClassMap) {
  const parsed = {
    data_classes: breach.data_classes_parsed,
    records_affected: breach.records_affected,
    remediation_offered: breach.remediation_offered_parsed,
    discovery_date: breach.discovery_date,
    notification_date: breach.notification_date,
  };
  const result = score(parsed);
  const b = result.breakdown;

  const classRows = b.data_class_subtotal.parts
    .map((p) => {
      const dc = dataClassMap[p.code];
      return `<tr><td>${escapeHtml(dc ? dc.label : p.code)}</td><td>${p.weight}</td></tr>`;
    })
    .join('');

  const capNote =
    b.data_class_subtotal.raw > b.data_class_subtotal.capped
      ? ` (sum ${b.data_class_subtotal.raw}, capped at ${b.data_class_subtotal.capped})`
      : '';

  const lagText = b.notification_lag_modifier.unknown
    ? 'not calculable &mdash; discovery or notification date not disclosed'
    : `${b.notification_lag_modifier.days} days between discovery and notification`;

  const scaleText = b.scale_modifier.unknown
    ? `records affected ${escapeHtml(b.scale_modifier.band)}`
    : escapeHtml(b.scale_modifier.band) + ' records';

  // Which components the sources could not support. A reader comparing two
  // scores needs to know that a low one can measure the completeness of the
  // government record rather than the breach: HHS, the source behind most
  // records here, publishes neither a discovery date nor remediation offered,
  // so those components are unassessable on every record sourced only from it.
  const unassessable = [
    b.scale_modifier.unknown ? 'scale, because records affected is not disclosed' : null,
    b.remediation_gap_modifier.unknown ? `remediation gap, ${b.remediation_gap_modifier.band}` : null,
    b.notification_lag_modifier.unknown
      ? 'notification lag, because a discovery or notification date is not disclosed'
      : null,
  ].filter(Boolean);

  const limitsNote = unassessable.length
    ? `<p class="score-limits">${unassessable.length} of the four components could not be assessed from this
record's sources: ${escapeHtml(unassessable.join('; '))}. The rubric fixes what each scores when the underlying
fact is not published, so where a component cannot be assessed this total reflects the limits of the government
record as much as the breach itself. It is not directly comparable with a score whose every component was
assessable.</p>`
    : '';

  return `
<h2>Severity score</h2>
<p class="severity-value">${result.score} out of 100 <span class="severity-rubric">(rubric v${escapeHtml(result.rubric_version)})</span></p>
<div class="severity-bar"><div class="severity-bar-fill sev-${result.score}"></div></div>
<p>This score is computed, not assigned. Every component is shown below, and the method is published in full
on the <a href="/severity/">severity rubric</a>.</p>
${limitsNote}
<div class="table-scroll"><table>
<caption class="sr-only">Severity score components, their basis, and the points each contributed</caption>
<thead><tr><th scope="col">Component</th><th scope="col">Basis</th><th scope="col">Points</th></tr></thead>
<tbody>
<tr><td>Data classes exposed</td><td>${b.data_class_subtotal.parts.length} class(es)${escapeHtml(capNote)}</td><td>${b.data_class_subtotal.capped}</td></tr>
<tr><td>Scale</td><td>${scaleText}</td><td>${b.scale_modifier.points}</td></tr>
<tr><td>Remediation gap</td><td>${escapeHtml(b.remediation_gap_modifier.band)}</td><td>${b.remediation_gap_modifier.points}</td></tr>
<tr><td>Notification lag</td><td>${lagText}</td><td>${b.notification_lag_modifier.points}</td></tr>
<tr><td><strong>Total</strong></td><td></td><td><strong>${result.score}</strong></td></tr>
</tbody></table></div>
${
    classRows
      ? `<h3>Data class weights applied</h3><div class="table-scroll"><table>
<caption class="sr-only">Weight applied to each exposed data class</caption>
<thead><tr><th scope="col">Data class</th><th scope="col">Weight</th></tr></thead><tbody>${classRows}</tbody></table></div>`
      : ''
  }`;
}

// The entry's published title and summary. Exported so the feeds (site/feed.js)
// carry the exact strings the page publishes — one source, no drift.
function breachTitle(breach) {
  return `${breach.entity_name} data breach`;
}

function breachDescription(breach) {
  return `Government record of the ${breach.entity_name} data breach${
    breach.notification_date ? `, reported ${fmtDate(breach.notification_date)}` : ''
  }: what was exposed, how many people, and the sources.`;
}

function render(ctx) {
  const { site, breach, sources, litigation = [], dataClassMap, hasRemediation = false, domainReputation = null } = ctx;

  const exposed = breach.data_classes_parsed || [];
  const states = breach.states_notified_parsed || [];
  const remediation = breach.remediation_offered_parsed;
  const reviewedNotice = sources.find((source) => source.source_type === 'ca_ag' && source.editorial_summary);

  const exposedRows = exposed
    .map((code) => {
      const dc = dataClassMap[code];
      if (!dc) return '';
      return `<tr><td>${escapeHtml(dc.label)}</td><td>${escapeHtml(PERMANENCE_LABEL[dc.permanence] || dc.permanence)}</td></tr>`;
    })
    .join('');

  const recordsText = (() => {
    const n = fmtNumber(breach.records_affected);
    if (n === null) return 'Not disclosed in the source record.';
    return `${n} individuals${breach.records_affected_is_est ? ' <em>(estimated)</em>' : ''}`;
  })();

  const timelineRows = [
    ['Breach began', fmtDate(breach.breach_start_date)],
    ['Breach ended', fmtDate(breach.breach_end_date)],
    ['Discovered', fmtDate(breach.discovery_date)],
    // A California filing merged onto another source's record (HHS, say) keeps
    // that source's reported date, so only a California-only record may say
    // its date is California's.
    [reviewedNotice && sources.every((source) => source.source_type === 'ca_ag') ? 'Filed with California' : 'Reported', fmtDate(breach.notification_date)],
  ]
    .map(
      ([label, value]) =>
        `<tr><th scope="row">${label}</th><td>${
          value ? escapeHtml(value) : '<span class="not-disclosed">not disclosed</span>'
        }</td></tr>`
    )
    .join('');

  let lagLine = '';
  if (!reviewedNotice && breach.discovery_date && breach.notification_date) {
    const days = Math.round((Date.parse(breach.notification_date) - Date.parse(breach.discovery_date)) / 86400000);
    if (Number.isFinite(days) && days >= 0) {
      lagLine = `<p>${days} day${days === 1 ? '' : 's'} elapsed between discovery and notification.</p>`;
    }
  }

  const remediationBlock = remediation && remediation.type && remediation.type !== 'none'
    ? `<p>${escapeHtml(remediation.type)}${remediation.provider ? ` through ${escapeHtml(remediation.provider)}` : ''}${
        remediation.months ? `, ${remediation.months} months` : ''
      }.${remediation.enrollment_deadline ? ` Enrollment deadline: <span class="deadline">${escapeHtml(fmtDate(remediation.enrollment_deadline) || remediation.enrollment_deadline)}</span>.` : ''}</p>`
    : `<p>The source record does not report remediation offered by the entity. This does not mean none was
offered &mdash; it means the government record does not state it.</p>`;

  const statesBlock = states.length
    ? `<p>${states.map((s) => escapeHtml(s)).join(', ')}</p>`
    : `<p>The source record does not enumerate the states notified.</p>`;

  const related = litigation.filter((l) => l.breach_id === breach.id);
  const litigationBlock = related.length
    ? `<div class="table-scroll"><table><caption class="sr-only">Litigation recorded against this breach</caption><thead><tr><th scope="col">Case</th><th scope="col">Court</th><th scope="col">Status</th></tr></thead><tbody>${related
        .map(
          (l) => `<tr><td>${escapeHtml(l.case_name)}</td><td>${escapeHtml(l.court || '')}</td><td>${escapeHtml(l.status || '')}</td></tr>`
        )
        .join('')}</tbody></table></div>`
    : `<p>No litigation associated with this breach is recorded here. Litigation and settlement tracking is
being added; absence from this page is not evidence that none exists.</p>`;

  // Sources block. Non-optional: renders even when there is only one source,
  // and a record with zero sources never reaches this template.
  const sourceItems = sources
    .map((s) => {
      const label = ctx.sourceLabels[s.source_type] || s.source_type;
      const doc = s.document_url
        ? ` &middot; <a href="${escapeHtml(s.document_url)}">source document</a>`
        : '';
      return `<li><a href="${escapeHtml(s.source_url)}">${escapeHtml(label)}</a>${doc}
<span class="retrieved">retrieved ${escapeHtml(fmtDate(s.retrieved_at) || s.retrieved_at)}</span></li>`;
    })
    .join('');

  // Which OCR listing this record came from. Derived from the source rows, not
  // from a field on the record: provenance is what the sources table holds, it
  // survives a later cross-source merge, and it keeps this note and the
  // citation block below agreeing by construction.
  //
  // The wording is deliberately flat. It states which listing published the
  // record and what the rule is, and stops there. It says nothing about any
  // individual, ranks no diagnosis against another, and names no downstream
  // consequence -- naming a harm channel here would be both unsourced and the
  // thing that amplifies it.
  const regimeNote = sources.some((s) => s.source_type === 'hhs_part2')
    ? `<p class="record-note">HHS publishes this breach in its 42 CFR Part 2 listing, which is separate from
its HIPAA listing. Part 2 covers records held by federally assisted substance use disorder treatment
programs, and breaches of those records affecting 500 or more individuals are reported to HHS and posted
publicly under the same breach notification rule that applies to HIPAA breaches. As on every page here, this
record names the reporting organization and identifies no individual.</p>`
    : '';

  const year = (breach.notification_date || '').slice(0, 4);
  const nav = [
    breach.sector ? `<a href="/sector/${escapeHtml(breach.sector)}/">All ${escapeHtml(breach.sector)} breaches</a>` : '',
    year ? `<a href="/breaches/${escapeHtml(year)}/">Breaches reported in ${escapeHtml(year)}</a>` : '',
    hasRemediation
      ? `<a href="/breach/${escapeHtml(breach.slug)}/what-to-do/">What to do if you were notified</a>`
      : '',
  ].filter(Boolean).join(' &middot; ');

  const primarySource = sources[0];
  const updatedIso = /^\d{4}-\d{2}-\d{2}/.test(String(breach.updated_at || ''))
    ? String(breach.updated_at).slice(0, 10)
    : '2026-12-13';

  const content = `
<article id="breach-${escapeHtml(breach.slug)}">
<header class="aeo-header">
<nav class="breadcrumb"><a href="/">Record</a> &rsaquo; ${escapeHtml(breach.entity_name)}</nav>

<h1>${escapeHtml(breach.entity_name)}</h1>
<p class="aeo-updated">Last updated: ${escapeHtml(updatedIso)} &mdash; Record compiled strictly from cited government filings.</p>
<p class="aeo-bluf record-meta">
  ${breach.sector ? `Sector: ${escapeHtml(breach.sector)}. ` : ''}
  ${breach.notification_date ? `Reported ${escapeHtml(fmtDate(breach.notification_date))}.` : ''}
  ${breach.breach_vector ? ` Cause on the record: ${escapeHtml(VECTOR_LABEL[breach.breach_vector] || breach.breach_vector)}.` : ''}
  Every published fact on this page traces directly to the cited government record below and names the reporting organization only.
</p>
${regimeNote}
<aside class="aeo-key-facts" aria-label="Key facts">
<h2>Key facts</h2>
<ul>
<li>Primary filing source: ${primarySource ? `<a href="${escapeHtml(primarySource.source_url)}">${escapeHtml(ctx.sourceLabels[primarySource.source_type] || primarySource.source_type)}</a>` : 'cited below'}.</li>
<li>Affected individuals on record: ${recordsText}</li>
<li>Severity calculations follow the deterministic <a href="/severity/">BreachBook severity rubric</a> rather than subjective ratings.</li>
<li>State notification statutes are documented in <a href="/rights/">Rights by state</a>; report factual discrepancies via <a href="/corrections/">Corrections</a>.</li>
</ul>
</aside>
</header>

<section id="severity-score" data-aeo-interactive="true">
${reviewedNotice && !exposed.length
  ? '<h2>Severity score</h2><p>Not scored. This record rests on a public sample notice, which does not establish which data fields were exposed for each person notified.</p>'
  : severityBlock(breach, dataClassMap)}
</section>

<section id="what-was-exposed" data-aeo-interactive="true">
<h2>What was exposed</h2>
${
  exposedRows
    ? `<div class="table-scroll"><table><caption class="sr-only">Categories of information exposed, and whether each can be changed</caption><thead><tr><th scope="col">Data class</th><th scope="col">Permanence</th></tr></thead><tbody>${exposedRows}</tbody></table></div>
<p>Permanence describes whether the exposed information can be changed. A rotatable value such as a password
can be replaced; a permanent one such as a Social Security number cannot.</p>`
    : reviewedNotice
      ? `<p>${escapeHtml(reviewedNotice.editorial_summary)}</p>`
      : `<p>The source record does not enumerate the categories of information involved.</p>`
}
</section>

<section id="records-affected" data-aeo-interactive="true">
<h2>Records affected</h2>
<p>${recordsText}</p>
</section>

${
    (() => {
      if (!domainReputation || !breach.entity_name) return '';
      const dm = (domainReputation.entities || {})[breach.entity_name.trim().toLowerCase()];
      const entry = dm ? (domainReputation.domains || {})[dm] : null;
      const entryOut = entry ? { ...entry, domain: dm } : null;
      if (!entryOut) return '';
      const flagged = entry.malicious + entry.suspicious;
      const verdict = flagged > 0
        ? `<strong class="vt-flagged">${entryOut.malicious + entry.suspicious} of ${entryOut.malicious + entry.suspicious + entry.harmless + entry.undetected} engines currently flag this domain</strong>`
        : `No engine in VirusTotal's aggregate currently flags this domain (${entryOut.harmless} harmless, ${entryOut.undetected} undetected)`;
      return `<section id="entity-domain-reputation" data-aeo-interactive="true">
<h2>Entity domain reputation</h2>
<p>${verdict}. Verdict as of ${escapeHtml(fmtDate(entry.fetchedAt) || entry.fetchedAt)} &middot; <a href="https://www.virustotal.com/gui/domain/${dm}">VirusTotal report</a>.</p>
<p class="retrieved">Post-breach fraud watch: the weeks after a disclosure are when lookalike claim and phishing sites appear. This is the machine verdict on the entity's own domain, not an editorial claim about the breach.</p>
</section>`;
    })()
  }<section id="timeline" data-aeo-interactive="true">
<h2>Timeline</h2>
<div class="table-scroll"><table>
<caption class="sr-only">Timeline of this breach as recorded in its sources</caption>
<tbody>${timelineRows}</tbody></table></div>
${lagLine}
</section>

<section id="remediation-offered" data-aeo-interactive="true">
<h2>Remediation offered by the entity</h2>
${remediationBlock}
${reviewedNotice?.reader_guidance ? `<p>${escapeHtml(reviewedNotice.reader_guidance)}</p>` : ''}
</section>

<section id="states-notified" data-aeo-interactive="true">
<h2>States notified</h2>
${statesBlock}
</section>

<section id="litigation" data-aeo-interactive="true">
<h2>Litigation</h2>
${litigationBlock}
</section>

<section id="sources" data-aeo-interactive="true">
<div class="citations">
<h2>Sources</h2>
<p>Every fact on this page comes from the government records below.</p>
<ol>${sourceItems}</ol>
</div>
</section>

${nav ? `<p class="related">${nav}</p>` : ''}
<p class="corrections-link">Found an error in this record? See the <a href="/corrections/">corrections policy</a>.</p>
</article>`;

  // Mirrors the visible breadcrumb above, plus the sector hub the reader can
  // actually navigate to. Nothing is asserted here that the page does not show.
  const structuredData = [
    breadcrumbList(site.origin, [
      { name: 'Record', path: '/' },
      ...(breach.sector ? [{ name: SECTOR_LABEL[breach.sector] || breach.sector, path: `/sector/${breach.sector}/` }] : []),
      { name: breach.entity_name },
    ]),
    publisher(site),
  ];

  return page({
    site,
    assets: ctx.assets,
    structuredData,
    route: `/breach/${breach.slug}`,
    title: breachTitle(breach),
    description: breachDescription(breach),
    content,
  });
}

module.exports = { render, fmtDate, fmtNumber, breachTitle, breachDescription };
