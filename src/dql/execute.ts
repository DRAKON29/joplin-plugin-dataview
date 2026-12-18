import { Link, Literal, Values } from '../dataview-core/data-model/value';
import { Context, LinkHandler } from '../dataview-core/expression/context';
import { Field } from '../dataview-core/expression/field';
import { EXPRESSION } from '../dataview-core/expression/parse';
import { Source } from '../dataview-core/data-index/source';
import { DEFAULT_QUERY_SETTINGS, QuerySettings } from '../dataview-core/settings';
import { Query, QueryOperation } from '../dataview-core/query/query';
import { NoteStore } from '../engine/store';
import { CellValue, JdvValue, LinkValue } from '../engine/types';
import { TaskMeta } from '../engine/tasks';
import { noteToObject } from './objects';
import { literalToCell } from './literal';

/**
 * Исполнитель запросов dataview-core над нашим индексом (NoteStore).
 * Поддержано: TABLE/LIST/TASK (+GROUP BY секциями, CALENDAR по текущему
 * месяцу), WHERE/FLATTEN/SORT/LIMIT, источники блокнот/#тег/комбинации,
 * `[[заметка]]` (входящие/исходящие ссылки). CSV — веха M3.
 */

export type QueryRow = { noteId: string; title: string; cells: (CellValue | null)[] };

export interface TableResult {
	kind: 'table';
	columns: string[];
	rows: { noteId: string; title: string; cells: CellValue[] }[];
	totalMatched: number;
	/** Если запрос с GROUP BY: секции вместо плоской таблицы. */
	groups?: { key: CellValue; rows: { noteId: string; title: string; cells: CellValue[] }[] }[];
}

export interface ListResult {
	kind: 'list';
	items: CellValue[];
	totalMatched: number;
}

export interface TaskItem {
	taskId: string;
	noteId: string;
	noteTitle: string;
	completed: boolean;
	text: string;
	due: CellValue;
}

export interface TaskResult {
	kind: 'task';
	items: TaskItem[];
	totalMatched: number;
}

export interface CalendarResult {
	kind: 'calendar';
	monthLabel: string;
	/** 6 недель × 7 дней, понедельник — первый. */
	days: { dateISO: string; dayOfMonth: number; inMonth: boolean; items: { noteId: string; title: string }[] }[];
	placed: number;
	totalMatched: number;
}

export interface MessageResult {
	kind: 'message';
	text: string;
}

export type ExecuteOutcome = TableResult | ListResult | TaskResult | CalendarResult | MessageResult;

export class DqlExecuteError extends Error {
	public constructor(message: string) {
		super(message);
		this.name = 'DqlExecuteError';
	}
}

const SETTINGS: QuerySettings = { ...DEFAULT_QUERY_SETTINGS, renderNullAs: '–' };

const linkHandler: LinkHandler = {
	// Разрешение ссылок на другие страницы — веха M3 (бэклинки/ссылки).
	resolve(_path: string): Record<string, Literal> | null {
		return null;
	},
	exists(_path: string): boolean {
		return false;
	},
	normalize(path: string): string {
		return path;
	},
};

/** Свежий контекст вычисления выражений (для инлайн-запросов и dv). */
export function createQueryContext(): Context {
	return new Context(linkHandler, SETTINGS);
}

function evaluateOrThrow(context: Context, field: Field, data: Record<string, Literal>): Literal {
	const result = context.evaluate(field, data);
	if (!result.successful) throw new DqlExecuteError((result as { error: string }).error);
	return result.value;
}

interface WorkRow {
	noteId: string;
	title: string;
	obj: Record<string, Literal>;
	/** Групповая строка (после GROUP BY). */
	isGroup?: boolean;
	/** Строки внутри группы (только для isGroup). */
	groupRows?: WorkRow[];
}

export function executeQuery(query: Query, store: NoteStore): ExecuteOutcome {
	const context = new Context(linkHandler, SETTINGS);

	// Операции, изменяющие форму строк, в полной мере пока не поддержаны.
	const unsupported = query.operations.find(op => op.type === 'extract');
	if (unsupported) {
		return { kind: 'message', text: 'EXTRACT пока не реализован — веха M3 (docs/ROADMAP.md)' };
	}

	let rows: WorkRow[];
	const ids = resolveSource(query.source, store);

	if (query.header.type === 'task') {
		rows = taskRows(store, ids);
	} else {
		rows = [];
		for (const note of store.allNotes()) {
			if (!ids.has(note.id)) continue;
			rows.push({ noteId: note.id, title: note.title, obj: noteToObject(note, store) });
		}
	}
	const totalMatched = rows.length;

	// Порядок операций Dataview: where → flatten → group → sort → limit.
	for (const op of query.operations) {
		rows = applyOperation(op, rows, context, query.header.type === 'task');
	}

	switch (query.header.type) {
		case 'list':
			return buildList(query, rows, context, totalMatched);
		case 'task':
			return buildTasks(rows, totalMatched);
		case 'calendar':
			return buildCalendar(query, rows, context, totalMatched);
		case 'table':
			return buildTable(query, rows, context, totalMatched);
	}
}

