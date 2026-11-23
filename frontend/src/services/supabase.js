/**
 * Lightweight, zero-dependency Supabase Client for Auth.
 * Adheres to the @supabase/supabase-js interface without external bundle overhead.
 */

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://wbrmfnaxvkeeurgxwqay.supabase.co';
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Indicm1mbmF4dmtlZXVyZ3h3cWF5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTUzMzA4MTcsImV4cCI6MjExMDkwNjgxN30.eWTQbsISYMEUnf-w5CXOJtQGCZmWNrCyU7hmfB_KpRw';

class SupabaseAuthClient {
  constructor(url, anonKey) {
    this.authUrl = `${url.replace(/\/$/, '')}/auth/v1`;
    this.anonKey = anonKey;
    this.listeners = new Set();
    this.storageKey = 'sb-auth-token';
  }

  _getHeaders(token) {
    const headers = {
      'apikey': this.anonKey,
      'Content-Type': 'application/json',
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }

  _saveSession(session) {
    if (session) {
      localStorage.setItem(this.storageKey, JSON.stringify(session));
      if (session.access_token) {
        localStorage.setItem('hub_token', session.access_token);
      }
    } else {
      localStorage.removeItem(this.storageKey);
      localStorage.removeItem('hub_token');
    }
    this._notifyListeners(session ? 'SIGNED_IN' : 'SIGNED_OUT', session);
  }

  _loadSession() {
    try {
      const data = localStorage.getItem(this.storageKey);
      return data ? JSON.parse(data) : null;
    } catch {
      return null;
    }
  }

  _notifyListeners(event, session) {
    this.listeners.forEach((callback) => {
      try {
        callback(event, session);
      } catch (err) {
        console.error('Supabase auth listener error:', err);
      }
    });
  }

  async getSession() {
    const session = this._loadSession();
    if (!session) return { data: { session: null }, error: null };

    // Check if token expired
    if (session.expires_at && session.expires_at * 1000 < Date.now()) {
      if (session.refresh_token) {
        return this.refreshSession({ refresh_token: session.refresh_token });
      }
      this._saveSession(null);
      return { data: { session: null }, error: null };
    }
    return { data: { session }, error: null };
  }

  async refreshSession({ refresh_token }) {
    try {
      const res = await fetch(`${this.authUrl}/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: this._getHeaders(),
        body: JSON.stringify({ refresh_token }),
      });
      const data = await res.json();
      if (!res.ok) {
        this._saveSession(null);
        return { data: { user: null, session: null }, error: data };
      }
      const session = {
        access_token: data.access_token,
        refresh_token: data.refresh_token || refresh_token,
        expires_in: data.expires_in,
        expires_at: Math.floor(Date.now() / 1000) + data.expires_in,
        user: data.user,
      };
      this._saveSession(session);
      return { data: { user: data.user, session }, error: null };
    } catch (err) {
      this._saveSession(null);
      return { data: { user: null, session: null }, error: err };
    }
  }

  async getUser(token) {
    const currentToken = token || this._loadSession()?.access_token || localStorage.getItem('hub_token');
    if (!currentToken) return { data: { user: null }, error: new Error('No user session') };

    try {
      const res = await fetch(`${this.authUrl}/user`, {
        method: 'GET',
        headers: this._getHeaders(currentToken),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        return { data: { user: null }, error: errData };
      }
      const user = await res.json();
      return { data: { user }, error: null };
    } catch (err) {
      return { data: { user: null }, error: err };
    }
  }

  async signInWithPassword({ email, password }) {
    try {
      const res = await fetch(`${this.authUrl}/token?grant_type=password`, {
        method: 'POST',
        headers: this._getHeaders(),
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        return { data: { user: null, session: null }, error: data };
      }
      const session = {
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_in: data.expires_in,
        expires_at: Math.floor(Date.now() / 1000) + data.expires_in,
        user: data.user,
      };
      this._saveSession(session);
      return { data: { user: data.user, session }, error: null };
    } catch (err) {
      return { data: { user: null, session: null }, error: err };
    }
  }

  async signUp({ email, password, options = {} }) {
    try {
      const res = await fetch(`${this.authUrl}/signup`, {
        method: 'POST',
        headers: this._getHeaders(),
        body: JSON.stringify({ email, password, data: options.data || {} }),
      });
      const data = await res.json();
      if (!res.ok) {
        return { data: { user: null, session: null }, error: data };
      }
      let session = null;
      if (data.access_token) {
        session = {
          access_token: data.access_token,
          refresh_token: data.refresh_token,
          expires_in: data.expires_in,
          expires_at: Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
          user: data.user,
        };
        this._saveSession(session);
      }
      return { data: { user: data.user || data, session }, error: null };
    } catch (err) {
      return { data: { user: null, session: null }, error: err };
    }
  }

  async signOut() {
    const session = this._loadSession();
    if (session?.access_token) {
      fetch(`${this.authUrl}/logout`, {
        method: 'POST',
        headers: this._getHeaders(session.access_token),
      }).catch(() => {});
    }
    this._saveSession(null);
    return { error: null };
  }

  onAuthStateChange(callback) {
    this.listeners.add(callback);
    const currentSession = this._loadSession();
    if (currentSession) {
      setTimeout(() => callback('INITIAL_SESSION', currentSession), 0);
    }
    return {
      data: {
        subscription: {
          unsubscribe: () => {
            this.listeners.delete(callback);
          },
        },
      },
    };
  }
}

export const createClient = (url, anonKey) => {
  return {
    auth: new SupabaseAuthClient(url, anonKey),
  };
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
export default supabase;
