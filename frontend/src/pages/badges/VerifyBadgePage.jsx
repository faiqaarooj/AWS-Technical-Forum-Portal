import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { badgesAPI } from '../../services/api';
import { LoadingSpinner } from '../../components/common/StatCard';
import {
  ShieldCheck,
  Award,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Calendar,
  User,
  Layers,
  ArrowLeft,
  Share2,
} from 'lucide-react';
import toast from 'react-hot-toast';

export const VerifyBadgePage = () => {
  const { verificationId } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const fetchBadge = async () => {
      setLoading(true);
      try {
        const res = await badgesAPI.verifyBadge(verificationId);
        setData(res.data);
      } catch (err) {
        setError(err.response?.data?.detail || 'Badge record not found or invalid');
      } finally {
        setLoading(false);
      }
    };

    if (verificationId) {
      fetchBadge();
    }
  }, [verificationId]);

  const handleShare = () => {
    navigator.clipboard.writeText(window.location.href);
    toast.success('Verification link copied to clipboard!');
  };

  return (
    <div className="min-h-screen bg-[#F7FAF8] text-[#172B24] flex flex-col justify-between p-4 sm:p-8">
      {/* Top Header */}
      <div className="max-w-3xl w-full mx-auto flex items-center justify-between pb-6 border-b border-[#E5EBE7]">
        <Link
          to="/"
          className="flex items-center gap-2 text-xs text-[#64756B] hover:text-[#2F8052] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Hub</span>
        </Link>
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-[#2F8052] text-white font-bold flex items-center justify-center text-xs">
            AWS
          </div>
          <span className="text-xs font-semibold text-[#172B24] tracking-wide">
            SBGL-LGU Registry
          </span>
        </div>
      </div>

      {/* Main Certificate Content */}
      <div className="max-w-xl w-full mx-auto my-8">
        {loading ? (
          <div className="p-16 flex justify-center">
            <LoadingSpinner text="Querying verification registry..." />
          </div>
        ) : error ? (
          <div className="p-8 rounded-2xl bg-white border border-rose-200 text-center space-y-3 shadow-md">
            <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
              <XCircle className="w-6 h-6" />
            </div>
            <h2 className="text-base font-bold text-[#172B24]">Verification Failed</h2>
            <p className="text-xs text-[#64756B] max-w-sm mx-auto">{error}</p>
            <div className="pt-2">
              <Link
                to="/"
                className="inline-block text-xs font-semibold px-4 py-2 rounded-lg bg-[#E2F2E8] text-[#172B24] hover:bg-[#d5ebd9] border border-[#E5EBE7]"
              >
                Return to Home
              </Link>
            </div>
          </div>
        ) : (
          <div className="relative rounded-3xl bg-white border border-[#E5EBE7] p-6 sm:p-10 shadow-xl overflow-hidden">
            {/* Verification Status Banner */}
            <div className="flex items-center justify-between pb-6 border-b border-[#E5EBE7]">
              {data.is_valid ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#E2F2E8] text-[#2F8052] border border-[#2F8052]/30">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Verified & Authentic
                </div>
              ) : (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                  <XCircle className="w-3.5 h-3.5" />
                  Revoked Credential
                </div>
              )}

              <button
                onClick={handleShare}
                className="text-xs text-[#64756B] hover:text-[#172B24] flex items-center gap-1 bg-[#F7FAF8] hover:bg-[#E2F2E8] px-2.5 py-1 rounded-lg border border-[#E5EBE7] transition-colors"
                title="Share link"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Share</span>
              </button>
            </div>

            {/* Badge Artwork & Title */}
            <div className="text-center py-6">
              {data.artwork_url ? (
                <div className="w-28 h-28 rounded-2xl bg-[#F7FAF8] border border-[#E5EBE7] p-2 flex items-center justify-center mx-auto mb-4 shadow-sm overflow-hidden">
                  <img
                    src={data.artwork_url}
                    alt={data.badge_title}
                    className="w-full h-full object-contain"
                  />
                </div>
              ) : (
                <div className="w-20 h-20 rounded-2xl bg-[#E2F2E8] border-2 border-[#2F8052] text-[#2F8052] flex items-center justify-center mx-auto mb-4 shadow-sm">
                  <Award className="w-10 h-10" />
                </div>
              )}
              <span className="text-[10px] uppercase font-bold tracking-widest text-[#2F8052] px-2.5 py-1 rounded-md bg-[#E2F2E8] border border-[#E5EBE7]">
                {data.domain_name}
              </span>
              <h1 className="text-xl sm:text-2xl font-bold text-[#172B24] mt-3">
                {data.badge_title}
              </h1>
              <p className="text-xs text-[#64756B] mt-2 max-w-md mx-auto leading-relaxed">
                {data.badge_description}
              </p>
            </div>

            {/* Credential Details Grid */}
            <div className="space-y-3 bg-[#F7FAF8] p-4 sm:p-5 rounded-2xl border border-[#E5EBE7] text-xs">
              <div className="flex items-center justify-between py-1 border-b border-[#E5EBE7]">
                <span className="text-[#64756B] flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 opacity-60" />
                  Awarded To
                </span>
                <span className="font-semibold text-[#172B24]">{data.recipient_name}</span>
              </div>

              <div className="flex items-center justify-between py-1 border-b border-[#E5EBE7]">
                <span className="text-[#64756B] flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 opacity-60" />
                  Student ID
                </span>
                <span className="font-mono text-[#172B24]">{data.recipient_student_id}</span>
              </div>

              <div className="flex items-center justify-between py-1 border-b border-[#E5EBE7]">
                <span className="text-[#64756B] flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 opacity-60" />
                  Date Issued
                </span>
                <span className="text-[#172B24]">
                  {new Date(data.awarded_at).toLocaleDateString([], {
                    dateStyle: 'long',
                  })}
                </span>
              </div>

              <div className="flex items-center justify-between py-1">
                <span className="text-[#64756B] flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 opacity-60" />
                  Verification ID
                </span>
                <span className="font-mono font-bold text-[#2F8052]">
                  {data.verification_id}
                </span>
              </div>
            </div>

            {/* Revocation notice if any */}
            {!data.is_valid && (
              <div className="mt-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                <p className="font-semibold">Reason for revocation:</p>
                <p className="text-[#64756B] mt-0.5">{data.revocation_reason || 'Administrative audit'}</p>
              </div>
            )}

            {/* Canva Reward Link */}
            {data.is_valid && data.canva_url && (
              <div className="mt-6 pt-6 border-t border-[#E5EBE7] text-center">
                <a
                  href={data.canva_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-[#2F8052] text-white hover:bg-[#276B45] transition-colors shadow-sm"
                >
                  <span>Open Canva & Add Your Picture</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="text-center text-[11px] text-[#64756B] pt-6 border-t border-[#E5EBE7]">
        Official Community Registry • AWS Student Builder Group — Lahore Garrison University
      </div>
    </div>
  );
};

export default VerifyBadgePage;

