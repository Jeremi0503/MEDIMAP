# Troubleshooting

| Symptom | Check and recovery |
| --- | --- |
| Development finder shows no suggestions | Use the seeded development database, visit `/?demo=true`, type **Demo Fictional Product 01** and select its strength/form. Use Help to check API connectivity. Check `/api/v1/ready` and the migration head. An empty pilot stays empty until approved records are added. |
| Pilot container fails to start | Run `Pilot ps -a` and `Pilot config --quiet`. Check the mounted password files, exact HTTPS origin, TLS hostname/key pairing, expiry and UID 101 read permissions. Test nginx configuration with `Pilot run --rm --no-deps --entrypoint nginx frontend -t`. Use the separate development setup for verbose diagnostics with fictional inputs. |
| Health works, readiness returns 503 | Verify database connectivity, role password, PostgreSQL/PostGIS and pg_trgm, Alembic head and grants. Run the ordered migration/grants procedure. Never switch the API to the owner login to make the probe pass. |
| Sign-in or changes return 401/403 | Check HTTPS, exact external port and configured origin, secure session and CSRF cookies, user activation and branch assignment. Sign in again after expiry. An administrator must resolve a platform suspension. |
| 409 or 429 | Reload conflicting data and check the observation before updating. Wait for the rate window after a 429. Investigate a shared proxy or NAT if many unrelated users share a throttle. |
| Branch, map or availability missing | Check both organization and branch activation, review deadlines, catalog eligibility, location/radius and last confirmation. Check tile URL/attribution and use the list while tiles are unavailable. |
| 5xx responses or suspected privacy incident | Capture UTC time, request ID and status only. Check readiness, releases, disk and certificate expiry. Restrict affected access, preserve protected evidence, contact the named incident lead and follow the rollback runbook. Avoid pasting raw URLs, cookies, exception dumps or database rows into tickets. |
| Changed a password file and lost access | An initialized database retains its previous role password. Coordinate database password rotation and the mounted secret under maintenance. Restore from a verified backup only through the recovery procedure. |

Use the [pilot deployment runbook](DEPLOYMENT.md) for exact commands and the [restore procedure](DATABASE_OPERATIONS.md) for a failed migration.
