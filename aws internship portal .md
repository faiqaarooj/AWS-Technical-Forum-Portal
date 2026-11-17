# SEC-01: Authentication & Session Security

**Project:** AWS SBGL-LGU Community Hub  
**Document Type:** Software Requirements Specification / Security PRD  
**Document ID:** SEC-01  
**Version:** 1.0  
**Priority:** Critical  
**Status:** Development Specification  
**Parent Document:** AWS Community Hub PRD v1.1

---

# 1. Purpose

This document defines the complete authentication and session security requirements for the AWS SBGL-LGU Community Hub.

The objective is to ensure that only legitimate, authenticated users can access the application and that user sessions remain protected throughout their lifecycle.

The system must support two primary user categories:

- Admin
- Student

Every user must have an individual account. Shared accounts are prohibited.

Authentication must be handled through Firebase Authentication, while the FastAPI backend remains responsible for verifying user identity and enforcing access to protected resources.

**Core principle:** Authentication establishes WHO the user is. Authorization determines WHAT the user is allowed to do. This PRD covers authentication and session security; authorization requirements are specified separately in SEC-02.

# 2. Technology Constraints

The implementation must follow the existing project architecture.

| Component | Technology |
|---|---|
| Frontend | React + Vite |
| Backend | Python + FastAPI |
| Authentication | Firebase Authentication |
| Database | PostgreSQL |
| ORM | SQLAlchemy |
| Migrations | Alembic |
| Communication | HTTPS REST API |

Do not introduce a second authentication provider, custom JWT issuer, or separate authentication microservice.

Firebase Authentication is the identity provider. PostgreSQL stores application-level user records and their relationship with Firebase identities.

# 3. Scope

## 3.1 Included

- User login and logout.
- Firebase identity verification.
- Secure session/token management.
- Authentication state management.
- Protected frontend routes.
- Protected backend endpoints.
- Session expiration handling.
- Token refresh handling.
- Account disabled-state handling.
- Authentication error handling.
- Authentication event logging.
- Secure handling of authentication credentials.

## 3.2 Excluded

The following will have their own dedicated specifications:

- Student invitation and activation: SEC-03.
- Password reset workflows: SEC-03.
- Role-based access control: SEC-02.
- API rate limiting: SEC-06.
- Input validation: SEC-04.
- Audit logging framework: SEC-08.

These exclusions do not mean those features can be ignored. They must be implemented according to their respective specifications.

# 4. User Requirements

## 4.1 Admin

An admin must be able to:

- Access the login page.
- Authenticate using an authorized account.
- Access the admin dashboard after successful authentication.
- Log out securely.
- Be denied access if the account is disabled.

An admin must not be able to bypass authentication by directly opening an admin URL.

## 4.2 Student

A student must be able to:

- Access the login page.
- Authenticate using their registered account.
- Access the student dashboard.
- Maintain an authenticated session.
- Log out securely.
- Be redirected to login when their session expires.
- Be denied access when their account is disabled.

Students must not be able to authenticate using accounts that have not completed the required activation process.

# 5. Authentication Architecture

The authentication process must follow this architecture:

1. The user enters their credentials on the React login page.
2. Firebase Authentication validates the credentials.
3. Firebase returns an authentication result and ID token.
4. The frontend obtains the ID token through the Firebase SDK.
5. The frontend sends the token to the FastAPI backend using the Authorization header.
6. FastAPI verifies the token using the Firebase Admin SDK.
7. The backend retrieves the corresponding application user record from PostgreSQL.
8. The backend checks that the account is active.
9. If all checks succeed, the request is authenticated.
10. The backend returns the requested protected resource.

**Important:** The frontend must never be treated as the authority for authentication.

The backend must independently verify every protected request.

## 5.1 Token verification

The backend must verify:

- Token signature.
- Token expiration.
- Firebase project audience.
- Token issuer.
- Firebase user identifier (UID).
- Token validity and revocation status according to the security policy.

Use the official Firebase Admin SDK verification functionality.

Never manually decode a JWT and treat the decoded information as proof of authentication.

## 5.2 Token transmission

The frontend must send tokens using:

`Authorization: Bearer <Firebase_ID_Token>`

Requirements:

- HTTPS must be mandatory in production.
- Tokens must never appear in URL query parameters.
- Tokens must not be included in application logs.
- Tokens must not be exposed in error messages.
- The backend must reject malformed or missing tokens.

