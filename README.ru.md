# Dataview для Joplin

[English](README.md) | [Русский](README.ru.md)

Динамические **запросы в стиле Dataview** для [Joplin](https://joplinapp.org) — работает на **десктопе и мобильном (Android)**, полностью офлайн.

```
TABLE статус, бюджет, дедлайн
FROM "Проекты"
WHERE статус = "активен" AND бюджет > 50
SORT бюджет DESC
LIMIT 10
```

Блок выше превращается в живую таблицу прямо в просмотрщике заметки и обновляется автоматически.

**Ядро запросов — движок Obsidian Dataview**: грамматика DQL, вычислитель выражений и библиотека функций вендорены из [blacksmithgu/obsidian-dataview](https://github.com/blacksmithgu/obsidian-dataview) (MIT) и адаптированы для Joplin. См. [src/dataview-core/README.md](src/dataview-core/README.md).

## Возможности

- **Виды запросов**: `TABLE` (`WITHOUT ID`, псевдонимы `AS`, вычисляемые колонки, секции `GROUP BY`), `LIST` (с format-выражением), `TASK` (чек-листы из всех заметок + тудушки Joplin, **интерактивные чекбоксы** — клик закрывает задачу в исходной заметке), `CALENDAR` (текущий месяц).
- **Источники**: `FROM "путь/блокнота"`, `FROM #тег` (вкл. вложенные), `FROM [[заметка]]` (входящие/исходящие ссылки), комбинации `&` `|` и отрицание.
- **Метаданные**: YAML frontmatter, inline-поля `ключ:: значение` (в теле, пунктах списков и задач, скобочная форма `[ключ:: значение]`), inline `#теги`.*
- **Неявные поля**: `file.name/title/id/created/updated/folder/path/link/tags/etags/inlinks/outlinks`.
- **Выражения**: полный синтаксис Dataview — литералы, сравнения, `and/or/not`, `contains()`, `length()`, `date()`, `dur()`, арифметика дат, лямбды (Luxon).
- **Инлайн-запросы**: строка с `= выражение` показывает вычисленное значение; `$= js-выражение` — JavaScript с API `dv` (поддержан `dv.current()`).
- **Блоки DataviewJS** (` ```dataviewjs `): `dv.pages()`, `dv.page()`, `dv.table()`, `dv.list()`, `dv.taskList()`, `dv.el()`, `dv.current()`, `dv.array()`, `dv.luxon`. Отключаются в настройках.
- **Вики-ссылки** `[[Заметка]]` в телах заметок становятся кликабельными.
- **Живое обновление**: блоки сами перекачивают данные (интервал в настройках, по умолчанию 500 мс).

\* — inline-теги и теги из frontmatter; синхронизация через теговый API Joplin — в роадмапе.

## Установка

### Из релиза (десктоп и Android)

1. Скачайте `ru.drakonlab.dataview.jpl` из раздела [Releases](https://github.com/DRAKON29/joplin-plugin-dataview/releases).
2. Joplin → **Инструменты → Опции → Плагины → Advanced → Install from file** (на мобильном: **Конфигурация → Плагины → Advanced → Install from file**).
3. Перезапустите Joplin.

На мобильном требуется Joplin ≥ 3.0.3. iOS не поддерживается (плагины запрещены правилами App Store).

### Из исходников

```bash
npm install
npm test
npm run dist   # → publish/ru.drakonlab.dataview.jpl
```

## Мини-инструкция

Вставьте в заметку блок с языком `dataview`:

``````
```dataview
TABLE статус, бюджет, дедлайн
FROM "Проекты"
WHERE статус = "активен"
SORT бюджет DESC
```
``````

- Метаданные заметок: YAML frontmatter, inline-поля (`ключ:: значение`, в строках задач также `[ключ:: значение]`) и inline `#теги`.
- Строка, начинающаяся с `= выражение`, показывает вычисленное значение (например, `= date(now)`); строка с `$= js-выражение` выполняет JavaScript с API `dv` (например, `$= dv.page("Проект А").бюджет * 2`).
- В списке TASK: клик по чекбоксу закрывает задачу в исходной заметке; клик по тексту задачи открывает заметку.
- Вики-ссылки `[[Заметка]]` в любом месте тела открывают целевую заметку.

Грамматика запросов совпадает с Obsidian Dataview — полная справка в [документации](https://blacksmithgu.github.io/obsidian-dataview/query/query/).

## Настройки

Инструменты → Опции → Dataview:

- **Интервал живого обновления, мс** — как часто блоки перечитывают индекс (по умолчанию 500).
- **Включить DataviewJS** — выполнять блоки `dataviewjs` (по умолчанию включено).

## Благодарности

- **Ядро запросов** (грамматика DQL, вычислитель выражений, библиотека функций, модель значений, DataArray): вендорено из [Obsidian Dataview](https://github.com/blacksmithgu/obsidian-dataview) — автор Michael Braun (**blacksmithgu**) и контрибьюторы, MIT, см. [src/dataview-core/LICENSE.txt](src/dataview-core/LICENSE.txt).
- Всё Joplin-специфичное (индексация, конвейер рендера, поддержка мобильного) — оригинальная работа DRAKON29, MIT.

## Лицензия

MIT — см. [LICENSE](LICENSE).
