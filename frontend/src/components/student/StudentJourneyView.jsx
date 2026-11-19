import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { curriculumAPI } from '../../services/api';
import { LoadingSpinner } from '../common/StatCard';
import DashboardProgressGraphCard from './DashboardProgressGraphCard';
import { Calendar, Check, Clock, Lock, Star } from 'lucide-react';
import toast from 'react-hot-toast';

// Strips redundant leading prefixes like "Phase 1: " or "Phase 1 — " from admin-authored titles
const cleanPhaseTitle = (rawTitle) => {
  if (!rawTitle) return 'Foundations';
  const cleaned = rawTitle.replace(/^phase\s*\d*\s*[:—\-–]?\s*/i, '').trim();
  return cleaned || rawTitle;
};

// Computes dynamic phase summary metrics strictly from live backend curriculum payload
const getPhaseSummary = (phase) => {
  const weeks = Array.isArray(phase?.weeks) ? phase.weeks : [];
  const projects = Array.isArray(phase?.projects) ? phase.projects : [];

  const publishedSessionsCount = weeks.reduce(
    (sum, week) => sum + (Array.isArray(week.sessions) ? week.sessions.length : 0),
    0
  );

  const allTasks = weeks.flatMap((week) => (Array.isArray(week.tasks) ? week.tasks : []));
  const mandatoryTasks = allTasks.filter((task) => task.is_mandatory !== false);
  const approvedMandatoryTasks = mandatoryTasks.filter(
    (task) => task.my_submission?.is_approved === true || task.my_submission?.status === 'approved'
  );

  const mandatoryProjects = projects.filter((proj) => proj.is_mandatory !== false);
  const approvedMandatoryProjects = mandatoryProjects.filter(
    (proj) => proj.my_submission?.is_approved === true || proj.my_submission?.status === 'approved'
  );

  const mandatoryTotal = mandatoryTasks.length + mandatoryProjects.length;
  const mandatoryApproved = approvedMandatoryTasks.length + approvedMandatoryProjects.length;

  let periodValue = 'Not Scheduled';
  let periodCaption = 'No periods defined yet';

  if (weeks.length === 1) {
    periodValue = `Week ${weeks[0].week_number}`;
    periodCaption = 'Only defined period';
  } else if (weeks.length > 1) {
    const activeWeek =
      weeks.find((w) =>
        (w.tasks || []).some(
          (t) =>
            t.is_mandatory !== false &&
            !(t.my_submission?.is_approved === true || t.my_submission?.status === 'approved')
        )
      ) || weeks[weeks.length - 1];
    periodValue = `Week ${activeWeek.week_number}`;
    periodCaption = `${weeks.length} defined periods`;
  }

  let statusLabel = 'Locked';
  let statusTone = 'bg-[var(--status-neutral-bg)] text-[var(--status-neutral-text)]';
  if (phase?.is_completed) {
    statusLabel = 'Completed';
    statusTone = 'bg-[var(--status-success-bg)] text-[var(--status-success-text)]';
  } else if (phase?.is_unlocked) {
    statusLabel = 'In Progress';
    statusTone = 'bg-[var(--color-accent-light)] text-[var(--color-accent-text)]';
  }

  return {
    publishedSessionsCount,
    mandatoryApproved,
    mandatoryTotal,
    periodValue,
    periodCaption,
    statusLabel,
    statusTone,
  };
};

