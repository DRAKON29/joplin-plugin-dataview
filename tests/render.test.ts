import { renderTable, renderError, renderOutcome } from '../src/render/table';
import { executeQuery } from '../src/dql/execute';
import { parseDql } from '../src/dql/parse';
import { makeNote, makeStore, makeTask } from './helpers';

describe('render', () => {
	const store = makeStore([
		makeNote({ id: 'n1', title: '<script>alert("x")</script>', fields: { 'описание': 'a<b & "c"', 'бюджет': 5 } }),
	]);

	test('значения полей экранируются (HTML-инъекция невозможна)', () => {
		const html = renderOutcome(executeQuery(parseDql('TABLE file.name, описание'), store));
		expect(html).not.toContain('<script>');
		expect(html).toContain('&lt;script&gt;');
		expect(html).toContain('a&lt;b &amp; &quot;c&quot;');
	});

	test('file.link рендерится как ссылка на заметку с экранированным текстом', () => {
		const html = renderOutcome(executeQuery(parseDql('TABLE'), store));
		expect(html).toContain('joplin://x-callback-url/openNote?id=n1');
		expect(html).toContain('&lt;script&gt;alert(');
	});

	test('пустой результат — понятное сообщение', () => {
		const emptyStore = makeStore([]);
		const html = renderOutcome(executeQuery(parseDql('TABLE file.name'), emptyStore));
		expect(html).toContain('jdv-empty');
		expect(html).toContain('нет заметок');
	});

	test('LIST рендерится списком', () => {
		const html = renderOutcome(executeQuery(parseDql('LIST FROM "Проекты"'), store));
		expect(html).toContain('jdv-list');
		expect(html).toContain('<li>');
	});

	test('ошибка запроса экранируется и человекочитаема', () => {
		let html = '';
		try {
			parseDql('TABLE x WHERE');
		} catch (error) {
			html = renderError(error);
		}
		expect(html).toContain('jdv-error');
		expect(html).toContain('ошибка запроса');
	});
});

describe('render/task', () => {
	const store = makeStore(
		[makeNote({ id: 'n1', title: 'Пекарня' })],
		[
			makeTask({ id: 'c:n1:0', noteId: 'n1', text: 'Купить <зерно>', completed: false, due: '2026-12-25' }),
			makeTask({ id: 'c:n1:1', noteId: 'n1', text: 'Готово', completed: true }),
		],
	);

	test('чекбоксы интерактивные, текст экранирован, завершённая отмечена', () => {
		const html = renderOutcome(executeQuery(parseDql('TASK FROM "Проекты"'), store));
		expect(html).toContain('data-jdv-task="c:n1:0"');
		expect(html).toContain('data-jdv-task="c:n1:1" checked');
		expect(html).not.toContain('<зерно>');
		expect(html).toContain('&lt;зерно&gt;');
		expect(html).toContain('jdv-task-completed');
		expect(html).toContain('joplin://x-callback-url/openNote?id=n1');
	});
});
