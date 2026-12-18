import { parseTasks } from '../src/engine/tasks';
import { toggleChecklistInBody } from '../src/engine/toggle';

describe('parseTasks', () => {
	test('чек-боксы, завершённость, поля и теги в строке', () => {
		const body = [
			'# Заголовок',
			'- [ ] Позвонить поставщику due:: 2026-12-25 #срочное',
			'- [x] Купить зерно',
			'  - [ ] Вложенная задача приоритет:: 2',
		].join('\n');
		const tasks = parseTasks(body, 'n1', 'nb1');
		expect(tasks.length).toBe(3);
		expect(tasks[0]).toMatchObject({ completed: false, due: '2026-12-25', line: 1, kind: 'checklist' });
		expect(tasks[0].fields['due']).toBe('2026-12-25');
		expect(tasks[0].tags).toEqual(['срочное']);
		expect(tasks[1].completed).toBe(true);
		expect(tasks[2].fields['приоритет']).toBe('2');
		expect(tasks[2].line).toBe(3);
	});

	test('задачи внутри код-блоков игнорируются', () => {
		const body = '```\n- [ ] не задача\n```';
		expect(parseTasks(body, 'n1', 'nb1')).toEqual([]);
	});

	test('id содержит noteId и строку', () => {
		const tasks = parseTasks('- [ ] X', 'n9', 'nb1');
		expect(tasks[0].id).toBe('c:n9:0');
	});
});

describe('toggleChecklistInBody', () => {
	const body = 'текст\n- [ ] Купить корм due:: 2026-12-25\nконец';

	test('переключение по точной строке', () => {
		const r = toggleChecklistInBody(body, 1, 'Купить корм');
		expect(r.ok).toBe(true);
		expect(r.body).toContain('- [x] Купить корм');
	});

	test('обратное переключение завершённой', () => {
		const done = 'текст\n- [x] Купить корм\nконец';
		const r = toggleChecklistInBody(done, 1, 'Купить корм');
		expect(r.body).toContain('- [ ] Купить корм');
	});

	test('протухшая строка: уникальный поиск по тексту спасает', () => {
		const changed = 'текст\nновая строка\n- [ ] Купить корм из магазина\nконец';
		// индекс говорил «строка 1», но задача уехала на строку 2
		const r = toggleChecklistInBody(changed, 1, 'Купить корм');
		expect(r.ok).toBe(true);
		expect(r.body).toContain('- [x] Купить корм из магазина');
	});

	test('не найдено → отказ без правки', () => {
		const r = toggleChecklistInBody(body, 1, 'Несуществующая');
		expect(r.ok).toBe(false);
		expect(r.body).toBeUndefined();
	});

	test('не-чекбокс строка не переключается', () => {
		const r = toggleChecklistInBody('обычный текст', 0, 'обычный текст');
		expect(r.ok).toBe(false);
	});
});
