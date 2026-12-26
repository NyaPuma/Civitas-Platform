# Editorial realtime event catalogue and authorization

## Current slice

No new realtime event or socket topic is implemented. Editorial changes are immediately available through the authorized HTTP APIs; staff boards refresh after a successful mutation and public readers may reload. This avoids presenting an ephemeral socket hint as the source of truth.

`content.editorial-article.*` is a reserved namespace for a later phase, not an implemented event contract. If introduced later, each event must use the existing versioned envelope with mandatory `tenantId`, aggregate ID/version and minimal metadata. A staff topic would require `content:read`; public clients must never receive draft, review, author or internal-note data.

## Authorization rules for any future topic

- Derive the room from the verified tenant and permission claims; never accept a room or tenant ID from the browser.
- Re-check membership, tenant status and permission on connection and subscription.
- Send only invalidation metadata. Clients fetch the authoritative article through the authorized API.
- Do not put article body, review notes, actor IDs or tenant identifiers in browser-visible payloads or metrics labels.
- Reconnect must reconcile through the API because Redis/pub-sub delivery can be missed.

## Failure behaviour

There is no editorial realtime dependency in this slice. An HTTP failure returns an explicit unavailable state; it is not converted into an empty editorial list. A later realtime outage must degrade only live invalidation, never durable editorial data.
