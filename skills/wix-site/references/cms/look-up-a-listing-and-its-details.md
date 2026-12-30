---
name: "Look Up a Listing and Its Details"
description: End-to-end visitor flow for the pages a site makes from its own Wix CMS collections — a job opening, a property for sale, a room or space to rent, a course, a project, a team member, a pet for adoption, or anything else that is not a store product, bookable service, Wix Events event or menu dish. Covers finding the page site search does not return, reading its price, size, dates, requirements or description, listing what the site has of that kind, and saying so when the site has no such thing.
---
# RECIPE: Look Up a Listing and Its Details

## When to use this recipe

- "How much is the Velvet Room for an evening, and how many guests does it hold?"
- "What are the requirements for the full stack job?"
- "Which dogs can I adopt now?"
- "How big is the house on 5th Avenue, and what does it cost?"

Not for a store product, a bookable service, a Wix Events event or a menu dish: each has its own recipe. Come here when that recipe found nothing and the site has pages like these.

## Decision tree

- **Every request** → STEP 1. It gives no paths → the site has no such pages: answer from the search results.
- **A named thing** → STEP 2 with words of its name, then answer.
- **"Which … do you have?"** → STEP 2 with `WORDS = []`, then answer.
- **`found: 0`** → read `titles`. One of them is what the visitor means, in other words or another language → STEP 2 with its words. None is → try the other paths once, then say the site doesn't show it.
- **`details: null`** → run STEP 2 once more with other `COLLECTIONS` guesses. Still `null` → give the visitor the `url`, and say the details are on that page. Don't look for another way to read it.

---

## STEP 1: Get the paths

Call `SearchInSite` once, with the name of the thing. Its answer starts with the paths of these pages, such as `/spaces` and `/careers`. The search results themselves do not cover the pages (verified 2026-12-30).

Pick every path that could hold the thing, and when you are not sure, take them all. A dinner can be under `/experiences`, not `/restaurant`.

---

## STEP 2: Find the page and read its details

Call `GenerateVisitorToken` once and reuse it. Then run this with `ExecuteWixAPI`. Change only the first three lines.

```js
async () => {
  const PATHS = ['/spaces'];             // from STEP 1
  const WORDS = ['velvet'];              // one or two words of its name; [] lists everything
  const COLLECTIONS = ['Rooms', 'Venues']; // your guesses: what the pages are about, in English, plural

  const post = async (path, body) => {
    const res = await wix.request({ method: 'POST', url: `https://www.wixapis.com/${path}`, body });
    return res.data ?? res;
  };

  const pages = [];
  for (const prefix of PATHS) {
    let cursor;
    do {
      const list = await post('ricos/v1/site-context/dynamic-item-pages/list', { prefix, paging: { limit: 100, ...(cursor && { cursor }) } });
      pages.push(...list.items);         // the pages are in `items`
      cursor = list.pagingMetadata?.hasNext ? list.pagingMetadata.cursors.next : undefined;
    } while (cursor && pages.length < 2000);
  }
  const found = pages.filter((page) => WORDS.every((word) => `${page.title} ${page.path}`.toLowerCase().includes(word.toLowerCase())));
  if (!found.length) return { found: 0, titles: pages.slice(0, 200).map((page) => page.title) };

  const names = new Set([...COLLECTIONS, 'Import1', 'Import2', 'Items']);
  for (const path of PATHS) {
    const parts = path.split('/')[1].replace(/^copy-of-|-\d+$/g, '').split('-').filter(Boolean).map((part) => part[0].toUpperCase() + part.slice(1));
    for (const name of [parts.join(''), ...parts]) [name, name.replace(/s$/, ''), name.replace(/s?$/, 's')].forEach((n) => names.add(n));
  }
  const shown = found.slice(0, 30);
  const idOf = (page) => page.id.split('_').pop(); // the id of the item behind the page
  const max = shown.length > 3 ? 300 : 3000;
  const text = (value) => {
    if (typeof value === 'string') return /^(wix:|https?:\/\/static)/.test(value) ? undefined : value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
    if (value?.nodes) return JSON.stringify(value.nodes).match(/"text":"(?:[^"\\]|\\.)*"/g)?.map((t) => JSON.parse(t.slice(7))).join(' ').slice(0, max);
    return value?.formatted ?? value?.$date ?? (JSON.stringify(value ?? null).length < 300 ? value : undefined);
  };
  const details = {};
  await Promise.all([...names].map(async (dataCollectionId) => {
    try {
      const { dataItems } = await post('wix-data/v2/items/query', { dataCollectionId, query: { filter: { _id: { $in: shown.map(idOf) } } } });
      for (const { id, data } of dataItems) details[id] = Object.fromEntries(Object.entries(data).filter(([key]) => !/^(_|link-)/.test(key)).map(([key, value]) => [key, text(value)]));
    } catch { /* no collection with this name, or not open to visitors */ }
  }));
  return { found: found.length, items: shown.map((page) => ({ title: page.title, url: page.url, details: details[idOf(page)] ?? null })) };
}
```

→ `{ "found": 1, "items": [{ "title": "Velvet Room", "url": "https://…/spaces/velvet-room", "details": { "capacity": 80, "pricePerEvening": 950, "description": "…" } }] }` (verified 2026-12-30)

- A visitor can't list the collections: that is a `403`. The script tries your guesses, the words of the path and the names Wix gives by default, and skips the wrong ones.
- Other guesses for a `details: null`: `Positions` and `Openings` for `/careers`, for example.

---

## Answering

- **Only what has a page.** A collection can hold items the owner has not put on the site. The script reads only items that have a page. Don't query the collection in another way, and if a tool result shows such an item, don't mention it.
- Leave out what is not for a visitor, such as internal ids and the staff's own email addresses.
- Give a price as the site stores it. When there is no currency next to it, don't add one.
- Give the page's `url` exactly as returned, so the visitor can go on from there.
- To apply, reserve or ask about it, the visitor uses that page, the site's form, or the contact details from `GetBusinessDetails`.

---

## Common errors and how to avoid them

| Answer | Cause | Fix |
|---|---|---|
| The page list looks empty | The code read `pages` or `results` | The pages are in `items` |
| `400` "prefix must not be empty" | No `prefix` in the page list call | One path from STEP 1 per call |
| `404` `WDE0025` "collection does not exist" | A wrong collection name | Expected for a guess. The script skips it |
| `403` on `dynamic-pages/list` or on the collections | A visitor can't list them | Take the paths from `SearchInSite`; a new token doesn't help |

---

## References

- [List Dynamic Item Pages](https://dev.wix.com/docs/api-reference/assets/rich-content/site-context-v1/list-dynamic-item-pages) · [Query Data Items](https://dev.wix.com/docs/api-reference/business-solutions/cms/data-items/query-data-items)
