import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	DATABASE_URL: {},
	JWT_SECRET: {},
	SIGHTENGINE_API_USER: { schema: (value) => value },
	SIGHTENGINE_API_SECRET: { schema: (value) => value }
});
