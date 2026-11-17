# SEC-02: Role-Based Access Control (RBAC) & Backend Authorization

**Project:** AWS SBGL-LGU Community Hub\
**Document type:** Software Requirements Specification / Security PRD\
**Document ID:** SEC-02\
**Version:** 1.0\
**Priority:** Critical\
**Status:** Development Specification\
**Parent document:** AWS Community Hub PRD v1.1\
**Related document:** SEC-01 --- Authentication & Session Security

------------------------------------------------------------------------

## 1. Purpose

This document defines how the AWS SBGL-LGU Community Hub decides whether
an authenticated user is allowed to perform a specific action on a
specific resource.

Authentication answers **who the user is**. Authorization answers **what
that user may do**.

The system must enforce authorization on the backend for every protected
operation. Hiding buttons, menus, pages, or links in React is not a
security control and must never be treated as sufficient authorization.

The primary security objective is to prevent students from accessing or
modifying administrative functions, other students' private information,
or resources outside their permitted assignments and teams.

## 2. Product and architecture context

The existing product specification defines:

-   One React + Vite frontend.
-   One Python + FastAPI backend.
-   PostgreSQL as the application database.
-   SQLAlchemy and Alembic for database access and migrations.
-   Firebase Authentication for identity verification.
-   Two primary application roles: `Admin` and `Student`.

The backend is the authoritative enforcement point. PostgreSQL is the
source of truth for application roles, account status, team membership,
task assignments, and resource relationships.

Do not introduce a separate authorization service, microservices
architecture, or a new identity provider for this feature.

## 3. Scope

### 3.1 Included

-   Admin and Student role definitions.
-   Permission matrix.
-   Backend authorization for protected API operations.
-   Resource-level and object-level access checks.
-   Student ownership and team-membership checks.
-   Protection against Insecure Direct Object Reference (IDOR).
-   Protection against privilege escalation.
-   Authorization of task and submission operations.
-   Authorization-aware database queries.
-   Consistent authorization errors.
-   Authorization test requirements.

### 3.2 Excluded

The following are specified separately:

-   Identity verification and session lifecycle: SEC-01.
-   Invitation and password-reset security: SEC-03.
-   Input validation and injection prevention: SEC-04.
-   File upload and download security: SEC-05.
-   API rate limiting: SEC-06.
-   Audit logging: SEC-08.

These exclusions do not permit implementation to bypass the related
controls.

## 4. Definitions

  -----------------------------------------------------------------------
  Term                                Meaning
  ----------------------------------- -----------------------------------
  Authentication                      Establishing the identity of the
                                      requester

  Authorization                       Determining whether the requester
                                      may perform an action

  RBAC                                Role-Based Access Control

  Resource                            An application object such as a
                                      student, task, team, or submission

  Resource ownership                  The user or group to which a
                                      resource belongs

  Object-level authorization          Checking permission for the exact
                                      resource being accessed

  IDOR                                Insecure Direct Object Reference;
                                      accessing another resource by
                                      changing an identifier

  Least privilege                     Giving users only the permissions
                                      required for their responsibilities
  -----------------------------------------------------------------------

## 5. Roles and trust boundaries

### 5.1 Admin

An Admin is authorized to manage community operations within the
permissions defined by this product.

Admin capabilities include:

-   Managing student records and account status.
-   Creating teams and managing team membership.
-   Assigning community roles and responsibilities.
-   Creating and assigning tasks.
-   Reviewing submissions and providing feedback.
-   Publishing announcements and managing events.
-   Viewing operational dashboards and basic analytics.

An Admin role must not be inferred from a request body, URL parameter,
frontend state, or user-editable profile field.

### 5.2 Student

A Student is an individual community member.

Student capabilities include:

-   Viewing and updating permitted fields of their own profile.
-   Viewing tasks assigned to them or to a team they belong to.
-   Submitting work for tasks they are authorized to complete.
-   Viewing their own submission history and feedback.
-   Viewing information explicitly published to them or their team.
-   Viewing permitted team information.

