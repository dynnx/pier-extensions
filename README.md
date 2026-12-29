# Pier extensions

Make your own book sources for [Pier](https://github.com/dynnx/pier). You write one JavaScript file and a small `index.json`, and it works in Pier on the Mac, Windows, iPhone, iPad, Apple TV and Google TV.

- **How to make one:** [docs/book-extensions.md](docs/book-extensions.md)
- **Start here:** copy [template/](template/)
- **A finished one to learn from:** [examples/gutenberg/](examples/gutenberg/) reads Project Gutenberg's free books, with chapters, pictures, topics and a language setting

## Try one on your computer

You need [Node.js](https://nodejs.org) 18 or newer and nothing else.

```bash
git clone https://github.com/dynnx/pier-extensions.git
cd pier-extensions
node tools/pier-books.mjs check examples/gutenberg
node tools/pier-books.mjs try examples/gutenberg search "sherlock holmes"
```

## Add one to Pier

Put your folder somewhere public over https (a GitHub repository works), then paste the address of its `index.json` into Pier. The steps for each device are in [Adding it in Pier](docs/book-extensions.md#adding-it-in-pier).

To try the Project Gutenberg example, paste this:

```
https://raw.githubusercontent.com/dynnx/pier-extensions/main/examples/gutenberg/index.json
```

Only add sources you are allowed to read. Pier hosts no books and comes with no extensions.

## Share yours or get help

Post it in the extensions channel of [PIER Community on Discord](https://discord.gg/XyCFpTjRcE), or [open an issue](https://github.com/dynnx/pier-extensions/issues).

## Keeping the tester in step

`tools/lib/` holds copies of the code Pier runs extensions with. After that code changes in [Pier](https://github.com/dynnx/pier) (its `app` folder), run `node tools/sync-from-pier.mjs path/to/pier/app`.

## License

[MIT](LICENSE). Pier is its own app, based on [Harbor](https://github.com/HarborCommunity/Harbor)'s open source code. It is not the official Harbor.
