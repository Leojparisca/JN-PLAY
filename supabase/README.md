# Configuración Remota y Local de Supabase para JN PLAY (Fase 4)

Estas migraciones están listas para ejecutarse en PostgreSQL / Supabase, pero **no** se han conectado ni aplicado a ningún proyecto externo todavía.

## Requisitos previos del propietario

1. **Entorno local (opcional, con Docker Desktop en ejecución):**
   - Inicia Docker Desktop.
   - Ejecuta `npx supabase start` dentro de `C:\Users\LP\.jnmusica\JN-PLAY`.
   - Ejecuta `npx supabase db reset` para aplicar en orden:
      1. `supabase/migrations/20261216000100_initial_schema.sql`
      2. `supabase/migrations/20261216000200_rls_and_security.sql`
      3. `supabase/migrations/20261216000300_rpc_workflows.sql`
      4. `supabase/migrations/20261216000400_sync_push_and_linking.sql`
2. **Proyecto Supabase remoto:**
   - Crea un proyecto en Supabase Dashboard (sin compartir credenciales en repositorios ni chats).
   - Aplica las migraciones en orden desde el SQL Editor o mediante `supabase link` + `supabase db push`.
   - En `Authentication > URL Configuration`, configura la URL del sitio y redirecciones permitidas.
   - En `Authentication > SMTP`, configura un proveedor SMTP propio antes de producción (el SMTP integrado en plan gratuito limita a 2 correos/hora).
3. **Variables locales de frontend:**
   - Copia `.env.example` a `.env.local` (ignorado en `.gitignore`).
   - Completa únicamente `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` (`anon` / publishable key).
   - **Nunca** coloques la clave `service_role` en `.env*` del frontend.

## Activar Web Push

1. Genera un par VAPID con `npx web-push generate-vapid-keys`. Conserva la clave privada en un gestor de secretos.
2. Configura `VITE_VAPID_PUBLIC_KEY` en Vercel y los secretos de Supabase `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (por ejemplo, `mailto:admin@example.org`) y `PUSH_WEBHOOK_SECRET` (un valor aleatorio largo). Usa `supabase secrets set` y evita guardar secretos en Git.
3. Despliega con `supabase functions deploy send-push-notification --no-verify-jwt`. La función exige el secreto compartido en `x-webhook-secret`.
4. En Database Webhooks crea un webhook para INSERT de `public.notifications`, con URL `https://<project-ref>.supabase.co/functions/v1/send-push-notification` y la cabecera `x-webhook-secret` con el mismo secreto. Prueba desde un dispositivo con la PWA instalada y permiso concedido.

Para enviar recordatorios aunque la aplicación esté cerrada, configura una tarea de `pg_cron` con `pg_net` que haga POST a esa misma URL con `{"mode":"scheduled"}` y la cabecera `x-webhook-secret`. Guarda el secreto en Vault. El proceso crea avisos idempotentes y el webhook se encarga del envío. El cálculo programado interpreta las horas de los servicios en UTC. Ajusta esa conversión si el equipo usa otra zona horaria.

La migración nueva debe aplicarse antes de desplegar la función y la PWA. La prueba SQL de `tests/team_activity_smoke.sql` está destinada a una base local desechable y revierte sus datos de prueba.
