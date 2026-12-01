import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

export default mergeConfig(
	viteConfig,
	defineConfig({
		test: {
			setupFiles: ['src/lib/server/__tests__/vitest.setup.ts']
		}
	})
);
