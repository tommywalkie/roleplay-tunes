import { Navigate, Route, Routes } from 'react-router';

import { useMe } from './api/hooks';

import { Button, ErrorNote, Spinner } from './components/ui';

import { useI18n } from './i18n';

import { AppShell } from './layout/AppShell';

import { AdminPage } from './pages/AdminPage';
import { SettingsAiPage } from './pages/SettingsAiPage';
import { AdminRulesPage } from './pages/AdminRulesPage';
import { AdminSourcesPage } from './pages/AdminSourcesPage';
import { AdminUsersPage } from './pages/AdminUsersPage';

import { AssistantPage } from './pages/AssistantPage';

import { AlbumPage } from './pages/AlbumPage';

import { MenuCategoriesPage } from './pages/MenuCategoriesPage';

import { DiscoverPage } from './pages/DiscoverPage';

import { LibraryPage } from './pages/LibraryPage';

import { LoginPage } from './pages/LoginPage';

import { MenuPage } from './pages/MenuPage';

import { MenuProfilePage } from './pages/MenuProfilePage';

import { PublicSourcePage } from './pages/PublicSourcePage';

import { ResetPasswordPage } from './pages/ResetPasswordPage';

import { ScenePage } from './pages/ScenePage';

import { ScenesPage } from './pages/ScenesPage';

import { SettingsPage } from './pages/SettingsPage';

import { SettingsPreferencesPage } from './pages/SettingsPreferencesPage';

import { SettingsStoragePage } from './pages/SettingsStoragePage';

import { SourcePage, SourcePageBrowse } from './pages/SourcePage';

/**
 * Signed out: the sign-in page. Signed in: the board, whatever the address.
 * A password reset link opens its own page in both cases.
 */
export function App() {
  const { t, errorText } = useI18n();
  const me = useMe();

  if (me.isLoading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner label={t('common.loading')} />
      </div>
    );
  }
  if (me.error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 px-6">
        <ErrorNote>{errorText(me.error)}</ErrorNote>
        <Button onClick={() => void me.refetch()}>{t('common.retry')}</Button>
      </div>
    );
  }
  if (!me.data) {
    return (
      <Routes>
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="*" element={<LoginPage />} />
      </Routes>
    );
  }

  const user = me.data;
  return (
    <Routes>
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route element={<AppShell me={user} />}>
          {user.role === 'admin' && (
            <>
              <Route path="/admin" element={<AdminPage me={user} />} />
              <Route path="/admin/users" element={<AdminUsersPage me={user} />} />
              <Route path="/admin/rules" element={<AdminRulesPage />} />
              <Route path="/admin/sources" element={<AdminSourcesPage me={user} />} />
            </>
          )}
          <Route path="/menu/settings/ai" element={<SettingsAiPage me={user} />} />
          <Route path="/assistant" element={<AssistantPage key={user.id} me={user} />} />
          {/* The old addresses of the pages that moved under /menu. */}
          <Route path="/assistant/integrations" element={<Navigate replace to="/menu/settings/ai" />} />
          <Route path="/admin/ai" element={<Navigate replace to="/menu/settings/ai" />} />
          <Route path="/ai" element={<Navigate replace to="/assistant" />} />
          <Route path="/profile" element={<Navigate replace to="/menu/profile" />} />
          <Route path="/settings" element={<Navigate replace to="/menu/settings/general" />} />
          <Route path="/menu/settings" element={<Navigate replace to="/menu/settings/general" />} />
          <Route path="/settings/ai" element={<Navigate replace to="/menu/settings/ai" />} />
          <Route path="/settings/storage" element={<Navigate replace to="/menu/settings/storage" />} />
          <Route path="/settings/preferences" element={<Navigate replace to="/menu/settings/preferences" />} />
          <Route path="/scenes" element={<ScenesPage me={user} />} />
          <Route path="/scenes/:id" element={<ScenePage me={user} />} />
          <Route path="/library" element={<LibraryPage me={user} />} />
          {/* The old addresses of the two lists the Library merged. */}
          <Route path="/sounds" element={<Navigate to="/library" replace />} />
          <Route path="/mixes" element={<Navigate to="/library" replace />} />
          <Route path="/discover" element={<DiscoverPage />} />
          <Route path="/discover/public" element={<PublicSourcePage />} />
          <Route path="/discover/sources/:id" element={<SourcePage />} />
          <Route path="/discover/sources/:id/pages/:page" element={<SourcePageBrowse />} />
          <Route path="/discover/sources/:id/albums/:albumId" element={<AlbumPage />} />
          <Route path="/menu" element={<MenuPage me={user} />} />
          <Route path="/menu/profile" element={<MenuProfilePage me={user} />} />
          <Route path="/menu/settings/general" element={<SettingsPage me={user} />} />
          <Route path="/menu/categories" element={<MenuCategoriesPage />} />
          <Route path="/menu/settings/storage" element={<SettingsStoragePage me={user} />} />
          <Route path="/menu/settings/preferences" element={<SettingsPreferencesPage me={user} />} />
          <Route path="*" element={<Navigate to="/scenes" replace />} />
        </Route>
    </Routes>
  );
}
