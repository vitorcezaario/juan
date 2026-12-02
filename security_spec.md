# Security Specification — fr0ggyArt

## 1. Data Invariants
1. **Default Deny**: Any path not explicitly matched under `/artworks`, `/photos`, `/recommendations`, `/media`, or `/users` is denied for all reads and writes.
2. **Public vs Admin Read Isolation**:
   - `/artworks`, `/photos`, `/recommendations`: public `get` and `list` only when `resource.data.published == true`; bootstrapped admin (`email_verified == true`) can list drafts, and full `isAdmin()` can read drafts via `get`.
   - `/media`: public `get` only when `published == true` with valid ID; `list` strictly restricted to bootstrapped admin.
   - `/users/{userId}`: PII (`email`, `displayName`) readable only by `isOwner(userId)` or `isAdmin()`; `list` strictly restricted to bootstrapped admin.
3. **Admin-Only Content Mutations**: Creating, updating, or deleting `/artworks`, `/photos`, `/recommendations`, or `/media` requires `email_verified == true` and `isAdmin()`.
4. **Immutable Ownership & Timestamps**: `ownerId` and `createdAt` cannot be altered on update; `createdAt` and `updatedAt` must strictly equal `request.time` on create, and `updatedAt == request.time` on update.
5. **Bounded Arrays & Schema Sync**: In `/recommendations`, `bandLinks` (max 8), `bandPhotos` (max 20, unified for band photos and show posters), and `discography` (max 16) enforce size caps and element shape checks.
6. **No Shadow Fields / Value Poisoning**: Every create enforces `hasAll` + `hasOnly`; every update starts with `isValid[Entity](incoming())` and uses action-based `affectedKeys().hasOnly(...)`.

## 2. Dirty Dozen Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated create on `/recommendations/lp_evil`
2. Unverified admin email (`email_verified: false`) writing to `/artworks/art_1`
3. Shadow field injection (`{ ..., isVerified: true }`) on `/recommendations/lp_1`
4. Oversized `bandPhotos` array (> 20 items) on `/recommendations/lp_1`
5. Invalid protocol URL (`javascript:alert(1)`) in `spotifyUrl`, `bandLinks`, or `discography`
6. Forged `ownerId` not equal to `request.auth.uid` on create
7. Mutating immutable `createdAt` or `ownerId` on update
8. Client-spoofed `updatedAt` timestamp != `request.time`
9. Oversized document ID (> 128 chars or invalid chars) on `/recommendations/{id}`
10. Non-owner reading another user's `/users/{otherUid}` document
11. User self-escalating `role: "admin"` on `/users/{uid}`
12. Accessing removed collections `/venues/{id}` or `/shows/{id}` (caught by global default deny)
