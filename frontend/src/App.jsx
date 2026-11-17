import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { DomainProvider } from './context/DomainContext';
import { ProtectedRoute, AdminRoute, SuperAdminRoute } from './components/auth/ProtectedRoute';
import AppLayout from './components/layout/AppLayout';

// Pages
import LoginPage from './pages/auth/LoginPage';
import ActivatePage, { ForgotPasswordPage } from './pages/auth/ActivatePage';
import DashboardPage from './pages/dashboard/DashboardPage';
import StudentsListPage from './pages/students/StudentsListPage';
import TeamsListPage from './pages/teams/TeamsListPage';
import TasksListPage from './pages/tasks/TasksListPage';
import SubmissionsListPage from './pages/submissions/SubmissionsListPage';
import AnnouncementsPage from './pages/announcements/AnnouncementsPage';
import EventsPage from './pages/events/EventsPage';
import EmailLogsPage from './pages/admin/EmailLogsPage';
import AdminManagementPage from './pages/admin/AdminManagementPage';
import AppearanceSettingsPage from './pages/admin/AppearanceSettingsPage';
import BadgesManagementPage from './pages/admin/BadgesManagementPage';
import SessionsPage from './pages/admin/SessionsPage';
import LearningJourneyPage from './pages/admin/LearningJourneyPage';
import VerifyBadgePage from './pages/badges/VerifyBadgePage';

function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <DomainProvider>
        <Toaster
          position="top-right"
          toastOptions={{
            style: {
              background: '#FFFFFF',
              color: '#172B24',
              border: '1px solid #E5EBE7',
              fontSize: '12px',
              borderRadius: '12px',
              boxShadow: '0 4px 12px rgba(23, 43, 36, 0.08)',
            },
            success: {
              iconTheme: {
                primary: '#2F8052',
                secondary: '#FFFFFF',
              },
            },
          }}
        />

        <Routes>
          {/* Public Routes */}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/activate" element={<ActivatePage />} />
          <Route path="/activate/:token" element={<ActivatePage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/verify/:verificationId" element={<VerifyBadgePage />} />

          {/* Protected Application Routes inside AppLayout */}
          <Route
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/tasks" element={<TasksListPage />} />
            <Route path="/submissions" element={<SubmissionsListPage />} />
            <Route path="/teams" element={<TeamsListPage />} />
            <Route path="/announcements" element={<AnnouncementsPage />} />
            <Route path="/events" element={<EventsPage />} />

            {/* Admin-only Routes */}
            <Route
              path="/learning-journey"
              element={
                <AdminRoute>
                  <LearningJourneyPage />
                </AdminRoute>
              }
            />
            <Route
              path="/students"
              element={
                <AdminRoute>
                  <StudentsListPage />
                </AdminRoute>
              }
            />
            <Route
              path="/sessions"
              element={
                <AdminRoute>
                  <SessionsPage />
                </AdminRoute>
              }
            />
            <Route
              path="/badges"
              element={
                <AdminRoute>
                  <BadgesManagementPage />
                </AdminRoute>
              }
            />
            <Route
              path="/email-logs"
              element={
                <AdminRoute>
                  <EmailLogsPage />
                </AdminRoute>
              }
            />

            {/* Super Admin-only Routes */}
            <Route
              path="/admins"
              element={
                <SuperAdminRoute>
                  <AdminManagementPage />
                </SuperAdminRoute>
              }
            />
            <Route
              path="/settings"
              element={
                <SuperAdminRoute>
                  <AppearanceSettingsPage />
                </SuperAdminRoute>
              }
            />
            <Route
              path="/settings/appearance"
              element={
                <SuperAdminRoute>
                  <AppearanceSettingsPage />
                </SuperAdminRoute>
              }
            />
          </Route>

          {/* Catch-all */}
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
          </DomainProvider>
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}

export default App;

