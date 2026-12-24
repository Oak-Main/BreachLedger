// Breach detail — the programmatic core of the site.
// Block order is fixed by spec section 6 and is not cosmetic: the record comes
// first, the interpretation second, the sources always.

const { page } = require('./layout');
const { escapeHtml } = require('./markdown');
const { breadcrumbList, publisher } = require('./structured-data');
// Label map only; sector-hub does not require this module, so there is no cycle.
const { SECTOR_LABEL } = require('./sector-hub');
const { score } = require('../../packages/severity/score');
const { scoreIsShown, sizeLabel } = require('../../packages/severity/display');
const { fmtDate, fmtNumber } = require('./format');
const { causeLabel } = require('./breach-table');
const { stateName } = require('../states');

const PERMANENCE_LABEL = {
  permanent: 'permanent',
  semi_permanent: 'semi-permanent',
  rotatable: 'rotatable',
};

// The organization types the federal list uses, with the one a reader is least
// likely to know explained.
const ENTITY_TYPE_LABEL = {
  'Healthcare Provider': 'Health care provider',
  'Health Plan': 'Health plan',
  'Business Associate': 'Business associate (a company that handles health information for providers or plans)',
  'Healthcare Clearing House': 'Health care clearinghouse',
};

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

  if (!scoreIsShown(result)) {
    const size = sizeLabel(breach.records_affected);
    return `
<h2>Size and severity</h2>
${size ? `<p class="size-value">Size: ${escapeHtml(size)}</p>` : ''}
<p>No severity score is shown. A score needs to know how many people were affected, what help they were offered and
how long notice took, and the sources for this record do not list at least two of those as separate facts. See
<a href="/severity/#when-a-score-is-shown">when a score is shown</a>.</p>`;
  }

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
  const count = fmtNumber(breach.records_affected);
  const date = fmtDate(breach.notification_date);
  return `${breach.entity_name} data breach${date ? `, reported ${date}` : ''}${
    count ? `: ${count} people affected` : ''
  }. What the government record says happened, and steps published for people who received a letter.`;
}

const DEFAULT_UPDATED = '2026-12-24';

// "a, b or c"
function joinList(items) {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;
}

