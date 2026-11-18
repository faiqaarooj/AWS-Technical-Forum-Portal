"""Database seed script — initializes admin, roles, teams, sample tasks, and students."""

from datetime import datetime, timedelta, timezone
from app.database import engine, SessionLocal, Base
import app.models  # Register all models
from app.models.user import User, UserRole, AccountStatus
from app.models.student_profile import StudentProfile
from app.models.role import Role
from app.models.team import Team
from app.models.task import Task, TaskPriority, TaskStatus, AssignmentType
from app.models.task_assignment import TaskAssignment
from app.models.announcement import Announcement
from app.models.event import Event
from app.services.auth_service import hash_password


def seed():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()

    try:
        # Check if already seeded
        admin = db.query(User).filter(User.email == "admin@awssbgl.lgu.edu.pk").first()
        if admin:
            print("Database already contains admin user. Skipping seed.")
            return

        print("Seeding initial data...")

        # 1. Create Roles
        roles_data = [
            ("Core Lead", "Overall leadership and group direction"),
            ("Technical Associate", "Cloud lab implementation and technical workshops"),
            ("DevOps Lead", "CI/CD and infrastructure automation"),
            ("Content & Media Lead", "Community content, design, and announcements"),
            ("Community Associate", "Member engagement and event coordination"),
        ]
        created_roles = {}
        for name, desc in roles_data:
            role = Role(name=name, description=desc, permissions={"level": "lead" if "Lead" in name else "member"})
            db.add(role)
            db.flush()
            created_roles[name] = role

        # 2. Create Teams
        teams_data = [
            ("Cloud Architecture", "Specializes in AWS IAM, VPC, and EC2 foundational architectures"),
            ("DevOps & Platform", "Focuses on containerization, Terraform, and GitHub Actions"),
            ("Web & App Development", "Develops community portals and digital builder tools"),
            ("Creative & Social Media", "Designs branding, graphics, and social outreach"),
            ("Event Operations", "Coordinates hackathons, study jams, and technical forums"),
        ]
        created_teams = {}
        for name, desc in teams_data:
            team = Team(name=name, description=desc)
            db.add(team)
            db.flush()
            created_teams[name] = team

        # 3. Create Super Admin User
        admin_user = User(
            email="admin@awssbgl.lgu.edu.pk",
            hashed_password=hash_password("admin123"),
            role=UserRole.super_admin,
            account_status=AccountStatus.active,
        )
        db.add(admin_user)
        db.flush()

        # 4. Create Student User (Active)
        student_user = User(
            email="student@awssbgl.lgu.edu.pk",
            hashed_password=hash_password("student123"),
            role=UserRole.student,
            account_status=AccountStatus.active,
        )
        db.add(student_user)
        db.flush()

        student_profile = StudentProfile(
            user_id=student_user.id,
            full_name="Student",
            student_id="LGU-FA22-BCS-042",
            phone="+92 300 1234567",
            team_id=created_teams["Web & App Development"].id,
            role_id=created_roles["Technical Associate"].id,
        )
        db.add(student_profile)

        # 5. Create Pending Student (Awaiting Activation)
        pending_user = User(
            email="builder.ali@awssbgl.lgu.edu.pk",
            hashed_password=None,
            role=UserRole.student,
            account_status=AccountStatus.pending,
        )
        db.add(pending_user)
        db.flush()

        pending_profile = StudentProfile(
            user_id=pending_user.id,
            full_name="Ali Raza",
            student_id="LGU-FA23-SE-108",
            phone="+92 321 9876543",
            team_id=created_teams["Cloud Architecture"].id,
            role_id=created_roles["Community Associate"].id,
        )
        db.add(pending_profile)

        # 6. Create Tasks
        now = datetime.now(timezone.utc)
        task1 = Task(
            title="Deploy Multi-Tier VPC on AWS LocalStack",
            description="Design and configure a 3-tier VPC architecture with public subnets, private app subnets, and isolated DB subnets. Submit CloudFormation template or Terraform configuration.",
            priority=TaskPriority.high,
            deadline=now + timedelta(days=5),
            created_by=admin_user.id,
            status=TaskStatus.in_progress,
            assignment_type=AssignmentType.individual,
        )
        db.add(task1)
        db.flush()

        # Assign task1 to student_user
        db.add(TaskAssignment(task_id=task1.id, user_id=student_user.id))

        task2 = Task(
            title="Implement Community Hub Submissions API",
            description="Verify end-to-end file upload and link review workflows according to PRD v1.1 guidelines.",
            priority=TaskPriority.urgent,
            deadline=now + timedelta(days=2),
            created_by=admin_user.id,
            status=TaskStatus.not_started,
            assignment_type=AssignmentType.team,
        )
        db.add(task2)
        db.flush()

        # Assign task2 to Web & App Development team
        db.add(TaskAssignment(task_id=task2.id, team_id=created_teams["Web & App Development"].id))

        # 7. Create Announcements
        ann1 = Announcement(
            title="Welcome to AWS SBGL-LGU Community Hub v1.1!",
            body="Welcome to our official student community portal. Access your task assignments, track deadlines, submit your cloud project milestones, and get direct feedback from chapter leads.",
            audience="all",
            published_at=now,
            created_by=admin_user.id,
        )
        db.add(ann1)

        ann2 = Announcement(
            title="AWS Cloud Day & Builder Jam Preparation",
            body="All teams are requested to finalize their technical demos before next Friday. Reach out to your team leads if you need additional sandbox resources.",
            audience="all",
            published_at=now - timedelta(days=1),
            created_by=admin_user.id,
        )
        db.add(ann2)

        # 8. Create Events
        event1 = Event(
            title="AWS Cloud Day 2026 — Hands-on Workshop",
            description="An immersive 4-hour hands-on workshop covering serverless architectures with AWS Lambda, API Gateway, and DynamoDB.",
            starts_at=now + timedelta(days=7),
            ends_at=now + timedelta(days=7, hours=4),
            venue_or_link="Auditorium B, Lahore Garrison University",
            registration_url="https://events.awssbgl.lgu.edu.pk/cloud-day-2026",
        )
        db.add(event1)

        event2 = Event(
            title="DevOps & Cloud-Native Security Panel",
            description="Join industry guest speakers discussing DevSecOps pipelines and cloud security governance.",
            starts_at=now + timedelta(days=14),
            ends_at=now + timedelta(days=14, hours=2),
            venue_or_link="Google Meet / Hybrid",
            registration_url="https://meet.google.com/aws-sbgl-devops",
        )
        db.add(event2)

        db.commit()
        print("Database seeded successfully!")
        print("Default Admin: admin@awssbgl.lgu.edu.pk / admin123")
        print("Default Student: student@awssbgl.lgu.edu.pk / student123")

    except Exception as e:
        db.rollback()
        print(f"Error seeding database: {e}")
        raise
    finally:
        db.close()


if __name__ == "__main__":
    seed()

