# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Portal de Recursos Humanos de la Fundación Neuquén Oeste (FNO). Sistema interno para gestión de empleados, solicitudes, recibos de sueldo, comunicaciones, tickets y eventos institucionales.

## Commands

```bash
npm run dev       # Development server at http://localhost:3000
npm run build     # Production build. Runs `next build --webpack` a propósito:
                  # Serwist (el que genera el service worker, ex next-pwa) es un
                  # plugin de webpack y con Turbopack (el default desde Next 16)
                  # no falla — simplemente NO genera public/sw.js, y como está
                  # gitignoreado, en Vercel las push dejan de andar sin ningún
                  # error visible. El worker se escribe en src/app/sw.ts.
npm run lint      # ESLint check
```

Tests con Vitest (`npm test`). Verificar además con `npm run build` y `npx tsc --noEmit`.

## Architecture

### Provider Hierarchy

Root layout wraps children in this order:
```
ThemeProvider → DataProvider → AuthProvider → children
```
Order matters: DataContext must exist before AuthContext (auth reads/writes employee data).

### Auth Flow

**Sólo Google.** No hay login con contraseña (se retiró, junto con el flujo de
recuperación). Una contraseña igual existe en Supabase Auth porque la exige, pero
es al azar y nadie la conoce; nunca crear cuentas con una contraseña elegida.

1. `loginConGoogle()` (`AuthContext`) → `signInWithOAuth` → `/api/auth/callback`.
2. `AuthContext` busca `fno_users` por `auth_id`. Si no hay fila, llama a
   `/api/auth/vincular`, que ata la sesión a una cuenta existente **por el email
   verificado del token** (nunca del body) y no crea cuentas.
3. Sin cuenta → `/registro`: la persona carga sus datos (`fno_pending`) y espera.
   `estadoAcceso` = `sin-cuenta` | `pendiente` | `rechazado` | `ok`.
4. RRHH aprueba: `/api/admin/create-empleado` (con `reusarSiExiste`) y después
   `/api/admin/create-auth-user`. Ojo: la persona YA tiene usuario de Auth (lo creó
   su primer login con Google), así que create-auth-user lo reusa. El email de la
   cuenta sale del legajo, nunca del pedido.
5. Inactive employees (`estado === 'inactivo'`) are rejected (and banned in Auth).

Five roles: `'admin' | 'employee' | 'comunicaciones' | 'rrhh' | 'novedades'`

**Todas las reglas de permisos están en `src/lib/permisos.ts`** (`esAdmin`,
`puedeGestionarPersonal`, `puedePublicar`, `puedeVerRecibosDeTodos`,
`puedeNovedadesInternas`, `puedeOtorgarRol`), con tests. Las usan las pantallas, el
menú y `serverAuth.ts`. **No compares contra un rol a mano**: antes `isAdmin`
significaba tres cosas distintas según la pantalla. Esto decide qué se muestra; la
barrera real sigue siendo el servidor y RLS.

`novedades` es un empleado común que además lleva la bitácora interna
(`fno_registros_novedad`). No es un escalón de RRHH: no ve legajos, recibos ni
solicitudes. Del lado del server el criterio es `puedeNovedadesInternas()`
(`src/lib/serverAuth.ts`) y en la base `fno_puede_novedades_internas()` — los dos
aparte de los de gestión de personal a propósito: sumarlo allá le abriría de una
vez todo lo que cuelgue de ese permiso. Esa tabla se lee y escribe desde el
navegador con la anon key, así que RLS es la barrera real, no la pantalla.

`rrhh` ("Gestión de Personal") comparte con `admin` las tareas de RRHH del día a día
—empleados, solicitudes, tickets, registros internos, estadísticas— pero **no** accede
a recibos de sueldo ni a la administración de cuentas (`set-role`, `set-email`,
`delete-user`). Del lado del server el criterio está en `esGestionPersonal()`
(`src/lib/serverAuth.ts`); no compares contra `'admin'` a mano si la acción también
corresponde a `rrhh`.

### State Management

`DataContext` holds all entity arrays (empleados, solicitudes, recibos, novedades, eventos, tickets, etc.) and exposes CRUD methods.

**Sync strategy:**
- Full sync on mount, tab focus, and every 10 minutes
- Supabase Realtime subscriptions for incremental updates (postgres_changes per table)
- Optimistic updates: local state is updated immediately, Supabase syncs async

