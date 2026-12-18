import { DateTime, Duration } from 'luxon';
import { Link, Literal } from '../dataview-core/data-model/value';
import { DataArray } from '../dataview-core/api/data-array';
import { DEFAULT_QUERY_SETTINGS, QuerySettings } from '../dataview-core/settings';
import { NoteStore } from '../engine/store';
import { CellValue } from '../engine/types';
import { noteToObject } from '../dql/objects';
import { literalToCell } from '../dql/literal';
import { renderTaskList } from '../render/table';

/**
 * Объект `dv` для блоков ```dataviewjs (веха M4).
 *
 * Код исполняется в webview плагина через new Function('dv', code) —
 * поэтому весь API синхронный и работает поверх NoteStore в памяти.
 * Ограничение: dv.current() === null (Joplin не передаёт noteId в опции
 * рендера — текущая заметка недоступна, см. docs/ROADMAP.md).
 */

const SETTINGS: QuerySettings = { ...DEFAULT_QUERY_SETTINGS, renderNullAs: '–' };

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

/** Значение dv-вызова → CellValue для рендера (строки, ссылки, страницы). */
/** Публичная обёртка: неизвестное значение dv → CellValue. */
export function dvValueToCell(value: unknown): CellValue {
	return toCell(value);
}

function toCell(value: unknown): CellValue {
	if (value === null || value === undefined) return '';
	if (value instanceof Link) {
		// Вендорный Link (например, p.file.link) — рендерится кликабельным.
		return { link: true, noteId: value.path, text: value.display ?? value.path };
	}
	if (typeof value === 'object' && !Array.isArray(value) && !(value instanceof DateTime) && !(value instanceof Duration)) {
		const maybeLink = value as { link?: unknown; path?: string; display?: string };
		if (maybeLink.link === true) {
			return { link: true, noteId: String(maybeLink.path), text: maybeLink.display ?? maybeLink.path ?? '' };
		}
		// Страница (DataObject) — ссылка на неё
		const file = (value as { file?: { link?: unknown } }).file;
		if (file && (file.link as { link?: unknown })?.link === true) {
			const link = file.link as { path: string; display?: string };
			return { link: true, noteId: link.path, text: link.display ?? link.path };
		}
	}
	if (typeof value === 'object' && (value as { toISODate?: unknown }).toISODate) {
		return (value as DateTime).toISODate() ?? '';
	}
	if (Array.isArray(value)) return value.map(toCell);
	if (typeof value === 'function') return String(value);
	return value as CellValue;
}

function renderValue(value: unknown): string {
	const cell = toCell(value);
	if (Array.isArray(cell)) {
		if (cell.length === 0) return '–';
		return cell.map(inner => renderValue(inner)).join(', ');
	}
	if (typeof cell === 'object' && cell !== null && 'link' in cell) {
		const link = cell as { noteId: string; text: string };
		return `<a class="jdv-link" href="joplin://x-callback-url/openNote?id=${encodeURIComponent(link.noteId)}">${escapeHtml(link.text)}</a>`;
	}
	const text = cell === null || cell === undefined || cell === '' ? '–' : String(cell);
	return escapeHtml(text);
}

