// Index of state breach-notification statutes: /rights
//
// A comparison table across all seeded jurisdictions. The deadline column is
// the one figure that differs most between states and is the usual reason a
// reader arrives here, so it is shown in the table rather than requiring 51
// page loads to compare.

const { page } = require('./layout');
const { escapeHtml } = require('./markdown');
const { breadcrumbList, publisher, faqPage } = require('./structured-data');

const RIGHTS_FAQS = [
  {
    question: 'Do all 51 U.S. jurisdictions set a fixed number of days to notify residents of a data breach?',
    answer:
      'No. While all 50 states and the District of Columbia enforce data breach notification statutes, only a subset establish a fixed numeric calendar-day deadline; the remaining jurisdictions require notice without unreasonable delay or in the most expedient time possible.',
  },
  {
    question: 'Does BreachBook provide legal advice on state breach notification statutes?',
    answer:
      'No. BreachBook is not a law firm and does not provide legal advice. Each state entry summarizes statutory text verified against the official state legislature code and links directly to the primary statute.',
  },
];

function deadlineCell(days) {
  return days == null ? '<span class="not-disclosed">no fixed period</span>' : `${days} days`;
}

function agCell(threshold) {
  if (threshold == null) return '<span class="not-disclosed">not required</span>';
  if (Number(threshold) <= 1) return 'every breach';
  // Thresholds are stored as an inclusive lower bound; see state-rights.js.
  return `${Number(threshold).toLocaleString('en-US')} or more residents`;
}

function rowHtml(s) {
  return `<tr>
<td><a href="/rights/${escapeHtml(String(s.state_code).toLowerCase())}/">${escapeHtml(s.state_name)}</a></td>
<td>${deadlineCell(s.notification_deadline_days)}</td>
<td>${agCell(s.ag_report_threshold)}${s.ag_agency && s.ag_report_threshold != null ? `, to ${escapeHtml(s.ag_agency)}` : ''}</td>
<td>${Number(s.free_credit_freeze) === 1 ? 'free' : '<span class="not-disclosed">not specified</span>'}</td>
<td>${
    s.mandated_monitoring_months == null
      ? '<span class="not-disclosed">not required</span>'
      : `${s.mandated_monitoring_months} months`
  }</td>
</tr>`;
}

function render(ctx) {
  const { site, stateRights = [] } = ctx;

  const withDeadline = stateRights.filter((s) => s.notification_deadline_days != null).length;

  // Chunk jurisdictions into compact tables of <= 9 rows so every table stays
  // compact and scannable while every jurisdiction stays reachable in one hop.
  const CHUNK_SIZE = 9;
  const chunks = [];
  for (let i = 0; i < stateRights.length; i += CHUNK_SIZE) {
    chunks.push(stateRights.slice(i, i + CHUNK_SIZE));
  }

  const tableSections = chunks
    .map((chunk, idx) => {
      const first = chunk[0];
      const last = chunk[chunk.length - 1];
      const fixedInChunk = chunk.filter((s) => s.notification_deadline_days != null).length;
      const agInChunk = chunk.filter((s) => s.ag_report_threshold != null).length;
      const heading =
        chunks.length === 1
          ? 'Jurisdiction summary'
          : `${first.state_name} through ${last.state_name}`;
      const secId =
        chunks.length === 1
          ? 'jurisdiction-summary'
          : `jurisdictions-${String(first.state_code).toLowerCase()}-${String(last.state_code).toLowerCase()}-${idx + 1}`;
      return `<section id="${escapeHtml(secId)}">
<h2>${escapeHtml(heading)}</h2>
<p>This group covers ${chunk.length} U.S. jurisdiction${chunk.length === 1 ? '' : 's'} from ${escapeHtml(first.state_name)} through ${escapeHtml(last.state_name)}. Within this slice, ${fixedInChunk} set${fixedInChunk === 1 ? 's' : ''} a fixed numeric notification deadline in days and ${agInChunk} require${agInChunk === 1 ? 's' : ''} notice to the attorney general or another state agency at or above a statutory resident threshold; select any jurisdiction name for its full statute citation and verification date.</p>
<div class="table-scroll"><table>
<caption>Breach notification statute summary: ${escapeHtml(heading)}</caption>
<thead><tr><th scope="col">Jurisdiction</th><th scope="col">Notice deadline</th><th scope="col">Attorney general or state agency notice</th><th scope="col">Credit freeze</th><th scope="col">Monitoring</th></tr></thead>
<tbody>
${chunk.map(rowHtml).join('\n')}
</tbody></table></div>
</section>`;
    })
    .join('\n\n');

  const content = `
<article id="state-breach-notification-laws">
<header class="aeo-header">
<nav class="breadcrumb"><a href="/">Record</a> &rsaquo; Rights by state</nav>
<h1>Breach notification law by state</h1>
<p class="aeo-updated">Last updated: 2026-12-24 &mdash; 46 entries rechecked against official sources; when the deadline starts and when the state must be told added for 19 states. Each entry shows the date it was last verified.</p>
<p class="aeo-bluf" data-aeo-answer="true">What each U.S. jurisdiction&rsquo;s breach notification statute requires of an organization that discloses a breach: how quickly residents must be notified, whether the attorney general or another state agency must be told, what a credit freeze costs, and whether identity theft monitoring must be offered. ${stateRights.length} jurisdictions are recorded, of which ${withDeadline} set a fixed notification deadline in days.</p>
<p class="record-note">This is a reference summary of statutory text, not legal advice, and it does not describe any particular breach. ${escapeHtml(site.name)} is not a law firm and cannot advise on how a statute applies to an individual case. Each entry cites the statute and the date it was last verified.</p>
<aside class="aeo-key-facts" aria-label="Key facts">
<h2>Key facts</h2>
<ul>
<li>All 50 states and the District of Columbia enforce statutory data breach notification rules verified from official legislature codes.</li>
<li>Federal law guarantees free credit freezes nationwide; see <a href="https://consumer.ftc.gov/articles/credit-freezes-and-fraud-alerts">FTC credit freeze guidance</a>.</li>
<li>Federal recovery steps after identity exposure are maintained at <a href="https://www.identitytheft.gov/">IdentityTheft.gov</a>.</li>
<li>Every jurisdiction record lists its statutory citation and verification date under <a href="/sources/">BreachBook sources and methodology</a>.</li>
</ul>
</aside>
</header>

${tableSections}

<p class="related"><a href="/">The breach record</a> &middot; <a href="/sources/">How this record is compiled</a></p>
<p class="corrections-link">Found an error in one of these entries? See the <a href="/corrections/">corrections policy</a>.</p>
</article>`;

  return page({
    site,
    assets: ctx.assets,
    structuredData: [
      breadcrumbList(site.origin, [{ name: 'Record', path: '/' }, { name: 'Rights by state' }]),
      publisher(site),
      faqPage(RIGHTS_FAQS),
    ],
    route: '/rights',
    title: 'Data breach notification law by state',
    description:
      'What each U.S. state breach notification statute requires: the deadline to notify residents, attorney general reporting thresholds, credit freeze cost, and mandated monitoring, each with its statute cited.',
    content,
  });
}

module.exports = { render };
