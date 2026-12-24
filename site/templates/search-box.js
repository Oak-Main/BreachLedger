// The company lookup form. Used on the home page and /search/, the two routes
// allowed to load assets/search.js.
//
// The field has no name attribute on purpose: without a script the form can
// only open /search/, which lists every year, and whatever was typed never
// reaches an address, a server log or the analytics tag.

function searchBox() {
  return `<form id="breach-search" class="search-form" action="/search/" method="get" role="search" autocomplete="off" toolname="look_up_data_breach" tooldescription="Find government data breach reports on BreachBook by organization name. Returns matching reports with date, number of people affected and record link. Accepts an organization name only, never a person's name or email address.">
<label for="breach-search-name">Company or organization name</label>
<div class="search-row">
<input id="breach-search-name" type="search" autocapitalize="words" spellcheck="false" placeholder="Change Healthcare" aria-describedby="breach-search-status" toolparamdescription="Organization name, or one distinctive word from it">
<button type="submit" class="button">Search</button>
</div>
</form>
<p id="breach-search-status" class="search-status" role="status"></p>
<ul id="breach-search-results" class="search-results" aria-label="Matching breach reports"></ul>`;
}

module.exports = { searchBox };
