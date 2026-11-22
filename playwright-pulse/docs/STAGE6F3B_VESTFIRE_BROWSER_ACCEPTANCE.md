# Stage 6F.3B — VestFire isolated browser acceptance

Added `tests/vestfire-acceptance.spec.ts` using the existing Vite loader fixture. The test reads only from `C:\Users\Sanskar\AppData\Local\Temp\vestfire-local-acceptance-data`, rejects path traversal, filters the served index to VestFire, serves the real VestFire page bytes, and blocks/asserts zero Supabase requests.

The test runs with `?localOnly=1`, preserving the production loader path while preventing Supabase initialization. It does not write `public/data` or collect measurements.

The managed shell could not execute Playwright because Node access to `C:\files` is denied with `EPERM`. Run from normal PowerShell:

```powershell
npm run test:components -- tests/vestfire-acceptance.spec.ts
```

The source fixture contains other page files, but the test deliberately serves only the VestFire page through the intercepted index and page route; no cross-page data is exposed to the loader.
