/**
 * Разбор ссылок из тела заметки: вики-ссылки `[[цель|подпись]]`
 * (цель — заголовок заметки) и joplin-ссылки `[:/<noteId>]`.
 * Код-блоки игнорируются.
 */

export interface LinkRef {
	/** noteId для `:/id`-ссылок; отсутствует для вики-целей (резолвится по заголовку). */
	noteId?: string;
	title: string;
}

export interface ParsedLinks {
	refs: LinkRef[];
}

const WIKI_RE = /\[\[([^\]|#]+?)(#[^\]|]*)?(?:\|([^\]]*))?\]\]/g;
const JOPLIN_RE = /\[:\/([a-f0-9]{32})(#[^\]]*)?(?:\|([^\]]*))?\]/gi;

export function parseLinks(body: string): ParsedLinks {
	const refs: LinkRef[] = [];
	const seen = new Set<string>();

	const lines = body.split(/\r?\n/);
	let inFence = false;
	const chunks: string[] = [];
	for (const line of lines) {
		if (/^\s*```/.test(line)) {
			inFence = !inFence;
			continue;
		}
		if (!inFence) chunks.push(line);
	}
	const text = chunks.join('\n');

	let m: RegExpExecArray | null;
	WIKI_RE.lastIndex = 0;
	while ((m = WIKI_RE.exec(text)) !== null) {
		const title = m[1].trim();
		if (!title) continue;
		const key = 'w:' + title.toLowerCase();
		if (!seen.has(key)) {
			seen.add(key);
			refs.push({ title });
		}
	}
	JOPLIN_RE.lastIndex = 0;
	while ((m = JOPLIN_RE.exec(text)) !== null) {
		const noteId = m[1].toLowerCase();
		const key = 'j:' + noteId;
		if (!seen.has(key)) {
			seen.add(key);
			const display = (m[3] ?? '').trim();
			refs.push({ noteId, title: display || noteId });
		}
	}

	return { refs };
}
