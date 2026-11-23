import React, { useState, useRef, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { authAPI } from '../../services/api';
import UserAvatar from './UserAvatar';
import Button from './Button';
import { Camera, Upload, Trash2, Check, X } from 'lucide-react';
import toast from 'react-hot-toast';

const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const ALLOWED_EXTS = ['.jpg', '.jpeg', '.png', '.webp'];
const MAX_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export const ProfileAvatarEditor = ({
  displayName,
  size = '2xl',
  shape = 'squircle',
  compact = false,
  onDone,
}) => {
  const { user, refreshUser, updateUserAvatar } = useAuth();
  const fileInputRef = useRef(null);

  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);

  const currentAvatarUrl = user?.avatar_url || user?.profile?.avatar_url || null;
  const resolvedName =
    displayName || user?.profile?.full_name || user?.full_name || 'User';

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const clearSelection = () => {
    const oldUrl = previewUrl;
    setSelectedFile(null);
    setPreviewUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (oldUrl) {
      setTimeout(() => {
        try {
          URL.revokeObjectURL(oldUrl);
        } catch {
          // ignore
        }
      }, 1000);
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const lowerName = (file.name || '').toLowerCase();
    const hasValidExt = ALLOWED_EXTS.some((ext) => lowerName.endsWith(ext));
    const hasValidMime = !file.type || ALLOWED_TYPES.includes(file.type.toLowerCase());

    if (!hasValidExt || !hasValidMime) {
      toast.error('Please select a JPEG, PNG, or WebP image.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (file.size > MAX_SIZE_BYTES) {
      toast.error('Image exceeds the 5 MB upload limit. Please choose a smaller file.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleSave = async () => {
    if (!selectedFile) return;
    try {
      setUploading(true);
      const formData = new FormData();
      formData.append('file', selectedFile);
      const res = await authAPI.uploadAvatar(formData);
      const newUrl = res.data?.avatar_url || null;
      if (updateUserAvatar) updateUserAvatar(newUrl);
      if (refreshUser) await refreshUser();
      toast.success('Profile picture saved and synced across the portal.');
      clearSelection();
      if (onDone) onDone();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to upload profile picture.');
    } finally {
      setUploading(false);
    }
  };

  const handleRemove = async () => {
    if (!currentAvatarUrl) return;
    try {
      setRemoving(true);
      await authAPI.removeAvatar();
      if (updateUserAvatar) updateUserAvatar(null);
      if (refreshUser) await refreshUser();
      toast.success('Profile picture removed.');
      clearSelection();
      if (onDone) onDone();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to remove profile picture.');
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className={`flex flex-col items-center ${compact ? 'gap-3' : 'gap-4'}`}>
      <div className="relative group">
        <UserAvatar
          avatarUrl={previewUrl || currentAvatarUrl}
          name={resolvedName}
          size={size}
          shape={shape}
          tone="accent"
          className="shadow-sm ring-2 ring-[var(--border-color)]"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading || removing}
          title={currentAvatarUrl ? 'Change profile picture' : 'Upload profile picture'}
          className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-[var(--color-accent)] text-[var(--color-accent-contrast)] border-2 border-[var(--surface-card)] shadow-sm flex items-center justify-center hover:bg-[var(--color-accent-hover)] transition-colors cursor-pointer"
        >
          <Camera className="w-3.5 h-3.5" />
        </button>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        onChange={handleFileChange}
        className="hidden"
      />

      {previewUrl ? (
        <div className="w-full space-y-2.5 text-center">
          <p className="text-[11px] font-semibold text-[var(--color-accent-text)]">
            Preview ready — save to apply everywhere
          </p>
          <div className="flex items-center justify-center gap-2 flex-wrap">
            <Button
              type="button"
              variant="primary"
              size="sm"
              icon={Check}
              isLoading={uploading}
              onClick={handleSave}
            >
              Save Picture
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              icon={X}
              disabled={uploading}
              onClick={clearSelection}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="w-full space-y-2 text-center">
          <div className="flex items-center justify-center gap-2 flex-wrap">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              icon={Upload}
              disabled={removing}
              onClick={() => fileInputRef.current?.click()}
            >
              {currentAvatarUrl ? 'Change Picture' : 'Upload Picture'}
            </Button>

            {currentAvatarUrl && (
              <Button
                type="button"
                variant="danger"
                size="sm"
                icon={Trash2}
                isLoading={removing}
                onClick={handleRemove}
              >
                Remove
              </Button>
            )}
          </div>
          <p className="text-[10px] text-[var(--text-muted)]">
            JPEG, PNG, or WebP · Max 5 MB
          </p>
        </div>
      )}
    </div>
  );
};

export default ProfileAvatarEditor;

