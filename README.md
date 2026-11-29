# FORGE AI — Full-stack starter

This project upgrades the FORGE AI landing page into a runnable backend starter with lead capture, AI website chat, Twilio voice webhook, booking requests, optional Google Calendar event sync, Stripe subscription checkout/webhooks, Resend email notifications, and a simple password-protected admin dashboard.


## What works once configured

- **Leads:** Website form posts to `/api/leads`, saves to SQLite, emails the admin (if Resend is configured), and sends a receipt email.
- **AI chat:** `/api/chat` uses OpenAI when `OPENAI_API_KEY` is set; otherwise returns a configuration message.
- **Phone receptionist:** Twilio number can POST to `/api/voice/incoming`. The call flow uses Twilio speech gather and OpenAI-generated replies when the key is configured. This is a basic speech-turn prototype—not a production-grade low-latency realtime voice agent.
- **Bookings:** `/booking.html` submits a preferred appointment to SQLite. A request is pending until the trade business confirms. Google Calendar event insertion is optional.
- **Payments:** `/api/checkout` creates Stripe Checkout subscriptions using your Stripe recurring Price IDs. `/api/stripe/webhook` handles checkout/subscription events. Add the webhook in Stripe and use its signing secret.
- **Admin:** `/admin` is protected with HTTP Basic Auth using `ADMIN_EMAIL` and `ADMIN_PASSWORD`. It shows stored leads, booking requests, message logs, and subscription records.


## Run locally

1. Install Node.js 20+.
2. Copy `.env.example` to `.env` and fill in values (do not commit secrets).
3. Run `npm install`.
4. Run `npm start`.
5. Open `http://localhost:3000` and `/booking.html`.
6. Admin dashboard: `http://localhost:3000/admin` (browser prompts for credentials).

Health/config check: `http://localhost:3000/api/health`.


## Service connection setup

### OpenAI (chat + basic call flow)
- Create an API key and set `OPENAI_API_KEY`.
- Optionally set `OPENAI_MODEL` to a model available in your API account.
- Add guardrails, trade-specific knowledge, service-area rules, call logging, and consent/privacy handling before customer launch.

### Twilio phone answering
- Buy/port a Twilio UK phone number with voice capability.
- Set voice webhook to `https://YOUR-DOMAIN/api/voice/incoming` (POST).
- This prototype accepts speech input through Twilio's `<Gather>` and replies with TTS; it is not realtime streaming. Add Twilio signature validation, call recording policy/consent, failover, and proper business-hours/escalation rules before launch.
- Ensure the number's outbound caller ID, UK regulatory requirements, and emergency-call disclaimers are appropriate for your use case.

### Email (Resend)
- Create a Resend account, verify your sending domain and set `RESEND_API_KEY` and `FROM_EMAIL`.
- Set `ADMIN_NOTIFY_EMAIL` to the business owner's inbox.
- Lead form sends notification and receipt emails when Resend is configured.
- Configure inbound email routing/webhook for `/api/email/inbound` only after adding provider webhook signature verification. The sample inbound endpoint is intentionally not production-secure yet; do not expose it publicly without signature verification and payload adaptation to your provider's current schema.

### Google Calendar (optional)
- Create a Google Cloud project, enable Google Calendar API, create OAuth client, and obtain a refresh token with calendar event permissions.
- Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, and `GOOGLE_CALENDAR_ID`.
- Event sync is optional. The booking flow still stores a request in SQLite and emails the owner if Calendar is not configured. Booking is **not automatically confirmed**.

### Stripe subscriptions
- In Stripe, create recurring prices for Starter, Growth, and Pro; set `STRIPE_PRICE_STARTER`, `STRIPE_PRICE_GROWTH`, `STRIPE_PRICE_PRO` to their price IDs.
- Set `STRIPE_SECRET_KEY`.
- Create a webhook endpoint at `https://YOUR-DOMAIN/api/stripe/webhook` and subscribe to `checkout.session.completed`, `customer.subscription.updated`, and `customer.subscription.deleted`. Set `STRIPE_WEBHOOK_SECRET`.
- Test in Stripe test mode first. The frontend pricing buttons will show a configuration error until price IDs/keys are supplied.


## Deployment and domain

A persistent Node hosting service is needed. Do **not** deploy the SQLite version to a serverless platform with ephemeral filesystem storage.

Suggested deployment options: Render with a persistent disk, Fly.io with a volume, or a VPS. Configure a persistent path and set `DB_PATH` to it (e.g. `/var/data/forge.sqlite`). Add all environment variables in the host's secret/environment settings. Deploy, verify `/api/health`, then point your domain's DNS records at the host and enable HTTPS. Configure Twilio and Stripe webhooks only after the domain is live.

A domain and hosting account cannot be purchased or connected automatically from this code package. You must own/authorize the domain and hosting account, then apply their DNS instructions. Never paste live API keys into chat; use your hosting provider's environment-variable panel.


## Production readiness — must do before launch

- Validate Twilio request signatures on all voice endpoints.
- Validate Resend inbound webhook signatures and adapt to its exact webhook payload.
- Add real user authentication, role permissions, tenant isolation (each customer must see only their own records), audit trails, data retention/deletion, GDPR privacy notice and cookie/security policy.
- Use a production database (Postgres recommended for multi-tenant) instead of single-file SQLite once multiple businesses sign up.
- Protect the admin dashboard with proper authentication (not Basic Auth alone), rate-limit auth, and secure cookies/session management.
- Add monitoring, alerting, retries, background queues, call cost limits, abuse controls, and human handoff.
- Review UK GDPR, PECR, telecom/AI disclosure requirements, and call-recording consent where applicable.
- Test payments, cancellation, failed payment recovery, customer portal, tax/VAT, and refund handling.

This is a working integration starter, not a finished commercial SaaS or compliance-certified service.

## One-click deploy preparation (Render)

This project now includes `render.yaml` (Render Blueprint) with a persistent disk for SQLite and the `/api/health` health-check path. It also includes a Dockerfile for container hosting.


1. Create a private GitHub repository and upload this project (exclude `.env`).
2. In Render, choose **New → Blueprint**, connect that repository, and let Render read `render.yaml`.
3. Enter the requested secret environment values in Render. Leave optional integrations blank until each account is configured.
4. Deploy and verify `https://YOUR-RENDER-SERVICE/api/health`.
5. Only after deploying, connect a domain you own using Render's DNS instructions and verify HTTPS.
6. Update `PUBLIC_URL` to the final HTTPS domain. Then configure Stripe and Twilio webhook URLs against it.

**Do not use this deployment for paying customers yet.** Before launch, add/verify Twilio request signature validation, secure inbound-email webhook verification, proper account auth and tenant isolation, GDPR data controls, and production-grade calendar/payment/call-flow tests. This starter currently has a single shared admin dashboard and is not yet a multi-customer SaaS platform.
