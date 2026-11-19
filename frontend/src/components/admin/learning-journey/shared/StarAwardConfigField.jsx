import React from 'react';
import { Star } from 'lucide-react';

/**
 * StarAwardConfigField - Reusable Star Award configuration sub-form
 * Used in PhaseModal and WeekModal to configure potential recognition (1–5★)
 * Admin-evaluated manually; never awarded automatically.
 */
export const StarAwardConfigField = ({
  targetType = 'Phase',
  enabled = false,
  scale = 5,
  criteria = '',
  onChangeEnabled,
  onChangeScale,
  onChangeCriteria,
  helperText,
}) => {
  return (
    <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <label className="inline-flex items-center gap-2 text-xs font-bold text-[#172B24] cursor-pointer">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => onChangeEnabled(e.target.checked)}
            className="rounded text-amber-600 focus:ring-amber-500"
          />
          <Star className="w-3.5 h-3.5 text-amber-500" />
          <span>Enable Potential {targetType} Star Award (1–5★)</span>
        </label>
        <span className="text-[10px] font-semibold text-amber-800">Admin-awarded only</span>
      </div>

      {enabled && (
        <div className="space-y-2.5 pt-1">
          <div>
            <label className="text-[11px] font-bold text-[#172B24] block mb-1">
              Maximum Star Scale (1–5)
            </label>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => onChangeScale(n)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
                    Number(scale) === n
                      ? 'bg-amber-500 text-white border-amber-500'
                      : 'bg-white text-[#52635A] border-[#E5EBE7] hover:border-amber-300'
                  }`}
                >
                  {n}★
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-[11px] font-bold text-[#172B24] block mb-1">
              Star Award Criteria / Achievement Description
            </label>
            <textarea
              rows={2}
              placeholder={`Describe criteria for earning stars in this ${targetType.toLowerCase()} (evaluated manually by admin)...`}
              value={criteria}
              onChange={(e) => onChangeCriteria(e.target.value)}
              className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-white focus:border-[#2F8052] outline-hidden"
            />
          </div>

          <p className="text-[11px] text-[#64756B]">
            {helperText || `Configured as a potential award. Completing this ${targetType.toLowerCase()} never auto-awards stars.`}
          </p>
        </div>
      )}
    </div>
  );
};

export default StarAwardConfigField;

