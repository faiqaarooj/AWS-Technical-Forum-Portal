import axios from 'axios';

const api = axios.create({
  baseURL: '/api/v1',
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor to attach JWT token
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('hub_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Response interceptor to handle unauthenticated requests
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401) {
      if (window.location.pathname !== '/login' && !window.location.pathname.startsWith('/activate')) {
        localStorage.removeItem('hub_token');
        localStorage.removeItem('hub_user');
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export const authAPI = {
  login: (data) => api.post('/auth/login', data),
  getMe: () => api.get('/auth/me'),
  updateProfile: (data) => api.put('/auth/me', data),
  changeEmail: (data) => api.post('/auth/change-email', data),
  uploadAvatar: (formData) =>
    api.post('/auth/me/avatar', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  removeAvatar: () => api.delete('/auth/me/avatar'),
  activate: (data) => api.post('/auth/activate', data),
  forgotPassword: (data) => api.post('/auth/forgot-password', data),
  resetPassword: (data) => api.post('/auth/reset-password', data),
  inviteStudent: (data) => api.post('/auth/register', data),
};

export const dashboardAPI = {
  getAdminDashboard: (params) => api.get('/dashboard/admin', { params }),
  getStudentDashboard: (params) => api.get('/dashboard/student', { params }),
};

export const studentsAPI = {
  list: (params) => api.get('/students', { params }),
  getProgress: (params) => api.get('/students/progress', { params }),
  getStudentProgress: (userId, params) => api.get(`/students/${userId}/progress`, { params }),
  get: (id) => api.get(`/students/${id}`),
  update: (id, data) => api.put(`/students/${id}`, data),
  updateStatus: (id, status) => api.patch(`/students/${id}/status`, { status }),
  resendInvitation: (id) => api.post(`/students/${id}/resend-invitation`),
  previewCSV: (formData) => api.post('/students/preview-csv', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  confirmBulkImport: (students, domainId = null) =>
    api.post('/students/confirm-bulk-import', { students, domain_id: domainId }),
  getDeletionPreview: (userId) => api.get(`/students/${userId}/deletion-preview`),
  permanentDelete: (userId, data) => api.post(`/students/${userId}/permanent-delete`, data),
};

export const teamsAPI = {
  list: () => api.get('/teams'),
  create: (data) => api.post('/teams', data),
  get: (id) => api.get(`/teams/${id}`),
  update: (id, data) => api.put(`/teams/${id}`, data),
  delete: (id) => api.delete(`/teams/${id}`),
  addMember: (teamId, studentProfileId) => api.post(`/teams/${teamId}/members`, { student_profile_id: studentProfileId }),
  removeMember: (teamId, profileId) => api.delete(`/teams/${teamId}/members/${profileId}`),
};

export const tasksAPI = {
  list: (params) => api.get('/tasks', { params }),
  create: (data) => api.post('/tasks', data),
  get: (id) => api.get(`/tasks/${id}`),
  update: (id, data) => api.put(`/tasks/${id}`, data),
  archive: (id) => api.patch(`/tasks/${id}/archive`),
  updateStatus: (id, status) => api.patch(`/tasks/${id}/status`, { status }),
  toggleChecklist: (taskId, itemId, completed) => api.patch(`/tasks/${taskId}/checklist`, { item_id: itemId, completed }),
  parseRequirements: (formData) => api.post('/tasks/parse-requirements', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  uploadDocument: (taskId, formData) => api.post(`/tasks/${taskId}/document`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  getDocumentUrl: (taskId, download = false) => {
    const token = localStorage.getItem('hub_token') || '';
    const params = new URLSearchParams();
    if (download) params.set('download', 'true');
    if (token) params.set('token', token);
    const qs = params.toString();
    return `/api/v1/tasks/${taskId}/document${qs ? `?${qs}` : ''}`;
  },
  fetchDocumentText: (taskId) =>
    api.get(`/tasks/${taskId}/document`, { responseType: 'text' }),
  downloadDocument: async (taskId, fallbackFilename = 'task-document') => {
    const res = await api.get(`/tasks/${taskId}/document`, {
      params: { download: true },
      responseType: 'blob',
    });
    const blobUrl = window.URL.createObjectURL(new Blob([res.data]));
    const link = document.createElement('a');
    link.href = blobUrl;
    link.setAttribute('download', fallbackFilename);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(blobUrl);
  },
  getPendingAssignees: (taskId) => api.get(`/tasks/${taskId}/pending-assignees`),
  sendReminder: (taskId, data) => api.post(`/tasks/${taskId}/remind`, data),
  checkDeadlineReminders: (data) => api.post('/tasks/reminders/check-deadlines', data),
  reorder: (items) => api.patch('/tasks/reorder', { items }),
  delete: (id) => api.delete(`/tasks/${id}`),
};

export const submissionsAPI = {
  list: (params) => api.get('/submissions', { params }),
  get: (id) => api.get(`/submissions/${id}`),
  submitWork: (formData) => api.post('/submissions', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  withdraw: (id) => api.post(`/submissions/${id}/withdraw`),
  review: (id, data) => api.post(`/submissions/${id}/review`, data),
  getDownloadUrl: (fileId) => `/api/v1/submissions/files/${fileId}/download`,
};

export const announcementsAPI = {
  list: () => api.get('/announcements'),
  create: (data) => api.post('/announcements', data),
  update: (id, data) => api.put(`/announcements/${id}`, data),
  delete: (id) => api.delete(`/announcements/${id}`),
};

export const eventsAPI = {
  list: () => api.get('/events'),
  create: (data) => api.post('/events', data),
  update: (id, data) => api.put(`/events/${id}`, data),
  delete: (id) => api.delete(`/events/${id}`),
};

export const domainsAPI = {
  list: (params) => api.get('/domains', { params }),
  getMyDomains: () => api.get('/domains/my-domains'),
  get: (id) => api.get(`/domains/${id}`),
  getStudents: (domainId) => api.get(`/domains/${domainId}/students`),
  enrollStudent: (domainId, data) => api.post(`/domains/${domainId}/enroll`, data),
  updateMembership: (domainId, userId, data) => api.patch(`/domains/${domainId}/members/${userId}`, data),
  removeStudent: (domainId, userId) => api.delete(`/domains/${domainId}/members/${userId}`),
};

export const emailLogsAPI = {
  list: (params) => api.get('/email-logs', { params }),
  getStats: () => api.get('/email-logs/stats'),
  getDetail: (id) => api.get(`/email-logs/${id}`),
  retry: (id) => api.post(`/email-logs/${id}/retry`),
  testSend: (data) => api.post('/email-logs/test-send', data),
};

export const sessionsAPI = {
  list: (params) => api.get('/sessions', { params }),
  create: (data) => api.post('/sessions', data),
  update: (id, data) => api.put(`/sessions/${id}`, data),
  restore: (id, data = {}) => api.post(`/sessions/${id}/restore`, data),
  delete: (id, permanent = false, forceUnassign = false) =>
    api.delete(`/sessions/${id}`, { params: { permanent, force_unassign: forceUnassign } }),
};

export const sessionResourcesAPI = {
  listAll: (params) => api.get('/sessions/resources', { params }),
  upload: (sessionId, formData, config = {}) =>
    api.post(`/sessions/${sessionId}/resources/upload`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      ...config,
    }),
  createLink: (sessionId, data) => api.post(`/sessions/${sessionId}/resources/link`, data),
  update: (sessionId, resourceId, data) => api.put(`/sessions/${sessionId}/resources/${resourceId}`, data),
  replaceFile: (sessionId, resourceId, formData, config = {}) =>
    api.post(`/sessions/${sessionId}/resources/${resourceId}/replace-file`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      ...config,
    }),
  delete: (sessionId, resourceId) => api.delete(`/sessions/${sessionId}/resources/${resourceId}`),
  getFileUrl: (sessionId, resourceId, download = false) => {
    const token = localStorage.getItem('hub_token') || '';
    return `/api/v1/sessions/${sessionId}/resources/${resourceId}/file?token=${encodeURIComponent(token)}${download ? '&download=true' : ''}`;
  },
  fetchTextContent: (sessionId, resourceId) =>
    api.get(`/sessions/${sessionId}/resources/${resourceId}/file`, { responseType: 'text' }),
  downloadFile: async (sessionId, resourceId, filename) => {
    const res = await api.get(`/sessions/${sessionId}/resources/${resourceId}/file?download=true`, {
      responseType: 'blob',
    });
    const blobUrl = window.URL.createObjectURL(new Blob([res.data]));
    const link = document.createElement('a');
    link.href = blobUrl;
    link.setAttribute('download', filename || 'document');
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(blobUrl);
  },
};

export const resolveBadgeArtworkUrl = (artworkUrl) => {
  if (!artworkUrl || typeof artworkUrl !== 'string') return null;
  if (artworkUrl.startsWith('blob:') || artworkUrl.startsWith('data:')) {
    return artworkUrl;
  }
  if (artworkUrl.startsWith('/api/v1/badges/verify/')) {
    return artworkUrl;
  }
  if (artworkUrl.startsWith('/api/')) {
    const token =
      typeof window !== 'undefined'
        ? localStorage.getItem('hub_token') || localStorage.getItem('token') || ''
        : '';
    if (!token || artworkUrl.includes('token=')) return artworkUrl;
    const sep = artworkUrl.includes('?') ? '&' : '?';
    return `${artworkUrl}${sep}token=${encodeURIComponent(token)}`;
  }
  return artworkUrl;
};

export const badgesAPI = {
  list: (params) => api.get('/badges', { params }),
  get: (id) => api.get(`/badges/${id}`),
  create: (formData) =>
    api.post('/badges', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  update: (id, data) => api.put(`/badges/${id}`, data),
  uploadArtwork: (id, formData) =>
    api.post(`/badges/${id}/artwork`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  updateStatus: (id, status) => api.patch(`/badges/${id}/status`, { status }),
  delete: (id) => api.delete(`/badges/${id}`),
  getAwards: (params) => api.get('/badges/awards', { params }),
  getMyBadges: () => api.get('/badges/my-badges'),
  getEligibleStudents: (domainId) => api.get(`/badges/domain/${domainId}/eligible`),
  awardBadge: (data) => api.post('/badges/award', data),
  revokeBadge: (id, data) => api.post(`/badges/${id}/revoke`, data),
  verifyBadge: (verificationId) => api.get(`/badges/verify/${verificationId}`),
};

export const adminsAPI = {
  list: () => api.get('/admins'),
  create: (data) => api.post('/admins', data),
  update: (id, data) => api.patch(`/admins/${id}`, data),
  delete: (id) => api.delete(`/admins/${id}`),
};

export const auditLogsAPI = {
  list: (params) => api.get('/audit-logs', { params }),
};

export const curriculumAPI = {
  listPhases: (params) => api.get('/curriculum/phases', { params }),
  createPhase: (data) => api.post('/curriculum/phases', data),
  updatePhase: (id, data) => api.put(`/curriculum/phases/${id}`, data),
  deletePhase: (id) => api.delete(`/curriculum/phases/${id}`),
  restorePhase: (id, data = {}) => api.post(`/curriculum/phases/${id}/restore`, data),

  listWeeks: (params) => api.get('/curriculum/weeks', { params }),
  createWeek: (data) => api.post('/curriculum/weeks', data),
  updateWeek: (id, data) => api.put(`/curriculum/weeks/${id}`, data),
  deleteWeek: (id) => api.delete(`/curriculum/weeks/${id}`),
  restoreWeek: (id, data = {}) => api.post(`/curriculum/weeks/${id}/restore`, data),

  getResourceConfig: () => api.get('/curriculum/resources/config'),
  listResources: (params) => api.get('/curriculum/resources', { params }),
  createLinkResource: (data) => api.post('/curriculum/resources/link', data),
  uploadResource: (formData, config = {}) => api.post('/curriculum/resources/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    ...config,
  }),
  updateResource: (id, data) => api.put(`/curriculum/resources/${id}`, data),
  replaceResourceFile: (id, formData, config = {}) => api.post(`/curriculum/resources/${id}/replace-file`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    ...config,
  }),
  archiveResource: (id) => api.patch(`/curriculum/resources/${id}/archive`),
  restoreResource: (id) => api.patch(`/curriculum/resources/${id}/restore`),
  deleteResource: (id, permanent = false) => api.delete(`/curriculum/resources/${id}`, { params: { permanent } }),
  getResourcePreviewUrl: (id) => {
    const token = localStorage.getItem('hub_token') || '';
    return `/api/v1/curriculum/resources/${id}/download?token=${encodeURIComponent(token)}`;
  },
  getResourceDownloadUrl: (id, download = true) => {
    const token = localStorage.getItem('hub_token') || '';
    return `/api/v1/curriculum/resources/${id}/download?token=${encodeURIComponent(token)}${download ? '&download=true' : ''}`;
  },
  fetchResourceTextContent: (id) =>
    api.get(`/curriculum/resources/${id}/download`, { responseType: 'text' }),
  downloadResourceFile: async (id, filename) => {
    const res = await api.get(`/curriculum/resources/${id}/download?download=true`, {
      responseType: 'blob',
    });
    const blobUrl = window.URL.createObjectURL(new Blob([res.data]));
    const link = document.createElement('a');
    link.href = blobUrl;
    link.setAttribute('download', filename || 'resource');
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(blobUrl);
  },

  listProjects: (params) => api.get('/curriculum/projects', { params }),
  getProject: (id) => api.get(`/curriculum/projects/${id}`),
  createProject: (data) => api.post('/curriculum/projects', data),
  updateProject: (id, data) => api.put(`/curriculum/projects/${id}`, data),
  deleteProject: (id, permanent = false) =>
    api.delete(`/curriculum/projects/${id}`, { params: { permanent } }),
  restoreProject: (id) => api.post(`/curriculum/projects/${id}/restore`),
  addProjectMilestone: (projectId, data) => api.post(`/curriculum/projects/${projectId}/milestones`, data),
  updateProjectMilestone: (milestoneId, data) => api.put(`/curriculum/milestones/${milestoneId}`, data),
  deleteProjectMilestone: (milestoneId) => api.delete(`/curriculum/milestones/${milestoneId}`),
  listProjectSubmissions: (projectId) => api.get(`/curriculum/projects/${projectId}/submissions`),

  submitProject: (projectId, data) => api.post(`/curriculum/projects/${projectId}/submit`, data),
  reviewProjectSubmission: (submissionId, data) => api.post(`/curriculum/project-submissions/${submissionId}/review`, data),

  getStudentJourney: (params) => api.get('/curriculum/student/journey', { params }),
  unlockOverride: (phaseId, data) => api.post(`/curriculum/phases/${phaseId}/unlock-override`, data),

  listStarAwards: (params) => api.get('/curriculum/star-awards', { params }),
  awardStars: (data) => api.post('/curriculum/star-awards', data),
  updateStarAward: (id, data) => api.put(`/curriculum/star-awards/${id}`, data),
  getMyStarAwards: (params) => api.get('/curriculum/star-awards/my', { params }),
  markStarAwardSeen: (id) => api.post(`/curriculum/star-awards/${id}/mark-seen`),
};

export default api;

