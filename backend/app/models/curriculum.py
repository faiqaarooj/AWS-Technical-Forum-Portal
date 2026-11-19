"""Curriculum models — dynamic Learning Journey management for phases, weeks, resources, projects, and progression."""

import enum
from sqlalchemy import (
    Column,
    Integer,
    String,
    DateTime,
    ForeignKey,
    Boolean,
    Text,
    JSON,
    BigInteger,
    Enum,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import relationship
from app.database import Base


class ResourceType(str, enum.Enum):
    document = "document"
    slide = "slide"
    video = "video"
    link = "link"
    code = "code"


class ProjectStatus(str, enum.Enum):
    not_started = "not_started"
    submitted = "submitted"
    under_review = "under_review"
    revision_required = "revision_required"
    approved = "approved"
    rejected = "rejected"


class CurriculumPhase(Base):
    __tablename__ = "curriculum_phases"

    id = Column(Integer, primary_key=True, index=True)
    domain_id = Column(Integer, ForeignKey("domains.id", ondelete="CASCADE"), nullable=False, index=True)
    phase_number = Column(Integer, nullable=False, default=1)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    learning_objectives = Column(Text, nullable=True)
    duration_weeks = Column(Integer, nullable=False, default=1)
    prerequisites = Column(Text, nullable=True)
    completion_requirements = Column(JSON, nullable=True, default=dict)
    associated_badge_id = Column(Integer, ForeignKey("badges.id", ondelete="SET NULL"), nullable=True)
    star_award_enabled = Column(Boolean, default=False, nullable=False)
    star_award_scale = Column(Integer, default=5, nullable=True)  # 1..5 potential stars (never auto-awarded)
    star_award_criteria = Column(Text, nullable=True)
    is_published = Column(Boolean, default=True, nullable=False)
    is_archived = Column(Boolean, default=False, nullable=False)
    order_index = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    __table_args__ = (
        UniqueConstraint("domain_id", "phase_number", name="uq_domain_phase_number"),
    )

    # Relationships
    domain = relationship("Domain")
    associated_badge = relationship("Badge")
    weeks = relationship("CurriculumWeek", back_populates="phase", cascade="all, delete-orphan")
    projects = relationship("CurriculumProject", back_populates="phase", cascade="all, delete-orphan")


class CurriculumWeek(Base):
    __tablename__ = "curriculum_weeks"

    id = Column(Integer, primary_key=True, index=True)
    phase_id = Column(Integer, ForeignKey("curriculum_phases.id", ondelete="CASCADE"), nullable=True, index=True)
    domain_id = Column(Integer, ForeignKey("domains.id", ondelete="CASCADE"), nullable=False, index=True)
    phase_number = Column(Integer, nullable=False, default=1)
    week_number = Column(Integer, nullable=False, default=1)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    learning_objectives = Column(Text, nullable=True)
    expected_outcomes = Column(Text, nullable=True)
    completion_criteria = Column(JSON, nullable=True, default=list)
    star_award_enabled = Column(Boolean, default=False, nullable=False)
    star_award_scale = Column(Integer, default=5, nullable=True)  # 1..5 potential stars (never auto-awarded)
    star_award_criteria = Column(Text, nullable=True)
    is_published = Column(Boolean, default=True, nullable=False)
    is_archived = Column(Boolean, default=False, nullable=False)
    order_index = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    __table_args__ = (
        UniqueConstraint("domain_id", "phase_number", "week_number", name="uq_domain_phase_week"),
    )

    # Relationships
    domain = relationship("Domain")
    phase = relationship("CurriculumPhase", back_populates="weeks")


class CurriculumResource(Base):
    __tablename__ = "curriculum_resources"

    id = Column(Integer, primary_key=True, index=True)
    domain_id = Column(Integer, ForeignKey("domains.id", ondelete="CASCADE"), nullable=False, index=True)
    phase_number = Column(Integer, nullable=True, default=None)
    week_number = Column(Integer, nullable=True)
    session_id = Column(Integer, ForeignKey("learning_sessions.id", ondelete="SET NULL"), nullable=True, index=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    resource_type = Column(Enum(ResourceType), default=ResourceType.document, nullable=False)
    file_url = Column(String(512), nullable=True)
    file_name = Column(String(255), nullable=True)
    file_type = Column(String(150), nullable=True)
    file_size_bytes = Column(BigInteger, nullable=True)
    external_url = Column(String(512), nullable=True)
    uploaded_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    is_mandatory = Column(Boolean, default=True, nullable=False)
    is_published = Column(Boolean, default=True, nullable=False)
    is_archived = Column(Boolean, default=False, nullable=False)
    order_index = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    # Relationships
    domain = relationship("Domain")
    session = relationship("LearningSession")
    uploader = relationship("User", foreign_keys=[uploaded_by])


class CurriculumProject(Base):
    __tablename__ = "curriculum_projects"

    id = Column(Integer, primary_key=True, index=True)
    domain_id = Column(Integer, ForeignKey("domains.id", ondelete="CASCADE"), nullable=False, index=True)
    phase_id = Column(Integer, ForeignKey("curriculum_phases.id", ondelete="CASCADE"), nullable=True, index=True)
    phase_number = Column(Integer, nullable=False, default=1)
    week_number = Column(Integer, nullable=True)
    title = Column(String(255), nullable=False)
    problem_statement = Column(Text, nullable=True)
    learning_objectives = Column(Text, nullable=True)
    difficulty = Column(String(50), default="intermediate", nullable=False)
    is_team_based = Column(Boolean, default=False, nullable=False)
    required_technologies = Column(JSON, nullable=True, default=list)  # ["React", "FastAPI", "Docker"]
    instructions = Column(Text, nullable=True)
    deliverable_format = Column(String(100), default="repo_and_live_url", nullable=True)
    repo_url_required = Column(Boolean, default=True, nullable=False)
    deploy_url_required = Column(Boolean, default=True, nullable=False)
    evaluation_rubric = Column(JSON, nullable=True, default=dict)
    deadline = Column(DateTime(timezone=True), nullable=True)
    associated_badge_id = Column(Integer, ForeignKey("badges.id", ondelete="SET NULL"), nullable=True)
    is_published = Column(Boolean, default=True, nullable=False)
    is_archived = Column(Boolean, default=False, nullable=False)
    order_index = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    # Relationships
    domain = relationship("Domain")
    phase = relationship("CurriculumPhase", back_populates="projects")
    associated_badge = relationship("Badge")
    milestones = relationship("ProjectMilestone", back_populates="project", cascade="all, delete-orphan")
    submissions = relationship("ProjectSubmission", back_populates="project", cascade="all, delete-orphan")


class ProjectMilestone(Base):
    __tablename__ = "project_milestones"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("curriculum_projects.id", ondelete="CASCADE"), nullable=False, index=True)
    milestone_number = Column(Integer, nullable=False, default=1)
    title = Column(String(255), nullable=False)
    instructions = Column(Text, nullable=True)
    deliverables = Column(Text, nullable=True)
    due_date = Column(DateTime(timezone=True), nullable=True)
    is_mandatory = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    # Relationships
    project = relationship("CurriculumProject", back_populates="milestones")


class ProjectSubmission(Base):
    __tablename__ = "project_submissions"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("curriculum_projects.id", ondelete="CASCADE"), nullable=False, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    domain_id = Column(Integer, ForeignKey("domains.id", ondelete="CASCADE"), nullable=False, index=True)
    repo_url = Column(String(512), nullable=True)
    live_url = Column(String(512), nullable=True)
    deliverable_text = Column(Text, nullable=True)
    status = Column(Enum(ProjectStatus), default=ProjectStatus.submitted, nullable=False)
    version = Column(Integer, default=1, nullable=False)
    score = Column(Integer, nullable=True)  # 0 to 100
    feedback = Column(Text, nullable=True)
    reviewer_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    submitted_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    reviewed_at = Column(DateTime(timezone=True), nullable=True)

    # Relationships
    project = relationship("CurriculumProject", back_populates="submissions")
    student = relationship("User", foreign_keys=[student_id])
    reviewer = relationship("User", foreign_keys=[reviewer_id])
    domain = relationship("Domain")


class StudentPhaseProgress(Base):
    __tablename__ = "student_phase_progress"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    domain_id = Column(Integer, ForeignKey("domains.id", ondelete="CASCADE"), nullable=False, index=True)
    phase_number = Column(Integer, nullable=False, default=1)
    is_unlocked = Column(Boolean, default=False, nullable=False)
    is_completed = Column(Boolean, default=False, nullable=False)
    unlocked_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    unlocked_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    override_reason = Column(String(255), nullable=True)

    __table_args__ = (
        UniqueConstraint("student_id", "domain_id", "phase_number", name="uq_student_domain_phase"),
    )

    # Relationships
    student = relationship("User", foreign_keys=[student_id])
    unlocked_by_user = relationship("User", foreign_keys=[unlocked_by])
    domain = relationship("Domain")


class StudentStarAward(Base):
    """Admin-controlled Phase/Week star recognition (1-5 stars) — strictly separate from completion and badges."""
    __tablename__ = "student_star_awards"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    domain_id = Column(Integer, ForeignKey("domains.id", ondelete="CASCADE"), nullable=False, index=True)
    target_type = Column(String(16), nullable=False, index=True)  # 'phase' | 'week'
    phase_id = Column(Integer, ForeignKey("curriculum_phases.id", ondelete="SET NULL"), nullable=True, index=True)
    week_id = Column(Integer, ForeignKey("curriculum_weeks.id", ondelete="SET NULL"), nullable=True, index=True)
    phase_number = Column(Integer, nullable=False)
    week_number = Column(Integer, nullable=True)
    target_title_snapshot = Column(String(255), nullable=False)
    stars = Column(Integer, nullable=False)  # strictly 1..5
    reason = Column(Text, nullable=True)
    awarded_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    awarded_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=True)
    student_seen_at = Column(DateTime(timezone=True), nullable=True)

    # Relationships
    student = relationship("User", foreign_keys=[student_id])
    awarded_by_user = relationship("User", foreign_keys=[awarded_by])
    updated_by_user = relationship("User", foreign_keys=[updated_by])
    domain = relationship("Domain")
    phase = relationship("CurriculumPhase", foreign_keys=[phase_id])
    week = relationship("CurriculumWeek", foreign_keys=[week_id])