Students must not manage other students' accounts, assign roles, create
administrative tasks, review submissions, or publish administrative
content.

### 5.3 No implicit elevated roles

Team lead, technical lead, marketing lead, or other community
responsibilities must not automatically grant administrative
permissions.

If the product later requires additional application roles, their
permissions must be explicitly specified, reviewed, and tested. Do not
silently treat a community title as an authorization role.

## 6. Authorization principles

The implementation must follow these principles:

1.  **Deny by default:** An action is denied unless an explicit rule
    allows it.
2.  **Backend enforcement:** Every protected backend operation performs
    authorization checks.
3.  **Least privilege:** Users receive only the access required for
    their role and assignments.
4.  **Object-level checks:** Access is checked against the actual
    database resource, not merely its ID.
5.  **Trusted identity:** The backend obtains the verified user identity
    through SEC-01.
6.  **Database-backed permissions:** Application role, account status,
    and membership are read from trusted server-side records.
7.  **No client authority:** Never trust role, user ID, team ID,
    ownership, or permission claims supplied by the frontend without
    server-side verification.
8.  **Consistent enforcement:** Equivalent operations must apply
    equivalent authorization rules across API routes.
9.  **Fail closed:** If the backend cannot determine the user's
    permissions or resource relationship, it must not grant access.
10. **Separation of duties:** Students cannot approve or review their
    own submissions.

## 7. Permission matrix

The following matrix defines the MVP baseline. "Own" means the
authenticated student's own record. "Assigned" means a task or resource
explicitly assigned to that student or an authorized team.

  --------------------------------------------------------------------------
  Capability                                 Admin                   Student
  ---------------------- ------------------------- -------------------------
  View own profile                             Yes                       Yes

  Edit permitted own                           Yes                       Yes
  profile fields                                   

  View all student                             Yes                        No
  records                                          

  Create student                               Yes                        No
  records/invitations                              

  Edit other student                           Yes                        No
  records                                          

  Deactivate student                           Yes                        No
  accounts                                         

  Assign students to                           Yes                        No
  teams                                            

  Create and manage                            Yes                        No
  teams                                            

  View authorized team                         Yes                       Yes
  information                                      

  View all tasks                               Yes                        No

  Create tasks                                 Yes                        No

  Edit tasks                                   Yes                        No

  Assign tasks                                 Yes                        No

  View assigned tasks                          Yes                       Yes

  Change permitted task                  As needed       Assigned tasks only
  progress state                                   

  Submit work                 Optional, if enabled       Assigned tasks only

  View all submissions                         Yes                        No

  View own submissions                         Yes                       Yes

  View authorized shared                       Yes Yes, subject to team-task
  team submissions                                                    policy

  Review submissions                           Yes                        No

  Approve submissions                          Yes                        No

  Request revisions                            Yes                        No

  Publish announcements                        Yes                        No

  Manage events                                Yes                        No

  View published                               Yes                       Yes
  announcements/events                             

  View admin analytics                         Yes                        No

  Manage roles and                Controlled admin                        No
  permissions                            operation 

  View audit logs            Authorized admin only                        No
  --------------------------------------------------------------------------

**Important:** The parent PRD identifies the team-task submission policy
as an open decision. The recommended MVP default is one shared team
submission by a designated member. Confirm this policy before
implementing team submission authorization. Do not assume it has been
finalized.

## 8. Functional requirements

### FR-01: Resolve the authenticated application user

For every protected request, the backend must:

1.  Verify the Firebase ID token according to SEC-01.
2.  Obtain the verified Firebase UID from the verified token.
3.  Find the corresponding application user record in PostgreSQL.
4.  Check that the account is active.
5.  Load the user's application role and relevant relationships from
    trusted database records.
6.  Build a server-side authorization context for the request.

The backend must not accept an arbitrary user ID or role from the client
as proof of identity or permission.

If the user record is missing, disabled, or cannot be reliably loaded,
access must be denied.

