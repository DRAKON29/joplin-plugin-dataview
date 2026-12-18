import { NoteMeta } from '../src/engine/types';
import { TaskMeta } from '../src/engine/tasks';
import { NoteStore } from '../src/engine/store';

export function makeNote(overrides: Partial<NoteMeta> & { id: string }): NoteMeta {
	return {
		title: `Note ${overrides.id}`,
		parentId: 'nb1',
		isTodo: false,
		todoCompleted: false,
		todoDue: 0,
		created: 0,
		updated: 0,
		sourceUrl: '',
		frontmatter: {},
		fields: {},
		tags: [],
		...overrides,
	};
}

export function makeTask(overrides: Partial<TaskMeta> & { id: string; noteId: string }): TaskMeta {
	return {
		parentId: 'nb1',
		kind: 'checklist',
		text: overrides.text ?? `Task ${overrides.id}`,
		completed: false,
		line: 0,
		due: null,
		fields: {},
		tags: [],
		...overrides,
	};
}

export function makeStore(notes: NoteMeta[], tasks: TaskMeta[] = []): NoteStore {
	const store = new NoteStore();
	store.setNotebooks([
		{ id: 'nb1', title: 'Проекты', parentId: '' },
		{ id: 'nb2', title: 'Подпроекты', parentId: 'nb1' },
		{ id: 'nb3', title: 'Архив', parentId: '' },
	]);
	const byNote = new Map<string, TaskMeta[]>();
	for (const task of tasks) {
		const list = byNote.get(task.noteId) ?? [];
		list.push(task);
		byNote.set(task.noteId, list);
	}
	for (const note of notes) store.upsertNote(note, byNote.get(note.id) ?? [], []);
	return store;
}
