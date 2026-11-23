import React, { useState, useEffect } from 'react';
import { fetchAuthenticatedBlob, getCachedBlobUrl } from '../../services/api';

const SIZE_CLASSES = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-9 h-9 text-xs',
  lg: 'w-12 h-12 text-sm',
  xl: 'w-16 h-16 text-lg',
  '2xl': 'w-24 h-24 text-2xl',
};

const SHAPE_CLASSES = {
  circle: 'rounded-full',
  rounded: 'rounded-2xl',
  squircle: 'rounded-3xl',
};

const getUserInitials = (name) => {
  const cleaned = (name || '').trim();
  if (!cleaned) return 'U';
  const parts = cleaned.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
};

export const UserAvatar = ({
  src,
  avatarUrl,
  name = 'User',
  size = 'md',
  shape = 'circle',
  tone = 'accent',
  className = '',
}) => {
  const rawSrc = avatarUrl || src || null;
  const isDirectUrl = Boolean(
    rawSrc &&
      typeof rawSrc === 'string' &&
      (rawSrc.startsWith('blob:') ||
        rawSrc.startsWith('data:') ||
        (!rawSrc.startsWith('/api/') && !rawSrc.startsWith('api/')))
  );

  const [blobSrc, setBlobSrc] = useState(() => {
    if (!rawSrc || typeof rawSrc !== 'string') return null;
    if (isDirectUrl) return rawSrc;
    return getCachedBlobUrl(rawSrc);
  });
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
    if (!rawSrc || typeof rawSrc !== 'string') {
      setBlobSrc(null);
      return;
    }
    if (isDirectUrl) {
      setBlobSrc(rawSrc);
      return;
    }

    const cached = getCachedBlobUrl(rawSrc);
    if (cached) {
      setBlobSrc(cached);
      return;
    }

    setBlobSrc(null);
    let cancelled = false;
    fetchAuthenticatedBlob(rawSrc).then((loaded) => {
      if (!cancelled) {
        if (loaded) {
          setImgError(false);
          setBlobSrc(loaded);
        } else {
          setBlobSrc(null);
          setImgError(true);
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [rawSrc, isDirectUrl]);

  const sizeClass = SIZE_CLASSES[size] || SIZE_CLASSES.md;
  const shapeClass = SHAPE_CLASSES[shape] || SHAPE_CLASSES.circle;
  const toneClass =
    tone === 'brand'
      ? 'bg-[var(--brand-badge-bg)] text-[var(--brand-badge-text)]'
      : tone === 'subtle'
      ? 'bg-[var(--color-accent-light)] text-[var(--color-accent-text)] border border-[var(--border-accent)]'
      : 'bg-[var(--color-accent)] text-[var(--color-accent-contrast)]';

  const initials = getUserInitials(name);

  if (blobSrc && !imgError) {
    return (
      <div
        className={`relative overflow-hidden shrink-0 select-none border border-[var(--border-color)] bg-[var(--surface-subtle)] ${sizeClass} ${shapeClass} ${className}`}
      >
        <img
          src={blobSrc}
          alt={name || 'User avatar'}
          onError={() => setImgError(true)}
          className="w-full h-full object-cover block"
        />
      </div>
    );
  }

  return (
    <div
      aria-label={name || 'User avatar'}
      className={`inline-flex items-center justify-center shrink-0 select-none font-bold tracking-tight ${sizeClass} ${shapeClass} ${toneClass} ${className}`}
    >
      {initials}
    </div>
  );
};

export default UserAvatar;

