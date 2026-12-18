// My Source for Harbor. Copy this folder, rename things, and fill in the parts marked TODO.
// The guide is docs/book-extensions.md. Try it with:
//   node tools/harbor-books.mjs check template
//
// An extension has no fetch, no DOM and no storage. Everything goes through `harbor`:
//   await harbor.http(url, options)     -> { status, ok, headers, body, url }
//   await harbor.http(url, { responseType: "json" }) -> the parsed JSON, or null
//   await harbor.parseHtml(html)        -> a page you can querySelector / querySelectorAll
//   harbor.htmlToText(html).text        -> readable text from a bit of HTML
//   harbor.setting(key)                 -> what the person chose in your settings()
//   harbor.log(...)                     -> a line in Harbor's log

const SITE = "https://example.com"; // TODO: the site you read books from
const PAGE_SIZE = 20; // TODO: how many books the site lists per page

// Turns one book from the site into what Harbor shows. Only id and title are required.
function toBook(item) {
  return {
    id: String(item.id), // anything that lets detail() and chapters() find the book again
    title: item.title,
    authors: item.authors || [],
    cover: item.coverUrl, // a full https:// address
    description: item.summary,
    genres: item.genres || [],
    status: item.finished ? "completed" : "ongoing",
    siteUrl: `${SITE}/books/${item.id}`,
  };
}

harbor.register({
  id: "my-source", // TODO: must match "id" in index.json
  name: "My Source",

  // Optional: choices shown in the extension's settings. Read them with harbor.setting("language").
  settings() {
    return [
      {
        key: "language",
        label: "Language",
        type: "select",
        defaultValue: "en",
        options: [
          { value: "en", label: "English" },
          { value: "es", label: "Spanish" },
        ],
      },
    ];
  },

  // Optional: filters the browse screen offers. The id comes back as tagId below.
  async tags() {
    return [
      { id: "genre:fantasy", name: "Fantasy", group: "Genre" },
      { id: "genre:mystery", name: "Mystery", group: "Genre" },
    ];
  },

  // Books to show before anyone searches. offset counts the books already shown: 0, then 20, 40...
  async popular(offset, tagId) {
    const page = Math.floor(offset / PAGE_SIZE) + 1;
    const genre = tagId && tagId.startsWith("genre:") ? `&genre=${encodeURIComponent(tagId.slice(6))}` : "";
    // TODO: the site's own address for its popular list
    const found = await harbor.http(`${SITE}/api/popular?page=${page}&lang=${harbor.setting("language")}${genre}`, {
      responseType: "json",
    });
    return found ? found.books.map(toBook) : [];
  },

  // Return [] when there are no more results; Harbor stops asking.
  async search(query, offset, tagId) {
    const page = Math.floor(offset / PAGE_SIZE) + 1;
    // TODO: the site's search address
    const found = await harbor.http(`${SITE}/api/search?q=${encodeURIComponent(query)}&page=${page}`, {
      responseType: "json",
    });
    return found ? found.books.map(toBook) : [];
  },

  // Optional: more about one book. Without it Harbor uses what popular() or search() gave.
  async detail(id) {
    const found = await harbor.http(`${SITE}/api/books/${encodeURIComponent(id)}`, { responseType: "json" });
    return found ? toBook(found) : null;
  },

  // Optional: the chapters of one book, first to last. Without it the book is one chapter.
  // This one reads a web page instead of JSON, to show harbor.parseHtml.
  async chapters(id) {
    const page = await harbor.http(`${SITE}/books/${encodeURIComponent(id)}`);
    const doc = await harbor.parseHtml(page.body);
    return doc.querySelectorAll(".chapter-list a").map((link, i) => ({
      id: link.attr("href"), // anything that lets content() find the chapter
      title: link.text(),
      chapter: String(i + 1),
      position: i, // 0 is read first
    }));
  },

  // The chapter itself: plain text, { text }, or { html } that Harbor turns into text and pictures.
  async content(chapterId) {
    const url = new URL(chapterId, SITE).href;
    const page = await harbor.http(url);
    const doc = await harbor.parseHtml(page.body);
    const paragraphs = doc.querySelectorAll(".chapter-text p").map((p) => p.text());
    return { text: paragraphs.join("\n\n") };
  },
});
