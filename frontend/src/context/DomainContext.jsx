import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { domainsAPI } from '../services/api';
import { useAuth } from './AuthContext';

const DomainContext = createContext(null);

export const DomainProvider = ({ children }) => {
  const { user } = useAuth();
  const [domains, setDomains] = useState([]);
  const [allDomains, setAllDomains] = useState([]);
  const [currentDomain, setCurrentDomain] = useState(() => {
    try {
      const saved = localStorage.getItem('aws_hub_active_domain');
      if (!saved || saved === '"all"') return null;
      return JSON.parse(saved);
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(false);

  const fetchDomains = useCallback(async () => {
    if (!user) {
      setDomains([]);
      setAllDomains([]);
      setCurrentDomain(null);
      return;
    }

    try {
      setLoading(true);
      const isGlobalAdmin = user.role === 'super_admin' || user.role === 'main_admin';
      const [myRes, allRes] = await Promise.all([
        domainsAPI.getMyDomains(),
        isGlobalAdmin ? domainsAPI.list() : Promise.resolve({ data: [] }),
      ]);

      const myData = myRes.data || [];
      const allData = allRes.data || [];
      // Domain Admins strictly see only their assigned domains; Global Admins see all active domains
      const availableDomains = isGlobalAdmin
        ? (allData.length > 0 ? allData : myData)
        : myData;

      setDomains(availableDomains);
      setAllDomains(isGlobalAdmin ? (allData.length > 0 ? allData : myData) : myData);

      const savedRaw = localStorage.getItem('aws_hub_active_domain');
      const explicitlyAll = isGlobalAdmin && savedRaw === '"all"';

      if (explicitlyAll) {
        setCurrentDomain(null);
      } else if (availableDomains.length === 0) {
        setCurrentDomain(null);
        localStorage.removeItem('aws_hub_active_domain');
      } else if (currentDomain) {
        const matched = availableDomains.find((d) => d.id === currentDomain.id);
        if (matched) {
          setCurrentDomain(matched);
        } else {
          const first = availableDomains[0];
          setCurrentDomain(first);
          localStorage.setItem('aws_hub_active_domain', JSON.stringify(first));
        }
      } else {
        const first = availableDomains[0];
        setCurrentDomain(first);
        localStorage.setItem('aws_hub_active_domain', JSON.stringify(first));
      }
    } catch (err) {
      console.error('Error fetching domains:', err);
    } finally {
      setLoading(false);
    }
  }, [user, currentDomain]);

  useEffect(() => {
    fetchDomains();
  }, [user]);

  const selectDomain = (domain) => {
    const isGlobalAdmin = user?.role === 'super_admin' || user?.role === 'main_admin';
    if (!domain) {
      if (!isGlobalAdmin) return;
      setCurrentDomain(null);
      localStorage.setItem('aws_hub_active_domain', '"all"');
      return;
    }
    const allowed = (isGlobalAdmin && allDomains.length > 0 ? allDomains : domains);
    const matched = allowed.find((d) => d.id === domain.id);
    if (!matched) {
      return;
    }
    setCurrentDomain(matched);
    localStorage.setItem('aws_hub_active_domain', JSON.stringify(matched));
  };

  return (
    <DomainContext.Provider
      value={{
        domains,
        allDomains,
        currentDomain,
        selectDomain,
        loading,
        refreshDomains: fetchDomains,
      }}
    >
      {children}
    </DomainContext.Provider>
  );
};

export const useDomain = () => {
  const context = useContext(DomainContext);
  if (!context) {
    throw new Error('useDomain must be used within a DomainProvider');
  }
  return context;
};

