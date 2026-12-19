// Project Gutenberg for Pier: over 70,000 free public-domain books.
// Lists and book details come from Project Gutenberg's own catalog feeds (OPDS, a kind of XML). Each
// book is one HTML page on gutenberg.org, which this splits into chapters at its headings.

const SITE = "https://www.gutenberg.org";
const PAGE_SIZE = 25; // the catalog always sends 25 books a page
const TOPICS = [
  ["fiction", "Fiction"],
  ["adventure", "Adventure"],
  ["mystery", "Mystery"],
  ["detective", "Detective"],
  ["horror", "Horror"],
  ["science fiction", "Science fiction"],
  ["fantasy", "Fantasy"],
  ["love stories", "Romance"],
  ["poetry", "Poetry"],
  ["drama", "Plays"],
  ["children", "Children"],
  ["history", "History"],
  ["philosophy", "Philosophy"],
];

// ---- Reading the catalog's XML --------------------------------------------------------------------

function unescapeXml(text) {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");
}

// Each book in a feed is an <entry> whose <id> ends in /ebooks/<number>.opds.
function bookEntries(xml) {
  return xml
    .split("<entry>")
    .slice(1)
    .map((entry) => entry.split("</entry>")[0])
    .filter((entry) => /\/ebooks\/\d+\.opds<\/id>/.test(entry));
}

function field(entry, name) {
  const found = entry.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
  return found ? unescapeXml(found[1]).trim() : "";
}

// "Stoker, Bram, 1847-1912" -> "Bram Stoker", "Tolstoy, Leo, graf, 1828-1910" -> "Leo Tolstoy"
function personName(name) {
  const parts = String(name || "")
    .replace(/,\s*(\d{3,4}\??|BCE?|-)[^,]*$/i, "")
    .split(", ");
  // Anything after the given name is a title such as "graf" or "Sir", which Pier does not need.
  return parts.length >= 2 ? `${parts[1]} ${parts[0]}` : parts[0];
}

function bookFrom(entry, knownId) {
  const id = knownId || entry.match(/\/ebooks\/(\d+)\.opds<\/id>/)[1];
  const author = field(entry, "content");
  return {
    id,
    title: field(entry, "title"),
    authors: author && !/downloads$/i.test(author) ? [author] : [],
    cover: `${SITE}/cache/epub/${id}/pg${id}.cover.medium.jpg`,
    status: "completed",
    siteUrl: `${SITE}/ebooks/${id}`,
  };
}

// ---- Lists ----------------------------------------------------------------------------------------

// Pier asks for books from `offset` on; the catalog counts from 1 with start_index.
async function list(offset, query, tagId) {
  const terms = [query.trim()];
  if (tagId && tagId.startsWith("topic:")) terms.push(`s.${tagId.slice(6)}`);
  const language = harbor.setting("language");
  if (language) terms.push(`l.${language}`);
  const params = [`start_index=${offset + 1}`];
  const text = terms.filter(Boolean).join(" ");
  if (text) params.push(`query=${encodeURIComponent(text)}`);
  // Without search words the list is ordered by downloads, which makes it the popular list.
  if (!query.trim()) params.push("sort_order=downloads");

  const answer = await harbor.http(`${SITE}/ebooks/search.opds/?${params.join("&")}`);
  if (!answer.ok) throw new Error(`Project Gutenberg answered ${answer.status}`);
  return bookEntries(answer.body).map((entry) => bookFrom(entry));
}