function render(ctx) {
  const {
    site, breach, sources, litigation = [], dataClassMap, otherReports = [], domainReputation = null,
  } = ctx;

  const exposed = breach.data_classes_parsed || [];
  const states = breach.states_notified_parsed || [];
  const remediation = breach.remediation_offered_parsed;
  const reviewedNotice = sources.find((source) => source.source_type === 'ca_ag' && source.editorial_summary);
  // A California filing merged onto another source's record (HHS, say) keeps
  // that source's reported date, so only a California-only record may say its
  // date is California's.
  const californiaOnly = Boolean(reviewedNotice) && sources.every((source) => source.source_type === 'ca_ag');
  const federal = sources.find((source) => source.facts);
  const facts = federal ? federal.facts : {};
  const healthLaw = sources.some((source) => source.source_type.startsWith('hhs_'));

  const count = fmtNumber(breach.records_affected);
  const reported = fmtDate(breach.notification_date);
  const estimated = breach.records_affected_is_est ? ' (estimated)' : '';
  const agency = californiaOnly
    ? 'the California Attorney General'
    : healthLaw
      ? 'the U.S. Department of Health and Human Services'
      : 'the government';

  // Several filings under this name on this day (packages/ingest/same-day.js).
  // The record's own figures are the largest one's; the rest are listed.
  const sameDay = facts.other_filings || [];
  const filingCount = sameDay.length + 1;
  const sameDayTotal = sameDay.reduce((sum, f) => sum + (f.people || 0), Number(breach.records_affected) || 0);

  // One plain sentence that answers the visit: who, how many, when, to whom.
  const summarySentence = sameDay.length && count
    ? `${breach.entity_name} filed ${filingCount} data breach reports with ${agency}${reported ? ` on ${reported}` : ''}. The largest covers ${count} people.`
    : `${breach.entity_name} reported a data breach${
    count ? ` affecting ${count} people${estimated}` : ''
  } to ${agency}${reported ? ` on ${reported}` : ''}.${count ? '' : ' The filing does not say how many people were affected.'}`;

  const lag = (() => {
    if (reviewedNotice || !breach.discovery_date || !breach.notification_date) return null;
    const days = Math.round((Date.parse(breach.notification_date) - Date.parse(breach.discovery_date)) / 86400000);
    return Number.isFinite(days) && days >= 0 ? days : null;
  })();

  const exposedLabels = exposed.map((code) => dataClassMap[code]).filter(Boolean);

  // Known facts only. Whatever the sources leave out is named once, below the
  // table, rather than given a row or a section of its own.
  const factRows = [
    [californiaOnly ? 'Filed with California' : 'Reported', reported],
    ['People affected', count ? `${count}${estimated}${sameDay.length ? ` in the largest of ${filingCount} reports filed that day` : ''}` : null],
    ['Cause', causeLabel(breach)],
    ['Where the information was', facts.location],
    ['Organization type', facts.entity_type ? ENTITY_TYPE_LABEL[facts.entity_type] || facts.entity_type : null],
    // HHS gives one state: the organization's own. Not the states notified.
    ['Organization located in', stateName(facts.state)],
    [facts.associate_label, facts.associate_present],
    ['Breach began', fmtDate(breach.breach_start_date)],
    ['Breach ended', fmtDate(breach.breach_end_date)],
    ['Discovered', fmtDate(breach.discovery_date)],
    ['Time from discovery to notice', lag === null ? null : `${lag} day${lag === 1 ? '' : 's'}`],
  ].filter(([label, value]) => label && value);

  const offered = remediation && remediation.type && remediation.type !== 'none';
  const related = litigation.filter((l) => l.breach_id === breach.id);
  const missing = [
    reported ? null : 'the date it was reported',
    count ? null : 'how many people were affected',
    causeLabel(breach) ? null : 'the cause',
    breach.discovery_date ? null : 'when the breach was discovered',
    states.length ? null : 'which states\u2019 residents were notified',
    remediation || reviewedNotice ? null : 'whether credit monitoring or other help was offered',
  ].filter(Boolean);
  // OCR's written summary often covers some of these in prose (nearly 1,900 name
  // credit monitoring), so a record that has one cannot claim silence.
  const missingLine = missing.length
    ? facts.summary
      ? `<p class="not-stated">The government list has no separate entry here for ${escapeHtml(joinList(missing))}. The government\u2019s summary on this page may cover some of this.</p>`
      : `<p class="not-stated">The government record does not state ${escapeHtml(joinList(missing))}. That is a gap in the record, not a finding that there was none.</p>`
    : '';

  const exposedBlock = (() => {
    const permanent = exposedLabels.filter((dc) => dc.permanence === 'permanent').map((dc) => dc.label);
    const list = exposedLabels.length
      ? `<ul class="exposed-list">${exposedLabels
          .map((dc) => `<li>${escapeHtml(dc.label)} <span class="permanence">(${escapeHtml(PERMANENCE_LABEL[dc.permanence] || dc.permanence)})</span></li>`)
          .join('')}</ul>`
      : '';
    // The federal list has no column for data types. Every record on it is by
    // legal definition a breach of health information, and that is all the
    // class above rests on, so the page says so.
    const federalNote = healthLaw
      ? `<p>The federal list covers breaches of health information. It has no field for the exact types exposed${
          facts.summary ? ', but the government\u2019s summary on this page may name them' : ''
        }.</p>`
      : '';
    const notice = reviewedNotice ? `<p>${escapeHtml(reviewedNotice.editorial_summary)}</p>` : '';
    const none = !list && !notice && !federalNote
      ? '<p>The source record does not list the types of information involved.</p>'
      : '';
    return `${notice}${list}${federalNote}${none}
<p>A notice letter can list more, such as a Social Security number, and the letter is what applies to the person it is addressed to.${
      permanent.length ? ' \u201cPermanent\u201d means the information cannot be changed the way a password can.' : ''
    }</p>`;
  })();

  const helpBlock = offered || reviewedNotice?.reader_guidance
    ? `<section id="help-offered" data-aeo-interactive="true">
<h2>Help offered</h2>
${offered
    ? `<p>${escapeHtml(remediation.type)}${remediation.provider ? ` through ${escapeHtml(remediation.provider)}` : ''}${
        remediation.months ? `, ${remediation.months} months` : ''
      }.${remediation.enrollment_deadline ? ` Enrollment deadline: <span class="deadline">${escapeHtml(fmtDate(remediation.enrollment_deadline) || remediation.enrollment_deadline)}</span>.` : ''}</p>`
    : ''}
${reviewedNotice?.reader_guidance ? `<p>${escapeHtml(reviewedNotice.reader_guidance)}</p>` : ''}
</section>`
    : '';

  // OCR writes this after it finishes a review. The words are the government's,
  // so they are set as a quotation and attributed.
  const governmentSummary = facts.summary
    ? `<section id="government-summary" data-aeo-interactive="true">
<h2>The government&rsquo;s summary</h2>
<blockquote cite="${escapeHtml(federal.source_url)}">${facts.summary.split('\n').map((p) => `<p>${escapeHtml(p)}</p>`).join('')}</blockquote>
<p class="retrieved">Written by the HHS Office for Civil Rights and quoted as published.</p>
</section>`
    : '';

  const statesBlock = states.length
    ? `<section id="states-notified" data-aeo-interactive="true"><h2>States notified</h2><p>${states.map((s) => escapeHtml(stateName(s))).join(', ')}</p></section>`
    : '';

  const litigationBlock = related.length
    ? `<section id="litigation" data-aeo-interactive="true"><h2>Litigation</h2>
<div class="table-scroll"><table><caption class="sr-only">Litigation recorded against this breach</caption><thead><tr><th scope="col">Case</th><th scope="col">Court</th><th scope="col">Status</th></tr></thead><tbody>${related
        .map(
          (l) => `<tr><td>${escapeHtml(l.case_name)}</td><td>${escapeHtml(l.court || '')}</td><td>${escapeHtml(l.status || '')}</td></tr>`
        )
        .join('')}</tbody></table></div></section>`
    : '';

  const sameDayBlock = sameDay.length
    ? `<section id="reports-filed-that-day" data-aeo-interactive="true"><h2>All ${filingCount} reports filed that day</h2>
<ul class="other-reports">${[{ people: breach.records_affected, state: facts.state }, ...sameDay]
        .map((f) => `<li>${f.people ? `${fmtNumber(f.people)} people` : 'Number not stated'}${f.state ? `, ${escapeHtml(stateName(f.state))}` : ''}</li>`)
        .join('')}</ul>
<p>Together the reports list ${fmtNumber(sameDayTotal)} people. The federal list does not say whether they cover the same incident or some of the same people. A company that handles information for several clients often files one report for each.</p></section>`
    : '';

  const otherBlock = otherReports.length
    ? `<section id="other-reports" data-aeo-interactive="true"><h2>Other reports from this organization</h2>
<ul class="other-reports">${otherReports
        .slice(0, 10)
        .map((o) => {
          const n = fmtNumber(o.records_affected);
          return `<li><a href="/breach/${escapeHtml(o.slug)}/">${escapeHtml(fmtDate(o.notification_date))}</a>${n ? `, ${n} people` : ''}</li>`;
        })
        .join('')}</ul>
<p class="retrieved">Matched by organization name. Each is a separate filing.</p></section>`
    : '';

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
  const sectorLabel = breach.sector ? SECTOR_LABEL[breach.sector] || breach.sector : '';
  const nav = [
    '<a href="/">Look up another company</a>',
    year ? `<a href="/breaches/${escapeHtml(year)}/">Breaches reported in ${escapeHtml(year)}</a>` : '',
    breach.sector ? `<a href="/sector/${escapeHtml(breach.sector)}/">All ${escapeHtml(sectorLabel.toLowerCase())} breaches</a>` : '',
  ].filter(Boolean).map((a) => `<li>${a}</li>`).join('');

  const updatedIso = /^\d{4}-\d{2}-\d{2}/.test(String(breach.updated_at || ''))
    ? String(breach.updated_at).slice(0, 10)
    : DEFAULT_UPDATED;

  const reputationBlock = (() => {
    if (!domainReputation || !breach.entity_name) return '';
    const dm = (domainReputation.entities || {})[breach.entity_name.trim().toLowerCase()];
    const entry = dm ? (domainReputation.domains || {})[dm] : null;
    if (!entry) return '';
    const flagged = entry.malicious + entry.suspicious;
    const verdict = flagged > 0
      ? `<strong class="vt-flagged">${flagged} of ${flagged + entry.harmless + entry.undetected} engines currently flag this domain</strong>`
      : `No engine in VirusTotal's aggregate currently flags this domain (${entry.harmless} harmless, ${entry.undetected} undetected)`;
    return `<section id="entity-domain-reputation" data-aeo-interactive="true">
<h2>Entity domain reputation</h2>
<p>${verdict}. Verdict as of ${escapeHtml(fmtDate(entry.fetchedAt) || entry.fetchedAt)} &middot; <a href="https://www.virustotal.com/gui/domain/${dm}">VirusTotal report</a>.</p>
<p class="retrieved">Lookalike claim and phishing sites can appear after a disclosure. This is an automated verdict on the organization's own domain, not a finding about the breach.</p>
</section>`;
  })();

  const content = `
<article id="breach-${escapeHtml(breach.slug)}">
<header class="aeo-header">
<nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">Record</a> &rsaquo; ${
    breach.sector ? `<a href="/sector/${escapeHtml(breach.sector)}/">${escapeHtml(sectorLabel)}</a> &rsaquo; ` : ''
  }${escapeHtml(breach.entity_name)}</nav>
<h1>${escapeHtml(breachTitle(breach))}</h1>
<p class="aeo-bluf lede">${escapeHtml(summarySentence)}</p>
<p class="aeo-updated">Last updated: ${escapeHtml(updatedIso)}. Compiled from the government filing cited below.</p>
${regimeNote}
<aside class="aeo-key-facts" aria-label="Key facts">
<h2>Key facts</h2>
<table class="fact-table"><caption class="sr-only">Facts stated in the government record for this breach</caption>
<tbody>${factRows
    .map(([label, value]) => `<tr><th scope="row">${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`)
    .join('')}</tbody></table>
${missingLine}
</aside>
</header>

<section id="what-to-do" class="action-panel" data-aeo-interactive="true">
<h2>Received a letter about this breach?</h2>
<p>This report does not say whether any particular person was affected; a letter from the organization does. Federal agencies publish free steps for people who received one.</p>
<p><a class="button" href="/guides/after-a-data-breach/">What to do after a breach letter</a></p>
</section>

${sameDayBlock}
${governmentSummary}

<section id="what-was-exposed" data-aeo-interactive="true">
<h2>What was exposed</h2>
${exposedBlock}
</section>

${helpBlock}
<section id="severity-score" data-aeo-interactive="true">
${reviewedNotice && !exposed.length
  ? '<h2>Size and severity</h2><p>Not scored. This record rests on a public sample notice, which does not establish which data fields were exposed for each person notified.</p>'
  : severityBlock(breach, dataClassMap)}
</section>
${statesBlock}
${litigationBlock}
${reputationBlock}
<section id="sources" data-aeo-interactive="true">
<div class="citations">
<h2>Sources</h2>
<p>Every fact on this page comes from the government records below.</p>
<ol>${sourceItems}</ol>
</div>
</section>
${otherBlock}
<nav aria-label="Related"><ul class="related-links">${nav}</ul></nav>
<p class="corrections-link">Found an error in this record? See the <a href="/corrections/">corrections policy</a>.</p>
</article>`;

  // Mirrors the visible breadcrumb above. Nothing is asserted here that the
  // page does not show.
  const structuredData = [
    breadcrumbList(site.origin, [
      { name: 'Record', path: '/' },
      ...(breach.sector ? [{ name: sectorLabel, path: `/sector/${breach.sector}/` }] : []),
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
