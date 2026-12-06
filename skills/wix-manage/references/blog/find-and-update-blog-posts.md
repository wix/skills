---
name: "Find and Update Blog Posts"
description: Finds a site's live blog posts and changes existing posts and drafts through the Wix Blog REST APIs. Covers looking up published posts by title, publish date, category or tag (including the newest and the first post ever), editing an existing post (adding or changing a sentence, paragraph or link in its text, its cover image, excerpt, categories and tags), publishing a draft, moving a live post back to drafts, and deleting or restoring posts. Use whenever the user names a post that already exists on the blog: to find it, change its content, publish, unpublish or delete it; writing a new post is How to Create Blog Posts.
---

# Find and Update Blog Posts

A blog post has two records with the **same id**:

- the **post**: the live version. [Query Posts](https://dev.wix.com/docs/api-reference/business-solutions/blog/posts-stats/query-posts) and [Get Post](https://dev.wix.com/docs/api-reference/business-solutions/blog/posts-stats/get-post) read it. The Posts API is read-only.
- the **draft post**: the editable copy. Every change, including to a live post, goes through the [Draft Posts API](https://dev.wix.com/docs/api-reference/business-solutions/blog/draft-posts/introduction) with that id.

So: find the post, then write to `https://www.wixapis.com/blog/v3/draft-posts/{id}` with the `id` you found. All calls are site-level. Body-bearing requests send `Content-Type: application/json`.

## Step 1: Find the post

When the user calls the post or posts drafts ("my draft about peace education", "these drafts"), run the searches below on Query Draft Posts first, and on Query Posts only for what that does not find. Otherwise start with Query Posts.

### Live posts: Query Posts

`POST https://www.wixapis.com/blog/v3/posts/query`

Find one post by its title. `$eq` on `title` matches the whole title and ignores case:

```json
{ "query": { "filter": { "title": "Moon Photography for Beginners" } } }
```

Several posts named by title (the user lists the posts to change, publish or delete): find them all in one query with `$in` on `title`, not one query per title.

```json
{ "query": { "filter": { "title": { "$in": ["Moon Photography for Beginners", "Night Sky Gear Guide"] } }, "paging": { "limit": 100 } } }
```

Match the returned titles to the user's list, ignoring case. For any title still missing, run the same `$in` query on [Query Draft Posts](#drafts-that-are-not-live-query-draft-posts) with the missing titles: a named post that is not live is a draft. Run the word search below only for a title neither `$in` query found, and for a list of titles, list that match and ask before you act on it: the user named a title it does not have.

If the `$eq` search returns nothing (the user gave part of the title, or a topic, or other words), search by words, then keep only the titles that contain every word the user said:

```json
{ "query": { "filter": { "title": { "$contains": "moon photography" } }, "paging": { "limit": 100 } } }
```

`$contains` and `$startsWith` on `title` are word searches, not substring matches: they ignore case and return every title that has a word starting with **any** of the words you send. `"moon photography"` also returns "Moon Festival Recipes" and "Photography Gear", and `"otograph"` returns nothing. Never act on the first result of a word search: keep only the titles that contain every word the user said. If exactly one post is left and the request names the change, act on it (see Confirm before you change, at the end of this recipe); if more than one is left, list their titles and ask which one. If neither search finds the post, run the same two searches on [Query Draft Posts](#drafts-that-are-not-live-query-draft-posts) (or on Query Posts, if you searched the drafts first) before you tell the user it does not exist: the post may be a draft.

Posts published in a period (the user's "last 4 months", "in 2025"): put each bound in its own condition under `$and`. One object with both `$gte` and `$lt` returns `400 Filter must contain single operator`. `firstPublishedDate` is the publish date; `createdDate` cannot be filtered (`400 not declared as filterable`).

```json
{
  "query": {
    "filter": {
      "$and": [
        { "firstPublishedDate": { "$gte": "2026-07-01T00:00:00Z" } },
        { "firstPublishedDate": { "$lt": "2026-11-01T00:00:00Z" } }
      ]
    },
    "sort": [{ "fieldName": "firstPublishedDate", "order": "DESC" }],
    "paging": { "limit": 100 }
  }
}
```

The first post ever: sort ascending and take one. Always send the sort: the default order puts pinned posts first.

```json
{ "query": { "sort": [{ "fieldName": "firstPublishedDate", "order": "ASC" }], "paging": { "limit": 1 } } }
```

The newest post: the same with `"order": "DESC"`. Posts in a category or with a tag: `{ "categoryIds": { "$hasSome": ["<categoryId>"] } }` or `{ "tagIds": { "$hasSome": ["<tagId>"] } }`. To get the ids, see [Categories and tags](#categories-and-tags).

Read from `posts[]`: `id`, `title`, `memberId` (the post's owner), `firstPublishedDate`, `lastPublishedDate`, `excerpt`, `slug`, `categoryIds`, `tagIds`, `media` (cover), `pinned`, `featured`, `hasUnpublishedChanges` (the draft has edits that are not live yet). To get more, add top-level `"fieldsets"` next to `query`: `"CONTENT_TEXT"` (the post's plain text in `contentText`, for example for an SEO check), `"RICH_CONTENT"`, `"SEO"` (`seoData`), `"METRICS"` (views, likes, comments), `"URL"`.

Paging: `paging.limit` is at most 100 (101 returns 400). `pagingMetadata.total` is the number of matches; for the next page, send the same filter and sort with `paging.offset` increased by the limit.

A post you publish appears in Query Posts after a few seconds. To check one post right after a write, read it by id: `GET https://www.wixapis.com/blog/v3/posts/{id}` returns `post`, or 404 when the post is not live. It takes the same fieldsets as query parameters: `?fieldsets=CONTENT_TEXT`.

### Drafts that are not live: Query Draft Posts

`POST https://www.wixapis.com/blog/v3/draft-posts/query` with the same `filter` forms for `title` (`$eq` ignores case; `$startsWith` / `$contains` are word searches as above). It returns `draftPosts[]` with `id`, `title`, `memberId`, `status`, `editedDate`, newest edit first.

```json
{ "query": { "filter": { "title": "Peace Education in Schools" } } }
```

For several drafts, send `{ "title": { "$in": [...] } }` as for live posts.

It returns only drafts that are **not live**: drafts never published, and posts moved back to drafts. It does not return live posts, even with `"status": "PUBLISHED"`, which returns an empty list. To list every post and say which are live and which are drafts, run both queries: Query Posts for the live ones, Query Draft Posts for the drafts. Each post appears in only one of the two.

## Step 2: Change a post

To change a post's fields or content, get the draft first. To publish a draft without changing it, skip this read and use the `memberId` from the query that found it (Step 3). `GET https://www.wixapis.com/blog/v3/draft-posts/{id}?fieldsets=RICH_CONTENT` returns `draftPost` with `memberId` (the post's owner), `richContent.nodes`, `status`, `categoryIds`, `tagIds`, `media`.

Then send the change: [Update Draft Post](https://dev.wix.com/docs/api-reference/business-solutions/blog/draft-posts/update-draft-post), `PATCH https://www.wixapis.com/blog/v3/draft-posts/{id}`.

```json
{
  "draftPost": {
    "id": "<post id>",
    "memberId": "<draftPost.memberId>",
    "excerpt": "A short guide to photographing the moon."
  },
  "action": "UPDATE_PUBLISH"
}
```

- **Send only the fields you change.** Fields you leave out keep their values.
- **A field you send replaces its old value as a whole.** `richContent` replaces all the content, so send all of `nodes`, changed. `categoryIds`, `tagIds` and `hashtags` replace the whole list, so send the old ids plus the new ones to add one.
- **`action` decides whether the live post changes.**
  - For a live post (it came from Query Posts, or `draftPost.status` is `PUBLISHED`), send `"action": "UPDATE_PUBLISH"`, and send `draftPost.memberId` with the value from Get Draft Post. Without `memberId`, a call made by an app or API key (not by a site member) returns `400 Missing post owner information` and the live post does not change. Without an `action`, the change is saved in the draft only: the live post stays as it was, and `hasUnpublishedChanges` becomes `true`. The response still reads `"hasUnpublishedChanges": true` right after `UPDATE_PUBLISH`; the live post has the change. Check it with Get Post.
  - If the post's `hasUnpublishedChanges` is `true` before your change, its draft holds edits the user has not published, and `UPDATE_PUBLISH` makes those edits live too. Tell the user, and ask before you publish.
  - For a draft that is not live, leave `action` out. The draft stays a draft. Publish it only if the user asked.
- There is no `revision` field. The last write wins.
- If the user has this post open in the Blog editor now (they gave a link to the post's editor, or that is the page they have open), do not write it through the API: the editor autosaves its own copy and overwrites an API change. Tell them what to change in the editor instead.

### Add text at the end

Take `draftPost.richContent.nodes` and `draftPost.memberId` from Get Draft Post, add the new paragraph as the last element of `nodes`, and send the whole array with the `memberId`. Every element of `nodes` is a node object: the existing nodes go back exactly as you read them (a string or placeholder in the array returns `400 Expected an object`). For a post whose draft has two paragraphs, the body is:

```json
{
  "draftPost": {
    "id": "<post id>",
    "memberId": "<draftPost.memberId>",
    "richContent": {
      "nodes": [
        {
          "type": "PARAGRAPH",
          "id": "",
          "nodes": [{ "type": "TEXT", "id": "", "nodes": [], "textData": { "text": "How to photograph the moon with a basic camera.", "decorations": [] } }],
          "paragraphData": {}
        },
        {
          "type": "PARAGRAPH",
          "id": "",
          "nodes": [{ "type": "TEXT", "id": "", "nodes": [], "textData": { "text": "Use a tripod and a low ISO for sharp shots.", "decorations": [] } }],
          "paragraphData": {}
        },
        {
          "type": "PARAGRAPH",
          "paragraphData": {},
          "nodes": [{ "type": "TEXT", "textData": { "text": "The sentence to add.", "decorations": [] } }]
        }
      ]
    }
  },
  "action": "UPDATE_PUBLISH"
}
```

`action` is a top-level field next to `draftPost`, and it takes the enum names only (`UPDATE`, `UPDATE_PUBLISH`, `UPDATE_REVERT_TO_DRAFT`, ...): `"PUBLISH"` returns `400 action enum must be in [...]`. The update response leaves out `richContent` unless you add `"fieldsets": ["RICH_CONTENT"]` next to `action`; to check the result, read the live post once with `GET https://www.wixapis.com/blog/v3/posts/{id}?fieldsets=CONTENT_TEXT`. This body is complete and verified: send it as shown, with no schema lookup.

TEXT nodes always sit inside a PARAGRAPH (or HEADING) node. For other block types, see [Author Ricos Rich Content](../rich-content/author-ricos-rich-content.md).

### Add a link to existing words

Find the TEXT node whose `textData.text` contains the words. Split it into up to three TEXT nodes (the text before, the words, the text after), each keeping the node's old `decorations`. Add a LINK decoration to the middle one:

```json
{
  "type": "TEXT",
  "textData": {
    "text": "basic camera",
    "decorations": [{ "type": "LINK", "linkData": { "link": { "url": "https://example.com/cameras", "target": "BLANK" } } }]
  }
}
```

Then send all the nodes as in [Add text at the end](#add-text-at-the-end). `"target": "BLANK"` opens the link in a new tab; `"SELF"` opens it in the same tab.

### Cover image

The cover is `media`. The image `id` is a Media Manager file id (for example `abc123_def456~mv2.jpg`). Use an image the site already has, or import an external URL with [Import File](https://dev.wix.com/docs/api-reference/assets/media/media-manager/files/import-file) (`POST https://www.wixapis.com/site-media/v1/files/import`, `{ "url": "...", "mediaType": "IMAGE", "displayName": "Cover.jpg" }`, read `file.id`; you can use it while it is still `PENDING`).

```json
{
  "draftPost": {
    "id": "<post id>",
    "memberId": "<draftPost.memberId>",
    "media": { "wixMedia": { "image": { "id": "<file id>" } }, "displayed": true, "custom": true }
  },
  "action": "UPDATE_PUBLISH"
}
```

### Categories and tags

- Categories: `GET https://www.wixapis.com/blog/v3/categories?paging.limit=100` returns `categories[]` with `id` and `label`. Match the user's name against `label` in your code, ignoring case: the query endpoint's `label` filter is case-sensitive. Create a category only when none matches: `POST https://www.wixapis.com/blog/v3/categories` with `{ "category": { "label": "Astronomy" } }`, read `category.id`. Create Category does not check for duplicates, and a second call with the same label makes a second category.
- Tags: `POST https://www.wixapis.com/blog/v3/tags` with `{ "label": "night sky" }` returns `tag.id`. It returns the existing tag when the label already exists, so you can use it for any tag name.
- Then send the full lists: `"categoryIds": [<old ids>, <new id>]`, `"tagIds": [<old ids>, <new id>]` (at most 10 categories and 30 tags per post).

### Change several posts

To make the same kind of change to several posts, use [Bulk Update Draft Posts](https://dev.wix.com/docs/api-reference/business-solutions/blog/draft-posts/bulk-update-draft-posts) instead of one Update Draft Post per post: `PATCH https://www.wixapis.com/blog/v3/draft-posts/update`, at most 20 posts per call. This path has no `bulk` segment, unlike Bulk Create and Bulk Delete: send it as written. Split a longer list into calls of 20. Each element follows the rules above, and the one `action` applies to every post in the call, so send live posts and drafts that are not live in separate calls. For `UPDATE_PUBLISH`, send each post's `memberId`, taken from the query that found it (`posts[].memberId` or `draftPosts[].memberId`), not from one Get Draft Post per post. `UPDATE_REVERT_TO_DRAFT` needs no `memberId`, as with the single-post call. Unlike Bulk Create Draft Posts, each item keeps the `{ "draftPost": { ... } }` wrapper.

```json
{
  "draftPosts": [
    { "draftPost": { "id": "<post id 1>", "memberId": "<memberId 1>", "excerpt": "A short guide to photographing the moon." } },
    { "draftPost": { "id": "<post id 2>", "memberId": "<memberId 2>", "excerpt": "The gear you need for night sky photos." } }
  ],
  "action": "UPDATE_PUBLISH"
}
```

The response has one entry in `results[]` per post. A post can fail while the others succeed: read each `results[].itemMetadata` (`id`, `success`, and `error` when `success` is `false`), and report which posts changed and which did not. `bulkActionMetadata.totalFailures` counts the failures.

## Step 3: Publish, unpublish, delete, restore

**Stop before deleting a live post.** If any post the user wants deleted is live (Query Posts found it, or its `draftPost.status` is `PUBLISHED`), send no write at all: no `UPDATE_REVERT_TO_DRAFT`, no `DELETE`, and no delete of the drafts named in the same request. This holds even when the request names the post. A post Query Posts found is live: do not search the drafts for it. End your turn with one question covering every post in the request. The question must say which posts are live, that deleting takes them off the blog, and that every post goes to the trash, where the user can restore it. For example:

> "Spring Sale Announcement" is live on your blog. Deleting it takes it off the blog and moves it to the trash, where you can restore it. "Spring Sale FAQ" is a draft and also goes to the trash. Reply yes to delete both.

Unpublish and delete only after the user replies yes. Deleting drafts that are not live, with no live post in the request, needs no question.

| The user wants to | Call | Result |
|---|---|---|
| Publish a draft | [Update Draft Post](https://dev.wix.com/docs/api-reference/business-solutions/blog/draft-posts/update-draft-post): `PATCH https://www.wixapis.com/blog/v3/draft-posts/{id}` with `{ "draftPost": { "id": "<id>", "memberId": "<memberId>" }, "action": "UPDATE_PUBLISH" }`. Take `memberId` from the query that found the draft (`draftPosts[].memberId`). | The draft goes live with the same id; check it with Get Post. A draft with no title fails with `POST_TITLE_REQUIRED`. |
| Take a live post off the blog and keep it as a draft | `PATCH https://www.wixapis.com/blog/v3/draft-posts/{id}` with `{ "draftPost": { "id": "<id>" }, "action": "UPDATE_REVERT_TO_DRAFT" }` | `draftPost.status` is `UNPUBLISHED`; Get Post returns 404. `firstPublishedDate` is kept. |
| Delete a draft that is not live | [Delete Draft Post](https://dev.wix.com/docs/api-reference/business-solutions/blog/draft-posts/delete-draft-post): `DELETE https://www.wixapis.com/blog/v3/draft-posts/{id}` | `{}`. The draft goes to the trash. |
| Delete a live post | Ask the user first (the stop above this table). After they confirm: `UPDATE_REVERT_TO_DRAFT` (row 2), then `DELETE` (row 3) | The post leaves the blog and goes to the trash. |
| Delete several drafts that are not live | [Bulk Delete Draft Posts](https://dev.wix.com/docs/api-reference/business-solutions/blog/draft-posts/bulk-delete-draft-posts): `DELETE https://www.wixapis.com/blog/v3/bulk/draft-posts`, body `{ "postIds": ["<id 1>", "<id 2>"] }`, at most 100 ids per call. Split a longer list into calls of 100. The method schema shows no request body, but this body works: send it as shown, with no schema lookup. | The drafts go to the trash: tell the user they can be restored. Do not take the response as the outcome: read `GET https://www.wixapis.com/blog/v3/draft-posts/trash-bin?paging.limit=100` (newest deletion first; for more, add `&paging.offset=100` and so on) and report as deleted only the ids that are there. |
| Delete several live posts | Ask the user first, once for all of them (the stop above this table). After they confirm: [Bulk Update Draft Posts](#change-several-posts) with `{ "draftPosts": [{ "draftPost": { "id": "<id 1>" } }, { "draftPost": { "id": "<id 2>" } }], "action": "UPDATE_REVERT_TO_DRAFT" }` (at most 20 per call; this body is verified, send it as shown), then Bulk Delete Draft Posts with the ids whose revert succeeded | The posts leave the blog and go to the trash. |
| See or restore deleted posts | `GET https://www.wixapis.com/blog/v3/draft-posts/trash-bin` returns `draftPosts[]`; [Restore From Trash Bin](https://dev.wix.com/docs/api-reference/business-solutions/blog/draft-posts/restore-from-trash-bin): `POST https://www.wixapis.com/blog/v3/draft-posts/trash-bin/{id}/restore`, body `{}` | The post comes back as an `UNPUBLISHED` draft. Publish it (row 1) only if the user asked to put it back on the blog; otherwise tell them it is restored as a draft. |

To delete several posts, use the two bulk rows: one call per batch, not one `DELETE` per post.

Publish only with Update Draft Post and `"action": "UPDATE_PUBLISH"` (row 1).

Do not send `DELETE` to a live post: it does not take the post off the blog. With no pending changes it returns `404 Entity not found`; with pending changes it can return 200 while the post stays live. Always revert it to a draft first. Bulk Delete Draft Posts does not delete a live post either: a live post in `postIds` stays live, so revert the live posts first, then check the trash bin for the ids that were deleted.

`?permanent=true` on `DELETE` skips the trash, and the post cannot be restored. Use it only when the user says to delete permanently.

## Confirm before you change

- A request that names the post and the change ("publish my draft about peace education", "delete my draft Basic Obedience Classes", "add this sentence to the end of my moon post") is the user's confirmation. Act when exactly one post matches, then report what changed. A request that names each of several drafts that are not live ("delete these drafts: ...") confirms them all: act on the drafts that match one title each, unless the same request also deletes a live post (next point).
- Deleting a live post always needs the user's confirmation, even when the request names the post. Before any write, tell the user which posts are live, that they will be taken off the blog and moved to the trash (restorable), and ask them to confirm. When a request names both live posts and drafts to delete, ask once covering all of them, and delete nothing, live or draft, before the user confirms. After they confirm, unpublish the live posts, then delete them and the drafts.
- Ask first when several posts match one title, when none matches, when the post has unpublished changes and your change would publish them, before changing several posts the user did not name one by one (all posts in a category, all drafts), before replacing text the user has not seen, and before a permanent delete.
- After a write, check it by id, not with a new Query Posts call, which can lag a few seconds. A live post: Get Post (`GET https://www.wixapis.com/blog/v3/posts/{id}`). A draft, or a post you moved back to drafts: `GET https://www.wixapis.com/blog/v3/draft-posts/{id}` (Get Post returns 404 for these). A deleted post: it is in `GET https://www.wixapis.com/blog/v3/draft-posts/trash-bin`.
