import joplin from 'api';
import { SettingItemType } from 'api/types';

/**
 * Настройки плагина. Интервал живого обновления блоков: просмотрщик опрашивает
 * плагин раз в указанный интервал; правки заметок попадают в индекс за ~0.5с,
 * поэтому 1000мс — практически живое обновление без ощутимой нагрузки.
 */
export const SETTING_REFRESH_MS = 'refreshIntervalMs';
export const SETTING_ENABLE_DVJS = 'enableDataviewJs';

export const DEFAULT_REFRESH_MS = 500;
export const MIN_REFRESH_MS = 250;
export const MAX_REFRESH_MS = 60000;

export async function registerSettings(): Promise<void> {
	await joplin.settings.registerSection('dataview', {
		label: 'Dataview',
		description: 'Динамические блоки ```dataview',
	});

	await joplin.settings.registerSettings({
		[SETTING_REFRESH_MS]: {
			value: DEFAULT_REFRESH_MS,
			type: SettingItemType.Int,
			label: 'Интервал автообновления блоков, мс',
			description: 'Как часто блоки ```dataview перечитывают данные индекса '
				+ '(минимум 250). Минимально заметная нагрузка — от 500.',
			public: true,
			section: 'dataview',
			minimum: MIN_REFRESH_MS,
			maximum: MAX_REFRESH_MS,
		},
		[SETTING_ENABLE_DVJS]: {
			value: true,
			type: SettingItemType.Bool,
			label: 'Включить DataviewJS (блоки ```dataviewjs)',
			description: 'Выполняет произвольный JavaScript из блоков ```dataviewjs. '
				+ 'Отключите, если не используете их.',
			public: true,
			section: 'dataview',
		},
	});
}
