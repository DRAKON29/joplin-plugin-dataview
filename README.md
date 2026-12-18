# Dataview for Joplin

[English](README.md) | [Русский](README.ru.md)

Dynamic **Dataview-style queries** for [Joplin](https://joplinapp.org) — works on **Desktop and Mobile (Android)**, fully offline.

```
TABLE status, budget, deadline
FROM "Projects"
WHERE status = "active" AND budget > 50
SORT budget DESC
LIMIT 10
```

The block above renders into a live table right inside the note viewer, refreshing automatically.

**Powered by the Obsidian Dataview query engine** — the DQL grammar, expression evaluator and function library are vendored from [blacksmithgu/obsidian-dataview](https://github.com/blacksmithgu/obsidian-dataview) (MIT) and adapted for Joplin. See [src/dataview-core/README.md](src/dataview-core/README.md).

## Features

- **Query types**: `TABLE` (`WITHOUT ID`, `AS` aliases, computed columns, `GROUP BY` sections), `LIST` (with format expression), `TASK` (checklists from all notes + Joplin todos, **interactive checkboxes** — click to complete in the source note), `CALENDAR` (current month).
- **Sources**: `FROM "notebook/path"`, `FROM #tag` (incl. nested), `FROM [[note]]` (incoming/outgoing links), combinations `&` `|` and negation.
- **Metadata**: YAML frontmatter, inline fields `key:: value` (body, list and checkbox items, bracket form `[key:: value]`), inline `#tags`.*
- **Implicit fields**: `file.name/title/id/created/updated/folder/path/link/tags/etags/inlinks/outlinks`.
- **Expressions**: full Dataview syntax — literals, comparisons, `and/or/not`, `contains()`, `length()`, `date()`, `dur()`, date arithmetic, lambdas (Luxon-powered).
- **Inline queries**: a line starting with `= expression` renders its computed value; `$= js expression` — inline JavaScript with the `dv` API (`dv.current()` is supported).
- **DataviewJS blocks** (```` ```dataviewjs ````): `dv.pages()`, `dv.page()`, `dv.table()`, `dv.list()`, `dv.taskList()`, `dv.el()`, `dv.current()`, `dv.array()`, `dv.luxon`. Can be disabled in settings.
- **Wiki-links** `[[Note]]` in note bodies become clickable.
- **Live updates**: blocks re-query automatically (interval configurable in settings, default 500 ms).

\* — inline/frontmatter tags; syncing via the Joplin tag API is on the roadmap.

## Installation

### From a release (Desktop and Android)

1. Download `ru.drakonlab.dataview.jpl` from [Releases](https://github.com/DRAKON29/joplin-plugin-dataview/releases).
2. Joplin → **Tools → Options → Plugins → Advanced → Install from file** (on mobile: **Configuration → Plugins → Advanced → Install from file**).
3. Restart Joplin.

Requires Joplin ≥ 3.0.3 on mobile. iOS is not supported (plugins are disallowed by App Store rules).

### From source

```bash
npm install
npm test
npm run dist   # → publish/ru.drakonlab.dataview.jpl
```

## Mini how-to

Put a fenced block with the `dataview` language into any note:

``````
```dataview
TABLE status, budget, deadline
FROM "Projects"
WHERE status = "active"
SORT budget DESC
```
``````

- Notes carry metadata from YAML frontmatter, inline fields (`key:: value`, including the `[key:: value]` form in task lines) and inline `#tags`.
- A line starting with `= expression` renders its computed value (e.g. `= date(now)`); a line starting with `$= js expression` runs JavaScript with the `dv` API (e.g. `$= dv.page("Project A").budget * 2`).
- In a TASK list: click a checkbox to complete the task in its source note; click a task's text to open the note.
- Wiki-links `[[Note]]` anywhere in a note body open the target note.

The query grammar is the same as Obsidian Dataview's — see the upstream [documentation](https://blacksmithgu.github.io/obsidian-dataview/query/query/) for the complete reference.

## Settings

Tools → Options → Dataview:

- **Live refresh interval, ms** — how often blocks re-read the index (default 500).
- **Enable DataviewJS** — execute `dataviewjs` blocks (default on).

## Credits

- **Query engine** (DQL grammar, expression evaluator, function library, value model, DataArray): vendored from [Obsidian Dataview](https://github.com/blacksmithgu/obsidian-dataview) by Michael Braun (**blacksmithgu**) and contributors — MIT, see [src/dataview-core/LICENSE.txt](src/dataview-core/LICENSE.txt).
- Everything Joplin-specific (indexing, rendering pipeline, mobile support) — original work by DRAKON29, MIT.

## License

MIT — see [LICENSE](LICENSE).