### FR-02: Enforce permissions on every protected endpoint

Every protected endpoint must declare and enforce its authorization
requirements.

Requirements:

-   Use reusable FastAPI dependencies or centralized authorization
    services.
-   Apply authorization to read, create, update, delete, download,
    approve, publish, and administrative actions.
-   Do not rely on frontend route guards.
-   Do not rely on hidden or disabled buttons.
-   Do not leave an endpoint unprotected because it is currently called
    only by an admin screen.
-   Review newly added endpoints for authorization before merging.

### FR-03: Protect student records

Students may:

-   Read their own permitted profile information.
-   Update only explicitly permitted profile fields.

Students may not:

-   Read another student's private profile.
-   Change another student's name, email, student ID, team, role, or
    account status.
-   Assign themselves an Admin role.
-   Change their own account status.
-   Change their own team assignment through a client request unless a
    separately approved workflow explicitly permits it.

Admins may manage student records according to the parent PRD.

### FR-04: Protect team resources

Students may view only team information permitted by the product's
privacy rules.

The backend must verify current team membership before allowing access
to team-restricted resources.

Requirements:

-   Do not trust a `team_id` supplied by the client.
-   Resolve membership from PostgreSQL.
-   Check membership for every team-scoped read or write operation.
-   A removed member must no longer access restricted team resources on
    subsequent requests.
-   A student must not add themselves to another team by modifying a
    request.
-   A student must not add or remove other team members.

Team membership must be checked against current database state, not
stale frontend data.

### FR-05: Protect task resources

Students may view a task only when it is assigned to them individually
or to a team of which they are an authorized member, subject to the
task's visibility policy.

Students may not:

-   View unrelated private tasks by changing a task ID.
-   Create or assign tasks.
-   Change task ownership or assignment.
-   Change priority, instructions, deadline, or assignment scope.
-   Modify administrative task fields through a crafted request.

If students are allowed to update task progress, the backend must accept
only the specific student-editable fields and valid state transitions.
Students must not be allowed to set a task to `Approved` or otherwise
perform an admin-only review action.

### FR-06: Protect submissions and reviews

Students may:

-   Submit work for tasks assigned to them or their authorized team.
-   View their own submission history.
-   View authorized shared team submissions when the team-task policy
    permits it.
-   View feedback associated with submissions they are allowed to
    access.
-   Resubmit when a revision has been requested and the task workflow
    permits resubmission.

Students may not:

-   View another student's private submission.
-   Modify another student's submission.
-   Change the submitter identity.
-   Change review decisions.
-   Approve their own submission.
-   Alter reviewer identity or review timestamps.
-   Delete or overwrite prior submission versions in a way that destroys
    review history.

Admins may review submissions according to the task workflow.

### FR-07: Protect announcements and events

Only authorized admins may create, edit, publish, archive, or delete
announcements and events.

Students may view only published information intended for them or their
teams.

Draft, archived, or restricted announcements must not be exposed through
direct API requests unless an explicit permission allows it.

### FR-08: Protect dashboards and analytics

The backend must return dashboard data according to the authenticated
user's permissions.

Admin dashboard data may include community-wide operational metrics.

Student dashboard data must be limited to:

-   The student's assigned tasks.
-   Relevant deadlines and statuses.
-   Their own submission and review information.
-   Authorized team information.
-   Announcements and events intended for them.

Do not fetch all community records and rely on the frontend to hide
unauthorized rows.

## 9. Object-level authorization and IDOR prevention

Every endpoint that accepts a resource identifier must verify access to
the referenced resource.

Examples include:

-   `/api/students/{student_id}`
-   `/api/teams/{team_id}`
-   `/api/tasks/{task_id}`
-   `/api/submissions/{submission_id}`
-   `/api/events/{event_id}`

The exact routes may differ, but the security requirement applies to
every equivalent operation.

### Required behaviour

1.  Authenticate the requester.
2.  Retrieve the target resource using a server-side query.
3.  Determine the resource's owner, assignment, team, audience, or other
    relevant relationship.
