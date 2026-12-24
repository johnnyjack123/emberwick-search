// Obsidian's own lint rules, the ones the community directory's review runs, plus the
// checks that are off by default but matter for a plugin not yet published.
import { defineConfig, globalIgnores } from 'eslint/config';
import obsidianmd from 'eslint-plugin-obsidianmd';

export default defineConfig([
  // Build output and the Node build script are not plugin code.
  globalIgnores(['node_modules', 'dist', 'main.js', 'esbuild.config.mjs']),
  // recommended, plus the sentence-case check of the English locale module.
  ...obsidianmd.configs.recommendedWithLocalesEn,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: ['eslint.config.mjs'],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ['**/*.ts'],
    rules: {
      // Off in the recommended config because it is noisy at scale; this plugin's UI text
      // should still pass it.
      'obsidianmd/ui/sentence-case': ['warn', { enforceCamelCaseLower: true }],
    },
  },
  {
    // node:test runs every `describe` and `it` it is handed; their promises are its business.
    files: ['test/**/*.ts'],
    rules: {
      '@typescript-eslint/no-floating-promises': [
        'error',
        {
          allowForKnownSafeCalls: [
            { from: 'package', package: 'node:test', name: ['describe', 'it', 'suite', 'test'] },
          ],
        },
      ],
    },
  },
  {
    // The id is not published yet, so it can still follow the rules for new plugins.
    files: ['manifest.json'],
    rules: {
      'obsidianmd/validate-manifest': ['warn', { checkId: true }],
    },
  },
]);
