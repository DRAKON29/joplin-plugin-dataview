import { parseLinks } from '../src/engine/links';
import { executeQuery } from '../src/dql/execute';
import { parseDql } from '../src/dql/parse';
import { makeNote, makeStore } from './helpers';

describe('parseLinks', () => {
	test('вики-ссылки с подписью и якорем', () => {
		const r = parseLinks('см. [[Проект А|пекарню]] и [[Проект А#задачи]]');
		expect(r.refs).toEqual([{ title: 'Проект А' }]);
	});

	test('joplin-ссылки :/id', () => {
		const r = parseLinks('[:/286d6e79fcc84d8d8fc5ec2d069d7310] и [:/ABCDEF01abcdef01abcdef01abcdef01|заметка]');
		expect(r.refs).toEqual([
			{ noteId: '286d6e79fcc84d8d8fc5ec2d069d7310', title: '286d6e79fcc84d8d8fc5ec2d069d7310' },
			{ noteId: 'abcdef01abcdef01abcdef01abcdef01', title: 'заметка' },
		]);
	});

	test('дубликаты схлопываются', () => {
		expect(parseLinks('[[X]] и [[X]]').refs.length).toBe(1);
	});

	test('код-блоки игнорируются', () => {
		expect(parseLinks('```\n[[X]]\n```').refs).toEqual([]);
	});
});

describe('ссылки в запросах', () => {
	// n2 ссылается на n1 (по id), n3 — по вики-заголовку
	const store = makeStore(
		[
			makeNote({ id: 'n1', title: 'Пекарня', parentId: 'nb1' }),
			makeNote({ id: 'n2', title: 'Кофейня', parentId: 'nb1' }),
			makeNote({ id: 'n3', title: 'Склад', parentId: 'nb3' }),
		],
	);
	// outlinks вручную через стор: добавим заметку с полем-ссылкой нельзя,
	// поэтому используем setOutlinks напрямую
	store.setOutlinks('n2', [{ noteId: 'n1', title: 'Пекарня' }]);
	store.setOutlinks('n3', [{ title: 'Пекарня' }]);

	test('FROM [[заметка]] — входящие ссылки (бэклинки)', () => {
		const result = executeQuery(parseDql('TABLE file.name FROM [[Пекарня]]'), store);
		if (result.kind !== 'table') throw new Error('не таблица');
		expect(result.rows.map(r => r.noteId).sort()).toEqual(['n2', 'n3']);
	});

	test('file.inlinks у цели', () => {
		const result = executeQuery(parseDql('TABLE file.inlinks FROM "Проекты" WHERE file.name = "Пекарня"'), store);
		if (result.kind !== 'table') throw new Error('не таблица');
		// одна ячейка: массив из двух ссылок
		expect(Array.isArray(result.rows[0].cells[1])).toBe(true);
	});

	test('file.outlinks у ссылающегося', () => {
		const result = executeQuery(parseDql('TABLE file.outlinks FROM "Проекты" WHERE file.name = "Кофейня"'), store);
		if (result.kind !== 'table') throw new Error('не таблица');
		expect(result.rows[0].cells[1]).toMatchObject([{ link: true, noteId: 'n1' }]);
	});
});
