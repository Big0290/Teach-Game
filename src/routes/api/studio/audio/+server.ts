import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { STATIC_HOST_LINES } from '#lib/game/host.ts';
import { STATIC_RULES_SCRIPTS } from '#lib/game/rules.ts';
import { isPronounceConfigured, sttModel } from '#lib/server/pronounce.ts';
import { listAudioCatalog, musicModel, sfxModel } from '#lib/server/sound-assets.ts';
import { getTtsStatus, hasCachedSpeech } from '#lib/server/tts.ts';

export const GET: RequestHandler = async () => {
	const [catalog, tts] = await Promise.all([listAudioCatalog(), getTtsStatus()]);
	const [rulesBriefings, hostLines] = await Promise.all([
		Promise.all(
			STATIC_RULES_SCRIPTS.map(async (item) => ({
				id: item.id,
				label: item.label,
				text: item.text,
				cached: tts.configured ? await hasCachedSpeech(item.text, 'host') : false
			}))
		),
		Promise.all(
			STATIC_HOST_LINES.map(async (text) => ({
				text,
				cached: tts.configured ? await hasCachedSpeech(text, 'host') : false
			}))
		)
	]);

	return json({
		sfx: catalog.sfx,
		music: catalog.music,
		apiKeyConfigured: catalog.apiKeyConfigured,
		models: {
			sfx: sfxModel(),
			music: musicModel(),
			tts: tts.model,
			stt: sttModel()
		},
		tts,
		pronounceConfigured: isPronounceConfigured(),
		rulesBriefings: {
			total: rulesBriefings.length,
			cached: rulesBriefings.filter((item) => item.cached).length,
			items: rulesBriefings
		},
		hostBanter: {
			total: hostLines.length,
			cached: hostLines.filter((item) => item.cached).length,
			lines: hostLines
		}
	});
};
