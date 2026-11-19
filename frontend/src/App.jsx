import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { DomainProvider } from './context/DomainContext';
import { ProtectedRoute, AdminRoute, MainAdminRoute, SuperAdminRoute } from './components/auth/ProtectedRoute';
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
import BadgesManagementPage from './pages/admin/BadgesManagementPage';
import SessionsPage from './pages/admin/SessionsPage';
import LearningJourneyPage from './pages/admin/LearningJourneyPage';
import ResourcesPage from './pages/admin/ResourcesPage';
import ProjectsOverviewPage from './pages/admin/ProjectsOverviewPage';
import AuditLogsPage from './pages/admin/AuditLogsPage';
import StudentProgressPage from './pages/admin/StudentProgressPage';
import PermanentStudentDeletionPage from './pages/admin/PermanentStudentDeletionPage';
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
              background: 'var(--surface-card)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-color)',
              fontSize: '12px',
              borderRadius: '12px',
              boxShadow: 'var(--card-shadow)',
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
              path="/student-progress"
              element={
                <AdminRoute>
                  <StudentProgressPage />
                </AdminRoute>
              }
            />
            <Route
              path="/student-progress/:userId"
              element={
                <AdminRoute>
                  <StudentProgressPage />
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
              path="/resources"
              element={
                <AdminRoute>
                  <ResourcesPage />
                </AdminRoute>
              }
            />
            <Route
              path="/projects"
              element={
                <AdminRoute>
                  <ProjectsOverviewPage />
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
                <MainAdminRoute>
                  <EmailLogsPage />
                </MainAdminRoute>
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
              path="/audit-logs"
              element={
                <SuperAdminRoute>
                  <AuditLogsPage />
                </SuperAdminRoute>
              }
            />
            <Route
              path="/admin/student-deletion"
              element={
                <SuperAdminRoute>
                  <PermanentStudentDeletionPage />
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