4.  Check whether the requester's current role and relationships permit
    the action.
5.  Perform the operation only after authorization succeeds.

Where practical, use authorization-scoped database queries rather than
fetching unrestricted objects and checking only in the frontend.

### Example attack

A student is authorized to view submission `SUB-100`.

The student changes the request to `SUB-101`, which belongs to another
student.

Expected result:

-   The backend must not return `SUB-101`.
-   The backend must not reveal its private contents.
-   The request must be denied using a consistent response policy.
-   The attempt may be recorded as a security event without logging
    sensitive content.

Use a consistent not-found or forbidden response policy for inaccessible
object identifiers. Avoid revealing whether a private resource exists
when that disclosure is unnecessary.

## 10. Privilege escalation prevention

The backend must reject attempts to change authorization-related fields
through ordinary student operations.

Protected fields include, at minimum:

-   Application role.
-   Account status.
-   Firebase UID.
-   Student ID.
-   Team assignment.
-   Permission set.
-   Administrative ownership fields.
-   Reviewer identity.
-   Submission approval state.

Use explicit request schemas and allowlists for fields that each
operation may update.

Do not bind arbitrary JSON request bodies directly to database models.

A student request containing fields such as `role: "Admin"` or
`account_status: "Active"` must not modify those fields.

## 11. API authorization design

### 11.1 Centralized authorization

Create reusable backend authorization components, for example:

-   `get_current_user`
-   `require_active_user`
-   `require_admin`
-   `require_student`
-   `authorize_student_resource`
-   `authorize_team_resource`
-   `authorize_task_access`
-   `authorize_submission_access`

These are illustrative names. Follow the repository's existing naming
conventions and avoid duplicate implementations.

### 11.2 Route-level and object-level checks

Both checks may be required:

-   Route-level check: Is this role allowed to use this operation?
-   Object-level check: Is this user allowed to access this specific
    resource?

Passing a role check does not automatically grant access to every
object.

### 11.3 Request data

The backend must derive the requester identity from verified
authentication context.

The client may provide a target resource ID, but the backend must
independently resolve the resource and verify access.

Never authorize based only on:

-   A client-supplied `user_id`.
-   A client-supplied `role`.
-   A client-supplied `team_id`.
-   A hidden frontend control.
-   A URL being difficult to guess.

## 12. Authorization decision table

  Request condition                                    Expected result
  ---------------------------------------------------- ------------------
  No valid authentication                              401 Unauthorized
  Authenticated but inactive account                   Deny access
  Student calls admin-only endpoint                    403 Forbidden
  Student accesses own permitted profile               Allow
  Student accesses another student's private profile   Deny
  Student accesses assigned task                       Allow
  Student accesses unrelated private task              Deny
  Student accesses authorized team task                Allow
  Student accesses another team's private task         Deny
  Student attempts to approve submission               403 Forbidden
  Student attempts to modify their role                Deny
  Admin performs an authorized operation               Allow
  Resource does not exist                              404 Not Found
  Authorization relationship cannot be verified        Deny access

Use HTTP status codes consistently. A response must not contain private
resource data when access is denied.

## 13. Database and data-model requirements

The existing parent PRD defines the core entities:

-   User
-   StudentProfile
-   Team
-   Role
-   Task
-   TaskAssignment
-   Submission
-   Review
-   Announcement
-   Event

The implementation must preserve the relationships needed for
authorization.

Requirements:

-   User records must have a stable internal identifier.
-   Firebase UID must map to the correct application user.
-   Application role must be stored and controlled server-side.
-   Team membership must be represented by reliable database
    relationships.
-   Task assignments must identify the assigned user or team.
-   Submissions must retain their submitter and task relationships.
-   Reviews must retain reviewer identity.
-   Foreign keys and uniqueness constraints must protect data integrity.
-   Queries must use appropriate indexes for user, team, task, and
    assignment lookups.

