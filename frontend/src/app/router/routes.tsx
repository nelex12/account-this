import { createBrowserRouter, Navigate, Outlet } from 'react-router-dom';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';

import { AddIcon, PrintIcon } from '../../shared/Icons';
import type { TopAppBarAction } from '../../shared/ui/TopAppBar';
import { useAuth } from '../providers/AuthProvider';
import { AddToolDialogProvider } from '../providers/AddToolDialogProvider';
import { StickersDialogProvider } from '../providers/StickersDialogProvider';
import { WorkerCertificateProvider } from '../providers/WorkerCertificateProvider';
import RoleGuard from './RoleGuard';
import MobileLayout from './layouts/MobileLayout';
import SimpleLayout from './layouts/SimpleLayout';
import OwnerShell from './layouts/OwnerShell';
import RouteErrorPage from '../../shared/ui/RouteErrorPage';

import LoginPage from '../../pages/auth/LoginPage';
import SignUpPage from '../../pages/auth/SignUpPage';
import WorkerOverviewPage from '../../pages/overview/WorkerOverviewPage';
import IssuerOverviewPage from '../../pages/overview/IssuerOverviewPage';
import ToolsPage from '../../pages/tools/ToolsPage';
import JournalPage from '../../pages/journal/JournalPage';
import UsersPage from '../../pages/users/UsersPage';
import ProfilePage from '../../pages/profile/ProfilePage';
import ScanPage from '../../pages/scan/ScanPage';
import OperationPage from '../../pages/operation/OperationPage';
import QrPage from '../../pages/qr/QrPage';
import { IssuerOfflineProvider } from '../providers/IssuerOfflineProvider';
import { JournalExportDialogProvider } from '../providers/JournalExportDialogProvider';
import OwnerOverviewPage from '../../pages/overview/OwnerOverviewPage';

import { DownloadIcon } from '../../shared/Icons';

export type Role = 'Owner' | 'Issuer' | 'Worker';

/**
 * Per-route top bar config. Layouts read it with useMatches():
 *   const topBar = useMatches().at(-1)?.handle?.topBar
 */
export interface RouteHandle {
  topBar?: {
    title: string;
    supportingText?: string;
    statusLabel?: string;
    /** Outlined button before the primary one; desktop only. */
    secondaryAction?: TopAppBarAction & {
      /** Marks actions whose handler is attached by useTopBar(). */
      id?: 'stickers';
    };
    /** Primary (contained) button; desktop only. */
    primaryAction?: TopAppBarAction & {
      id?: 'addTool' | 'exportJournal';
    };
  };
}

/** Shown while the session is being restored from the refresh cookie. */
function AuthSplash() {
  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <CircularProgress />
    </Box>
  );
}

/** Picks the shell by role. Each layout renders <Outlet /> inside. */
function LayoutByRole() {
  const { user, isInitialized } = useAuth();

  if (!isInitialized) return <AuthSplash />;
  if (!user) return <Navigate to="/login" replace />;

  switch (user.role) {
    case 'Owner':
      return (
        <JournalExportDialogProvider>
          <AddToolDialogProvider>
            <StickersDialogProvider>
              <OwnerShell />
            </StickersDialogProvider>
          </AddToolDialogProvider>
        </JournalExportDialogProvider>
      );

    case 'Issuer':
      return (
        <JournalExportDialogProvider>
          <AddToolDialogProvider>
            <StickersDialogProvider>
              <IssuerOfflineProvider>
                <MobileLayout />
              </IssuerOfflineProvider>
            </StickersDialogProvider>
          </AddToolDialogProvider>
        </JournalExportDialogProvider>
      );
    case 'Worker':
      return (
        <WorkerCertificateProvider>
          <SimpleLayout />
        </WorkerCertificateProvider>
      );
  }
}

/** One URL, different content per role. */
function OverviewByRole() {
  const { user } = useAuth();

  switch (user?.role) {
    case 'Owner':
      return <OwnerOverviewPage />;
    case 'Issuer':
      return <IssuerOverviewPage />;
    case 'Worker':
      return <WorkerOverviewPage />;
    default:
      return <Navigate to="/login" replace />;
  }
}

