"""Seed domains and domain memberships for AWS SBGL-LGU Community Hub."""

from app.database import engine, Base, SessionLocal
import app.models
from app.models.domain import Domain
from app.models.domain_membership import DomainMembership, MembershipStatus, DomainRole
from app.models.user import User
from app.models.task import Task

def seed_domains():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()

    default_domains = [
        {
            "code": "web",
            "name": "Web Development",
            "description": "Full-stack web application development, React, Next.js, FastAPI, Node.js, and modern UI engineering.",
            "icon": "globe"
        },
        {
            "code": "cloud",
            "name": "Cloud Computing",
            "description": "AWS architecture, S3, EC2, Lambda, DynamoDB, IAM, VPC, and cloud solutions engineering.",
            "icon": "cloud"
        },
        {
            "code": "devops",
            "name": "DevOps",
            "description": "CI/CD automation, Docker containers, Kubernetes, Terraform IaC, monitoring, and infrastructure reliability.",
            "icon": "terminal"
        }
    ]

    created_domains = {}
    for d in default_domains:
        existing = db.query(Domain).filter(Domain.code == d["code"]).first()
        if not existing:
            new_d = Domain(**d)
            db.add(new_d)
            db.flush()
            created_domains[d["code"]] = new_d
            print(f"Created domain: {d['name']}")
        else:
            created_domains[d["code"]] = existing
            print(f"Found domain: {d['name']}")

    web_domain = created_domains.get("web")
    cloud_domain = created_domains.get("cloud")
    devops_domain = created_domains.get("devops")

    # Add a sample devops task if none exists
    devops_task = db.query(Task).filter(Task.title.ilike("%docker%")).first()
    if not devops_task:
        dt = Task(
            title="Deploy Multi-Stage Docker Container & GitHub Actions Pipeline",
            description="Build a production Dockerfile with multi-stage caching, create a GitHub Actions CI workflow to run linters/tests, and push image to AWS ECR.",
            priority=app.models.TaskPriority.high,
            status=app.models.TaskStatus.not_started,
            assignment_type=app.models.AssignmentType.all,
            domain_id=devops_domain.id,
            checklist=[
                {"id": 1, "text": "Write multi-stage Dockerfile (builder + production runner)", "completed": False},
                {"id": 2, "text": "Configure .dockerignore to exclude node_modules and .git", "completed": False},
                {"id": 3, "text": "Set up GitHub Actions workflow with AWS credentials secret", "completed": False},
                {"id": 4, "text": "Push container image to Amazon Elastic Container Registry (ECR)", "completed": False}
            ]
        )
        db.add(dt)
        print("Created sample DevOps isolated task")

    tasks = db.query(Task).all()
    for idx, t in enumerate(tasks):
        if not t.domain_id:
            assigned_dom = web_domain if idx % 2 == 0 else cloud_domain
            t.domain_id = assigned_dom.id
            print(f"Assigned task '{t.title}' to {assigned_dom.name}")

    # Enroll users
    users = db.query(User).all()
    for u in users:
        if u.role.value == "admin":
            for d in created_domains.values():
                mem = db.query(DomainMembership).filter_by(user_id=u.id, domain_id=d.id).first()
                if not mem:
                    db.add(DomainMembership(user_id=u.id, domain_id=d.id, role=DomainRole.domain_admin, status=MembershipStatus.active))
                    print(f"Enrolled admin {u.email} in {d.name}")
        else:
            # Student gets enrolled in Web & Cloud by default (DevOps un-enrolled to test isolation)
            for d_code in ["web", "cloud"]:
                d = created_domains.get(d_code)
                mem = db.query(DomainMembership).filter_by(user_id=u.id, domain_id=d.id).first()
                if not mem:
                    db.add(DomainMembership(user_id=u.id, domain_id=d.id, role=DomainRole.member, status=MembershipStatus.active))
                    print(f"Enrolled student {u.email} in {d.name}")

    db.commit()
    db.close()
    print("Domain seeding complete!")

if __name__ == "__main__":
    seed_domains()

