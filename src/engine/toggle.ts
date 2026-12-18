/**
 * Безопасное переключение чекбокса в теле заметки.
 *
 * Индекс (строка + фрагмент текста) мог протухнуть: заметка могла измениться
 * после последнего обновления индекса. Поэтому: сначала пробуем точную строку
 * по индексу (она должна быть чекбоксом и содержать фрагмент текста), затем —
 * уникальный поиск по фрагменту. Ни совпадений или несколько — отказ без правки.
 */

export interface ToggleResult {
	ok: boolean;
	body?: string;
	reason?: string;
}

const CHECKBOX_LINE_RE = /^(\s*)([-+*]\s+\[)([ xX])(\]\s*)(.*)$/;

export function toggleChecklistInBody(body: string, lineIndex: number, textFragment: string): ToggleResult {
	const lines = body.split(/\r?\n/);

	// 1. Точная строка по индексу из индекса.
	if (lineIndex >= 0 && lineIndex < lines.length) {
		const m = CHECKBOX_LINE_RE.exec(lines[lineIndex]);
		if (m && m[5].includes(textFragment)) {
			return flipAt(lines, lineIndex, m);
		}
	}

	// 2. Уникальный чекбокс-строка с этим фрагментом текста.
	const candidates: number[] = [];
	for (let i = 0; i < lines.length; i++) {
		const m = CHECKBOX_LINE_RE.exec(lines[i]);
		if (m && m[5].includes(textFragment)) candidates.push(i);
	}
	if (candidates.length === 1) {
		const m = CHECKBOX_LINE_RE.exec(lines[candidates[0]]) as RegExpExecArray;
		return flipAt(lines, candidates[0], m);
	}
	if (candidates.length === 0) {
		return { ok: false, reason: 'задача не найдена в заметке — заметка менялась, обновите запрос' };
	}
	return { ok: false, reason: 'в заметке несколько задач с таким текстом — уточните текст' };
}

function flipAt(lines: string[], index: number, m: RegExpExecArray): ToggleResult {
	const newState = m[3] === ' ' ? 'x' : ' ';
	lines[index] = m[1] + m[2] + newState + m[4] + m[5];
	return { ok: true, body: lines.join('\r\n') };
}
