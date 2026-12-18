import { NoteMeta } from './types';
import { TaskMeta } from './tasks';
import { LinkRef } from './links';

/**
 * In-memory хранилище метаданных заметок, задач, ссылок и блокнотов.
 * Наполняется IndexService (полный скан + инкрементальные обновления)
 * и читается исполнителем DQL (dql/execute.ts) без обращения к API Joplin.
 */

export interface NotebookInfo {
	id: string;
	title: string;
	parentId: string;
}

export class NoteStore {
	private notes = new Map<string, NoteMeta>();
	private tasks = new Map<string, TaskMeta[]>();
	private outlinks = new Map<string, LinkRef[]>();
	private notebooks = new Map<string, NotebookInfo>();
	private pathCache = new Map<string, string>();

	public upsertNote(meta: NoteMeta, tasks: TaskMeta[], links: LinkRef[]): void {
		this.notes.set(meta.id, meta);
		this.tasks.set(meta.id, tasks);
		this.outlinks.set(meta.id, links);
	}

	public removeNote(id: string): void {
		this.notes.delete(id);
		this.tasks.delete(id);
		this.outlinks.delete(id);
	}

	public getNote(id: string): NoteMeta | undefined {
		return this.notes.get(id);
	}

	public allNotes(): NoteMeta[] {
		return Array.from(this.notes.values());
	}

	public tasksOf(noteId: string): TaskMeta[] {
		return this.tasks.get(noteId) ?? [];
	}

	public allTasks(): TaskMeta[] {
		const out: TaskMeta[] = [];
		for (const list of this.tasks.values()) out.push(...list);
		return out;
	}

	/** Задача по id вида `c:<noteId>:<line>`; тудушки (`t:`) не хранятся. */
	public taskById(taskId: string): TaskMeta | undefined {
		const colon = taskId.indexOf(':', 2);
		if (taskId.startsWith('t:')) return undefined;
		if (colon < 0) return undefined;
		return this.tasksOf(taskId.slice(2, colon)).find(t => t.id === taskId);
	}

	public get notesCount(): number {
		return this.notes.size;
	}

	// ---------------------------------------------------------------- ссылки

	/** Заметка по id или точному (без регистра) заголовку. */
	public resolveNoteRef(ref: string): NoteMeta | undefined {
		const lower = ref.toLowerCase();
		for (const note of this.notes.values()) {
			if (note.id === ref || note.title.toLowerCase() === lower) return note;
		}
		return undefined;
	}

	public setOutlinks(noteId: string, refs: LinkRef[]): void {
		this.outlinks.set(noteId, refs);
	}

	/** Исходящие ссылки заметки. */
	public outlinksOf(noteId: string): LinkRef[] {
		return this.outlinks.get(noteId) ?? [];
	}

	/** Входящие ссылки (бэклинки): заметки, чьи outlinks указывают на данную. */
	public inlinksOf(noteId: string): LinkRef[] {
		const target = this.getNote(noteId);
		if (!target) return [];
		const targetTitle = target.title.toLowerCase();
		const out: LinkRef[] = [];
		for (const [sourceId, refs] of this.outlinks) {
			if (sourceId === noteId) continue;
			for (const ref of refs) {
				if (ref.noteId === noteId || (!ref.noteId && ref.title.toLowerCase() === targetTitle)) {
					const source = this.getNote(sourceId);
					out.push({ noteId: sourceId, title: source ? source.title : ref.title });
					break;
				}
			}
		}
		return out;
	}

	public setNotebooks(list: NotebookInfo[]): void {
		this.notebooks.clear();
		for (const nb of list) this.notebooks.set(nb.id, nb);
		this.pathCache.clear();
	}

	/** Полный путь блокнота «Родитель/Потомок» — для источника FROM "путь". */
	public notebookPath(id: string): string {
		if (this.pathCache.has(id)) return this.pathCache.get(id) as string;
		const parts: string[] = [];
		let cur = this.notebooks.get(id);
		const guard = new Set<string>();
		while (cur && !guard.has(cur.id)) {
			guard.add(cur.id);
			parts.unshift(cur.title);
			cur = cur.parentId ? this.notebooks.get(cur.parentId) : undefined;
		}
		const path = parts.join('/');
		this.pathCache.set(id, path);
		return path;
	}
}