## 5.3 Token storage

Use the Firebase SDK's supported authentication persistence mechanism.

Requirements:

- Do not manually store authentication tokens in localStorage.
- Do not create custom token-storage mechanisms.
- Use session persistence by default for this student portal.
- Handle browser reloads and authentication-state restoration through the Firebase SDK.
- Never expose Firebase Admin SDK credentials to the frontend.

If persistence behaviour is changed later, the security implications must be reviewed.

# 6. Functional Requirements

## FR-01: Login

The system must provide a dedicated login interface.

Required behaviour:

1. User enters email.
2. User enters password.
3. User submits the login form.
4. Frontend validates required fields.
5. Firebase Authentication processes the credentials.
6. Backend verifies the resulting identity before granting access to protected data.
7. User is redirected to the appropriate dashboard.

Acceptance criteria:

- Valid active users can log in.
- Incorrect credentials are rejected.
- Empty fields cannot be submitted.
- Invalid authentication responses are handled safely.
- Disabled accounts cannot access protected resources.
- Unactivated accounts cannot access protected resources.

## FR-02: Authentication State

The application must maintain a reliable authentication state.

Supported states:

- Unauthenticated
- Authenticating
- Authenticated
- Session Expired
- Account Disabled
- Authentication Error

Requirements:

- Display appropriate loading states.
- Prevent protected content from rendering before authentication is established.
- Restore authentication state after a browser refresh using Firebase SDK.
- Handle unexpected token expiration.
- Prevent duplicate authentication requests caused by repeated state changes.

## FR-03: Protected Routes

All protected frontend routes must require an authenticated user.

Requirements:

- Unauthenticated users must be redirected to login.
- Authenticated users must not unnecessarily return to login.
- Protected dashboard content must not briefly appear before authentication checks finish.
- Route guards must not be considered a replacement for backend authorization.
- Direct URL navigation must be handled correctly.

## FR-04: Backend Authentication Middleware

FastAPI must provide a reusable authentication dependency or middleware.

Every protected endpoint must use this mechanism.

Requirements:

- Verify Firebase identity.
- Reject missing tokens.
- Reject invalid tokens.
- Reject expired tokens.
- Reject revoked tokens when revocation checking is required.
- Confirm the corresponding PostgreSQL user record exists.
- Confirm the account is Active.
- Attach verified user context to the request.

Never trust a user ID, email address, role, or account status supplied independently by the frontend.

## FR-05: Logout

Logout must terminate the user's active application session.

Requirements:

- Sign out through Firebase Authentication SDK.
- Clear authentication-related frontend state.
- Clear protected cached user data.
- Redirect the user to login.
- Prevent access to protected application screens after logout.
- Do not retain authentication tokens in custom application storage.

A normal logout must not automatically disable the user's account.

Account-wide session revocation must be handled separately when an admin disables an account or a security incident requires it.

## FR-06: Session Expiration

The system must handle expired authentication tokens gracefully.

Requirements:

- Firebase SDK manages normal ID-token refresh.
- Backend independently verifies every token.
- Expired tokens must not grant access.
- Failed refresh operations must transition the frontend to an unauthenticated state.
- The user must receive a clear message asking them to sign in again.
- Pending user work must not be silently discarded where recovery is possible.

## FR-07: Disabled Account

The backend must check account status against PostgreSQL.

If the account is Disabled:

- Reject protected API requests.
- Do not return protected user information.
- Do not permit access through an already-open dashboard.
- Clear the frontend's authenticated state.
- Display an appropriate account-disabled message.

If an account is disabled while a session is active, the backend must reject the next protected request. The frontend must respond by clearing its session state.

Do not rely exclusively on the Firebase token's existence to determine whether an account is active.

# 7. Database Requirements

The existing User entity must support authentication.

Recommended fields:

| Field | Type | Description |
|---|---|---|
| id | UUID | Internal primary key |
| auth_uid | VARCHAR | Firebase UID |
| email | VARCHAR | Registered email |
| account_status | ENUM | Pending, Active, Disabled |
| created_at | TIMESTAMP | Account creation |
| updated_at | TIMESTAMP | Last record update |
| last_login | TIMESTAMP | Last successful login |

Database constraints:

- `id` must be the primary key.
- `auth_uid` must be unique.
- Email must have an appropriate uniqueness constraint.
- Email comparison must be handled consistently.
- Required fields cannot be null.
- Foreign-key relationships must be maintained.

Do not store:

- Plaintext passwords.
- Firebase private keys.
- Authentication tokens.
- Password reset secrets.

Firebase remains responsible for password management.

# 8. Security Requirements

## SR-01: Credential Protection

- Passwords must only be processed by Firebase Authentication.
- Passwords must never be stored in PostgreSQL.
- Passwords must never be written to application logs.
- Authentication credentials must not appear in URLs.
- Sensitive authentication information must not be exposed in frontend error messages.

## SR-02: Token Validation

- All protected backend endpoints must verify authentication.
- Invalid JWT signatures must be rejected.
- Expired tokens must be rejected.
- Incorrect issuer or audience must be rejected.
- Tokens from another Firebase project must be rejected.
- Revoked tokens must be rejected according to the defined revocation policy.

## SR-03: Account Status Enforcement

- Backend must verify the account status on protected requests.
- Disabled accounts must immediately lose application-level access on their next request.
- Frontend account status must never override database account status.

## SR-04: Transport Security

- Production must use HTTPS.
- HTTP traffic must redirect to HTTPS or be rejected.
- Secure headers must be configured.
- CORS must allow only explicitly approved frontend origins.
- Wildcard origins must not be used with credentialed requests.

## SR-05: Error Handling

Authentication failures must not reveal:

- Whether a specific email is registered.
- Internal Firebase configuration.
- Database details.
- Authentication secrets.
- Stack traces.
- Private system information.

Use safe, consistent user-facing messages.

## SR-06: Authentication Abuse Protection

Authentication endpoints must be protected against repeated automated attempts.

Rate limiting, abuse monitoring and account-protection controls must be implemented according to SEC-06.

Do not build a separate, conflicting rate-limiting implementation inside this module.

# 9. Error Scenarios

| Scenario | Expected behaviour |
|---|---|
| Incorrect password | Reject login safely |
| Unknown account | Display generic authentication failure |
| Missing token | Return HTTP 401 |
| Invalid token | Return HTTP 401 |
| Expired token | Return HTTP 401 |
| Revoked token | Reject authentication |
| Disabled account | Reject protected request |
| Missing database user | Reject access and log the security event |
| Firebase unavailable | Display service-unavailable message |
| Network failure | Display retry option |
| Token refresh failure | Clear authenticated state |
| Unauthorized direct URL | Redirect to login |
| Backend authentication failure | Never return protected content |

HTTP status codes must be used consistently:

- 401: Unauthenticated or invalid authentication.
- 403: Authenticated but not permitted to perform an action.
- 429: Rate limit exceeded.
- 503: Required authentication service unavailable.

# 10. Non-Functional Requirements

## Performance

- Authentication verification must not introduce unnecessary database queries.
- User context retrieval should be efficient.
- Authentication state changes must not trigger excessive API requests.
- Backend verification must remain reliable under concurrent user activity.

## Reliability

- Firebase service failures must be handled gracefully.
- Authentication failures must not expose protected data.
- Database connectivity failures must fail closed.
- The system must not grant access when authentication verification cannot be completed.

## Maintainability

- Authentication logic must be centralized.
- Do not duplicate token verification across individual API routes.
- Use reusable backend dependencies.
- Keep authentication configuration separate from business logic.
- Use environment variables for project configuration.

## Scalability

- The authentication implementation must support increasing numbers of student accounts.
- Authentication must not depend on in-memory user sessions maintained by one backend instance.
- The architecture must remain compatible with the existing single modular backend.

# 11. Logging and Monitoring

Record security-relevant authentication events.

Examples:

- Successful login.
- Failed login.
- Logout.
- Invalid token.
- Expired token.
- Disabled account access attempt.
- Revoked token rejection.
- Firebase verification failure.

Log fields should include:

- Event type.
- Timestamp.
- User ID when safely established.
- Outcome.
- Relevant request identifier.

Never log:

- Passwords.
- Raw Firebase ID tokens.
- Refresh tokens.
- Private keys.
- Password reset codes.

Detailed audit-log requirements are defined in SEC-08.

# 12. Testing Requirements

The implementation must pass all the following tests before this module is considered complete.

## A. Functional tests

