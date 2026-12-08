---
name: "Reply to Google Reviews and Add Photos to a Google Business Profile"
description: Read a Wix site's Google reviews and rating, write replies for the owner to approve, post, change or remove a reply, and add the owner's own photos to the Google Business Profile without duplicates. Checks the site's Google connection first, asks before anything shows on Google, and paces writes to Google's per-profile limit. Use for "reply to my Google reviews" or "add photos to my Google profile" on any Wix business. When a bookings business says clients book it from Google, use the Google Bookings Plan instead, which runs these steps with its own reply rules.
---

# Reply to Google Reviews and Add Photos to a Google Business Profile

Use the public **Google Business Profile Locations API** to work with the reviews and photos of the authenticated Wix site's Business Profile. The REST requests contain no site ID: the site comes from the caller's authorization context. Use the site the environment already supplies; if none is selected, list the user's sites once and auto-select the only one, or ask the owner to choose by site name. Never invent a site ID.

**A bookings business that clients book from Google** (the owner says so, or asks how to get more bookings from Google): load [Google Bookings Plan](../bookings/google-bookings-plan.md) and run its matching step, which uses this recipe for the calls and adds its own reply rules.

Reviews and photos live at Google, not in Wix. Every call here reads or writes the live profile, and every write shows publicly on Google.

## Direct calls

These request shapes are complete. Use them as written; do not search the docs or read a method's schema before calling them. Each method links its reference page, the source to cite.

