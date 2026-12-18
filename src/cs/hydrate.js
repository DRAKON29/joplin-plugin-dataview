/**
 * Гидратация и ЖИВОЕ ОБНОВЛЕНИЕ блоков Dataview в отрисованном документе.
 * Plain JS (не bundle) — копируется CopyPlugin в dist/cs/ как есть и
 * подключается через assets контент-скрипта.
 *
 * Как работает:
 *  - скрипт живёт весь срок жизни iframe просмотрщика;
 *  - каждый блок .jdv-content опрашивается по своей ставке
 *    (data-jdv-refresh, мс — настройка плагина «Интервал автообновления»);
 *  - HTML подменяется только если изменился (нет мигания, не сбивается
 *    выделение текста внутри блока);
 *  - блоки, добавленные повторным рендером заметки, подхватываются тем же
 *    циклом (data-jdv-done лишь ускоряет первую отрисовку из кэша).
 *
 * Плагин не может протолкнуть обновление в просмотрщик (нет API), поэтому
 * опрос — единственный способ живых данных при чужих правках.
 */
(function () {
	'use strict';

	var TICK_MS = 250; // частота диспетчера (лёгкий querySelectorAll)
	var SEND_TIMEOUT_MS = 5000;
	var FALLBACK_REFRESH_MS = 1000;

	// Ключ -> html последнего успешного ответа (мгновенная первая отрисовка
	// при повторном рендере той же заметки в пределах одного документа).
	var lastHtml = Object.create(null);
	// Ключ -> true (запрос в полёте)
	var inflight = Object.create(null);
	// Ключ -> число неудачных отправок подряд
	var failures = Object.create(null);
	var giveUp = Object.create(null); // ключ -> true: прекратить попытки
	// Ключ -> следующий срок опроса (epoch мс)
	var nextDue = Object.create(null);

	function blockKey(content) {
		var kind = content.getAttribute('data-jdv-kind') || (content.classList.contains('jdv-inline') ? 'inline' : 'dataview');
		var query = content.getAttribute('data-jdv-query') || content.getAttribute('data-jdv-expr') || '';
		var csId = content.getAttribute('data-jdv-cs-id') || '';
		return csId + '\u0000' + kind + '\u0000' + query;
	}

	function selectionInside(content) {
		var sel = typeof document.getSelection === 'function' ? document.getSelection() : null;
		return !!(sel && sel.anchorNode && content.contains(sel.anchorNode));
	}

	function applyHtml(content, html) {
		if (content.innerHTML === html) return false; // без изменений — не трогаем DOM
		content.innerHTML = html;
		content.setAttribute('data-jdv-done', '1');
		return true;
	}

	function sendQuery(content, key, type, query, expr, csId) {
		if (inflight[key]) return;
		if (giveUp[key]) return;
		if (typeof webviewApi === 'undefined' || !webviewApi.postMessage) {
			// Контекст без моста (например, экспорт HTML) — тихо ждём дальше.
			return;
		}

		var message;
		if (type === 'inline' || type === 'inlinejs') message = { type: type, expr: expr };
		else if (type === 'dvjs') message = { type: 'dvjs', code: query };
		else message = { type: 'query', kind: type, query: query };

		inflight[key] = true;
		var settled = false;

		var timer = setTimeout(function () {
			if (settled) return;
			settled = true;
			inflight[key] = false;
			failures[key] = (failures[key] || 0) + 1;
			// При первой отрисовке блока честно покажем, что ответа нет.
			if (!content.getAttribute('data-jdv-done') && failures[key] >= 3) {
				giveUp[key] = true;
				content.innerHTML = '<div class="jdv-error">Dataview: плагин не отвечает (' + failures[key] + ' попыток)</div>';
				content.setAttribute('data-jdv-done', '1');
			}
		}, SEND_TIMEOUT_MS);

		webviewApi.postMessage(csId, message).then(function (response) {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			inflight[key] = false;
			failures[key] = 0;

			var html = response && typeof response.html === 'string' ? response.html : '';
			lastHtml[key] = html;
			applyHtml(content, html);
		}).catch(function (err) {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			inflight[key] = false;
			failures[key] = (failures[key] || 0) + 1;
			if (!content.getAttribute('data-jdv-done')) {
				content.innerHTML = '<div class="jdv-error">Dataview: ошибка связи с плагином — '
					+ (err && err.message ? err.message : String(err)) + '</div>';
				content.setAttribute('data-jdv-done', '1');
			}
			if (typeof console !== 'undefined') console.warn('Dataview hydrate failed', err);
		});
	}

	// Интерактивные чекбоксы задач: клик → toggle в исходной заметке.
	// ВАЖНО: слушаем CLICK на document (capture) — событие change по raw
	// <input> в просмотрщике Joplin не доходит (перехватывается контентом),
	// а document-capture срабатывает раньше любых обработчиков Joplin.
	function tick() {
		resolveWikilinks();
		var nodes = document.querySelectorAll('.jdv-content, .jdv-inline');
		if (!nodes.length) return;

		var now = Date.now();

		nodes.forEach(function (content) {
			var isInline = content.classList.contains('jdv-inline');
			var key = blockKey(content);
			var done = content.getAttribute('data-jdv-done');

			// Мгновенная отрисовка из кэша в пределах документа; свежесть
			// гарантирует следующий опрос по ставке блока.
			if (!done && lastHtml[key] !== undefined && !inflight[key]) {
				content.innerHTML = lastHtml[key];
				content.setAttribute('data-jdv-done', '1');
				return;
			}

			if (inflight[key] || giveUp[key]) return;

			var intervalMs = Number(content.getAttribute('data-jdv-refresh')) || FALLBACK_REFRESH_MS;
			if (nextDue[key] === undefined) nextDue[key] = 0; // первый опрос — сразу
			if (now < nextDue[key]) return;
			if (done && selectionInside(content)) return;

			nextDue[key] = now + intervalMs;
			var kind = content.getAttribute('data-jdv-kind') || 'dataview';
			var query = content.getAttribute('data-jdv-query') || '';
			var expr = content.getAttribute('data-jdv-expr') || '';
			var csId = content.getAttribute('data-jdv-cs-id') || '';
			var type = isInline ? (kind === 'inlinejs' ? 'inlinejs' : 'inline') : (kind === 'dataviewjs' ? 'dvjs' : 'query');
			sendQuery(content, key, type, query, expr, csId);
		});
	}

	// --- Навигация по нашим ссылкам обычным кликом (без Ctrl) ---
	// Родной viewer пропускает href через родителя (могут быть диалоги
	// внешнего протокола); мы перехватываем клик на capture-фазе раньше и
	// открываем заметку командой openNote через плагин.
	var openBound = false;
	function openNoteById(csId, noteId) {
		if (typeof webviewApi === 'undefined' || !webviewApi.postMessage) return;
		webviewApi.postMessage(csId, { type: 'openNote', noteId: noteId }).catch(function (err) {
			if (typeof console !== 'undefined') console.warn('Dataview openNote failed', err);
		});
	}

	function bindOpenHandler() {
		if (openBound || typeof document.addEventListener !== 'function') return;
		openBound = true;
		document.addEventListener('click', function (event) {
			var target = event.target;
			if (!target || !target.closest) return;

			// 1. Наши ссылки (таблицы, dvjs) — навигация обычным кликом.
			var anchor = target.closest('a[href^="joplin://x-callback-url/openNote?id="]');
			if (anchor) {
				var href = anchor.getAttribute('href') || '';
				var m = /[?&]id=([^&#]+)/.exec(href);
				if (m) {
					event.preventDefault();
					event.stopPropagation();
					var csHost = anchor.closest('[data-jdv-cs-id]');
					openNoteById(csHost ? csHost.getAttribute('data-jdv-cs-id') || '' : '', decodeURIComponent(m[1]));
				}
				return;
			}

			// 2. Задачи: чекбокс — toggle; текст/строка — открыть заметку-источник.
			var taskEl = target.closest('.jdv-task');
			if (!taskEl) return;
			var box = taskEl.querySelector('.jdv-task-checkbox');
			if (!box) return;
			var taskId = box.getAttribute('data-jdv-task') || '';
			if (!taskId) return;

			if (target.classList.contains('jdv-task-checkbox')) {
				// Клик по чекбоксу: браузер уже переключил checked.
				var to = box.checked;
				var csHost2 = target.closest('[data-jdv-cs-id]');
				var csId2 = csHost2 ? csHost2.getAttribute('data-jdv-cs-id') || '' : '';

				var taskCompl = taskEl.classList;
				if (typeof webviewApi === 'undefined' || !webviewApi.postMessage) return;
				webviewApi.postMessage(csId2, { type: 'toggle', taskId: taskId, to: to }).then(function (response) {
					if (response && response.ok === false) {
						box.checked = !to;
						if (typeof console !== 'undefined') console.warn('Dataview toggle rejected:', response.reason);
					}
				}).catch(function (err) {
					box.checked = !to;
					if (typeof console !== 'undefined') console.warn('Dataview toggle failed', err);
				});
				return;
			}

			// Клик по тексту задачи (не по чекбоксу и не по ссылке) — открыть
			// заметку-источник. При активном выделении текста не навигируем.
			if (selectionInside(taskEl)) return;
			var noteId = /^c:([^:]+):/.exec(taskId);
			if (!noteId) return;
			var csHost3 = target.closest('[data-jdv-cs-id]');
			var csId3 = csHost3 ? csHost3.getAttribute('data-jdv-cs-id') || '' : '';
			openNoteById(csId3, noteId[1]);
		}, true);
	}
	var wikiCache = Object.create(null); // ref (lowercase) -> href (только успешные)
	var wikiPending = Object.create(null);
	var wikiRetryAt = Object.create(null); // ref (lowercase) -> следующий срок
	var wikiFails = Object.create(null); // ref -> число неудачных резолвов
	var WIKI_RETRY_MS = 2000;
	var WIKI_MAX_FAILS = 20;

	function resolveWikilinks() {
		var links = document.querySelectorAll('.jdv-wikilink:not([data-jdv-done])');
		if (!links.length) return;
		if (typeof webviewApi === 'undefined' || !webviewApi.postMessage) return;

		var now = Date.now();

		links.forEach(function (el) {
			var ref = (el.getAttribute('data-jdv-ref') || '').trim();
			if (!ref) return;
			var cacheKey = ref.toLowerCase();

			if (wikiCache[cacheKey] !== undefined) {
				wrapWikiLink(el, wikiCache[cacheKey]);
				return;
			}
			if (wikiPending[cacheKey]) return;
			if ((wikiFails[cacheKey] || 0) >= WIKI_MAX_FAILS) {
				// Долго не находится — оставляем как текст, чтобы не крутить
				// попытки вечно (например, ссылка на несуществующую заметку).
				el.setAttribute('data-jdv-done', '1');
				el.removeAttribute('data-jdv-ref');
				return;
			}
			if (wikiRetryAt[cacheKey] !== undefined && now < wikiRetryAt[cacheKey]) return;

			var csId = el.getAttribute('data-jdv-cs-id') || '';
			wikiPending[cacheKey] = true;
			wikiRetryAt[cacheKey] = now + WIKI_RETRY_MS;
			webviewApi.postMessage(csId, { type: 'wikilink', ref: ref }).then(function (response) {
				delete wikiPending[cacheKey];
				var href = response && typeof response.href === 'string' ? response.href : '';
				if (href) {
					wikiCache[cacheKey] = href;
					wrapWikiLink(el, href);
				} else {
					// Не найдена в индексе: ретраим — индекс мог ещё дозаполняться.
					wikiFails[cacheKey] = (wikiFails[cacheKey] || 0) + 1;
				}
			}).catch(function () {
				delete wikiPending[cacheKey];
			});
		});
	}

	function wrapWikiLink(el, href) {
		var label = el.textContent || el.getAttribute('data-jdv-ref') || '';
		var a = document.createElement('a');
		a.className = 'jdv-link';
		a.setAttribute('href', href);
		a.textContent = label;
		el.innerHTML = '';
		el.appendChild(a);
		el.setAttribute('data-jdv-done', '1');
	}

	function start() {
		bindOpenHandler();
		tick();
		setInterval(tick, TICK_MS);
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', start);
	} else {
		start();
	}
})();
