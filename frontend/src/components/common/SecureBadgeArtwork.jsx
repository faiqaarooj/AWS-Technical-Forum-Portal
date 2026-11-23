import React, { useState, useEffect } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { fetchAuthenticatedBlob } from '../../services/api';

export const SecureBadgeArtwork = ({
  src,
  alt = 'Badge artwork',
  className = '',
  imgClassName = 'h-full w-full object-contain',
  fallback = null,
}) => {
  const [blobSrc, setBlobSrc] = useState(() => {
    if (!src || typeof src !== 'string') return null;
    if (src.startsWith('blob:') || src.startsWith('data:') || src.startsWith('/api/v1/badges/verify/')) {
      return src;
    }
    return null;
  });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (!src || typeof src !== 'string') {
      setBlobSrc(null);
      return;
    }
    if (src.startsWith('blob:') || src.startsWith('data:') || src.startsWith('/api/v1/badges/verify/')) {
      setBlobSrc(src);
      return;
    }
    let cancelled = false;
    fetchAuthenticatedBlob(src).then((loaded) => {
      if (!cancelled) {
        setBlobSrc(loaded);
        if (!loaded) setFailed(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [src]);

  if (blobSrc && !failed) {
    return (
      <img
        src={blobSrc}
        alt={alt}
        onError={() => setFailed(true)}
        className={imgClassName}
      />
    );
  }

  if (fallback) return fallback;

  return (
    <div className={`flex flex-col items-center justify-center text-center text-[#94A39B] ${className}`}>
      <ImageIcon className="h-6 w-6" />
    </div>
  );
};

export default SecureBadgeArtwork;

