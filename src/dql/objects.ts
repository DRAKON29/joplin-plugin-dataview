import { DateTime } from 'luxon';
import { DataObject, Link, Literal } from '../dataview-core/data-model/value';
import { NoteMeta } from '../engine/types';
import { NoteStore } from '../engine/store';

/**
 * NoteMeta (наш индекс) → DataObject (модель страниц dataview-core):
 * frontmatter и inline-поля на верхнем уровне + вложенный объект `file`
 * с неявными полями, как в Dataview (file.name/path/link/mtime/inlinks/…).
 */
export function noteToObject(note: NoteMeta, store: NoteStore): DataObject {
	const folderPath = store.notebookPath(note.parentId);
	const file: DataObject = {
		name: note.title,
		title: note.title,
		path: folderPath ? `${folderPath}/${note.title}` : note.title,
		folder: folderPath,
		ext: 'md',
		// Путь ссылки — id заметки: наш рендерер строит joplin-ссылку по нему.
		link: Link.file(note.id, false, note.title),
		ctime: note.created > 0 ? DateTime.fromMillis(note.created) : null,
		mtime: note.updated > 0 ? DateTime.fromMillis(note.updated) : null,
		tags: [...note.tags],
		etags: note.tags.map(tag => tag.toLowerCase()),
	};

	// Ссылки: входящие (бэклинки) и исходящие — массивы Link (класс ядра,
	// literalToCell рендерит их кликабельными); неразрешённые цели — строки.
	const toLink = (ref: { noteId?: string; title: string }): Literal => {
		const id = ref.noteId ?? store.resolveNoteRef(ref.title)?.id;
		return id ? Link.file(id, false, ref.title) : ref.title;
	};
	file.inlinks = store.inlinksOf(note.id).map(toLink);
	file.outlinks = store.outlinksOf(note.id).map(toLink);

	return {
		...note.frontmatter,
		...note.fields,
		tags: [...note.tags],
		etags: note.tags.map(tag => tag.toLowerCase()),
		file,
	};
}