If the current schema supports only one team per student but the product
later needs multiple teams, treat that as a schema change requiring an
explicit migration and updated requirements. Do not silently redesign
the data model during an unrelated task.

## 14. Security and privacy requirements

-   Enforce authorization on every protected backend operation.
-   Apply least privilege.
-   Deny access by default.
-   Prevent IDOR and privilege escalation.
-   Do not expose private data through dashboard aggregation endpoints.
-   Do not expose private data through search, filters, exports, or
    nested API responses.
-   Recheck current team membership and account status for protected
    requests.
-   Do not rely on untrusted cached frontend permissions.
-   Avoid logging sensitive resource contents during authorization
    failures.
-   Keep administrative actions restricted to authorized accounts.

## 15. Non-functional requirements

### Reliability

-   Authorization must fail closed.
-   Database or permission lookup failures must never grant access.
-   Permission checks must be consistent across API routes.

### Performance

-   Avoid unnecessary repeated database queries.
-   Use appropriate indexes and efficient relationship loading.
-   Do not sacrifice authorization correctness for performance.
-   Any caching of permissions must have a defined invalidation strategy
    and must not preserve revoked access.

### Maintainability

-   Centralize authorization rules.
-   Avoid scattered, inconsistent role checks.
-   Use typed request and response schemas.
-   Document permissions for new endpoints.
-   Keep authorization logic separate from unrelated business logic
    where practical.

### Scalability

-   Support increasing numbers of students, teams, tasks, and
    submissions.
-   Keep authorization compatible with the existing modular FastAPI
    application.
-   Do not introduce microservices or distributed authorization
    infrastructure for the MVP.

## 16. Testing requirements

All tests must run against backend authorization logic. Frontend-only
tests are insufficient.

### A. Role tests

-   [ ] Admin can access authorized administrative endpoints.
-   [ ] Student cannot access admin-only endpoints.
-   [ ] Missing or unknown application role is denied.
-   [ ] Changing frontend role state does not change backend
    permissions.
-   [ ] Student cannot assign themselves an Admin role.

### B. Student ownership tests

-   [ ] Student can view their own permitted profile.
-   [ ] Student cannot view another student's private profile.
-   [ ] Student can update permitted profile fields.
-   [ ] Student cannot change protected profile fields.
-   [ ] Student cannot change another student's profile.

### C. Team access tests

-   [ ] Current team member can access permitted team resources.
-   [ ] Non-member cannot access private team resources.
-   [ ] Removed member loses access.
-   [ ] Student cannot add themselves to a team.
-   [ ] Student cannot change another student's membership.

### D. Task access tests

-   [ ] Assigned student can view their task.
-   [ ] Authorized team member can view a team task.
-   [ ] Unassigned student cannot view a private task.
-   [ ] Student cannot create or assign tasks.
-   [ ] Student cannot modify protected task fields.
-   [ ] Student cannot change an admin-controlled task status.

### E. Submission and review tests

-   [ ] Student can submit work for an authorized task.
-   [ ] Student cannot submit for an unrelated task.
-   [ ] Student can view their own submission history.
-   [ ] Student cannot view another student's private submission.
-   [ ] Student cannot modify another student's submission.
-   [ ] Student cannot approve a submission.
-   [ ] Student cannot modify reviewer identity or review decisions.
-   [ ] Previous submission versions remain intact.

### F. IDOR and API manipulation tests

-   [ ] Changing a student ID does not expose another profile.
-   [ ] Changing a task ID does not expose an unrelated task.
-   [ ] Changing a team ID does not expose another team's private data.
-   [ ] Changing a submission ID does not expose another submission.
-   [ ] Direct API requests receive the same authorization enforcement
    as frontend requests.
-   [ ] Forged role, user ID, or team ID fields are ignored or rejected.
-   [ ] Nested API responses do not leak unauthorized related records.

### G. Failure tests

-   [ ] Database unavailable during permission lookup.
-   [ ] User record missing.
-   [ ] Team membership lookup fails.
-   [ ] Task assignment lookup fails.
-   [ ] Account becomes disabled during an active session.
-   [ ] Permission changes take effect without stale privileges.

