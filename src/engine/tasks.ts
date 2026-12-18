import { JdvValue } from './types';

/**
 * Задачи из тел заметок: пункты чек-листов `- [ ]` / `- [x]` с inline-полями
 * и тегами в строке задачи. Тудушки Joplin (заметки-задачи) — отдельные
 * заметки, в исполнителе TASK превращаются в псевдозадачи (kind 'todo').
 */

export interface TaskMeta {
	/** `c:<noteId>:<line>` (чек-лист) или `t:<noteId>` (тудушка). */
	id: string;
	noteId: string;
	parentId: string;
	kind: 'checklist' | 'todo';
	/** Текст задачи после чекбокса (без полей? нет — с полями, как написано). */
	text: string;
	completed: boolean;
	/** Индекс строки в теле (чек-лист) или -1 (тудушка). */
	line: number;
	/** ISO-дата из поля due:: или null. */
	due: string | null;
	fields: Record<string, JdvValue>;
	tags: string[];
}

const CHECKBOX_RE = /^(\s*)[-+*]\s+\[( |x|X)\]\s*(.*)$/;

/** Разбор задач из тела: с учётом код-блоков (``` их пропускаем). */
export function parseTasks(body: string, noteId: string, parentId: string): TaskMeta[] {
	const tasks: TaskMeta[] = [];
	const lines = body.split(/\r?\n/);
	let inFence = false;

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		if (/^\s*```/.test(line)) {
			inFence = !inFence;
			continue;
		}
		if (inFence) continue;

		const m = CHECKBOX_RE.exec(line);
		if (!m) continue;

		const completed = m[2] !== ' ';
		const rest = m[3].trim();
		if (!rest) continue;

		const fields = parseTaskFields(rest);
		const text = rest;
		const dueRaw = fields['due'];
		const due = typeof dueRaw === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dueRaw) ? dueRaw.slice(0, 10) : null;

		tasks.push({
			id: `c:${noteId}:${i}`,
			noteId,
			parentId,
			kind: 'checklist',
			text,
			completed,
			line: i,
			due,
			fields,
			tags: extractTaskTags(text),
		});
	}

	return tasks;
}

/**
 * Inline-поля в строке задачи. Две формы:
 *  - скобочная, как в Dataview: `[ключ:: значение]`;
 *  - «голая»: ключ — последнее слово перед `::` (текст задачи — предложение).
 */
function parseTaskFields(text: string): Record<string, JdvValue> {
	const fields: Record<string, JdvValue> = {};
	let rest = text;

	const bracketRe = /\[([^\]:]+)::([^\]]*)\]/g;
	let bm: RegExpExecArray | null;
	while ((bm = bracketRe.exec(text)) !== null) {
		const key = bm[1].trim();
		if (key) fields[key] = bm[2].trim();
	}
	rest = text.replace(bracketRe, ' ');

	const keyRe = /(^|[\s(])([^\s:][^:]{0,63}?)::/g;
	const marks: { key: string; keyStart: number; valueStart: number }[] = [];
	let m: RegExpExecArray | null;
	keyRe.lastIndex = 0;
	while ((m = keyRe.exec(rest)) !== null) {
		const full = m[2].trim();
		if (!full) continue;
		const words = full.split(/\s+/);
		const key = words[words.length - 1];
		marks.push({
			key,
			keyStart: m.index + m[0].length - 2 - key.length,
			valueStart: m.index + m[0].length,
		});
	}
	for (let i = 0; i < marks.length; i++) {
		const end = i + 1 < marks.length ? marks[i + 1].keyStart : rest.length;
		let raw = rest.slice(marks[i].valueStart, end).trim();
		// Хвостовые #теги — не часть значения (они уходят в tags).
		raw = raw.replace(/(\s+#[\p{L}\p{N}\-_/]+)+$/u, '').trim();
		if (raw === '') continue;
		if (!(marks[i].key in fields)) fields[marks[i].key] = raw;
	}
	return fields;
}

const TAG_RE = /(^|[\s(,])#([\p{L}\p{N}][\p{L}\p{N}\-_/]*)/u;

export function extractTaskTags(text: string): string[] {
	const tags = new Set<string>();
	let searchFrom = 0;
	for (;;) {
		const m = TAG_RE.exec(text.slice(searchFrom));
		if (!m) break;
		tags.add(m[2]);
		searchFrom += m.index + m[1].length + 1;
	}
	return Array.from(tags);
}
