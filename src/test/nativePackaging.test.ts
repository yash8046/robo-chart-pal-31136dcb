import { readFileSync } from 'node:fs';
import { transform } from 'esbuild';
import { describe, expect, it } from 'vitest';
import viteConfig from '../../vite.config';

describe('native packaging', () => {
  it('removes both SEO dynamic imports from native boot while retaining app boot', async () => {
    const { code } = await transform(readFileSync('src/main.tsx', 'utf8'), {
      loader: 'tsx',
      define: { __NATIVE_BUILD__: 'true' },
      minifySyntax: true,
    });
    expect(code).not.toContain('import("./pages/seo/SeoShellApp")');
    expect(code).not.toContain('import("./lib/seo/seoConfig")');
    expect(code).toContain('import("./lib/assetCatalog")');
    expect(code).toContain('createRoot(root).render');
  });

  it('keeps public SEO imports in the website build', async () => {
    const { code } = await transform(readFileSync('src/main.tsx', 'utf8'), {
      loader: 'tsx',
      define: { __NATIVE_BUILD__: 'false' },
      minifySyntax: true,
    });
    expect(code).toContain('import("./pages/seo/SeoShellApp")');
    expect(code).toContain('import("./lib/seo/seoConfig")');
  });

  it('defines the native guard from CAP_BUILD, not the development mode', async () => {
    const previous = process.env.CAP_BUILD;
    try {
      for (const [flag, expected] of [['1', 'true'], ['0', 'false']]) {
        process.env.CAP_BUILD = flag;
        const config = typeof viteConfig === 'function'
          ? await viteConfig({ mode: 'production', command: 'build' }) : viteConfig;
        expect(config.define?.__NATIVE_BUILD__).toBe(expected);
      }
    } finally {
      if (previous === undefined) delete process.env.CAP_BUILD;
      else process.env.CAP_BUILD = previous;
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