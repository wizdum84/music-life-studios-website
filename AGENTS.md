<!-- stripe-projects-cli managed:agents-md:start -->
## Stripe Projects CLI

This repository is initialized for the Stripe project "music-life-studios-website".

## Tools used

- [Stripe CLI](https://docs.stripe.com/stripe-cli) with the `projects` plugin to manage third-party services, credentials, and deployments for this project. Use the stripe-projects-cli to manage deploying and access to third party services.
<!-- stripe-projects-cli managed:agents-md:end -->

## Beat upload workflow

For future beat batches, use the backend workflow in `BEAT_BACKEND_UPLOAD_WORKFLOW.md`. The project already has a local `.env` used by the existing scripts to connect to the production Postgres database and public/private R2 media storage. Never open or display that file or its values; a process can load it through `dotenv/config`. Verify the live database identity and intended beat records with a read-only dry run before writing. Prepare covers, 45-second previews, and tier packages locally, upload through `server/services/object-storage.ts`, update records through `server/storage.ts`, then check public URLs and the catalog. Do not default to one-by-one admin uploads or ask for a new credential setup when the existing project configuration works.