**Mappers**: All DB ↔ TypeScript conversions handle snake_case ↔ camelCase, in `src/contexts/mappers.ts` (`mapSupabaseToEmpleado` / `mapEmpleadoToSupabase`, etc.). Always go through these mappers when adding new fields.

**Escrituras desde el navegador: el error #1 de este proyecto.** RLS bloquea en silencio muchos
inserts/updates hechos con la anon key, y el código no miraba el resultado: la pantalla mostraba un
cambio que la base nunca recibió (y a veces mandaba avisos y mails de algo que no existía). Reglas:
esperar la respuesta (`await`), revertir si falla, avisar al usuario, y recién después notificar o
mandar mails. Lo que RLS no deja (ej. resolver solicitudes, editar legajos de otros) va por una ruta
`/api/` con service role. `updateEmpleado` del contexto hace un upsert que RLS bloquea: para persistir
cambios de un legajo usá `/api/perfil` (`persistEmpleadoViaApi`).

### API Routes (`/src/app/api/`)

All routes use Node.js runtime and the Supabase **service role key** (never expose to client).

| Route | Purpose |
|---|---|
| `POST /api/admin/create-auth-user` | Creates Supabase Auth user + fno_users record |
| `POST /api/admin/create-empleado` | Creates the employee row via service role (RLS blocks the client-side insert) |
| `POST /api/admin/set-role` | Updates user role |
| `POST /api/admin/set-email` | Updates email in Auth + DB |
| `POST /api/admin/delete-user` | Deletes from Auth + DB |
| `POST /api/admin/reenviar-invitacion` | Re-sends the access notice (email from the DB, never the body) |
| `POST /api/auth/vincular` | Links a Google session to an existing `fno_users` row by verified email |
| `GET/POST/DELETE /api/credencial-art` | ART credential PDF (path must be `<legajo>/credencial-art/…`) |
| `GET /api/empleados-detalle` | Sensitive employee fields (own file, or all for gestión de personal) |
| `POST /api/notificacion` | In-app notification insert (links only `/dashboard/…`) |
| `GET/POST /api/pendientes` | Pending-access queue for RRHH |
| `POST/DELETE /api/registro-foto` | Internal-log photos in a private bucket |
| `POST /api/solicitud-mensaje` | Message inside a request (RRHH ↔ employee), can close it |
| `POST /api/solicitud-resolver` | Approve / reject a request (gestión de personal) |
| `POST /api/notify` | Email dispatch via Gmail/nodemailer (13+ email types) |
| `POST /api/perfil` | Employee profile writes (photos included) via service role |
| `POST /api/recibo-url` | Supabase Storage signed URL for receipt view/download |
| `POST /api/recibo-firmar-pdf` | Stamps the signature onto the receipt PDF |
| `POST /api/push/subscribe` | Stores the browser's Web Push subscription |
| `POST /api/push/send` | Sends a push notification to the chosen recipients |
| `GET /api/auth/callback` | OAuth/magic-link callback |
| `GET /api/keepalive` | Pings Supabase to prevent idle timeout |
| `GET /api/cron/cumpleanos` | Vercel cron — birthday notifications |
| `GET /api/cron/reporte-diario` | Vercel cron — weekly RRHH summary (runs daily, only sends on Mondays) |
| `GET /api/cron/solicitudes-pendientes` | Vercel cron — reminder about pending requests |
| `GET /api/cron/publicar-programados` | Publica las novedades/eventos con `publicar_en` vencido y recién ahí manda los avisos. Lo llama **GitHub Actions cada 15 min** (`.github/workflows/publicar-programados.yml`), no Vercel: el plan Hobby permite una sola corrida diaria |

Admin routes verify the requester's role by looking up `fno_users` with their `auth_id` before acting.
Assigning the `admin` or `rrhh` role is admin-only — `rrhh` can grant `employee`, `comunicaciones` or `novedades` (`puedeOtorgarRol`).
`/api/perfil` lets gestión de personal write any column **except** `email` (use `set-email`, admin-only) and `credencial_art*`.
Cron failures go to Sentry via `falloCron()` (`src/lib/falloCron.ts`); `publicar-programados` returns 500 on any failed notice so the GitHub workflow turns red.
The three crons authenticate with `Authorization: Bearer $CRON_SECRET`; `/api/notify` accepts the same
secret as `x-internal-key` for server-to-server calls.

### Database Tables (Supabase/PostgreSQL)

