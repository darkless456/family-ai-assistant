// Repo-wide ESLint flat config.
// Enforces docs/2026-12-24-monorepo-conventions.md §2 (dependency direction)
// and §3 (no hard-coded colors in business code) as lint, not convention.
// Run per package via turbo: `pnpm lint`.
import path from 'node:path';

import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

// ---------------------------------------------------------------------------
// Local rule: dependency direction between workspace zones.
// Zones are derived from the file path; bare package imports and relative
// imports escaping a zone are rejected per the matrix in the conventions doc.
// ---------------------------------------------------------------------------

const ROOT_PACKAGES = {
  sdk: '@family-ai/plugin-sdk',
  tokens: '@family-ai/design-tokens',
  ui: '@family-ai/shared-ui',
};

function zoneOf(filePath) {
  const normalized = `/${filePath.replaceAll('\\', '/')}/`;
  // App first: host files may live in folders named e.g. `plugins` (assembler).
  if (normalized.includes('/apps/mobile/')) return { kind: 'app' };
  const plugin = normalized.match(/\/plugins\/([^/]+)\//);
  if (plugin) return { kind: 'plugin', id: plugin[1] };
  if (normalized.includes('/packages/plugin-sdk/')) return { kind: 'sdk' };
  if (normalized.includes('/packages/shared-ui/')) return { kind: 'ui' };
  if (normalized.includes('/packages/design-tokens/')) return { kind: 'tokens' };
  return { kind: 'other' };
}

function pluginRoot(filePath, id) {
  const normalized = filePath.replaceAll('\\', '/');
  const marker = `/plugins/${id}/`;
  return normalized.slice(0, normalized.indexOf(marker) + marker.length - 1);
}

function isInside(child, parent) {
  const normalizedChild = child.replaceAll('\\', '/');
  const normalizedParent = parent.replaceAll('\\', '/');
  return normalizedChild === normalizedParent || normalizedChild.startsWith(`${normalizedParent}/`);
}

function packageNameOf(specifier) {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

function hasSubpath(specifier) {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.length > 2 : parts.length > 1;
}

const dependencyDirectionRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      forbidden:
        'Dependency direction violation (docs/2026-12-24-monorepo-conventions.md §2): {{message}}',
    },
  },
  create(context) {
    const filename = context.physicalFilename || context.filename;
    const zone = zoneOf(filename);

    function report(node, message) {
      context.report({ node, messageId: 'forbidden', data: { message } });
    }

    function check(specifier, node, importKind) {
      if (typeof specifier !== 'string' || specifier === '') return;
      // Test files may import the test runner regardless of zone.
      if (specifier === 'vitest' && /\.test\.[tj]sx?$/.test(filename)) return;

      if (specifier.startsWith('.') || specifier.startsWith('/')) {
        const resolved = path.resolve(path.dirname(filename), specifier) + path.sep;
        const target = zoneOf(resolved + 'index.ts');
        if (zone.kind === 'plugin') {
          if (!isInside(resolved, pluginRoot(filename, zone.id))) {
            report(node, `plugin "${zone.id}" may only import within its own package, got "${specifier}"`);
          }
        } else if (zone.kind === 'ui') {
          if (target.kind !== 'ui' && target.kind !== 'tokens') {
            report(node, `@family-ai/shared-ui may only import within itself or design-tokens, got "${specifier}"`);
          }
        } else if (zone.kind === 'sdk' || zone.kind === 'tokens') {
          if (target.kind !== zone.kind) {
            report(node, `@family-ai/${zone.kind === 'sdk' ? 'plugin-sdk' : 'design-tokens'} must not import outside its own package, got "${specifier}"`);
          }
        } else if (zone.kind === 'app') {
          if (target.kind !== 'app') {
            report(node, `host app must import plugins via their package name (FamilyPlugin objects only), not relative paths, got "${specifier}"`);
          }
        }
        return;
      }

      // Bare specifiers.
      const pkg = packageNameOf(specifier);
      const exactWorkspace = Object.values(ROOT_PACKAGES).includes(pkg);

      if (zone.kind === 'plugin') {
        // react-native-reanimated / -gesture-handler: platform-level
        // animation/gesture primitives, allowed for plugin-internal
        // interaction motion (e.g. session drawer drag); the theme root
        // and shared components still come from host/shared-ui only.
        const allowed = ['react', 'react-native', 'react-native-reanimated', 'react-native-gesture-handler', ...Object.values(ROOT_PACKAGES)];
        if (!allowed.includes(pkg)) {
          report(node, `plugin "${zone.id}" may only depend on plugin-sdk/shared-ui/design-tokens (+ react/react-native/reanimated/gesture-handler), got "${specifier}"`);
        } else if (exactWorkspace && hasSubpath(specifier)) {
          report(node, `import the package entrypoint only, got "${specifier}"`);
        }
      } else if (zone.kind === 'ui') {
        // lucide-react-native: icon set, wrapped by shared-ui Icon.tsx so
        // plugins/host never import it directly.
        // react-native-svg: gradient PageGround in Screen.tsx only;
        // plugins/host consume it via Screen's ground prop, never directly.
        // react-native-safe-area-context: native insets, consumed only
        // inside shared-ui (Screen/Sheet, re-exported as useSafeInsets for
        // Modal overlays); the host mounts SafeAreaProvider at the app
        // root and plugins never import it (conventions §2).
        // react-native-reanimated/-gesture-handler: shared-value
        // animation + gestures behind motion.ts/FadeRise/Sheet (the
        // host mounts GestureHandlerRootView at the app root).
        const allowed = ['react', 'react-native', 'lucide-react-native', 'react-native-svg', 'react-native-safe-area-context', 'react-native-reanimated', 'react-native-gesture-handler', ROOT_PACKAGES.tokens];
        if (!allowed.includes(pkg)) {
          report(node, `shared-ui may only depend on design-tokens (+ react/react-native/reanimated/gesture-handler), got "${specifier}"`);
        } else if (pkg === ROOT_PACKAGES.tokens && hasSubpath(specifier)) {
          report(node, `import the package entrypoint only, got "${specifier}"`);
        }
      } else if (zone.kind === 'sdk') {
        if (pkg !== 'react') {
          report(node, `plugin-sdk is types/contracts only, got "${specifier}"`);
        } else if (importKind !== 'type') {
          report(node, 'plugin-sdk may import react types only');
        }
      } else if (zone.kind === 'tokens') {
        report(node, `design-tokens must not import anything, got "${specifier}"`);
      } else if (zone.kind === 'app') {
        if (pkg.startsWith('@family-ai/') && hasSubpath(specifier)) {
          report(node, `host may import workspace packages by entrypoint only (no deep imports), got "${specifier}"`);
        }
      }
    }

    function specifierOf(node) {
      if (node.type === 'ImportDeclaration' || node.type === 'ExportAllDeclaration' || node.type === 'ExportNamedDeclaration') {
        return node.source?.value;
      }
      if (node.type === 'ImportExpression') return node.source?.value;
      if (node.type === 'CallExpression' && node.callee?.name === 'require') {
        return node.arguments?.[0]?.value;
      }
      return undefined;
    }

    function visit(node) {
      const specifier = specifierOf(node);
      if (specifier !== undefined) {
        check(specifier, node, node.importKind);
      }
    }

    return {
      ImportDeclaration: visit,
      ExportAllDeclaration: visit,
      ExportNamedDeclaration: visit,
      ImportExpression: visit,
      CallExpression: visit,
    };
  },
};

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.expo/**',
      '**/.turbo/**',
      '**/coverage/**',
      'apps/mobile/android/**',
      'pnpm-lock.yaml',
    ],
  },
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx,mts,mjs}'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      family: {
        rules: { 'dependency-direction': dependencyDirectionRule },
      },
      'react-hooks': reactHooks,
    },
    rules: {
      'family/dependency-direction': 'error',
      // The SDK intentionally uses `any` for extensible slot/payload types.
      '@typescript-eslint/no-explicit-any': 'warn',
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      // Conventions §3: business code uses semantic tokens, never raw colors.
      // design-tokens is the single source of raw values (exempted below).
      'no-restricted-syntax': [
        'error',
        {
          selector: "Literal[value=/^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/]",
          message:
            'Hard-coded color literal. Add a semantic token in @family-ai/design-tokens and reference it via useTheme() (conventions §3).',
        },
        {
          selector: "Literal[value=/^\\s*(?:rgb|rgba|hsl|hsla)\\(/]",
          message:
            'Hard-coded rgb()/hsl() color. Use a semantic color token instead (conventions §3).',
        },
      ],
    },
  },
  {
    files: ['packages/design-tokens/**/*.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
  {
    // Metro/Expo config files are CommonJS by design.
    files: ['**/*.{js,cjs}'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
);
