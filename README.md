# Harbor extensions

Make your own book sources for Harbor. One JavaScript file and a small `index.json`, and it works in
Harbor on the Mac, iPhone, iPad, Apple TV and Google TV.

- **How to make one:** [docs/book-extensions.md](docs/book-extensions.md)
- **Start here:** copy [template/](template/)
- **A finished one to learn from:** [examples/gutenberg/](examples/gutenberg/) (Project Gutenberg's
  70,000+ free books, with chapters, pictures, topics and a language setting)

## Try one

```bash
node tools/harbor-books.mjs check examples/gutenberg
node tools/harbor-books.mjs try examples/gutenberg search "sherlock holmes"
```

Needs Node.js 18 or newer, nothing else.

## Add one to Harbor

Put the folder somewhere public over https (a GitHub repository works), then paste the address of
its `index.json` into Harbor:

- Mac and Google TV: eBook → Sources → Extensions
- iPhone, iPad and Apple TV: Manga → Extensions

## Keeping the tester in step

`tools/lib/` holds copies of Harbor's book runtime and HTML rules. After they change in HarborMac,
run `node tools/sync-from-harbor.mjs`.