export function createDvApi(store: NoteStore, sink: string[], currentObj?: Record<string, Literal> | null): Record<string, unknown> {
	/** Строка-источник dv.pages: '"путь"', '#тег', '[[заметка]]' или '' (все). */
	function pagesFrom(sourceStr?: string): { noteId: string; title: string; obj: Record<string, Literal> }[] {
		const src = (sourceStr ?? '').trim();
		const rows: { noteId: string; title: string; obj: Record<string, Literal> }[] = [];
		const notes = store.allNotes();
		if (src === '') return notes.map(n => ({ noteId: n.id, title: n.title, obj: noteToObject(n, store) }));

		if (src.startsWith('"') && src.endsWith('"')) {
			const prefix = src.slice(1, -1).replace(/\/+$/, '').toLowerCase();
			for (const n of notes) {
				const path = store.notebookPath(n.parentId).toLowerCase();
				if (path === prefix || path.startsWith(`${prefix}/`)) {
					rows.push({ noteId: n.id, title: n.title, obj: noteToObject(n, store) });
				}
			}
			return rows;
		}
		if (src.startsWith('#')) {
			const tag = src.slice(1).toLowerCase();
			for (const n of notes) {
				if (n.tags.some(t => {
					const lt = t.toLowerCase();
					return lt === tag || lt.startsWith(`${tag}/`);
				})) rows.push({ noteId: n.id, title: n.title, obj: noteToObject(n, store) });
			}
			return rows;
		}
		if (src.startsWith('[[') && src.endsWith(']]')) {
			const target = store.resolveNoteRef(src.slice(2, -2).trim());
			if (target) {
				for (const ref of store.inlinksOf(target.id)) {
					if (ref.noteId) {
						const n = store.getNote(ref.noteId);
						if (n) rows.push({ noteId: n.id, title: n.title, obj: noteToObject(n, store) });
					}
				}
			}
			return rows;
		}
		// Голое слово — пробуем как блокнот, затем как тег.
		const byFolder = pagesFrom(`"${src}"`);
		return byFolder.length ? byFolder : pagesFrom(`#${src}`);
	}

	function pageObject(noteId: string): Record<string, Literal> | null {
		const note = store.getNote(noteId);
		if (!note) return null;
		const obj = noteToObject(note, store);
		const tasks = store.tasksOf(noteId);
		if (tasks.length || note.isTodo) {
			const taskObjs = tasks.map(t => ({
				__taskId: t.id,
				text: t.text,
				completed: t.completed,
				due: t.due,
				line: t.line,
				tags: [...t.tags],
				link: Link.file(t.noteId, false, t.text),
				noteTitle: note.title,
			}));
			if (note.isTodo) {
				taskObjs.unshift({
					__taskId: `t:${note.id}`,
					text: note.title,
					completed: note.todoCompleted,
					due: note.todoDue > 0 ? new Date(note.todoDue).toISOString().slice(0, 10) : null,
					line: -1,
					tags: [...note.tags],
					link: Link.file(note.id, false, note.title),
					noteTitle: note.title,
				});
			}
			const fileObj = { ...(obj.file as unknown as Record<string, unknown>), tasks: DataArray.wrap(taskObjs, SETTINGS) };
			obj.file = fileObj as unknown as Literal;
		}
		return obj;
	}

	const api: Record<string, unknown> = {
		pages: (sourceStr?: string) => DataArray.wrap(
			pagesFrom(sourceStr).map(r => r.obj),
			SETTINGS,
		),
		page: (ref: string) => {
			const obj = typeof ref === 'string' ? pageObjectByRef(ref) : null;
			return obj ?? null;
		},
		current: () => (currentObj ? DataArray.wrap([currentObj], SETTINGS)[0] : null),
		list: (items: Iterable<unknown>) => {
			const arr = Array.isArray(items) ? items : Array.from(items ?? []);
			const lis = arr.map(item => `<li>${renderValue(item)}</li>`).join('');
			sink.push(`<ul class="jdv-list">${lis}</ul>`);
		},
		table: (headers: unknown, rows: Iterable<unknown> | null) => {
			const headCells = ((Array.isArray(headers) ? headers : Array.from(headers as Iterable<unknown> ?? [])) as unknown[])
				.map(h => `<th>${escapeHtml(String(toCell(h) ?? ''))}</th>`).join('');
			const rowList: unknown[] = rows === undefined || rows === null
				? []
				: DataArray.isDataArray(rows) ? rows.array() : Array.isArray(rows) ? rows : Array.from(rows);
			const bodyRows = rowList
				.map(row => {
					const cells = Array.isArray(row) || DataArray.isDataArray(row)
						? Array.from(row as Iterable<unknown>).map(renderValue)
						: [renderValue(row)];
					return `<tr>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`;
				}).join('');
			sink.push(`<table class="jdv-table"><thead><tr>${headCells}</tr></thead><tbody>${bodyRows}</tbody></table>`);
		},
		taskList: (tasks: Iterable<unknown>) => {
			const arr = Array.isArray(tasks) ? tasks : Array.from(tasks ?? []);
			const items = arr.map((raw: Record<string, unknown>) => ({
				taskId: String(raw.__taskId ?? ''),
				noteId: String(raw.link && (raw.link as { path?: string }).path ? (raw.link as { path: string }).path : ''),
				noteTitle: String(raw.noteTitle ?? ''),
				completed: raw.completed === true,
				text: String(raw.text ?? ''),
				due: raw.due ? String(raw.due) : '',
			}));
			sink.push(renderTaskListHtml({ kind: 'task', items, totalMatched: items.length }));
		},
		el: (tag: string, text: unknown) => {
			const safeTag = /^[a-z0-9]+$/i.test(String(tag)) ? String(tag).toLowerCase() : 'span';
			sink.push(`<${safeTag} class="jdv-dv">${renderValue(text)}</${safeTag}>`);
		},
		header: (level: number, text: unknown) => {
			const safeLevel = Math.min(6, Math.max(1, Math.floor(Number(level) || 1)));
			sink.push(`<h${safeLevel} class="jdv-dv">${escapeHtml(String(toCell(text) ?? ''))}</h${safeLevel}>`);
		},
		array: (items: Iterable<unknown>) => DataArray.wrap(Array.from(items ?? []), SETTINGS),
		luxon: { DateTime, Duration },
		noteId: (ref: string) => store.resolveNoteRef(String(ref))?.id ?? null,
	};

	function pageObjectByRef(ref: string): Record<string, Literal> | null {
		const byRef = store.resolveNoteRef(String(ref));
		return byRef ? pageObject(byRef.id) : null;
	}

	return api;
}

/** Рендер списка задач в HTML (общий с render/table). */
export function renderTaskListHtml(result: { kind: 'task'; items: { taskId: string; noteId: string; noteTitle: string; completed: boolean; text: string; due: CellValue }[]; totalMatched: number }): string {
	return renderTaskList(result);
}

