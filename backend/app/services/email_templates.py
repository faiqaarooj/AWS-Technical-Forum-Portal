"""Email templates for AWS SBGL-LGU Community Hub.
Generates responsive HTML emails with plain-text alternatives.
"""

from typing import Dict, Any, Tuple


def _base_html_layout(title: str, content_html: str, action_url: str = "", action_label: str = "") -> str:
    """Standard branded responsive HTML wrapper."""
    action_button_html = ""
    if action_url and action_label:
        action_button_html = f"""
        <table border="0" cellpadding="0" cellspacing="0" style="margin: 28px 0 20px 0;">
            <tr>
                <td align="center" style="border-radius: 8px; background-color: #f4c453;">
                    <a href="{action_url}" target="_blank" style="font-size: 14px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #121212; font-weight: 700; text-decoration: none; padding: 12px 28px; border-radius: 8px; display: inline-block; letter-spacing: 0.3px;">
                        {action_label} &rarr;
                    </a>
                </td>
            </tr>
        </table>
        """

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>{title}</title>
    <style>
        body, table, td, a {{ -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }}
        table, td {{ mso-table-lspace: 0pt; mso-table-rspace: 0pt; }}
        img {{ -ms-interpolation-mode: bicubic; border: 0; height: auto; line-height: 100%; outline: none; text-decoration: none; }}
        body {{ margin: 0; padding: 0; width: 100% !important; height: 100% !important; background-color: #0c0e14; color: #ededed; }}
        @media screen and (max-width: 600px) {{
            .email-container {{ width: 100% !important; margin: 0 !important; }}
            .content-padding {{ padding: 24px 20px !important; }}
        }}
    </style>
</head>
<body style="margin: 0; padding: 0; background-color: #0c0e14; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #0c0e14;">
        <tr>
            <td align="center" style="padding: 30px 15px;">
                <table class="email-container" border="0" cellpadding="0" cellspacing="0" width="580" style="background-color: #151a26; border: 1px solid #232c3f; border-radius: 14px; overflow: hidden; box-shadow: 0 10px 30px rgba(0,0,0,0.5);">
                    <!-- Header -->
                    <tr>
                        <td style="padding: 24px 32px; background: linear-gradient(135deg, #182032 0%, #111520 100%); border-bottom: 1px solid #232c3f;">
                            <table border="0" cellpadding="0" cellspacing="0" width="100%">
                                <tr>
                                    <td>
                                        <table border="0" cellpadding="0" cellspacing="0">
                                            <tr>
                                                <td style="background-color: #f4c453; border-radius: 6px; padding: 6px 10px; font-weight: 900; font-size: 13px; color: #111; letter-spacing: -0.5px;">
                                                    AWS
                                                </td>
                                                <td style="padding-left: 12px; font-size: 16px; font-weight: 700; color: #ffffff; letter-spacing: -0.3px;">
                                                    SBGL-LGU <span style="font-size: 12px; color: #f4c453; font-weight: 600; text-transform: uppercase; margin-left: 4px; padding: 2px 6px; background-color: rgba(244,196,83,0.12); border: 1px solid rgba(244,196,83,0.3); border-radius: 4px;">Hub</span>
                                                </td>
                                            </tr>
                                        </table>
                                    </td>
                                    <td align="right" style="font-size: 11px; color: #8892b0; font-weight: 500;">
                                        Community Portal
                                    </td>
                                </tr>
                            </table>
                        </td>
                    </tr>
                    <!-- Body Content -->
                    <tr>
                        <td class="content-padding" style="padding: 36px 32px; line-height: 1.6; color: #d1d5db; font-size: 14px;">
                            {content_html}
                            {action_button_html}
                        </td>
                    </tr>
                    <!-- Footer -->
                    <tr>
                        <td style="padding: 20px 32px; background-color: #0f131c; border-top: 1px solid #1f2737; font-size: 11px; color: #64748b; line-height: 1.5; text-align: center;">
                            <p style="margin: 0 0 6px 0;">&copy; AWS Student Builder Group — Lahore Garrison University</p>
                            <p style="margin: 0;">Automated notification. Please do not reply directly to this email.</p>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>"""


def render_email(event_type: str, data: Dict[str, Any]) -> Tuple[str, str, str]:
    """Render Subject, HTML Body, and Plain Text Body for a given event."""
    portal_url = str(data.get("portal_url", "http://localhost:3000")).rstrip("/")
    recipient_name = data.get("name", "Builder")

    if event_type == "student_invitation":
        subject = "Invitation to AWS SBGL-LGU Community Hub"
        activation_url = data.get("activation_url", f"{portal_url}/activate/{data.get('token', '')}")
        html = _base_html_layout(
            subject,
            f"""
            <h2 style="color: #ffffff; font-size: 20px; margin-top: 0; margin-bottom: 16px;">Welcome to AWS Community Hub, {recipient_name}!</h2>
            <p>You have been invited to join the <strong>AWS Student Builder Group at Lahore Garrison University</strong> internal platform.</p>
            <p>Your student membership grants you access to real-world cloud & software deliverables, technical domain tracks (Web Development, Cloud Computing, DevOps), milestone reviews, and team workshops.</p>
            <div style="background-color: #10141e; border: 1px solid #1f2737; border-radius: 8px; padding: 16px; margin: 20px 0;">
                <p style="margin: 0 0 6px 0; color: #94a3b8; font-size: 12px; text-transform: uppercase; font-weight: 600;">Student ID</p>
                <p style="margin: 0; color: #f4c453; font-size: 15px; font-weight: 700; font-family: monospace;">{data.get('student_id', 'N/A')}</p>
            </div>
            <p>Please activate your account by setting your password using the button below:</p>
            """,
            action_url=activation_url,
            action_label="Activate My Account"
        )
        text = f"Hello {recipient_name},\n\nYou have been invited to join the AWS SBGL-LGU Community Hub.\nStudent ID: {data.get('student_id', 'N/A')}\n\nActivate your account here:\n{activation_url}\n\nAWS SBGL-LGU Community Hub"

    elif event_type == "account_activated":
        subject = "Account Activated — AWS Community Hub"
        login_url = f"{portal_url}/login"
        html = _base_html_layout(
            subject,
            f"""
            <h2 style="color: #ffffff; font-size: 20px; margin-top: 0; margin-bottom: 16px;">Account Successfully Activated!</h2>
            <p>Hello <strong>{recipient_name}</strong>,</p>
            <p>Your account password has been established and your student profile is now <strong>active</strong>.</p>
            <p>You can now sign in to view your enrolled domain workspaces, track task deliverables, and collaborate with your team.</p>
            """,
            action_url=login_url,
            action_label="Sign In to Portal"
        )
        text = f"Hello {recipient_name},\n\nYour AWS Community Hub account is now active!\nSign in here: {login_url}\n\nAWS SBGL-LGU"

    elif event_type == "domain_enrollment":
        domain_name = data.get("domain_name", "Technical Track")
        subject = f"Enrolled in {domain_name} — AWS Community Hub"
        tasks_url = f"{portal_url}/tasks"
        html = _base_html_layout(
            subject,
            f"""
            <h2 style="color: #ffffff; font-size: 20px; margin-top: 0; margin-bottom: 16px;">You're Enrolled in {domain_name}!</h2>
            <p>Hello <strong>{recipient_name}</strong>,</p>
            <p>You have been formally enrolled in the <strong>{domain_name}</strong> domain workspace on AWS Community Hub.</p>
            <div style="background-color: #10141e; border: 1px solid #1f2737; border-radius: 8px; padding: 16px; margin: 20px 0;">
                <p style="margin: 0 0 6px 0; color: #94a3b8; font-size: 12px; text-transform: uppercase; font-weight: 600;">Workspace Track</p>
                <p style="margin: 0; color: #f4c453; font-size: 15px; font-weight: 700;">{domain_name}</p>
                <p style="margin: 8px 0 0 0; color: #94a3b8; font-size: 13px;">{data.get('domain_description', 'Domain deliverables, resources, and submissions are now open for your account.')}</p>
            </div>
            <p>Your workspace is isolated to your enrolled domains. You can start working on deliverables immediately.</p>
            """,
            action_url=tasks_url,
            action_label="Open Domain Tasks"
        )
        text = f"Hello {recipient_name},\n\nYou have been enrolled in {domain_name} on AWS Community Hub.\nAccess your domain workspace here:\n{tasks_url}\n\nAWS SBGL-LGU"

    elif event_type == "domain_removal":
        domain_name = data.get("domain_name", "Technical Track")
        subject = f"Removed from {domain_name} — AWS Community Hub"
        html = _base_html_layout(
            subject,
            f"""
            <h2 style="color: #ffffff; font-size: 20px; margin-top: 0; margin-bottom: 16px;">Domain Membership Updated</h2>
            <p>Hello <strong>{recipient_name}</strong>,</p>
            <p>Your enrollment in the <strong>{domain_name}</strong> workspace has been concluded by an administrator.</p>
            <p>If you believe this was in error, please contact your chapter lead or faculty advisor.</p>
            """,
            action_url=f"{portal_url}/dashboard",
            action_label="Go to Dashboard"
        )
        text = f"Hello {recipient_name},\n\nYour enrollment in {domain_name} has been concluded.\n\nAWS SBGL-LGU"

    elif event_type == "task_assigned":
        task_title = data.get("task_title", "New Assignment")
        domain_name = data.get("domain_name", "General")
        deadline = data.get("deadline", "Specified in portal")
        subject = f"New Task Assigned — {task_title}"
        task_url = f"{portal_url}/tasks"
        html = _base_html_layout(
            subject,
            f"""
            <h2 style="color: #ffffff; font-size: 20px; margin-top: 0; margin-bottom: 16px;">New Task Deliverable Assigned</h2>
            <p>Hello <strong>{recipient_name}</strong>,</p>
            <p>A new milestone task has been assigned to you in the <strong>{domain_name}</strong> domain workspace:</p>
            <div style="background-color: #10141e; border: 1px solid #1f2737; border-radius: 8px; padding: 18px; margin: 20px 0;">
                <h3 style="margin: 0 0 10px 0; color: #ffffff; font-size: 16px;">{task_title}</h3>
                <table border="0" cellpadding="0" cellspacing="0" width="100%" style="font-size: 13px; color: #94a3b8;">
                    <tr>
                        <td style="padding: 4px 0; width: 100px; font-weight: 600;">Domain:</td>
                        <td style="padding: 4px 0; color: #f4c453;">{domain_name}</td>
                    </tr>
                    <tr>
                        <td style="padding: 4px 0; font-weight: 600;">Priority:</td>
                        <td style="padding: 4px 0; color: #ffffff; text-transform: capitalize;">{data.get('priority', 'Medium')}</td>
                    </tr>
                    <tr>
                        <td style="padding: 4px 0; font-weight: 600;">Deadline:</td>
                        <td style="padding: 4px 0; color: #f87171; font-weight: 600;">{deadline}</td>
                    </tr>
                </table>
            </div>
            <p>Open your student portal to review the requirement checklist, instructions, and submit your work.</p>
            """,
            action_url=task_url,
            action_label="View Assigned Task"
        )
        text = f"Hello {recipient_name},\n\nA new task has been assigned to you: {task_title}\nDomain: {domain_name}\nDeadline: {deadline}\n\nView task:\n{task_url}\n\nAWS SBGL-LGU"

    elif event_type == "task_deadline_reminder":
        task_title = data.get("task_title", "Milestone Task")
        domain_name = data.get("domain_name", "General")
        deadline = data.get("deadline", "Approaching Soon")
        hours_left = data.get("hours_left")
        time_badge = f"{hours_left} Hours Left" if hours_left else "Deadline Approaching"
        subject = f"⏰ Action Required: '{task_title}' Deadline Approaching ({time_badge})"
        task_url = f"{portal_url}/tasks"
        html = _base_html_layout(
            subject,
            f"""
            <div style="display: inline-block; background-color: rgba(245, 158, 11, 0.15); border: 1px solid #f59e0b; color: #fbbf24; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; padding: 4px 10px; border-radius: 4px; margin-bottom: 12px;">
                ⏰ {time_badge}
            </div>
            <h2 style="color: #ffffff; font-size: 20px; margin-top: 0; margin-bottom: 16px;">Milestone Submission Pending</h2>
            <p>Hello <strong>{recipient_name}</strong>,</p>
            <p>This is a reminder that your deliverable for <strong>{task_title}</strong> in the <strong>{domain_name}</strong> workspace is approaching its submission deadline.</p>
            <div style="background-color: #10141e; border: 1px solid #1f2737; border-radius: 8px; padding: 18px; margin: 20px 0;">
                <h3 style="margin: 0 0 10px 0; color: #ffffff; font-size: 16px;">{task_title}</h3>
                <table border="0" cellpadding="0" cellspacing="0" width="100%" style="font-size: 13px; color: #94a3b8;">
                    <tr>
                        <td style="padding: 4px 0; width: 120px; font-weight: 600;">Workspace:</td>
                        <td style="padding: 4px 0; color: #f4c453;">{domain_name}</td>
                    </tr>
                    <tr>
                        <td style="padding: 4px 0; font-weight: 600;">Due Date:</td>
                        <td style="padding: 4px 0; color: #f87171; font-weight: 700;">{deadline}</td>
                    </tr>
                    <tr>
                        <td style="padding: 4px 0; font-weight: 600;">Your Status:</td>
                        <td style="padding: 4px 0; color: #fbbf24; font-weight: 600;">Pending Submission</td>
                    </tr>
                </table>
            </div>
            <p>Please review your requirements checklist, ensure your repository or deliverables are ready, and submit your work before the deadline to receive credit.</p>
            """,
            action_url=task_url,
            action_label="Submit Deliverable Now"
        )
        text = f"Hello {recipient_name},\n\nReminder: Your task '{task_title}' ({domain_name}) is due on {deadline}.\n\nPlease submit your deliverable here:\n{task_url}\n\nAWS SBGL-LGU"

    elif event_type == "submission_confirmation":
        task_title = data.get("task_title", "Assignment")
        domain_name = data.get("domain_name", "General")
        submitted_at = data.get("submitted_at", "Just now")
        subject = f"Submission Received — {task_title}"
        subs_url = f"{portal_url}/submissions"
        html = _base_html_layout(
            subject,
            f"""
            <h2 style="color: #ffffff; font-size: 20px; margin-top: 0; margin-bottom: 16px;">Work Submission Received!</h2>
            <p>Hello <strong>{recipient_name}</strong>,</p>
            <p>Your deliverable submission for <strong>{task_title}</strong> has been successfully received and logged.</p>
            <div style="background-color: #10141e; border: 1px solid #1f2737; border-radius: 8px; padding: 16px; margin: 20px 0; font-size: 13px;">
                <p style="margin: 0 0 6px 0; color: #94a3b8;"><strong>Task:</strong> {task_title}</p>
                <p style="margin: 0 0 6px 0; color: #94a3b8;"><strong>Domain:</strong> {domain_name}</p>
                <p style="margin: 0 0 6px 0; color: #94a3b8;"><strong>Timestamp:</strong> {submitted_at}</p>
                <p style="margin: 0; color: #94a3b8;"><strong>Status:</strong> <span style="color: #38bdf8;">Submitted (Awaiting Review)</span></p>
            </div>
            <p>Your chapter leads and Domain Admins have been notified. You will receive an email once your submission has been reviewed.</p>
            """,
            action_url=subs_url,
            action_label="View Submission Status"
        )
        text = f"Hello {recipient_name},\n\nYour submission for {task_title} ({domain_name}) was received on {submitted_at}.\n\nAWS SBGL-LGU"

    elif event_type == "new_submission_alert":
        task_title = data.get("task_title", "Assignment")
        student_name = data.get("student_name", "A student")
        subject = f"Action Required: New Submission by {student_name}"
        review_url = f"{portal_url}/submissions"
        html = _base_html_layout(
            subject,
            f"""
            <h2 style="color: #ffffff; font-size: 20px; margin-top: 0; margin-bottom: 16px;">New Deliverable Submitted for Review</h2>
            <p>Hello <strong>{recipient_name}</strong>,</p>
            <p><strong>{student_name}</strong> has submitted work for milestone task <strong>{task_title}</strong> in the <strong>{data.get('domain_name', 'General')}</strong> domain.</p>
            <div style="background-color: #10141e; border: 1px solid #1f2737; border-radius: 8px; padding: 16px; margin: 20px 0; font-size: 13px;">
                <p style="margin: 0 0 6px 0; color: #94a3b8;"><strong>Student:</strong> {student_name} ({data.get('student_email', '')})</p>
                <p style="margin: 0 0 6px 0; color: #94a3b8;"><strong>Task:</strong> {task_title}</p>
                <p style="margin: 0; color: #94a3b8;"><strong>Repository / Notes:</strong> {data.get('repo_link', 'Submitted files on portal')}</p>
            </div>
            <p>Please open the Submissions portal to evaluate deliverables, grade checklist criteria, and provide feedback.</p>
            """,
            action_url=review_url,
            action_label="Review Submission"
        )
        text = f"New submission for {task_title} by {student_name}.\nReview at: {review_url}\n\nAWS SBGL-LGU"

    elif event_type == "submission_reviewed":
        task_title = data.get("task_title", "Assignment")
        decision = data.get("decision", "Approved")
        subject = f"Submission Review & Feedback — {task_title}"
        decision_color = "#34d399" if "approved" in str(decision).lower() else "#f59e0b"
        subs_url = f"{portal_url}/submissions"
        html = _base_html_layout(
            subject,
            f"""
            <h2 style="color: #ffffff; font-size: 20px; margin-top: 0; margin-bottom: 16px;">Submission Review Published</h2>
            <p>Hello <strong>{recipient_name}</strong>,</p>
            <p>Your submission for <strong>{task_title}</strong> has been reviewed by your Domain Admin.</p>
            <div style="background-color: #10141e; border: 1px solid #1f2737; border-radius: 8px; padding: 16px; margin: 20px 0; font-size: 13px;">
                <p style="margin: 0 0 6px 0; color: #94a3b8;"><strong>Task:</strong> {task_title}</p>
                <p style="margin: 0 0 6px 0; color: #94a3b8;"><strong>Decision:</strong> <span style="color: {decision_color}; font-weight: 700; text-transform: uppercase;">{decision}</span></p>
                {f"<p style='margin: 0 0 6px 0; color: #94a3b8;'><strong>Score:</strong> {data.get('score')}/100</p>" if data.get('score') is not None else ""}
                <p style="margin: 8px 0 0 0; color: #d1d5db; font-style: italic;">&ldquo;{data.get('feedback', 'No detailed comment provided.')}&rdquo;</p>
            </div>
            <p>Click below to inspect full rubric evaluation and any requested revisions.</p>
            """,
            action_url=subs_url,
            action_label="View Full Feedback"
        )
        text = f"Hello {recipient_name},\n\nYour submission for {task_title} was reviewed: {decision}.\nFeedback: {data.get('feedback', '')}\n\nView at: {subs_url}\n\nAWS SBGL-LGU"

    elif event_type == "password_reset":
        subject = "Reset Your Password — AWS Community Hub"
        reset_url = data.get("reset_url", f"{portal_url}/forgot-password?token={data.get('token', '')}")
        html = _base_html_layout(
            subject,
            f"""
            <h2 style="color: #ffffff; font-size: 20px; margin-top: 0; margin-bottom: 16px;">Password Reset Request</h2>
            <p>Hello <strong>{recipient_name}</strong>,</p>
            <p>We received a request to reset the password for your AWS SBGL-LGU Community Hub account.</p>
            <p>Click the secure button below to set a new password. This link is time-limited and valid for 1 hour:</p>
            """,
            action_url=reset_url,
            action_label="Reset My Password"
        )
        text = f"Hello {recipient_name},\n\nPassword reset link:\n{reset_url}\n\nValid for 1 hour.\n\nAWS SBGL-LGU"

    elif event_type == "password_changed":
        subject = "Security Notice: Password Changed — AWS Community Hub"
        html = _base_html_layout(
            subject,
            f"""
            <h2 style="color: #ffffff; font-size: 20px; margin-top: 0; margin-bottom: 16px;">Password Successfully Changed</h2>
            <p>Hello <strong>{recipient_name}</strong>,</p>
            <p>The password for your AWS Community Hub account was recently changed.</p>
            <p>If you made this change, no further action is required. If you did not make this change, please immediately alert an administrator.</p>
            """,
            action_url=f"{portal_url}/login",
            action_label="Sign In"
        )
        text = f"Hello {recipient_name},\n\nYour password has been changed. If you did not do this, alert an administrator immediately.\n\nAWS SBGL-LGU"

    elif event_type == "badge_awarded":
        badge_title = data.get("badge_title", "Achievement Badge")
        domain_name = data.get("domain_name", "Technical Track")
        verification_id = data.get("verification_id", "")
        canva_url = data.get("canva_url")
        subject = f"🏆 Congratulations! You Earned: {badge_title}"
        verify_url = f"{portal_url}/dashboard"
        canva_section = f"""
            <div style="background-color: #1a1a1a; border: 1px dashed #f4c453; border-radius: 8px; padding: 14px; margin: 16px 0; text-align: center;">
                <p style="margin: 0 0 8px 0; color: #ffffff; font-size: 13px; font-weight: 600;">🎨 Your Personalized Certificate & Reward Design is Ready!</p>
                <a href="{canva_url}" target="_blank" style="display: inline-block; background-color: #f4c453; color: #000000; font-weight: 700; font-size: 12px; padding: 8px 16px; border-radius: 6px; text-decoration: none;">Open in Canva & Upload Your Picture</a>
            </div>
        """ if canva_url else ""

        html = _base_html_layout(
            subject,
            f"""
            <div style="text-align: center; margin-bottom: 20px;">
                <span style="font-size: 40px;">🏆</span>
                <h2 style="color: #ffffff; font-size: 22px; margin: 10px 0 6px 0;">Official Achievement Recognition</h2>
                <p style="color: #f4c453; font-size: 14px; margin: 0; font-weight: 600;">{domain_name} Track • Phase 1 Week 1</p>
            </div>
            <p>Hello <strong>{recipient_name}</strong>,</p>
            <p>Congratulations! In recognition of your rigorous milestone deliverables and technical evaluations, you have been awarded:</p>
            <div style="background-color: #10141e; border: 1px solid #1f2737; border-radius: 8px; padding: 18px; margin: 20px 0; text-align: center;">
                <h3 style="margin: 0 0 6px 0; color: #f4c453; font-size: 18px; font-weight: 700;">{badge_title}</h3>
                <p style="margin: 0; color: #94a3b8; font-size: 12px;">Issued by AWS Student Builder Group — Lahore Garrison University</p>
                <div style="margin-top: 12px; display: inline-block; background-color: #1f2737; padding: 4px 12px; border-radius: 4px; font-family: monospace; font-size: 11px; color: #ffffff;">
                    Verification ID: {verification_id}
                </div>
            </div>
            {canva_section}
            <p>Open your student dashboard to view and download your verified badge profile.</p>
            """,
            action_url=verify_url,
            action_label="View My Badges"
        )
        text = f"Congratulations {recipient_name}!\nYou have been awarded the {badge_title} ({domain_name}).\nVerification ID: {verification_id}\n\nAWS SBGL-LGU"

    else:
        # Generic notification template
        subject = data.get("subject", "Notification from AWS Community Hub")
        html = _base_html_layout(
            subject,
            f"""
            <h2 style="color: #ffffff; font-size: 20px; margin-top: 0; margin-bottom: 16px;">{subject}</h2>
            <p>Hello <strong>{recipient_name}</strong>,</p>
            <p>{data.get('message', 'You have a new update in the AWS SBGL-LGU Community Hub.')}</p>
            """,
            action_url=portal_url,
            action_label="Open Portal"
        )
        text = f"Hello {recipient_name},\n\n{data.get('message', '')}\n\n{portal_url}\n\nAWS SBGL-LGU"

    return subject, html, text