## 17. Acceptance criteria

SEC-02 is complete only when:

1.  Admin and Student permissions are explicitly implemented.
2.  Every protected backend endpoint enforces authorization.
3.  Resource-level access checks are implemented.
4.  Students cannot access other students' private information.
5.  Students cannot access unrelated team or task resources.
6.  Students cannot perform administrative actions.
7.  Protected fields cannot be modified through crafted requests.
8.  IDOR and privilege-escalation tests pass.
9.  Authorization fails closed when required data cannot be verified.
10. The permission matrix matches actual backend behaviour.
11. All mandatory tests pass.
12. No known critical or high-severity authorization vulnerabilities
    remain.

A frontend that hides administrative buttons does not satisfy this
specification.

## 18. Implementation restrictions

The coding agent and development team MUST:

1.  Read the master PRD and SEC-01 before implementing SEC-02.
2.  Inspect the current repository and database schema before modifying
    them.
3.  Preserve the existing React, FastAPI, PostgreSQL, and Firebase
    architecture.
4.  Never trust frontend role or ownership values.
5.  Never rely on frontend route protection as the only security layer.
6.  Never expose unrestricted database records and filter them only in
    React.
7.  Never allow a student to modify protected authorization fields.
8.  Never treat community team titles as application admin roles.
9.  Never bypass authorization checks for development convenience.
10. Never silently change the permission matrix.
11. Avoid unrelated refactoring.
12. Run the required positive, negative, and security tests.

## 19. Agent execution instructions

### Before implementation

1.  Read `PRD/MASTER_PRD.md`.
2.  Read `PRD/SECURITY/SEC-01_AUTHENTICATION.md`.
3.  Read this entire document.
4.  Inspect existing authentication dependencies and API routes.
5.  Inspect the current User, StudentProfile, Team, Task,
    TaskAssignment, Submission, and Review models.
6.  Identify every protected endpoint and its required access rule.
7.  Identify conflicts between the current implementation and this
    specification.
8.  Present an implementation plan before security-sensitive structural
    changes.

### During implementation

1.  Centralize reusable authorization checks.
2.  Enforce route-level and object-level permissions.
3.  Use server-side database relationships.
4.  Use explicit request schemas and update allowlists.
5.  Preserve existing application behaviour where it is compatible with
    this specification.
6.  Add automated tests alongside implementation.
7.  Do not claim a permission is enforced until a backend test proves
    it.

### After implementation

1.  Run backend tests.
2.  Run relevant frontend tests.
3.  Run IDOR and privilege-escalation tests.
4.  Verify unauthorized API requests are rejected.
5.  Verify authorized users retain intended functionality.
6.  Report completed requirements and test results.
7.  Report unresolved issues and deviations.
8.  Do not mark the module complete while mandatory acceptance criteria
    fail.

### Conflict resolution

If the repository, master PRD, SEC-01, and SEC-02 disagree, identify the
exact conflict and request clarification before making a
security-sensitive architectural change. Do not silently select a
convenient interpretation.

## 20. Definition of Done

SEC-02 is done only when:

-   The permission matrix is implemented.
-   Backend authorization is enforced consistently.
-   Object-level authorization is tested.
-   IDOR and privilege-escalation scenarios are tested.
-   Student and Admin workflows work as specified.
-   No known critical or high-severity authorization vulnerabilities
    remain.
-   Automated tests pass.
-   Deviations are documented and reviewed.
-   The project owner has reviewed the implementation.

------------------------------------------------------------------------

## Next specification

**SEC-03 --- Invitation, Account Activation & Password Reset Security**

This document will define secure invitation tokens, activation expiry,
single-use links, resend behaviour, password reset flows, account
enumeration protection, and recovery edge cases.

**Project-wide principle:** No user may access a resource merely because
they know or can guess its identifier. Every protected operation must
verify both identity and permission on the backend.

------------------------------------------------------------------------

**End of SEC-02**