| Method | Call |
|---|---|
| [Get Connection](https://dev.wix.com/docs/api-reference/business-management/google-business-profile/connection-v1/get-connection) | `GET https://www.wixapis.com/gbp/v1/connection`, no body |
| [Get Connect URL](https://dev.wix.com/docs/api-reference/business-management/google-business-profile/connection-v1/get-connect-url) | `GET https://www.wixapis.com/gbp/v1/connect-url`, no body; returns `connectUrl` for the owner to open. Call it once, only when the connection isn't `VALID` |
| [Query Google Locations](https://dev.wix.com/docs/api-reference/business-management/google-business-profile/gbplocation-v1/query-google-locations) | `POST https://www.wixapis.com/gbp/v1/locations/query-with-google` with `{"query": {"cursorPaging": {"limit": 20}}}` |
| [List Reviews](https://dev.wix.com/docs/api-reference/business-management/google-business-profile/gbplocation-v1/list-reviews) | `GET https://www.wixapis.com/gbp/v1/locations/<location.id>/reviews?orderBy=NEWEST&paging.limit=50` |
| [Put Review Reply](https://dev.wix.com/docs/api-reference/business-management/google-business-profile/gbplocation-v1/put-review-reply) | `PUT https://www.wixapis.com/gbp/v1/locations/<location.id>/reviews/<reviewId>/reply` with `{"text": "<reply>"}` |
| [Delete Review Reply](https://dev.wix.com/docs/api-reference/business-management/google-business-profile/gbplocation-v1/delete-review-reply) | `DELETE https://www.wixapis.com/gbp/v1/locations/<location.id>/reviews/<reviewId>/reply`, no body |
| [List Media](https://dev.wix.com/docs/api-reference/business-management/google-business-profile/gbplocation-v1/list-media) | `GET https://www.wixapis.com/gbp/v1/locations/<location.id>/media?paging.limit=100` |
| [Create Media](https://dev.wix.com/docs/api-reference/business-management/google-business-profile/gbplocation-v1/create-media) | `POST https://www.wixapis.com/gbp/v1/locations/<location.id>/media` with `{"sourceUrl": "<file url>", "category": "<category>", "format": "PHOTO"}` |
| [Search Files](https://dev.wix.com/docs/api-reference/assets/media/media-manager/files/search-files) | `POST https://www.wixapis.com/site-media/v1/files/search` with `{"mediaTypes": ["IMAGE"], "rootFolder": "MEDIA_ROOT", "paging": {"limit": 30}}` |

Read the connection on its own first, and make no other Google call until it returns `VALID`.

## Before any review or photo call

1. **Read the connection:** [Get Connection](https://dev.wix.com/docs/api-reference/business-management/google-business-profile/connection-v1/get-connection), `GET https://www.wixapis.com/gbp/v1/connection`. Branch on its top-level `status` field (`{"connection": {...}, "status": "VALID"}`).
   - `VALID`: continue.
   - `NEVER_CONNECTED` or `NEEDS_RECONNECT`, or a later call that fails with the error `CONNECTION_NOT_FOUND`: say the profile has to be connected first, and offer to connect it as [Connect Google Business Profile](connect-google-business-profile.md) shows (the owner authorizes in their own browser). Make no review or photo call until it is `VALID`.
   - `403` or `PERMISSION_DENIED`: explain that this Wix identity can't reach the site's Google profile, and stop.
   - `UNKNOWN_CONNECTION_STATUS` or no `status`: report the answer as it came back and stop. Do not turn it into an error of your own or ask the owner to reconnect.
2. **Find the location:** [Query Google Locations](https://dev.wix.com/docs/api-reference/business-management/google-business-profile/gbplocation-v1/query-google-locations), `POST https://www.wixapis.com/gbp/v1/locations/query-with-google` with `{"query": {"cursorPaging": {"limit": 20}}}`. Keep each row's `location.id` and `googleLocation.title`, and report a row with `googleError` as a problem with that location. With no location, import one as [Manage Google Business Profile Locations](manage-google-business-profile-locations.md) shows. With several, ask the owner which one, by title.

## Reviews

**Read them:** [List Reviews](https://dev.wix.com/docs/api-reference/business-management/google-business-profile/gbplocation-v1/list-reviews), per location:

```
GET https://www.wixapis.com/gbp/v1/locations/<location.id>/reviews?orderBy=NEWEST&paging.limit=50
```

`orderBy` is `NEWEST`, `HIGHEST_RATING` or `LOWEST_RATING`; a page holds up to 100. Each review has `reviewId`, `starRating`, `comment`, `reviewerDisplayName`, `anonymousReviewer`, `createTime`, and `reply` when the business has answered it (an unanswered review has no `reply`). `metrics.averageRating` and `metrics.totalReviewCount` cover the whole profile, not just the page.

**Reply:**

1. Take the reviews the owner asked about. When they just say "reply to my reviews", take those with no `reply`, newest first, at most ten.
2. Write each reply in the owner's voice and the review's language, in one to three sentences. Thank the reviewer by first name (no name when `anonymousReviewer` is `true`) and mention what they said. Never put an offer, a discount or a gift in a reply.
3. Show every review (stars, comment) with its reply in one message, say the replies show publicly on Google, and ask once which to post ("Reply 'post all', the numbers to post, or 'none'").
4. Post only the approved ones, one at a time, with [Put Review Reply](https://dev.wix.com/docs/api-reference/business-management/google-business-profile/gbplocation-v1/put-review-reply):

   ```json
   PUT https://www.wixapis.com/gbp/v1/locations/<location.id>/reviews/<reviewId>/reply
   { "text": "Thanks Jane, see you tomorrow!" }
   ```

   A review has at most one reply: calling this again replaces the text. After posting, say how many went up.

**Remove a reply**, after the owner confirms which one: [Delete Review Reply](https://dev.wix.com/docs/api-reference/business-management/google-business-profile/gbplocation-v1/delete-review-reply), `DELETE https://www.wixapis.com/gbp/v1/locations/<location.id>/reviews/<reviewId>/reply`. The review stays: reviews belong to Google and can't be changed or removed here.

## Photos

1. **See what the profile has:** [List Media](https://dev.wix.com/docs/api-reference/business-management/google-business-profile/gbplocation-v1/list-media), `GET https://www.wixapis.com/gbp/v1/locations/<location.id>/media?paging.limit=100`. Each item's `sourceUrl` is the file it came from.
2. **Find the owner's photos:** [Search Files](https://dev.wix.com/docs/api-reference/assets/media/media-manager/files/search-files), `POST https://www.wixapis.com/site-media/v1/files/search` with `{"mediaTypes": ["IMAGE"], "rootFolder": "MEDIA_ROOT", "paging": {"limit": 30}}`. Each file's `displayName` and `url` (on `static.wixstatic.com`) are what a photo needs. Leave out logos, icons, screenshots and any file whose `url` is already a `sourceUrl` on the profile.
3. **Propose up to five** by name, with the category each goes under, and ask which to add. Never use a photo that isn't the owner's.
4. **Add each approved photo**, one at a time, with [Create Media](https://dev.wix.com/docs/api-reference/business-management/google-business-profile/gbplocation-v1/create-media):

   ```json
   POST https://www.wixapis.com/gbp/v1/locations/<location.id>/media
   { "sourceUrl": "<file url>", "category": "INTERIOR", "format": "PHOTO" }
   ```

   `category` is Google's photo category: `AT_WORK` for the business at work, `INTERIOR` and `EXTERIOR` for the place, `PRODUCT` for what it sells, `TEAMS` for the people. Google doesn't skip a photo it already has, so never send the same `sourceUrl` twice.

Say the photos show on the profile once Google has processed them.

## Pacing

Google allows about ten edits a minute per Business Profile, and replies, photos and profile updates share that budget. Wait a few seconds between writes, and treat a `429` as a reason to pause and retry once, not as a rejection.

## Recovery

| Response | What to do |
|---|---|
| `NOT_FOUND` on a location call | The location isn't imported for this site: import it as [Manage Google Business Profile Locations](manage-google-business-profile-locations.md) shows |
| `REVIEWS_LOCATION_NOT_FOUND` | Google has no reviews page for this location yet (often an unverified profile): say so and stop the reviews part |
| `GOOGLE_API_CALL_FAILED` | Google refused the call: explain it from the error's Google status; retrying won't help |
| `429` | Pause, then retry once |
| `403` or `PERMISSION_DENIED` | Explain the blocker and stop |

## Guardrails

- Every reply, change, removal and photo gets the owner's yes to that exact change first. Reading is free.
- Never invent a review, a reviewer, a rating or a photo.
- Never post a reply whose text changed after the owner approved it: show it again.
- Never offer anything in return for a review, in a reply or anywhere else: Google's policy forbids rewarded reviews.