// ------------------------------------------------------------------ сборка

function buildList(query: Query, rows: WorkRow[], context: Context, totalMatched: number): ListResult {
	const header = query.header;
	if (header.type !== 'list') throw new DqlExecuteError('внутренняя ошибка: LIST');
	const items = rows.map(row => {
		const literal = header.format
			? evaluateOrThrow(context, header.format, row.obj)
			: Link.file(row.noteId, false, row.title);
		return literalToCell(literal);
	});
	return { kind: 'list', items, totalMatched };
}

function buildTasks(rows: WorkRow[], totalMatched: number): TaskResult {
	const items: TaskItem[] = rows.map(row => ({
		taskId: String(row.obj.__taskId ?? ''),
		noteId: row.noteId,
		noteTitle: row.title,
		completed: row.obj.completed === true,
		text: String(row.obj.text ?? ''),
		due: literalToCell(row.obj.due ?? ''),
	}));
	return { kind: 'task', items, totalMatched };
}

function buildTable(query: Query, rows: WorkRow[], context: Context, totalMatched: number): TableResult {
	const header = query.header;
	if (header.type !== 'table') throw new DqlExecuteError('внутренняя ошибка: TABLE');
	const fields = header.fields;
	const withId = header.showId || fields.length === 0;
	const columns: string[] = [];

	function cellsFor(row: WorkRow): CellValue[] {
		const cells: CellValue[] = [];
		if (withId) {
			columns[0] = SETTINGS.tableIdColumnName;
			cells.push(literalToCell(Link.file(row.noteId, false, row.title)));
		}
		for (const named of fields) {
			if (!columns.includes(named.name)) columns.push(named.name);
			cells.push(literalToCell(evaluateOrThrow(context, named.field, row.obj)));
		}
		return cells;
	}

	if (rows.some(row => row.isGroup)) {
		const groups = rows
			.filter((row): row is WorkRow & { isGroup: true; groupRows: WorkRow[] } => row.isGroup === true)
			.map(group => ({
				key: literalToCell(group.obj.__groupKey ?? group.obj.key ?? ''),
				rows: group.groupRows.map(inner => ({ noteId: inner.noteId, title: inner.title, cells: cellsFor(inner) })),
			}));
		return { kind: 'table', columns: columns.filter(Boolean), groups, rows: [], totalMatched };
	}

	const tableRows = rows.map(row => ({ noteId: row.noteId, title: row.title, cells: cellsFor(row) }));
	return { kind: 'table', columns: columns.filter(Boolean), rows: tableRows, totalMatched };
}

function buildCalendar(query: Query, rows: WorkRow[], context: Context, totalMatched: number): CalendarResult {
	const header = query.header;
	if (header.type !== 'calendar') throw new DqlExecuteError('внутренняя ошибка: CALENDAR');

	const today = new Date();
	const year = today.getFullYear();
	const month = today.getMonth();
	const monthLabel = `${String(year)}-${String(month + 1).padStart(2, '0')}`;

	// Сетка: понедельник-первый, все недели пересечения месяца.
	const first = new Date(year, month, 1);
	const offset = (first.getDay() + 6) % 7; // Пн=0
	const gridStart = new Date(year, month, 1 - offset);
	const last = new Date(year, month + 1, 0);
	const totalCells = Math.ceil((offset + last.getDate()) / 7) * 7;

	const itemsByDate = new Map<string, { noteId: string; title: string }[]>();
	let placed = 0;
	for (const row of rows) {
		let value: Literal;
		try {
			value = evaluateOrThrow(context, header.field.field, row.obj);
		} catch {
			continue;
		}
		const iso = dateToIso(value);
		if (!iso) continue;
		const list = itemsByDate.get(iso) ?? [];
		if (list.length < 4) list.push({ noteId: row.noteId, title: row.title });
		itemsByDate.set(iso, list);
		placed += 1;
	}

	const days: CalendarResult['days'] = [];
	const cursor = new Date(gridStart);
	for (let i = 0; i < totalCells; i++) {
		const dateISO = isoOf(cursor);
		days.push({
			dateISO,
			dayOfMonth: cursor.getDate(),
			inMonth: cursor.getMonth() === month,
			items: itemsByDate.get(dateISO) ?? [],
		});
		cursor.setDate(cursor.getDate() + 1);
	}

	return { kind: 'calendar', monthLabel, days, placed, totalMatched };
}

