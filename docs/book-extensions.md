# Making a book extension for Pier

A book extension adds a place to find and read books in Pier. It is one JavaScript file plus an
`index.json` that lists it. Pier runs the same file the same way on the Mac, Windows, iPhone,
Apple TV and Google TV.

This folder has everything you need:

| Where | What |
| --- | --- |
| `template/` | A starting point. Copy it. |
| `examples/gutenberg/` | A finished extension for Project Gutenberg (search, tags, settings, chapters, pictures). |
| `tools/pier-books.mjs` | Tries an extension on your computer the way Pier runs it. |

You need [Node.js](https://nodejs.org) 18 or newer to use the tester. Nothing else to install.

## The quick version

1. Copy `template/` to a new folder, say `my-books/`.
2. In `my-books/index.json`, set the `id`, `name` and `entry` (the file name).
3. In the `.js` file, fill in `search` and `content`. Everything else is optional.
4. Run `node tools/pier-books.mjs check my-books` until it says **Everything works.**
5. Put the folder online (see [Putting it online](#putting-it-online)) and add the link to
   `index.json` in Pier.

## The list: `index.json`

```json
{
  "type": "ebook",
  "name": "My Pier books",
  "plugins": [
    {
      "id": "my-source",
      "name": "My Source",
      "version": "1.0.0",
      "lang": "en",
      "nsfw": false,
      "description": "Books from example.com.",
      "site": "https://example.com",
      "icon": "https://example.com/icon.png",
      "entry": "my-source.js"
    }
  ]
}
```

- `type` must be `"ebook"` (`"book"`, `"books"` and `"novel"` work too). That is how Pier knows
  it is a book list and not a manga or video one.
- One list can hold many extensions. `"extensions"` works in place of `"plugins"`.
- `id`: lower case letters, numbers, dots and dashes. Never change it once people use it, or
  Pier treats it as a different extension.
- `version`: raise it every time you change the code. Pier uses it to see that an update exists.
- `entry`: the file name next to `index.json`, or a full `https://` address.
- `site` (optional): the source's home page. Pier shows it under the name.
- `icon`, `description`, `lang`, `nsfw` (optional): shown in the extension list. Set `nsfw: true`
  when the source has adult books.
- `format` (optional): if you add it, it must be `"harbor"`.
- `testQuery` (optional, list or extension level): the search the tester uses. It is ignored by
  the apps.

## The extension

An extension calls `harbor.register` (the object is called `harbor` in the code, because Pier is
based on Harbor) with an object of methods. Every method can be `async`.

```js
harbor.register({
  id: "my-source",          // the same id as in index.json
  name: "My Source",

  search(query, offset, tagId) {},   // required (or popular)
  content(chapterId) {},             // required

  popular(offset, tagId) {},         // optional: books to show before a search
  detail(bookId) {},                 // optional: more about one book
  chapters(bookId) {},               // optional: without it a book is one chapter
  tags() {},                         // optional: filters for browsing
  settings() {},                     // optional: choices the person can make
});
```

Pier refuses an extension that has neither `search` nor `popular`, or has no `content`. The
error says which one is missing.

### `search(query, offset, tagId)` and `popular(offset, tagId)`

Return an array of books. `offset` counts the books Pier has already shown: `0` for the first
page, then the number of books it has. Turn it into the site's own paging, for example
`page = Math.floor(offset / 20) + 1`. Return `[]` when there are no more; Pier stops asking.

`tagId` is one of your `tags()` ids when the person picked a filter, otherwise `undefined`.

### Books

Only `id` and `title` are required.

```js
{
  id: "345",                     // whatever lets detail() and chapters() find it again
  title: "Dracula",
  authors: ["Bram Stoker"],      // or author: "Bram Stoker"
  cover: "https://…/cover.jpg",  // a full http(s) address, or it is dropped
  description: "…",
  genres: ["Horror", "Gothic fiction"],
  year: 1897,
  status: "completed",           // or "ongoing", "hiatus"
  siteUrl: "https://…/345",      // a full http(s) address
  isbn: "9780141439846",         // optional: helps Pier find the right cover and details
}
```

Pier also reads `seriesTitle`, `altTitle`, `altTitles`, `originalLanguage`, `chapters` (a count),
`volumes`, `score`, `trendingScore`, `internalCover`, `anilistId`, `googleBooksId`, `openLibraryId`,
`wikidataId` and `isFanMade` (`true` hides that book). Send identifiers only when the site really
has them: Pier uses them to look up the book and a wrong one shows the wrong book.

Books without an `id` or `title` are skipped, the same `id` twice is shown once, and a list is cut
at 500 books.

### `detail(bookId)`

Return one book, or `null`. You only need it when search results leave things out (like the
description). Whatever `detail` gives is laid over what the list gave, so you can return only the
extra fields.

### `chapters(bookId)`

Return the chapters in reading order:

```js
[
  { id: "345/0", title: "Chapter I", chapter: "1", position: 0 },
  { id: "345/1", title: "Chapter II", chapter: "2", position: 1 },
]
```

- `id` is required: it is what `content()` gets.
- `position`: `0` is read first. Give it to every chapter or to none. With it, Pier keeps exactly
  that order. Without it, Pier sorts by `chapter` when every chapter has a number, and otherwise
  keeps your order.
- Books in parts: add `volume` (an id like `"1"`) and `volumeTitle` (`"Book One: 1805"`) to each
  chapter. You can also nest them: `[{ volume: "1", volumeTitle: "…", chapters: [ … ] }]`.
- Also read: `publishAt` (a date), `views`, `language`, `group`.

Without a `chapters` method the whole book is one chapter called "Read", whose id is the book's id.

### `content(chapterId)`

Return the chapter in any of these forms:

```js
return "Plain text.\n\nA blank line between paragraphs.";
return { text: "Plain text…" };
return { html: "<p>Some HTML…</p>", baseUrl: "https://site/chapter/1" };
return { text: "…", images: ["https://…/1.jpg", "https://…/2.jpg"] };
```

With `html`, Pier turns the HTML into text (paragraphs, line breaks, no scripts or menus) and
keeps the pictures in order. `baseUrl` (or `url`) is used to make picture addresses whole. Picture
addresses must end up as full `http(s)` addresses. If a picture needs a header to load, add
`imageHeaders: { Referer: "https://site/" }`.

An empty chapter is an error: "The extension sent nothing for this chapter."

### `tags()`

Filters for browsing. Return `[{ id, name, group? }]`. Pier passes the chosen `id` to `popular`
and `search` as `tagId`, one at a time. Make ids say what they are, like `genre:fantasy` or
`topic:horror`. These ids mean something to Pier; return them only if the site really supports
them:

```
status:ongoing  status:completed  status:hiatus
sort:popular    sort:chapters     sort:rating
```

### `settings()`

Choices the person can make for your extension. Return a list of fields:

```js
settings() {
  return [
    { key: "language", label: "Language", type: "select", defaultValue: "en",
      options: [{ value: "en", label: "English" }, { value: "fr", label: "French" }] },
    { key: "adult", label: "Show adult books", type: "toggle", defaultValue: false },
    { key: "apiKey", label: "API key", type: "text", isPassword: true,
      description: "From your account page on the site." },
  ];
}
```

Types are `text`, `select` and `toggle`. Read a value anywhere with `harbor.setting("language")`:
you get what the person chose, or your `defaultValue`. `harbor.settings()` gives all of them.
Pier reads the fields when the extension is added; after you change them, raise `version`.
The settings appear in Settings → Plugins on the Mac, Windows and Google TV, and on the extension's page on
iPhone and Apple TV.

## What `harbor` gives you

Extensions have no `fetch`, `document`, `window`, timers or storage. Use these instead.

### `await harbor.http(url, options)`

```js
const page = await harbor.http("https://site/books?page=2");
// page = { status: 200, ok: true, headers: { … }, body: "<html>…", url: "https://…" }

const data = await harbor.http("https://site/api/books", { responseType: "json" });
// data = the parsed JSON, or null when the answer was not JSON (a 404 page, for example)
```

Options: `method`, `headers`, `body` (a string), `responseType` (`"text"`, `"json"` or
`"base64"`), `timeoutMs` (up to 45 seconds), `redirect` (`"follow"`, `"manual"` or `"error"`).

Rules every app follows:

- Only `http` and `https`, and never local or private addresses (`localhost`, `192.168.x.x`, …).
- `Cookie` and `Authorization` headers are dropped. Put a key in the address or a custom header
  if the site allows that.
- An answer can be up to 8 MB.
- A non-200 answer is not an error. Check `page.ok` or `page.status` yourself.

### `await harbor.parseHtml(html)`

Always `await` it: on every app it gives a Promise.

```js
const doc = await harbor.parseHtml(page.body);
const links = doc.querySelectorAll("ul.chapters > li a");
links.map((a) => ({ id: a.attr("href"), title: a.text() }));
```

The page and every element have `querySelector(selector)` and `querySelectorAll(selector)` (which
gives a plain array, in page order). Elements also have `text()` (spaces tidied) and
`attr(name)` / `getAttribute(name)` (`null` when missing). There is no `innerHTML`: to keep a
chapter's HTML, cut it out of `page.body` yourself, like the Gutenberg example does.

Selectors that work everywhere: `tag`, `.class`, `#id`, `[attr]`, `[attr=value]`, `[attr*=value]`,
`[attr^=value]`, `[attr$=value]`, `[attr~=value]`, descendant (`div p`), child (`div > p`) and
lists (`h1, h2`). Pseudo-classes like `:first-child` or `:not()` do **not** work on the Mac.

Only the page's `<body>` is searched, so `title` or `meta` tags can't be read this way. Scripts,
styles and hidden elements are taken out first.

### `harbor.htmlToText(html, baseUrl?)`

Turns a piece of HTML into `{ text, images }`, the same way Pier reads `{ html }` content.
Handy for titles with tags in them.

### `harbor.setting(key)` and `harbor.settings()`

See [settings()](#settings).

### `harbor.log(...things)`

Writes a line to Pier's log (and to the tester's output). Keep secrets out of it.

### `await harbor.sleep(ms)`

Waits. Use it to be gentle with a site that limits requests.

## Trying it on your computer

```bash
node tools/pier-books.mjs check my-books
```

`check` reads `index.json` and runs each extension the way Pier does when you add it: it starts
it, reads its settings and tags, asks for popular books and a search, a second page, a book's
details, its chapters and the first chapter. Each step is a ✓ or a ✗ with the reason.

`try` runs one method and prints what Pier would get:

```bash
node tools/pier-books.mjs try examples/gutenberg search "dracula"
node tools/pier-books.mjs try examples/gutenberg popular 25 topic:horror
node tools/pier-books.mjs try examples/gutenberg detail 345
node tools/pier-books.mjs try examples/gutenberg chapters 345
node tools/pier-books.mjs try examples/gutenberg content 345/3
node tools/pier-books.mjs try examples/gutenberg popular 0 --set language=fr
```

If a folder has more than one extension, put its id after the folder:
`try my-books my-source search "dune"`.

The tester uses Pier's real book runtime and the Mac's selector rules (the strictest), so an
extension that works here works in the apps. Its copy of those comes from the `app` folder of the Pier repo; after
the runtime changes there, run `node tools/sync-from-pier.mjs`.

## Putting it online

The apps only add lists from a public `https://` address. They refuse `localhost` and home-network
addresses, so a file on your computer won't work.

The easy way is GitHub:

1. Make a public repository (for example `pier-books`) and put your folder in it.
2. The list's address is
   `https://raw.githubusercontent.com/<you>/pier-books/main/my-books/index.json`.
3. Keep `entry` as a plain file name. Pier finds it next to `index.json`.

Any static host works the same way (GitHub Pages, Cloudflare Pages, your own server with https).

To ship an update, change the code, raise `version` in `index.json` and push. Pier sees the new
version the next time it checks the list.

## Adding it in Pier

Copy the address of your `index.json`, then:

- **Mac, Windows and Google TV:** on the Books page, open Sources → Extensions, paste the address and add the
  extensions you want.
- **iPhone and iPad:** Manga → the options menu → Add extensions → Add from a link. Book extensions
  show up in Books.
- **Apple TV:** open Extensions on the TV, scan the code with your phone, paste the address there and
  press Send to TV.

Pier runs the extension once while adding it and refuses it with the reason if a required method
is missing or broken.

## Limits

- A whole extension file can be up to 2 MB.
- Keep each call under about 30 seconds. Long books are fine; just don't fetch hundreds of pages in
  one call.
- Books are read as text and pictures. Downloading whole EPUB or PDF files is not part of this
  format yet.
- Only add sources you are allowed to read. Public-domain libraries (Project Gutenberg,
  Wikisource) and sites with an open API are a good start.

## Good habits

- Ask the site's API for JSON when it has one: it breaks less often than reading web pages.
- Keep the same ids forever. People's reading progress is saved against them.
- Return `[]` instead of throwing when a search finds nothing.
- Throw an `Error` with a short, plain message when something is really wrong ("The site is
  down"). Pier shows it.
- Cache what you fetch for one book in a variable if every chapter would fetch the same page (the
  Gutenberg example keeps the last 3 books).

## Questions

Ask in [PIER Community on Discord](https://discord.gg/XyCFpTjRcE), in the extensions channel.
