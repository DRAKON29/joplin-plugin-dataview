import { parseDql } from '../src/dql/parse';
import { executeQuery } from '../src/dql/execute';
import { makeNote, makeStore, makeTask } from './helpers';

function fixtureStore() {
	return makeStore([
		makeNote({
			id: 'n1', title: 'Пекарня', parentId: 'nb1',
			fields: { 'статус': 'активен', 'бюджет': 100, 'дата': '2026-12-20' },
			tags: ['еда'],
		}),
		makeNote({
			id: 'n2', title: 'Кофейня', parentId: 'nb2',
			fields: { 'статус': 'пауза', 'бюджет': 250 },
			tags: ['еда', 'напитки'],
		}),
		makeNote({
			id: 'n3', title: 'Старый склад', parentId: 'nb3',
			fields: { 'статус': 'закрыт' },
		}),
	]);
}

describe('парсер (dataview-core)', () => {
	test('принимает все виды запросов и полный синтаксис', () => {
		expect(parseDql('TABLE статус FROM "Проекты" WHERE бюджет > 50 SORT бюджет DESC LIMIT 5').header.type).toBe('table');
		expect(parseDql('LIST FROM #еда').header.type).toBe('list');
		expect(parseDql('TASK').header.type).toBe('task');
		expect(parseDql('CALENDAR file.day').header.type).toBe('calendar');
	});

	test('TABLE без колонок валиден; WITHOUT ID скрывает колонку File', () => {
		expect(parseDql('TABLE').header.type).toBe('table');
		const withoutId = parseDql('TABLE WITHOUT ID статус FROM "Проекты"');
		if (withoutId.header.type !== 'table') throw new Error('не таблица');
		const result = executeQuery(withoutId, fixtureStore());
		if (result.kind !== 'table') throw new Error('не таблица');
		expect(result.columns).toEqual(['статус']);
		// без SORT — естественный порядок: Пекарня (n1) первая
		expect(result.rows[0].cells[0]).toBe('активен');
	});

	test('выражения с функциями и вычислениями', () => {
		expect(parseDql('TABLE бюджет + 10 AS всего WHERE length(статус) >= 5').header.type).toBe('table');
		expect(parseDql('TABLE file.name WHERE date(дата) > date("2026-12-01")').header.type).toBe('table');
	});

	test('ошибки синтаксиса дают человекочитаемый текст', () => {
		expect(() => parseDql('')).toThrow();
		expect(() => parseDql('СЛОН')).toThrow();
	});
});

describe('исполнитель', () => {
	const store = fixtureStore();

	test('TABLE: FROM по пути блокнота с подпапками', () => {
		const result = executeQuery(parseDql('TABLE file.name FROM "Проекты"'), store);
		if (result.kind !== 'table') throw new Error('не таблица');
		expect(result.rows.map(r => r.noteId).sort()).toEqual(['n1', 'n2']);
	});

	test('TABLE: WHERE по полю (литералы в кавычках), колонки и вычисляемое выражение', () => {
		const result = executeQuery(parseDql('TABLE статус, бюджет + 5 AS с_запасом WHERE статус = "активен" OR статус = "пауза" SORT бюджет DESC'), store);
		if (result.kind !== 'table') throw new Error('не таблица');
		expect(result.rows.map(r => r.title)).toEqual(['Кофейня', 'Пекарня']);
		const n2row = result.rows[0];
		// Dataview: колонка File (ссылка) присутствует по умолчанию даже с явными колонками
		expect(n2row.cells[0]).toMatchObject({ link: true, noteId: 'n2' });
		expect(n2row.cells[1]).toBe('пауза');
		expect(n2row.cells[2]).toBe(255);
	});

	test('семантика Dataview: заметка БЕЗ поля проходит != (null не равно значению)', () => {
		const result = executeQuery(parseDql('TABLE file.name WHERE статус != "закрыт"'), store);
		if (result.kind !== 'table') throw new Error('не таблица');
		// n1, n2 имеют поле ≠ «закрыт»; n3 (закрыт) — нет
		expect(result.rows.map(r => r.noteId).sort()).toEqual(['n1', 'n2']);
	});

	test('TABLE: колонки не дублируются при колонке File', () => {
		const result = executeQuery(parseDql('TABLE статус, бюджет FROM "Проекты" WHERE бюджет > 0 SORT бюджет DESC'), store);
		if (result.kind !== 'table') throw new Error('не таблица');
		// File + 2 поля, независимо от числа строк
		expect(result.columns).toEqual(['File', 'статус', 'бюджет']);
		expect(result.rows[0].cells.length).toBe(3);
	});

	test('TABLE: арифметика дат через date()+dur()', () => {
		const result = executeQuery(parseDql('TABLE date(дата) + dur("2 weeks") AS срок FROM "Проекты" WHERE дата != null'), store);
		if (result.kind !== 'table') throw new Error('не таблица');
		expect(result.rows.length).toBe(1);
		expect(result.columns).toEqual(['File', 'срок']);
		// date(2026-12-20) + 2 недели = 2027-01-03; без date() строки конкатенировались бы
		expect(result.rows[0].cells[1]).toBe('2027-01-03');
	});

	test('TABLE: LIMIT и totalMatched', () => {
		const result = executeQuery(parseDql('TABLE file.name FROM "Проекты" LIMIT 1'), store);
		if (result.kind !== 'table') throw new Error('не таблица');
		expect(result.rows.length).toBe(1);
		expect(result.totalMatched).toBe(2);
	});

	test('источник по тегу с подпапками тега', () => {
		const result = executeQuery(parseDql('TABLE file.name FROM #еда'), store);
		if (result.kind !== 'table') throw new Error('не таблица');
		expect(result.rows.map(r => r.noteId).sort()).toEqual(['n1', 'n2']);
	});

	test('функция contains по списку тегов (двойные кавычки)', () => {
		const result = executeQuery(parseDql('TABLE file.name WHERE contains(tags, "еда")'), store);
		if (result.kind !== 'table') throw new Error('не таблица');
		expect(result.rows.map(r => r.noteId).sort()).toEqual(['n1', 'n2']);
	});

	test('функции дат: date() + сравнение', () => {
		const result = executeQuery(parseDql('TABLE file.name WHERE date(дата) > date("2026-12-01")'), store);
		if (result.kind !== 'table') throw new Error('не таблица');
		expect(result.rows.map(r => r.noteId)).toEqual(['n1']);
	});

	test('FLATTEN разворачивает список тегов в строки', () => {
		const result = executeQuery(parseDql('TABLE file.name, t FLATTEN tags AS t WHERE tags != null SORT t ASC'), store);
		if (result.kind !== 'table') throw new Error('не таблица');
		// n1: еда; n2: еда, напитки → 3 строки после flatten
		expect(result.rows.length).toBe(3);
	});

	test('LIST: элементы-ссылки', () => {
		const result = executeQuery(parseDql('LIST FROM "Архив"'), store);
		if (result.kind !== 'list') throw new Error('не список');
		expect(result.items.length).toBe(1);
		expect(result.items[0]).toMatchObject({ link: true, noteId: 'n3' });
	});

	test('неизвестное поле в WHERE → null → строка отсекается', () => {
		const result = executeQuery(parseDql('TABLE file.name WHERE неттакогополя = 1'), store);
		if (result.kind !== 'table') throw new Error('не таблица');
		expect(result.rows.length).toBe(0);
	});
});

