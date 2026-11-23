"""Models package — import all models so Alembic and Base.metadata discover them."""

from app.models.user import User, UserRole, AccountStatus
from app.models.student_profile import StudentProfile
from app.models.team import Team
from app.models.role import Role
from app.models.task import Task, TaskPriority, TaskStatus, AssignmentType
from app.models.domain import Domain
from app.models.domain_membership import DomainMembership, MembershipStatus, DomainRole
from app.models.task_assignment import TaskAssignment
from app.models.submission import Submission
from app.models.submission_file import SubmissionFile
from app.models.review import Review, ReviewDecision
from app.models.announcement import Announcement
from app.models.event import Event
from app.models.notification_log import NotificationLog, DeliveryStatus
from app.models.email_notification import EmailNotification
from app.models.audit_log import AuditLog
from app.models.learning_session import LearningSession
from app.models.badge import Badge, StudentBadge
from app.models.system_setting import SystemSetting
from app.models.download_ticket import DownloadTicket
from app.models.task_progress import StudentTaskProgress, StudentChecklistProgress, StudentProgressStatus
from app.models.curriculum import (
    CurriculumPhase,
    CurriculumWeek,
    CurriculumResource,
    CurriculumProject,
    ProjectMilestone,
    ProjectSubmission,
    StudentPhaseProgress,
    StudentStarAward,
    ResourceType,
    ProjectStatus,
)

__all__ = [
    "User", "UserRole", "AccountStatus",
    "StudentProfile",
    "Team",
    "Role",
    "Task", "TaskPriority", "TaskStatus", "AssignmentType",
    "Domain", "DomainMembership", "MembershipStatus", "DomainRole",
    "TaskAssignment",
    "Submission",
    "SubmissionFile",
    "Review", "ReviewDecision",
    "Announcement",
    "Event",
    "NotificationLog", "DeliveryStatus",
    "EmailNotification",
    "AuditLog",
    "LearningSession",
    "Badge", "StudentBadge",
    "SystemSetting",
    "StudentTaskProgress",
    "StudentChecklistProgress",
    "StudentProgressStatus",
    "CurriculumPhase",
    "CurriculumWeek",
    "CurriculumResource",
    "CurriculumProject",
    "ProjectMilestone",
    "ProjectSubmission",
    "StudentPhaseProgress",
    "StudentStarAward",
    "ResourceType",
    "ProjectStatus",
]
