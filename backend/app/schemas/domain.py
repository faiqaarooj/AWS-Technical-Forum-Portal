"""Domain schemas for request/response serialization."""

from datetime import datetime
from typing import Optional, List
from pydantic import BaseModel, ConfigDict


class DomainBase(BaseModel):
    name: str
    code: str
    description: Optional[str] = None
    icon: Optional[str] = "layers"
    is_active: bool = True


class DomainOut(DomainBase):
    id: int
    created_at: datetime
    member_count: int = 0
    task_count: int = 0

    model_config = ConfigDict(from_attributes=True)


class DomainMembershipBrief(BaseModel):
    id: int
    user_id: int
    domain_id: int
    status: str
    role: str
    enrolled_at: datetime
    domain_name: Optional[str] = None
    domain_code: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class DomainMembershipDetail(BaseModel):
    id: int
    user_id: int
    domain_id: int
    status: str
    role: str
    enrolled_at: datetime
    domain: DomainOut

    model_config = ConfigDict(from_attributes=True)


class EnrollStudentRequest(BaseModel):
    user_id: int
    role: str = "member"
    status: str = "active"


class UpdateMembershipRequest(BaseModel):
    status: Optional[str] = None
    role: Optional[str] = None

