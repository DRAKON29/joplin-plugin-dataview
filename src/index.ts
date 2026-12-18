import joplin from 'api';
import { ContentScriptType } from 'api/types';

import { SETTING_ENABLE_DVJS, registerSettings } from './settings';
import { IndexService } from './engine/index';
import { NoteStore } from './engine/store';
import { toggleChecklistInBody } from './engine/toggle';
import { parseNoteData, noteWithMeta } from './engine/index';
import { parseDql } from './dql/parse';
import { noteToObject } from './dql/objects';
import { createQueryContext, evaluateInlineExpression, executeQuery } from './dql/execute';
import { renderInlineValue, renderMessage, renderOutcome, renderError } from './render/table';
import { createDvApi, dvValueToCell } from './dvjs/dv';
import { DataObject, Link, Literal } from './dataview-core/data-model/value';

/**
 * Dataview для Joplin: ядро запросов — вендоренный obsidian-dataview
 * (src/dataview-core, MIT), исполнение над нашим индексом. Поток:
 * cs/markdown-it.ts рендерит блоки/инлайн, hydrate.js шлёт сюда запросы
 * (query/inline/dvjs/toggle), результат возвращается как HTML.
 */

const CONTENT_SCRIPT_ID = 'ru.drakonlab.dataview.renderer';

// Трассировка toggle/wikilink-конвейера через отладочную заметку (плагинный
// console в лог приложения не идёт). Цикл записей исключён: события
// onNoteChange для самой отладочной заметки игнорируются. Выключить после
// диагностики.
const DEBUG = false;
const DEBUG_FOLDER_ID = '990c04bbaae74b9c841385bfe6d9b801';
let debugNoteId: string | null = null;
let debugLastWarn = 0;
let debugChain: Promise<void> = Promise.resolve();

