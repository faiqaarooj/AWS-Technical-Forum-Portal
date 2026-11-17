"""Review model — admin reviews of submissions."""

import enum
from sqlalchemy import Column, Integer, DateTime, Enum, ForeignKey, func, Text, Boolean, JSON
from sqlalchemy.orm import relationship
from app.database import Base


class ReviewDecision(str, enum.Enum):
    approved = "approved"
    revision_required = "revision_required"
    rejected = "rejected"


class Review(Base):
    __tablename__ = "reviews"

    id = Column(Integer, primary_key=True, index=True)
    submission_id = Column(Integer, ForeignKey("submissions.id", ondelete="CASCADE"), nullable=False, index=True)
    reviewer_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    decision = Column(Enum(ReviewDecision), nullable=False)
    feedback = Column(Text, nullable=True)
    star_rating = Column(Integer, nullable=True)  # 1 to 5 stars for outstanding deliverables
    is_outstanding = Column(Boolean, default=False, nullable=False)
    criteria_scores = Column(JSON, nullable=True, default=dict)
    reviewed_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    # Relationships
    submission = relationship("Submission", back_populates="reviews")
    reviewer = relationship("User", back_populates="reviews")
