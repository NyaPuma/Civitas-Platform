# Open data realtime event catalogue and authorization

## Current slice

No new realtime event or socket topic is implemented. Dataset publication, update and withdrawal are immediately available through the authorized HTTP APIs and the public catalogue; staff boards refresh after a successful mutation and public readers may reload or rely on bounded cache expiry. This avoids presenting an ephemeral socket hint as the source of truth.

`geospatial.open-data.*` is a reserved namespace for a later phase, not an implemented event contract. If introduced later, each event must use the existing versioned envelope with mandatory `tenantId`, aggregate ID/version and minimal metadata. A staff topic would require `layers:read`; public clients must never receive draft, allowlist-configuration, staff-note or internal-identifier data.

## Authorization rules for any future topic

- Derive the room from the verified tenant and permission claims; never accept a room or tenant ID from the browser.
- Re-check membership, tenant status and permission on connection and subscription.
- Send only invalidation metadata. Clients fetch the authoritative dataset or feature through the authorized API.
- Do not put dataset metadata beyond a minimal identifier, actor IDs or tenant identifiers in browser-visible payloads or metrics labels.
- Reconnect must reconcile through the API because Redis/pub-sub delivery can be missed.

## Failure behaviour

There is no open-data realtime dependency in this slice. An HTTP failure returns an explicit unavailable state; it is not converted into an empty official catalogue. Dataset mutation invalidation is synchronous after commit, with versioned cache keys and TTL as the fallback. A later realtime outage must degrade only live invalidation, never durable catalogue data.