/** Already signed in? Skip the auth pages. */
function PublicOnly() {
  const { user, isInitialized } = useAuth();

  if (!isInitialized) return <AuthSplash />;
  return user ? <Navigate to="/overview" replace /> : <Outlet />;
}

export const router = createBrowserRouter([
  {
    // Корень: понятный экран вместо стандартного «Unexpected Application Error!» (если упала сама оболочка)
    errorElement: <RouteErrorPage />,
    children: [
      // Public
      {
        element: <PublicOnly />,
        children: [
          { path: '/login', element: <LoginPage /> },
          { path: '/register', element: <SignUpPage /> },
        ],
      },

      // Private: must be signed in, shell depends on role
      {
        element: <RoleGuard />, // no roles prop = any signed-in user
        children: [
          {
            element: <LayoutByRole />,
            children: [
              {
                // Ошибка страницы показывается внутри оболочки роли: навигация остаётся рабочей
                errorElement: <RouteErrorPage />,
                children: [
                  {
                    path: '/overview',
                    element: <OverviewByRole />,
                    handle: {
                      topBar: { title: 'Обзор', statusLabel: 'В сети' },
                    } satisfies RouteHandle,
                  },
                  {
                    path: '/profile',
                    element: <ProfilePage />,
                    handle: { topBar: { title: 'Профиль' } } satisfies RouteHandle,
                  },

                  // Worker + Issuer: the camera (Worker scans tools, Issuer scans workers' QR)
                  {
                    element: <RoleGuard roles={['Worker', 'Issuer']} />,
                    children: [
                      {
                        path: '/scan',
                        element: <ScanPage />,
                        handle: { topBar: { title: 'Камера' } } satisfies RouteHandle,
                      },
                    ],
                  },

                  // Worker only
                  {
                    element: <RoleGuard roles={['Worker']} />,
                    children: [
                      {
                        path: '/operation',
                        element: <OperationPage />,
                        handle: { topBar: { title: 'Операция' } } satisfies RouteHandle,
                      },
                      {
                        path: '/qr',
                        element: <QrPage />,
                        handle: { topBar: { title: 'QR-код' } } satisfies RouteHandle,
                      },
                    ],
                  },

                  // Owner + Issuer
                  {
                    element: <RoleGuard roles={['Owner', 'Issuer']} />,
                    children: [
                      {
                        path: '/tools',
                        element: <ToolsPage />,
                        handle: {
                          topBar: {
                            title: 'Инструменты',
                            statusLabel: 'В сети',
                            // onClick (open the stickers dialog) is attached by useTopBar()
                            secondaryAction: { id: 'stickers', label: 'Печать/Загрузка наклеек', icon: <PrintIcon /> },
                            // onClick (open the dialog) is attached by useTopBar()
                            primaryAction: { 
                              id: 'addTool', 
                              label: 'Добавить инструмент', 
                              icon: <AddIcon /> },
                          },
                        } satisfies RouteHandle,
                      },
                      {
                        path: '/journal',
                        element: <JournalPage />,
                        handle: {
                          topBar: { 
                            title: 'Журнал операций', 
                            statusLabel: 'В сети',
                            primaryAction: {
                              id: 'exportJournal',
                              label: 'Экспортировать журнал',
                              icon: <DownloadIcon />,
                            }, },
                        } satisfies RouteHandle,
                      },
                    ],
                  },

                  // Owner only
                  {
                    element: <RoleGuard roles={['Owner']} />,
                    children: [
                      {
                        path: '/users',
                        element: <UsersPage />,
                        handle: {
                          topBar: { title: 'Пользователи', statusLabel: 'В сети' },
                        } satisfies RouteHandle,
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },

      { path: '/', element: <Navigate to="/overview" replace /> },
      { path: '*', element: <Navigate to="/overview" replace /> },
    ],
  },
]);