// The book's own feed has the summary, subjects and language that search results leave out.
async function bookDetail(id) {
  const answer = await harbor.http(`${SITE}/ebooks/${encodeURIComponent(id)}.opds`);
  if (answer.status === 404) return null;
  if (!answer.ok) throw new Error(`Project Gutenberg answered ${answer.status}`);
  // A book's own feed lists the book first (its entries carry urn: ids, not .opds addresses).
  const entry = answer.body.split("<entry>")[1];
  if (!entry) return null;
  const about = {};
  for (const [, html] of entry.matchAll(/<p>([\s\S]*?)<\/p>/g)) {
    const line = harbor.htmlToText(html).text.replace(/\s+/g, " ").trim();
    const found = line.match(/^([A-Za-z .]+?):\s*(.*)$/);
    if (found) (about[found[1].toLowerCase()] = about[found[1].toLowerCase()] || []).push(found[2]);
  }
  const subjects = (about.subject || []).map((s) => s.split(" -- ")[0].trim());
  return {
    ...bookFrom(entry, id),
    authors: (about.author || []).map(personName),
    description: ((about.summary || [])[0] || "").replace(/\s*\(This is an automatically generated summary\.\)$/, ""),
    // Gutenberg's "Language" is this edition's, not the book's original language, so it is left out.
    genres: subjects.filter((s, i) => s && subjects.indexOf(s) === i).slice(0, 8),
  };
}

// ---- Reading --------------------------------------------------------------------------------------

const pages = new Map(); // the last few books, so each chapter does not fetch the whole book again

async function bookPage(id) {
  if (!/^\d+$/.test(id)) throw new Error(`Not a Gutenberg book: ${id}`);
  if (pages.has(id)) return pages.get(id);
  const url = `${SITE}/cache/epub/${id}/pg${id}-images.html`;
  const answer = await harbor.http(url, { timeoutMs: 45000 });
  if (!answer.ok) throw new Error(`Project Gutenberg answered ${answer.status}`);
  const book = { url, sections: splitBook(answer.body) };
  pages.set(id, book);
  if (pages.size > 3) pages.delete(pages.keys().next().value);
  return book;
}

// Only the book itself: Gutenberg wraps it in a licence header and footer.
function bookBody(html) {
  let start = html.search(/\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG/i);
  if (start >= 0) {
    const close = html.indexOf("</div>", start);
    start = close >= 0 && close - start < 400 ? close + 6 : html.indexOf("***", start + 10) + 3;
  }
  let end = html.search(/<div[^>]*id="pg-end-separator"|\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG/i);
  if (end < 0) end = html.length;
  return html.slice(Math.max(start, 0), end);
}

const words = (html) => html.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;
const links = (html) => (html.match(/<a\s[^>]*href=/gi) || []).length;
// A table of contents is mostly links to the rest of the page.
const isContents = (title, html) => /^(table of )?contents\.?$/i.test(title) || (links(html) >= 10 && words(html) < links(html) * 8);

const NAMED = /^(chapter|book|part|volume|vol\.|letter|stave|canto|act|scene|section|epilogue|prologue|preface|introduction|appendix)\b/i;
const VOLUME = /^(book|part|volume|vol\.|(first |second |third )?epilogue)\b/i;

// Headings often hold a printed page number ({ix}, [Pg 12]) or a picture with its caption before the
// real title, so the title starts at the line that names the chapter when there is one.
function headingText(html) {
  const cleaned = html.replace(/<span[^>]*class="[^"]*pagenum[^"]*"[^>]*>[\s\S]*?<\/span>/gi, "");
  let lines = harbor
    .htmlToText(cleaned)
    .text.split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !/^[{[]\s*(pg|page)?\s*[\divxlc]+\s*[}\]]$/i.test(line));
  const named = lines.findIndex((line) => NAMED.test(line));
  if (named > 0) lines = lines.slice(named);
  if (!lines.length) {
    const alt = cleaned.match(/<img[^>]*\salt="([^"]+)"/i);
    if (alt) lines = [harbor.htmlToText(alt[1]).text.trim()];
  }
  return lines.join(" — ").replace(/\.$/, "");
}

