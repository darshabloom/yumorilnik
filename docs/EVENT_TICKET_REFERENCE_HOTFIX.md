# Event ticket reference hotfix — release hold

Scope: deployed Matryoshka and Yumorilnik production revisions; no chef redesign or customer records changed. Accept only issued reference shapes YMR-..., NY27-AA00 and Y-00000. All event, authenticated server-to-server, confirmed booking, live paid or unrevoked complimentary, matching adult email, consumed-ticket and payment safeguards remain.

Compact references are guessable. Yumorilnik uses independent, HMAC-keyed email and reference buckets in a private, RLS-enabled database schema (12 and 25 attempts per 15 minutes, respectively). The RPC is service_role-only; a rate-limit or RPC failure returns 429 or 503 without reporting an invalid booking. Matryoshka forwards 429 separately, so it never revokes eligibility on throttling. Counters are cleaned after 24 hours on subsequent traffic.

Release order (explicit owner approval required):
1. Verify isolated tests and exact-head preview/build evidence. Never exercise preview with production data, credentials, or charges.
2. Enable an IP rate limit on Matryoshka POST /api/tickets/verify-yumorilnik and POST /api/checkout/start (combined rule, suggested 10 requests per 60 seconds per IP, deny). Verify active firewall config; preserve other settings. Threshold is a proposed operational choice for the small event, monitor for shared-IP false positives.
3. Apply the additive Yumorilnik migration and verify only service_role can execute the RPC, private schema inaccessible to anon/authenticated, no existing business records touched. Migration contains no booking updates.
4. Deploy Yumorilnik first and Matryoshka second from reviewed exact heads. Check both domains and no live charge or order before approval. Use an explicitly authorised read-only availability check after release, then customer can retry. No synthetic payment against production.
5. On symptoms, roll back Matryoshka then Yumorilnik to previous exact deployments; retain additive rate-limit schema until reviewed. Review/delete expired limiter data after the event. Keep rate limit if it does not impede recovery.

Because email plus a short reference is lower entropy than long references, the IP gate and persistent limits are mandatory. A future one-time email proof would provide stronger protection. Do not weaken matching, payment or entitlement checks.