function dateToIso(value: Literal): string | null {
	if (value === null || value === undefined) return null;
	if (typeof value === 'string') {
		return /^\d{4}-\d{2}-\d{2}/.test(value.trim()) ? value.trim().slice(0, 10) : null;
	}
	if (typeof value === 'number' && value > 0) {
		const d = new Date(value);
		return isoOf(d);
	}
	// DateTime из luxon
	const maybe = value as { toISODate?: () => string | null };
	if (maybe && typeof maybe.toISODate === 'function') return maybe.toISODate();
	return null;
}

function isoOf(d: Date): string {
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// --------------------------------------------------------------- операции

function applyOperation(
	op: QueryOperation,
	rows: WorkRow[],
	context: Context,
	isTask: boolean,
): WorkRow[] {
	switch (op.type) {
		case 'where':
			// Как в движке Dataview: строка, на которой условие не вычислилось,
			// исключается из выборки (не валит весь запрос).
			return rows.filter(row => {
				try {
					return Values.isTruthy(evaluateOrThrow(context, op.clause, row.obj));
				} catch {
					return false;
				}
			});

		case 'flatten': {
			// Развернуть списочное значение: одна строка на элемент;
			// пустой список → строка исчезает (семантика Dataview).
			const out: WorkRow[] = [];
			for (const row of rows) {
				const value = evaluateOrThrow(context, op.field.field, row.obj);
				const elements = Array.isArray(value) ? value : [value];
				for (const element of elements) {
					out.push({ ...row, obj: { ...row.obj, [op.field.name]: element } });
				}
			}
			return out;
		}

		case 'group': {
			// Группировка по вычисленному ключу; группа несёт свои строки
			// (рендер — секции) и собственный ключ.
			const keyName = op.field.name || 'key';
			const groups = new Map<string, { key: Literal; rows: WorkRow[] }>();
			for (const row of rows) {
				const key = evaluateOrThrow(context, op.field.field, row.obj);
				const ks = Values.toString(key);
				const bucket = groups.get(ks) ?? { key, rows: [] };
				if (!groups.has(ks)) bucket.key = key;
				bucket.rows.push(row);
				groups.set(ks, bucket);
			}
			const grouped: WorkRow[] = [];
			for (const bucket of groups.values()) {
				grouped.push({
					noteId: '',
					title: Values.toString(bucket.key),
					isGroup: true,
					groupRows: bucket.rows,
					obj: {
						[keyName]: bucket.key,
						key: bucket.key,
						rows: bucket.rows.map(r => r.obj),
						__groupKey: bucket.key,
					},
				});
			}
			return grouped;
		}

		case 'sort': {
			const sorted = [...rows];
			sorted.sort((a, b) => {
				for (const key of op.fields) {
					const va = safeEvaluate(key.field, a.obj, context);
					const vb = safeEvaluate(key.field, b.obj, context);
					const aMissing = va === null || va === undefined;
					const bMissing = vb === null || vb === undefined;
					if (aMissing && bMissing) continue;
					if (aMissing) return 1;
					if (bMissing) return -1;
					let cmp = 0;
					try {
						cmp = Values.compareValue(va, vb, (path: string) => path);
					} catch {
						cmp = String(va) < String(vb) ? -1 : String(va) > String(vb) ? 1 : 0;
					}
					if (cmp !== 0) return key.direction === 'ascending' ? cmp : -cmp;
				}
				return 0;
			});
			return sorted;
		}

		case 'limit': {
			const amount = evaluateOrThrow(context, op.amount, {});
			const n = typeof amount === 'number' ? amount : Number(amount);
			if (!Number.isFinite(n) || n < 0) throw new DqlExecuteError(`LIMIT: ожидается число, получено: ${Values.toString(amount)}`);
			return rows.slice(0, Math.floor(n));
		}

		case 'extract':
			// Недостижимо: перехвачено pre-scan'ом в executeQuery.
			throw new DqlExecuteError('EXTRACT пока не реализован — веха M3 (docs/ROADMAP.md)');
	}
}

function safeEvaluate(field: Field, data: Record<string, Literal>, context: Context): Literal {
	try {
		return evaluateOrThrow(context, field, data);
	} catch {
		return null;
	}
}

// ------------------------------------------------------------------ задачи

/**
 * Строки задач: пункты чек-листов из тел заметок + тудушки Joplin
 * (заметки-задачи) как псевдозадачи. Ограничены источником запроса
 * (задача принадлежит своей заметке).
 */
function taskRows(store: NoteStore, ids: Set<string>): WorkRow[] {
	const rows: WorkRow[] = [];

	for (const task of store.allTasks()) {
		if (!ids.has(task.noteId)) continue;
		const note = store.getNote(task.noteId);
		if (!note) continue;
		const obj = noteToObject(note, store);
		applyTaskFields(obj, task);
		rows.push({ noteId: task.noteId, title: note.title, obj });
	}

	for (const note of store.allNotes()) {
		if (!note.isTodo || !ids.has(note.id)) continue;
		const obj = noteToObject(note, store);
		applyTaskFields(obj, {
			id: `t:${note.id}`,
			noteId: note.id,
			parentId: note.parentId,
			kind: 'todo',
			text: note.title,
			completed: note.todoCompleted,
			line: -1,
			due: note.todoDue > 0 ? new Date(note.todoDue).toISOString().slice(0, 10) : null,
			fields: {},
			tags: note.tags,
		});
		rows.push({ noteId: note.id, title: note.title, obj });
	}

	return rows;
}

function applyTaskFields(obj: Record<string, Literal>, task: TaskMeta): void {
	for (const [k, v] of Object.entries(task.fields)) obj[k] = v;
	obj.text = task.text;
	obj.completed = task.completed;
	obj.due = task.due;
	obj.line = task.line;
	obj.kind = task.kind;
	obj.__taskId = task.id;
}

// --------------------------------------------------------------- источники

export class SourceNotSupportedError extends DqlExecuteError {}

function resolveSource(source: Source, store: NoteStore): Set<string> {
	switch (source.type) {
		case 'empty':
			return new Set();

		case 'folder': {
			const prefix = source.folder.replace(/\/+$/, '').toLowerCase();
			const ids = new Set<string>();
			for (const note of store.allNotes()) {
				const path = store.notebookPath(note.parentId).toLowerCase();
				if (prefix === '' || path === prefix || path.startsWith(`${prefix}/`)) ids.add(note.id);
			}
			return ids;
		}

		case 'tag': {
			// Парсер dataview сохраняет '#' в имени тега — срезаем его.
			const tag = source.tag.replace(/^#/, '').toLowerCase();
			const ids = new Set<string>();
			for (const note of store.allNotes()) {
				if (note.tags.some(t => {
					const lt = t.toLowerCase();
					return lt === tag || lt.startsWith(`${tag}/`);
				})) ids.add(note.id);
			}
			return ids;
		}

		case 'negate': {
			const excluded = resolveSource(source.child, store);
			const ids = new Set<string>();
			for (const note of store.allNotes()) {
				if (!excluded.has(note.id)) ids.add(note.id);
			}
			return ids;
		}

		case 'binaryop': {
			const left = resolveSource(source.left, store);
			const right = resolveSource(source.right, store);
			const ids = new Set<string>();
			for (const id of left) {
				if (source.op === '&' ? right.has(id) : true) ids.add(id);
			}
			if (source.op === '|') {
				for (const id of right) ids.add(id);
			}
			return ids;
		}

		case 'link': {
			// FROM [[заметка]] — входящие ссылки (бэклинки); направление
			// outgoing ([[заметка]].outlinks-синтаксис) тоже поддержан.
			const target = store.resolveNoteRef(source.file);
			if (!target) return new Set();
			const refs = source.direction === 'incoming'
				? store.inlinksOf(target.id)
				: store.outlinksOf(target.id);
			const ids = new Set<string>();
			for (const ref of refs) {
				if (ref.noteId) ids.add(ref.noteId);
			}
			return ids;
		}

		case 'csv':
			throw new SourceNotSupportedError('CSV-источники не реализованы — веха M3 (docs/ROADMAP.md)');
	}
}

// ------------------------------------------------------ инлайн-выражения

/**
 * Вычислить одиночное выражение (инлайн-запрос `= expr`).
 * Контекст — глобальный: `this`/текущая заметка недоступны (Joplin не
 * передаёт noteId в опции рендера — ограничение, см. docs/ROADMAP.md).
 */
export function evaluateInlineExpression(source: string, context: Context, data?: Record<string, Literal>): CellValue {
	const parsed = EXPRESSION.field.tryParse(source.trim());
	return literalToCell(evaluateOrThrow(context, parsed, data ?? {}));
}

// Совместимость со старыми импортами типов
