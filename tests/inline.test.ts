import { createQueryContext, evaluateInlineExpression } from '../src/dql/execute';
import { noteToObject } from '../src/dql/objects';
import { makeNote, makeStore } from './helpers';

const context = createQueryContext();

describe('инлайн-выражения (= expr)', () => {

	test('арифметика', () => {
		expect(evaluateInlineExpression('1 + 1', context)).toBe(2);
		expect(evaluateInlineExpression('2 * 3 + 4', context)).toBe(10);
	});

	test('функции дат: date(now)', () => {
		const cell = evaluateInlineExpression('date(now)', context);
		expect(String(cell)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
	});

	test('dur-строки и сложение дат', () => {
		const cell = evaluateInlineExpression('date("2026-12-20") + dur("2 weeks")', context);
		expect(cell).toBe('2027-01-03');
	});

	test('contains и строки', () => {
		expect(evaluateInlineExpression('contains("hello world", "world")', context)).toBe(true);
	});

	test('ошибка синтаксиса бросает исключение', () => {
		expect(() => evaluateInlineExpression('эта строка не выражение!!', context)).toThrow();
	});
});

describe('inline this (текущая заметка)', () => {
	const store = makeStore([makeNote({ id: 'n1', title: 'Текущая', parentId: 'nb1', fields: { 'тема': 'тест' } })]);
	const obj = noteToObject(store.getNote('n1')!, store);
	const data = { this: obj };

	test('= this.поле — значение текущей заметки', () => {
		expect(evaluateInlineExpression('this.тема', context, data)).toBe('тест');
	});

	test('= this.file.name', () => {
		expect(evaluateInlineExpression('this.file.name', context, data)).toBe('Текущая');
	});
});
