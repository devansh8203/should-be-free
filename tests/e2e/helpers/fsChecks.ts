import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

import { REPO_ROOT } from './contractAdapters';

// ---------------------------------------------------------------------------
// File System Utilities
// ---------------------------------------------------------------------------

function walkFiles(
  dir: string,
  extensions: readonly string[],
  excludeDirs: readonly string[] = ['node_modules', '__tests__', 'dist', '.git'],
): string[] {
  if (!fs.existsSync(dir)) {
    return [];
  }
  const results: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (excludeDirs.includes(entry.name)) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, extensions, excludeDirs));
    } else if (extensions.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

function readTextIfExists(relPath: string): string | null {
  const full = path.join(REPO_ROOT, relPath);
  if (!fs.existsSync(full)) {
    return null;
  }
  return fs.readFileSync(full, 'utf8');
}

function scriptKindForPath(filePath: string): ts.ScriptKind {
  if (filePath.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (filePath.endsWith('.jsx')) return ts.ScriptKind.JSX;
  if (
    filePath.endsWith('.js') ||
    filePath.endsWith('.mjs') ||
    filePath.endsWith('.cjs')
  ) {
    return ts.ScriptKind.JS;
  }
  return ts.ScriptKind.TS;
}

function stripJsTsComments(source: string, filePath = 'file.ts'): string {
  const sf = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKindForPath(filePath),
  );
  return ts.createPrinter({ removeComments: true }).printFile(sf);
}

function extractImportSpecifiers(
  source: string,
  filePath = 'file.ts',
): string[] {
  const sf = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKindForPath(filePath),
  );
  const specs: string[] = [];

  const extractStringArg = (arg: ts.Expression): string | null => {
    if (ts.isStringLiteralLike(arg)) {
      return arg.text;
    }
    if (ts.isTemplateExpression(arg)) {
      return (
        arg.head.text +
        arg.templateSpans.map((s) => `\${}${s.literal.text}`).join('')
      );
    }
    return null;
  };

  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      specs.push(node.moduleSpecifier.text);
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      ts.isStringLiteralLike(node.moduleReference.expression)
    ) {
      specs.push(node.moduleReference.expression.text);
    } else if (ts.isCallExpression(node) && node.arguments.length >= 1) {
      const isRequire =
        ts.isIdentifier(node.expression) && node.expression.text === 'require';
      const isDynamicImport =
        node.expression.kind === ts.SyntaxKind.ImportKeyword;
      if (isRequire || isDynamicImport) {
        const extracted = extractStringArg(node.arguments[0]);
        if (extracted !== null) {
          specs.push(extracted);
        }
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return specs;
}

// ---------------------------------------------------------------------------
// 1. Engine Decoupling Boundary Check
// ---------------------------------------------------------------------------

const FORBIDDEN_ENGINE_IMPORTS: readonly RegExp[] = [
  /(?:^|\/)apps\//i,
  /expense-tracker/i,
  /^react(?:\/|$)/i,
  /^react-native(?:\/|$)/i,
  /^expo(?:$|[-/])/i,
  /^react-native-svg(?:\/|$)/i,
  /^zustand(?:\/|$)/i,
  /^expo-sqlite(?:\/|$)/i,
  /^node:sqlite$/i,
  /^better-sqlite3(?:\/|$)/i,
];

const OPTIONAL_SPEECH_AUDIO_MODULES =
  /^(?:expo-speech-recognition|expo-audio)(?:\/|$)/i;

export interface DecouplingBoundaryReport {
  filesScanned: number;
  violations: Array<{ file: string; specifier: string; reason: string }>;
  packageJsonViolations: string[];
}

export function checkEngineDecouplingBoundary(): DecouplingBoundaryReport {
  const srcDir = path.join(REPO_ROOT, 'packages/local-action-engine/src');
  const files = walkFiles(srcDir, ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
  const violations: Array<{ file: string; specifier: string; reason: string }> =
    [];

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    const relPosix = path.relative(REPO_ROOT, file).split(path.sep).join('/');
    const inProvidersDir = relPosix.startsWith(
      'packages/local-action-engine/src/providers/',
    );
    const specs = extractImportSpecifiers(content, file);
    for (const spec of specs) {
      if (inProvidersDir && OPTIONAL_SPEECH_AUDIO_MODULES.test(spec)) {
        continue;
      }
      for (const banned of FORBIDDEN_ENGINE_IMPORTS) {
        if (banned.test(spec)) {
          violations.push({
            file: path.relative(REPO_ROOT, file),
            specifier: spec,
            reason: `Matched forbidden engine dependency pattern ${banned}`,
          });
          break;
        }
      }
    }
  }

  const packageJsonViolations: string[] = [];
  const pkgRaw = readTextIfExists('packages/local-action-engine/package.json');
  if (pkgRaw) {
    const pkg = JSON.parse(pkgRaw) as {
      dependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
      peerDependenciesMeta?: Record<string, { optional?: boolean }>;
    };
    for (const section of ['dependencies', 'peerDependencies'] as const) {
      const deps = pkg[section] ?? {};
      for (const depName of Object.keys(deps)) {
        if (
          section === 'peerDependencies' &&
          OPTIONAL_SPEECH_AUDIO_MODULES.test(depName) &&
          pkg.peerDependenciesMeta?.[depName]?.optional === true
        ) {
          continue;
        }
        if (FORBIDDEN_ENGINE_IMPORTS.some((re) => re.test(depName))) {
          packageJsonViolations.push(`${section}.${depName}`);
        }
      }
    }
  } else {
    packageJsonViolations.push('Missing packages/local-action-engine/package.json');
  }

  return {
    filesScanned: files.length,
    violations,
    packageJsonViolations,
  };
}

// ---------------------------------------------------------------------------
// 2. Zero Telemetry / Analytics SDK Static Audit
// ---------------------------------------------------------------------------

const BANNED_TELEMETRY_SDKS: readonly RegExp[] = [
  /(?:^|@|\/|-)sentry(?:$|\/|-)/i,
  /@react-native-firebase/i,
  /^firebase(?:$|\/)/i,
  /mixpanel/i,
  /amplitude/i,
  /(?:^|@|\/)segment(?:$|\/|-)/i,
  /posthog/i,
  /bugsnag/i,
  /datadog/i,
  /appcenter/i,
  /(?:^|\/|-)adjust(?:$|\/)/i,
  /appsflyer/i,
  /admob/i,
  /google-analytics/i,
  /gtag/i,
  /plausible/i,
  /expo-insights/i,
  /react-native-clarity/i,
];

export interface ZeroTelemetryReport {
  scannedFiles: string[];
  violations: Array<{ file: string; match: string }>;
}

export function checkZeroTelemetrySdks(): ZeroTelemetryReport {
  const pkgFiles = [
    'package.json',
    'packages/local-action-engine/package.json',
    'apps/expense-tracker/package.json',
  ];
  const scannedFiles: string[] = [];
  const violations: Array<{ file: string; match: string }> = [];

  for (const rel of pkgFiles) {
    const raw = readTextIfExists(rel);
    if (!raw) continue;
    scannedFiles.push(rel);
    const pkg = JSON.parse(raw) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      optionalDependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
    };
    const allDeps = {
      ...(pkg.dependencies ?? {}),
      ...(pkg.devDependencies ?? {}),
      ...(pkg.optionalDependencies ?? {}),
      ...(pkg.peerDependencies ?? {}),
    };
    for (const depName of Object.keys(allDeps)) {
      if (BANNED_TELEMETRY_SDKS.some((re) => re.test(depName))) {
        violations.push({ file: rel, match: depName });
      }
    }
  }

  const sourceRoots = [
    path.join(REPO_ROOT, 'packages/local-action-engine/src'),
    path.join(REPO_ROOT, 'apps/expense-tracker/src'),
    path.join(REPO_ROOT, 'apps/expense-tracker/app'),
  ];
  for (const root of sourceRoots) {
    const files = walkFiles(root, ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
    for (const file of files) {
      const rel = path.relative(REPO_ROOT, file);
      scannedFiles.push(rel);
      const specs = extractImportSpecifiers(
        fs.readFileSync(file, 'utf8'),
        file,
      );
      for (const spec of specs) {
        if (spec.startsWith('.')) {
          continue;
        }
        if (BANNED_TELEMETRY_SDKS.some((re) => re.test(spec))) {
          violations.push({ file: rel, match: spec });
        }
      }
    }
  }

  const appConfigCandidates = [
    'apps/expense-tracker/app.config.ts',
    'apps/expense-tracker/app.config.js',
    'apps/expense-tracker/app.json',
  ];
  for (const rel of appConfigCandidates) {
    const raw = readTextIfExists(rel);
    if (raw === null) continue;
    scannedFiles.push(rel);
    if (rel.endsWith('.json')) {
      try {
        const parsed = JSON.parse(raw) as {
          plugins?: unknown[];
          expo?: { plugins?: unknown[] };
        };
        const pluginEntries = [
          ...(parsed.plugins ?? []),
          ...(parsed.expo?.plugins ?? []),
        ];
        for (const entry of pluginEntries) {
          const pluginName =
            typeof entry === 'string'
              ? entry
              : Array.isArray(entry) && typeof entry[0] === 'string'
                ? entry[0]
                : null;
          if (
            pluginName &&
            !pluginName.startsWith('.') &&
            BANNED_TELEMETRY_SDKS.some((re) => re.test(pluginName))
          ) {
            violations.push({ file: rel, match: pluginName });
          }
        }
      } catch {
        // Ignore malformed json here; dedicated Expo config tests validate structure
      }
    } else {
      const seen = new Set<string>();
      for (const spec of extractImportSpecifiers(raw, rel)) {
        if (spec.startsWith('.')) continue;
        if (BANNED_TELEMETRY_SDKS.some((re) => re.test(spec)) && !seen.has(spec)) {
          seen.add(spec);
          violations.push({ file: rel, match: spec });
        }
      }
      const sf = ts.createSourceFile(
        rel,
        raw,
        ts.ScriptTarget.Latest,
        true,
        scriptKindForPath(rel),
      );
      const visitConfigStrings = (node: ts.Node): void => {
        if (ts.isStringLiteralLike(node)) {
          const text = node.text;
          if (
            !text.startsWith('.') &&
            !/\s/.test(text) &&
            BANNED_TELEMETRY_SDKS.some((re) => re.test(text)) &&
            !seen.has(text)
          ) {
            seen.add(text);
            violations.push({ file: rel, match: text });
          }
        }
        ts.forEachChild(node, visitConfigStrings);
      };
      visitConfigStrings(sf);
    }
  }

  return { scannedFiles, violations };
}

// ---------------------------------------------------------------------------
// 3. Documentation Completeness & Markdown Hygiene
// ---------------------------------------------------------------------------

export interface DocCheckResult {
  exists: boolean;
  byteLength: number;
  content: string;
  missingKeywords: string[];
}

export function checkDocKeywords(
  relPath: string,
  requiredPatterns: Array<{ label: string; pattern: RegExp }>,
): DocCheckResult {
  const content = readTextIfExists(relPath) ?? '';
  const exists = content.length > 0;
  const missingKeywords = requiredPatterns
    .filter((p) => !p.pattern.test(content))
    .map((p) => p.label);
  return {
    exists,
    byteLength: Buffer.byteLength(content, 'utf8'),
    content,
    missingKeywords,
  };
}

export function checkDocumentationCompleteness(): {
  hld: DocCheckResult;
  lld: DocCheckResult;
  beta: DocCheckResult;
  readme: DocCheckResult;
} {
  const hld = checkDocKeywords('docs/HLD.md', [
    { label: 'local-action-engine', pattern: /local-action-engine/i },
    { label: 'expense-tracker', pattern: /expense-tracker/i },
    { label: 'speech cascade', pattern: /expo-speech-recognition|whisper\.rn/i },
    { label: 'Tier 0 Apple FM', pattern: /apple foundation|tier\s*0/i },
    { label: 'Tier 1 llama.rn + GBNF', pattern: /llama\.rn|gbnf/i },
    { label: 'Tier 2 deterministic', pattern: /tier\s*2|deterministic/i },
    { label: 'privacy / offline', pattern: /offline|zero[- ]telemetry|privacy/i },
    { label: 'RAM profile', pattern: /light|smart|4\s*gb|6\s*gb/i },
  ]);

  const lld = checkDocKeywords('docs/LLD.md', [
    { label: 'minor units', pattern: /_minor|minor unit/i },
    { label: 'dual timestamps', pattern: /occurred_at[\s\S]*occurred_date|occurred_date[\s\S]*occurred_at/i },
    { label: 'WAL mode', pattern: /journal_mode\s*=\s*wal|wal/i },
    { label: 'CHECK / UNIQUE constraints', pattern: /check\s*\(|unique\s*\(/i },
    { label: 'GBNF compiler', pattern: /gbnf/i },
    { label: 'Tier 2 parser', pattern: /tier\s*2|deterministic/i },
    { label: 'Expo Router', pattern: /expo[- ]router|app\/\(tabs\)/i },
    { label: 'deep link / widget', pattern: /shouldbefree:\/\/capture/i },
  ]);

  const beta = checkDocKeywords('docs/BETA_TESTING.md', [
    { label: 'Android APK', pattern: /apk|android/i },
    { label: 'iPhone / iOS', pattern: /iphone|ios|xcode|testflight/i },
    { label: 'Airplane Mode / offline', pattern: /airplane mode|offline/i },
    { label: 'model download', pattern: /model|gguf|whisper/i },
  ]);

  const readme = checkDocKeywords('README.md', [
    { label: 'project overview', pattern: /should-be-free/i },
    { label: 'quickstart / install', pattern: /npm\s+install|quickstart|setup/i },
    { label: 'beta testing', pattern: /beta|android|ios|iphone/i },
  ]);

  return { hld, lld, beta, readme };
}

export function checkMarkdownFencesAndLinks(relPaths: string[]): {
  missingFiles: string[];
  unbalancedFences: string[];
  brokenLinks: Array<{ file: string; target: string }>;
  placeholderHits: Array<{ file: string; marker: string }>;
} {
  const missingFiles: string[] = [];
  const unbalancedFences: string[] = [];
  const brokenLinks: Array<{ file: string; target: string }> = [];
  const placeholderHits: Array<{ file: string; marker: string }> = [];
  const uppercasePlaceholderRe = /\b(TODO|TBD|FIXME|XXX)\b/;
  const loremRe = /lorem ipsum/i;

  for (const rel of relPaths) {
    const content = readTextIfExists(rel);
    if (content === null) {
      missingFiles.push(rel);
      unbalancedFences.push(`${rel} (missing)`);
      brokenLinks.push({ file: rel, target: '<missing file>' });
      placeholderHits.push({ file: rel, marker: '<missing file>' });
      continue;
    }
    const fenceLines = content
      .split(/\r?\n/)
      .filter((line) => /^\s*`{3,}/.test(line));
    if (fenceLines.length % 2 !== 0) {
      unbalancedFences.push(rel);
    }

    const matchPlaceholder =
      uppercasePlaceholderRe.exec(content) ?? loremRe.exec(content);
    if (matchPlaceholder) {
      placeholderHits.push({ file: rel, marker: matchPlaceholder[0] });
    }

    // Strip code blocks before extracting markdown links
    const withoutCode = content.replace(/```[\s\S]*?```/g, '');
    const linkRe = /\[[^\]]+\]\(([^)]+)\)/g;
    let linkMatch: RegExpExecArray | null = linkRe.exec(withoutCode);
    while (linkMatch !== null) {
      const rawTarget = linkMatch[1].trim().split(/\s+/)[0];
      const cleanTarget = rawTarget.split('#')[0];
      if (
        cleanTarget.length > 0 &&
        !/^(https?:|mailto:|shouldbefree:|#)/i.test(cleanTarget)
      ) {
        const resolved = path.resolve(
          path.dirname(path.join(REPO_ROOT, rel)),
          cleanTarget,
        );
        if (!fs.existsSync(resolved)) {
          brokenLinks.push({ file: rel, target: rawTarget });
        }
      }
      linkMatch = linkRe.exec(withoutCode);
    }
  }

  return { missingFiles, unbalancedFences, brokenLinks, placeholderHits };
}

// ---------------------------------------------------------------------------
// 4. Expo Config, EAS, App Routes & Components, CI & Git Hygiene
// ---------------------------------------------------------------------------

export interface ExpoConfigReport {
  appConfigPath: string | null;
  appConfigSource: string;
  hasScheme: boolean;
  missingPlugins: string[];
  hasProGuardKeepRules: boolean;
  hasMicAndSpeechPermissions: boolean;
  invasivePermissionsFound: string[];
  easJsonExists: boolean;
  easProfiles: string[];
  easPreviewAndroidApk: boolean;
}

function removeBlockedPermissionsProperty(
  codeWithoutComments: string,
  filePath: string,
): string {
  if (filePath.endsWith('.json')) {
    try {
      const obj = JSON.parse(codeWithoutComments) as {
        android?: { blockedPermissions?: unknown };
        expo?: { android?: { blockedPermissions?: unknown } };
      };
      if (obj?.android && 'blockedPermissions' in obj.android) {
        delete obj.android.blockedPermissions;
      }
      if (obj?.expo?.android && 'blockedPermissions' in obj.expo.android) {
        delete obj.expo.android.blockedPermissions;
      }
      return JSON.stringify(obj);
    } catch {
      return codeWithoutComments;
    }
  }

  const sf = ts.createSourceFile(
    filePath,
    codeWithoutComments,
    ts.ScriptTarget.Latest,
    true,
    scriptKindForPath(filePath),
  );
  const ranges: Array<[number, number]> = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAssignment(node) &&
      (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
      node.name.text === 'blockedPermissions'
    ) {
      ranges.push([node.getStart(sf), node.getEnd()]);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);

  if (ranges.length === 0) {
    return codeWithoutComments;
  }
  ranges.sort((a, b) => b[0] - a[0]);
  let result = codeWithoutComments;
  for (const [start, end] of ranges) {
    result = result.slice(0, start) + result.slice(end);
  }
  return result;
}

export function checkExpoAndBuildConfig(): ExpoConfigReport {
  const candidates = [
    'apps/expense-tracker/app.config.ts',
    'apps/expense-tracker/app.config.js',
    'apps/expense-tracker/app.json',
  ];
  let appConfigPath: string | null = null;
  let appConfigSource = '';
  for (const c of candidates) {
    const content = readTextIfExists(c);
    if (content !== null) {
      appConfigPath = c;
      appConfigSource = content;
      break;
    }
  }

  const strippedConfigSource =
    appConfigPath &&
    (appConfigPath.endsWith('.ts') || appConfigPath.endsWith('.js'))
      ? stripJsTsComments(appConfigSource, appConfigPath)
      : appConfigSource;

  const requiredPlugins = [
    'expo-router',
    'expo-sqlite',
    'expo-speech-recognition',
    'llama.rn',
    'expo-build-properties',
    'expo-audio',
  ];
  const missingPlugins = requiredPlugins.filter(
    (p) => !strippedConfigSource.includes(p),
  );

  const hasScheme = /scheme['"]?\s*:\s*['"]shouldbefree['"]/.test(
    strippedConfigSource,
  );
  const hasProGuardKeepRules =
    /extraProguardRules|proguard/i.test(strippedConfigSource) &&
    /-keep\b/i.test(strippedConfigSource);

  const hasMicAndSpeechPermissions =
    /NSMicrophoneUsageDescription|microphonePermission/i.test(
      strippedConfigSource,
    ) &&
    /NSSpeechRecognitionUsageDescription|speechRecognitionPermission|RECORD_AUDIO/i.test(
      strippedConfigSource,
    );

  const permissionScanSource = appConfigPath
    ? removeBlockedPermissionsProperty(strippedConfigSource, appConfigPath)
    : '';

  const invasivePatterns = [
    'READ_SMS',
    'RECEIVE_SMS',
    'READ_CONTACTS',
    'ACCESS_FINE_LOCATION',
    'AD_ID',
    'NSContactsUsageDescription',
    'NSLocationWhenInUseUsageDescription',
    'CAMERA',
  ];
  const invasivePermissionsFound = invasivePatterns.filter((perm) =>
    new RegExp(`['"]?(?:android\\.permission\\.)?${perm}['"]?`).test(
      permissionScanSource,
    ),
  );

  const easRaw = readTextIfExists('apps/expense-tracker/eas.json');
  let easProfiles: string[] = [];
  let easPreviewAndroidApk = false;
  if (easRaw) {
    const eas = JSON.parse(easRaw) as {
      build?: Record<
        string,
        { android?: { buildType?: string; gradleCommand?: string } }
      >;
    };
    easProfiles = Object.keys(eas.build ?? {});
    const previewAndroid = eas.build?.preview?.android;
    easPreviewAndroidApk = Boolean(
      previewAndroid?.buildType === 'apk' ||
        /assemble/i.test(previewAndroid?.gradleCommand ?? ''),
    );
  }

  return {
    appConfigPath,
    appConfigSource: strippedConfigSource,
    hasScheme,
    missingPlugins,
    hasProGuardKeepRules,
    hasMicAndSpeechPermissions,
    invasivePermissionsFound,
    easJsonExists: easRaw !== null,
    easProfiles,
    easPreviewAndroidApk,
  };
}

export function checkContractedAppRoutesAndComponents(): {
  missingRoutes: string[];
  missingComponents: string[];
} {
  const routes = [
    'apps/expense-tracker/app/_layout.tsx',
    'apps/expense-tracker/app/capture.tsx',
    'apps/expense-tracker/app/(tabs)/_layout.tsx',
    'apps/expense-tracker/app/(tabs)/index.tsx',
    'apps/expense-tracker/app/(tabs)/ledger.tsx',
    'apps/expense-tracker/app/(tabs)/budgets.tsx',
    'apps/expense-tracker/app/(tabs)/settings.tsx',
    'apps/expense-tracker/app/settings/accounts.tsx',
    'apps/expense-tracker/app/settings/categories.tsx',
    'apps/expense-tracker/app/settings/recurring.tsx',
    'apps/expense-tracker/app/settings/ai.tsx',
    'apps/expense-tracker/app/settings/widgets.tsx',
    'apps/expense-tracker/app/settings/preferences.tsx',
    'apps/expense-tracker/app/settings/backup.tsx',
    'apps/expense-tracker/app/transaction/[id].tsx',
  ];

  const missingRoutes = routes.filter(
    (rel) => !fs.existsSync(path.join(REPO_ROOT, rel)),
  );

  const compDir = path.join(REPO_ROOT, 'apps/expense-tracker/src/components');
  const compFiles = fs.existsSync(compDir)
    ? walkFiles(compDir, ['.ts', '.tsx'])
    : [];
  const compNames = compFiles.map((f) => path.basename(f));

  const requiredComponents = [
    'CaptureDock',
    'ConfirmSaveSheet',
    'UndoToast',
    'BudgetCard',
    'DonutChart',
    'TrendBarChart',
  ];
  const missingComponents = requiredComponents.filter(
    (name) => !compNames.some((file) => file.startsWith(name)),
  );

  return { missingRoutes, missingComponents };
}

export function checkWorkflowAndScriptHygiene(): {
  ciContent: string | null;
  androidWorkflowContent: string | null;
  iosWorkflowContent: string | null;
  apkScriptContent: string | null;
  hardcodedSecretMatches: Array<{ file: string; match: string }>;
  missingCiScriptsInRootPkg: string[];
} {
  const ciContent = readTextIfExists('.github/workflows/ci.yml');
  const androidWorkflowContent = readTextIfExists(
    '.github/workflows/android-build.yml',
  );
  const iosWorkflowContent = readTextIfExists(
    '.github/workflows/ios-build.yml',
  );
  const apkScriptContent = readTextIfExists('scripts/build-android-apk.sh');

  const secretPatterns = [
    /ghp_[A-Za-z0-9]{20,}/,
    /hf_[A-Za-z0-9]{20,}/,
    /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/,
    /(?:KEYSTORE_PASSWORD|KEY_PASSWORD|STORE_PASSWORD|ANDROID_KEYSTORE_PASSWORD)\s*[:=]\s*['"]?(?!\$\{\{)(?!\$)[A-Za-z0-9_./+=!@#%^&*-]{6,}['"]?/,
  ];

  const hardcodedSecretMatches: Array<{ file: string; match: string }> = [];
  const filesToScan: Array<[string, string | null]> = [
    ['.github/workflows/ci.yml', ciContent],
    ['.github/workflows/android-build.yml', androidWorkflowContent],
    ['.github/workflows/ios-build.yml', iosWorkflowContent],
    ['scripts/build-android-apk.sh', apkScriptContent],
  ];

  for (const [file, text] of filesToScan) {
    if (!text) continue;
    for (const re of secretPatterns) {
      const m = re.exec(text);
      if (m && !m[0].includes('${{') && !m[0].includes('$')) {
        hardcodedSecretMatches.push({ file, match: m[0] });
      }
    }
  }

  const missingCiScriptsInRootPkg: string[] = [];
  const rootPkgRaw = readTextIfExists('package.json');
  if (ciContent && rootPkgRaw) {
    const rootPkg = JSON.parse(rootPkgRaw) as {
      scripts?: Record<string, string>;
      workspaces?: string[] | { packages?: string[] };
    };
    const availableScripts = new Set(Object.keys(rootPkg.scripts ?? {}));

    // Index workspace package.json scripts by relative path and package name
    const workspaceScriptMap = new Map<string, Set<string>>();
    const allWorkspaceScripts = new Set<string>();
    const rawWorkspaces = Array.isArray(rootPkg.workspaces)
      ? rootPkg.workspaces
      : (rootPkg.workspaces?.packages ?? []);

    for (const pattern of rawWorkspaces) {
      const normalized = pattern.replace(/^\.\//, '').replace(/\/+$/, '');
      const candidateDirs: string[] = [];
      if (normalized.endsWith('/*')) {
        const parentRel = normalized.slice(0, -2);
        const parentAbs = path.join(REPO_ROOT, parentRel);
        if (fs.existsSync(parentAbs)) {
          for (const entry of fs.readdirSync(parentAbs, {
            withFileTypes: true,
          })) {
            if (entry.isDirectory()) {
              candidateDirs.push(`${parentRel}/${entry.name}`);
            }
          }
        }
      } else {
        candidateDirs.push(normalized);
      }

      for (const relDir of candidateDirs) {
        const wsPkgRaw = readTextIfExists(`${relDir}/package.json`);
        if (!wsPkgRaw) continue;
        try {
          const wsPkg = JSON.parse(wsPkgRaw) as {
            name?: string;
            scripts?: Record<string, string>;
          };
          const wsSet = new Set(Object.keys(wsPkg.scripts ?? {}));
          workspaceScriptMap.set(relDir, wsSet);
          if (wsPkg.name) {
            workspaceScriptMap.set(wsPkg.name, wsSet);
          }
          for (const s of wsSet) {
            allWorkspaceScripts.add(s);
          }
        } catch {
          // Ignore malformed workspace package.json
        }
      }
    }

    const npmRunRe =
      /\bnpm\b(?:\s+(?:-w|--workspace)(?:\s+|=)(?:'[^']*'|"[^"]*"|\S+)|\s+(?:-ws|--workspaces)|\s+--if-present)*\s+run\s+([a-zA-Z0-9:_-]+)/;
    const workspaceFlagRe =
      /(?:^|\s)(?:-w|--workspace)(?:\s+|=)(['"]?)([^\s'"]+)\1/;
    const workspacesFlagRe = /(?:^|\s)(?:-ws|--workspaces)(?:\s|$)/;

    for (const rawLine of ciContent.split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const lineWithoutComment = trimmed.replace(/\s+#.*$/, '');
      const segments = lineWithoutComment.split(/\s*(?:&&|\|\||;|\|)\s*/);
      for (const segment of segments) {
        const runMatch = npmRunRe.exec(segment);
        if (!runMatch) continue;
        const scriptName = runMatch[1];
        const wsMatch = workspaceFlagRe.exec(segment);
        if (wsMatch) {
          const wsTarget = wsMatch[2]
            .replace(/^\.\//, '')
            .replace(/\/+$/, '');
          const wsScripts = workspaceScriptMap.get(wsTarget);
          if (!wsScripts || !wsScripts.has(scriptName)) {
            missingCiScriptsInRootPkg.push(`${wsTarget}:${scriptName}`);
          }
        } else if (workspacesFlagRe.test(segment)) {
          if (!allWorkspaceScripts.has(scriptName)) {
            missingCiScriptsInRootPkg.push(`workspaces:${scriptName}`);
          }
        } else if (!availableScripts.has(scriptName)) {
          missingCiScriptsInRootPkg.push(scriptName);
        }
      }
    }
  }

  return {
    ciContent,
    androidWorkflowContent,
    iosWorkflowContent,
    apkScriptContent,
    hardcodedSecretMatches,
    missingCiScriptsInRootPkg,
  };
}

export function checkGitIgnoreHygiene(): {
  exists: boolean;
  missingEntries: string[];
} {
  const raw = readTextIfExists('.gitignore');
  if (raw === null) {
    return {
      exists: false,
      missingEntries: [
        'node_modules',
        '.agents',
        'android',
        'ios',
        '.expo',
        'dist',
        'coverage',
      ],
    };
  }
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/^\/+/, '').replace(/\/+$/, ''))
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  const required = [
    'node_modules',
    '.agents',
    'android',
    'ios',
    '.expo',
    'dist',
    'coverage',
  ];
  const missingEntries = required.filter(
    (entry) => !lines.some((line) => line === entry || line === `${entry}/*`),
  );

  return { exists: true, missingEntries };
}
