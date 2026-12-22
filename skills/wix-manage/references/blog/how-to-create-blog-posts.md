---
name: "How to Create Blog Posts"
description: Writes new blog posts for a Wix site and saves them as drafts or publishes them, using the Blog Posts API. Covers planning a post from the user's request and the site's business, language and location, writing it as Ricos rich content, adding images through Media Manager, resolving the required author memberId (including creating an author member when the site has none), category and tag assignment, and bulk post creation.
---

**Article: Write, Draft and Publish Blog Posts with Rich Content and Images**

> **Standard call shape (every curl below).** The `<AUTH>` placeholder is shorthand for `Authorization: Bearer <TOKEN>` only. Body-bearing requests also need `Content-Type: application/json`.

---

## Description

This article takes a request for a new blog post from topic to a post on the site: plan the post, write it, add images, then create it as a draft or publish it with the Wix Blog REST API. You write the post yourself, as a comprehensive, in-depth article on the topic, and never paste the article into the chat.

### Plan the post first

Settle every point below before the first API call. Resolve each one from the user's words and the site's own data, and apply the defaults without asking: the request to write the post is the user's go-ahead for the draft, for the author member Part 0 may create and for the image imports in Part 1. It does not cover generating images with AI, which spends the user's AI credits: that is one of the cases below. The user never fills in a form, approves a plan or confirms the images they supplied.

**Ask first, and only, in these cases.** Ask ONE short question, offer your suggested default in it, and continue once the user answers:

- **No topic.** A topic is what the post is about: "a post about our new summer menu", "how to choose hiking boots", or a title such as "Welcome to Our Blog". A request that names only a quantity, length, format or publish intent ("write me a blog post", "create and publish a long post") has no topic: ask "What topic would you like the blog post to cover?"
- **A language the site does not have.** See the language step below.
- **An image the user names that matches several Media Manager files.** See Part 1, step 1.
- **Images to generate with AI.** The user supplied no images and did not ask for a text-only post, so step 4 would generate them. Say how many and that each uses AI credits: "Should I generate 3 images for this post with AI? Each one uses AI credits." When the user says no, write the post without images.

