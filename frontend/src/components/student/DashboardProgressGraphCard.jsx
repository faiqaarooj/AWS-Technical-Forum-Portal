import React from 'react';
import { ArrowRight, Lock } from 'lucide-react';

const getBuilderLevelState = ({ phaseNumber, assigned, approved, review, changes }) => {
  if (assigned === 0) {
    return {
      activeStep: 1,
      eyebrow: 'LEVEL 1 · READY',
      headline: 'Your workspace is set. Practical challenges will appear here soon.',
      subtext: 'Stay sharp — once your Domain Lead publishes challenges, your progression starts here.',
      ctaLabel: 'View Challenges',
    };
  }

  const pct = Math.round((approved / assigned) * 100);
  const remaining = Math.max(0, assigned - approved);

  if (approved === assigned) {
    return {
      activeStep: 4,
      eyebrow: `LEVEL 4 · PHASE ${phaseNumber} MASTERED`,
      headline: `You showed up, shipped real work, and mastered Phase ${phaseNumber}.`,
      subtext: `All ${assigned} mandatory challenges approved — you're ready for the next stage.`,
      ctaLabel: 'View Challenges',
    };
  }

  if (pct >= 50) {
    return {
      activeStep: 3,
      eyebrow: 'LEVEL 3 · FINAL PUSH',
      headline: `More than halfway there. Finish strong and lock in Phase ${phaseNumber + 1}.`,
      subtext: `${remaining} mandatory ${remaining === 1 ? 'challenge' : 'challenges'} left to reach Level 4.`,
      ctaLabel: 'Finish Next Challenge',
    };
  }

  if (approved > 0) {
    return {
      activeStep: 2,
      eyebrow: 'LEVEL 2 · BUILDING MOMENTUM',
      headline: "You're off the ground — keep stacking real shipped work.",
      subtext: 'Reach 50% approved mandatory challenges to unlock Level 3 · Final Push.',
      ctaLabel: 'Continue Building',
    };
  }

  if (changes > 0) {
    return {
      activeStep: 1,
      eyebrow: 'LEVEL 1 · REFINE & RISE',
      headline: 'Feedback is fuel. Polish your revision and ship again.',
      subtext: 'Address your Domain Lead’s notes to earn your first approval and unlock Level 2.',
      ctaLabel: 'Review Feedback',
    };
  }

  if (review > 0) {
    return {
      activeStep: 1,
      eyebrow: 'LEVEL 1 · IN MOTION',
      headline: 'First move made. Keep building while your work is reviewed.',
      subtext: 'Your submission is with your Domain Lead — get a head start on the next challenge.',
      ctaLabel: 'Start Next Challenge',
    };
  }

  return {
    activeStep: 1,
    eyebrow: 'LEVEL 1 · STARTING LINE',
    headline: 'You only get your 20s once. Ship your first challenge today.',
    subtext: 'Complete 1 mandatory challenge to unlock Level 2 · Building Momentum.',
    ctaLabel: 'Start Next Challenge',
  };
};

