// See https://kit.svelte.dev/docs/types$app
// for information about these interfaces
import { PermissionCheckMember } from '#lib/types';

declare global {
	namespace App {
		interface Locals {
			currentUser?: PermissionCheckMember | null;
		}

		interface Platform {
			env: {
				COUNTER: DurableObjectNamespace;
				SIGHTENGINE_API_USER?: string;
				SIGHTENGINE_API_SECRET?: string;
			};
			context: {
				waitUntil(promise: Promise<any>): void;
			};
			caches: CacheStorage & { default: Cache };
		}
	}
}

export {};
