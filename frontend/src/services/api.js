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
  uploadAvatar: async (formData) => {
    const file = formData?.get ? formData.get('file') : null;
    if (file instanceof File) {
      const uploadRes = await storageAPI.uploadDirect({ file, category: 'avatar' });
      const fd = new FormData();
      fd.append('storage_key', uploadRes.fileKey);
      return api.post('/auth/me/avatar', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
    }
    return api.post('/auth/me/avatar', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  removeAvatar: () => api.delete('/auth/me/avatar'),
  activate: (data) => api.post('/auth/activate', data),
  forgotPassword: (data) => api.post('/auth/forgot-password', data),
  resetPassword: (data) => api.post('/auth/reset-password', data),
  inviteStudent: (data) => api.post('/auth/register', data),
  getDownloadTicket: (resourceType, resourceId) =>
    api.post('/auth/download-ticket', { resource_type: resourceType, resource_id: String(resourceId) }),
};

export const storageAPI = {
  getUploadUrl: ({ category, fileName, fileSize, mimeType, resourceId }) =>
    api.post('/storage/upload-url', {
      category,
      file_name: fileName,
      file_size: fileSize,
      mime_type: mimeType,
      resource_id: resourceId ? String(resourceId) : undefined,
    }),

  confirm: ({ category, fileKey, fileName, fileSize, resourceId, metadata }) =>
    api.post('/storage/confirm', {
      category,
      file_key: fileKey,
      file_name: fileName,
      file_size: fileSize,
      resource_id: resourceId ? String(resourceId) : undefined,
      metadata,
    }),

  uploadDirect: async ({ file, category, resourceId, onProgress }) => {
    const res = await storageAPI.getUploadUrl({
      category,
      fileName: file.name,
      fileSize: file.size,
      mimeType: file.type || 'application/octet-stream',
      resourceId,
    });
    const { upload_url, file_key, bucket, storage_backend } = res.data;

    await axios.put(upload_url, file, {
      headers: {
        'Content-Type': file.type || 'application/octet-stream',
      },
      onUploadProgress: (progressEvent) => {
        if (onProgress && progressEvent.total) {
          const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          onProgress(percent);
        }
      },
    });

    return {
      fileKey: file_key,
      bucket,
      category,
      fileName: file.name,
      fileSize: file.size,
      mimeType: file.type || 'application/octet-stream',
      storageBackend: storage_backend,
    };
  },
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
  parseRequirements: async (formData) => {
    const file = formData?.get ? formData.get('file') : null;
    if (file instanceof File) {
      const uploadRes = await storageAPI.uploadDirect({ file, category: 'temp_pdf' });
      const fd = new FormData();
      fd.append('storage_key', uploadRes.fileKey);
      return api.post('/tasks/parse-requirements', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
    }
    return api.post('/tasks/parse-requirements', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  uploadDocument: async (taskId, formData) => {
    const file = formData?.get ? formData.get('file') : null;
    if (file instanceof File) {
      const uploadRes = await storageAPI.uploadDirect({ file, category: 'task_document', resourceId: taskId });
      const fd = new FormData();
      fd.append('storage_key', uploadRes.fileKey);
      fd.append('file_name', file.name);
      fd.append('file_size', file.size);
      return api.post(`/tasks/${taskId}/document`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
    }
    return api.post(`/tasks/${taskId}/document`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  getDocumentUrl: (taskId, download = false) => {
    return `/api/v1/tasks/${taskId}/document${download ? '?download=true' : ''}`;
  },
  fetchDocumentBlob: (taskId, download = false) =>
    api.get(`/tasks/${taskId}/document`, { params: download ? { download: true } : {}, responseType: 'blob' }),
  fetchDocumentText: (taskId) =>
    api.get(`/tasks/${taskId}/document`, { responseType: 'text' }),
  getDownloadTicketUrl: async (taskId, download = true) => {
    const res = await authAPI.getDownloadTicket('task_doc', taskId);
    return `/api/v1/tasks/${taskId}/document?ticket=${encodeURIComponent(res.data.ticket)}${download ? '&download=true' : ''}`;
  },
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
  submitWork: async (formData) => {
    const files = formData?.getAll ? formData.getAll('files') : [];
    const singleFile = formData?.get ? formData.get('file') : null;
    const targetFile = (files && files.length > 0 && files[0] instanceof File) ? files[0] : (singleFile instanceof File ? singleFile : null);
    if (targetFile) {
      const taskId = formData.get('task_id');
      const uploadRes = await storageAPI.uploadDirect({
        file: targetFile,
        category: 'submission_file',
        resourceId: taskId,
      });
      if (formData.delete) {
        formData.delete('files');
        formData.delete('file');
      }
      formData.append('storage_key', uploadRes.fileKey);
      formData.append('storage_file_name', targetFile.name);
      formData.append('storage_file_size', targetFile.size);
    }
    return api.post('/submissions', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  withdraw: (id) => api.post(`/submissions/${id}/withdraw`),
  review: (id, data) => api.post(`/submissions/${id}/review`, data),
  getDownloadUrl: (fileId) => `/api/v1/submissions/files/${fileId}/download`,
  fetchFileBlob: (fileId) =>
    api.get(`/submissions/files/${fileId}/download`, { responseType: 'blob' }),
  getDownloadTicketUrl: async (fileId) => {
    const res = await authAPI.getDownloadTicket('submission_file', fileId);
    return `/api/v1/submissions/files/${fileId}/download?ticket=${encodeURIComponent(res.data.ticket)}`;
  },
  downloadSubmissionFile: async (fileId, fallbackFilename = 'submission-file') => {
    const res = await api.get(`/submissions/files/${fileId}/download`, {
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
  upload: async (sessionId, formData, config = {}) => {
    const file = formData?.get ? formData.get('file') : null;
    if (file instanceof File) {
      const uploadRes = await storageAPI.uploadDirect({
        file,
        category: 'session_resource',
        resourceId: sessionId,
        onProgress: (p) => config?.onUploadProgress?.({ loaded: p, total: 100 }),
      });
      if (formData.delete) formData.delete('file');
      formData.append('storage_key', uploadRes.fileKey);
      formData.append('file_name', file.name);
      formData.append('file_size', file.size);
    }
    return api.post(`/sessions/${sessionId}/resources/upload`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      ...config,
    });
  },
  createLink: (sessionId, data) => api.post(`/sessions/${sessionId}/resources/link`, data),
  update: (sessionId, resourceId, data) => api.put(`/sessions/${sessionId}/resources/${resourceId}`, data),
  replaceFile: async (sessionId, resourceId, formData, config = {}) => {
    const file = formData?.get ? formData.get('file') : null;
    if (file instanceof File) {
      const uploadRes = await storageAPI.uploadDirect({
        file,
        category: 'session_resource',
        resourceId: sessionId,
        onProgress: (p) => config?.onUploadProgress?.({ loaded: p, total: 100 }),
      });
      const fd = new FormData();
      fd.append('storage_key', uploadRes.fileKey);
      fd.append('file_name', file.name);
      fd.append('file_size', file.size);
      return api.post(`/sessions/${sessionId}/resources/${resourceId}/replace-file`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
        ...config,
      });
    }
    return api.post(`/sessions/${sessionId}/resources/${resourceId}/replace-file`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      ...config,
    });
  },
  delete: (sessionId, resourceId) => api.delete(`/sessions/${sessionId}/resources/${resourceId}`),
  getFileUrl: (sessionId, resourceId, download = false) => {
    return `/api/v1/sessions/${sessionId}/resources/${resourceId}/file${download ? '?download=true' : ''}`;
  },
  fetchFileBlob: (sessionId, resourceId, download = false) =>
    api.get(`/sessions/${sessionId}/resources/${resourceId}/file`, {
      params: download ? { download: true } : {},
      responseType: 'blob',
    }),
  getDownloadTicketUrl: async (sessionId, resourceId, download = true) => {
    const res = await authAPI.getDownloadTicket('session_resource', `${sessionId}:${resourceId}`);
    return `/api/v1/sessions/${sessionId}/resources/${resourceId}/file?ticket=${encodeURIComponent(res.data.ticket)}${download ? '&download=true' : ''}`;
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
  return artworkUrl;
};

export const badgesAPI = {
  list: (params) => api.get('/badges', { params }),
  get: (id) => api.get(`/badges/${id}`),
  create: async (formData) => {
    const artwork = formData?.get ? formData.get('artwork') : null;
    if (artwork instanceof File && artwork.size > 0) {
      const uploadRes = await storageAPI.uploadDirect({ file: artwork, category: 'badge_artwork' });
      if (formData.delete) formData.delete('artwork');
      formData.append('storage_key', uploadRes.fileKey);
    }
    return api.post('/badges', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  update: (id, data) => api.put(`/badges/${id}`, data),
  uploadArtwork: async (id, formData) => {
    const artwork = formData?.get ? formData.get('artwork') : null;
    if (artwork instanceof File && artwork.size > 0) {
      const uploadRes = await storageAPI.uploadDirect({ file: artwork, category: 'badge_artwork', resourceId: id });
      const fd = new FormData();
      fd.append('storage_key', uploadRes.fileKey);
      return api.post(`/badges/${id}/artwork`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
    }
    return api.post(`/badges/${id}/artwork`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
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
  uploadResource: async (formData, config = {}) => {
    const file = formData?.get ? formData.get('file') : null;
    if (file instanceof File) {
      const uploadRes = await storageAPI.uploadDirect({
        file,
        category: 'curriculum_resource',
        onProgress: (p) => config?.onUploadProgress?.({ loaded: p, total: 100 }),
      });
      if (formData.delete) formData.delete('file');
      formData.append('storage_key', uploadRes.fileKey);
      formData.append('file_name', file.name);
      formData.append('file_size', file.size);
    }
    return api.post('/curriculum/resources/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      ...config,
    });
  },
  updateResource: (id, data) => api.put(`/curriculum/resources/${id}`, data),
  replaceResourceFile: async (id, formData, config = {}) => {
    const file = formData?.get ? formData.get('file') : null;
    if (file instanceof File) {
      const uploadRes = await storageAPI.uploadDirect({
        file,
        category: 'curriculum_resource',
        resourceId: id,
        onProgress: (p) => config?.onUploadProgress?.({ loaded: p, total: 100 }),
      });
      const fd = new FormData();
      fd.append('storage_key', uploadRes.fileKey);
      fd.append('file_name', file.name);
      fd.append('file_size', file.size);
      return api.post(`/curriculum/resources/${id}/replace-file`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
        ...config,
      });
    }
    return api.post(`/curriculum/resources/${id}/replace-file`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      ...config,
    });
  },
  archiveResource: (id) => api.patch(`/curriculum/resources/${id}/archive`),
  restoreResource: (id) => api.patch(`/curriculum/resources/${id}/restore`),
  deleteResource: (id, permanent = false) => api.delete(`/curriculum/resources/${id}`, { params: { permanent } }),
  getResourcePreviewUrl: (id) => {
    return `/api/v1/curriculum/resources/${id}/download`;
  },
  getResourceDownloadUrl: (id, download = true) => {
    return `/api/v1/curriculum/resources/${id}/download${download ? '?download=true' : ''}`;
  },
  fetchResourceBlob: (id, download = false) =>
    api.get(`/curriculum/resources/${id}/download`, {
      params: download ? { download: true } : {},
      responseType: 'blob',
    }),
  getDownloadTicketUrl: async (id, download = true) => {
    const res = await authAPI.getDownloadTicket('curriculum_resource', id);
    return `/api/v1/curriculum/resources/${id}/download?ticket=${encodeURIComponent(res.data.ticket)}${download ? '&download=true' : ''}`;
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

const _blobUrlCache = new Map();

export const getCachedBlobUrl = (url) => {
  if (!url || typeof url !== 'string') return null;
  return _blobUrlCache.get(url) || null;
};

export const invalidateBlobUrl = (url) => {
  if (!url) {
    _blobUrlCache.forEach((blob) => URL.revokeObjectURL(blob));
    _blobUrlCache.clear();
    return;
  }
  const existing = _blobUrlCache.get(url);
  if (existing) {
    URL.revokeObjectURL(existing);
    _blobUrlCache.delete(url);
  }
};

export const fetchAuthenticatedBlob = async (url) => {
  if (!url || typeof url !== 'string') return null;
  if (url.startsWith('blob:') || url.startsWith('data:') || url.startsWith('/api/v1/badges/verify/')) {
    return url;
  }
  if (!url.startsWith('/api/') && !url.startsWith('api/')) return url;
  if (_blobUrlCache.has(url)) return _blobUrlCache.get(url);

  try {
    const requestPath = url.replace(/^\/?api(\/v1)?/, '');
    const res = await api.get(requestPath, { responseType: 'blob' });
    if (res.data?.type && res.data.type.includes('json')) {
      return null;
    }
    const blobUrl = URL.createObjectURL(res.data);
    _blobUrlCache.set(url, blobUrl);
    return blobUrl;
  } catch {
    return null;
  }
};

export default api;

