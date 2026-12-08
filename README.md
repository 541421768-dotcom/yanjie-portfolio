# Yanjie portfolio

The existing portfolio and Chinese-language editor run on Netlify Server. HTML templates live in `netlify/server/templates`, with the original gallery, styles, project viewer and portrait animation in `public`. The build bundles the Netlify Identity browser client; Netlify serves the remaining frontend assets directly.

## Content and storage

The initial database migrations create `portfolio`, `site_intro` and `site_footer` and seed them with the public snapshot captured on December 8, 2026. The import included all 21 publicly listed projects (137 detail-image references), the rendered introduction and footer copy, and the original portrait. It retained the 11 live featured selections and added PureCraft from the repository’s existing curation list to reach 12. No draft records, private settings, account data or historical revisions were accessible from the public origin. The pre-migration D1 schema is retained for reference in `drizzle/`; it is not part of the Netlify Database schema.

All 158 unique published images were copied byte-for-byte into the site-wide `portfolio-images` Blob store and verified by SHA-256. The one referenced SVG is also present as the identical repository asset. `/media/` serves the stored originals without contacting the old site. Keep that store when redeploying this project. Moving to a different Netlify project requires copying the store there before deploying the migrations.

Owner uploads use the `portfolio-uploads` Blob store. JPEG, PNG, WebP and GIF uploads support 30 MB per file and 30 ordered detail images per project. Images are public on the new site only if referenced by published content; unpublished uploads are available to the owner. Deleting a reference does not delete the underlying Blob. Portfolio, intro and footer each have an independent, atomic revision check; stale saves are rejected and never overwrite newer edits. Netlify Database isolates preview data from production data.

## Owner access

`/admin` uses Netlify Identity. Only the email-confirmed account `yanyongjie1991@gmail.com` with the server-managed `portfolio-owner` role can open the editor, access draft content, save changes or upload images. Site-provided user headers, browser-provided metadata and an unverified email alone cannot grant access. Mutations also require a same-origin request. Invite-only registration is recommended. Open Manage and search for 'Identity'.

## Verification

Use Node.js 24 and `npm ci`. Run `npm test` for the migrated data, owner access, concurrent revision checks, persistence across database restart, media access, curation and portrait motion. The local Netlify CLI can emulate Server, Database and Blobs. It uses local storage, not the hosted image store, and does not emulate live Identity sign-in.
