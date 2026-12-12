# ZainShip | منصة الشحن والتوصيل
Independent Arabic RTL logistics application. This branch is intentionally a separate product and does not use ZainFleet's database or GPS listener.

## التشغيل المحلي
Requires Node.js 24. No npm dependencies.
```sh
export ADMIN_PASSWORD='replace-with-a-unique-long-password'
export DEMO_MODE=true
export DEMO_PASSWORD='replace-with-another-long-password'
npm start
```
Open http://localhost:8080. Admin username is admin. Demo usernames: ops, warehouse, driver, finance, support, merchant. All demo accounts except admin use DEMO_PASSWORD. Demo seed runs ONLY on a new database. Do not use the example passwords in a deployed environment. Demo locations and parcels are synthetic and labeled as such. Use a distinct empty database for production; never switch a populated demo DB to production.

## Railway deployment (separate project)
1. Create a new Railway project/service, select GitHub repository ze555/ZainFleet and branch zainship (not master).
2. Use the repository root and Dockerfile; add a persistent Railway volume mounted at /app/data. Set DB_PATH=/app/data/zainship.sqlite. Ensure the volume is writable by UID 1000 (container runs as node). Use one instance only. SQLite WAL files must stay on the same volume. Never attach the original ZainFleet volume.
3. Configure ADMIN_PASSWORD as a unique 12+ character secret. For a disposable demonstration only set DEMO_MODE=true and DEMO_PASSWORD as a separate secret. In production leave DEMO_MODE unset. Generate an HTTPS public domain and set APP_ORIGIN to its exact origin, without trailing slash. PORT is supplied by Railway. /health is the health check.
4. Verify account login, create a parcel, receive at a hub, assign a driver and vehicle, start delivery, share browser GPS, open recipient link, confirm with OTP, settle COD, export CSV, restart service and verify the same records remain. Change bootstrap passwords after initial setup. Back up the database using SQLite online backup; do not copy a live WAL database without a consistent backup. 
5. Before production: test restore, run security and load checks, configure monitoring and consent/retention policy, use an approved map tile service for production traffic, implement OTP delivery provider and GPS hardware integration if required. Scale via PostgreSQL migration before multi-instance operation.

## Modules
Admin: accounts, access roles, branches, vehicles, audit. Operations: create/receive/transfer/assign/dispatch shipments. Warehouse: receive and transfer custody. Driver: assigned shipments, status, browser GPS with permission, proof by recipient code. Merchant: own shipments only. Finance: delivered fee/COD reports and settlement. Support: shipment lookup and OTP reissue. Recipient: high-entropy link, status history, approximate last GPS (only while out for delivery and recent), receipt confirmation by OTP. All amounts stored as integer millimes (LYD). Shipment history is append-only at application level. Session cookies, password hashing, origin checks, validation, limited login/OTP attempts and scoped shipment access. CSV export capped at 10,000 rows. 
## Tests
```sh
npm run check
npm test
```
Tests include state machine, location/amount validation, spreadsheet formula injection, end-to-end demo account access, custody transitions, recipient OTP, COD settlement and restart persistence.
## Boundaries
Single-company, Arabic-first responsive web application; not a multi-tenant SaaS yet. Shipment due date is manually entered (not calculated route ETA). No live hardware Teltonika integration, background mobile GPS, automatic SMS/WhatsApp, barcode scanning, route optimization, carrier APIs, e-commerce connectors, PDF signatures/photos, full double-entry accounting, automatic merchant payouts, or push notifications yet. GPS only while browser permits; maps depend on OSM. Demo and production must have separate databases. Public tracking link is a bearer capability: share privately; OTP must be provided to the recipient separately. Rate limiting is in memory and single-instance. Not a security certification or audited production release.

## Public passwordless demo
Use a separate DEMO_MODE=true and DEMO_PASSWORDLESS=true service and a fresh demo volume. No passwords are needed: select a role at login. This is a public shared sandbox; never enter real names, addresses, phone numbers or shipment information. Never enable this setting on a real deployment. All accounts are accessible by username in this mode. Seed accounts cannot be disabled. Disable this mode and use a fresh database for commercial production. The demo container adjusts ownership of the volume before dropping privileges.
