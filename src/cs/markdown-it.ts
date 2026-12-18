/**
 * Контент-скрипт MarkdownItPlugin (запускается внутри рендерера заметки).
 * Превращает блоки ```dataview / ```dataviewjs в контейнер .jdv-block,
 * который затем «гидратируется» асинхронно: hydrate.js шлёт запрос плагину
 * через webviewApi.postMessage и вставляет полученный HTML.
 *
 * Обёртка joplin-editable + joplin-source сохраняет исходный markdown блока
 * при редактировании в Rich Text Editor.
 */

interface InlineState {
	src: string;
	pos: number;
	push(type: string, tag: string, nesting: number): { content: string };
}

interface MarkdownItStub {
	inline: {
		ruler: {
			after(name: string, ruleName: string, fn: (state: InlineState, silent: boolean) => boolean): void;
		};
	};
	renderer: {
		rules: {
			fence?: FenceRenderFn;
		};
	};
	utils: {
		escapeHtml(text: string): string;
	};
}

interface FenceToken {
	info: string;
	content: string;
}

type FenceRenderFn = (
	tokens: unknown[],
	idx: number,
	options: unknown,
	env: unknown,
	self: { renderToken: (t: unknown[], i: number, o: unknown) => string },
) => string;

export default function (context: { contentScriptId: string }) {
	return {
		plugin(markdownIt: MarkdownItStub, pluginOptions: { settingValue: (key: string) => unknown }) {
			const contentScriptId = context.contentScriptId;

			// Интервал живого обновления — настройка плагина; попадает в
			// разметку блока, hydrate.js опрашивает каждый блок по своей ставке.
			const rawInterval = Number(pluginOptions && pluginOptions.settingValue
				? pluginOptions.settingValue('refreshIntervalMs')
				: NaN);
			const refreshMs = Number.isFinite(rawInterval) && rawInterval >= 250
				? Math.min(rawInterval, 60000)
				: 1000;

			const defaultRender: FenceRenderFn =
				markdownIt.renderer.rules.fence
				|| function (tokens: unknown[], idx: number, options: unknown, _env: unknown, self: { renderToken: (t: unknown[], i: number, o: unknown) => string }) {
					return self.renderToken(tokens, idx, options);
				};

			markdownIt.renderer.rules.fence = function (tokens: unknown[], idx: number, options: unknown, env: unknown, self: { renderToken: (t: unknown[], i: number, o: unknown) => string }): string {
				const token = tokens[idx] as FenceToken;
				const lang = (token.info || '').trim().toLowerCase();
				if (lang !== 'dataview' && lang !== 'dataviewjs') {
					return defaultRender(tokens, idx, options, env, self);
				}

				const escaped = markdownIt.utils.escapeHtml(token.content);
				const escapedId = markdownIt.utils.escapeHtml(contentScriptId);

				// joplin-source: позволяет восстановить исходный блок при
				// сохранении заметки из Rich Text Editor.
				const source = `<pre class="joplin-source" data-joplin-language="${lang}" data-joplin-source-open="\`\`\`${lang}\n" data-joplin-source-close="\`\`\`">${escaped}</pre>`;

				return (
					`<div class="jdv-block joplin-editable">`
					+ source
					+ `<div class="jdv-content" data-jdv-cs-id="${escapedId}" data-jdv-kind="${lang}" data-jdv-query="${escaped}" data-jdv-refresh="${refreshMs}">`
					+ '<div class="jdv-loading">Dataview: загрузка…</div>'
					+ '</div></div>'
				);
			};

			// Инлайн-запросы: строка, начинающаяся с `= выражение` (DQL)
			// или `$= выражение` (JS с dv). Консервативно: только в начале
			// строки — «Скорость = 100» не трогаем.
			const inlineRule = (state: InlineState, silent: boolean): boolean => {
				const src = state.src;
				const pos = state.pos;
				// Только начало строки (в inline-содержимом строки разделены \n).
				if (pos !== 0 && src.charCodeAt(pos - 1) !== 10) return false;

				var kind: string; var exprStart: number;
				if (src.charCodeAt(pos) === 61) { // '='
					const next = src.charCodeAt(pos + 1);
					if (next === 61 || next === 62) return false; // '==', '=>'
					kind = 'inline';
					exprStart = pos + 1;
				} else if (src.charCodeAt(pos) === 36 && src.charCodeAt(pos + 1) === 61) { // '$='
					kind = 'inlinejs';
					exprStart = pos + 2;
				} else {
					return false;
				}

				let end = exprStart;
				while (end < src.length && src.charCodeAt(end) !== 10) end += 1;
				const expr = src.slice(exprStart, end).trim();
				if (!expr) return false;

				if (!silent) {
					const escapedId = markdownIt.utils.escapeHtml(contentScriptId);
					const escapedExpr = markdownIt.utils.escapeHtml(expr);
					const token = state.push('html_inline', '', 0);
					token.content = `<span class="jdv-inline" data-jdv-cs-id="${escapedId}" data-jdv-kind="${kind}" data-jdv-refresh="${refreshMs}" data-jdv-expr="${escapedExpr}"><span class="jdv-loading">…</span></span>`;
				}
				state.pos = end;
				return true;
			};

			markdownIt.inline.ruler.after('escape', 'jdv_inline_query', inlineRule);

			// Вики-ссылки [[заметка]], [[заметка|подпись]], [[заметка#якорь]]:
			// Joplin нативно их не кликабелен — рендерим span, который
			// hydrate.js резолвит через плагин (по заголовку, через индекс)
			// и оборачивает в joplin-ссылку.
			const wikilinkRule = (state: InlineState, silent: boolean): boolean => {
				const src = state.src;
				const pos = state.pos;
				if (src.charCodeAt(pos) !== 91 || src.charCodeAt(pos + 1) !== 91) return false; // '[['

				const close = src.indexOf(']]', pos + 2);
				if (close < 0) return false;

				const inner = src.slice(pos + 2, close);
				if (!inner || inner.includes('[') || inner.includes('\n')) return false;

				const parts = inner.split('|');
				const target = (parts[0] ?? '').split('#')[0].trim();
				const label = (parts[1] ?? parts[0]).trim();
				if (!target) return false;

				if (!silent) {
					const token = state.push('html_inline', '', 0);
					token.content = `<span class="jdv-wikilink" data-jdv-cs-id="${markdownIt.utils.escapeHtml(contentScriptId)}" data-jdv-ref="${markdownIt.utils.escapeHtml(target)}">${markdownIt.utils.escapeHtml(label)}</span>`;
				}
				state.pos = close + 2;
				return true;
			};

			markdownIt.inline.ruler.after('escape', 'jdv_wikilink', wikilinkRule);
		},
		assets() {
			return [{ name: 'dataview.css' }, { name: 'hydrate.js' }];
		},
	};
}
