import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/login',
    component: () => import('pages/LoginPage.vue'),
    meta: { guestOnly: true },
  },
  {
    path: '/s/t/:token',
    component: () => import('pages/PublicTrackSharePage.vue'),
  },
  {
    path: '/s/c/:token',
    component: () => import('pages/PublicCollectionSharePage.vue'),
  },
  {
    path: '/s/f/:token',
    component: () => import('pages/PublicCollectionSharePage.vue'),
  },
  {
    path: '/',
    component: () => import('layouts/MainLayout.vue'),
    meta: { requiresAuth: true },
    children: [
      { path: '', component: () => import('pages/IndexPage.vue') },
      { path: 'collections', component: () => import('pages/CollectionsPage.vue') },
      { path: 'search', component: () => import('pages/SearchPage.vue') },
      { path: 'recent', component: () => import('pages/RecentPage.vue') },
      { path: 'settings', component: () => import('pages/SettingsPage.vue') },
    ],
  },

  // Always leave this as last one,
  // but you can also remove it
  {
    path: '/:catchAll(.*)*',
    component: () => import('pages/ErrorNotFound.vue'),
  },
];

export default routes;
