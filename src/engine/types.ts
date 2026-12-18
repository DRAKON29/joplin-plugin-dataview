/**
 * Общие типы метаданных заметок для индекса Dataview.
 *
 * Значения полей — подмножество Dataview-типов, достаточное для среза M1:
 * строки, числа, булевы, списки строк (tags) и null. Даты хранятся как
 * строки ISO / миллисекунды; сравнение дат выполняется при вычислении
 * выражений (см. dql/values.ts).
 */
export type JdvValue = string | number | boolean | string[] | null;

/** Пометка-ссылка на заметку (аналог file.link в Dataview) — рендерится как ссылка. */
export interface LinkValue {
	link: true;
	noteId: string;
	text: string;
}

export function isLinkValue(v: unknown): v is LinkValue {
	return typeof v === 'object' && v !== null && (v as LinkValue).link === true;
}

/** Значение ячейки результата: скаляры, ссылки, списки (в т.ч. вложенные). */
export type CellValue = JdvValue | LinkValue | CellValue[];

/** Метаданные одной заметки, собранные индексом. */
export interface NoteMeta {
	id: string;
	title: string;
	parentId: string;
	isTodo: boolean;
	todoCompleted: boolean;
	/** Мс эпохи или 0. */
	todoDue: number;
	/** Мс эпохи или 0. */
	created: number;
	/** Мс эпохи или 0. */
	updated: number;
	sourceUrl: string;
	/** YAML frontmatter в начале заметки. */
	frontmatter: Record<string, JdvValue>;
	/** Inline-поля из тела: `key:: value`. */
	fields: Record<string, JdvValue>;
	/** Inline- #теги (включая вложенные a/b) + теги из frontmatter. */
	tags: string[];
}
