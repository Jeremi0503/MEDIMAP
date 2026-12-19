# Customer experience upgrade

## Implementation checklist

- [x] Protect existing records and isolate optional customer accounts, saved lists and alerts from workforce roles.
- [x] Extend approved catalog and verified branch queries for multiple exact products, hours, distance and comparison.
- [x] Modernize the home, search, workspace and account layouts, themes, language and text controls.
- [x] Connect nearby exploration, synchronized markers, list fallback, filters and mobile sheet.
- [x] Add travel profiles, route guidance, departure checks, rerouting and privacy controls.
- [x] Test with isolated PostGIS data, simulated GPS and browser viewports. Record deployment requirements and outstanding limits.

Existing behavior reviewed before work included staff and administrator sessions, branch memberships, inventory history, public availability expiry, the catalog spelling endpoint, single-product search, Leaflet and driving previews. This change keeps operational inventory workflows in their existing modules.

## Try it locally

Use the existing [setup guide](../README.md). For an existing database, take a backup, stop traffic, run the migration and verify the head. Never reinitialize a volume to update a schema. From the repository root on Windows with the backend dependencies installed, run the following in PowerShell against your configured development database.

```powershell
Set-Location backend
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\alembic.exe current --check-heads
.\.venv\Scripts\python.exe -m uvicorn app.main:app --no-access-log
```