export const StudentJourneyView = ({ currentDomain, enrolledDomains = [], onSelectDomain }) => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [journeyData, setJourneyData] = useState(null);

  const activeDomainId =
    currentDomain?.id || enrolledDomains[0]?.id || enrolledDomains[0]?.domain_id || null;

  useEffect(() => {
    let mounted = true;
    const fetchJourney = async () => {
      if (!activeDomainId) {
        if (mounted) {
          setJourneyData(null);
          setLoading(false);
        }
        return;
      }
      try {
        setLoading(true);
        const res = await curriculumAPI.getStudentJourney({ domain_id: activeDomainId });
        if (mounted) setJourneyData(res.data);
      } catch (err) {
        if (mounted) {
          setJourneyData(null);
          toast.error(err?.response?.data?.detail || 'Failed to load your learning journey.');
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };

    fetchJourney();
    return () => {
      mounted = false;
    };
  }, [activeDomainId]);

  if (loading) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <LoadingSpinner text="Loading your learning journey..." />
      </div>
    );
  }

  const phases = Array.isArray(journeyData?.phases) ? journeyData.phases : [];
  const lastPhaseNumber =
    phases.length > 0 ? Math.max(...phases.map((p) => Number(p.phase_number) || 0)) : 1;
  const upcomingPhaseNumber = lastPhaseNumber + 1;

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      {/* Page Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-1">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--color-accent-text)]">
            Student Portal
          </p>
          <h1 className="text-2xl sm:text-[32px] font-extrabold tracking-tight text-[var(--text-primary)] leading-tight mt-1">
            My Learning Journey
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-2">
            Your learning completion is based on approved practical work—not attendance alone.
          </p>
        </div>

        {/* Compact domain switcher shown only when enrolled in multiple domains */}
        {enrolledDomains.length > 1 && (
          <div className="inline-flex items-center gap-1 p-1 rounded-xl border border-[var(--border-color)] bg-[var(--surface-card)] self-start sm:self-auto shrink-0">
            {enrolledDomains.map((domain) => {
              const domainId = domain.id || domain.domain_id;
              const isSelected = activeDomainId === domainId;
              return (
                <button
                  key={domainId}
                  type="button"
                  onClick={() => onSelectDomain && onSelectDomain(domain)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    isSelected
                      ? 'bg-[var(--color-accent)] text-[var(--color-accent-contrast)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {domain.name || domain.domain_name}
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* Published Phase Card(s) */}
      {phases.length > 0 ? (
        <div className="space-y-5">
          {phases.map((phase) => {
            const summary = getPhaseSummary(phase);
            const paddedNumber = String(phase.phase_number || 1).padStart(2, '0');
            const displayTitle = cleanPhaseTitle(phase.title);

            return (
              <section
                key={phase.id}
                className="rounded-[22px] border border-[var(--border-color)] bg-[var(--surface-card)] p-6 sm:p-8"
                style={{ boxShadow: 'var(--card-shadow)' }}
              >
                {/* Phase Header */}
                <div className="flex items-start sm:items-center gap-4">
                  <div
                    className={`w-14 h-14 rounded-2xl flex items-center justify-center shrink-0 text-lg font-extrabold tracking-tight ${
                      phase.is_unlocked || phase.is_completed
                        ? 'bg-[var(--color-accent)] text-[var(--color-accent-contrast)]'
                        : 'bg-[var(--surface-hover)] text-[var(--text-muted)] border border-[var(--border-color)]'
                    }`}
                  >
                    {paddedNumber}
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1.5">
                      <span
                        className={`inline-flex items-center px-3 py-0.5 rounded-full text-[11px] font-bold ${summary.statusTone}`}
                      >
                        {summary.statusLabel}
                      </span>
                      {phase.earned_star_award ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-200">
                          <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                          Earned: {phase.earned_star_award.stars}★
                        </span>
                      ) : phase.star_award_config?.enabled ? (
                        <span
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border-color)]"
                          title={phase.star_award_config.criteria || 'Admin-evaluated star recognition'}
                        >
                          <Star className="w-3 h-3 text-amber-500" />
                          Potential Award: up to {phase.star_award_config.scale || 5}★
                        </span>
                      ) : null}
                    </div>
                    <h2 className="text-xl sm:text-[22px] font-extrabold tracking-tight text-[var(--text-primary)] leading-snug">
                      Phase {phase.phase_number} — {displayTitle}
                    </h2>
                    {phase.description && (
                      <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-1 leading-relaxed">
                        {phase.description}
                      </p>
                    )}
                    {phase.earned_star_award && (
                      <div className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs text-slate-800 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-0.5 font-extrabold text-amber-700">
                            {Array.from({ length: phase.earned_star_award.stars }).map((_, i) => (
                              <Star key={i} className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                            ))}
                            <span className="ml-1">Phase Star Recognition ({phase.earned_star_award.stars}/5)</span>
                          </span>
                          {phase.earned_star_award.awarded_at && (
                            <span className="text-[11px] text-slate-500">
                              · {new Date(phase.earned_star_award.awarded_at).toLocaleDateString()}
                            </span>
                          )}
                        </div>
                        {phase.earned_star_award.reason && (
                          <p className="text-xs text-slate-700">{phase.earned_star_award.reason}</p>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Essential Progress Row (3 Equal Cards) */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-7">
                  {/* Card 1: Learning Sessions */}
                  <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 flex flex-col justify-between min-h-[132px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[var(--text-secondary)]">
                        Learning Sessions
                      </span>
                      <span className="w-8 h-8 rounded-lg bg-[var(--color-accent-light)] text-[var(--color-accent-text)] flex items-center justify-center shrink-0">
                        <Calendar className="w-4 h-4" />
                      </span>
                    </div>
                    <div>
                      <div className="text-[26px] font-extrabold tracking-tight text-[var(--text-primary)] leading-none mt-3">
                        {summary.publishedSessionsCount}
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)] mt-2">
                        {summary.publishedSessionsCount === 1
                          ? 'Published session'
                          : 'Published sessions'}
                      </p>
                    </div>
                  </div>

                  {/* Card 2: Mandatory Approved */}
                  <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 flex flex-col justify-between min-h-[132px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[var(--text-secondary)]">
                        Mandatory Approved
                      </span>
                      <span className="w-8 h-8 rounded-lg bg-[var(--color-accent-light)] text-[var(--color-accent-text)] flex items-center justify-center shrink-0">
                        <Check className="w-4 h-4" />
                      </span>
                    </div>
                    <div>
                      <div className="text-[26px] font-extrabold tracking-tight text-[var(--text-primary)] leading-none mt-3">
                        {summary.mandatoryApproved}/{summary.mandatoryTotal}
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)] mt-2">
                        Practical completion
                      </p>
                    </div>
                  </div>

                  {/* Card 3: Current Period */}
                  <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 flex flex-col justify-between min-h-[132px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[var(--text-secondary)]">
                        Current Period
                      </span>
                      <span className="w-8 h-8 rounded-lg bg-[var(--color-accent-light)] text-[var(--color-accent-text)] flex items-center justify-center shrink-0">
                        <Clock className="w-4 h-4" />
                      </span>
                    </div>
                    <div>
                      <div className="text-[26px] font-extrabold tracking-tight text-[var(--text-primary)] leading-none mt-3">
                        {summary.periodValue}
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)] mt-2">
                        {summary.periodCaption}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Week Star Recognition Strip (displays earned week stars & configured criteria separately from completion) */}
                {(phase.weeks || []).some((w) => w.earned_star_award || w.star_award_config?.enabled) && (
                  <div className="mt-5 pt-5 border-t border-[var(--border-subtle)] space-y-2.5">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-secondary)] block">
                      Weekly Star Recognition
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {(phase.weeks || [])
                        .filter((w) => w.earned_star_award || w.star_award_config?.enabled)
                        .map((w) => (
                          <div
                            key={w.id}
                            className={`rounded-xl border p-3.5 text-xs space-y-1 ${
                              w.earned_star_award
                                ? 'border-amber-200 bg-amber-50/70'
                                : 'border-[var(--border-subtle)] bg-[var(--surface-subtle)]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-extrabold text-[var(--text-primary)] truncate">
                                Week {w.week_number}: {w.title}
                              </span>
                              {w.earned_star_award ? (
                                <span className="inline-flex items-center gap-0.5 text-amber-700 font-extrabold shrink-0">
                                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                                  {w.earned_star_award.stars}★
                                </span>
                              ) : (
                                <span className="text-[10px] font-semibold text-[var(--text-muted)] shrink-0">
                                  Up to {w.star_award_config?.scale || 5}★
                                </span>
                              )}
                            </div>
                            {w.earned_star_award ? (
                              <>
                                {w.earned_star_award.reason && (
                                  <p className="text-[11px] text-slate-700">{w.earned_star_award.reason}</p>
                                )}
                                <p className="text-[10px] text-slate-500">
                                  Awarded {w.earned_star_award.awarded_at ? new Date(w.earned_star_award.awarded_at).toLocaleDateString() : ''}
                                </p>
                              </>
                            ) : (
                              w.star_award_config?.criteria && (
                                <p className="text-[11px] text-[var(--text-secondary)]">
                                  {w.star_award_config.criteria}
                                </p>
                              )
                            )}
                          </div>
                        ))}
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <section className="rounded-[22px] border border-[var(--border-color)] bg-[var(--surface-card)] p-8 text-center">
          <p className="text-sm font-bold text-[var(--text-primary)]">
            No learning phases published yet
          </p>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Your Domain Lead will publish your curriculum phases here once configured.
          </p>
        </section>
      )}

      {/* Visual Challenges & Weekly Progress Graph for Active Phase */}
      {phases.length > 0 && (() => {
        const activePhase = phases.find((p) => p.is_unlocked && !p.is_completed) || phases[0];
        const weeks = Array.isArray(activePhase?.weeks) ? activePhase.weeks : [];
        const phaseChallenges = weeks.flatMap((w) =>
          (Array.isArray(w.tasks) ? w.tasks : []).map((t) => ({
            ...t,
            week_number: w.week_number,
          }))
        );
        const phaseSessions = weeks.flatMap((w) =>
          (Array.isArray(w.sessions) ? w.sessions : []).map((s) => ({
            ...s,
            week_number: w.week_number,
          }))
        );

        const mandatory = phaseChallenges.filter((t) => t.is_mandatory !== false);
        const approvedCount = mandatory.filter(
          (t) => t.my_submission?.is_approved === true || t.my_submission?.status === 'approved'
        ).length;
        const changesCount = mandatory.filter((t) =>
          ['changes_requested', 'revision_required', 'rejected'].includes(t.my_submission?.status)
        ).length;
        const reviewCount = mandatory.filter(
          (t) =>
            Boolean(t.my_submission) &&
            !(t.my_submission?.is_approved === true || t.my_submission?.status === 'approved') &&
            !['changes_requested', 'revision_required', 'rejected'].includes(t.my_submission?.status)
        ).length;
        const pendingCount = Math.max(0, mandatory.length - approvedCount - reviewCount - changesCount);

        return (
          <DashboardProgressGraphCard
            phaseNumber={activePhase.phase_number || 1}
            phaseTitle={cleanPhaseTitle(activePhase.title)}
            metrics={{
              assigned: mandatory.length,
              approved: approvedCount,
              review: reviewCount,
              changes: changesCount,
              pending: pendingCount,
            }}
            challenges={phaseChallenges}
            learningSessions={phaseSessions}
            actionLabel="Open Challenges & Tasks"
            onAction={() => navigate('/tasks')}
          />
        );
      })()}

      {/* Coming Next — Under Planning Card */}
      <section className="rounded-[22px] border border-dashed border-[var(--border-color)] bg-[var(--surface-subtle)] px-6 py-6 sm:px-8 sm:py-7 flex items-center gap-4">
        <div className="w-11 h-11 rounded-xl bg-[var(--surface-hover)] border border-[var(--border-subtle)] text-[var(--text-muted)] flex items-center justify-center shrink-0">
          <Lock className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--text-muted)]">
            Coming Next — Under Planning
          </p>
          <h3 className="text-lg font-extrabold tracking-tight text-[var(--text-primary)] mt-0.5">
            Phase {upcomingPhaseNumber}
          </h3>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-0.5">
            Your next learning stage will be designed after the evaluation of Phase {lastPhaseNumber}.
          </p>
        </div>
      </section>
    </div>
  );
};

export default StudentJourneyView;
