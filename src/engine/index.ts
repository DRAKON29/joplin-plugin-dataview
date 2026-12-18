import joplin from 'api';

import { parseNoteBody } from './fields';
import { parseTasks } from './tasks';
import { parseLinks } from './links';
import { NoteStore } from './store';
import { NoteMeta } from './types';

/**
 * Индекс заметок: стартовый полный скан + инкрементальные обновления
 * (onNoteChange с дебаунсом) + полный пересбор после каждой синхронизации.
 * Хранит только метаданные (список NOTE_FIELDS), заметки не изменяет.
 */

const NOTE_FIELDS = [
	'id',
	'parent_id',
	'title',
	'is_todo',
	'todo_due',
	'todo_completed',
	'user_created_time',
	'user_updated_time',
	'source_url',
	'body',
];

const PAGE_SIZE = 100;
const DEBOUNCE_MS = 150;

export class IndexService {
	private started = false;
	private pendingRefresh = new Set<string>();
	private refreshTimer: ReturnType<typeof setTimeout> | null = null;
	private refreshingNow = new Set<string>();

	public constructor(private readonly store: NoteStore, private readonly log?: (line: string) => void) {}

	/** Запускается один раз из onStart; не блокирует приложение. */
	public async start(): Promise<void> {
		if (this.started) return;
		this.started = true;
		await this.loadNotebooks();
		await this.fullScan();
		console.info(`Dataview: индекс построен, заметок: ${this.store.notesCount}`);
	}

	/** Полный пересбор (после синхронизации). */
	public async resync(): Promise<void> {
		if (!this.started) return;
		await this.loadNotebooks();
		await this.fullScan();
	}

	public async loadNotebooks(): Promise<void> {
		const notebooks: { id: string; title: string; parentId: string }[] = [];
		let page = 1;
		let hasMore = true;
		while (hasMore) {
			const response = await joplin.data.get(['folders'], {
				fields: ['id', 'title', 'parent_id'],
				page,
				limit: PAGE_SIZE,
			});
			for (const item of response.items) {
				notebooks.push({ id: item.id, title: item.title, parentId: item.parent_id });
			}
			hasMore = response.has_more;
			page += 1;
		}
		this.store.setNotebooks(notebooks);
	}

	public async fullScan(): Promise<void> {
		let page = 1;
		let hasMore = true;
		while (hasMore) {
			const response = await joplin.data.get(['notes'], {
				fields: NOTE_FIELDS,
				page,
				limit: PAGE_SIZE,
			});
			for (const item of response.items) {
				this.store.upsertNote(...noteWithMeta(item));
			}
			hasMore = response.has_more;
			page += 1;
		}
	}

	/** Отложенное обновление одной заметки (вызывается из onNoteChange). */
	public scheduleRefresh(noteId: string): void {
		const had = this.pendingRefresh.has(noteId);
		this.pendingRefresh.add(noteId);
		if (this.refreshTimer !== null) clearTimeout(this.refreshTimer);
		this.refreshTimer = setTimeout(() => {
			void this.refreshPending();
		}, DEBOUNCE_MS);
		this.log?.(`scheduleRefresh: id=${noteId.slice(0, 8)} new=${!had} debounce=${DEBOUNCE_MS}мс`);
	}

	private async refreshPending(): Promise<void> {
		this.refreshTimer = null;
		const ids = Array.from(this.pendingRefresh);
		this.pendingRefresh.clear();
		this.log?.(`refreshPending: start ids=${ids.map(i => i.slice(0, 8)).join(',')}`);
		for (const id of ids) {
			// Последовательное обновление: Joplin не любит параллельные запросы из плагина.
			await this.refreshNote(id);
		}
		this.log?.(`refreshPending: done`);
	}

	public async refreshNote(noteId: string): Promise<void> {
		if (this.refreshingNow.has(noteId)) {
			this.pendingRefresh.add(noteId);
			return;
		}
		this.refreshingNow.add(noteId);
		try {
			const note = await joplin.data.get(['notes', noteId], { fields: NOTE_FIELDS });
			if (note && note.id) {
				this.store.upsertNote(...noteWithMeta(note));
				this.log?.(`refreshNote: ok id=${noteId.slice(0, 8)}`);
			} else {
				this.store.removeNote(noteId);
				this.log?.(`refreshNote: removed id=${noteId.slice(0, 8)}`);
			}
		} catch (error) {
			// Заметка могла быть удалена; сетевые ошибки игнорируем —
			// следующий resync вернёт консистентность.
			console.warn(`Dataview: не удалось обновить заметку ${noteId}`, error);
		} finally {
			this.refreshingNow.delete(noteId);
		}
	}
}

/** Joplin-запись → [NoteMeta, TaskMeta[], LinkRef[]] для upsertNote. */
export function noteWithMeta(note: Record<string, unknown>): [ReturnType<typeof parseNoteData>, ReturnType<typeof parseTasks>, ReturnType<typeof parseLinks>['refs']] {
	const meta = parseNoteData(note);
	const body = typeof note.body === 'string' ? note.body : '';
	const tasks = parseTasks(body, meta.id, meta.parentId);
	const links = parseLinks(body).refs;
	return [meta, tasks, links];
}

/** Joplin-запись → NoteMeta. */
export function parseNoteData(note: Record<string, unknown>): NoteMeta {
	const body = typeof note.body === 'string' ? note.body : '';
	const parsed = parseNoteBody(body);
	return {
		id: String(note.id),
		title: String(note.title ?? ''),
		parentId: String(note.parent_id ?? ''),
		isTodo: Boolean(note.is_todo),
		todoCompleted: Boolean(note.todo_completed),
		todoDue: Number(note.todo_due ?? 0),
		created: Number(note.user_created_time ?? 0),
		updated: Number(note.user_updated_time ?? 0),
		sourceUrl: String(note.source_url ?? ''),
		frontmatter: parsed.frontmatter,
		fields: parsed.fields,
		tags: parsed.tags,
	};
}