// Splits the book at its headings. The level used most often holds the chapters. Volumes (BOOK ONE,
// PART II...) are either a level above it that appears more than once, or headings at the chapter
// level whose names say they are books or parts.
function splitBook(html) {
  const body = bookBody(html);
  const headings = [];
  const pattern = /<h([1-4])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi;
  for (let m; (m = pattern.exec(body)); ) {
    const title = headingText(m[2]);
    if (title) headings.push({ level: Number(m[1]), at: m.index, title });
  }
  const count = [0, 0, 0, 0, 0];
  for (const h of headings) count[h.level]++;
  let chapterLevel = 0;
  for (let level = 1; level <= 4; level++) if (count[level] >= 2 && count[level] > count[chapterLevel]) chapterLevel = level;
  if (!chapterLevel) return byLength(body);

  let volumeLevel = 0;
  for (let level = chapterLevel - 1; level >= 1; level--) if (count[level] >= 2 && count[level] < count[chapterLevel]) volumeLevel = level;
  const marks = headings.filter((h) => h.level === chapterLevel || h.level === volumeLevel);
  if (!volumeLevel) {
    const named = marks.filter((h) => VOLUME.test(h.title));
    if (named.length >= 2 && named.length * 2 < marks.length) for (const h of named) h.volume = true;
  } else for (const h of marks) h.volume = h.level === volumeLevel;

  const sections = [];
  const opening = body.slice(0, marks.length ? marks[0].at : body.length);
  if (words(opening) > 150 && !isContents("", opening)) sections.push({ title: "Opening", html: opening });
  let volume = null;
  let volumes = 0;
  marks.forEach((mark, i) => {
    const html = body.slice(mark.at, i + 1 < marks.length ? marks[i + 1].at : body.length);
    if (isContents(mark.title, html)) return;
    if (mark.volume) {
      volume = { id: String(++volumes), title: mark.title };
      // Text right under a volume heading, before its first chapter, is kept as its own section.
      if (words(html) - words(mark.title) < 150) return;
    }
    if (words(html) < 40) return; // a heading with almost nothing under it, like a title page
    sections.push({ title: mark.title, html, volume });
  });
  return sections.length ? sections : byLength(body);
}

// A book with no usable headings is read in parts of about 8,000 words, cut between paragraphs.
function byLength(body) {
  const sections = [];
  let rest = body;
  while (rest) {
    let cut = rest.length;
    if (words(rest) > 9000) {
      const near = rest.indexOf("</p>", 60000);
      cut = near < 0 ? rest.length : near + 4;
    }
    sections.push({ title: `Part ${sections.length + 1}`, html: rest.slice(0, cut) });
    rest = rest.slice(cut);
  }
  return sections;
}

// ---- The extension --------------------------------------------------------------------------------

harbor.register({
  id: "gutenberg",
  name: "Project Gutenberg",

  settings() {
    return [
      {
        key: "language",
        label: "Language",
        type: "select",
        defaultValue: "en",
        options: [
          { value: "", label: "Any language" },
          { value: "en", label: "English" },
          { value: "fr", label: "French" },
          { value: "de", label: "German" },
          { value: "es", label: "Spanish" },
          { value: "it", label: "Italian" },
          { value: "pt", label: "Portuguese" },
          { value: "nl", label: "Dutch" },
          { value: "fi", label: "Finnish" },
        ],
      },
    ];
  },

  async tags() {
    return TOPICS.map(([id, name]) => ({ id: `topic:${id}`, name, group: "Topic" }));
  },

  popular(offset, tagId) {
    return list(offset, "", tagId);
  },

  search(query, offset, tagId) {
    return list(offset, query, tagId);
  },

  detail(id) {
    return bookDetail(id);
  },

  async chapters(id) {
    const { sections } = await bookPage(id);
    return sections.map((section, i) => ({
      id: `${id}/${i}`,
      title: section.title,
      chapter: String(i + 1),
      position: i,
      volume: section.volume ? section.volume.id : undefined,
      volumeTitle: section.volume ? section.volume.title : undefined,
    }));
  },

  async content(chapterId) {
    const [id, index] = chapterId.split("/");
    const { url, sections } = await bookPage(id);
    const section = sections[Number(index)];
    if (!section) throw new Error("This chapter is no longer in the book.");
    // Pier turns the HTML into text and keeps its pictures; baseUrl makes their addresses whole.
    return { html: section.html, baseUrl: url };
  },
});