RLS is enabled on all tables. Service role key bypasses RLS (server-side only).

| Table | Purpose |
|---|---|
| `fno_users` | Auth link (auth_id → empleado_id, role) |
| `fno_empleados` | Employee profiles |
| `fno_solicitudes` | Requests (vacation, medical leave, etc.) |
| `fno_recibos` | Payroll receipt metadata + storage URLs |
| `fno_recibo_firmas` | Receipt signature audit trail |
| `fno_novedades` | News/communications. `publicar_en` en el futuro = programada: no se ve (RLS) ni avisa hasta esa hora |
| `fno_eventos` | Calendar events (DB = custom; code = fixed holidays in `mockData.ts`). Los que se repiten guardan UNA fila + cómo se repiten; las ocurrencias se calculan en `src/lib/recurrencia.ts` |
| `fno_tickets` | RRHH portal requests |
| `fno_notifs` | In-app notifications |
| `fno_pending` | Pending registration queue |
| `fno_registros_novedad` | Internal event log (admin, rrhh, novedades — `fno_puede_novedades_internas()`) |
| `fno_password_resets` | Obsoleta (era del login con contraseña); ya no la usa nada |

Storage: `fno-recibos` (privado, PDFs de sueldo y credenciales ART), `fno-registros` (privado,
fotos de la bitácora) y `fno-media` (lectura pública; escritura por carpeta según
`fno_puede_escribir_media()`: `fotos/<legajo>`, `novedades`, `eventos`, `registros`).

**Service worker**: todo lo de `public/` entra al precache y una URL que falle rompe la instalación
(y con ella las push). Las respuestas de `/api/` y de Supabase son `NetworkOnly`: nunca se guardan en
el dispositivo. Sin red, una pantalla que no carga muestra `public/offline.html`.

### Email System

All emails go through `POST /api/notify`. Email failures are non-fatal — the API returns 200 and the
operation continues — but the body carries `ok: false`, and anything that tells the user an email was
sent must read it. `sendEmail()` (`src/contexts/email.ts`) returns that boolean; don't assume delivery.
Gmail credentials: `GMAIL_USER` + `GMAIL_PASS` (app password).

**Cupo de Gmail (~500 destinatarios por día, contando cada CCO).** Si se pasa, Gmail puede bloquear la
cuenta 24 h y se caen todos los mails del portal. No mandar mails masivos de rutina (por eso el
cumpleaños avisa al equipo sólo por la campanita).

`/api/notify` is not an open relay: each email type is authorised in a table at the top of the route
(public / any authenticated user / comunicaciones / gestión de personal / admin-only / internal).

### Key Environment Variables

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=          # Server-side API routes only
NEXT_PUBLIC_PORTAL_URL=             # Used in email templates (usar https://www.portalfno.com)
GMAIL_USER=
GMAIL_PASS=
CRON_SECRET=                        # Vercel crons + x-internal-key for /api/notify
NEXT_PUBLIC_SENTRY_DSN=
NEXT_PUBLIC_VAPID_PUBLIC_KEY=       # Web Push
VAPID_PRIVATE_KEY=
```

`NEXT_PUBLIC_` prefix = safe for client bundle. Never add `SUPABASE_SERVICE_ROLE_KEY` or `GMAIL_PASS` to client code.

### Fixed vs Dynamic Data

- **Fixed events** (holidays, school calendar): hardcoded in `src/lib/mockData.ts`
- **Custom events**: stored in `fno_eventos`
- Both are merged in the UI calendar view

### Soft Delete Pattern

Employees are never hard-deleted. They are marked `estado: 'inactivo'` (desactivar) or `estado: 'activo'` (reactivar). Hard delete is only available for incomplete registrations (`fno_pending`) or full account removal by admin.

### Adding New Fields to fno_empleados

1. Add TypeScript type in `src/types/index.ts`
2. Add mapper in both directions in `src/contexts/mappers.ts` (`mapSupabaseToEmpleado` + `mapEmpleadoToSupabase`); if it is sensitive, add it to `CAMPOS_SENSIBLES` (`src/contexts/detalleEmpleados.ts`)
3. Add API backwards-compat fallback if the Supabase column may not exist yet (pattern already used in `create-auth-user`)
4. Run migration in Supabase dashboard

### Dark Mode

Implemented via `ThemeProvider` + Tailwind `dark:` utilities. No CSS variables — use `dark:` class variants directly.
