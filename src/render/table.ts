import { LinkValue, CellValue } from '../engine/types';
import { TableResult, ListResult, TaskResult, CalendarResult, MessageResult, ExecuteOutcome } from '../dql/execute';

/**
 * HTML-рендер результатов запроса. Всё содержимое полей экранируется —
 * значения заметок не могут внедрить разметку. Ссылка file.link рендерится
 * как joplin-ссылка на заметку; чекбоксы задач интерактивные.
 */

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function cellValueToString(value: unknown): string {
	if (value === undefined || value === null) return '';
	if (typeof value === 'boolean') return value ? 'true' : 'false';
	if (Array.isArray(value)) return value.join(', ');
	return String(value);
}

function renderCell(value: unknown): string {
	if (Array.isArray(value)) {
		if (value.length === 0) return '<span class="jdv-missing">–</span>';
		return value.map(renderCell).join(', ');
	}
	if (typeof value === 'object' && value !== null && (value as LinkValue).link === true) {
		const link = value as LinkValue;
		return `<a class="jdv-link" href="joplin://x-callback-url/openNote?id=${encodeURIComponent(link.noteId)}">${escapeHtml(link.text)}</a>`;
	}
	const text = cellValueToString(value);
	return text === '' ? '<span class="jdv-missing">–</span>' : escapeHtml(text);
}

/** Значение инлайн-запроса — маленький span. */
export function renderInlineValue(value: CellValue): string {
	return `<span class="jdv-inline-result">${renderCell(value)}</span>`;
}

function renderOneTable(columns: string[], rows: { noteId: string; title: string; cells: CellValue[] }[]): string {
	const header = columns.map(column => `<th>${escapeHtml(column)}</th>`).join('');
	const bodyRows = rows
		.map(row => `<tr>${row.cells.map(cell => `<td>${renderCell(cell)}</td>`).join('')}</tr>`)
		.join('');
	return `<table class="jdv-table"><thead><tr>${header}</tr></thead><tbody>${bodyRows}</tbody></table>`;
}

export function renderTable(result: TableResult): string {
	if (result.groups && result.groups.length > 0) {
		const sections = result.groups.map(group =>
			'<div class="jdv-group">'
			+ `<div class="jdv-group-key">${renderCell(group.key)}</div>`
			+ renderOneTable(result.columns, group.rows)
			+ '</div>'
		).join('');
		const total = result.groups.reduce((sum, g) => sum + g.rows.length, 0);
		return `<div class="jdv-result">${sections}<div class="jdv-count">${total} из ${result.totalMatched}</div></div>`;
	}

	if (result.rows.length === 0) {
		return '<div class="jdv-empty">Dataview: нет заметок, подходящих под запрос</div>';
	}

	const counter = result.rows.length === result.totalMatched
		? `${result.rows.length}`
		: `${result.rows.length} из ${result.totalMatched}`;

	return (
		'<div class="jdv-result">'
		+ renderOneTable(result.columns, result.rows)
		+ `<div class="jdv-count">${counter}</div>`
		+ '</div>'
	);
}

export function renderList(result: ListResult): string {
	if (result.items.length === 0) {
		return '<div class="jdv-empty">Dataview: нет заметок, подходящих под запрос</div>';
	}
	const items = result.items.map(item => `<li>${renderCell(item)}</li>`).join('');
	const counter = result.items.length === result.totalMatched
		? `${result.items.length}`
		: `${result.items.length} из ${result.totalMatched}`;
	return `<div class="jdv-result"><ul class="jdv-list">${items}</ul><div class="jdv-count">${counter}</div></div>`;
}

export function renderTaskList(result: TaskResult): string {
	if (result.items.length === 0) {
		return '<div class="jdv-empty">Dataview: задач по запросу не найдено</div>';
	}
	const items = result.items.map(item => {
		const checked = item.completed ? ' checked' : '';
		const taskId = escapeHtml(item.taskId);
		const due = cellValueToString(item.due);
		const dueHtml = due !== '' ? ` <span class="jdv-task-due">${escapeHtml(due)}</span>` : '';
		return (
			`<div class="jdv-task${item.completed ? ' jdv-task-completed' : ''}">`
			+ `<input type="checkbox" class="jdv-task-checkbox" data-jdv-task="${taskId}"${checked}>`
			+ `<span class="jdv-task-text">${escapeHtml(item.text)}</span>`
			+ dueHtml
			+ ` <a class="jdv-link jdv-task-note" href="joplin://x-callback-url/openNote?id=${encodeURIComponent(item.noteId)}">${escapeHtml(item.noteTitle)}</a>`
			+ '</div>'
		);
	}).join('');
	const counter = result.items.length === result.totalMatched
		? `${result.items.length}`
		: `${result.items.length} из ${result.totalMatched}`;
	return `<div class="jdv-result"><div class="jdv-task-list">${items}</div><div class="jdv-count">${counter}</div></div>`;
}

export function renderCalendar(result: CalendarResult): string {
	const headerRow = WEEKDAYS.map(day => `<th>${day}</th>`).join('');
	const weekRows: string[] = [];
	for (let w = 0; w < result.days.length; w += 7) {
		const cells = result.days.slice(w, w + 7).map(day => {
			const cls = day.inMonth ? 'jdv-cal-day' : 'jdv-cal-day jdv-cal-out';
			const items = day.items.map(item =>
				`<a class="jdv-link jdv-cal-item" href="joplin://x-callback-url/openNote?id=${encodeURIComponent(item.noteId)}">${escapeHtml(item.title)}</a>`
			).join('');
			return `<td class="${cls}"><div class="jdv-cal-num">${day.dayOfMonth}</div>${items}</td>`;
		}).join('');
		weekRows.push(`<tr>${cells}</tr>`);
	}
	return (
		'<div class="jdv-result">'
		+ `<div class="jdv-cal-title">${escapeHtml(result.monthLabel)}</div>`
		+ `<table class="jdv-cal"><thead><tr>${headerRow}</tr></thead><tbody>${weekRows.join('')}</tbody></table>`
		+ `<div class="jdv-count">заметок в месяце: ${result.placed}</div>`
		+ '</div>'
	);
}

/** Единая точка рендера исхода запроса. */
export function renderOutcome(outcome: ExecuteOutcome): string {
	switch (outcome.kind) {
		case 'table':
			return renderTable(outcome);
		case 'list':
			return renderList(outcome);
		case 'task':
			return renderTaskList(outcome);
		case 'calendar':
			return renderCalendar(outcome);
		case 'message':
			return renderMessage(outcome.text);
	}
}

export function renderError(error: unknown): string {
	const message = error instanceof Error ? error.message : String(error);
	return `<div class="jdv-error">Dataview: ошибка запроса — ${escapeHtml(message)}</div>`;
}

export function renderMessage(text: string): string {
	return `<div class="jdv-info">${escapeHtml(text)}</div>`;
}
