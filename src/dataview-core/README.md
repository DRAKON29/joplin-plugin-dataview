# dataview-core — ядро запросов Obsidian Dataview

Вендоренное подмножество ядра [obsidian-dataview](https://github.com/blacksmithgu/obsidian-dataview)
(лицензия MIT, `LICENSE.txt`) — слой, независимый от Obsidian:

- `query/` — парсер DQL на Parsimmon (`parse.ts` — полная грамматика
  TABLE/LIST/TASK/CALENDAR + WHERE/SORT/LIMIT/FLATTEN/GROUP BY/выражения)
  и AST запроса (`query.ts`).
- `expression/` — AST выражений, вычислитель `Context`, бинарные операции,
  библиотека функций (дат/строк/списков, Luxon).
- `data-model/value.ts` — модель значений (Literal: DateTime, Duration, Link,
  списки, объекты) + `Values`/`Groupings`.
- `api/` — `Result`, `DataArray`.
- `util/` — нормализация, хеш, локаль.
- `data-index/source.ts` — AST источников (folder/tag/link/…).
- `settings.ts` — настройки рендера запросов (умолчания).

Источник: коммит `5ad0994ff384cbb797de382e7edff2388141b73a` (master, апрель 2025).
Единственное изменение — импортные алиасы (`expression/…`, `data-model/…` и т.п.)
переписаны на относительные пути. Файлы с привязкой к Obsidian API
(`data-model/markdown.ts`, `query/engine.ts`, `data-index/{index,resolver}.ts`
и др.) не переносились — вместо них в `src/dql/execute.ts` свой тонкий
исполнитель над AST + `Context`.

© Michael Braun (blacksmithgu) и контрибьюторы, MIT.
