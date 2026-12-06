import { defineConfig } from '#q-app/wrappers';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url));
const packageJson = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
) as { version: string };

function resolveBuildId(): string {
  if (process.env.SHUMI_BUILD_ID) return process.env.SHUMI_BUILD_ID;

  try {
    return execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], {
      cwd: repositoryRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return 'release';
  }
}

export default defineConfig((ctx) => {
  return {
    boot: ['i18n', 'axios'],
    css: ['app.scss'],
    extras: [
      'roboto-font',
      'material-icons',
    ],
    build: {
      env: {
        APP_VERSION: packageJson.version,
        BUILD_ID: resolveBuildId(),
      },
      target: {
        browser: ['es2022', 'firefox115', 'chrome115', 'safari14'],
        node: 'node20',
      },
      typescript: {
        strict: true,
        vueShim: true,
      },
      vueRouterMode: 'history',
      distDir: '../../dist/apps/web',
      extendViteConf(config) {
        config.esbuild = { ...config.esbuild, legalComments: 'inline' };
      },
      vitePlugins: [
        [
          '@intlify/unplugin-vue-i18n/vite',
          {
            ssr: ctx.modeName === 'ssr',
            include: [fileURLToPath(new URL('./src/i18n', import.meta.url))],
          },
        ],
        [
          'vite-plugin-checker',
          {
            vueTsc: true,
            eslint: {
              lintCommand: 'eslint -c ./eslint.config.js "./src*/**/*.{ts,js,mjs,cjs,vue}"',
              useFlatConfig: true,
            },
          },
          { server: false },
        ],
      ],
    },
    devServer: {
      open: false,
      host: '127.0.0.1',
      port: 9000,
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:1034',
          changeOrigin: true,
        },
      },
    },
    framework: {
      config: {
        notify: {
          position: 'top',
        },
      },
      plugins: ['Notify'],
    },
    animations: [],
    ssr: {
      prodPort: 3000,
      middlewares: [
        'render',
      ],
      pwa: false,
    },
    pwa: {
      workboxMode: 'GenerateSW',
    },
    capacitor: {
      hideSplashscreen: true,
    },
  };
});