- [ ] Active admin can authenticate.
- [ ] Active student can authenticate.
- [ ] Invalid credentials are rejected.
- [ ] Logout works correctly.
- [ ] Authentication state survives a page reload according to configured persistence.
- [ ] Expired sessions are handled correctly.
- [ ] Disabled accounts cannot access protected resources.

## B. Security tests

- [ ] API request without a token is rejected.
- [ ] Malformed JWT is rejected.
- [ ] JWT with an invalid signature is rejected.
- [ ] Expired JWT is rejected.
- [ ] Token with incorrect audience is rejected.
- [ ] Token from another Firebase project is rejected.
- [ ] Revoked token is rejected when revocation checking applies.
- [ ] Disabled user cannot access an existing protected session.
- [ ] User cannot access protected content by directly entering a dashboard URL.
- [ ] Authentication credentials do not appear in application logs.
- [ ] Authentication secrets are not exposed in frontend bundles.

## C. Failure tests

- [ ] Firebase service unavailable.
- [ ] PostgreSQL unavailable.
- [ ] Network interruption during login.
- [ ] Token refresh failure.
- [ ] Browser refresh during an authenticated session.
- [ ] Account disabled during an active session.

# 13. Acceptance Criteria

SEC-01 is complete only when:

1. Firebase Authentication is correctly integrated.
2. Admin and Student accounts can authenticate.
3. FastAPI independently verifies Firebase ID tokens.
4. Protected backend routes reject unauthenticated requests.
5. Account status is checked against PostgreSQL.
6. Disabled accounts cannot continue using protected functionality.
7. Token refresh and expiration are handled correctly.
8. Logout clears authenticated application state.
9. Sensitive credentials are never stored in plaintext or logged.
10. All mandatory security and functional tests pass.

A working login screen alone does not constitute completion.

# 14. Implementation Restrictions

The coding agent and development team MUST follow these rules:

1. Do not replace Firebase Authentication with custom authentication.
2. Do not store passwords in PostgreSQL.
3. Do not implement custom JWT signing for user authentication.
4. Do not trust frontend authentication state.
5. Do not trust user roles or IDs supplied by the client.
6. Do not bypass backend authentication checks for convenience.
7. Do not expose Firebase Admin SDK credentials to the frontend.
8. Do not disable token verification to resolve development errors.
9. Do not return protected data when Firebase or database verification fails.
10. Do not modify unrelated application modules while implementing this PRD.
11. Do not silently change the existing database architecture.
12. Do not mark this module complete without running its required tests.

# 15. Agent Execution Instructions

These instructions apply whenever a coding agent works on SEC-01.

Before implementation:

1. Read the master AWS Community Hub PRD.
2. Read this entire SEC-01 document.
3. Inspect the existing repository structure.
4. Identify existing authentication and database implementations.
5. Identify existing dependencies and environment configuration.
6. Report conflicts between the existing implementation and this specification.
7. Prepare an implementation plan before making structural changes.

During implementation:

1. Follow the existing project architecture.
2. Reuse existing components where appropriate.
3. Centralize authentication verification.
4. Keep frontend and backend responsibilities separate.
5. Preserve existing working functionality.
6. Never introduce hardcoded credentials.
7. Never silently remove existing features.

After implementation:

1. Run relevant backend tests.
2. Run relevant frontend tests.
3. Run authentication security tests.
4. Check that protected endpoints reject unauthorized requests.
5. Report all completed requirements.
6. Report failed tests and unresolved issues.
7. Document any deviations from this PRD.
8. Do not claim completion if mandatory acceptance criteria remain unmet.

**Conflict resolution:** If the repository, master PRD and this specification disagree, do not silently choose one. Identify the conflict and request clarification before making a security-sensitive architectural change.

# 16. Definition of Done

The module is considered DONE only when:

- All mandatory functional requirements are implemented.
- All mandatory security requirements are implemented.
- All acceptance criteria pass.
- No known critical or high-severity authentication vulnerabilities remain.
- Implementation and tests are documented.
- No existing functionality has been broken.
- The project owner has reviewed the implementation.

---

**End of SEC-01**

**Next document:** SEC-02 — Role-Based Access Control (RBAC) and Backend Authorization.

**Project principle:** Security must be enforced by the backend, verified through tests, and never assumed merely because the frontend hides a feature.