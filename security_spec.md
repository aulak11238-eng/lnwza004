# Firestore Security Specification

## 1. Data Invariants
1. Every document under `/users/{userId}` and its subcollections (`blueprints`, `embedDrafts`, `savedOrders`, `favorites`) belongs strictly to `userId` and must enforce `ownerId == request.auth.uid` and verified email (`request.auth.token.email_verified == true`).
2. `UserProfile` contains PII (`email`), so reads and writes are strictly restricted to the owner (`userId == request.auth.uid`) or a verified Admin (`aulak11238@gmail.com` with `email_verified == true`, or an `admins/{uid}` document).
3. All document IDs (`userId`, `blueprintId`, `draftId`, `orderRef`, `favId`) must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
4. Immutable ownership (`ownerId`), item binding (`itemId`, `source` on `UserFavorite`), and creation timestamp (`createdAt`) cannot be changed after creation; `createdAt == request.time` on create and `updatedAt == request.time` on create/update.
5. `SavedOrderReceipt.status` transitions cannot skip out of terminal states (`delivered`, `cancelled`) unless performed by an admin.
6. Every string field validates `.size()`, every list validates `.size() <= MAX` and first-item type, and shadow fields are blocked via `keys().hasAll(...) && keys().hasOnly(...)` on create and `affectedKeys().hasOnly(...)` on update.

7. `StoreReview` contains no PII (`authorName`, `productTitle`, `rating`, `comment`, `orderRef`, `ownerId`), enforces `rating >= 1 && rating <= 5`, immutable `orderRef`/`ownerId`, and owner-or-admin delete.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read/write to `/users/{uid}`.
2. Creating `/users/{otherUid}` with `ownerId: request.auth.uid` (path-vs-owner mismatch).
3. Creating `/users/{uid}` with `email_verified: false`.
4. Shadow field injection on create (`{ ..., isAdmin: true }`) into `UserProfile` or `UserFavorite`.
5. Spoofed timestamp (`createdAt` set to past time instead of `request.time`) on `StudioBlueprint` or `UserFavorite`.
6. Oversized `name` (> 80 chars) or oversized `cats` array (> 12 items) on `StudioBlueprint`, or oversized `image` (> 500 chars) on `UserFavorite`.
7. Invalid hex `themeColor` (`"not-a-color"`) on `StudioBlueprint`, or invalid `source` (`"external"`) on `UserFavorite`.
8. Non-owner reading or listing `/users/{otherUid}/savedOrders` or `/users/{otherUid}/favorites`.
9. Updating `ownerId` or `createdAt` on an existing `EmbedDraft` or `itemId` on `UserFavorite`.
10. Updating `SavedOrderReceipt` once `status == 'delivered'` as a non-admin user.
11. Injecting an extra field on `SavedOrderReceipt`, `UserFavorite`, or `StoreReview` update (`affectedKeys` violation).
12. Overly long document ID (`blueprintId` / `favId` / `reviewId` > 128 chars or containing invalid characters) or out-of-range review `rating` (0 or 6).
