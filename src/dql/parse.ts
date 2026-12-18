import { parseQuery } from '../dataview-core/query/parse';
import { Query } from '../dataview-core/query/query';

/**
 * Обёртка над парсером DQL из dataview-core (Parsimmon-грамматика
 * Obsidian Dataview): TABLE/LIST/TASK/CALENDAR + все операции.
 */
export class DqlParseError extends Error {
	public constructor(message: string) {
		super(message);
		this.name = 'DqlParseError';
	}
}

export function parseDql(text: string): Query {
	const result = parseQuery(text);
	if (!result.successful) {
		throw new DqlParseError((result as { error: string }).error);
	}
	return result.value;
}
