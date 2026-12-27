# Historical planning qualification

These patches preserve two independent historical changes as archival material. They were never applied to the published application as part of this archive. The archive adds no application behavior and qualifies neither change for adoption. The public baseline is `1b147aa5d1901f878f5e5d92f014842ddb90301b`. Existing patch preimages matched that baseline, and the new provider files were absent there.

| Artifact | Historical scope | SHA-256 |
| --- | --- | --- |
| [Provider refusals](historical-planning-provider-refusals.patch) | Planning and posting-provider correction using typed refusals without substituting fake providers. Intended to leave full-profile behavior unchanged. | `e4497163384fc06c2d60cfc23aa627baceffa0d5c2728eb3cc6e2aa1e36a64eb` |
| [Profile surfaces](historical-planning-profile-surfaces.patch) | Two extracted profile-surface sections covering profile metadata. The client-placement sections are excluded. | `cb0bdc3dd1502803d3f389d79edf35269ee141219987a78d8c36e8ce6a8dccb1` |

A historical combined, isolated Vitest trial using the original patches and no database exited 0. All 7 test files passed with 52 tests, zero failures, and zero skips. The counts were 5 posting-provider, 11 profile-surfaces, 9 placement-store, 8 planning-placement database, 12 storage-roots, 3 route-middleware, and 4 profile tests.

That trial covered the combined historical inputs. The extracted two-section profile patch had no separate run. The trial provides no acceptance evidence for the current published application, authenticated flows, live database behavior, production, or deployment.
