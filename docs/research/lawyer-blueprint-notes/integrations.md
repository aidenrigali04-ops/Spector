# Connector-first integration feasibility: PI case management and document storage (as of December 2026)

Scope: small US plaintiff personal-injury (PI) firms. The goal is to check whether an AI product can read case data and documents from the firm's existing systems by default, then write approved findings back. Research date: 2026-12-13. Many vendor developer portals are gated, and several search results came from integrators who sell competing "unofficial API" services (Supergood, Carly, Quilia). Those are flagged where used.

## Q1. Which systems do small PI firms actually use? (market share and popularity)

### Takeaway
No credible, vendor-neutral market-share survey for PI case management turned up. The evidence points to Filevine as the PI and mass-tort leader, Clio as the leader in general small-firm practice management (it added a PI add-on in Oct 2023), then CASEpeer, SmartAdvocate, Litify, MyCase, Smokeball and Needles/Neos. Usage figures for document storage among PI firms were not found at all.

### Cited Findings
- A Quilia reader poll put Filevine at 41%, Clio at 11% and CASEpeer at 4%. The source itself warns that it is a small sample and "a snapshot of our readers, not market share." Quilia is a CASEpeer integration partner. — [Quilia](https://www.quilia.com/articles/which-personal-injury-case-management-software-is-the-most-popular/)
- 6sense technographics: Clio makes up 49.71% of tools seen alongside CASEpeer, Filevine 6.73% and SmartAdvocate 1.43%, and CASEpeer holds about 1.06% of the "legal case management" category. These numbers measure competitor overlap from web signals, not PI market share. — [6sense](https://6sense.com/tech/legal-case-management/casepeer-market-share)
- One buyer's guide states outright that no reliable market-share data exists for legal case management software. Secondary sources say Filevine "owns" PI and mass tort, and that Clio entered PI in Oct 2023 with a Personal Injury Add-On. — [Mass Tort Marketing Agency](https://www.masstortmarketingagency.com/blogs/legal-case-management-software); [WebTonic](https://www.webtonic.io/blog/10-best-personal-injury-law-firm-software-case-management-tools-compared)
- Secondary sites credit the 2025 ABA Legal Technology Survey with a Clio share of about 25% of cloud practice management, while another cites 34% of surveyed firms for the same survey. I could not verify either against the ABA report, which is paywalled. — [Mass Tort Marketing Agency](https://www.masstortmarketingagency.com/blogs/legal-case-management-software); [inoriseo](https://inoriseo.com/law-firm-software/)
- A "Legal Stack" survey of 500 solo and small-firm practitioners (2026) puts Clio at 38% share among small firms. The methodology is unverified. — [The Legal Stack](https://www.thelegalstack.org/research/the-solo-and-small-firm-tech-stack-report-what-500)
- Clio's practice-management product serves "over 200,000 legal professionals worldwide" (Clio press, 2025). — [Clio press](https://www.clio.com/en-gb/about/press/clio-signs-definitive-agreement-to-acquire-vlex/)
- TrialWorks has been folded into Assembly Software's Neos, which "combines ... Needles and TrialWorks." — [Supergood blog via search](https://docs.supergood.ai/integrations-are-the-real-differentiator-in-legal-practice-management-software); [Assembly partners page](https://assemblysoftware.com/integration-partners)
- Document storage: the PI-focused AI vendor Supio lists Dropbox, OneDrive, SharePoint, Box, ShareFile, Google Drive and Egnyte as the document systems it syncs. That is indirect evidence of what PI firms use. NetDocuments and iManage are named as the leading legal DMSs, but they are aimed at larger firms. — [Supio integrations](https://www.supio.com/integrations)

### Inferences
- A pilot aimed at small PI firms most likely meets, in rough order, Filevine, Clio (with the PI add-on), CASEpeer, SmartAdvocate, Litify (firms of mid size and up), MyCase, Smokeball and Needles/Neos. CASEpeer and MyCase both belong to the same parent, AffiniPay, which now brands itself "8am": MyCase's MCP server is branded "8am MyCase" ([MyCase MCP](https://mcp.mycase.com/docs)) and Quilia calls it "8am CasePeer" ([Quilia](https://www.quilia.com/integrations/casepeer/)). Integration terms may therefore converge across the two.
- Small PI firms that store files outside their case management system most likely use Dropbox, Google Drive or OneDrive/SharePoint, not NetDocuments or iManage. The evidence for this is weak, and it is inferred from AI vendors' integration lists.

### Gaps
- I could not access the ABA TechReport or the full 2025 Legal Technology Survey, which are paywalled, or any 2026 Clio Legal Trends data broken out by practice area. No PI-specific share numbers for SmartAdvocate, Litify, Smokeball, PracticePanther, Lawmatics or Neos.
- No survey data on document storage usage (Dropbox, Google Drive, OneDrive, Box, NetDocuments, iManage) among PI firms.
- Reddit r/Lawyertalk threads were not reviewed because of the tool-call budget.

## Q2. API feasibility per system (auth, scopes, documents, custom fields, tasks/notes/calendar, webhooks, rate limits, partner requirements, AI restrictions)

### Takeaway
Clio and Smokeball have public, self-serve OAuth2 developer platforms, and Filevine has a real API with webhooks, but every other major PI system gates access. CASEpeer and MyCase require the top "Advanced" tier and manually issued credentials. SmartAdvocate runs a paid partner program. Needles/Neos is described as gated, with slow approvals. Litify inherits Salesforce's APIs. None of the sources showed scopes narrower than "resource type × read or write." Matter-level scoping comes from the authorizing user's own permissions, not from OAuth scopes. That means "read-only by default" has to be enforced by Spector, except on platforms that offer read-only scopes (Clio does, per resource).

### Cited Findings

**Clio (Manage and Platform)**
- Public developer docs. As of January 2026 there are two developer experiences: Clio Manage API (developers.clio.com) and Clio Platform (developers.api.clio.com), with different rate limiting and versioning. — [Clio handbook](https://docs.developers.clio.com/handbook/getting-started/clio-manage-and-clio-platform/)
- OAuth 2.0 Authorization Code grant. Scopes are declared on the app and requested at authorization, and changing them forces users to reauthorize. — [Clio Platform authorization](https://docs.developers.clio.com/api-docs/clio-platform/authorization/); [Clio OAuth apps](https://docs.developers.clio.com/api-docs/clio-platform/)
- Scopes ("permissions") are per resource and either read-only or read/write, where write includes create, update and delete. Some endpoints need several permissions; Matter Clients, for example, need Matters plus Contacts. Records the user cannot see come back with `redacted: true`. Access is further limited by the user's Clio role. The scopes themselves are not per matter. — [Clio Manage permissions](https://docs.developers.clio.com/api-docs/clio-manage/permissions/)
- Webhooks need the scope for the subscribed model plus a webhooks scope. The FAQ covers endpoint confirmation, expiry and renewal, and payload verification. — [Clio FAQ](https://docs.developers.clio.com/faq/)
- Clio Platform rate limit: "All applications are assigned a default rate limit of 3 requests per second." The limit applies per OAuth app across all users and separately in each region (US/CA/EU/AU), and "We do not support custom rate limit increases ... at this time." A third-party claim of 60/min and 1,000/hr conflicts with this, so Clio's figure should be preferred. — [Clio rate limits](https://docs.developers.clio.com/api-docs/clio-platform/rate-limits/); [rollout.com](https://rollout.com/integration-guides/clio/api-essentials)
- Distribution goes through the Clio App Directory. A Partner Handbook covers building and launching listings, but I did not retrieve its review criteria or fees. — [Clio docs](https://docs.developers.clio.com/api-docs/clio-manage/)
- Developer terms (UK version seen) restrict requesting more data than needed and creating derivative works of the API. None of the retrieved text explicitly prohibits AI training. AI-enabled services fall under separate "Product Specific Terms." Main ToS effective dates are July–Sept 2026. — [Clio Developer ToS (UK)](https://www.clio.com/uk/about/brand-assets/developer-terms-service/); [Clio ToS](https://www.clio.com/terms/)
- Documents, custom fields, tasks, calendar entries and notes appear in Clio's API (time entries nested under calendar entries, notes and tasks are mentioned on the permissions page). I did not fetch the document upload and download endpoint pages themselves. — [Clio Manage permissions](https://docs.developers.clio.com/api-docs/clio-manage/permissions/)

**Filevine**
- Developer site at developer.filevine.io. OAuth 2.0 / OpenID Connect, with the Authorization Code flow plus client secret recommended for server apps. Filevine must provision the OAuth client, which is requested through a partner representative. — [Filevine support: Headed 3rd Party App Integrations](https://support.filevine.com/hc/en-us/articles/49926044572059-Headed-3rd-Party-App-Integrations) (this returned 403 when fetched directly, so the content comes from a search summary); [Filevine API Credentials](https://support.filevine.com/hc/en-us/articles/13644331859611-API-Credentials)
- REST API v2 with US (api.filevine.io) and Canada gateways, and token endpoint identity.filevine.io/connect/token. — [Truto guide](https://truto.one/docs/integration-guides/filevine.md); [StackOne](https://docs.stackone.com/connectors/filevine/index)
- Webhooks cover project, document, note, deadline, task and payment events, and each subscription has its own signing key (/core/webhooks/subscriptions). A secondhand source says the webhook audience is `filevine-v2-webhooks`. — [apis.io Filevine Webhooks](https://apis.io/apis/filevine/filevine-webhooks-api/); [SAIF Forge guide](https://forge.saif.com/guides/development/webhooks/filevine/)
- Filevine's "Webhooks Subscription Advanced" tool (formerly API Credentials) is limited to users with that permission. — [Filevine support](https://support.filevine.com/hc/en-us/articles/13644331859611-API-Credentials)

**MyCase (8am)**
- The Open API is available only on the Advanced tier, reported as the highest tier at about $89/user/month (price secondhand). — [MyCase support: Open API](https://supportcenter.mycase.com/en/articles/9370198-open-api); [Truto](https://truto.one/docs/integration-guides/mycase.md)
- Credentials are issued manually by Support after the firm sends an OAuth 2.0 redirect URL, a choice of "read or write access to all resources," and an admin email. No finer-grained scopes are described. "MyCase does not directly provide technical support for API implementations." — [MyCase support: Open API](https://supportcenter.mycase.com/en/articles/9370198-open-api)
- Documented resources include Cases, Contacts, Companies, Documents and webhooks; webhooks are aimed at partners that need near real-time triggers. Public API launched Nov 2023. — [apis.io MyCase Documents API](https://apis.io/apis/mycase/mycase-documents-api/); [LawNext, Nov 2023](https://www.lawnext.com/2023/11/mycase-releases-public-api-for-easier-integration-with-third-party-software-adds-lawpay-reconciliation/)
- MyCase now runs its own MCP server, "8am MyCase MCP," which is user-scoped: each call authenticates as an individual user via OAuth and can see or change only what that user can. — [MyCase MCP docs](https://mcp.mycase.com/docs)

**CASEpeer (8am)**
- APIs are available only on CASEpeer Advanced. The Data Sync API is read-only and aimed at BI and reporting. The Partner API is read/write, but "current endpoints are limited," and new endpoints are requested by emailing engineering. — [CASEpeer support](https://supportcenter.casepeer.com/en/articles/9343509-casepeer-advanced-api-access-integrations)
- Credentials: the firm submits an app name, redirect URL and logo, and CASEpeer engineers issue a Client ID and Secret. "CasePeer does not provide direct support for API implementations." Document endpoints, webhooks and fees are not mentioned. — [CASEpeer support](https://supportcenter.casepeer.com/en/articles/9343509-casepeer-advanced-api-access-integrations)
- Supergood (which sells an unofficial API, so it has a conflict of interest) grades CASEpeer's API "D" and also notes a nightly one-way S3 export and a Zapier app. — [Supergood report card](https://supergood.ai/api-report-card/casepeer)

**SmartAdvocate**
- No public API documentation found. The partner program offers a $5,000 "Verified Integration Partner" package with sandbox, implementation support and QA. A no-cost option is open to vendors building only on the APIs, without sandbox or support, and there is a one-time $1,000 setup fee per firm. The KB page's date is unclear, and it notes that the KB has moved. — [SmartAdvocate KB](https://smartadvocate.atlassian.net/wiki/spaces/KB/pages/2632450071/SmartAdvocate+Integration+Partnership+Opportunities)
- An older KB documents a web service at api.smartadvocate.com/sasvc/SAWebService.svc, covering document retrieval, document types and medical record requests. A per-company client key is required. — [SmartAdvocate KB: Pull API](https://smartadvocate.atlassian.net/wiki/spaces/KB/pages/73203754/Pull+API+for+Medical+Record+Requests); [Predictive Dialer API](https://smartadvocate.atlassian.net/wiki/x/DQCeJw)
- Supergood grades it "F" ("requires partnership"). Unified.to has a beta connector. — [Supergood](https://supergood.ai/api-report-card/smartadvocate); [Unified.to](https://unified.to/integrations/smartadvocate)

**Litify (Salesforce)**
- Litify is built on Salesforce, so it inherits Salesforce's APIs (REST/Bulk/Streaming, OAuth connected apps). One source calls it among the more integration-friendly options for firms "willing to operate within the Salesforce ecosystem." — [Supergood blog](https://docs.supergood.ai/integrations-are-the-real-differentiator-in-legal-practice-management-software)
- Supio writes structured insights back into Litify, one of only two systems where it claims write-back. — [Supio integrations](https://www.supio.com/integrations)

**Smokeball**
- Public developer docs at docs.smokeball.com. OAuth 2.0, with apps holding a client ID and secret. Webhooks are available (POST /webhooks, event types such as contact.created). Regions are US/AU/UK, and a staging API exists. Developers apply to the Smokeball Partner Program, and firms request API access through their account manager. — [Smokeball platform docs](https://docs.smokeball.com/docs/platform-docs/va20w41tid7py-get-started-overview); [Smokeball webhooks](https://docs.smokeball.com/docs/api-docs/wivbkstcwngb5-webhooks)
- Webhook auth is unclear: one reference says OAuth client credentials, while the examples show an API-key header. — [apis.io Smokeball](https://apis.io/apis/smokeball/smokeball-webhooks-api/)

**Needles / Neos (Assembly Software)**
- Assembly says it supports third-party integration "through our open API and iPaaS technology layer." — [Assembly integration partners](https://assemblysoftware.com/integration-partners)
- Supergood (conflicted) says the API is gated, with no public docs and vendor approval required, and reports that a read-only access request went unanswered for weeks. Existing partners include Case Status, Birdeye, YoCierge and InfoTrack. — [Supergood Neos report card](https://supergood.ai/api-report-card/neos); [Case Status](https://www.casestatus.com/neos)

**PracticePanther, Lawmatics, TrialWorks**
- PracticePanther has a customer REST API plus Zapier, according to a secondary source. Nothing was found on Lawmatics' API, and TrialWorks is now part of Neos. — [Supergood blog](https://docs.supergood.ai/integrations-are-the-real-differentiator-in-legal-practice-management-software)

### Inferences
- **Tier 1 (self-serve, public docs):** Clio and Smokeball. **Tier 2 (real API but provisioned by the vendor or a partner):** Filevine and Litify/Salesforce. **Tier 3 (top-tier plan, manually issued credentials, limited endpoints, no vendor support):** MyCase and CASEpeer. **Tier 4 (paid partnership or gated):** SmartAdvocate and Needles/Neos.
- The pattern of "staged, approved write-back" fits all of them, because none offers matter-scoped OAuth scopes. Spector would have to hold write-capable tokens on some platforms (MyCase grants "read or write to all resources"; the CASEpeer Partner API is read/write) and enforce read-only-by-default and approval gates in its own layer. Only Clio clearly lets an app request read-only scopes per resource.
- Clio's 3 req/s per-app shared limit, with no increases available, will constrain bulk document ingestion across many firms. A multi-tenant design needs queuing and webhook-driven incremental sync.
- Write-back targets that look feasible: notes and tasks (Clio, Filevine, Smokeball, probably MyCase), document upload (Clio, Filevine, MyCase Documents API), and custom fields (Clio, Filevine, Litify). For CASEpeer and SmartAdvocate, write-back depends on which endpoints the vendor exposes or adds.

### Gaps
- I did not retrieve exact endpoint lists for document upload/download, custom fields, or calendar on Filevine, MyCase, Smokeball or Litify. Filevine's portal and support article returned 403, and MyCase's Stoplight docs were unreadable.
- Clio App Directory review criteria and fees, Filevine partner fees, and Smokeball partner terms were not found.
- I found no explicit "no AI vendors" clause in any vendor's API terms. That does not prove none exists, since the North American Clio developer terms and the Product Specific Terms were not read in full.
- Rate limits for Filevine, MyCase, CASEpeer, Smokeball and SmartAdvocate were not found.

## Q3. Do the vendors compete with their own AI, and could that affect API access?

### Takeaway
Yes. Every major vendor now ships its own AI, and two are moving straight into "AI that reads the matter and writes back," which is Spector's value proposition. I found no documented case of a vendor cutting off API access to AI vendors, but the gating, tier-locking and partner fees already create a lever.

### Cited Findings
- Clio agreed on 2025-06-30 to buy vLex (Vincent AI, Fastcase) for US$1B and closed the deal in Nov 2025 alongside a $500M Series G at a $5B valuation, describing it as the largest legal-tech M&A ever. — [LawNext, Jun 2025](https://www.lawnext.com/2025/06/in-a-mega-deal-clio-buys-vlex-for-1-billion-merging-ai-research-and-practice-management.html); [LawNext, Nov 2025](https://www.lawnext.com/2025/11/clio-completes-historic-1-billion-vlex-acquisition-announces-500-million-series-g-at-5-billion-valuation-plus-exclusive-interview-with-ceo-and-cfo.html); [ABA Journal](https://www.abajournal.com/news/article/clio-completes-1b-acquisition-of-vlex-and-announces-5b-company-valuation)
- Clio Duo drafts, summarizes and surfaces insights across matters. Filevine's LOIS (a launch reported for June 2026) is described as agentic AI that "reads matters and writes back to the system of record." Litify's Damages Assistant builds source-linked chronologies and reconciles medical bills into a ledger. MyCase ships "MyCase IQ," and Smokeball has growing AI drafting features. These come from vendor-adjacent comparison blogs, so dates and features should be verified. — [mylegalacademy](https://mylegalacademy.com/kb/case-management-software-comparison-2026); [ustechautomations](https://ustechautomations.com/resources/blog/filevine-alternatives-2026); [growlaw](https://growlaw.co/blog/best-personal-injury-law-software)
- MyCase (8am) runs its own MCP server, which gives general AI assistants user-scoped access to MyCase data. — [MyCase MCP](https://mcp.mycase.com/docs)
- Commentary: "Clio vLex Deal Widens Gap With Filevine" (Sacra). — [Sacra](https://sacra.com/chat/h/8ab784ea-2e03-4aa9-ab4a-e5b011b26440/)

### Inferences
- Filevine (LOIS writing back to the matter) and Litify (Damages Assistant) compete most directly with a PI-findings product. Partner provisioning through Filevine's rep is a point where access could slow down or carry commercial terms.
- MyCase's MCP server and Clio's open platform suggest some vendors are betting on being the "system of record" that AI tools connect to, which favors connector-first. Each vendor could still bundle its own AI and price the API tier against it (MyCase and CASEpeer already restrict APIs to Advanced).
- Smokeball's AI assistant "Archie" could not be confirmed in any source.

### Gaps
- No source showed a vendor restricting or revoking API access for competing AI vendors, or API terms that single out AI. No primary vendor press releases were retrieved for Filevine LOIS, MyCase IQ, Litify AI or Smokeball AI.

## Q4. Minimum integration surface for a credible pilot (what EvenUp, Supio and Eve integrate with)

### Takeaway
Supio's own page is the clearest benchmark. It reads from Litify, SmartAdvocate, MyCase, CASEpeer, Smokeball, Jove and Neostella, plus Dropbox, OneDrive, SharePoint, Box, ShareFile and Google Drive, and claims write-back only to Litify and SmartAdvocate. EvenUp and Eve lists exist only in conflicting third-party blogs. Filevine and Clio are notably not on Supio's list.

### Cited Findings
- Supio case management integrations: Litify, SmartAdvocate, MyCase, CASEpeer, Smokeball, Jove (formerly GrowPath), Neostella. Document integrations: Dropbox, OneDrive, SharePoint, Box, Progress ShareFile, Google Drive, plus Egnyte and Workato logos. It also connects Westlaw, Outlook, Zoom, RingCentral, Dialpad, QuickBooks, YoCierge and Attorney Share. Write-back: it "can push structured insights back to Litify and SmartAdvocate" only. — [Supio integrations](https://www.supio.com/integrations)
- EvenUp: comparison blogs disagree. Some list Litify, SmartAdvocate and CASEpeer, one lists Clio, SmartAdvocate and Litify, and another says EvenUp lists none of these. No confirmed Filevine or Neos integration. — [Beyond the Bar](https://readbeyondthebar.com/compare/evenup-alternatives); [LegalizeAI](https://legalizeai.com/blog/supio-vs-evenup)
- Eve: one comparison says it connects to about 40 systems, including Clio Grow, Litify, SmartAdvocate, MyCase, CASEpeer and Smokeball. A competitor (Carly) blog is the source, so reliability is low. — [Carly](https://www.usecarly.com/blog/eve-legal-alternatives/); [Beyond the Bar](https://readbeyondthebar.com/compare/eve-vs-supio)

### Inferences
- A credible pilot surface would be read access to one or two case management systems plus one or two file stores, with write-back limited to notes, tasks and document upload on the platform where the pilot firm lives. Litify and SmartAdvocate are proven write-back targets for PI AI vendors (Supio). Clio and Smokeball are the lowest-friction to build. Filevine has the biggest PI footprint but needs partner provisioning and competes directly through LOIS.
- On file storage, Dropbox, Google Drive and OneDrive/SharePoint cover most small-firm cases. Box and ShareFile are secondary, and NetDocuments and iManage are unlikely to be needed for small PI firms.
- Because Supio's write-back is limited to two systems, even well-funded competitors mostly do read plus export. Staged write-back to the major systems would be a differentiator, not table stakes.

### Gaps
- I could not confirm EvenUp's or Eve's integration lists from their own sites, which were not fetched. It is unclear whether any competitor integrates with Filevine or Clio through an official API.