async function debugLog(line: string): Promise<void> {
	if (!DEBUG) return;
	debugChain = debugChain.then(async () => {
		try {
			if (!debugNoteId) {
				const siblings = await joplin.data.get(['folders', DEBUG_FOLDER_ID, 'notes'], {
					fields: ['id', 'title'],
				});
				debugNoteId = siblings.items?.find((n: { title: string }) => n.title === 'Dataview debug')?.id ?? null;
			}
			if (!debugNoteId) {
				const created = await joplin.data.post(['notes'], null, {
					title: 'Dataview debug',
					parent_id: DEBUG_FOLDER_ID,
					body: line,
				});
				debugNoteId = created.id;
				return;
			}
			const note = await joplin.data.get(['notes', debugNoteId], { fields: ['body'] });
			const now = new Date();
			const stamp = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}.${String(now.getMilliseconds()).padStart(3, '0')}`;
			const body = ((note?.body as string) ?? '').split('\n').slice(-40).concat(`${stamp} ${line}`).join('\n');
			await joplin.data.put(['notes', debugNoteId], null, { body });
		} catch (error) {
			const now = Date.now();
			if (now - debugLastWarn > 60000) {
				debugLastWarn = now;
				console.warn('Dataview debugLog failed', error);
			}
		}
	});
}

interface QueryMessage {
	type?: string;
	kind?: string;
	query?: string;
	expr?: string;
	code?: string;
	ref?: string;
	noteId?: string;
	taskId?: string;
	to?: boolean;
}

joplin.plugins.register({
	onStart: async function () {
		await registerSettings();

		const store = new NoteStore();
		const index = new IndexService(store);

		async function currentNoteContext(): Promise<{ obj: DataObject | null }> {
			try {
				const note = await joplin.workspace.selectedNote();
				if (!note || !note.id) return { obj: null };
				const meta = parseNoteData(note as unknown as Record<string, unknown>);
				return { obj: noteToObject(meta, store) };
			} catch {
				return { obj: null };
			}
		}

		await joplin.contentScripts.register(
			ContentScriptType.MarkdownItPlugin,
			CONTENT_SCRIPT_ID,
			'./cs/markdown-it.js',
		);

		/**
		 * Переключение задачи из просмотрщика:
		 *  - `c:<noteId>:<line>` — пункт чек-листа: правим тело заметки
		 *    (свежего, не из индекса; фрагмент текста — из индекса);
		 *  - `t:<noteId>` — тудушка Joplin: выставляем todo_completed.
		 */
		async function toggleTask(taskId: string, to: boolean): Promise<{ ok: boolean; reason?: string }> {
			const colon = taskId.indexOf(':', 2);

			if (taskId.startsWith('t:')) {
				const noteId = taskId.slice(2);
				const note = await joplin.data.get(['notes', noteId], { fields: ['id'] });
				if (!note || !note.id) return { ok: false, reason: 'заметка-задача не найдена' };
				await joplin.data.put(['notes', noteId], null, { todo_completed: to ? Date.now() : 0 });
				return { ok: true };
			}

			if (!taskId.startsWith('c:') || colon <= 2) {
				return { ok: false, reason: 'неизвестный формат задачи' };
			}

			const noteId = taskId.slice(2, colon);
			const line = Number(taskId.slice(colon + 1));
			if (!Number.isInteger(line) || line < 0) return { ok: false, reason: 'неизвестный формат задачи' };

			const task = store.taskById(taskId);
			if (!task) return { ok: false, reason: 'задача не найдена в индексе — обновите запрос' };

			const fragment = task.text.length > 60 ? task.text.slice(0, 60) : task.text;
			const note = await joplin.data.get(['notes', noteId], { fields: ['body'] });
			if (!note || typeof note.body !== 'string') return { ok: false, reason: 'заметка не найдена' };

			const result = toggleChecklistInBody(note.body, line, fragment);
			if (!result.ok || result.body === undefined) {
				return { ok: false, reason: result.reason };
			}
			await joplin.data.put(['notes', noteId], null, { body: result.body });
			// Не полагаемся на onNoteChange для собственных правок —
			// обновляем индекс сразу.
			index.scheduleRefresh(noteId);
			return { ok: true };
		}

		await joplin.contentScripts.onMessage(CONTENT_SCRIPT_ID, async (message: unknown) => {
			const msg = message as QueryMessage;

			if (msg && msg.type === 'toggle') {
				const result = await toggleTask(msg.taskId ?? '', msg.to === true);
				return result;
			}

			if (msg && msg.type === 'openNote') {
				// Обычный клик по ссылке из блока — открыть заметку без
				// диалогов внешнего протокола.
				const noteId = typeof msg.noteId === 'string' ? msg.noteId : '';
				void debugLog(`openNote recv: id=${noteId.slice(0, 8)}`);
				try {
					await joplin.commands.execute('openNote', noteId);
					void debugLog('openNote: команда выполнена');
					return { ok: true };
				} catch (error) {
					void debugLog(`openNote THREW: ${String(error)}`);
					return { ok: false, reason: String(error) };
				}
			}

			if (msg && msg.type === 'wikilink') {
				// [[заголовок]] → адрес joplin-ссылки (резолв по индексу).
				const ref = typeof msg.ref === 'string' ? msg.ref.trim() : '';
				void debugLog(`wikilink resolve: ref=${ref}`);
				const note = ref ? store.resolveNoteRef(ref) : undefined;
				if (!note) {
					void debugLog(`wikilink: не найдена`);
					return { notFound: true };
				}
				void debugLog(`wikilink: найдена id=${note.id.slice(0, 8)}`);
				return { href: 'joplin://x-callback-url/openNote?id=' + encodeURIComponent(note.id) };
			}

			if (msg && msg.type === 'inline') {
				try {
					const expr = typeof msg.expr === 'string' ? msg.expr : '';
					const { obj } = await currentNoteContext();
					const context = createQueryContext();
					const value = evaluateInlineExpression(expr, context, obj ? { this: obj } : undefined);
					return { html: renderInlineValue(value) };
				} catch (error) {
					return { html: renderError(error) };
				}
			}

			if (msg && msg.type === 'inlinejs') {
				try {
					const code = typeof msg.expr === 'string' ? msg.expr : '';
					const { obj: current } = await currentNoteContext();
					const sink: string[] = [];
					const dv = createDvApi(store, sink, current);
					const result = new Function('dv', 'return (' + code + ')')(dv);
					return { html: renderInlineValue(dvValueToCell(result)) };
				} catch (error) {
					return { html: renderError(error) };
				}
			}

						if (msg && msg.type === 'dvjs') {
				try {
					const enabled = await joplin.settings.value(SETTING_ENABLE_DVJS);
					if (!enabled) {
						return { html: renderMessage('DataviewJS отключён в настройках плагина (Опции → Dataview).') };
					}
					const code = typeof msg.code === 'string' ? msg.code : '';
					const sink: string[] = [];
					const { obj: current } = await currentNoteContext();
					const dv = createDvApi(store, sink, current);
					const fn = new Function('dv', code);
					fn(dv);
					return { html: sink.join('\n') || '<div class="jdv-empty">DataviewJS: блок ничего не вывел</div>' };
				} catch (error) {
					return { html: renderError(error) };
				}
			}

			try {
				const source = msg && typeof msg.query === 'string' ? msg.query : '';
				const ast = parseDql(source);
				const outcome = executeQuery(ast, store);
				return { html: renderOutcome(outcome) };
			} catch (error) {
				return { html: renderError(error) };
			}
		});

		// Инкрементальные обновления индекса. ItemChangeEventType.Delete = 3.
		joplin.workspace.onNoteChange(event => {
			// Защита от цикла трассировки: собственные записи в отладочную
			// заметку порождают события — игнорируем их и не логируем.
			if (debugNoteId && event.id === debugNoteId) return;
			void debugLog(`onNoteChange: id=${event.id.slice(0, 8)} event=${Number(event.event)}`);
			if (Number(event.event) === 3) {
				store.removeNote(event.id);
			} else {
				index.scheduleRefresh(event.id);
			}
		});

		// Полный пересбор после каждой синхронизации.
		joplin.workspace.onSyncComplete(() => {
			void index.resync().catch(error => {
				console.warn('Dataview: resync failed', error);
			});
		});

		// Индекс строим в фоне — не задерживаем старт приложения.
		void index.start().catch(error => {
			console.error('Dataview: индекс не построен', error);
		});
	},
});