**1. Read the site.** Call this before you write anything, for every post, text-only ones included: the post language comes from it and is never assumed. One call gives the business, location and languages: [Get Site Properties](https://dev.wix.com/docs/api-reference/business-management/site-properties/properties/get-site-properties).

```bash
curl -X GET "https://www.wixapis.com/site-properties/v4/properties" \
  -H "Authorization: <AUTH>"
```

Read `properties.businessName` and `properties.categories.primary` for the business, `properties.address` and `properties.locale.country` for the location, `properties.language` for the site language, and `properties.multilingual.supportedLanguages[]` (`languageCode`, `isPrimary`) for the languages of a multilingual site.

**2. Language.** Write in the site's language: the `languageCode` whose `isPrimary` is `true` when `supportedLanguages` is present, else `properties.language`. The language of the user's message does not change it: a user who writes in English on a Spanish site gets a post whose title and text are in Spanish. Write in another language only when the user asks for it AND its code is in `supportedLanguages`; when it is not, ask which of the site's languages to use. Send the 2-letter code (`"en"`, `"es"`) as `draftPost.language`.

**3. The post plan.** Fill in each point:

| Point | Rule |
| --- | --- |
| Title | The user's title word for word, even when it lacks the main keyword; otherwise write one. |
| Structure | A regular article by default. Follow the wording when it implies a form: "top 7 ..." is a listicle, "how to ..." is step-by-step, "review" is a product review, "just an outline" is an outline of headings only. |
| Length | Comprehensive: at least 4 main sections, each under its own heading, covering the topic fully. Follow the user's own length words ("short", "about 800 words") when they give them. |
| Tone and audience | The user's words; otherwise fit them to the business ("professional and approachable" for most businesses) and its customers. |
| Keywords | The topic's core phrase is the main keyword: put it in the first paragraph and one heading, and in the title when you write the title. Use a secondary keyword only when the user gives one. Set `draftPost.seoSlug` to a short slug of the main keyword: it becomes the post's address (`/post/<seoSlug>`), which the Posts API (Get Post, Query Posts) returns as `slug`. |
| Facts and sources | State only what is true. Facts about the business (prices, addresses, opening hours, products) come from the user or the site; leave out what neither gives. When the user gives links, read them and use them as sources. When the user asks you to research, and you can search the web, do; otherwise write from general knowledge without dated or invented specifics. A page you cannot open is not a reason to ask the user for facts. |
| Local or global | Local only when the business serves a specific area (a restaurant, a clinic, a local service, with a physical `address`): name the city or country in the title or the introduction. Otherwise keep the post market-neutral, with no country in the title or framing. |
| Regional format | Spelling, dates, numbers, units and currency follow `properties.locale.country` (for example US or UK spelling). The country is a format, never a reason to turn a global topic into a country guide. |
| Extras | An FAQ section only when the user asks for one. A call-to-action link only to a URL the user gives. Follow every do or don't the user states. |
| Excerpt | One or two sentences that sum up the post, sent as `draftPost.excerpt` (max 500 characters). |
| Publish | Save as a draft. Publish only when the user explicitly asks to publish. |

**4. Images.** How many: the number the user gives or the number of images they supply, at most 4 (with more, use the first 4); none when the user asks for text only or an outline; otherwise one cover image plus one image for each major section that shows something visual, at most 4 in total. Where they come from, in order: images the user supplies (URLs or Media Manager files); once the user agrees (see the ask-first cases above), images you generate with [Generate an Image with AI](https://dev.wix.com/docs/api-reference/assets/media/skills/generate-an-image-with-ai) (each one spends AI credits, and its short-lived URL is imported in Part 1; send the request exactly as that recipe shows it, with no further spec or docs search), in one consistent style that fits the business (food: warm, natural-light food photography; tech: clean, minimal editorial photography; wellness and beauty: calm, airy, soft tones; anything else: clean, realistic editorial photography with natural light); otherwise none. Never fetch an image from another website yourself: only a URL the user gives counts. The first image is the cover. Every image goes through Part 1 before the post is created.

**5. Several posts.** Plan each post on its own, with its own topic, title and images, and create them together with the bulk endpoint in Part 2.

### Part 0: Get an Author/Member ID (Required for 3rd-Party Apps)

**IMPORTANT**: When calling the Blog API as a 3rd-party app (not as the site owner), `draftPost.memberId` is **required**. The API will reject requests with "Missing post owner information" if omitted.

A `memberId` is the `id` of a **site member** (Wix Members). Only the Members API produces one. Run the two steps below in order and stop as soon as you have an id — do not go looking for an author id anywhere else (see [What is not a memberId](#what-is-not-a-memberid)).

1. Query site members using [List Members](https://dev.wix.com/docs/api-reference/crm/members-contacts/members/member-management/members/list-members):

   ```bash
   curl -X GET "https://www.wixapis.com/members/v1/members?fieldsets=PUBLIC&paging.limit=1" \
     -H "Authorization: <AUTH>"
   ```

   If the response contains a member, use `members[0].id` as `draftPost.memberId` and skip step 2. That member becomes the post author.

2. **If the site has no members yet** — the response is `{"members": [], "metadata": {"count": 0, "total": 0, ...}}` — create the author member yourself with [Create Member](https://dev.wix.com/docs/api-reference/crm/members-contacts/members/member-management/members/create-member). This is the normal case on a new site or a site that only has Blog installed: nobody has signed up, so there is no member to reuse. Creating the author is a prerequisite of the post the user asked for, not a separate decision — create it, then say so in your summary.

   ```bash
   curl -X POST "https://www.wixapis.com/members/v1/members" \
     -H "Authorization: <AUTH>" \
     -H "Content-Type: application/json" \
     -d '{
       "member": {
         "loginEmail": "blogauthor@example.com",
         "contact": { "firstName": "Blog", "lastName": "Author" }
       }
     }'
   ```

   Use `member.id` from the response as `draftPost.memberId`. The new member comes back with `status: "APPROVED"`, and its `profile.nickname` is derived from the contact name. That nickname is the author name the blog displays, so pass the name the user wants shown (or set `member.profile.nickname` explicitly). If the user named an author, use their name; otherwise a generic author like the example above is fine.

#### What is not a memberId

These are the wrong places to look, and probing them costs a round trip each:

- **Site collaborators / contributors are Wix *users*, not site members.** The [Contributors API](https://dev.wix.com/docs/api-reference/account-level/user-management/sites/contributors/introduction) returns account and user ids, which the Blog API will not accept as a `memberId`.
- **A contact is not a member.** Querying [Contacts](https://dev.wix.com/docs/api-reference/crm/members-contacts/contacts/contacts/introduction) returns contact ids; only members have a `memberId`. On a site with no members the contacts query is usually empty too.
- **`GET https://www.wixapis.com/identity/v1/users` returns 404.** There is no site-scoped identity endpoint to read the site owner from. Do not try it.

### Part 1: Resolve and Import Images to Wix Media Manager

1. Take the images from step 4 of the plan: the first is the cover, the rest go inside the post where they illustrate the text. An image already in the site's Media Manager has a file id: use it as is, without importing it.

   When the user names or describes an image in their Media Manager instead of giving a URL ("use the hero shot from my media library"), find it with [Search Files](https://dev.wix.com/docs/api-reference/assets/media/media-manager/files/search-files):

   ```bash
   curl -X POST "https://www.wixapis.com/site-media/v1/files/search" \
     -H "Authorization: <AUTH>" \
     -H "Content-Type: application/json" \
     -d '{
       "search": "hero shot",
       "mediaTypes": ["IMAGE"],
       "rootFolder": "MEDIA_ROOT",
       "paging": { "limit": 10 }
     }'
   ```

   `search` matches words in a file's `displayName`. Read `files[]`: when exactly one file matches, use its `files[0].id` as the image id. When several match, list their `displayName`s and ask the user which one they mean. When none match, search once more with a single distinctive word from the name ("sunrise" for "alpine sunrise photo"): a file added a moment ago can take a few seconds to show up in search. Do this before you create the post. When that search finds nothing either, tell the user and continue without that image.

2. Import only the images the post will use (at most 4), one call each, using [Import File](https://dev.wix.com/docs/api-reference/assets/media/media-manager/files/import-file). This converts external URLs to Wix Media IDs required for blog posts. When an import fails or the file is not ready yet, follow [Upload Media to Wix Media Manager](https://dev.wix.com/docs/api-reference/assets/media/skills/upload-media-to-wix).

   ```bash
   curl -X POST "https://www.wixapis.com/site-media/v1/files/import" \
     -H "Authorization: <AUTH>" \
     -H "Content-Type: application/json" \
     -d '{
       "url": "https://example.com/image.jpg",
       "mediaType": "IMAGE",
       "displayName": "Cover Image.jpg"
     }'
   ```

   The response will include a `file.id` field. Use this ID in blog post creation. Images with `operationStatus: "PENDING"` can be used immediately.

3. Store the returned file IDs for use in blog post creation.

### Part 2: Create Blog Post with Rich Content

You have two endpoints:
- **Single post:** [Create Draft Post](https://dev.wix.com/docs/api-reference/business-solutions/blog/draft-posts/create-draft-post) — `POST https://www.wixapis.com/blog/v3/draft-posts`
- **Multiple posts (preferred for any N ≥ 2):** [Bulk Create Draft Posts](https://dev.wix.com/docs/api-reference/business-solutions/blog/draft-posts/bulk-create-draft-posts) — `POST https://www.wixapis.com/blog/v3/bulk/draft-posts/create`

**Use the bulk endpoint when seeding multiple posts** — one call replaces N single-post calls and avoids the per-call latency of ~25–30 s each.

#### Single-post endpoint

   ```bash
   curl -X POST "https://www.wixapis.com/blog/v3/draft-posts" \
     -H "Authorization: <AUTH>" \
     -H "Content-Type: application/json" \
     -d '{
       "draftPost": {
         "title": "My Blog Post",
         "memberId": "author-member-id",
         "language": "<SITE_LANGUAGE_CODE>",
         "excerpt": "One or two sentences that sum up the post.",
         "seoSlug": "my-blog-post",
         "richContent": {
           "nodes": [
             {
               "type": "PARAGRAPH",
               "nodes": [{
                 "type": "TEXT",
                 "textData": {
                   "text": "This is a paragraph with some content.",
                   "decorations": []
                 }
               }],
               "paragraphData": {}
             }
           ]
         },
         "media": {
           "wixMedia": {
             "image": { "id": "mediaId" }
           },
           "displayed": true,
           "custom": true
         }
       }
     }'
   ```

   The cover is `draftPost.media`: put its file id in `media.wixMedia.image.id` and set `displayed: true` and `custom: true`, as above. Do not use `heroImage` or `coverMedia` for the cover. Every other image is an `IMAGE` node inside `richContent`.

   Without `publish`, the call saves a draft: this is the default. To check a draft, read `GET https://www.wixapis.com/blog/v3/draft-posts/{draftPost.id}`: Get Post returns 404 until the post is published.

   When the user asked to publish, add `"publish": true` and `"fieldsets": ["URL"]` next to `draftPost`, and read the post's address from `draftPost.url.base` + `draftPost.url.path`. **With `publish: true`, the post is live once this call returns 200, even if the response reads `draftPost.status: "UNPUBLISHED"`.** The same response carries `changeOrigin: "PUBLISH"` and `hasUnpublishedChanges: false`. Do not make another publish call, search for a publish endpoint, or create the post again. To confirm it is live, read it back with [Get Post](https://dev.wix.com/docs/api-reference/business-solutions/blog/posts-stats/get-post): `GET https://www.wixapis.com/blog/v3/posts/{draftPost.id}` returns 200 with `post.id` equal to `draftPost.id` and a `post.firstPublishedDate`.

#### Bulk-create endpoint (preferred for multiple posts)

> **⚠️ Body shape — read this carefully. Each item in `draftPosts` is a FLAT post object: `{title, memberId, richContent, media?, ...}`. Do NOT wrap each item in a `draftPost` field.** Unlike the single-post endpoint (which uses `{draftPost: {...}}` because the request is one post), the bulk endpoint puts each post DIRECTLY inside the `draftPosts` array.

✅ **CORRECT body shape (verified against the live API — returns 200 with `results[].itemMetadata.success: true`):**

   ```json
   {
     "draftPosts": [
       { "title": "First Post",  "memberId": "...", "richContent": { /* … */ } },
       { "title": "Second Post", "memberId": "...", "richContent": { /* … */ } }
     ]
   }
   ```

❌ **WRONG body shape (returns `400 Bad Request` with `draftPosts[i].title must not be empty` because the API is looking for `draftPosts[i].title` directly and finds it nested under a `draftPost` field):**

   ```json
   {
     "draftPosts": [
       { "draftPost": { "title": "First Post",  "memberId": "...", "richContent": { /* … */ } } },
       { "draftPost": { "title": "Second Post", "memberId": "...", "richContent": { /* … */ } } }
     ]
   }
   ```

The natural intuition is "the bulk endpoint reuses the single-post `{draftPost: {...}}` envelope, just inside an array" — that's wrong. The bulk endpoint flattens the envelope away because the array IS the envelope. **Use the FLAT shape: `draftPosts[i]` IS the post.**

#### Full bulk-create curl example

   ```bash
   curl -X POST "https://www.wixapis.com/blog/v3/bulk/draft-posts/create" \
     -H "Authorization: <AUTH>" \
     -H "Content-Type: application/json" \
     -d '{
       "draftPosts": [
         {
           "title": "First Post",
           "memberId": "author-member-id",
           "richContent": { /* Ricos JSON — see below */ },
           "media": { "wixMedia": { "image": { "id": "mediaId" } }, "displayed": true, "custom": true }
         },
         {
           "title": "Second Post",
           "memberId": "author-member-id",
           "richContent": { /* Ricos JSON */ }
         }
       ]
     }'
   ```

   The response body is `{results: [{itemMetadata: {id, originalIndex, success}}, ...]}`. Each result's `itemMetadata` carries the created post id and a `success: boolean` flag — the bulk call returns 200 even if some posts fail; check each `results[i].itemMetadata.success` individually. As with a single post, send `"publish": true` only when the user asked to publish; without it every post is saved as a draft. To get each published post's link, also send `"returnFullEntity": true` and `"fieldsets": ["URL"]`, then read `results[i].item.url.base` + `results[i].item.url.path`.

   **Common URL-shape mistakes (do not use these — both return 404):**
   - `/blog/v3/draft-posts/bulk` ✗
   - `/blog/v3/draft-posts/bulk-create` ✗
   - The correct path is `/blog/v3/bulk/draft-posts/create` (note: `bulk` is a path segment between `v3` and `draft-posts`, not a suffix on `draft-posts`).

2. Structure rich content using Ricos JSON format. Reference [Ricos documentation](https://dev.wix.com/docs/api-reference/assets/rich-content/ricos-documents/introduction) for complete node structure. Common node types:
   - `PARAGRAPH` for text content
   - `HEADING` for section headers
   - `IMAGE` for embedded images (requires Wix Media ID)
   - `ORDERED_LIST` and `BULLETED_LIST` for lists
   - `BLOCKQUOTE` for quoted text
   - `LIST_ITEM` for individual list items

   **CRITICAL**: All TEXT nodes MUST be wrapped in PARAGRAPH nodes within their parent containers.

   **Correct Ricos structure example:**

   ```json
   {
     "nodes": [
       {
         "type": "PARAGRAPH",
         "nodes": [
           {
             "type": "TEXT",
             "textData": {
               "text": "This is a paragraph with some content.",
               "decorations": []
             }
           }
         ],
         "paragraphData": {}
       }
     ]
   }
   ```

   **Correct BLOCKQUOTE structure:**

   ```json
   {
     "type": "BLOCKQUOTE",
     "nodes": [
       {
         "type": "PARAGRAPH",
         "nodes": [
           {
             "type": "TEXT",
             "textData": { "text": "Quote text here", "decorations": [] }
           }
         ],
         "paragraphData": {}
       }
     ],
     "blockquoteData": { "indentation": 1 }
   }
   ```

   **Correct LIST_ITEM structure:**

   ```json
   {
     "type": "LIST_ITEM",
     "nodes": [
       {
         "type": "PARAGRAPH",
         "nodes": [
           {
             "type": "TEXT",
             "textData": { "text": "List item text", "decorations": [] }
           }
         ],
         "paragraphData": {}
       }
     ]
   }
   ```

3. For embedded images in rich content, use IMAGE nodes with Wix Media IDs:

   ```json
   {
     "type": "IMAGE",
     "nodes": [],
     "imageData": {
       "containerData": {
         "width": { "size": "CONTENT" },
         "alignment": "CENTER"
       },
       "image": {
         "src": { "id": "mediaId" },
         "width": 900,
         "height": 600
       },
       "altText": "Descriptive alt text"
     }
   }
   ```

4. Save the post as a draft. Set `publish: true` only when the user asked to publish.

### Part 3: Handle Categories and Tags (Optional)

1. Categories: [List Categories](https://dev.wix.com/docs/api-reference/business-solutions/blog/category/list-categories), `GET https://www.wixapis.com/blog/v3/categories?paging.limit=100`, returns `categories[]` with `id` and `label`. Match the user's category name against `label` in your code, ignoring case: the query endpoint's `label` filter is case-sensitive. Create a category only when none matches: [Create Category](https://dev.wix.com/docs/api-reference/business-solutions/blog/category/create-category), `POST https://www.wixapis.com/blog/v3/categories` with `{ "category": { "label": "Astronomy" } }`, read `category.id`. Create Category does not check for duplicates, and a second call with the same label makes a second category.

2. Tags: [Create Tag](https://dev.wix.com/docs/api-reference/business-solutions/blog/tags/create-tag), `POST https://www.wixapis.com/blog/v3/tags` with `{ "label": "night sky" }` (top level, no `tag` wrapper), returns `tag.id`. It returns the existing tag when the label already exists, so use it for every tag name the user gives, new or not.

3. Put the ids in the draft post's `categoryIds` and `tagIds` arrays: at most 10 categories and 30 tags per post.

### IMPORTANT NOTES:

- Never mock blog posts or media IDs - always use the APIs to import images and create posts
- Always read the full documentation of methods before implementation
- External images MUST be imported via Import File API before use in blog posts - direct external URLs will not work
- For 3rd-party app integrations, `memberId` is mandatory - get it from [List Members](https://dev.wix.com/docs/api-reference/crm/members-contacts/members/member-management/members/list-members), and if the site has no members yet, create one with [Create Member](https://dev.wix.com/docs/api-reference/crm/members-contacts/members/member-management/members/create-member) (see Part 0). Never substitute a contact id, a collaborator/contributor id, or a Wix user id for a `memberId`
- Use ONLY the file ID (without `wix:image://v1/` prefix) for both cover images and embedded images
- Rich content IMAGE nodes require both `width` and `height` properties in the `image` object
- Images with `"operationStatus": "PENDING"` from import can be used immediately in blog posts
- A new post is a draft unless the user asked to publish it; then set `publish: true` in the same create call
- For multiple posts, use Bulk Create Draft Posts API with `draftPosts` array
- When publishing, include `"fieldsets": ["URL"]` to get the post's URL in the response (`draftPost.url`)
- Handle image import failures gracefully - continue without images if import fails
- Provide meaningful `displayName` values during image import for better organization
- Use appropriate Ricos node types (PARAGRAPH, HEADING, LIST, etc.) for semantic content structure
- Consider batching image imports when creating multiple posts with many images

### CRITICAL RICOS JSON STRUCTURE RULES:

- **NEVER place TEXT nodes directly in BLOCKQUOTE, LIST_ITEM, or other container nodes**
- **ALL TEXT nodes MUST be wrapped in PARAGRAPH nodes within their parent containers**
- **BLOCKQUOTE nodes must contain PARAGRAPH nodes, which contain TEXT nodes**
- **LIST_ITEM nodes must contain PARAGRAPH nodes, which contain TEXT nodes**
- **Failure to follow proper nesting will result in parsing errors: "Expected a paragraph node but found TEXT"**
- **Always validate Ricos structure before sending to ensure TEXT nodes are properly nested**

### Report back

Once the create call returns 200, tell the user in a few lines: the post's title, whether it is a draft or published, its URL when it is published, how many images it has, and that you created an author member if Part 0 did. Leave the article itself out of the reply: it is on the site.

### Troubleshooting

| Error                                      | Cause                       | Solution                                                            |
| ------------------------------------------ | --------------------------- | ------------------------------------------------------------------- |
| "Missing post owner information"           | `memberId` not provided     | Add `draftPost.memberId` - see Part 0 for how to get one            |
| "memberIds ... do not exist"               | Invalid member ID           | The id is not a site member's id (e.g. a contact, contributor, or Wix user id). Re-resolve it with Part 0 |
| List Members returns `"total": 0`          | Site has no members yet     | Create the author member with Create Member - Part 0, step 2. Do not query contacts, contributors, or identity endpoints instead |
| "Expected a paragraph node but found TEXT" | Invalid Ricos structure     | Wrap TEXT nodes in PARAGRAPH nodes (see structure rules above)      |
| Image not displaying                       | Using external URL directly | Import image via Media Manager first, then use the returned file ID |
