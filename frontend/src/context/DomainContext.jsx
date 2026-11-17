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
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(false);

  const fetchDomains = useCallback(async () => {
    if (!user) {
      setDomains([]);
      setAllDomains([]);
      return;
    }

    try {
      setLoading(true);
      const isAdminOrSuper = user.role === 'admin' || user.role === 'super_admin';
      const [myRes, allRes] = await Promise.all([
        domainsAPI.getMyDomains(),
        isAdminOrSuper ? domainsAPI.list() : Promise.resolve({ data: [] }),
      ]);

      const myData = myRes.data || [];
      const allData = allRes.data || [];
      const availableDomains = isAdminOrSuper
        ? (allData.length > 0 ? allData : myData)
        : myData;

      setDomains(availableDomains);
      setAllDomains(allData.length > 0 ? allData : myData);

      // Verify or set default current domain
      if (currentDomain) {
        // Check if currentDomain is still accessible
        const accessible = availableDomains.some((d) => d.id === currentDomain.id);
        if (!accessible && availableDomains.length > 0) {
          const first = availableDomains[0];
          setCurrentDomain(first);
          localStorage.setItem('aws_hub_active_domain', JSON.stringify(first));
        }
      } else if (availableDomains.length > 0) {
        // Default to first accessible domain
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
    setCurrentDomain(domain);
    if (domain) {
      localStorage.setItem('aws_hub_active_domain', JSON.stringify(domain));
    } else {
      localStorage.removeItem('aws_hub_active_domain');
    }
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

