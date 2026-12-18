import { DateTime, Duration } from 'luxon';
import { Link, Literal, Values } from '../dataview-core/data-model/value';
import { CellValue } from '../engine/types';

/**
 * Literal (dataview-core) → значение нашей ячейки таблицы.
 * Ссылки становятся кликабельными (joplin-ссылка по id заметки),
 * даты — человекочитаемые ISO-строки, списки — массивами значений
 * (рендер разворачивает их в строку/список ссылок).
 */
export function literalToCell(value: Literal): CellValue {
	if (value === null || value === undefined) return '';
	if (value instanceof Link) {
		return { link: true, noteId: value.path, text: value.display ?? value.path };
	}
	if (value instanceof DateTime) {
		return value.toISODate() ?? '';
	}
	if (value instanceof Duration) {
		return renderMinimalDuration(value);
	}
	if (Array.isArray(value)) {
		return value.map(item => literalToCell(item));
	}
	if (typeof value === 'object') {
		// Вложенные объекты/виджеты — строковое представление dataview.
		return Values.toString(value);
	}
	if (typeof value === 'function') return String(value);
	return value;
}

function renderMinimalDuration(duration: Duration): string {
	const parts: string[] = [];
	if (duration.years) parts.push(`${duration.years}г`);
	if (duration.months) parts.push(`${duration.months}мес`);
	if (duration.days) parts.push(`${duration.days}д`);
	if (duration.hours) parts.push(`${duration.hours}ч`);
	if (duration.minutes) parts.push(`${duration.minutes}мин`);
	if (duration.seconds) parts.push(`${duration.seconds}с`);
	return parts.length ? parts.join(' ') : '0с';
}