In another terminal at the repository root, run the following.

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run dev
```

Use [the development demo](http://127.0.0.1:5173/?demo=true) with an already seeded fictional database. The normal directory excludes demo entries. Only use the development seed on a separate disposable database with explicit development credentials. No customer account is necessary for discovery.

1. Search for **Demo Fictional Product 02**, choose the exact option with the arrow keys and Enter, select Manila, and find pharmacies. Open a branch and check the hours, status, phone and report timestamp. The sample data is fictional and expires normally. Never travel to a demo destination.
2. Open **Find multiple medicines**. Add products 02 and 07 one at a time. Compare the two branches. When both are fresh and positive, the split trip preview can cover the list. Reports expire at their configured boundary. Try limiting results to complete matches. A missing report is unconfirmed.
3. On **Map**, pan and search the displayed area, select a marker and switch to list only. Try the opening filters. A 24/7 filter requires published coverage of the whole week. Empty results are possible. The starting map view shows Manila. It does not infer your position.
4. On a branch page choose a city to preview a route. Select **Use my location** only for a consented live test. A phone needs a secure origin. A laptop may only provide an approximate position. Use a simulated Manila fix in browser developer tools for fictional data. Check mode, provider and branch before enabling the route. Start guidance when a current fix, a route with maneuvers, and the pre-departure check are available. Verify follow, voice, rerouting, the close-time warning, and stop. External directions are optional.
5. In **Account**, choose English or Filipino and a text size. Use **Appearance** to select the system theme, light or dark. Filipino covers primary discovery and account controls. Some help, portal, notification and navigation text and spoken guidance remain in English. Product data and road names are preserved.
6. Create a test customer account with a unique disposable address and a password of at least 12 characters. Return to results, save a branch and list, and set a restock alert on an unavailable product. Review **Saved**, mark updates read, remove individual items and verify account deletion with the confirmation dialog. Optional test identities stay outside the workforce sign-in system.
7. Sign into the pharmacy and administrator workspaces with existing authorized accounts to inspect the sidebar, narrow-screen menu and reading settings. Inventory behavior is unchanged.

## Search, travel and privacy

The server selects verified branches with reports for at least one selected public product. It ranks by count of current positive reports, latest positive report, published open status and straight-line distance where a position exists. Low stock counts toward coverage with a warning. The customer can request road times for **the current page** and sort equally covered matches by driving time. Missing estimates stay unavailable. Comparison accepts up to three branches on that page. A greedy stop suggestion takes the branch covering the most remaining products. Only a complete union qualifies. It does not optimize all routes. Guidance is for individual destinations. Multi-stop itineraries have a road preview.

Map tiles reveal the displayed area to a third party. Map and list searches never require a GPS grant. A live watch updates the marker, accuracy circle and heading, when provided. The search origin is rounded to four decimals and refreshed at most every 15 seconds. Choosing a map center or city stops the watch. Guidance pauses nearby reordering and uses the latest fix to track progress. No trail is written to storage. Browser history can retain visited product URLs. Sharing a branch excludes the selected product and customer coordinates.

The client rechecks the branch and requested reports before navigation and polls every 30 seconds during guidance. It expires stale statuses locally, handles loss of GPS and detects an arrival within 35 m with reported accuracy at most 40 m. The off-route threshold is the larger of 60 m and 1.5 times the reported accuracy. Reroute attempts are spaced at least 15 seconds apart. Remaining distance uses the closest segment of the returned polyline. Timing uses provider step estimates. Parallel roads, loops, weak fixes, road closures and missing map data can lead to inaccurate guidance. No traffic feed is used. Confirm the pharmacy and route independently before leaving. Stop navigation to release location, speech and the screen lock. Browsers can pause background tabs or deny the [screen wake lock](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API).

## Routing and tiles

The frontend uses Leaflet and the [OSRM route and table API](https://project-osrm.org/docs/v5.24.0/api/). Configure separate datasets at each base URL. The client appends `/route/v1/driving/` or `/table/v1/driving/` and each server selects its prebuilt profile. Routes need GeoJSON geometry and steps, travel ranking needs a duration matrix. Only opt-in requests send waypoint coordinates to the routing service. No product names, IDs, API cookies or destination labels are sent in these requests. Origins are subject to provider logging. Use a permitted service and review [FOSSGIS attribution, traffic and logging terms](https://routing.openstreetmap.de/about.html) before development use. The development fallback uses its car, foot and bike servers with a per-tab delay. Avoid concurrent use or automated traffic there. Browser tests intercept routing and tile requests.

| Build setting | Purpose |
| --- | --- |
| `VITE_ROUTING_URL` | Driving routes and optional duration table |
| `VITE_WALKING_URL` | Walking dataset |
| `VITE_CYCLING_URL` | Cycling dataset |
| `VITE_TILE_URL`, `VITE_TILE_ATTRIBUTION` | Permitted tile template and trusted attribution |
| `VITE_PILOT=true` | Excludes demo navigation and disables unconfigured route modes |

No new API key is required for local OSRM previews. Keep secrets out of all Vite settings. For a pilot, arrange approved providers and rebuild the web image. The default nginx policy allows only same-origin fetch. Provide a same-origin proxy under a dedicated route prefix with URI logging disabled or review and add exact trusted HTTPS routing origins to `connect-src` in `frontend/nginx.conf` and configure provider CORS. Keep upstream credentials on the server. The current image has no bundled road graph or provider proxy. Verify provider terms, usage limits and privacy disclosures before enabling routes.

## Notifications and data handling

Saved items are private. In-app notifications are refreshed on profile load and at one-minute intervals while the public layout is open. A watch becomes eligible when a new, still-positive observation postdates the request. Dismissal and external delivery are single-use per watch. Remove and recreate the watch to request another alert. There is no search analytics feed. Keep customer data, push subscriptions and backups access-controlled.

Email and Web Push require an operator-managed HTTPS relay. No external delivery happens by default or for demo accounts. The operator must verify email ownership and consent through that relay, enforce a recipient allowlist, protect its private VAPID and mail keys, and prevent arbitrary destinations. The API does not perform email verification or password recovery. Review abuse controls, shared-device subscriptions, account recovery, retention and deletion from backups before public registration.

| Server setting | Use |
| --- | --- |
| `ALERT_RELAY_URL` | HTTPS POST endpoint without credentials or query parameters |
| `ALERT_RELAY_TOKEN` | Secret bearer token in the runtime environment only |
| `PUSH_PUBLIC_KEY` | Base64url VAPID public key for opt-in Web Push |

Schedule `python -m app.alerts` from the configured backend environment or `docker compose --env-file .env.pilot -f compose.pilot.yml --profile notifications run --rm alerts` after reviewing network egress. Restrict the worker to the relay. One run locks at most 20 pending records and removes expired customer sessions. The JSON body has `email`, `push` and `message`. Unselected destinations are null. The relay must deduplicate the opaque `Idempotency-Key`, return 200, 201, 202 or 204 on acceptance, and never log request bodies. Failures remain eligible for retry. The generic message omits products and locations. The worker is a separate one-shot process and requires monitoring. No third-party delivery was performed in local testing.
