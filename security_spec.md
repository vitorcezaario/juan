# Security Specification — `fr0ggyArt` Firestore Rules

## 1. Data Invariants

1. **Default Deny**: Any unmatched collection or document is denied for both read and write.
2. **Public vs. Draft Isolation**: Unauthenticated and non-admin visitors may ONLY `get` or `list` documents in `artworks`, `photos`, and `recommendations` where `resource.data.published == true`. Unpublished drafts are visible exclusively to the verified admin.
3. **Single-Owner Admin Write Boundary**: Only a verified Google admin (`request.auth.token.email == 'kikocezario@gmail.com' && request.auth.token.email_verified == true`, or an explicit `users/{uid}` admin document with `email_verified == true`) may `create`, `update`, or `delete` documents in `artworks`, `photos`, and `recommendations`.
4. **PII Isolation (`users`)**: User profiles containing `email` are never readable or listable by non-owner/non-admin callers. Non-admin users cannot self-assign `role: "admin"` on create or escalate `role` on update.
5. **Identity & Temporal Integrity**: Every created document must bind `ownerId == request.auth.uid` (or `uid == userId`), `createdAt == request.time`, and `updatedAt == request.time`. On update, `ownerId` and `createdAt` are immutable, and `updatedAt == request.time`.
6. **Strict Schema & Bounds**: Every string enforces `.size()` limits, URLs enforce `^(https://|/).+` (no `javascript:` or `data:` injection), document IDs match `^[a-zA-Z0-9_\-]+$` (max 128 chars), and unknown shadow fields are rejected via `hasAll` + `hasOnly` on create and `affectedKeys().hasOnly(...)` on update.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)

1. **Unauthenticated Artwork Create**: Anonymous caller tries `create` on `/artworks/art1` with valid Artwork fields.
2. **Non-Admin Authenticated Photo Create**: Signed-in non-admin user (`visitor@example.com`) tries `create` on `/photos/photo1`.
3. **Email Spoofing Attack (Unverified Admin Email)**: Caller with `email: 'kikocezario@gmail.com'` and `email_verified: false` tries `create` on `/artworks/spoof1`.
4. **Shadow Field Injection on Create**: Admin creates `/artworks/shadow1` with an extra undeclared field `isFeaturedSuperAdmin: true`.
5. **Shadow Update / Immutable Field Tampering**: Admin updates `/artworks/art1` trying to alter `createdAt` or `ownerId`.
6. **Value Poisoning on Update**: Admin updates whitelisted `title` with a 500-character string (exceeds `maxLength: 120`) or a boolean value.
7. **XSS URL Injection**: Admin creates `/photos/xss1` with `imageUrl: "javascript:alert(1)"` or `data:text/html,...`.
8. **ID Poisoning**: Admin creates `/artworks/../../../etc/passwd` or a 200-character document ID.
9. **Client Timestamp Forgery**: Admin creates `/recommendations/rec1` with a client-forged `createdAt` instead of `request.time`.
10. **Unpublished Draft Scraping (Query Trust Test)**: Anonymous visitor queries `list` on `/artworks` without `where('published', '==', true)` (trying to read draft documents where `published == false`).
11. **PII Blanket Read**: Signed-in user `uid-A` tries `get` on `/users/uid-B` or `list` on `/users`.
12. **Privilege Escalation**: Signed-in non-admin user tries to create `/users/{uid}` with `role: "admin"` or update their own `role` from `"viewer"` to `"admin"`.