export const DashboardProgressGraphCard = ({
  phaseNumber = 1,
  phaseTitle = 'Foundations',
  metrics,
  challenges = [],
  learningSessions = [],
  actionLabel = 'Open Challenges & Tasks',
  onAction,
}) => {
  const assigned = metrics?.assigned || 0;
  const approved = metrics?.approved || 0;
  const review = metrics?.review || 0;
  const changes = metrics?.changes || 0;
  const pending = metrics?.pending || 0;

  const levelState = getBuilderLevelState({ phaseNumber, assigned, approved, review, changes });

  // Build SVG donut chart segments strictly from live challenge status counts
  const radius = 58;
  const strokeWidth = 18;
  const circumference = 2 * Math.PI * radius;

  const segments = [
    { key: 'approved', label: 'Approved', count: approved, color: '#2F8052' },
    { key: 'review', label: 'Under Review', count: review, color: '#8CC9A8' },
    { key: 'changes', label: 'Needs Attention', count: changes, color: '#E59A00' },
    { key: 'pending', label: 'Pending', count: pending, color: '#E5EBE7' },
  ];

  const totalForChart = Math.max(assigned, approved + review + changes + pending);
  const nonZeroSegments = segments.filter((s) => s.count > 0);
  const gapSize = nonZeroSegments.length > 1 ? 3 : 0;

  let cumulativeOffset = 0;
  const renderedArcs = nonZeroSegments.map((seg) => {
    const fraction = totalForChart > 0 ? seg.count / totalForChart : 0;
    const rawLength = fraction * circumference;
    const visibleLength = Math.max(0, rawLength - gapSize);
    const dashOffset = -cumulativeOffset;
    cumulativeOffset += rawLength;
    return {
      ...seg,
      visibleLength,
      dashOffset,
    };
  });

  // Build dynamic weekly columns (minimum 3 weeks so Week 2 & 3 appear cleanly as Planned until configured)
  const mandatoryChallenges = challenges.filter((c) => c.is_mandatory !== false);
  const maxChallengeWeek = mandatoryChallenges.reduce(
    (max, c) => Math.max(max, Number(c.week_number) || 1),
    1
  );
  const totalWeeks = Math.max(3, maxChallengeWeek);

  const weekColumns = Array.from({ length: totalWeeks }, (_, idx) => {
    const weekNum = idx + 1;
    const weekTasks = mandatoryChallenges.filter((c) => (Number(c.week_number) || 1) === weekNum);
    const weekApproved = weekTasks.filter(
      (c) =>
        c.my_submission?.is_approved === true ||
        c.my_submission?.status === 'approved' ||
        c.submission?.review?.decision === 'approved' ||
        (c.status || '').toLowerCase() === 'approved'
    ).length;
    const weekSessions = learningSessions.filter(
      (s) => (Number(s.week_number) || 1) === weekNum
    );
    const isDefined = weekNum === 1 || weekTasks.length > 0 || weekSessions.length > 0;
    const percent = weekTasks.length > 0 ? Math.round((weekApproved / weekTasks.length) * 100) : 0;

    return {
      weekNum,
      isDefined,
      totalTasks: weekTasks.length,
      approvedTasks: weekApproved,
      sessionsCount: weekSessions.length,
      percent,
    };
  });

  return (
    <div className="space-y-5">
      {/* Option A Refined: Dark Forest Spotlight Card (Clean Plain Eyebrow — No Pill Box or Sparkle) */}
      <section
        className="relative overflow-hidden rounded-[22px] bg-[#12241D] text-white px-6 py-7 sm:px-9 sm:py-8"
        style={{
          backgroundImage:
            'radial-gradient(circle at 86% 18%, rgba(47, 168, 102, 0.28) 0%, rgba(18, 36, 29, 0) 48%)',
          boxShadow: '0 10px 30px rgba(18, 36, 29, 0.14)',
        }}
      >
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          {/* Left Copy — Pure White Bold Typography (Protected from legacy light-mode overrides) */}
          <div className="max-w-xl space-y-2.5">
            <p
              className="text-[11px] font-semibold uppercase tracking-[0.16em]"
              style={{ color: 'rgba(255, 255, 255, 0.78)' }}
            >
              {levelState.eyebrow}
            </p>
            <h2
              className="text-2xl sm:text-[28px] font-extrabold tracking-tight leading-[1.2]"
              style={{ color: '#FFFFFF' }}
            >
              {levelState.headline}
            </h2>
            <p
              className="text-xs sm:text-sm font-medium leading-relaxed"
              style={{ color: 'rgba(255, 255, 255, 0.85)' }}
            >
              {levelState.subtext}
            </p>
          </div>

          {/* Right Level Meter + Crisp White CTA */}
          <div className="flex flex-col items-start lg:items-center gap-3.5 shrink-0">
            <div className="flex flex-col items-start lg:items-center gap-1.5">
              <div className="inline-flex items-center gap-1 p-1 rounded-full bg-white/10 border border-white/10">
                {[1, 2, 3, 4].map((step) => {
                  const isCurrent = step === levelState.activeStep;
                  const isCompleted = step < levelState.activeStep;
                  return (
                    <span
                      key={step}
                      className={`px-3.5 py-1 rounded-full text-xs font-bold transition-all ${
                        isCurrent
                          ? 'bg-[#6EE7A8]'
                          : isCompleted
                          ? 'bg-[#2F8052]'
                          : ''
                      }`}
                      style={{
                        color: isCurrent
                          ? '#12241D'
                          : isCompleted
                          ? '#FFFFFF'
                          : 'rgba(255, 255, 255, 0.58)',
                      }}
                    >
                      L{step}
                    </span>
                  );
                })}
              </div>
              <span
                className="text-[11px] font-semibold"
                style={{ color: 'rgba(255, 255, 255, 0.78)' }}
              >
                {approved} of {assigned} approved
              </span>
            </div>

            {onAction && (
              <button
                type="button"
                onClick={onAction}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-white hover:bg-[#E2F2E8] text-[#12241D] text-xs sm:text-sm font-bold shadow-xs transition-colors cursor-pointer"
              >
                <span>{levelState.ctaLabel}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Clean Challenges & Weekly Progress Graph Card */}
      <section
        className="rounded-[22px] border border-[var(--border-color)] bg-[var(--surface-card)] p-6 sm:p-8"
        style={{ boxShadow: 'var(--card-shadow)' }}
      >
        {/* Header Row */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="block text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--color-accent-text)]">
              Phase {phaseNumber} · Practical Progress
            </span>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--text-primary)] mt-1">
              {phaseTitle} — Challenges & Weekly Progress
            </h2>
          </div>

          {onAction && (
            <button
              type="button"
              onClick={onAction}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--color-accent-text)] hover:text-[var(--color-accent-hover)] transition-colors cursor-pointer"
            >
              <span>{actionLabel}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Two-Column Body */}
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.35fr] gap-6 lg:gap-0 mt-6 items-center">
          {/* LEFT: Challenge Status Donut */}
          <div className="lg:pr-7 flex flex-col items-center">
            <h3 className="text-xs font-semibold text-[var(--text-secondary)] self-start mb-4">
              Challenge Status
            </h3>

            <div className="relative w-40 h-40 flex items-center justify-center">
              <svg viewBox="0 0 150 150" className="w-full h-full -rotate-90">
                <circle
                  cx="75"
                  cy="75"
                  r={radius}
                  fill="none"
                  stroke="#EDF1EE"
                  strokeWidth={strokeWidth}
                />
                {renderedArcs.map((arc) => (
                  <circle
                    key={arc.key}
                    cx="75"
                    cy="75"
                    r={radius}
                    fill="none"
                    stroke={arc.color}
                    strokeWidth={strokeWidth}
                    strokeDasharray={`${arc.visibleLength} ${circumference}`}
                    strokeDashoffset={arc.dashOffset}
                    className="transition-all duration-500"
                  />
                ))}
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                <span className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)] leading-none">
                  {approved} / {assigned}
                </span>
                <span className="text-[11px] font-medium text-[var(--text-secondary)] mt-1">
                  Approved
                </span>
              </div>
            </div>

            {/* Compact 2x2 Legend */}
            <div className="grid grid-cols-2 gap-x-5 gap-y-2 mt-5 w-full max-w-[270px]">
              {segments.map((seg) => (
                <div key={seg.key} className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: seg.color }}
                  />
                  <span className="truncate font-medium">
                    {seg.label} ({seg.count})
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* RIGHT: Phase Weekly Progress Bar Graph */}
          <div className="lg:pl-7 lg:border-l border-[var(--border-subtle)] flex flex-col justify-between h-full">
            <h3 className="text-xs font-semibold text-[var(--text-secondary)] mb-4">
              Phase {phaseNumber} Weekly Progress ({totalWeeks} Weeks)
            </h3>

            <div className="grid grid-cols-3 gap-3 sm:gap-5 items-end justify-items-center">
              {weekColumns.map((week) => (
                <div key={week.weekNum} className="flex flex-col items-center text-center w-full max-w-[120px]">
                  <span
                    className={`px-3 py-1 rounded-full text-[11px] font-bold mb-3 ${
                      week.isDefined
                        ? 'bg-[var(--color-accent)] text-[var(--color-accent-contrast)]'
                        : 'bg-[var(--surface-subtle)] border border-[var(--border-color)] text-[var(--text-secondary)]'
                    }`}
                  >
                    Week {week.weekNum}
                  </span>

                  {week.isDefined ? (
                    <div className="relative w-12 sm:w-14 h-36 rounded-full bg-[#E9EFEC] overflow-hidden flex flex-col justify-end border border-[var(--border-subtle)]">
                      <div
                        className="w-full rounded-full bg-[var(--color-accent)] transition-all duration-500"
                        style={{
                          height: `${week.percent > 0 ? Math.max(18, week.percent) : 0}%`,
                        }}
                      />
                      <span
                        className={`absolute inset-x-0 text-[11px] font-extrabold text-center ${
                          week.percent >= 55
                            ? 'bottom-3 text-white'
                            : 'top-1/2 -translate-y-1/2 text-[var(--text-primary)]'
                        }`}
                      >
                        {week.percent}%
                      </span>
                    </div>
                  ) : (
                    <div className="w-12 sm:w-14 h-36 rounded-full border border-dashed border-[var(--border-accent)] bg-[var(--surface-subtle)] flex items-center justify-center text-[var(--text-muted)]">
                      <Lock className="w-4 h-4" />
                    </div>
                  )}

                  {week.isDefined ? (
                    <div className="mt-3">
                      <p className="text-xs font-extrabold text-[var(--text-primary)]">
                        {week.approvedTasks}/{week.totalTasks} Approved
                      </p>
                      <p className="text-[10px] text-[var(--text-muted)] mt-0.5">
                        Active · {week.sessionsCount} {week.sessionsCount === 1 ? 'session' : 'sessions'}
                      </p>
                    </div>
                  ) : (
                    <div className="mt-3">
                      <p className="text-xs font-extrabold text-[var(--text-primary)]">Upcoming</p>
                      <p className="text-[10px] text-[var(--text-muted)] mt-0.5">Planned</p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

export default DashboardProgressGraphCard;
