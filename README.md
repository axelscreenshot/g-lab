# g-lab
A Smart Web Workspace for Collaborative Projects

## Arsitektur Sistem

Diagram berikut merangkum komponen yang digunakan oleh Prototype G-Lab, termasuk pilihan penyimpanan lokal dan produksi:

![Diagram arsitektur Prototype G-Lab](./architecture.svg)

## Deploying to Vercel

The Vercel deployment uses the Bun server entrypoint, Neon PostgreSQL, and a
private Vercel Blob store for uploaded files.

1. Import the repository into Vercel and deploy the `front-demo` branch.
2. Connect a Neon database and make sure `DATABASE_URL` is available to the
   Production and Preview environments.
3. In the Vercel project, create a **private** Blob store. Select **Add a
   read-write token env var to this connection**; browser uploads need
   `BLOB_READ_WRITE_TOKEN` to generate their short-lived upload tokens.
4. Add `GEMINI_API_KEY` to the Vercel environments if AI task splitting is
   needed. `GEMINI_MODEL` is optional.
5. Redeploy after connecting storage or changing environment variables.

The Neon database is initialized automatically on first server start and is
not seeded with demo accounts in Vercel. Create an account in the deployed
application, then create a project room. Keep all environment variables in
Vercel; do not commit secrets or send them in chat.

Password reset stays disabled in production until an email delivery provider is
configured. Local development can use the development-only reset code response.
