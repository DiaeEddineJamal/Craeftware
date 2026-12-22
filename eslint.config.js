import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';

// Physical directions break right-to-left layouts (BRIEF §5): use ms-/me-/ps-/pe-/start-/end-.
const PHYSICAL =
  '(^|\\s|:)-?(ml|mr|pl|pr|left|right|border-l|border-r|rounded-l|rounded-r|rounded-tl|rounded-tr|rounded-bl|rounded-br|scroll-ml|scroll-mr|text-left|text-right|float-left|float-right|clear-left|clear-right)(-|\\s|$)';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      // the desktop app's staged copy and Rust's build output (D111): generated, not source
      'desktop/build/**',
      // client projects made by the platform (D112): not this repository's code
      'clients/**',
      'desktop/src-tauri/target/**',
      'desktop/src-tauri/gen/**',
      '**/node_modules/**',
      '**/coverage/**',
      '**/uploads/**',
      '**/.pgdata/**',
      'packages/cli/test/.generated-*/**',
      // a made-up site in another code base's style, imported by the tests as it is
      'packages/cli/test/fixtures/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      // The engine handles arbitrary JSON content (page data, form answers): `any` is honest there.
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    files: [
      'packages/admin/src/**/*.{ts,tsx}',
      'packages/ui/src/**/*.{ts,tsx}',
      'apps/platform/{src,preview}/**/*.{ts,tsx}',
    ],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'no-restricted-imports': [
        'error',
        { paths: [{ name: 'lucide-react', message: 'Icons are Phosphor only (@phosphor-icons/react).' }] },
      ],
      // class names only: in className="…" and in cn() / cva() / clsx() calls
      'no-restricted-syntax': [
        'error',
        ...[
          `JSXAttribute[name.name='className'] Literal[value=/${PHYSICAL}/]`,
          `JSXAttribute[name.name='className'] TemplateElement[value.raw=/${PHYSICAL}/]`,
          `CallExpression[callee.name=/^(cn|cva|clsx)$/] Literal[value=/${PHYSICAL}/]`,
          `CallExpression[callee.name=/^(cn|cva|clsx)$/] TemplateElement[value.raw=/${PHYSICAL}/]`,
        ].map((selector) => ({
          selector,
          message: 'Use logical classes (ms-, me-, ps-, pe-, start-, end-, text-start, text-end), never left/right.',
        })),
      ],
    },
  },
  {
    // beUI's and ReUI's source, copied as the libraries ship it (D37): React's newer compiler-style rules are
    // not applied to it. Phosphor-only icons and logical classes still are.
    files: [
      'packages/ui/src/motion/**',
      'packages/ui/src/agents/**',
      'packages/ui/src/reui/**',
      'packages/ui/src/lib/**',
    ],
    rules: {
      'react-hooks/refs': 'off',
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/preserve-manual-memoization': 'off',
      'react-hooks/immutability': 'off',
      'react-hooks/exhaustive-deps': 'off',
      'react-hooks/incompatible-library': 'off',
      '@typescript-eslint/no-empty-object-type': 'off',
    },
  },
  prettier,
);
