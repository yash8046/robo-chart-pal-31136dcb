import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

// Run compiler tools in Node, not jsdom's cross-realm Uint8Array environment.
function compiledBoot(native: boolean) {
  return execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { transform } from 'esbuild';
    let source = '';
    for await (const chunk of process.stdin) source += chunk;
    const result = await transform(source, {
      loader: 'tsx', define: { __NATIVE_BUILD__: '${native}' }, minifySyntax: true,
    });
    process.stdout.write(result.code);
  `], { input: readFileSync('src/main.tsx', 'utf8'), encoding: 'utf8' });
}

describe('native packaging', () => {
  it('removes both SEO dynamic imports from native boot while retaining app boot', async () => {
    const code = compiledBoot(true);
    expect(code).not.toContain('import("./pages/seo/SeoShellApp")');
    expect(code).not.toContain('import("./lib/seo/seoConfig")');
    expect(code).toContain('import("./lib/assetCatalog")');
    expect(code).toContain('createRoot(root).render');
  });

  it('keeps public SEO imports in the website build', async () => {
    const code = compiledBoot(false);
    expect(code).toContain('import("./pages/seo/SeoShellApp")');
    expect(code).toContain('import("./lib/seo/seoConfig")');
  });

  it('defines the native guard from CAP_BUILD, not the development mode', async () => {
    for (const [flag, expected] of [['1', 'true'], ['0', 'false']]) {
      const defined = execFileSync(process.execPath, ['--input-type=module', '-e', `
        import { loadConfigFromFile } from 'vite';
        const result = await loadConfigFromFile({ mode: 'production', command: 'build' }, './vite.config.ts');
        process.stdout.write(result.config.define.__NATIVE_BUILD__);
      `], { env: { ...process.env, CAP_BUILD: flag }, encoding: 'utf8' });
      expect(defined).toBe(expected);
    }
  });

  it('rebuilds native assets before Android sync, without a duplicate run build', () => {
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
    expect(scripts['android:sync'].split(' && ').slice(0, 2)).toEqual([
      'npm run build:native', 'npx cap sync android',
    ]);
    expect(scripts['build:native']).toBe('CAP_BUILD=1 vite build');
    expect(scripts['android:run'].split(' && ')[0]).toBe('npm run android:sync');
  });
});