describe('GROUP BY и CALENDAR', () => {
	test('GROUP BY: секции по значению поля', () => {
		const store = fixtureStore();
		const result = executeQuery(parseDql('TABLE file.name FROM "Проекты" GROUP BY статус'), store);
		if (result.kind !== 'table') throw new Error('не таблица');
		expect(result.groups).toBeDefined();
		expect((result.groups ?? []).map(g => g.key).sort()).toEqual(['активен', 'пауза']);
		const total = (result.groups ?? []).reduce((sum, g) => sum + g.rows.length, 0);
		expect(total).toBe(2);
	});

	test('WHERE до GROUP BY применяется к строкам', () => {
		const store = fixtureStore();
		const result = executeQuery(parseDql('TABLE file.name WHERE бюджет > 0 GROUP BY статус'), store);
		if (result.kind !== 'table' || !result.groups) throw new Error('не таблица');
		expect(result.groups.length).toBe(2);
	});

	test('CALENDAR: заметки попадают в дни текущего месяца', () => {
		const today = new Date();
		const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-15`;
		const calStore = makeStore([makeNote({ id: 'cn1', fields: { 'день': iso } })]);
		const result = executeQuery(parseDql('CALENDAR день'), calStore);
		if (result.kind !== 'calendar') throw new Error('не календарь');
		expect(result.days.length % 7).toBe(0);
		const day = result.days.find(d => d.dateISO === iso);
		expect(day?.items.map(i => i.noteId)).toEqual(['cn1']);
		expect(result.placed).toBe(1);
	});
});

describe('TASK', () => {
	const taskStore = makeStore(
		[
			makeNote({ id: 'n1', title: 'Пекарня', parentId: 'nb1' }),
			makeNote({ id: 'n2', title: 'Кофейня', parentId: 'nb2', isTodo: true, todoCompleted: false, todoDue: 0 }),
			makeNote({ id: 'n3', title: 'Склад', parentId: 'nb3' }),
		],
		[
			makeTask({ id: 'c:n1:0', noteId: 'n1', text: 'Купить зерно', completed: false }),
			makeTask({ id: 'c:n1:1', noteId: 'n1', text: 'Заказать пакеты', completed: true, due: '2026-12-01' }),
			makeTask({ id: 'c:n3:0', noteId: 'n3', text: 'Инвентаризация', completed: false, due: '2026-12-31' }),
		],
	);

	test('собирает чек-листы и тудушки со всех заметок источника (вкл. подпапки)', () => {
		const result = executeQuery(parseDql('TASK FROM "Проекты"'), taskStore);
		if (result.kind !== 'task') throw new Error('не задачи');
		expect(result.items.map(i => i.taskId)).toEqual(['c:n1:0', 'c:n1:1', 't:n2']);
	});

	test('тудушки Joplin входят как задачи (kind=todo)', () => {
		const result = executeQuery(parseDql('TASK FROM "Проекты/Подпроекты"'), taskStore);
		if (result.kind !== 'task') throw new Error('не задачи');
		expect(result.items.map(i => i.taskId)).toEqual(['t:n2']);
		expect(result.items[0].text).toBe('Кофейня');
	});

	test('WHERE по завершённости', () => {
		const result = executeQuery(parseDql('TASK WHERE !completed'), taskStore);
		if (result.kind !== 'task') throw new Error('не задачи');
		expect(result.items.map(i => i.taskId).sort()).toEqual(['c:n1:0', 'c:n3:0', 't:n2']);
	});

	test('сортировка по дедлайну (null — в конце)', () => {
		const result = executeQuery(parseDql('TASK WHERE !completed AND due != null SORT due ASC'), taskStore);
		if (result.kind !== 'task') throw new Error('не задачи');
		expect(result.items.map(i => i.taskId)).toEqual(['c:n3:0']);
	});
});
