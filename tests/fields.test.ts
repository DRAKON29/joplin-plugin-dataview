import { parseNoteBody, parseFrontmatter, parseInlineFields, extractTags } from '../src/engine/fields';

describe('frontmatter', () => {
	test('парсит скаляры, числа и булевы', () => {
		const fm = parseFrontmatter('---\ntitle: "Привет"\nstatus: done\npriority: 2\nflag: true\n---\nТело');
		expect(fm).toEqual({ title: 'Привет', status: 'done', priority: 2, flag: true });
	});

	test('парсит блочный список', () => {
		const fm = parseFrontmatter('---\ntags:\n  - работа\n  - важно\n---');
		expect(fm).toEqual({ tags: ['работа', 'важно'] });
	});

	test('парсит инлайн-список и комментарии', () => {
		const fm = parseFrontmatter('---\n# заметка\nlist: [a, b, c]\n---');
		expect(fm).toEqual({ list: ['a', 'b', 'c'] });
	});

	test('пустой frontmatter и отсутствие frontmatter', () => {
		expect(parseFrontmatter('---\n---')).toEqual({});
		expect(parseFrontmatter('Просто текст')).toEqual({});
	});
});

describe('inline fields', () => {
	test('простое поле в строке', () => {
		expect(parseInlineFields('Статус:: в работе')).toEqual({ 'Статус': 'в работе' });
	});

	test('поле в пункте списка и чек-листе', () => {
		const fields = parseInlineFields('- срок:: 2026-12-20\n- [ ]ответственный:: Иван');
		expect(fields).toEqual({ 'срок': '2026-12-20', 'ответственный': 'Иван' });
	});

	test('несколько полей в одной строке', () => {
		const fields = parseInlineFields('a:: 1 b:: два');
		expect(fields).toEqual({ 'a': 1, 'b': 'два' });
	});

	test('число и булево как значения', () => {
		expect(parseInlineFields('count:: 42 ok:: true')).toEqual({ 'count': 42, 'ok': true });
	});

	test('жирный маркер вокруг значения снимается', () => {
		expect(parseInlineFields('name:: **Важно**')).toEqual({ 'name': 'Важно' });
	});

	test('строки без :: игнорируются, ссылки joplin не ломаются', () => {
		expect(parseInlineFields('Ссылка: [заметка](:/abc123) и текст')).toEqual({});
	});

	test('поля внутри код-блоков игнорируются', () => {
		const body = '```dataview\nTABLE x\n```\nреальное:: поле';
		const parsed = parseNoteBody(body);
		expect(parsed.fields).toEqual({ 'реальное': 'поле' });
	});
});

describe('tags', () => {
	test('простые и вложенные теги', () => {
		expect(extractTags('#работа #проект/этап2 обычный текст')).toEqual(['работа', 'проект/этап2']);
	});

	test('теги из frontmatter попадают в результат parseNoteBody', () => {
		const parsed = parseNoteBody('---\ntags:\n  - изфронта\n---\n#инлайн');
		expect(parsed.tags.sort()).toEqual(['изфронта', 'инлайн']);
	});
});
