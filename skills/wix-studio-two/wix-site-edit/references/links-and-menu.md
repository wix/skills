# Links and the Menu

## Links

| Link | Shape |
| --- | --- |
| Web page | `{"type":"ExternalLink","id":"dataItem-…","url":"https://…","target":"_blank"}`; the save adds `"rel": ["noreferrer", "noopener"]`, which is harmless. |
| Email | `{"type":"EmailLink","id":"dataItem-…","recipient":"a@b.c","subject":"…"}` |
| Phone | `{"type":"PhoneLink","id":"dataItem-…","phoneNumber":"+1…"}` |
| Another page | `{"target":"_self","href":"/<page route>"}` |
| Popup | `{"target":"_self","href":"/<page route>?popup=<popup slug>"}`, as the export writes it: the route of the page the link sits on (`/` for Home), and the popup’s folder name in `src/popups/` ([Popups](popups.md)); the save finds the popup by it |
| Section on a page | `{"type":"AnchorLink","pageId":"<page id>","anchorDataId":"anchors-…","anchorName":"…"}`, with `pageId` and `anchorDataId` from the latest export, plus the anchor in that page’s `unmapped.json` |
| Section on a page added in this import | that page’s route; add the `AnchorLink` after the next export |

- Use any link shape as a Button’s `link`; these links render as `https://`, `mailto:` and `tel:`.
- Give a `Link` prop a relative `href` only when it is a page route in the site (`/` for Home), since the import refuses any other, including one with `#` (`/#newsletter`); write a full `https://` URL for anything else.
- Declare a Section’s anchor in its page’s `unmapped.json` as `components.<sectionId>.anchors`: `{"type":"AnchorInfo","id":"anchors-…","name":"…"}` (as in `examples/section.unmapped.json`).
- Declare the anchors of the Sections you plan to link before you write header and menu links.
- Link only to the anchors of Sections that are in the page.
- Write ids with a `#` prefix (`"pageId": "#c1dmp"`) or without it; both forms are accepted.
- Put a link inside rich text as `<a href="…">label</a>` in `html` (with `target` / `rel` when needed); `href` takes the same forms as a Button link. A link with no `href` (for example an anchor) is written as `<a data-link="{…link…}">`, the link's JSON escaped; keep it as the export wrote it.
- Write a list inside rich text as `<ul><li><p>…</p></li></ul>`; one WRichText may hold several `<p>`.

## Menu

A native Menu is a horizontal navbar on desktop and a hamburger on mobile.
For a footer column that lists the site's pages, add another Menu on `CUSTOM_MAIN_MENU.items`, with `--preset: verticalNavbar` in `style.css`.

- Copy the structure and icon data from `examples/menu/menu.jsx`.
- Keep the `animatedIcon` `svg(…)` values as the example has them; without them the save succeeds, but the mobile menu button shows no icon.
- Put the items in `src/global/menus/CUSTOM_MAIN_MENU.json` as `{ label, link }` entries shaped as in `examples/menu/menu-items.json`. Link a page by route (`{"target":"_self","href":"/<page route>"}`), another site by its full URL (`{"target":"_self","href":"https://…"}`; a menu item with the `ExternalLink` shape shows as plain text), and a Section with an `AnchorLink`; for a page added in the same import, link the page by route.
- In that file, ids keep the `#` prefix (`"pageId": "#c1dmp"`, `"anchorDataId": "#anchors-…"`).
- Size a Menu in a Stack with the Stack child units in [layout](layout.md).
- Use `max-content` for a Menu that should hug its contents in a Grid.
- Paint its navbar (for example `--menu-items-column-gap: 28px`, `background`) and items (`font`, `color`) with their [inner-part selectors](style.md#selectors) from the Menu's CSS Defaults.
- The server drops a property the Menu does not have (for example `--gap`); export the site again and compare the Menu's rules to see what it kept.
- In a row Stack, the edit canvas may draw the Menu vertically; preview and the live site show one row.
