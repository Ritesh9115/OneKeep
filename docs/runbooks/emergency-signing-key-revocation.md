# ONE KEEP — Runbook: Emergency Supabase Signing-Key Revocation (JWKS / ES256)

**Document Type:** Operational Security Runbook  
**Severity:** CRITICAL (P0 — Credential Compromise)  
**Applicability:** Production & Staging Backend Clusters  
**Target Audience:** DevOps, Platform Security, Site Reliability Engineers, Lead Backend Architect  

---

## 1. Overview & Problem Statement

ONE KEEP verifies Supabase Auth asymmetric JWTs (`ES256`) via JSON Web Key Sets (`/.well-known/jwks.json`). 

In the event that an identity provider signing key (`kid`) is suspected or confirmed compromised (e.g. private key leak, unauthorized token generation):
1. **Upstream CDN Latency**: Supabase Auth (GoTrue) serves the JWKS endpoint behind Cloudflare CDN caching headers (TTL up to 3600 seconds). Rotating the key in Supabase does NOT immediately revoke public verification on upstream edge caches.
2. **Client-Side Caching**: Client applications (including ONE KEEP's `jose.createRemoteJWKSet`) cache keys for up to `cacheMaxAge` (10 minutes = 600,000ms).
3. **Multi-Instance Distributed Architecture**: In production, ONE KEEP runs as multiple independent container instances (e.g. AWS ECS tasks or Kubernetes pods). In-memory denylist updates via `addRevokedKid()` are process-local to a single container and **do not** automatically propagate to peer containers without an orchestrated deployment.

This runbook defines the authoritative, multi-instance procedure to immediately block compromised keys platform-wide.

---

## 2. Emergency Response Protocol (Step-by-Step)

### Phase 1: Immediate Environment Denylist Configuration (Multi-Instance Propagation)

To guarantee that **100% of running backend instances** reject the compromised key:

1. **Identify Compromised Key ID**:
   - Extract the `kid` from the JWT header:
     ```bash
     echo "<SUSPECT_JWT_HEADER>" | base64 --decode | jq .kid
     ```
   - Example: `kid = "compromised-key-2026-xyz"`

2. **Update Environment Variable in Secret / Config Store**:
   - In AWS SSM Parameter Store / Secrets Manager / Kubernetes ConfigMap:
     ```text
     REVOKED_JWKS_KIDS="compromised-key-2026-xyz"
     ```
   - If multiple keys are revoked, use a comma-separated list:
     ```text
     REVOKED_JWKS_KIDS="compromised-key-1,compromised-key-2"
     ```

3. **Execute Immediate Rolling Restart / Force New Deployment**:
   - **AWS ECS**:
     ```bash
     aws ecs update-service --cluster onekeep-prod --service onekeep-backend-api --force-new-deployment
     ```
   - **Kubernetes**:
     ```bash
     kubectl rollout restart deployment/onekeep-backend-api -n production
     ```
   - **Verification Requirement**: Monitor rolling replacement to ensure all old pods terminate. Once replaced, every container boots with `revokedKeyIds = Set(REVOKED_JWKS_KIDS)` active before servicing any HTTP traffic.

---

### Phase 2: Upstream Supabase Identity Provider Key Rotation

Simultaneously with Phase 1:

1. In Supabase Dashboard > Project Settings > Authentication > Signing Keys:
   - Generate a new `ES256` signing key.
   - Set the new key as the active primary signing key.
   - Remove or disable the compromised key.
2. Purge upstream CDN cache for `/.well-known/jwks.json` if edge cache purge API is available.

---

### Phase 3: Invalidation of Active Application Device Sessions

A compromised signing key may have been used to create unauthorized device sessions in `public.auth_sessions`.

1. **Identify and Revoke Suspicious Sessions**:
   - Query sessions created during the suspected compromise window:
     ```sql
     -- Connect via migration/admin role (postgres)
     UPDATE public.auth_sessions
     SET is_revoked = true,
         revocation_reason = 'EMERGENCY_KEY_COMPROMISE'
     WHERE created_at >= '<COMPROMISE_WINDOW_START>'
       AND is_revoked = false;
     ```
2. For maximum caution during a severe compromise, invoke universal session invalidation:
   ```sql
   UPDATE public.auth_sessions
   SET is_revoked = true,
       revocation_reason = 'SECURITY_INCIDENT_GLOBAL_LOGOUT'
   WHERE is_revoked = false;
   ```
   *Note: This will require legitimate users to re-authenticate via Supabase Auth.*

---

## 3. Verification & Acceptance Checklist

Before declaring the incident resolved, verify the following on every active node:

- [ ] All running pods/tasks reflect the updated `REVOKED_JWKS_KIDS` environment variable.
- [ ] Attempting to access `GET /api/v1/auth/me` with a JWT signed by the revoked `kid` returns:
  ```json
  {
    "status": "error",
    "code": "TOKEN_INVALID",
    "message": "Signing key (kid: \"compromised-key-2026-xyz\") has been revoked by emergency security policy."
  }
  ```
- [ ] New valid logins signed by the new key succeed without interruption.
- [ ] Record incident report in `docs/decisions/` and notify compliance team.

