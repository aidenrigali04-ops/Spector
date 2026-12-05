# CourtListener fixtures

Recorded from https://www.courtlistener.com/api/rest/v4 on 2026-12-04 with `scripts/record-courtlistener.ts`
(authorised with an API token that is never written to disk; only response bodies are kept). Every file is the
API's own JSON unless noted.

- `lookup-brief.txt`: the request text. Brown (347 U.S. 483), a made-up `925 F.3d 1339`, and `12 Zzyx. 345`.
- `lookup-brief.json`: the citation-lookup answer. Brown is status 200 with one cluster; the made-up cite is
  404. `12 Zzyx. 345` is **absent**: free text with a reporter CourtListener cannot read gets no entry at all.
- `lookup-unknown-reporter.json`: the same lookup through the structured `volume`/`reporter`/`page` form,
  which is the only way to get status 400 ("Unable to find reporter with abbreviation of 'Zzyx.'").
- `search-brown.json`: `/search/?type=o` for the case name, SCOTUS, 1954. Two clusters: 348 U.S. 886 and Brown.
- `cluster-105221.json`, `docket-84657.json`: `?fields=` subsets of Brown's cluster and docket (the lookup
  answer names a docket, not a court; the docket names the court).
- `opinions-105221.json`: Brown's opinion text (`html_with_citations`, `html`), unmodified.
- `treatment-brown.json`: the treatment search for opinions citing Brown with negative-treatment language,
  trimmed to the first 5 of 20 results on the page (`next` set to null). The full query matches 1,126
  opinions; none is negative treatment of Brown, which is why `findNegativeTreatment` is documented as a lead.

- `lookup-throttled.json`: the body of a real HTTP 429 from the citation lookup (sent 40 citations three times
  inside a minute; the third was refused). The key is `wait_until` (an ISO-8601 time with a UTC offset), not the
  `wait_util` the docs print, and there is no Retry-After header. Recorded by hand, not by the script.
