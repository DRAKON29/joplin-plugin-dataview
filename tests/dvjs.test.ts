import { createDvApi } from '../src/dvjs/dv';
import { noteToObject } from '../src/dql/objects';
import { makeNote, makeStore, makeTask } from './helpers';

function fixture() {
	const store = makeStore(
		[
			makeNote({ id: 'n1', title: 'Пекарня', parentId: 'nb1', fields: { 'статус': 'активен', 'бюджет': 100 } }),
			makeNote({ id: 'n2', title: 'Кофейня', parentId: 'nb2', fields: { 'статус': 'пауза', 'бюджет': 250 } }),
		],
		[makeTask({ id: 'c:n1:0', noteId: 'n1', text: 'Купить зерно', completed: false })],
	);
	const sink: string[] = [];
	return { store, sink, dv: createDvApi(store, sink) };
}

describe('DataviewJS (dv)', () => {
	test('dv.pages возвращает DataArray с полями заметок', () => {
		const { dv } = fixture();
		const fn = new Function('dv', 'return dv.pages().length');
		expect(fn(dv)).toBe(2);
	});

	test('dv.pages с папкой и where', () => {
		const { dv } = fixture();
		const fn = new Function('dv', 'return dv.pages(\'"Проекты"\').where(p => p.бюджет > 150).length');
		expect(fn(dv)).toBe(1);
	});

	test('dv.page по заголовку + обращение к полям', () => {
		const { dv } = fixture();
		const fn = new Function('dv', 'return dv.page("Пекарня").статус');
		expect(fn(dv)).toBe('активен');
	});

	test('dv.table пишет таблицу в sink', () => {
		const { dv, sink } = fixture();
		const fn = new Function('dv', `
			const rows = dv.pages('"Проекты"').map(p => [p.file.link, p.бюджет]);
			dv.table(['Проект', 'Бюджет'], rows);
		`);
		fn(dv);
		expect(sink.join('')).toContain('jdv-table');
	});

	test('dv.list и dv.el', () => {
		const { dv, sink } = fixture();
		new Function('dv', 'dv.list(["a", "b"]); dv.el("p", "привет")')(dv);
		expect(sink.join('')).toContain('<li>');
		expect(sink.join('')).toContain('привет');
	});

	test('file.tasks у страницы с задачами', () => {
		const { dv } = fixture();
		const fn = new Function('dv', 'return dv.page("Пекарня").file.tasks.length');
		expect(fn(dv)).toBe(1);
	});

	test('dv.current() = null (ограничение) и ошибка кода видна', () => {
		const { dv } = fixture();
		expect(new Function('dv', 'return dv.current()')(dv)).toBeNull();
		expect(() => new Function('dv', 'throw new Error("x")')(dv)).toThrow('x');
	});
});

describe('dv.current (текущая заметка передаётся извне)', () => {
	test('dv.current возвращает переданную страницу', () => {
		const store = makeStore([makeNote({ id: 'n1', title: 'Текущая', parentId: 'nb1', fields: { 'тема': 'тест' } })]);
		const sink: string[] = [];
		// «Текущая» заметка — как плагин передаёт из selectedNote
		const current = noteToObject(store.getNote('n1')!, store);
		const dv = createDvApi(store, sink, current);
		const fn = new Function('dv', 'return dv.current().тема');
		expect(fn(dv)).toBe('тест');
	});

	test('dv.current() = null без контекста', () => {
		const store = makeStore([]);
		const dv = createDvApi(store, []);
		expect(new Function('dv', 'return dv.current()')(dv)).toBeNull();
	});
});
