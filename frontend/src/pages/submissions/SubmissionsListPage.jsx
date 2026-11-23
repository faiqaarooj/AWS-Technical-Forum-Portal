import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useDomain } from '../../context/DomainContext';
import { submissionsAPI, tasksAPI } from '../../services/api';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import Input, { Textarea, Select } from '../../components/common/Input';
import { Card, CardHeader } from '../../components/common/Card';
import { StatusBadge } from '../../components/common/Badge';
import { Modal, LoadingSpinner, EmptyState } from '../../components/common/StatCard';
import UserAvatar from '../../components/common/UserAvatar';
import {
  FileText,
  Send,
  Upload,
  Link as LinkIcon,
  CheckCircle2,
  AlertCircle,
  Clock,
  Download,
  MessageSquare,
  Sparkles,
  Star,
  Globe,
  Cloud,
  Terminal,
  Layers,
} from 'lucide-react';
import toast from 'react-hot-toast';

export const SubmissionsListPage = () => {
  const [searchParams] = useSearchParams();
  const preselectedTaskId = searchParams.get('taskId');
  const { isAdmin, user } = useAuth();
  const { currentDomain, domains, allDomains, selectDomain } = useDomain();

  const [submissions, setSubmissions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tasks, setTasks] = useState([]);

  // Submit Modal
  const [isSubmitOpen, setIsSubmitOpen] = useState(Boolean(preselectedTaskId));
  const [submitLoading, setSubmitLoading] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState(preselectedTaskId || '');
  const [textContent, setTextContent] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [note, setNote] = useState('');
  const [files, setFiles] = useState([]);

  // Review Modal
  const [reviewModalSub, setReviewModalSub] = useState(null);
  const [reviewDecision, setReviewDecision] = useState('approved');
  const [reviewFeedback, setReviewFeedback] = useState('');
  const [starRating, setStarRating] = useState(5);
  const [isOutstanding, setIsOutstanding] = useState(false);
  const [criteriaScores, setCriteriaScores] = useState({
    technical_correctness: 5,
    code_quality: 5,
    documentation: 5,
  });
  const [reviewLoading, setReviewLoading] = useState(false);

  const fetchSubmissions = async () => {
    setLoading(true);
    try {
      const res = await submissionsAPI.list({
        domain_id: currentDomain?.id || undefined,
      });
      setSubmissions(res.data.items || []);
    } catch {
      toast.error('Failed to load submissions');
    } finally {
      setLoading(false);
    }
  };

  const fetchTasks = async () => {
    try {
      const res = await tasksAPI.list({
        page_size: 100,
        domain_id: currentDomain?.id || undefined,
      });
      setTasks(res.data.items || []);
    } catch {
      console.error('Failed to load tasks');
    }
  };

  useEffect(() => {
    fetchSubmissions();
    fetchTasks();
  }, [currentDomain]);

  const handleSubmitWork = async (e) => {
    e.preventDefault();
    if (!selectedTaskId) {
      toast.error('Please select a task to submit work for');
      return;
    }

    setSubmitLoading(true);
    const formData = new FormData();
    formData.append('task_id', selectedTaskId);
    if (textContent) formData.append('text_content', textContent);
    if (linkUrl) formData.append('link', linkUrl);
    if (note) formData.append('note', note);

    for (let i = 0; i < files.length; i++) {
      formData.append('files', files[i]);
    }

    try {
      await submissionsAPI.submitWork(formData);
      toast.success('Milestone submitted successfully!');
      setIsSubmitOpen(false);
      setTextContent('');
      setLinkUrl('');
      setNote('');
      setFiles([]);
      fetchSubmissions();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to submit work');
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleReviewSubmit = async (e) => {
    e.preventDefault();
    if (!reviewModalSub) return;
    setReviewLoading(true);
    try {
      await submissionsAPI.review(reviewModalSub.id, {
        decision: reviewDecision,
        feedback: reviewFeedback,
        star_rating: reviewDecision === 'approved' ? starRating : undefined,
        is_outstanding: reviewDecision === 'approved' ? isOutstanding : false,
        criteria_scores: reviewDecision === 'approved' ? criteriaScores : undefined,
      });
      toast.success(`Submission marked as ${reviewDecision}`);
      setReviewModalSub(null);
      setReviewFeedback('');
      fetchSubmissions();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save review');
    } finally {
      setReviewLoading(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col">
      <TopBar
        title={isAdmin ? 'Submissions & Review Desk' : 'My Submissions'}
        subtitle={
          isAdmin
            ? 'Evaluate student deliverables, provide technical feedback, and approve milestones'
            : 'Track the status and review feedback on your submitted deliverables'
        }
      />

      <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl">
        {/* Domain Workspace Selector Bar */}
        <div className="p-3 rounded-2xl border border-[#E5EBE7] bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] uppercase font-bold tracking-wider text-[#64756B] px-2">
              Workspace:
            </span>

            {isAdmin && (
              <button
                onClick={() => selectDomain(null)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  currentDomain === null
                    ? 'bg-[#2F8052] text-white shadow-xs font-bold'
                    : 'text-[#172B24] hover:bg-[#E2F2E8] hover:text-[#172B24]'
                }`}
              >
                <Layers className={`w-3.5 h-3.5 ${currentDomain === null ? 'text-white' : 'text-indigo-600'}`} />
                <span>All Workspaces</span>
              </button>
            )}

            {(isAdmin ? (allDomains.length > 0 ? allDomains : domains) : domains).map((d) => {
              const isSelected = currentDomain && currentDomain.id === d.id;
              return (
                <button
                  key={d.id}
                  onClick={() => selectDomain(d)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    isSelected
                      ? 'bg-[#2F8052] text-white shadow-xs font-bold'
                      : 'text-[#172B24] hover:bg-[#E2F2E8] hover:text-[#172B24]'
                  }`}
                >
                  {d.code === 'web' && <Globe className={`w-3.5 h-3.5 ${isSelected ? 'text-white' : 'text-blue-600'}`} />}
                  {d.code === 'cloud' && <Cloud className={`w-3.5 h-3.5 ${isSelected ? 'text-white' : 'text-amber-600'}`} />}
                  {d.code === 'devops' && <Terminal className={`w-3.5 h-3.5 ${isSelected ? 'text-white' : 'text-emerald-600'}`} />}
                  <span>{d.name}</span>
                </button>
              );
            })}
          </div>

          <div className="text-xs text-[#64756B] px-2 flex items-center gap-2">
            <span>Filtering submissions to:</span>
            <span className="font-semibold text-[#172B24]">
              {currentDomain ? currentDomain.name : 'All Technical Domains'}
            </span>
          </div>
        </div>

        {/* Action Row Between Workspace Bar and Submission Cards */}
        {!isAdmin && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1">
            <div>
              <h2 className="text-sm font-extrabold text-[#172B24]">
                Submitted Deliverables
                {!loading && (
                  <span className="ml-2 px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#E2F2E8] text-[#2F8052]">
                    {submissions.length}
                  </span>
                )}
              </h2>
              <p className="text-xs text-[#64756B] mt-0.5">
                Upload new work or review Domain Lead feedback on previous versions.
              </p>
            </div>
            <Button
              variant="primary"
              size="md"
              icon={Send}
              onClick={() => setIsSubmitOpen(true)}
            >
              New Submission
            </Button>
          </div>
        )}

        {loading ? (
          <LoadingSpinner text="Fetching submissions..." />
        ) : submissions.length === 0 ? (
          <EmptyState
            title="No submissions found"
            message={
              isAdmin
                ? 'No student milestone submissions have been uploaded yet.'
                : 'You have not submitted any deliverables yet.'
            }
            icon={FileText}
            action={
              !isAdmin ? (
                <Button variant="primary" size="sm" onClick={() => setIsSubmitOpen(true)}>
                  Submit First Milestone
                </Button>
              ) : null
            }
          />
        ) : (
          <div className="space-y-4">
            {submissions.map((sub) => (
              <Card key={sub.id} className="hover:border-[#2F8052]/40">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-2 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-bold text-[#172B24]">
                        {sub.task_title || 'Untitled Task'}
                      </span>
                      <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-[#E2F2E8] text-[#2F8052] border border-[#2F8052]/30">
                        v{sub.version}
                      </span>
                      {sub.latest_review ? (
                        <StatusBadge status={sub.latest_review.decision} />
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[11px] bg-amber-50 text-amber-800 border border-amber-200">
                          Awaiting Review
                        </span>
                      )}
                    </div>

                    <div className="text-xs text-[#64756B] flex items-center gap-2">
                      <UserAvatar
                        avatarUrl={sub.submitter_avatar_url}
                        name={sub.submitter_name || 'Student'}
                        size="xs"
                        shape="circle"
                        tone="accent"
                      />
                      <span>Submitted by {sub.submitter_name}</span>
                      <span>•</span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {new Date(sub.submitted_at).toLocaleString()}
                      </span>
                    </div>

                    {/* Content preview */}
                    {sub.text_content && (
                      <p className="text-xs text-[#172B24] bg-[#F7FAF8] p-3 rounded-xl border border-[#E5EBE7] max-w-3xl whitespace-pre-line">
                        {sub.text_content}
                      </p>
                    )}

                    {/* Link */}
                    {sub.link && (
                      <div className="flex items-center gap-2 text-xs">
                        <LinkIcon className="w-3.5 h-3.5 text-[#2F8052]" />
                        <a
                          href={sub.link}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[#2F8052] font-semibold hover:underline break-all"
                        >
                          {sub.link}
                        </a>
                      </div>
                    )}

                    {/* Files */}
                    {sub.files?.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {sub.files.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => submissionsAPI.downloadSubmissionFile(f.id, f.original_name)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F7FAF8] hover:bg-[#E2F2E8] border border-[#E5EBE7] text-xs text-[#172B24] transition-colors cursor-pointer"
                            title="Download submission file"
                          >
                            <Download className="w-3.5 h-3.5 text-[#2F8052]" />
                            <span>{f.original_name}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Review Feedback Display */}
                    {sub.latest_review && (
                      <div
                        className={`mt-3 p-3.5 rounded-xl border text-xs space-y-2 ${
                          sub.latest_review.decision === 'rejected'
                            ? 'bg-rose-50 border-rose-200 text-rose-900'
                            : sub.latest_review.decision === 'revision_required'
                              ? 'bg-amber-50/70 border-amber-200 text-amber-900'
                              : sub.latest_review.decision === 'approved'
                                ? 'bg-[#E2F2E8]/50 border-[#C6E2D1] text-[#172B24]'
                                : 'bg-[#F7FAF8] border-[#E5EBE7] text-[#172B24]'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div
                            className={`font-semibold flex items-center gap-1.5 ${
                              sub.latest_review.decision === 'rejected'
                                ? 'text-rose-800'
                                : 'text-[#172B24]'
                            }`}
                          >
                            <MessageSquare
                              className={`w-3.5 h-3.5 ${
                                sub.latest_review.decision === 'rejected'
                                  ? 'text-rose-600'
                                  : 'text-[#2F8052]'
                              }`}
                            />
                            Lead Reviewer Evaluation:
                          </div>
                          {sub.latest_review.star_rating && (
                            <div className="flex items-center gap-1">
                              {[1, 2, 3, 4, 5].map((s) => (
                                <Star
                                  key={s}
                                  className={`w-3.5 h-3.5 ${
                                    s <= sub.latest_review.star_rating
                                      ? 'text-amber-500 fill-amber-500'
                                      : 'text-[#E5EBE7]'
                                  }`}
                                />
                              ))}
                            </div>
                          )}
                        </div>

                        {sub.latest_review.is_outstanding && (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                            <Sparkles className="w-3 h-3" />
                            Five-Star Outstanding Work
                          </div>
                        )}

                        <p className="text-[#64756B] leading-relaxed">
                          {sub.latest_review.feedback || 'No written feedback provided.'}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Admin action button */}
                  {isAdmin && (
                    <div className="shrink-0 flex items-center gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        icon={Sparkles}
                        onClick={() => {
                          setReviewModalSub(sub);
                          setReviewFeedback(sub.latest_review?.feedback || '');
                          setReviewDecision(sub.latest_review?.decision || 'approved');
                          setStarRating(sub.latest_review?.star_rating || 5);
                          setIsOutstanding(Boolean(sub.latest_review?.is_outstanding));
                          setCriteriaScores(
                            sub.latest_review?.criteria_scores || {
                              technical_correctness: 5,
                              code_quality: 5,
                              documentation: 5,
                            }
                          );
                        }}
                      >
                        Evaluate & Review
                      </Button>
                    </div>
                  )}

                  {/* Student Undo Submission */}
                  {!isAdmin && sub.latest_review?.decision !== 'approved' && (
                    <div className="shrink-0 flex items-center gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={async () => {
                          if (!window.confirm('Are you sure you want to withdraw this submission to edit your work?')) return;
                          try {
                            await submissionsAPI.withdraw(sub.id);
                            toast.success('Submission withdrawn. You can now edit and resubmit.');
                            fetchSubmissions();
                          } catch (err) {
                            toast.error(err.response?.data?.detail || 'Failed to withdraw submission');
                          }
                        }}
                      >
                        Undo Submission
                      </Button>
                    </div>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Submit Work Modal */}
      <Modal
        isOpen={isSubmitOpen}
        onClose={() => setIsSubmitOpen(false)}
        title="Submit Project Deliverable"
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSubmitWork} className="space-y-4">
          <Select
            label="Select Assigned Task *"
            value={selectedTaskId}
            onChange={(e) => setSelectedTaskId(e.target.value)}
            options={[
              { label: 'Choose task to submit for...', value: '' },
              ...tasks.map((t) => ({ label: `${t.title} (${t.status})`, value: String(t.id) })),
            ]}
            required
          />

          <Input
            label="Project / GitHub / Live Demo URL"
            type="url"
            placeholder="https://github.com/your-username/cloud-project"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
          />

          <Textarea
            label="Written Summary / Technical Report"
            placeholder="Detail your architecture, implementation decisions, testing steps..."
            rows={4}
            value={textContent}
            onChange={(e) => setTextContent(e.target.value)}
          />

          <Textarea
            label="Note to Reviewer (Optional)"
            placeholder="Any specific questions or areas where you need guidance..."
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />

          <div>
            <label className="block text-xs font-medium text-[#b5b5b5] mb-1.5">
              Upload Files (Architecture diagram, template, pdf)
            </label>
            <input
              type="file"
              multiple
              onChange={(e) => setFiles(Array.from(e.target.files))}
              className="block w-full text-xs text-[#888888] file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[#252525] file:text-[#ededed] hover:file:bg-[#303030]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-4">
            <Button variant="ghost" onClick={() => setIsSubmitOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={submitLoading}>
              Submit Work
            </Button>
          </div>
        </form>
      </Modal>

      {/* Review Modal */}
      <Modal
        isOpen={Boolean(reviewModalSub)}
        onClose={() => setReviewModalSub(null)}
        title={`Review Deliverable — ${reviewModalSub?.task_title}`}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleReviewSubmit} className="space-y-4">
          <Select
            label="Evaluation Decision *"
            value={reviewDecision}
            onChange={(e) => setReviewDecision(e.target.value)}
            options={[
              { label: 'Approve Submission', value: 'approved' },
              { label: 'Request Revisions', value: 'revision_required' },
              { label: 'Reject / Needs Redo', value: 'rejected' },
            ]}
          />

          {reviewDecision === 'approved' && (
            <div className="space-y-4 p-4 rounded-xl bg-black/30 border border-[#2d2d2d]">
              {/* Star Rating */}
              <div>
                <label className="block text-xs font-semibold text-[#b5b5b5] mb-1.5">
                  Overall Rating (1–5 Stars)
                </label>
                <div className="flex items-center gap-2">
                  {[1, 2, 3, 4, 5].map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setStarRating(num)}
                      className="p-1 text-lg transition-transform hover:scale-125 focus:outline-none"
                    >
                      <Star
                        className={`w-6 h-6 ${
                          num <= starRating
                            ? 'text-amber-500 fill-amber-500'
                            : 'text-[#E5EBE7]'
                        }`}
                      />
                    </button>
                  ))}
                  <span className="text-xs font-bold text-amber-600 ml-2 font-mono">
                    {starRating} / 5 Stars
                  </span>
                </div>
              </div>

              {/* Outstanding Toggle */}
              <label className="flex items-start gap-2.5 cursor-pointer text-xs text-[#172B24]">
                <input
                  type="checkbox"
                  checked={isOutstanding}
                  onChange={(e) => setIsOutstanding(e.target.checked)}
                  className="rounded border-[#E5EBE7] text-[#2F8052] focus:ring-0 mt-0.5"
                />
                <div>
                  <span className="font-semibold text-[#2F8052] flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5" />
                    Recognize as Five-Star Outstanding Work
                  </span>
                  <span className="text-[11px] text-[#64756B] block">
                    Eligible for the Five-Star Project Badge and Community Showcase spotlight.
                  </span>
                </div>
              </label>

              {/* Rubric Criteria */}
              <div className="space-y-2 pt-2 border-t border-[#E5EBE7]">
                <span className="text-[11px] font-semibold text-[#64756B] uppercase tracking-wider block">
                  Evaluation Rubric Criteria
                </span>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#172B24]">Technical Correctness</span>
                  <select
                    value={criteriaScores.technical_correctness}
                    onChange={(e) =>
                      setCriteriaScores({
                        ...criteriaScores,
                        technical_correctness: Number(e.target.value),
                      })
                    }
                    className="bg-white border border-[#E5EBE7] rounded px-2 py-0.5 text-xs text-[#172B24] focus:outline-none focus:border-[#2F8052]"
                  >
                    {[5, 4, 3, 2, 1].map((n) => (
                      <option key={n} value={n}>
                        {n} pts
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#172B24]">Code & Architecture Quality</span>
                  <select
                    value={criteriaScores.code_quality}
                    onChange={(e) =>
                      setCriteriaScores({
                        ...criteriaScores,
                        code_quality: Number(e.target.value),
                      })
                    }
                    className="bg-white border border-[#E5EBE7] rounded px-2 py-0.5 text-xs text-[#172B24] focus:outline-none focus:border-[#2F8052]"
                  >
                    {[5, 4, 3, 2, 1].map((n) => (
                      <option key={n} value={n}>
                        {n} pts
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#172B24]">Documentation & Presentation</span>
                  <select
                    value={criteriaScores.documentation}
                    onChange={(e) =>
                      setCriteriaScores({
                        ...criteriaScores,
                        documentation: Number(e.target.value),
                      })
                    }
                    className="bg-white border border-[#E5EBE7] rounded px-2 py-0.5 text-xs text-[#172B24] focus:outline-none focus:border-[#2F8052]"
                  >
                    {[5, 4, 3, 2, 1].map((n) => (
                      <option key={n} value={n}>
                        {n} pts
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          <Textarea
            label="Feedback & Guidance *"
            placeholder="Highlight strengths, point out necessary architectural revisions, or state acceptance notes..."
            rows={4}
            value={reviewFeedback}
            onChange={(e) => setReviewFeedback(e.target.value)}
            required
          />

          <div className="flex justify-end gap-2 pt-4">
            <Button variant="ghost" onClick={() => setReviewModalSub(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={reviewLoading}
            >
              Save Evaluation
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default SubmissionsListPage;

