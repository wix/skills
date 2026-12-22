---
name: "Look Up Keyword Search Volume and Competition for a Wix Site"
description: "Look up how often people search for a keyword and how much advertisers compete for it, through the public Keyword Metrics API: monthly search volume and a 0 to 100 advertising-competition index for up to 10 keywords per call, for a chosen country. Use it whenever the user asks how popular, searched, or competitive a keyword or phrase is, wants to compare candidate keywords, or wants to pick which keyword a page, product, or blog post should target based on search demand. The API returns search-demand numbers only: it does not suggest new keywords or Google Ads keyword themes (for those, use Get AI Campaign Suggestions) and does not change the site."
---

# Look Up Keyword Search Volume and Competition for a Wix Site

The **Keyword Metrics API** returns, for each keyword you pass:

- **Search volume**: the average number of monthly searches in one country.
- **Competition**: an index from 0 to 100 of how much advertisers bid on the
  keyword in Google Ads. It is not organic ranking difficulty: say "advertiser
  competition", never "SEO difficulty" or "how hard it is to rank".

Values are estimates from third-party keyword data. The API reads nothing from
the site and writes nothing to it, so no confirmation is needed before calling
it.

The API selects the site from the caller's authorization context and takes no
site ID. Use the site already selected in the environment. If none is selected,
list the available sites. Select the only site automatically; if several are
available, ask the user to choose by name. Never invent a site ID or ask the
user to type one.

Reference: [Keyword Metrics API](https://dev.wix.com/docs/api-reference/business-management/seo/keyword-metrics-v1/introduction).

## Before the call

1. **Get the keywords.** Use the exact words the user gave. When the user asks
   to compare options for a page but names none, ask which keywords to check, in
   one question. Do not invent keywords and present their numbers as if the user
   had asked for them.
2. **Get the country.** Use the country the user names, as a 2-letter ISO
   3166-1 alpha-2 code (`DE` for Germany, `GB` for the United Kingdom). When the
   user names none, leave `location` out: the API uses `US`. Say in the answer
   that the numbers are for the United States.
3. **Batch.** One call takes up to 10 keywords. Each call counts toward a daily
   limit per user, whatever the number of keywords in it, so put up to 10
   keywords in every call. Never send one call per keyword. For more than 10
   keywords, send them in groups of 10.
   Before batching, drop duplicate keywords, comparing them without case and
   extra spaces (`Vegan Bakery` and `vegan  bakery` are the same keyword), so a
   repeat does not use up one of the 10 slots. Show each keyword once in the
   answer.

## Look up the metrics

`POST https://www.wixapis.com/seo/keywords/v1/keyword-metrics/lookup`

```json
{
  "keywords": ["vegan bakery", "buy laptop"],
  "location": "DE"
}
```

Each keyword can have up to 80 characters and up to 10 words.

Response:

```json
{
  "keywordMetrics": [
    { "keyword": "vegan bakery", "searchVolume": 1000, "competition": 8 },
    { "keyword": "buy laptop", "searchVolume": 210, "competition": 100 }
  ]
}
```

- `keywordMetrics[i]` is the result for `keywords[i]`: one result per keyword,
  in request order. `keyword` repeats the keyword exactly as it was sent.
- Read `keywordMetrics[].searchVolume` and `keywordMetrics[].competition` for
  the answer.
- A result that has only `keyword`, with `searchVolume` and `competition`
  left out (for example `{ "keyword": "vegan cake delivery" }`), means there is
  no data for that keyword in that country. Report it as "no data". Never report it as 0 searches.

## Present the result

Show a table with one row per keyword, in the order the user gave them:
keyword, monthly searches, advertiser competition (0 to 100). Name the country.
When the user is choosing between keywords, point out which one has the most
searches and how its competition compares, and leave the choice to the user.

## Errors

| Response | Meaning | What to do |
|---|---|---|
| 400 `KEYWORD_TOO_MANY_WORDS` | A keyword has more than 10 words; the error description names it | Tell the user which keyword is too long and ask for a shorter phrase |
| 400 `UNSUPPORTED_LOCATION` | No keyword data for that country | Tell the user the country isn't supported and offer `US` |
| 400 on `keywords` | No keywords, an empty keyword, more than 10 keywords, or a keyword over 80 characters | Fix the request: split into groups of 10, drop empty keywords |
| 429 | The user's daily limit for keyword lookups is used up | Stop. Tell the user the daily limit is reached and to try again tomorrow. Do not retry |
| 503 `PROVIDER_UNAVAILABLE` | The keyword data providers couldn't be reached | Retry once. If it fails again, tell the user keyword data is unavailable right now |
| 403 | The caller lacks the SEO permission on this site | Stop after the first 403 and say the SEO permission is missing. Do not retry with other sites or paths |

A failed call returns no results for any keyword in it.
