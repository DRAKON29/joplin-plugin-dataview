import { JdvValue } from './types';

/**
 * Разбор содержимого заметки: YAML frontmatter (подмножество), inline-поля
 * `key:: value` и #теги. Парсеры чистые — без зависимости от API Joplin,
 * покрыты юнит-тестами в tests/fields.test.ts.
 */

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/** Данные одной заметки, извлечённые из markdown-текста. */
export interface ParsedBody {
	frontmatter: Record<string, JdvValue>;
	fields: Record<string, JdvValue>;
	tags: string[];
}

export function parseNoteBody(body: string): ParsedBody {
	const frontmatter = parseFrontmatter(body);
	const bodyWithoutFrontmatter = FRONTMATTER_RE.test(body)
		? body.replace(FRONTMATTER_RE, '')
		: body;
	const withoutCode = stripCodeBlocks(bodyWithoutFrontmatter);
	return {
		frontmatter,
		fields: parseInlineFields(withoutCode),
		tags: extractTags(`${serializeFrontmatterTags(frontmatter)}\n${withoutCode}`),
	};
}

// ---------------------------------------------------------------- frontmatter

/**
 * Ограниченное YAML-подмножество (достаточно для метаданных заметок):
 *   key: value
 *   key: [a, b, c]
 *   key:\n  - a\n  - b     (блочные списки)
 * Значения: строки (можно в кавычках), числа, true/false, списки.
 */
export function parseFrontmatter(body: string): Record<string, JdvValue> {
	const m = FRONTMATTER_RE.exec(body);
	if (!m) return {};
	return parseYamlSubset(m[1]);
}

export function parseYamlSubset(text: string): Record<string, JdvValue> {
	const result: Record<string, JdvValue> = {};
	const lines = text.split(/\r?\n/);
	let currentKey: string | null = null;
	let listBuffer: string[] | null = null;

	const flushList = () => {
		if (currentKey !== null && listBuffer !== null) {
			result[currentKey] = listBuffer;
		}
		listBuffer = null;
	};

	for (const rawLine of lines) {
		const line = rawLine.replace(/\t/g, '    ');
		if (!line.trim() || line.trim().startsWith('#')) continue;

		const listItem = /^\s+-\s?(.*)$/.exec(line);
		if (listItem && currentKey !== null) {
			if (listBuffer === null) listBuffer = [];
			const v = scalarValue(listItem[1].trim());
			listBuffer.push(v === null ? '' : String(v));
			continue;
		}

		const pair = /^([^\s:][^:]*?):\s?(.*)$/.exec(line.trim());
		if (!pair) continue;

		flushList();
		const key = pair[1].trim();
		const rawValue = pair[2].trim();
		currentKey = key;

		if (rawValue === '') {
			// Может быть началом блочного списка; если следующий элемент
			// окажется не списком — останется null и будет перезаписан ниже.
			listBuffer = null;
			result[key] = null;
		} else {
			result[key] = scalarValue(rawValue);
		}
	}
	flushList();

	return result;
}

function scalarValue(raw: string): JdvValue {
	const s = raw.trim();
	if (s === '') return null;
	if (s === 'true') return true;
	if (s === 'false') return false;
	if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
	// Инлайн-список [a, b]
	if (s.startsWith('[') && s.endsWith(']')) {
		const inner = s.slice(1, -1).trim();
		if (inner === '') return [];
		return inner.split(',').map(item => scalarValue(item.trim())).map(v => String(v)) as string[];
	}
	const unquoted = stripQuotes(s);
	return unquoted === null ? s : unquoted;
}

function stripQuotes(s: string): string | null {
	if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) {
		return s.slice(1, -1);
	}
	return null;
}

function serializeFrontmatterTags(fm: Record<string, JdvValue>): string {
	const t = fm.tags;
	if (!t) return '';
	if (Array.isArray(t)) return t.map(tag => `#${tag}`).join(' ');
	return `#${String(t)}`;
}

// --------------------------------------------------------------- inline fields

/**
 * Inline-поля в стиле Dataview: `key:: value` в обычных строках, пунктах
 * списка и элементах чек-листов (маркеры `- `, `* `, `[ ]` в начале строки
 * снимаются). Несколько полей в одной строке поддерживаются: значение поля
 * длится до следующего `ключ::` в той же строке.
 */
export function parseInlineFields(text: string): Record<string, JdvValue> {
	const fields: Record<string, JdvValue> = {};
	const keyRe = /(^|[\s(])([^\s:][^:\n]{0,63}?)::/g;

	for (const rawLine of text.split(/\r?\n/)) {
		const line = rawLine.replace(/^\s*(?:[-+*]\s+)?(?:\[[xX ]\]\s*)?/, '');
		const keys: { key: string; keyStart: number; valueStart: number; valueEnd: number }[] = [];
		keyRe.lastIndex = 0;
		let m: RegExpExecArray | null;
		while ((m = keyRe.exec(line)) !== null) {
			let key = m[2].trim();
			if (!key) continue;
			// В середине строки ключом считается последнее слово перед `::`
			// ("a:: 1 b:: два" → b::два); ключи в начале строки могут содержать пробелы.
			if (m[1] !== '') {
				const words = key.split(/\s+/);
				key = words[words.length - 1];
			}
			keys.push({
				key,
				keyStart: m.index + m[0].length - 2 - key.length, // минус '::' и длина ключа
				valueStart: m.index + m[0].length, // сразу после `::`
				valueEnd: line.length,
			});
		}
		// Значение каждого поля — до начала следующего ключа в этой строке.
		for (let i = 0; i < keys.length - 1; i++) {
			keys[i].valueEnd = keys[i + 1].keyStart;
		}
		for (const entry of keys) {
			const rawValue = line.slice(entry.valueStart, entry.valueEnd).trim();
			if (rawValue === '') continue;
			fields[entry.key] = parseFieldValue(rawValue);
		}
	}
	return fields;
}

function parseFieldValue(raw: string): JdvValue {
	// Снимаем markdown-обёртки: **bold**, *italic*
	let s = raw.trim();
	while (s.length >= 4 && /^\*\*.*\*\*$/.test(s)) s = s.slice(2, -2).trim();
	return scalarValue(s);
}

// ----------------------------------------------------------------------- tags

const TAG_RE = /(^|[\s(,])#([\p{L}\p{N}][\p{L}\p{N}\-_/]*)/gu;

export function extractTags(text: string): string[] {
	const tags = new Set<string>();
	let m: RegExpExecArray | null;
	TAG_RE.lastIndex = 0;
	while ((m = TAG_RE.exec(text)) !== null) {
		tags.add(m[2]);
	}
	return Array.from(tags);
}

// ------------------------------------------------------------------ utilities

function stripCodeBlocks(text: string): string {
	const lines = text.split(/\r?\n/);
	const out: string[] = [];
	let inFence = false;
	for (const line of lines) {
		if (/^\s*```/.test(line)) {
			inFence = !inFence;
			continue;
		}
		if (!inFence) out.push(line);
	}
	return out.join('\n');
}
