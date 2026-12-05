import { defineRouter } from '#q-app/wrappers';
import {
  createMemoryHistory,
  createRouter,
  createWebHashHistory,
  createWebHistory,
  START_LOCATION,
} from 'vue-router';
import { useAppSettingsStore } from 'src/stores/appSettings';
import { useAuthStore } from 'src/stores/auth';
import routes from './routes';

/*
 * If not building with SSR mode, you can
 * directly export the Router instantiation;
 *
 * The function below can be async too; either use
 * async/await or return a Promise which resolves
 * with the Router instance.
 */

export default defineRouter(function ({ store }) {
  const createHistory = process.env.SERVER
    ? createMemoryHistory
    : process.env.VUE_ROUTER_MODE === 'history'
      ? createWebHistory
      : createWebHashHistory;

  const Router = createRouter({
    scrollBehavior: () => ({ left: 0, top: 0 }),
    routes,

    // Leave this as is and make changes in quasar.conf.js instead!
    // quasar.conf.js -> build -> vueRouterMode
    // quasar.conf.js -> build -> publicPath
    history: createHistory(process.env.VUE_ROUTER_BASE),
  });

  const auth = useAuthStore(store);
  const appSettings = useAppSettingsStore(store);

  Router.beforeEach(async (to, from) => {
    await auth.ensureStatus();

    if (auth.authenticated) {
      await appSettings.initialize();
    }

    if (from === START_LOCATION && to.path === '/') {
      const lastRoute = appSettings.lastRoute;

      if (lastRoute !== null && lastRoute !== '/') {
        return lastRoute;
      }
    }

    if (to.meta.requiresAuth === true && !auth.authenticated) {
      return {
        path: '/login',
        query: to.fullPath === '/' ? {} : { redirect: to.fullPath },
      };
    }

    if (to.meta.guestOnly === true && auth.authenticated) {
      const redirectTarget = typeof to.query.redirect === 'string' ? to.query.redirect : '/';
      return redirectTarget.startsWith('/') ? redirectTarget : '/';
    }

    return true;
  });

  return Router;
});
